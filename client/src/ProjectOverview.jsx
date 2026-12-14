import React, { useEffect, useMemo, useState } from 'react';
import Editor from './Editor.jsx';
import { describeFailure } from './roomApi.js';
import {
  STATUSES,
  ROLE_LABELS,
  readStatus,
  writeStatus,
  formatDate,
  initials,
  colorFor
} from './projectState.js';

const SHOWN_MEMBERS = 6;

// The project's front page: its name, status, who is in it, and the brief.
// Viewers see all of it but cannot change any of it.
export default function ProjectOverview({ ydoc, provider, state, canEdit, isOwner, onRename, onOpenMembers }) {
  const brief = useMemo(() => ydoc.getText('brief'), [ydoc]);
  const overview = useMemo(() => ydoc.getMap('overview'), [ydoc]);

  const [status, setStatus] = useState(() => readStatus(overview));
  useEffect(() => {
    const read = () => setStatus(readStatus(overview));
    overview.observe(read);
    read();
    return () => overview.unobserve(read);
  }, [overview]);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  const startRename = () => {
    setDraft(state.name);
    setError('');
    setEditing(true);
  };
  const saveRename = async () => {
    const next = draft.trim();
    if (!next) return setError('Give the project a name.');
    if (next === state.name) return setEditing(false);
    const res = await onRename(next);
    if (res.ok) setEditing(false);
    else setError(describeFailure(res));
  };

  const members = state.members || [];
  const created = formatDate(state.createdAt);

  return (
    <div className="project-overview">
      <header className="project-head">
        {editing ? (
          <div className="project-rename">
            <input
              autoFocus
              aria-label="Project name"
              value={draft}
              maxLength={60}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveRename();
                if (e.key === 'Escape') setEditing(false);
              }}
            />
            <button type="button" className="project-btn" onClick={saveRename}>
              Save
            </button>
            <button type="button" className="project-link" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <h1 className="project-h1">
            {state.name}
            {isOwner && (
              <button type="button" className="project-link" onClick={startRename}>
                Rename
              </button>
            )}
          </h1>
        )}
        {error && (
          <p className="project-error" role="alert">
            {error}
          </p>
        )}
        <div className="project-meta">
          <label className="project-status">
            <span>Status</span>
            <select
              aria-label="Project status"
              value={status}
              disabled={!canEdit}
              onChange={(e) => writeStatus(overview, e.target.value)}
            >
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <span className={`role-pill role-pill--${state.role}`}>You: {ROLE_LABELS[state.role] || state.role}</span>
          {created && <span className="project-created">Created {created}</span>}
        </div>
      </header>

      <section className="project-card" aria-label="People">
        <div className="project-card-head">
          <h2>People</h2>
          <button type="button" className="project-link" onClick={onOpenMembers}>
            {isOwner ? 'Manage members' : 'See members'}
          </button>
        </div>
        <div className="project-avatars">
          {members.slice(0, SHOWN_MEMBERS).map((m) => (
            <span key={m.userId} className="project-avatar" style={{ backgroundColor: colorFor(m.userId) }} title={`${m.name} (${ROLE_LABELS[m.role] || m.role})`}>
              {initials(m.name)}
            </span>
          ))}
          {members.length > SHOWN_MEMBERS && <span className="project-more">+{members.length - SHOWN_MEMBERS}</span>}
          <span className="project-count">
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </span>
        </div>
      </section>

      <section className="project-card project-brief" aria-label="Project brief">
        <div className="project-card-head">
          <h2>Brief</h2>
          {!canEdit && <span className="project-hint">You can read this, but not edit it.</span>}
        </div>
        <div className="project-brief-body">
          {provider ? (
            <Editor ytext={brief} awareness={provider.awareness} language="brief" readOnly={!canEdit} />
          ) : (
            <div className="loading">Connecting…</div>
          )}
        </div>
      </section>
    </div>
  );
}
