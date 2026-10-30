import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { restoreText } from './aiRevert.js';

const textOf = (s) => {
  const doc = new Y.Doc();
  const t = doc.getText('t');
  t.insert(0, s);
  return t;
};

describe('restoreText', () => {
  it('puts the file back when nobody has touched it since', () => {
    const t = textOf('count = 1\nprint(count)\n');
    expect(restoreText(t, 'x = 1\nprint(x)\n', 'count = 1\nprint(count)\n')).toBe(true);
    expect(t.toString()).toBe('x = 1\nprint(x)\n');
  });

  it('refuses, and changes nothing, if someone has edited the file since', () => {
    const t = textOf('count = 1\n# my own note\n');
    expect(restoreText(t, 'x = 1\n', 'count = 1\n')).toBe(false);
    expect(t.toString()).toBe('count = 1\n# my own note\n');
  });

  it('handles added and removed text, and whole-file replacements', () => {
    const cases = [
      ['a\nb\n', 'a\nINSERTED\nb\n'],
      ['a\nb\nc\n', 'a\nc\n'],
      ['one', 'completely different'],
      ['same', 'same']
    ];
    for (const [before, after] of cases) {
      const t = textOf(after);
      expect(restoreText(t, before, after)).toBe(true);
      expect(t.toString()).toBe(before);
    }
  });

  it('only touches the part that differs, so a cursor elsewhere in the file keeps its place', () => {
    const t = textOf('top\nNEW middle\nbottom\n');
    const cursor = Y.createRelativePositionFromTypeIndex(t, t.toString().indexOf('bottom'));
    restoreText(t, 'top\nold middle\nbottom\n', 'top\nNEW middle\nbottom\n');
    const abs = Y.createAbsolutePositionFromRelativePosition(cursor, t.doc);
    expect(t.toString().slice(abs.index)).toBe('bottom\n');
  });
});
