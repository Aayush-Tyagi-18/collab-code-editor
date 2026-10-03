import React, { useEffect, useRef } from 'react';
import * as Y from 'yjs';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { defaultKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { yCollab } from 'y-codemirror.next';

// Visual chrome: background, gutters, selection, caret. Colors are CSS
// custom properties so this stays in sync with the rest of the app's
// palette defined in styles.css (--bg-void, --text, etc.).
const chrome = EditorView.theme(
  {
    '&': {
      height: '100%',
      fontSize: '14px',
      backgroundColor: 'var(--bg-void)',
      color: 'var(--text)'
    },
    '.cm-content': {
      caretColor: '#ffffff',
      fontFamily: "'JetBrains Mono', ui-monospace, Menlo, monospace",
      padding: '14px 0'
    },
    '.cm-scroller': { fontFamily: "'JetBrains Mono', ui-monospace, monospace" },
    '.cm-cursor, .cm-cursor-primary': { borderLeftColor: '#ffffff', borderLeftWidth: '2px' },
    '.cm-gutters': {
      backgroundColor: 'var(--bg-void)',
      color: 'var(--text-faint)',
      border: 'none'
    },
    '.cm-activeLine': { backgroundColor: 'rgba(122, 162, 247, 0.06)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(122, 162, 247, 0.06)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'rgba(122, 162, 247, 0.22) !important'
    },
    '.cm-matchingBracket': {
      backgroundColor: 'rgba(224, 175, 104, 0.22)',
      outline: '1px solid var(--gold)'
    }
  },
  { dark: true }
);

// Actual syntax colors. This is the main fix for the editor looking
// unstyled: without this, JavaScript highlighting falls back to
// CodeMirror's default light-mode palette, which clashes hard against a
// dark app shell.
const syntax = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--blue)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--green)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--gold)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--violet)' },
  { tag: t.comment, color: 'var(--text-faint)', fontStyle: 'italic' },
  { tag: [t.className, t.typeName], color: 'var(--cyan)' },
  { tag: t.operator, color: 'var(--cyan)' },
  { tag: t.propertyName, color: 'var(--blue)' },
  { tag: t.variableName, color: 'var(--text)' },
  { tag: t.punctuation, color: 'var(--text-muted)' },
  { tag: t.invalid, color: 'var(--red)' }
]);

// Binds a CodeMirror 6 instance to a shared Y.Text, so every keystroke
// is synced through Yjs's CRDT (yCollab) instead of local-only state.
export default function Editor({ ytext, awareness, userColor }) {
  const containerRef = useRef(null);
  const viewRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const undoManager = new Y.UndoManager(ytext);

    const state = EditorState.create({
      doc: ytext.toString(),
      extensions: [
        keymap.of(defaultKeymap),
        javascript(),
        chrome,
        syntaxHighlighting(syntax),
        yCollab(ytext, awareness, { undoManager })
      ]
    });

    const view = new EditorView({ state, parent: containerRef.current });
    viewRef.current = view;

    return () => view.destroy();
  }, [ytext, awareness]);

  return <div className="editor-pane" ref={containerRef} />;
}
