import React, { useState } from 'react';
import ChatPanel from './ChatPanel.jsx';
import RoomTopBar from './RoomTopBar.jsx';
import ProjectOverview from './ProjectOverview.jsx';
import ProjectMembers from './ProjectMembers.jsx';
import Mascot from './Mascot.jsx';
import { useRoomSession, HTTP_URL } from './useRoomSession.js';
import { updateSettings, setMemberRole, removeMember, unblockMember, describeFailure } from './roomApi.js';
import { canEdit as roleCanEdit } from './projectState.js';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'members', label: 'Members' }
];

// A project's workspace. Built on the same connection, chat, voice, invite
// links and host controls as every room; what is new is that people have roles,
// enforced by the server: a viewer sees everything and changes nothing.
export default function ProjectRoom({ room, user, authSession, onLeave }) {
  const session = useRoomSession({ room, user, authSession });
  const { ydoc, provider, ychat, getToken, isOwner, chatDisabled, roomState, removed, refresh } = session;
  const [tab, setTab] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ctx = () => ({ baseUrl: HTTP_URL, token: getToken() });
  // Until the server has said what this person's role is, assume the least: read-only.
  const canEdit = roleCanEdit(roomState && roomState.role);

  const run = async (call) => {
    setBusy(true);
    const res = await call();
    setError(res.ok ? '' : describeFailure(res));
    await refresh();
    setBusy(false);
    return res;
  };

  if (removed) {
    return (
      <div className="lobby">
        <div className="lobby-card">
          <div className="lobby-hero">
            <Mascot />
            <div className="lobby-wordmark">You were removed</div>
            <p className="lobby-tagline">The owner removed you from this project, so you can no longer open it.</p>
          </div>
          <button className="lobby-primary" onClick={onLeave}>
            Back to the lobby
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app app--project">
      <RoomTopBar kind="project" room={room} user={user} authSession={authSession} onLeave={onLeave} session={session} />

      <div className="project-tabs" role="tablist" aria-label="Project sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`project-tab ${tab === t.id ? 'project-tab--on' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'members' && roomState && roomState.members ? (
              <span className="project-tab-count">{roomState.members.length}</span>
            ) : null}
          </button>
        ))}
      </div>

      <main className="project-main" role="tabpanel">
        {!roomState || !roomState.members ? (
          <div className="loading">Loading project…</div>
        ) : tab === 'overview' ? (
          <ProjectOverview
            ydoc={ydoc}
            provider={provider}
            state={roomState}
            canEdit={canEdit}
            isOwner={isOwner}
            onRename={(name) => run(() => updateSettings(ctx(), room, { name }))}
            onOpenMembers={() => setTab('members')}
          />
        ) : (
          <ProjectMembers
            state={roomState}
            isOwner={isOwner}
            busy={busy}
            error={error}
            onRole={(id, role) => run(() => setMemberRole(ctx(), room, id, role))}
            onRemove={(id) => run(() => removeMember(ctx(), room, id))}
            onUnblock={(id) => run(() => unblockMember(ctx(), room, id))}
            onJoinRole={(joinRole) => run(() => updateSettings(ctx(), room, { joinRole }))}
          />
        )}
      </main>

      <ChatPanel ychat={ychat} user={user} chatDisabled={chatDisabled} isOwner={isOwner} />
    </div>
  );
}
