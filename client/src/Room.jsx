import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import Editor from './Editor.jsx';
import Sandbox from './Sandbox.jsx';
import VoicePanel from './VoicePanel.jsx';
import ChatPanel from './ChatPanel.jsx';
import { LANGUAGES, DEFAULT_LANGUAGE, getLanguage } from './languages.js';
import { supabase } from './supabaseClient.js';
import OwnerControls from './OwnerControls.jsx';
import { useRoomState } from './useRoomState.js';
import { updateSettings, decideRequest, describeFailure } from './roomApi.js';
import InviteButton from './InviteButton.jsx';

const SERVER_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:1234';
// ws://host -> http://host, wss://host -> https://host
const HTTP_URL = SERVER_URL.replace(/^ws/, 'http');

export default function Room({ room, user, authSession, onLeave }) {
  const ydoc = useMemo(() => new Y.Doc(), [room]);
  const ytext = useMemo(() => ydoc.getText('code'), [ydoc]);
  const ymeta = useMemo(() => ydoc.getMap('meta'), [ydoc]);

  const [provider, setProvider] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [peers, setPeers] = useState([]);
  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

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
          <InviteButton room={room} />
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
        {roomState && roomState.locked && (
          <span className="lock-pill" title="New people have to ask to join">
             Locked
          </span>
        )}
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
        <div className="editor-wrap">
          {provider ? (
            <Editor ytext={ytext} awareness={provider.awareness} language={language} />
          ) : (
            <div className="loading">Connecting…</div>
          )}
        </div>
        <Sandbox ytext={ytext} language={language} />
      </main>

      <ChatPanel ychat={ychat} user={user} chatDisabled={chatDisabled} isOwner={isOwner} />
    </div>
  );
}
