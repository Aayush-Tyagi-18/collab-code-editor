import React, { useEffect, useRef, useState } from 'react';

function Toggle({ label, hint, checked, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`owner-toggle ${checked ? 'owner-toggle--on' : ''}`}
      onClick={onChange}
      disabled={disabled}
    >
      <span className="owner-toggle-text">
        <span>{label}</span>
        <small>{hint}</small>
      </span>
      <span className="owner-toggle-track" aria-hidden="true">
        <span className="owner-toggle-thumb" />
      </span>
    </button>
  );
}

// The room owner's panel: lock the room, turn chat off, and answer people
// who are asking to come in. All state lives on the server; this only
// displays it and reports clicks.
export default function OwnerControls({ state, busy, error, onToggleLock, onToggleChat, onAdmit, onDeny }) {
  const [open, setOpen] = useState(false);
  const requests = state.requests || [];

  // Open the panel when someone new knocks -- including people already
  // waiting when the owner first arrives (say, after a page reload) -- so a
  // request can't sit unseen behind a small badge.
  const seen = useRef(0);
  useEffect(() => {
    if (requests.length > seen.current) setOpen(true);
    seen.current = requests.length;
  }, [requests.length]);

  return (
    <div className="owner-controls">
      <button className="owner-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        👑 Host
        {requests.length > 0 && (
          <span className="owner-badge" aria-label={`${requests.length} waiting`}>
            {requests.length}
          </span>
        )}
      </button>

      {open && (
        <div className="owner-panel" role="dialog" aria-label="Host controls">
          <Toggle
            label="Lock room"
            hint="New people have to ask to join"
            checked={state.locked}
            onChange={onToggleLock}
            disabled={busy}
          />
          <Toggle
            label="Turn chat off"
            hint="Only you can post"
            checked={state.chatDisabled}
            onChange={onToggleChat}
            disabled={busy}
          />

          {error && (
            <p className="owner-error" role="alert">
              {error}
            </p>
          )}

          <div className="owner-section-title">Waiting to join</div>
          {requests.length === 0 ? (
            <p className="owner-empty">
              {state.locked
                ? 'No one is waiting.'
                : 'Lock the room, and anyone who asks to join will show up here.'}
            </p>
          ) : (
            requests.map((r) => (
              <div className="owner-request" key={r.userId}>
                <div className="owner-request-who">
                  <strong>{r.name}</strong>
                  <span>{r.email}</span>
                </div>
                <div className="owner-request-actions">
                  <button className="owner-admit" onClick={() => onAdmit(r.userId)} disabled={busy}>
                    Admit
                  </button>
                  <button className="owner-deny" onClick={() => onDeny(r.userId)} disabled={busy}>
                    Deny
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
