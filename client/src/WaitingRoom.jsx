import React, { useEffect, useRef, useState } from 'react';
import Mascot from './Mascot.jsx';
import { getAccess, joinRoom } from './roomApi.js';

const POLL_MS = 2000;

// Shown to someone knocking on a locked room. Asks the server every couple
// of seconds whether the host has let them in.
export default function WaitingRoom({ room, name, baseUrl, token, onAllowed, onCancel }) {
  const [phase, setPhase] = useState('waiting'); // waiting | denied | missing

  // Always read the latest token/callback without restarting the polling.
  const live = useRef({ token, onAllowed });
  live.current = { token, onAllowed };

  useEffect(() => {
    let stopped = false;
    const ctx = () => ({ baseUrl, token: live.current.token });

    async function check() {
      const res = await getAccess(ctx(), room);
      if (stopped || !res.ok) return; // a hiccup: just try again next time
      const status = res.data.status;
      if (status === 'allowed') {
        stopped = true;
        live.current.onAllowed(res.data.kind); // so they land in the right kind of room
      } else if (status === 'denied') {
        stopped = true;
        setPhase('denied');
      } else if (status === 'not-found') {
        stopped = true;
        setPhase('missing');
      } else if (status === 'locked') {
        // The server no longer has our request (it restarted, or it timed
        // out) -- knock again rather than wait forever.
        await joinRoom(ctx(), room, name);
      }
    }

    check();
    const id = setInterval(() => {
      if (!stopped) check();
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [room, name, baseUrl]);

  const copy = {
    waiting: ['Waiting for the host', "They've been told you're at the door. You'll be let in as soon as they say yes."],
    denied: ['Not this time', 'The host declined your request to join.'],
    missing: ['Room not found', "That room doesn't exist (any more)."]
  }[phase];

  return (
    <div className="lobby">
      <div className="lobby-card">
        <div className="lobby-hero">
          <Mascot />
          <div className="lobby-wordmark">{copy[0]}</div>
          <p className="lobby-tagline" role="status">
            {copy[1]}
          </p>
        </div>
        <button className="lobby-primary" onClick={onCancel}>
          {phase === 'waiting' ? 'Cancel' : 'Back'}
        </button>
      </div>
    </div>
  );
}
