import React, { useState } from 'react';
import { ROLE_LABELS, ROLE_HELP, initials, colorFor } from './projectState.js';

// Who is in the project and what each person may do. Everyone sees the list;
// only the owner can change roles, remove people, or choose the role newcomers get.
export default function ProjectMembers({ state, isOwner, busy, error, onRole, onRemove, onUnblock, onJoinRole }) {
  const [confirming, setConfirming] = useState(null); // userId being asked about
  const members = state.members || [];
  const blocked = state.blocked || [];

  return (
    <div className="project-members">
      <section className="project-card" aria-label="Members">
        <div className="project-card-head">
          <h2>Members ({members.length})</h2>
        </div>
        {error && (
          <p className="project-error" role="alert">
            {error}
          </p>
        )}
        <ul className="member-list">
          {members.map((m) => (
            <li key={m.userId} className="member-row">
              <span className="project-avatar" style={{ backgroundColor: colorFor(m.userId) }} aria-hidden="true">
                {initials(m.name)}
              </span>
              <span className="member-who">
                <strong>
                  {m.name}
                  {m.you ? <span className="member-you"> (you)</span> : null}
                </strong>
                {m.email && <span className="member-email">{m.email}</span>}
              </span>
              {isOwner && m.role !== 'owner' ? (
                confirming === m.userId ? (
                  <span className="member-confirm" role="group" aria-label={`Remove ${m.name}?`}>
                    <span>Remove {m.name}?</span>
                    <button
                      type="button"
                      className="member-danger"
                      disabled={busy}
                      onClick={() => {
                        setConfirming(null);
                        onRemove(m.userId);
                      }}
                    >
                      Remove
                    </button>
                    <button type="button" className="project-link" onClick={() => setConfirming(null)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <span className="member-actions">
                    <select
                      aria-label={`Role for ${m.name}`}
                      value={m.role}
                      disabled={busy}
                      onChange={(e) => onRole(m.userId, e.target.value)}
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button type="button" className="project-link" onClick={() => setConfirming(m.userId)}>
                      Remove
                    </button>
                  </span>
                )
              ) : (
                <span className={`role-pill role-pill--${m.role}`}>{ROLE_LABELS[m.role] || m.role}</span>
              )}
            </li>
          ))}
        </ul>
        {isOwner && (
          <p className="project-hint">Removing someone also stops them rejoining with the invite link, until you allow them back.</p>
        )}
      </section>

      {isOwner && (
        <section className="project-card" aria-label="New members">
          <div className="project-card-head">
            <h2>New members</h2>
          </div>
          <label className="project-joinrole">
            <span>Anyone who joins with the invite link becomes</span>
            <select
              aria-label="New members join as"
              value={state.joinRole}
              disabled={busy}
              onChange={(e) => onJoinRole(e.target.value)}
            >
              <option value="editor">an editor</option>
              <option value="viewer">a viewer</option>
            </select>
          </label>
          <p className="project-hint">You can change anyone&apos;s role afterwards. Lock the room (Host menu) to approve people before they join.</p>
        </section>
      )}

      {isOwner && blocked.length > 0 && (
        <section className="project-card" aria-label="Removed people">
          <div className="project-card-head">
            <h2>Removed</h2>
          </div>
          <ul className="member-list">
            {blocked.map((b) => (
              <li key={b.userId} className="member-row">
                <span className="member-who">
                  <strong>{b.name}</strong>
                  {b.email && <span className="member-email">{b.email}</span>}
                </span>
                <button type="button" className="project-btn project-btn--ghost" disabled={busy} onClick={() => onUnblock(b.userId)}>
                  Allow again
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="project-card" aria-label="What each role can do">
        <div className="project-card-head">
          <h2>Roles</h2>
        </div>
        <dl className="role-help">
          {['owner', 'editor', 'viewer'].map((r) => (
            <div key={r}>
              <dt>
                <span className={`role-pill role-pill--${r}`}>{ROLE_LABELS[r]}</span>
              </dt>
              <dd>{ROLE_HELP[r]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
