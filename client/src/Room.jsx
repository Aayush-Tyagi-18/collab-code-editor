import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import Editor from './Editor.jsx';
import Sandbox from './Sandbox.jsx';
import VoicePanel from './VoicePanel.jsx';
import ChatPanel from './ChatPanel.jsx';
import { LANGUAGES, DEFAULT_LANGUAGE, getLanguage } from './languages.js';
import { supabase } from './supabaseClient.js';

const SERVER_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:1234';

export default function Room({ room, user, authSession, onLeave }) {
  const ydoc = useMemo(() => new Y.Doc(), [room]);
  const ytext = useMemo(() => ydoc.getText('code'), [ydoc]);
  const ychat = useMemo(() => ydoc.getArray('chat'), [ydoc]);
  const ymeta = useMemo(() => ydoc.getMap('meta'), [ydoc]);

  const [provider, setProvider] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [peers, setPeers] = useState([]);
  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);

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

  // The chosen language is shared state: everyone in the room sees the
  // same language (and highlighting) the moment anyone switches it.
  useEffect(() => {
    const sync = () => setLanguage(getLanguage(ymeta.get('language')));
    sync();
    ymeta.observe(sync);
    return () => ymeta.unobserve(sync);
  }, [ymeta]);

  const handleLanguageChange = (next) => {
    if (next === language) return;
    const prev = getLanguage(ymeta.get('language'));
    const current = ytext.toString();
    ydoc.transact(() => {
      ymeta.set('language', next);
      // Only swap in the new starter code if the buffer is empty or still
      // holds the previous language's untouched template -- never
      // overwrite something someone actually wrote.
      if (current.trim() === '' || current === LANGUAGES[prev].template) {
        ytext.delete(0, ytext.length);
        ytext.insert(0, LANGUAGES[next].template);
      }
    });
  };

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
        <div className="lang-toggle">
          {Object.entries(LANGUAGES).map(([id, l]) => (
            <button
              key={id}
              className={`lang-pill ${language === id ? 'lang-pill--active' : ''}`}
              onClick={() => handleLanguageChange(id)}
            >
              {l.label}
            </button>
          ))}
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
        <button className="signout-btn" onClick={() => supabase.auth.signOut()} title="Sign out">
          Sign out
        </button>
      </header>

      <main className="main">
        <div className="editor-wrap">
          {provider ? (
            <Editor ytext={ytext} awareness={provider.awareness} language={language} />
          ) : (
            <div className="loading">Connecting…</div>
          )}
        </div>
        <Sandbox ytext={ytext} language={language} />
      </main>

      <ChatPanel ychat={ychat} user={user} />
    </div>
  );
}
