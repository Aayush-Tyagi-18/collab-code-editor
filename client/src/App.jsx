import React, { useEffect, useState } from 'react';
import { supabase } from './supabaseClient.js';
import Landing from './Landing.jsx';
import Auth from './Auth.jsx';
import Lobby from './Lobby.jsx';
import Room from './Room.jsx';
import {
  parseInvitePath,
  roomPath,
  savePendingInvite,
  loadPendingInvite,
  clearPendingInvite
} from './invite.js';

const MODE_KEY = 'collab-mode';
const readMode = () => {
  try {
    return localStorage.getItem(MODE_KEY) === 'study' ? 'study' : 'code';
  } catch {
    return 'code';
  }
};

// An invite link (/r/abc234) has to survive signing in or signing up first,
// so it is remembered as well as read from the address bar.
function initialInvite() {
  const fromUrl = parseInvitePath(window.location.pathname);
  if (fromUrl) {
    savePendingInvite(fromUrl);
    return fromUrl;
  }
  return loadPendingInvite();
}

export default function App() {
  // undefined = still checking for an existing session, null = signed out
  const [authSession, setAuthSession] = useState(undefined);
  const [roomSession, setRoomSession] = useState(null); // { room, user } | null
  const [invite, setInvite] = useState(initialInvite); // room code from an invite link, or null
  // Signed-out visitors see the landing page first. Someone with an invite
  // link goes straight to sign-in: they already know why they are here.
  const [showAuth, setShowAuth] = useState(() => Boolean(invite));
  // 'code' or 'study': the look of the front page and lobby (the landing page's
  // mascot flips it). Inside a room, that room's own kind decides instead.
  const [mode, setModeState] = useState(readMode);
  const setMode = (next) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* not remembered, still applies for now */
    }
  };

  // The page's colours: the study theme is a set of CSS variables switched on
  // by an attribute on <html>. Entering a room sets the mode to that room's
  // kind (see onEnter below), so this covers the room screens as well.
  useEffect(() => {
    const root = document.documentElement;
    if (mode === 'study') root.dataset.theme = 'study';
    else delete root.dataset.theme;
  }, [mode]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setAuthSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthSession(session);
      // Supabase fires this on routine token refreshes too (very often
      // right after switching back to a backgrounded tab, since browsers
      // throttle timers while hidden) -- only an actual sign-out (no
      // session at all) should kick someone out of their room.
      if (!session) {
        setRoomSession(null);
      }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  // Keep the address bar meaningful: inside a room it is that room's invite
  // link, so it can be copied from there; otherwise it shows a pending invite
  // or the plain front page. Not touched until the sign-in check has finished,
  // and any query/hash is preserved, because a confirmation link from
  // Supabase can carry login details there.
  useEffect(() => {
    if (authSession === undefined) return;
    const path = roomSession ? roomPath(roomSession.room) : invite ? roomPath(invite) : '/';
    if (window.location.pathname !== path) {
      window.history.replaceState(null, '', path + window.location.search + window.location.hash);
    }
  }, [authSession, roomSession, invite]);

  const dismissInvite = () => {
    clearPendingInvite();
    setInvite(null);
  };

  if (authSession === undefined) {
    return <div className="auth-loading">Loading…</div>;
  }

  if (!authSession) {
    if (!showAuth) {
      return <Landing onGetStarted={() => setShowAuth(true)} mode={mode} onModeChange={setMode} />;
    }
    return <Auth onAuthed={setAuthSession} inviteRoom={invite} onBack={() => setShowAuth(false)} />;
  }

  if (!roomSession) {
    return (
      <Lobby
        authSession={authSession}
        inviteRoom={invite}
        onInviteDone={dismissInvite}
        onEnter={(session) => {
          dismissInvite(); // whichever room they went into, the invite is used up
          const kind = session.kind === 'study' || session.kind === 'project' ? session.kind : 'code';
          setMode(kind === 'study' ? 'study' : 'code'); // back in the lobby afterwards, it still looks like the last room
          setRoomSession({ ...session, kind });
        }}
      />
    );
  }

  return (
    <Room
      room={roomSession.room}
      kind={roomSession.kind}
      user={roomSession.user}
      authSession={authSession}
      onLeave={() => setRoomSession(null)}
    />
  );
}
