import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { useRoomState } from './useRoomState.js';
import { updateSettings, decideRequest, describeFailure } from './roomApi.js';

export const SERVER_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:1234';
// ws://host -> http://host, wss://host -> https://host
export const HTTP_URL = SERVER_URL.replace(/^ws/, 'http');

// Everything a room needs that does not depend on what kind of room it is:
// the live connection to the room's document, the separate chat connection,
// who else is here, the server's moderation state, and the host's actions.
// Both the coding room and the study room are built on this.
export function useRoomSession({ room, user, authSession }) {
  const ydoc = useMemo(() => new Y.Doc(), [room]);

  const [provider, setProvider] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [synced, setSynced] = useState(false);
  const [peerStates, setPeerStates] = useState([]); // [{ user, file, self }] for everyone in the room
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
    // The room's existing content arrives with the first sync; rooms that
    // build on it (the project's files) must wait for it (see useProject).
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
  const { state: roomState, refresh, denied } = useRoomState({ baseUrl: HTTP_URL, getToken, room });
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
  const toggleLock = () => runOwnerAction(() => updateSettings(apiCtx(), room, { locked: !roomState.locked }));
  const toggleChat = () =>
    runOwnerAction(() => updateSettings(apiCtx(), room, { chatDisabled: !roomState.chatDisabled }));
  const answerRequest = (userId, decision) => runOwnerAction(() => decideRequest(apiCtx(), room, userId, decision));

  return {
    ydoc,
    provider,
    status,
    synced,
    peerStates,
    ychat,
    chatProvider,
    getToken,
    roomState,
    refresh,
    removed: denied, // the server no longer lets this person into the room
    isOwner,
    chatDisabled,
    busy,
    actionError,
    toggleLock,
    toggleChat,
    answerRequest
  };
}
