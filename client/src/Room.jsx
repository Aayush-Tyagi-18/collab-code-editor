import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import Editor from './Editor.jsx';
import Sandbox from './Sandbox.jsx';
import VoicePanel from './VoicePanel.jsx';
import ChatPanel from './ChatPanel.jsx';
import AiPanel from './AiPanel.jsx';
import FileTree from './FileTree.jsx';
import InviteButton from './InviteButton.jsx';
import Tour from './Tour.jsx';
import { supabase } from './supabaseClient.js';
import OwnerControls from './OwnerControls.jsx';
import { useRoomState } from './useRoomState.js';
import { useProject } from './useProject.js';
import { getRunPayload, listFiles } from './projectFiles.js';
import { restoreText } from './aiRevert.js';
import { updateSettings, decideRequest, describeFailure } from './roomApi.js';

const SERVER_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:1234';
// ws://host -> http://host, wss://host -> https://host
const HTTP_URL = SERVER_URL.replace(/^ws/, 'http');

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

export default function Room({ room, user, authSession, onLeave }) {
  const ydoc = useMemo(() => new Y.Doc(), [room]);

  const [provider, setProvider] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [synced, setSynced] = useState(false);
  const [peerStates, setPeerStates] = useState([]); // [{ user, file }] for everyone else in the room
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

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

  // Supabase refreshes the access token periodically (often right when a
  // backgrounded tab regains focus). We only need the token at the moment
  // of connecting -- the server doesn't re-check it per message, only at
  // the initial upgrade -- so a ref lets the effect below read the latest
  // token without re-running (and tearing down the live connection) every
  // time a refresh hands us a new session object.
  const authSessionRef = useRef(authSession);
  authSessionRef.current = authSession;

  useEffect(() => {
    // The server checks this token before allowing the connection, so an
    // unauthenticated client can't open a sync session at all, not just
    // "can't see the UI for it."
    const wsProvider = new WebsocketProvider(SERVER_URL, room, ydoc, {
      params: { token: authSessionRef.current.access_token }
    });
    wsProvider.awareness.setLocalStateField('user', user);

    wsProvider.on('status', ({ status }) => setStatus(status));
    // The project's files are only created once the room's existing content
    // has arrived from the server (see useProject).
    wsProvider.on('sync', (isSynced) => setSynced(Boolean(isSynced)));
    setSynced(Boolean(wsProvider.synced));

    const updatePeers = () => {
      const mine = wsProvider.awareness.clientID;
      const states = Array.from(wsProvider.awareness.getStates().entries());
      setPeerStates(
        states
          .filter(([, s]) => s && s.user)
          .map(([clientId, s]) => ({ user: s.user, file: s.file || null, self: clientId === mine }))
      );
    };
    wsProvider.awareness.on('change', updatePeers);
    updatePeers();

    setProvider(wsProvider);

    return () => {
      wsProvider.awareness.off('change', updatePeers);
      wsProvider.destroy();
      // provider.destroy() doesn't stop awareness' internal 3s timer, so a
      // timer would otherwise keep running for every room ever visited.
      wsProvider.awareness.destroy();
    };
  }, [room, ydoc, user]);

  // Chat lives in its own document ("<room>~chat") so the server can make it
  // read-only as a whole when the host turns chat off.
  const chatDoc = useMemo(() => new Y.Doc(), [room]);
  const ychat = useMemo(() => chatDoc.getArray('chat'), [chatDoc]);
  const [chatProvider, setChatProvider] = useState(null);

  useEffect(() => {
    const p = new WebsocketProvider(SERVER_URL, `${room}~chat`, chatDoc, {
      params: { token: authSessionRef.current.access_token }
    });
    setChatProvider(p);
    return () => {
      p.destroy();
      p.awareness.destroy();
    };
  }, [room, chatDoc]);

  // Moderation state comes from the server, not from the shared document:
  // a modified browser can write anything into the document, but it can't
  // change what the server reports here.
  const getToken = useCallback(() => authSessionRef.current.access_token, []);
  const { state: roomState, refresh } = useRoomState({ baseUrl: HTTP_URL, getToken, room });
  const isOwner = Boolean(roomState && roomState.isOwner);
  const chatDisabled = Boolean(roomState && roomState.chatDisabled);

  // When chat is switched back on, reconnect it. Anything a guest typed in
  // the instant before it was switched off was dropped by the server, and
  // reconnecting makes the two sides compare notes and resync.
  const wasChatDisabled = useRef(false);
  useEffect(() => {
    if (wasChatDisabled.current && !chatDisabled && chatProvider) {
      chatProvider.disconnect();
      chatProvider.connect();
    }
    wasChatDisabled.current = chatDisabled;
  }, [chatDisabled, chatProvider]);

  const runOwnerAction = async (action) => {
    setBusy(true);
    const res = await action();
    setActionError(res.ok ? '' : describeFailure(res));
    await refresh();
    setBusy(false);
  };
  const apiCtx = () => ({ baseUrl: HTTP_URL, token: authSessionRef.current.access_token });
  const toggleLock = () =>
    runOwnerAction(() => updateSettings(apiCtx(), room, { locked: !roomState.locked }));
  const toggleChat = () =>
    runOwnerAction(() => updateSettings(apiCtx(), room, { chatDisabled: !roomState.chatDisabled }));
  const answerRequest = (userId, decision) =>
    runOwnerAction(() => decideRequest(apiCtx(), room, userId, decision));

  // The project: several files in the shared document. Each person has their
  // own open file; the language comes from the file's extension.
  const project = useProject(ydoc, synced);
  const activeId = project.active ? project.active.id : null;

  // Tell everyone which file this person is in: it drives the dots in the
  // file list (cursors already only show for people in the same file).
  useEffect(() => {
    if (provider) provider.awareness.setLocalStateField('file', activeId);
  }, [provider, activeId]);

  const peers = peerStates.map((p) => p.user);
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

  const initials = (name) => (name || '?').slice(0, 2).toUpperCase();

  return (
    <div className="app">
      <header className="topbar">
        <button className="leave-btn" onClick={onLeave} title="Back to lobby">
          ← Lobby
        </button>
        <div className="brand">collab</div>
        <div className="room-info">
          room <code>{room}</code>
        </div>
        <InviteButton room={room} />
        <span className={`live-badge ${status}`}>
          <span className="live-dot" />
          {status === 'connected' ? 'Live' : 'Connecting'}
        </span>
        {roomState && roomState.locked && (
          <span className="lock-pill" title="New people have to ask to join">
            🔒 Locked
          </span>
        )}
        <div className="peers">
          {peers.map((p, i) => (
            <span
              key={i}
              className={`peer-avatar ${p.isAI ? 'peer-avatar--ai' : ''}`}
              style={{ backgroundColor: p.color }}
              title={p.isAI ? `${p.name} (AI helper)` : p.name}
            >
              {p.isAI ? '✨' : initials(p.name)}
            </span>
          ))}
        </div>
        {provider && <VoicePanel
            awareness={provider.awareness}
            user={user}
            httpUrl={HTTP_URL}
            authSession={authSession}
          />}
        {isOwner && (
          <OwnerControls
            state={roomState}
            busy={busy}
            error={actionError}
            onToggleLock={toggleLock}
            onToggleChat={toggleChat}
            onAdmit={(id) => answerRequest(id, 'admit')}
            onDeny={(id) => answerRequest(id, 'deny')}
          />
        )}
        <button className="signout-btn" onClick={() => supabase.auth.signOut()} title="Sign out">
          Sign out
        </button>
      </header>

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
