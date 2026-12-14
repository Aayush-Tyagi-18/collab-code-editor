import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Editor from './Editor.jsx';
import Sandbox from './Sandbox.jsx';
import ChatPanel from './ChatPanel.jsx';
import AiPanel from './AiPanel.jsx';
import FileTree from './FileTree.jsx';
import Tour from './Tour.jsx';
import RoomTopBar from './RoomTopBar.jsx';
import StudyRoom from './StudyRoom.jsx';
import ProjectRoom from './ProjectRoom.jsx';
import { useRoomSession, HTTP_URL } from './useRoomSession.js';
import { useProject } from './useProject.js';
import { getRunPayload, listFiles } from './projectFiles.js';
import { restoreText } from './aiRevert.js';

const TREE_KEY = 'collab-files-collapsed';
const PANE_KEY = 'collab-output-width';
const PANE_DEFAULT = 380;
const PANE_MIN = 260;
const RAIL_BADGE = { javascript: 'JS', python: 'PY' };

const readStored = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeStored = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the setting just won't be remembered */
  }
};
const clampPane = (w) => Math.max(PANE_MIN, Math.min(w, Math.round(window.innerWidth * 0.7)));

// A coding room: several files, a runner, Bit as a pair programmer.
function CodeRoom({ room, user, authSession, onLeave }) {
  const session = useRoomSession({ room, user, authSession });
  const { ydoc, provider, synced, peerStates, ychat, getToken, isOwner, chatDisabled } = session;

  // Layout preferences, remembered per browser.
  const [treeOpen, setTreeOpen] = useState(() => readStored(TREE_KEY) !== '1');
  const [paneW, setPaneW] = useState(() => {
    const saved = Number(readStored(PANE_KEY));
    return saved >= PANE_MIN ? saved : PANE_DEFAULT;
  });
  useEffect(() => writeStored(TREE_KEY, treeOpen ? '0' : '1'), [treeOpen]);
  useEffect(() => writeStored(PANE_KEY, String(paneW)), [paneW]);

  const toggleTree = useCallback(() => setTreeOpen((o) => !o), []);

  // Ctrl/Cmd+B shows or hides the file list (not while typing in a text box).
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'b') return;
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      toggleTree();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleTree]);

  // Drag the divider to resize the output panel; double-click resets it.
  const startDrag = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = paneW;
    const move = (ev) => setPaneW(clampPane(startW + (startX - ev.clientX)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('is-resizing');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    document.body.classList.add('is-resizing');
  };
  const onResizerKey = (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPaneW((w) => clampPane(w + 24));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPaneW((w) => clampPane(w - 24));
    }
  };

  // The project: several files in the shared document. Each person has their
  // own open file; the language comes from the file's extension.
  const project = useProject(ydoc, synced);
  const activeId = project.active ? project.active.id : null;

  // Tell everyone which file this person is in: it drives the dots in the
  // file list (cursors already only show for people in the same file).
  useEffect(() => {
    if (provider) provider.awareness.setLocalStateField('file', activeId);
  }, [provider, activeId]);

  const presence = useMemo(() => {
    const byFile = {};
    for (const p of peerStates) {
      if (p.self || !p.file) continue;
      (byFile[p.file] = byFile[p.file] || []).push(p.user);
    }
    return byFile;
  }, [peerStates]);

  const getRun = useCallback(() => (activeId ? getRunPayload(ydoc, activeId) : null), [ydoc, activeId]);

  // "Undo" for an AI edit: only works if nobody has touched the file since.
  const revertAiEdit = useCallback(
    (fileId, before, after) => {
      const file = listFiles(ydoc).find((f) => f.id === fileId);
      return Boolean(file) && restoreText(file.text, before, after);
    },
    [ydoc]
  );

  return (
    <div className="app">
      <RoomTopBar kind="code" room={room} user={user} authSession={authSession} onLeave={onLeave} session={session} />

      <main className="main">
        {treeOpen ? (
          <FileTree
            files={project.files}
            activeId={activeId}
            presence={presence}
            notice={project.notice}
            onSelect={project.select}
            onCreate={project.create}
            onRename={project.rename}
            onDelete={project.remove}
            onCollapse={toggleTree}
          />
        ) : (
          <nav className="tree-rail" aria-label="Project files (collapsed)">
            <button className="rail-toggle" onClick={toggleTree} aria-label="Show files" title="Show files (Ctrl+B)">
              ›
            </button>
            {project.files.map((f) => {
              const here = presence[f.id] || [];
              return (
                <button
                  key={f.id}
                  className={`rail-file rail-file--${f.language} ${f.id === activeId ? 'rail-file--active' : ''}`}
                  onClick={() => project.select(f.id)}
                  aria-label={f.name}
                  aria-current={f.id === activeId ? 'true' : undefined}
                  title={f.name}
                >
                  {RAIL_BADGE[f.language]}
                  {here.length > 0 && <span className="rail-dot" style={{ backgroundColor: here[0].color }} />}
                </button>
              );
            })}
          </nav>
        )}
        <div className="editor-wrap">
          {provider && project.active ? (
            <Editor
              ytext={project.active.text}
              awareness={provider.awareness}
              language={project.active.language}
            />
          ) : (
            <div className="loading">{provider ? 'Loading project…' : 'Connecting…'}</div>
          )}
        </div>
        <div
          className="resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize output panel"
          tabIndex={0}
          onPointerDown={startDrag}
          onDoubleClick={() => setPaneW(PANE_DEFAULT)}
          onKeyDown={onResizerKey}
        />
        <div className="sandbox-shell" style={{ width: paneW }}>
          <Sandbox
            language={project.active ? project.active.language : 'javascript'}
            fileName={project.active ? project.active.name : ''}
            getRun={getRun}
          />
        </div>
      </main>

      <AiPanel
        baseUrl={HTTP_URL}
        getToken={getToken}
        room={room}
        fileId={activeId}
        fileName={project.active ? project.active.name : ''}
        onRevert={revertAiEdit}
      />
      <ChatPanel ychat={ychat} user={user} chatDisabled={chatDisabled} isOwner={isOwner} />
      <Tour />
    </div>
  );
}

// `kind` comes from the server's door ('code' | 'study'); anything else is a
// coding room, which is also what rooms from before study rooms existed are.
export default function Room({ kind = 'code', ...props }) {
  if (kind === 'study') return <StudyRoom {...props} />;
  if (kind === 'project') return <ProjectRoom {...props} />;
  return <CodeRoom {...props} />;
}
