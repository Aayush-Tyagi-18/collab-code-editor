import React from 'react';
import VoicePanel from './VoicePanel.jsx';
import InviteButton from './InviteButton.jsx';
import OwnerControls from './OwnerControls.jsx';
import { supabase } from './supabaseClient.js';
import { HTTP_URL } from './useRoomSession.js';

const initials = (name) => (name || '?').slice(0, 2).toUpperCase();

// The bar along the top of every room: leave, the room's code, invite link,
// connection badge, who is here, voice, host controls and sign out. Shared by
// coding rooms and study rooms (`kind` only adds a small label).
export default function RoomTopBar({ kind = 'code', room, user, authSession, onLeave, session }) {
  const { provider, status, roomState, isOwner, busy, actionError, peerStates } = session;
  const peers = peerStates.map((p) => p.user);

  return (
    <header className="topbar">
      <button className="leave-btn" onClick={onLeave} title="Back to lobby">
        ← Lobby
      </button>
      <div className="brand">collab</div>
      {(kind === 'study' || kind === 'project') && <span className="kind-pill">{kind}</span>}
      {kind === 'project' && roomState && roomState.name && (
        <span className="project-title" title={roomState.name}>
          {roomState.name}
        </span>
      )}
      <div className="room-info">
        room <code>{room}</code>
      </div>
      <InviteButton room={room} />
      <span className={`live-badge ${status}`}>
        <span className="live-dot" />
        {status === 'connected' ? 'Live' : 'Connecting'}
      </span>
      {roomState && roomState.locked && (
        <span className="lock-pill" title="New people have to ask to join">
          🔒 Locked
        </span>
      )}
      <div className="peers">
        {peers.map((p, i) => (
          <span
            key={i}
            className={`peer-avatar ${p.isAI ? 'peer-avatar--ai' : ''}`}
            style={{ backgroundColor: p.color }}
            title={p.isAI ? `${p.name} (AI helper)` : p.name}
          >
            {p.isAI ? '✨' : initials(p.name)}
          </span>
        ))}
      </div>
      {provider && (
        <VoicePanel awareness={provider.awareness} user={user} httpUrl={HTTP_URL} authSession={authSession} />
      )}
      {isOwner && (
        <OwnerControls
          state={roomState}
          busy={busy}
          error={actionError}
          onToggleLock={session.toggleLock}
          onToggleChat={session.toggleChat}
          onAdmit={(id) => session.answerRequest(id, 'admit')}
          onDeny={(id) => session.answerRequest(id, 'deny')}
        />
      )}
      <button className="signout-btn" onClick={() => supabase.auth.signOut()} title="Sign out">
        Sign out
      </button>
    </header>
  );
}
