import React, { useEffect, useRef, useState } from 'react';
import { MAX_FILES, withExtension } from './projectFiles.js';

const BADGE = { javascript: 'JS', python: 'PY' };

// The room's file list: pick a file, add one, rename or delete. `presence`
// maps a file id to the other people currently in it, shown as coloured dots.
// All the real work (and the rules) live in projectFiles.js; this only shows
// state and reports what the person did. `onCollapse` (optional) adds a button
// that tucks the whole list away.
export default function FileTree({ files, activeId, presence = {}, notice = '', onSelect, onCreate, onRename, onDelete, onCollapse }) {
  const [adding, setAdding] = useState(false);
  const [ext, setExt] = useState('py');
  const [draft, setDraft] = useState('');
  const [renamingId, setRenamingId] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (adding || renamingId) inputRef.current?.focus();
  }, [adding, renamingId]);

  const stop = () => {
    setAdding(false);
    setRenamingId(null);
    setConfirmId(null);
    setDraft('');
    setError('');
  };

  const submit = () => {
    const res = renamingId
      ? onRename(renamingId, draft.trim())
      : onCreate(withExtension(draft, ext));
    if (res.ok) stop();
    else setError(res.error);
  };

  const startRename = (f) => {
    stop();
    setRenamingId(f.id);
    setDraft(f.name);
  };

  const onKey = (e) => {
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') stop();
  };

  const input = (
    <div className="ft-edit">
      <input
        ref={inputRef}
        value={draft}
        maxLength={44}
        placeholder={renamingId ? 'file name' : 'name'}
        aria-label={renamingId ? 'New file name' : 'File name'}
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError('');
        }}
        onKeyDown={onKey}
      />
      {!renamingId && (
        <select value={ext} onChange={(e) => setExt(e.target.value)} aria-label="File type">
          <option value="py">.py</option>
          <option value="js">.js</option>
        </select>
      )}
      <button className="ft-ok" onClick={submit} aria-label={renamingId ? 'Save name' : 'Create file'}>
        ✓
      </button>
      <button className="ft-cancel" onClick={stop} aria-label="Cancel">
        ✕
      </button>
    </div>
  );

  return (
    <aside className="file-tree" aria-label="Project files">
      <div className="ft-header">
        <span>Files</span>
        <span className="ft-header-actions">
          <button
            className="ft-add"
            onClick={() => {
              stop();
              setAdding(true);
            }}
            disabled={files.length >= MAX_FILES}
            title={files.length >= MAX_FILES ? `At most ${MAX_FILES} files` : 'New file'}
            aria-label="New file"
          >
            +
          </button>
          {onCollapse && (
            <button className="ft-collapse" onClick={onCollapse} aria-label="Hide files" title="Hide files (Ctrl+B)">
              ‹
            </button>
          )}
        </span>
      </div>

      <ul className="ft-list">
        {files.map((f) => (
          <li key={f.id} className={`ft-row ${f.id === activeId ? 'ft-row--active' : ''}`}>
            {renamingId === f.id ? (
              input
            ) : confirmId === f.id ? (
              <div className="ft-confirm" role="alertdialog" aria-label={`Delete ${f.name}?`}>
                <span>Delete {f.name}?</span>
                <button
                  className="ft-yes"
                  onClick={() => {
                    const res = onDelete(f.id);
                    if (res.ok) stop();
                    else setError(res.error);
                  }}
                >
                  Delete
                </button>
                <button className="ft-no" onClick={stop}>
                  Keep
                </button>
              </div>
            ) : (
              <>
                <button className="ft-name" onClick={() => onSelect(f.id)} aria-current={f.id === activeId ? 'true' : undefined}>
                  <span className={`ft-badge ft-badge--${f.language}`}>{BADGE[f.language]}</span>
                  <span className="ft-label">{f.name}</span>
                  <span className="ft-dots">
                    {(presence[f.id] || []).map((p, i) => (
                      <span key={i} className="ft-dot" style={{ backgroundColor: p.color }} title={`${p.name} is here`} />
                    ))}
                  </span>
                </button>
                <span className="ft-actions">
                  <button onClick={() => startRename(f)} title="Rename" aria-label={`Rename ${f.name}`}>
                    ✎
                  </button>
                  <button
                    onClick={() => {
                      stop();
                      setConfirmId(f.id);
                    }}
                    title="Delete"
                    aria-label={`Delete ${f.name}`}
                  >
                    ×
                  </button>
                </span>
              </>
            )}
          </li>
        ))}
        {adding && <li className="ft-row">{input}</li>}
      </ul>

      {(error || notice) && (
        <p className="ft-message" role="alert">
          {error || notice}
        </p>
      )}
    </aside>
  );
}
