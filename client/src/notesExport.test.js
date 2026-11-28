import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  exportDate, exportFileName, hasContent, buildMarkdown, buildPrintHtml, downloadText, printHtml
} from './notesExport.js';

// jsdom's Blob can't be read back (and FileReader hangs under fake timers), so remember what went in.
const trackBlobs = () => {
  const Real = globalThis.Blob;
  const made = [];
  globalThis.Blob = class extends Real {
    constructor(parts, opts) {
      super(parts, opts);
      made.push(parts.join(''));
    }
  };
  return { made, restore: () => (globalThis.Blob = Real) };
};

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('names and dates', () => {
  it('formats the date in the local time zone, zero padded', () => {
    expect(exportDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(exportDate(new Date(2026, 10, 28))).toBe('2026-11-28');
  });
  it('builds a safe file name from the room code', () => {
    expect(exportFileName('abc234', 'md', '2026-11-28')).toBe('study-notes-abc234-2026-11-28.md');
    expect(exportFileName('../../evil name', 'pdf', 'd')).toBe('study-notes-evilname-d.pdf');
    expect(exportFileName('', 'md', 'd')).toBe('study-notes-room-d.md');
    expect(exportFileName('///', 'md', 'd')).toBe('study-notes-room-d.md');
  });
});

describe('hasContent', () => {
  it('is false for blank notes and no goals, true for either', () => {
    expect(hasContent({ notes: '  \n ', goals: [] })).toBe(false);
    expect(hasContent({ notes: '', goals: undefined })).toBe(false);
    expect(hasContent({ notes: 'hi', goals: [] })).toBe(true);
    expect(hasContent({ notes: '', goals: [{ text: 'x' }] })).toBe(true);
  });
});

describe('buildMarkdown', () => {
  it('has a title, room and date, the goals as a checklist, and the notes as written', () => {
    const md = buildMarkdown({
      notes: 'Photosynthesis\n\n  indented line\n',
      goals: [
        { text: 'finish chapter 4', done: true, doneBy: 'Sam' },
        { text: 'make cards', done: false, doneBy: '' }
      ],
      room: 'abc234',
      date: '2026-11-28'
    });
    expect(md).toBe(
      '# Study notes\n\nRoom abc234 · 2026-11-28\n\n## Goals\n\n- [x] finish chapter 4 (done by Sam)\n- [ ] make cards\n\n## Notes\n\nPhotosynthesis\n\n  indented line\n'
    );
  });
  it('leaves out the goals section when there are none, and says so when there are no notes', () => {
    const md = buildMarkdown({ notes: '', goals: [], room: 'r', date: 'd' });
    expect(md).not.toMatch(/## Goals/);
    expect(md).toMatch(/_\(no notes\)_/);
  });
  it('keeps a goal on one line and normalises Windows line endings', () => {
    const md = buildMarkdown({ notes: 'a\r\nb\r\n', goals: [{ text: 'one\n## injected', done: false }], room: 'r', date: 'd' });
    expect(md).toContain('- [ ] one ## injected');
    expect(md).not.toContain('\r');
    expect(md.endsWith('a\nb\n')).toBe(true);
  });
});

describe('buildPrintHtml', () => {
  it('escapes everything typed by people, so notes can never become markup or a script', () => {
    const html = buildPrintHtml({
      notes: '<script>alert(1)</script> & "quotes"',
      goals: [{ text: '<img src=x onerror=alert(2)>', done: true, doneBy: '<b>Sam</b>' }],
      room: '<room>',
      date: 'd'
    });
    expect(html).not.toMatch(/<script>alert/);
    expect(html).not.toMatch(/<img src/);
    expect(html).not.toMatch(/<b>Sam/);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;');
    expect(html).toContain('Room &lt;room&gt;');
  });
  it('shows goals with ticks, and a placeholder for empty notes', () => {
    const html = buildPrintHtml({ notes: '', goals: [{ text: 'done thing', done: true, doneBy: 'Ava' }, { text: 'todo', done: false }], room: 'r', date: 'd' });
    expect(html).toContain('class="done"');
    expect(html).toContain('(done by Ava)');
    expect(html).toContain('(no notes)');
  });
  it('omits the goals heading with no goals', () => {
    expect(buildPrintHtml({ notes: 'x', goals: [], room: 'r', date: 'd' })).not.toMatch(/<h2>Goals/);
  });
});

describe('downloadText', () => {
  it('downloads a file with the given name and contents, then releases the link', async () => {
    vi.useFakeTimers();
    const blobs = trackBlobs();
    URL.createObjectURL = vi.fn(() => 'blob:fake');
    URL.revokeObjectURL = vi.fn();
    const clicked = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      clicked.push({ href: this.href, download: this.download });
    });
    downloadText('notes.md', '# hi');
    expect(clicked).toEqual([{ href: 'blob:fake', download: 'notes.md' }]);
    expect(blobs.made).toEqual(['# hi']);
    blobs.restore();
    expect(document.querySelector('a[download]')).toBeNull();
    vi.advanceTimersByTime(10000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
    vi.useRealTimers();
  });
});

describe('printHtml', () => {
  it('uses a hidden frame, prints it once loaded, and removes it afterwards', () => {
    const printed = vi.fn();
    expect(printHtml('<p>hi</p>')).toBe(true);
    const frame = document.querySelector('iframe');
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    expect(frame.srcdoc).toBe('<p>hi</p>');
    const handlers = {};
    Object.defineProperty(frame, 'contentWindow', {
      configurable: true,
      value: { focus() {}, print: printed, addEventListener: (e, fn) => (handlers[e] = fn) }
    });
    frame.onload();
    expect(printed).toHaveBeenCalledTimes(1);
    handlers.afterprint();
    expect(document.querySelector('iframe')).toBeNull();
  });
});
