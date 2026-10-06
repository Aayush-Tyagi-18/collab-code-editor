import React, { useEffect, useState } from 'react';
import { supabase } from './supabaseClient.js';
import Auth from './Auth.jsx';
import Lobby from './Lobby.jsx';
import Room from './Room.jsx';

export default function App() {
  // undefined = still checking for an existing session, null = signed out
  const [authSession, setAuthSession] = useState(undefined);
  const [roomSession, setRoomSession] = useState(null); // { room, user } | null

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setAuthSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthSession(session);
      setRoomSession(null); // signing out while in a room should drop back to Auth, not Room
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  if (authSession === undefined) {
    return <div className="auth-loading">Loading…</div>;
  }

  if (!authSession) {
    return <Auth onAuthed={setAuthSession} />;
  }

  if (!roomSession) {
    return <Lobby onEnter={setRoomSession} authSession={authSession} />;
  }

  return (
    <Room
      room={roomSession.room}
      user={roomSession.user}
      authSession={authSession}
      onLeave={() => setRoomSession(null)}
    />
  );
}
