import * as Y from 'yjs';
import { LANGUAGES, getLanguage } from './languages.js';

// A room's project: several files, all in the room's shared document.
//
//   ydoc.getMap('files')  id -> Y.Map { name: string, createdAt: number, text: Y.Text }
//
// Every file has its own Y.Text, so people editing different files never
// touch each other's data, and the server persists all of it exactly as it
// already persists the document (it never needs to know about files).
//
// Older rooms kept a single Y.Text called 'code'; ensureProject() turns it
// into the first file.

export const MAX_FILES = 20;
export const FILES_KEY = 'files';
const MAIN_ID = 'main'; // fixed on purpose: see ensureProject

// Letters, digits and underscores only, not starting with a digit, so a
// Python file name is always something you can `import`. Only the two
// languages the sandbox can run.
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,39}\.(js|py)$/;
const EXT_LANGUAGE = { js: 'javascript', py: 'python' };

export function languageForName(name) {
  const match = NAME_RE.exec(name || '');
  return match ? EXT_LANGUAGE[match[1]] : null;
}

// "utils" + "py" -> "utils.py"; a name that already has an extension is kept.
export function withExtension(input, ext) {
  const name = String(input || '').trim();
  return /\.[A-Za-z0-9]+$/.test(name) ? name : `${name}.${ext}`;
}

// A message a person can act on, or null if the name is fine. takenNames are
// the other files' names (compared ignoring case, so "Main.py" and "main.py"
// can't both exist, which matters on case-insensitive file systems).
export function validateFileName(name, takenNames = []) {
  if (!name) return 'Give the file a name.';
  if (!NAME_RE.test(name)) {
    return 'Use letters, numbers and underscores, ending in .js or .py (for example helpers.py).';
  }
  if (takenNames.some((n) => n.toLowerCase() === name.toLowerCase())) {
    return 'A file with that name already exists.';
  }
  return null;
}

// Gives an old single-file room its first file, or a brand-new room a starter
// file. Safe to call from every client: it does nothing once any file exists.
//
// Two people can open an empty room at the same moment and both run this. The
// file id is fixed ('main'), so their writes land on the same key and one wins,
// instead of producing two copies. Both start from the same content (the old
// text, or the same template), so whichever wins is equivalent. Call it only
// after the first sync with the server, or a client would "initialise" a
// project that simply hasn't arrived yet.
export function ensureProject(ydoc) {
  const files = ydoc.getMap(FILES_KEY);
  if (files.size > 0) return false;
  ydoc.transact(() => {
    if (files.size > 0) return;
    const legacyCode = ydoc.getText('code').toString();
    const language = getLanguage(ydoc.getMap('meta').get('language'));
    const file = new Y.Map();
    file.set('name', language === 'python' ? 'main.py' : 'main.js');
    file.set('createdAt', 0); // sorts first
    file.set('text', new Y.Text(legacyCode.trim() ? legacyCode : LANGUAGES[language].template));
    files.set(MAIN_ID, file);
  }, 'project-init');
  return true;
}

// The files in a stable order, each with a name that is unique. Two people can
// create "utils.py" at the same moment (the shared document can't forbid it),
// so later duplicates are shown, and run, as utils_2.py, utils_3.py ... and
// every client works out the same names. Entries that aren't well-formed (a
// modified browser can write anything into the document) are skipped.
export function listFiles(ydoc) {
  const entries = [];
  for (const [id, file] of ydoc.getMap(FILES_KEY).entries()) {
    if (!(file instanceof Y.Map)) continue;
    const name = file.get('name');
    const text = file.get('text');
    if (!(text instanceof Y.Text) || !languageForName(name)) continue;
    const createdAt = Number(file.get('createdAt')) || 0;
    entries.push({ id, rawName: name, createdAt, text });
  }
  entries.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const used = new Set(entries.map((e) => e.rawName.toLowerCase()));
  const seen = new Set();
  return entries.map((e) => {
    let name = e.rawName;
    if (seen.has(name.toLowerCase())) {
      const [, base, ext] = /^(.*)\.(js|py)$/.exec(e.rawName);
      for (let n = 2; ; n++) {
        const candidate = `${base}_${n}.${ext}`;
        if (!used.has(candidate.toLowerCase())) {
          name = candidate;
          used.add(candidate.toLowerCase());
          break;
        }
      }
    }
    seen.add(name.toLowerCase());
    return { id: e.id, name, language: languageForName(e.rawName), text: e.text, createdAt: e.createdAt };
  });
}

const newId = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// Returns { ok: true, id } or { ok: false, error }.
export function createFile(ydoc, name, { content = '' } = {}) {
  const current = listFiles(ydoc);
  if (current.length >= MAX_FILES) return { ok: false, error: `A project can have at most ${MAX_FILES} files.` };
  const error = validateFileName(name, current.map((f) => f.name));
  if (error) return { ok: false, error };
  const id = newId();
  ydoc.transact(() => {
    const file = new Y.Map();
    file.set('name', name);
    file.set('createdAt', Date.now());
    file.set('text', new Y.Text(content));
    ydoc.getMap(FILES_KEY).set(id, file);
  });
  return { ok: true, id };
}

// A file keeps its language: renaming "a.py" to "a.js" would silently turn
// Python source into a JavaScript file, so the extension can't change.
export function renameFile(ydoc, id, name) {
  const current = listFiles(ydoc);
  const target = current.find((f) => f.id === id);
  if (!target) return { ok: false, error: 'That file no longer exists.' };
  if (languageForName(name) !== target.language) {
    return { ok: false, error: `Keep the .${target.language === 'python' ? 'py' : 'js'} ending.` };
  }
  const error = validateFileName(name, current.filter((f) => f.id !== id).map((f) => f.name));
  if (error) return { ok: false, error };
  ydoc.getMap(FILES_KEY).get(id).set('name', name);
  return { ok: true };
}

export function deleteFile(ydoc, id) {
  const current = listFiles(ydoc);
  if (!current.some((f) => f.id === id)) return { ok: false, error: 'That file no longer exists.' };
  if (current.length <= 1) return { ok: false, error: "A project needs at least one file, so the last one can't be deleted." };
  ydoc.getMap(FILES_KEY).delete(id);
  return { ok: true };
}

// What the sandbox needs to run `id`: its own code and language, plus every
// Python file (so `import helpers` works). JavaScript files run on their own.
export function getRunPayload(ydoc, id) {
  const all = listFiles(ydoc);
  const target = all.find((f) => f.id === id);
  if (!target) return null;
  return {
    language: target.language,
    fileName: target.name,
    code: target.text.toString(),
    files: all.filter((f) => f.language === 'python').map((f) => ({ name: f.name, code: f.text.toString() }))
  };
}
