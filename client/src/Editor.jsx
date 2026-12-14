import React, { useEffect, useRef } from 'react';
import * as Y from 'yjs';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState, Compartment } from '@codemirror/state';
import { defaultKeymap } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { yCollab } from 'y-codemirror.next';
import { LANGUAGES, getLanguage } from './languages.js';

const chrome = EditorView.theme(
  {
    '&': { height: '100%', fontSize: '14px', backgroundColor: 'var(--bg-void)', color: 'var(--text)' },
    '.cm-content': {
      caretColor: '#ffffff',
      fontFamily: "'JetBrains Mono', ui-monospace, Menlo, monospace",
      padding: '14px 0'
    },
    '.cm-scroller': { fontFamily: "'JetBrains Mono', ui-monospace, monospace" },
    '.cm-cursor, .cm-cursor-primary': { borderLeftColor: '#ffffff', borderLeftWidth: '2px' },
    '.cm-gutters': { backgroundColor: 'var(--bg-void)', color: 'var(--text-faint)', border: 'none' },
    '.cm-activeLine': { backgroundColor: 'rgba(255, 107, 91, 0.06)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(255, 107, 91, 0.06)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'rgba(78, 168, 222, 0.25) !important'
    },
    '.cm-matchingBracket': { backgroundColor: 'rgba(255, 209, 102, 0.22)', outline: '1px solid var(--sun)' }
  },
  { dark: true }
);

const syntax = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--sky)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--mint)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--sun)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--violet)' },
  { tag: t.comment, color: 'var(--text-faint)', fontStyle: 'italic' },
  { tag: [t.className, t.typeName], color: 'var(--pink)' },
  { tag: t.operator, color: 'var(--pink)' },
  { tag: t.propertyName, color: 'var(--sky)' },
  { tag: t.variableName, color: 'var(--text)' },
  { tag: t.punctuation, color: 'var(--text-muted)' },
  { tag: t.invalid, color: 'var(--coral)' }
]);

// Binds a CodeMirror 6 instance to a shared Y.Text, so every keystroke is
// synced through Yjs's CRDT (yCollab). The language extension lives in a
// Compartment so switching JS <-> Python swaps highlighting live without
// recreating the editor or losing the collaborative binding.
// A read-only editor still shows everyone's changes and cursors; it just can't be typed in.
const readOnlyExt = (r) => [EditorState.readOnly.of(r), EditorView.editable.of(!r)];

export default function Editor({ ytext, awareness, language, readOnly = false }) {
  const containerRef = useRef(null);
  const viewRef = useRef(null);
  const langCompartment = useRef(new Compartment());
  const languageRef = useRef(language);
  languageRef.current = language;
  const readOnlyCompartment = useRef(new Compartment());
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  useEffect(() => {
    if (!containerRef.current) return;

    const undoManager = new Y.UndoManager(ytext);

    const state = EditorState.create({
      doc: ytext.toString(),
      extensions: [
        keymap.of(defaultKeymap),
        langCompartment.current.of(LANGUAGES[getLanguage(languageRef.current)].cm()),
        readOnlyCompartment.current.of(readOnlyExt(readOnlyRef.current)),
        chrome,
        syntaxHighlighting(syntax),
        yCollab(ytext, awareness, { undoManager })
      ]
    });

    const view = new EditorView({ state, parent: containerRef.current });
    viewRef.current = view;

    return () => view.destroy();
  }, [ytext, awareness]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: readOnlyCompartment.current.reconfigure(readOnlyExt(readOnly))
    });
  }, [readOnly]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: langCompartment.current.reconfigure(LANGUAGES[getLanguage(language)].cm())
    });
  }, [language]);

  return <div className="editor-pane" ref={containerRef} />;
}
