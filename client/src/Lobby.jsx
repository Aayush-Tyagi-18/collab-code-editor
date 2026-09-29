import React, { useEffect, useRef, useState } from 'react';

const RECENT_ROOMS_KEY = 'collab-recent-rooms-v2';
const NAME_KEY = 'collab-last-name';

// Status-bar trivia -- the "did you know" hook, styled as build-log output
// rather than a banner. Swap or extend this list freely.
const FACTS = [
  'the first computer bug was an actual moth, taped into a 1947 logbook',
  'the term "debugging" predates computers -- Edison used it in 1878',
  '"Hello, World!" first appeared in a 1972 Bell Labs memo',
  'JavaScript was written in ten days in May 1995',
  'the QWERTY layout was designed to slow typists down, not speed them up',
  'git was built by Linus Torvalds in about two weeks',
  'the first 1GB hard drive (1980) weighed over 500 pounds',
  'Ada Lovelace wrote the first algorithm meant for a machine, in 1843',
  'Python is named after Monty Python, not the snake',
  'the "@" symbol predates email by centuries -- it was accounting shorthand'
];

const KONAMI = [
  'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'
];

const COLORS = ['#f7768e', '#e0af68', '#9ece6a', '#7dcfff', '#7aa2f7', '#bb9af7'];

function loadRecentRooms() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_ROOMS_KEY)) || [];
  } catch {
    return [];
  }
}

function saveRecentRoom(room) {
  const rooms = loadRecentRooms().filter((r) => r.room !== room);
  rooms.unshift({ room, at: Date.now() });
  localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(rooms.slice(0, 5)));
}

function timeAgo(ts) {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

// git-hash-style room codes (e.g. 7f3a91c) instead of arbitrary base36 --
// small detail that fits the metaphor of the "recent" list below.
function randomRoomId() {
  const hex = '0123456789abcdef';
  return Array.from({ length: 7 }, () => hex[Math.floor(Math.random() * 16)]).join('');
}

export default function Lobby({ onEnter }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) || '');
  const [roomInput, setRoomInput] = useState('');
  const [recentRooms, setRecentRooms] = useState([]);
  const [typed, setTyped] = useState('');
  const [factIndex, setFactIndex] = useState(0);
  const [egg, setEgg] = useState(false);
  const konamiPos = useRef(0);

  // One orchestrated entrance: the wordmark types itself out, then leaves
  // a blinking caret -- the same motif as the editor's own cursor.
  useEffect(() => {
    const word = 'collab';
    let i = 0;
    const id = setInterval(() => {
      i += 1;
      setTyped(word.slice(0, i));
      if (i >= word.length) clearInterval(id);
    }, 90);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setRecentRooms(loadRecentRooms());
  }, []);

  useEffect(() => {
    const id = setInterval(() => setFactIndex((i) => (i + 1) % FACTS.length), 6000);
    return () => clearInterval(id);
  }, []);

  // A small reward for anyone who still has this memorized.
  useEffect(() => {
    const onKey = (e) => {
      konamiPos.current = e.key === KONAMI[konamiPos.current] ? konamiPos.current + 1 : 0;
      if (konamiPos.current === KONAMI.length) {
        konamiPos.current = 0;
        setEgg(true);
        setTimeout(() => setEgg(false), 4000);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const enterRoom = (room) => {
    const trimmedName = name.trim() || `guest-${Math.floor(Math.random() * 1000)}`;
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    localStorage.setItem(NAME_KEY, trimmedName);
    saveRecentRoom(room);
    onEnter({ room, user: { name: trimmedName, color } });
  };

  const handleCreate = () => enterRoom(randomRoomId());
  const handleJoin = () => {
    if (roomInput.trim()) enterRoom(roomInput.trim());
  };

  return (
    <div className={`lobby ${egg ? 'lobby--egg' : ''}`}>
      <div className="lobby-window">
        <div className="lobby-tabbar">
          <span className="lobby-tab">
            <span className="lobby-tab-dot" />
            lobby.tsx
          </span>
        </div>

        <div className="lobby-body">
          <div className="lobby-hero">
            <div className="lobby-logo">
              {typed}
              <span className="lobby-caret" />
            </div>
            <p className="lobby-tagline">real-time code, together</p>
          </div>

          <label className="lobby-label">
            Name
            <input
              type="text"
              placeholder="e.g. Jamie"
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <div className="lobby-actions">
            <button className="lobby-primary" onClick={handleCreate}>
              New room
            </button>

            <div className="lobby-rule">or join one</div>

            <div className="lobby-join-row">
              <input
                type="text"
                placeholder="room code"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
              />
              <button onClick={handleJoin} disabled={!roomInput.trim()}>
                Join
              </button>
            </div>
          </div>

          {recentRooms.length > 0 && (
            <div className="lobby-recent">
              <div className="lobby-rule">recent</div>
              {recentRooms.map((r, i) => (
                <button key={r.room} className="lobby-log-row" onClick={() => enterRoom(r.room)}>
                  <span className="lobby-log-dot" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                  <span className="lobby-log-hash">{r.room}</span>
                  <span className="lobby-log-time">{timeAgo(r.at)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lobby-statusbar">
        <span className="lobby-status-branch">⎇ main</span>
        <span className="lobby-status-fact">{FACTS[factIndex]}</span>
        <span className="lobby-status-enc">UTF-8</span>
      </div>
    </div>
  );
}
