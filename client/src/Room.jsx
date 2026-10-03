import React, { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import Editor from './Editor.jsx';
import Sandbox from './Sandbox.jsx';
import VoicePanel from './VoicePanel.jsx';
import ChatPanel from './ChatPanel.jsx';

const SERVER_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:1234';

export default function Room({ room, user, onLeave }) {
  const ydoc = useMemo(() => new Y.Doc(), [room]);
  const [provider, setProvider] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [peers, setPeers] = useState([]);

  useEffect(() => {
    const wsProvider = new WebsocketProvider(SERVER_URL, room, ydoc);
    wsProvider.awareness.setLocalStateField('user', user);

    wsProvider.on('status', ({ status }) => setStatus(status));

    const updatePeers = () => {
      const states = Array.from(wsProvider.awareness.getStates().values());
      setPeers(states.map((s) => s.user).filter(Boolean));
    };
    wsProvider.awareness.on('change', updatePeers);
    updatePeers();

    setProvider(wsProvider);

    return () => {
      wsProvider.awareness.off('change', updatePeers);
      wsProvider.destroy();
    };
  }, [room, ydoc, user]);

  const ytext = useMemo(() => ydoc.getText('code'), [ydoc]);
  const ychat = useMemo(() => ydoc.getArray('chat'), [ydoc]);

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
        <span className={`live-badge ${status}`}>
          <span className="live-dot" />
          {status === 'connected' ? 'Live' : 'Connecting'}
        </span>
        <div className="peers">
          {peers.map((p, i) => (
            <span
              key={i}
              className="peer-avatar"
              style={{ backgroundColor: p.color }}
              title={p.name}
            >
              {initials(p.name)}
            </span>
          ))}
        </div>
        {provider && <VoicePanel awareness={provider.awareness} user={user} />}
      </header>

      <main className="main">
        <div className="editor-wrap">
          {provider ? (
            <Editor ytext={ytext} awareness={provider.awareness} userColor={user.color} />
          ) : (
            <div className="loading">Connecting…</div>
          )}
        </div>
        <Sandbox ytext={ytext} />
      </main>

      <ChatPanel ychat={ychat} user={user} />
    </div>
  );
}
