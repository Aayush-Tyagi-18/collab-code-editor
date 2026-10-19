import React, { useEffect, useRef, useState } from 'react';

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// Chat messages live in a Y.Array (passed in as `ychat`), so they ride the
// same CRDT sync + LevelDB persistence as the code — history survives
// reconnects and server restarts with no extra plumbing.
// chatDisabled / isOwner come from the server (see useRoomState). While chat
// is off, guests can read but not post; the server also drops their writes,
// so this is the friendly face of a rule that doesn't depend on it.
export default function ChatPanel({ ychat, user, chatDisabled = false, isOwner = false }) {
  const blocked = chatDisabled && !isOwner;
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const listRef = useRef(null);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    let prevLen = ychat.length;
    const sync = () => {
      const msgs = ychat.toArray();
      if (msgs.length > prevLen && !openRef.current) {
        setUnread((u) => u + (msgs.length - prevLen));
      }
      prevLen = msgs.length;
      setMessages(msgs);
    };
    sync();
    ychat.observe(sync);
    return () => ychat.unobserve(sync);
  }, [ychat]);

  useEffect(() => {
    if (open) {
      setUnread(0);
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
    }
  }, [open, messages.length]);

  const send = () => {
    const text = draft.trim();
    if (!text || blocked) return;
    ychat.push([
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: user.name,
        color: user.color,
        text,
        at: Date.now()
      }
    ]);
    setDraft('');
  };

  return (
    <div className={`chat-panel ${open ? 'chat-panel--open' : ''}`}>
      <button className="chat-toggle" onClick={() => setOpen((o) => !o)}>
        💬 Chat
        {!open && unread > 0 ? <span className="chat-badge">{unread}</span> : null}
      </button>

      {open && (
        <div className="chat-drawer">
          <div className="chat-messages" ref={listRef}>
            {messages.length === 0 && <div className="chat-empty">No messages yet — say hi.</div>}
            {messages.map((m) => (
              <div key={m.id} className="chat-message">
                <span className="chat-author" style={{ color: m.color }}>
                  {m.name}
                </span>
                <span className="chat-time">{formatTime(m.at)}</span>
                <div className="chat-text">{m.text}</div>
              </div>
            ))}
          </div>
          {chatDisabled && (
            <div className="chat-notice" role="status">
              {isOwner ? 'Chat is off for guests. You can still post.' : 'The host turned chat off.'}
            </div>
          )}
          <div className="chat-input-row">
            <input
              type="text"
              placeholder={blocked ? 'Chat is off' : 'Message the room…'}
              value={draft}
              maxLength={500}
              disabled={blocked}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && send()}
            />
            <button onClick={send} disabled={blocked || !draft.trim()}>
              Send
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
