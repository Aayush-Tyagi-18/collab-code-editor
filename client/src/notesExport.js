// Turning a study room's notes and goals into a file someone can keep.
//
// Everything here runs in the browser: the notes are already on the person's
// screen, so there is nothing for the server to do. Markdown is a plain file
// download; PDF goes through the browser's own print dialog ("Save as PDF"),
// which handles any language or emoji and needs no extra library.

const pad = (n) => String(n).padStart(2, '0');

// 2026-11-28, in the person's own time zone.
export function exportDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Room codes are already limited to letters, digits, - and _, but strip
// anything else anyway: this ends up in a file name.
export function exportFileName(room, ext, date = exportDate()) {
  const safe = String(room || 'room').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'room';
  return `study-notes-${safe}-${date}.${ext}`;
}

const tidy = (s) => String(s || '').replace(/\r\n?/g, '\n');
// A goal is one line, whatever a modified browser may have stored in it.
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export function hasContent({ notes, goals }) {
  return tidy(notes).trim() !== '' || (goals || []).length > 0;
}

export function buildMarkdown({ notes, goals = [], room = '', date = exportDate() }) {
  const out = ['# Study notes', '', `Room ${room} · ${date}`, ''];
  if (goals.length > 0) {
    out.push('## Goals', '');
    for (const g of goals) {
      const who = g.done && g.doneBy ? ` (done by ${oneLine(g.doneBy)})` : '';
      out.push(`- [${g.done ? 'x' : ' '}] ${oneLine(g.text)}${who}`);
    }
    out.push('');
  }
  out.push('## Notes', '');
  const body = tidy(notes).replace(/\s+$/, '');
  out.push(body || '_(no notes)_');
  return `${out.join('\n')}\n`;
}

const escapeHtml = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// A clean, printable page. The notes are text typed by people in the room, so
// everything is escaped: nothing in them can become markup or a script.
export function buildPrintHtml({ notes, goals = [], room = '', date = exportDate() }) {
  const goalItems = goals
    .map(
      (g) =>
        `<li class="${g.done ? 'done' : ''}"><span class="box">${g.done ? '&#10003;' : ''}</span>` +
        `<span>${escapeHtml(oneLine(g.text))}${
          g.done && g.doneBy ? ` <em>(done by ${escapeHtml(oneLine(g.doneBy))})</em>` : ''
        }</span></li>`
    )
    .join('');
  const body = tidy(notes).replace(/\s+$/, '');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(exportFileName(room, 'pdf', date).replace(/\.pdf$/, ''))}</title>
<style>
  @page { margin: 18mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #111; line-height: 1.6; font-size: 12pt; margin: 0; }
  h1 { font-size: 22pt; margin: 0 0 4px; }
  .meta { color: #555; font-size: 10pt; margin: 0 0 22px; }
  h2 { font-size: 13pt; margin: 22px 0 8px; border-bottom: 1px solid #ccc; padding-bottom: 3px; }
  ul { list-style: none; padding: 0; margin: 0; }
  li { display: flex; gap: 8px; margin: 3px 0; }
  li.done span:last-child { color: #666; text-decoration: line-through; }
  .box { flex: none; width: 12px; height: 12px; margin-top: 5px; border: 1.5px solid #111; font-size: 9pt; line-height: 11px; text-align: center; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font-family: inherit; margin: 0; }
</style></head><body>
<h1>Study notes</h1>
<p class="meta">Room ${escapeHtml(room)} &middot; ${escapeHtml(date)}</p>
${goals.length ? `<h2>Goals</h2><ul>${goalItems}</ul>` : ''}
<h2>Notes</h2>
<pre>${body ? escapeHtml(body) : '(no notes)'}</pre>
</body></html>`;
}

// Saves text as a file. (Browser only.)
export function downloadText(filename, text, mime = 'text/markdown;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Opens the browser's print dialog on a page of our own, using an invisible
// frame, so there is no pop-up window for a blocker to stop. "Save as PDF" is
// one of the destinations in that dialog. Returns false if the frame could not
// be made.
export function printHtml(html) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  const cleanup = () => frame.remove();
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return cleanup();
    win.addEventListener('afterprint', cleanup);
    win.focus();
    win.print();
    setTimeout(cleanup, 120000); // in case the browser never says it has finished
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
  return Boolean(frame.parentNode);
}
