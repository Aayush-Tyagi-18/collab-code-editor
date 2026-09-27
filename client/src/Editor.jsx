import React, { useEffect, useRef } from 'react'; 
import * as Y from 'yjs';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { defaultKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { yCollab } from 'y-codemirror.next';

// Binds a CodeMirror 6 instance to a shared Y.Text, so every keystroke
// is synced through Yjs's CRDT (yCollab) instead of local-only state.
// yCollab also renders remote cursors/selections automatically.
export default function Editor({ ytext, awareness, userColor }) {
  const containerRef = useRef(null);
  const viewRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const state = EditorState.create({
      doc: ytext.toString(),
      extensions: [
        keymap.of(defaultKeymap),
        javascript(),
        yCollab(ytext, awareness, { undoManager: new Y.UndoManager(ytext) }),
        EditorView.theme({
          '&': { height: '100%', fontSize: '14px' },
          '.cm-scroller': { fontFamily: 'ui-monospace, Menlo, monospace' },
          '.cm-content': { caretColor: '#ffffff' },
          '.cm-cursor, .cm-cursor-primary': { borderLeftColor: '#ffffff', borderLeftWidth: '2px' }
        })
      ]
    });

    const view = new EditorView({ state, parent: containerRef.current });
    viewRef.current = view;

    return () => view.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ytext, awareness]);

  return <div className="editor-pane" ref={containerRef} />;
}
