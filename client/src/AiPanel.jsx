import React, { useEffect, useRef, useState } from 'react';
import { getAiStatus, askAi } from './aiApi.js';
import { describeFailure } from './roomApi.js';

const CHIPS = {
  ask: ['Explain this file', 'Find bugs', 'How could this be faster?'],
  edit: ['Add comments', 'Fix any bugs', 'Make this easier to read']
};

// Study rooms: Bit works from the shared notes and only ever answers here.
const STUDY_MODES = [
  { id: 'ask', label: 'Ask', scope: 'Answers privately, using the shared notes.', placeholder: 'Ask about your notes…', send: 'Ask' },
  { id: 'quiz', label: 'Quiz me', scope: 'Writes questions from the shared notes, with answers underneath.', placeholder: 'Anything specific? (optional)', send: 'Quiz' },
  { id: 'socratic', label: 'Guide me', scope: 'Won’t hand over the answer: it asks guiding questions.', placeholder: 'What are you stuck on?', send: 'Guide' },
  { id: 'summary', label: 'Summarise', scope: 'Boils the shared notes down to the key ideas.', placeholder: 'Anything to focus on? (optional)', send: 'Go' }
];
const STUDY_CHIPS = {
  ask: ['Explain the key idea simply', 'What did I miss?'],
  quiz: ['Quiz me (5 questions)', 'Make it harder'],
  socratic: ['Help me understand this', 'Test my reasoning'],
  summary: ['Summarise my notes', 'What should I revise?']
};
// These two can be sent with nothing typed; the server fills in a default.
const OPTIONAL_PROMPT = new Set(['quiz', 'summary']);

// "Bit", the AI helper. Ask mode answers in this panel (only you see it). Edit
// mode lets Bit change the open file: it appears in the room with its own
// cursor and types the change in where everyone can watch. The server does all
// the work and holds the key; this only shows the conversation.
// kind: 'code' (default) or 'study'.
export default function AiPanel({ baseUrl, getToken, room, fileId, fileName = '', onRevert, kind = 'code' }) {
  const study = kind === 'study';
  const [status, setStatus] = useState(null); // { enabled, name } once known
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('ask');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [entries, setEntries] = useState([]);
  const listRef = useRef(null);
  const nextId = useRef(1);

  // Only show the helper if this server has it set up.
  useEffect(() => {
    let alive = true;
    getAiStatus({ baseUrl, token: getToken() }).then((res) => {
      if (alive && res.ok && res.data) setStatus(res.data);
    });
    return () => {
      alive = false;
    };
  }, [baseUrl, getToken]);

  useEffect(() => {
    if (open && listRef.current && listRef.current.scrollTo) {
      listRef.current.scrollTo({ top: listRef.current.scrollHeight });
    }
  }, [open, entries.length, busy]);

  if (!status || !status.enabled) return null;
  const name = status.name || 'Bit';
  const noFile = !study && !fileId; // study rooms work from the notes, not a file
  const studyMode = STUDY_MODES.find((m) => m.id === mode) || STUDY_MODES[0];

  const add = (entry) => setEntries((list) => [...list, { id: nextId.current++, ...entry }]);
  const patch = (id, changes) =>
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...changes } : e)));

  const send = async (text = prompt) => {
    const question = text.trim();
    if ((!question && !(study && OPTIONAL_PROMPT.has(mode))) || busy || noFile) return;
    setPrompt('');
    setBusy(true);
    add({ who: 'you', kind: 'text', text: question || studyMode.label, mode });
    const res = await askAi({ baseUrl, token: getToken() }, room, { mode, prompt: question, fileId: study ? null : fileId });
    setBusy(false);
    if (!res.ok) {
      add({ who: 'bit', kind: 'error', text: describeFailure(res, "Bit couldn't do that. Please try again.") });
    } else if (study || mode === 'ask') {
      add({
        who: 'bit',
        kind: 'text',
        text: res.data.reply,
        note: res.data.truncated ? 'Bit read the first 8,000 characters of the notes.' : ''
      });
    } else if (res.data.changed) {
      add({
        who: 'bit',
        kind: 'edit',
        text: res.data.summary,
        fileId,
        fileName,
        before: res.data.before,
        after: res.data.after
      });
    } else {
      add({ who: 'bit', kind: 'text', text: 'I looked, and there is nothing to change.' });
    }
  };

  const undo = (entry) => {
    const ok = onRevert ? onRevert(entry.fileId, entry.before, entry.after) : false;
    patch(entry.id, ok ? { reverted: true, note: '' } : { note: "Can't undo: the file has changed since." });
  };

  return (
    <div className={`ai-panel ${open ? 'ai-panel--open' : ''}`}>
      <button className="ai-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        ✨ {name}
      </button>

      {open && (
        <div className="ai-drawer" role="dialog" aria-label={`Ask ${name}`}>
          <div className="ai-modes" role="group" aria-label="What should Bit do?">
            {study ? (
              STUDY_MODES.map((m) => (
                <button
                  key={m.id}
                  className={`ai-mode ${mode === m.id ? 'ai-mode--on' : ''}`}
                  aria-pressed={mode === m.id}
                  onClick={() => setMode(m.id)}
                >
                  {m.label}
                </button>
              ))
            ) : (
              <>
                <button
                  className={`ai-mode ${mode === 'ask' ? 'ai-mode--on' : ''}`}
                  aria-pressed={mode === 'ask'}
                  onClick={() => setMode('ask')}
                >
                  Ask
                </button>
                <button
                  className={`ai-mode ${mode === 'edit' ? 'ai-mode--on' : ''}`}
                  aria-pressed={mode === 'edit'}
                  onClick={() => setMode('edit')}
                >
                  Edit the file
                </button>
              </>
            )}
          </div>
          <p className="ai-scope">
            {study
              ? studyMode.scope
              : mode === 'ask'
                ? `Answers privately about ${fileName || 'the open file'}.`
                : `${name} will change ${fileName || 'the open file'} for everyone, live.`}
          </p>

          <div className="ai-messages" ref={listRef}>
            {entries.length === 0 && (
              <div className="ai-empty">
                {noFile ? 'Open a file first.' : `Hi, I'm ${name}. Pick a suggestion or type your own.`}
                <div className="ai-chips">
                  {(study ? STUDY_CHIPS : CHIPS)[mode].map((c) => (
                    <button key={c} className="ai-chip" onClick={() => send(c)} disabled={busy || noFile}>
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {entries.map((e) => (
              <div key={e.id} className={`ai-msg ai-msg--${e.who} ${e.kind === 'error' ? 'ai-msg--error' : ''}`}>
                <div className="ai-msg-text">{e.text}</div>
                {e.kind === 'edit' && (
                  <div className="ai-edit-actions">
                    <span className="ai-edit-file">edited {e.fileName}</span>
                    {e.reverted ? (
                      <span className="ai-reverted">undone</span>
                    ) : (
                      <button className="ai-undo" onClick={() => undo(e)}>
                        Undo
                      </button>
                    )}
                  </div>
                )}
                {e.note && <div className="ai-note">{e.note}</div>}
              </div>
            ))}
            {busy && (
              <div className="ai-msg ai-msg--bit ai-thinking" role="status">
                {mode === 'edit' ? `${name} is working on it` : `${name} is thinking`}
                <span className="ai-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            )}
          </div>

          <div className="ai-input-row">
            <textarea
              rows={2}
              maxLength={600}
              value={prompt}
              disabled={noFile}
              placeholder={study ? studyMode.placeholder : mode === 'ask' ? 'Ask about this file…' : 'Describe the change…'}
              aria-label="Message for Bit"
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <button
              onClick={() => send()}
              disabled={busy || noFile || (!prompt.trim() && !(study && OPTIONAL_PROMPT.has(mode)))}
            >
              {study ? studyMode.send : mode === 'ask' ? 'Ask' : 'Edit'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
