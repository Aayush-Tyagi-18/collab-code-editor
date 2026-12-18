import React, { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import Mascot from './Mascot.jsx';
import { supabase } from './supabaseClient.js';
import {
  loadRecentRooms,
  saveRecentRoom,
  removeRecentRoom,
  clearRecentRooms,
  timeAgo
} from './roomHistory.js';
import { createRoom, joinRoom, listProjects, describeFailure } from './roomApi.js';
import WaitingRoom from './WaitingRoom.jsx';

const NAME_KEY = 'collab-last-name';

const KONAMI = [
  'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'
];

// A genuinely colorful palette -- not one accent dressed up, several
// distinct hues doing real work (user colors, confetti, room dots).
const COLORS = ['#FF6B5B', '#FFD166', '#06D6A0', '#F15BB5', '#4EA8DE', '#9B5DE5'];

// ws://host -> http://host, wss://host -> https://host
const HTTP_URL = (import.meta.env.VITE_WS_URL || 'ws://localhost:1234').replace(/^ws/, 'http');

function celebrate() {
  confetti({
    particleCount: 70,
    spread: 65,
    startVelocity: 38,
    origin: { x: 0.5, y: 0.68 },
    colors: COLORS,
    scalar: 0.9,
    ticks: 160
  });
}

// inviteRoom: a room code from an invite link (/r/<code>), or null. While it
// is set the lobby shows a one-click "Join room" card in place of the usual
// start/join controls; onInviteDone dismisses it.
export default function Lobby({ onEnter, authSession, inviteRoom = null, onInviteDone = () => {} }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) || '');
  const [roomInput, setRoomInput] = useState('');
  const [recentRooms, setRecentRooms] = useState([]);
  const [egg, setEgg] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [checking, setChecking] = useState(false);
  const [waiting, setWaiting] = useState(null); // { room } while knocking on a locked room
  const [projects, setProjects] = useState([]); // the projects this account belongs to
  const [menuOpen, setMenuOpen] = useState(false); // the Projects dropdown, top right
  const [projectDraft, setProjectDraft] = useState(null); // null, or the name being typed for a new project
  const [projectError, setProjectError] = useState('');
  const konamiPos = useRef(0);
  const menuBox = useRef(null);

  useEffect(() => {
    setRecentRooms(loadRecentRooms());
  }, []);

  // A small reward for anyone who still has this memorized.
  useEffect(() => {
    const onKey = (e) => {
      konamiPos.current = e.key === KONAMI[konamiPos.current] ? konamiPos.current + 1 : 0;
      if (konamiPos.current === KONAMI.length) {
        konamiPos.current = 0;
        setEgg(true);
        celebrate();
        setTimeout(() => setEgg(false), 4000);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // "Your projects": not loaded while an invite is being answered.
  const token = authSession && authSession.access_token;
  useEffect(() => {
    if (inviteRoom || !token) return undefined;
    let alive = true;
    listProjects({ baseUrl: HTTP_URL, token }).then((res) => {
      if (alive && res.ok && res.data && Array.isArray(res.data.projects)) setProjects(res.data.projects);
    });
    return () => {
      alive = false;
    };
  }, [inviteRoom, token]);

  const closeMenu = () => {
    setMenuOpen(false);
    setProjectDraft(null);
    setProjectError('');
  };

  // The dropdown closes on Escape or a click anywhere else.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && closeMenu();
    const onDown = (e) => menuBox.current && !menuBox.current.contains(e.target) && closeMenu();
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [menuOpen]);

  const enterRoom = (room, { withConfetti, kind = 'code' } = {}) => {
    const trimmedName = name.trim() || `guest-${Math.floor(Math.random() * 1000)}`;
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    localStorage.setItem(NAME_KEY, trimmedName);
    saveRecentRoom(room);
    if (withConfetti) celebrate();
    setTimeout(() => onEnter({ room, kind, user: { name: trimmedName, color } }), withConfetti ? 280 : 0);
  };

  const handleRemoveRoom = (e, room) => {
    e.stopPropagation(); // don't trigger the row's own onClick (join)
    setRecentRooms(removeRecentRoom(room));
  };

  const handleClearAll = () => {
    clearRecentRooms();
    setRecentRooms([]);
  };

  const ctx = () => ({ baseUrl: HTTP_URL, token: authSession.access_token });
  const displayName = () => name.trim() || 'Someone';

  // The server makes the room and records you as its owner, which is what
  // later lets you lock it, turn chat off, and admit people.
  // kind: 'code' or 'study'. Both are the same room underneath.
  const handleCreate = async (kind) => {
    setJoinError('');
    setChecking(true);
    const res = await createRoom(ctx(), kind);
    setChecking(false);
    if (!res.ok) {
      setJoinError(describeFailure(res, "Couldn't create a room. Please try again."));
      return;
    }
    enterRoom(res.data.room, { withConfetti: true, kind });
  };

  const handleCreateProject = async () => {
    const projectName = (projectDraft || '').trim();
    if (!projectName) {
      setProjectError('Give the project a name.');
      return;
    }
    setProjectError('');
    setChecking(true);
    const res = await createRoom(ctx(), 'project', { name: projectName, ownerName: name.trim() });
    setChecking(false);
    if (!res.ok) {
      setProjectError(describeFailure(res, "Couldn't create the project. Please try again."));
      return;
    }
    enterRoom(res.data.room, { withConfetti: true, kind: 'project' });
  };

  // Every way into a room (typing a code, clicking a recent one, following an
  // invite link, opening a project) goes through the server's door: open -> in,
  // locked -> wait to be let in.
  const tryEnter = async (room) => {
    setJoinError('');
    setChecking(true);
    const res = await joinRoom(ctx(), room, displayName());
    setChecking(false);
    if (!res.ok) {
      setJoinError(describeFailure(res));
      return;
    }
    switch (res.data.status) {
      case 'allowed':
        enterRoom(room, { kind: res.data.kind });
        break;
      case 'pending':
        setWaiting({ room });
        break;
      case 'denied':
        setJoinError('The host declined your request to join.');
        break;
      default: // 'not-found'
        setJoinError("That room doesn't exist yet — check the code, or start a new one.");
    }
  };

  const openProject = (room) => {
    closeMenu();
    tryEnter(room);
  };

  const handleJoin = () => {
    const room = roomInput.trim();
    if (room) tryEnter(room);
  };

  if (waiting) {
    return (
      <WaitingRoom
        room={waiting.room}
        name={displayName()}
        baseUrl={HTTP_URL}
        token={authSession.access_token}
        onAllowed={(kind) => {
          setWaiting(null);
          enterRoom(waiting.room, { kind });
        }}
        onCancel={() => setWaiting(null)}
      />
    );
  }

  return (
    <div className={`lobby ${egg ? 'lobby--egg' : ''}`}>
      {!inviteRoom && (
        <div className="projects-dd" ref={menuBox}>
          <button
            type="button"
            className={`projects-dd-btn ${menuOpen ? 'projects-dd-btn--open' : ''}`}
            aria-haspopup="true"
            aria-expanded={menuOpen}
            onClick={() => (menuOpen ? closeMenu() : setMenuOpen(true))}
          >
            Projects
            <span className="projects-dd-caret" aria-hidden="true">
              ▾
            </span>
          </button>

          {menuOpen && (
            <div className="projects-menu" role="group" aria-label="Projects">
              {projects.length > 0 ? (
                <>
                  <div className="projects-menu-title">Your projects</div>
                  <div className="projects-menu-list">
                    {projects.map((p) => (
                      <button
                        key={p.room}
                        type="button"
                        className="projects-menu-row"
                        onClick={() => openProject(p.room)}
                        disabled={checking}
                      >
                        <span className="projects-menu-name">{p.name}</span>
                        <span className={`role-pill role-pill--${p.role}`}>{p.role}</span>
                        <span className="projects-menu-count">
                          {p.memberCount} {p.memberCount === 1 ? 'member' : 'members'}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="projects-menu-empty">No projects yet.</p>
              )}

              <div className="projects-menu-new">
                {projectDraft === null ? (
                  <button
                    type="button"
                    className="projects-new-btn"
                    onClick={() => {
                      setProjectError('');
                      setProjectDraft('');
                    }}
                    disabled={checking}
                  >
                    + New project
                  </button>
                ) : (
                  <div className="projects-new-form">
                    <input
                      type="text"
                      autoFocus
                      placeholder="Project name"
                      aria-label="Project name"
                      value={projectDraft}
                      maxLength={60}
                      onChange={(e) => {
                        setProjectDraft(e.target.value);
                        if (projectError) setProjectError('');
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && handleCreateProject()}
                    />
                    <button type="button" onClick={handleCreateProject} disabled={!projectDraft.trim() || checking}>
                      {checking ? 'Creating…' : 'Create'}
                    </button>
                    <button
                      type="button"
                      className="lobby-link"
                      onClick={() => {
                        setProjectDraft(null);
                        setProjectError('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
                {projectError && (
                  <p className="projects-menu-error" role="alert">
                    {projectError}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="lobby-card">
        {authSession && (
          <div className="lobby-account-bar">
            <span className="lobby-account-email">{authSession.user.email}</span>
            <button className="lobby-signout" onClick={() => supabase.auth.signOut()}>
              Sign out
            </button>
          </div>
        )}
        <div className="lobby-hero">
          <Mascot />
          <div className="lobby-wordmark">collab</div>
          <p className="lobby-tagline">
            {inviteRoom ? "You've been invited." : 'Jump in and build something together.'}
          </p>
        </div>

        <label className="lobby-label">
          Your name
          <input
            type="text"
            placeholder="e.g. Jamie"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        {inviteRoom ? (
          <div className="lobby-actions">
            <p className="lobby-invite-note">
              Room <code>{inviteRoom}</code>
            </p>
            <button className="lobby-primary" onClick={() => tryEnter(inviteRoom)} disabled={checking}>
              {checking ? 'Checking…' : 'Join room'}
            </button>
            {joinError && <p className="lobby-error">{joinError}</p>}
            <button className="lobby-link lobby-invite-skip" onClick={onInviteDone}>
              Go to the lobby instead
            </button>
          </div>
        ) : (
          <div className="lobby-actions">
            <button className="lobby-primary" onClick={() => handleCreate('code')} disabled={checking}>
              Start a coding room
            </button>
            <button className="lobby-study" onClick={() => handleCreate('study')} disabled={checking}>
              Start a study room
            </button>

            <div className="lobby-rule">or join one</div>

            <div className="lobby-join-row">
              <input
                type="text"
                placeholder="room code"
                value={roomInput}
                onChange={(e) => {
                  setRoomInput(e.target.value);
                  if (joinError) setJoinError('');
                }}
                onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
              />
              <button onClick={handleJoin} disabled={!roomInput.trim() || checking}>
                {checking ? 'Checking…' : 'Join'}
              </button>
            </div>
            {joinError && <p className="lobby-error">{joinError}</p>}
          </div>
        )}

        {!inviteRoom && recentRooms.length > 0 && (
          <div className="lobby-recent">
            <div className="lobby-recent-header">
              <span className="lobby-rule">recent</span>
              <button className="lobby-clear-all" onClick={handleClearAll}>
                clear
              </button>
            </div>
            {recentRooms.map((r, i) => (
              <button key={r.room} className="lobby-log-row" onClick={() => tryEnter(r.room)}>
                <span className="lobby-log-dot" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                <span className="lobby-log-hash">{r.room}</span>
                <span className="lobby-log-time">{timeAgo(r.at)}</span>
                <span className="lobby-log-remove" onClick={(e) => handleRemoveRoom(e, r.room)} title="Remove">
                  ×
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
