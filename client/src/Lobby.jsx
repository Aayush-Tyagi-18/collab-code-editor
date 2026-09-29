import React, { useEffect, useState } from 'react';

const COLORS = ['#e57373', '#64b5f6', '#81c784', '#ffb74d', '#ba68c8', '#4db6ac'];
const RECENT_ROOMS_KEY = 'collab-recent-rooms';

function randomRoomId() {
  return Math.random().toString(36).slice(2, 8);
}

function loadRecentRooms() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_ROOMS_KEY)) || [];
  } catch {
    return [];
  }
}

function saveRecentRoom(room) {
  const rooms = loadRecentRooms().filter((r) => r !== room);
  rooms.unshift(room);
  localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(rooms.slice(0, 5)));
}

export default function Lobby({ onEnter }) {
  const [name, setName] = useState('');
  const [roomInput, setRoomInput] = useState('');
  const [recentRooms, setRecentRooms] = useState([]);

  useEffect(() => {
    setRecentRooms(loadRecentRooms());
  }, []);

  const enterRoom = (room) => {
    const trimmedName = name.trim() || `Guest-${Math.floor(Math.random() * 1000)}`;
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    saveRecentRoom(room);
    onEnter({ room, user: { name: trimmedName, color } });
  };

  const handleCreate = () => enterRoom(randomRoomId());
  const handleJoin = () => {
    if (roomInput.trim()) enterRoom(roomInput.trim());
  };

  return (
    <div className="lobby">
      <div className="lobby-card">
        <h1>Collab Code Environment</h1>
        <label className="lobby-label">
          Your name
          <input
            type="text"
            placeholder="e.g. Jamie"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <div className="lobby-actions">
          <button className="primary" onClick={handleCreate}>
            + Create new room
          </button>

          <div className="lobby-divider">or join one</div>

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
          <div className="recent-rooms">
            <div className="lobby-divider">recent rooms</div>
            {recentRooms.map((r) => (
              <button key={r} className="recent-room-chip" onClick={() => enterRoom(r)}>
                {r}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
