import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import {
  MAX_FILES,
  languageForName,
  withExtension,
  validateFileName,
  ensureProject,
  listFiles,
  createFile,
  renameFile,
  deleteFile,
  getRunPayload
} from './projectFiles.js';
import { LANGUAGES } from './languages.js';

// Two copies of the shared document, like two browsers. sync() passes
// everything each has to the other, the way the server would.
function pair() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  const sync = () => {
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  };
  return { a, b, sync };
}
const names = (doc) => listFiles(doc).map((f) => f.name);
const idOf = (doc, name) => listFiles(doc).find((f) => f.name === name).id;

describe('file names', () => {
  it('knows the language from the extension, and only for the two supported ones', () => {
    expect(languageForName('app.js')).toBe('javascript');
    expect(languageForName('helpers.py')).toBe('python');
    expect(languageForName('notes.txt')).toBeNull();
    expect(languageForName('noextension')).toBeNull();
    expect(languageForName(undefined)).toBeNull();
  });

  it('adds the chosen extension only when the person did not type one', () => {
    expect(withExtension('utils', 'py')).toBe('utils.py');
    expect(withExtension('  utils  ', 'js')).toBe('utils.js');
    expect(withExtension('utils.py', 'js')).toBe('utils.py');
  });

  it('accepts names that are safe, and importable in Python', () => {
    for (const n of ['main.py', 'helpers.js', '_private.py', 'a1_b2.js']) expect(validateFileName(n)).toBeNull();
  });

  it('rejects anything that could be a path, a bad module name, or an unsupported type', () => {
    for (const n of ['', '../evil.py', 'dir/file.py', 'my-file.py', '1abc.py', 'has space.py', 'x.txt', '.py', 'a.PY', `${'a'.repeat(41)}.py`]) {
      expect(validateFileName(n), n).not.toBeNull();
    }
  });

  it('refuses a name already in use, ignoring case', () => {
    expect(validateFileName('Main.py', ['main.py'])).toMatch(/already exists/);
    expect(validateFileName('other.py', ['main.py'])).toBeNull();
  });
});

describe('ensureProject', () => {
  it('gives a brand-new room one starter file with the template', () => {
    const doc = new Y.Doc();
    expect(ensureProject(doc)).toBe(true);
    const [file, ...rest] = listFiles(doc);
    expect(rest).toEqual([]);
    expect(file.name).toBe('main.js');
    expect(file.text.toString()).toBe(LANGUAGES.javascript.template);
  });

  it('turns an old single-file room into main.js or main.py, keeping the code', () => {
    const js = new Y.Doc();
    js.getText('code').insert(0, 'console.log("old room")');
    ensureProject(js);
    expect(names(js)).toEqual(['main.js']);
    expect(listFiles(js)[0].text.toString()).toBe('console.log("old room")');

    const py = new Y.Doc();
    py.getText('code').insert(0, 'print("old python room")');
    py.getMap('meta').set('language', 'python');
    ensureProject(py);
    expect(names(py)).toEqual(['main.py']);
    expect(listFiles(py)[0].text.toString()).toBe('print("old python room")');
  });

  it('an old room that was left empty gets the template for its language', () => {
    const doc = new Y.Doc();
    doc.getMap('meta').set('language', 'python');
    ensureProject(doc);
    expect(listFiles(doc)[0].text.toString()).toBe(LANGUAGES.python.template);
  });

  it('does nothing once the project exists, so reopening never overwrites work', () => {
    const doc = new Y.Doc();
    ensureProject(doc);
    listFiles(doc)[0].text.insert(0, '// my work\n');
    expect(ensureProject(doc)).toBe(false);
    expect(listFiles(doc)[0].text.toString()).toMatch(/^\/\/ my work/);
  });

  it('two people opening the same empty room at once end up with ONE file, not two', () => {
    const { a, b, sync } = pair();
    ensureProject(a);
    ensureProject(b); // before either has heard from the other
    sync();
    expect(names(a)).toEqual(['main.js']);
    expect(names(b)).toEqual(['main.js']);
    expect(listFiles(a)[0].text.toString()).toBe(listFiles(b)[0].text.toString());
  });

  it('the same holds for an old room with code in it: it is kept intact, and not doubled', () => {
    const { a, b, sync } = pair();
    a.getText('code').insert(0, 'let x = 1;');
    sync();
    ensureProject(a);
    ensureProject(b);
    sync();
    expect(names(a)).toEqual(['main.js']);
    expect(listFiles(b)[0].text.toString()).toBe('let x = 1;');
  });
});

describe('creating, renaming and deleting', () => {
  const fresh = () => {
    const d = new Y.Doc();
    ensureProject(d);
    return d;
  };

  it('creates an empty file that appears after the existing ones', () => {
    const doc = fresh();
    const res = createFile(doc, 'helpers.py');
    expect(res.ok).toBe(true);
    expect(names(doc)).toEqual(['main.js', 'helpers.py']);
    expect(listFiles(doc).find((f) => f.id === res.id).text.toString()).toBe('');
  });

  it('refuses bad names and duplicates with a reason', () => {
    const doc = fresh();
    expect(createFile(doc, '../x.py')).toMatchObject({ ok: false });
    expect(createFile(doc, 'main.js')).toMatchObject({ ok: false, error: expect.stringMatching(/already exists/) });
    expect(names(doc)).toEqual(['main.js']);
  });

  it('stops at the file limit', () => {
    const doc = fresh();
    for (let i = 1; i < MAX_FILES; i++) expect(createFile(doc, `f${i}.py`).ok).toBe(true);
    expect(listFiles(doc)).toHaveLength(MAX_FILES);
    expect(createFile(doc, 'one_more.py')).toMatchObject({ ok: false, error: expect.stringMatching(/at most/) });
  });

  it('renames a file without touching its contents', () => {
    const doc = fresh();
    const { id } = createFile(doc, 'a.py');
    listFiles(doc).find((f) => f.id === id).text.insert(0, 'x = 1');
    expect(renameFile(doc, id, 'b.py').ok).toBe(true);
    expect(names(doc)).toContain('b.py');
    expect(listFiles(doc).find((f) => f.id === id).text.toString()).toBe('x = 1');
  });

  it('will not rename onto an existing name, or change the language', () => {
    const doc = fresh();
    const { id } = createFile(doc, 'a.py');
    expect(renameFile(doc, id, 'main.js')).toMatchObject({ ok: false });
    expect(renameFile(doc, id, 'a.js')).toMatchObject({ ok: false, error: expect.stringMatching(/\.py/) });
    expect(renameFile(doc, id, 'A.py').ok).toBe(true); // changing only the capitals of its own name is fine
    expect(renameFile(doc, 'nope', 'z.py')).toMatchObject({ ok: false });
  });

  it('deletes a file, but never the last one', () => {
    const doc = fresh();
    const { id } = createFile(doc, 'a.py');
    expect(deleteFile(doc, id).ok).toBe(true);
    expect(names(doc)).toEqual(['main.js']);
    expect(deleteFile(doc, idOf(doc, 'main.js'))).toMatchObject({ ok: false, error: expect.stringMatching(/at least one/) });
    expect(deleteFile(doc, 'nope')).toMatchObject({ ok: false });
  });
});

describe('several people at once', () => {
  it('everyone ends up with the same files and the same contents', () => {
    const { a, b, sync } = pair();
    ensureProject(a);
    sync();
    createFile(a, 'from_a.py', { content: 'a = 1' });
    createFile(b, 'from_b.js', { content: 'let b = 2;' });
    sync();
    expect(names(a)).toEqual(names(b));
    expect(names(a)).toEqual(expect.arrayContaining(['main.js', 'from_a.py', 'from_b.js']));
  });

  it('two people typing in different files never disturb each other', () => {
    const { a, b, sync } = pair();
    ensureProject(a);
    sync();
    createFile(a, 'other.py');
    sync();
    listFiles(a).find((f) => f.name === 'main.js').text.insert(0, 'AAA');
    listFiles(b).find((f) => f.name === 'other.py').text.insert(0, 'BBB');
    sync();
    expect(listFiles(b).find((f) => f.name === 'main.js').text.toString()).toMatch(/^AAA/);
    expect(listFiles(a).find((f) => f.name === 'other.py').text.toString()).toBe('BBB');
  });

  it('two people creating the same name at once get distinct, matching names (utils.py and utils_2.py)', () => {
    const { a, b, sync } = pair();
    ensureProject(a);
    sync();
    createFile(a, 'utils.py', { content: 'from A' });
    createFile(b, 'utils.py', { content: 'from B' });
    sync();
    expect(names(a)).toEqual(names(b));
    expect(names(a).filter((n) => n.startsWith('utils'))).toHaveLength(2);
    expect(new Set(names(a)).size).toBe(names(a).length);
    // each person's code is still there, under one of the two names
    const all = listFiles(a).map((f) => f.text.toString());
    expect(all).toEqual(expect.arrayContaining(['from A', 'from B']));
  });

  it('a duplicate never collides with a name that is already taken', () => {
    const { a, b, sync } = pair();
    ensureProject(a);
    sync();
    createFile(a, 'utils_2.py');
    sync();
    createFile(a, 'utils.py');
    createFile(b, 'utils.py');
    sync();
    expect(new Set(names(a)).size).toBe(names(a).length);
  });

  it('deleting a file while someone is typing in it removes it for everyone, without errors', () => {
    const { a, b, sync } = pair();
    ensureProject(a);
    sync();
    const { id } = createFile(a, 'doomed.py');
    sync();
    const textOnB = listFiles(b).find((f) => f.id === id).text;
    deleteFile(a, id);
    textOnB.insert(0, 'typing into a deleted file'); // B has not heard yet
    sync();
    expect(names(a)).not.toContain('doomed.py');
    expect(names(b)).not.toContain('doomed.py');
  });

  it('renaming while another person edits the same file keeps both changes', () => {
    const { a, b, sync } = pair();
    ensureProject(a);
    sync();
    const { id } = createFile(a, 'old_name.py');
    sync();
    renameFile(a, id, 'new_name.py');
    listFiles(b).find((f) => f.id === id).text.insert(0, 'edited');
    sync();
    for (const doc of [a, b]) {
      const f = listFiles(doc).find((x) => x.id === id);
      expect(f.name).toBe('new_name.py');
      expect(f.text.toString()).toBe('edited');
    }
  });
});

describe('a modified browser cannot break everyone else', () => {
  it('malformed entries are skipped, not shown or run', () => {
    const doc = new Y.Doc();
    ensureProject(doc);
    const files = doc.getMap('files');
    files.set('junk1', 'just a string');
    const noText = new Y.Map();
    noText.set('name', 'x.py');
    files.set('junk2', noText);
    const badName = new Y.Map();
    badName.set('name', '../../etc/passwd.py');
    badName.set('text', new Y.Text('boom'));
    files.set('junk3', badName);
    expect(names(doc)).toEqual(['main.js']);
    expect(getRunPayload(doc, 'junk3')).toBeNull();
  });
});

describe('getRunPayload', () => {
  it('returns the open file and every Python file (so imports work)', () => {
    const doc = new Y.Doc();
    ensureProject(doc);
    createFile(doc, 'helpers.py', { content: 'def hi(): return "hi"' });
    const main = createFile(doc, 'app.py', { content: 'import helpers\nprint(helpers.hi())' });
    const payload = getRunPayload(doc, main.id);
    expect(payload.language).toBe('python');
    expect(payload.fileName).toBe('app.py');
    expect(payload.code).toBe('import helpers\nprint(helpers.hi())');
    expect(payload.files.map((f) => f.name).sort()).toEqual(['app.py', 'helpers.py']);
  });

  it('JavaScript runs on its own; Python files are still sent along', () => {
    const doc = new Y.Doc();
    ensureProject(doc);
    createFile(doc, 'helpers.py', { content: 'x = 1' });
    const payload = getRunPayload(doc, idOf(doc, 'main.js'));
    expect(payload.language).toBe('javascript');
    expect(payload.files.map((f) => f.name)).toEqual(['helpers.py']);
  });

  it('is null for a file that no longer exists', () => {
    const doc = new Y.Doc();
    ensureProject(doc);
    expect(getRunPayload(doc, 'gone')).toBeNull();
  });

  it('sends the current text, including edits made a moment ago', () => {
    const doc = new Y.Doc();
    ensureProject(doc);
    const f = listFiles(doc)[0];
    f.text.delete(0, f.text.length);
    f.text.insert(0, 'console.log(42)');
    expect(getRunPayload(doc, f.id).code).toBe('console.log(42)');
  });
});
