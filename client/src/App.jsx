import React, { useState } from 'react';
import Lobby from './Lobby.jsx';
import Room from './Room.jsx';

export default function App() {
  const [session, setSession] = useState(null); // { room, user } | null

  if (!session) {
    return <Lobby onEnter={setSession} />;
  }

  return <Room room={session.room} user={session.user} onLeave={() => setSession(null)} />;
}
