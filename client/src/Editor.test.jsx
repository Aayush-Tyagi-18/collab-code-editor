import React from 'react';
import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import Editor from './Editor.jsx';

// jsdom can't measure text, which CodeMirror does when it draws; give it empty answers.
beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
  Range.prototype.getBoundingClientRect = () => rect;
});
afterEach(cleanup);

function parts(text = 'hello') {
  const doc = new Y.Doc();
  const ytext = doc.getText('t');
  ytext.insert(0, text);
  const awareness = new Awareness(doc);
  return { doc, ytext, awareness };
}
const content = (c) => c.querySelector('.cm-content');

describe('Editor read-only mode', () => {
  it('is editable by default', () => {
    const { ytext, awareness } = parts();
    const { container } = render(<Editor ytext={ytext} awareness={awareness} language="notes" />);
    expect(content(container).getAttribute('contenteditable')).toBe('true');
    awareness.destroy();
  });

  it('cannot be typed in when read-only, but still shows the text', () => {
    const { ytext, awareness } = parts('shared text');
    const { container } = render(<Editor ytext={ytext} awareness={awareness} language="brief" readOnly />);
    expect(content(container).getAttribute('contenteditable')).toBe('false');
    expect(content(container).textContent).toContain('shared text');
    awareness.destroy();
  });

  it('switches when the person\'s role changes, without rebuilding the editor', () => {
    const { ytext, awareness } = parts();
    const { container, rerender } = render(<Editor ytext={ytext} awareness={awareness} language="brief" readOnly />);
    const view = container.querySelector('.cm-editor');
    rerender(<Editor ytext={ytext} awareness={awareness} language="brief" readOnly={false} />);
    expect(content(container).getAttribute('contenteditable')).toBe('true');
    expect(container.querySelector('.cm-editor')).toBe(view);
    rerender(<Editor ytext={ytext} awareness={awareness} language="brief" readOnly />);
    expect(content(container).getAttribute('contenteditable')).toBe('false');
    awareness.destroy();
  });

  it('a read-only editor still shows changes other people make', async () => {
    const { ytext, awareness } = parts('one');
    const { container } = render(<Editor ytext={ytext} awareness={awareness} language="brief" readOnly />);
    await act(async () => ytext.insert(3, ' two'));
    expect(content(container).textContent).toContain('one two');
    awareness.destroy();
  });
});
