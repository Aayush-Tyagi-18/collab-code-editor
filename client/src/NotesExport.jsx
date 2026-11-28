import React, { useEffect, useRef, useState } from 'react';
import {
  exportDate,
  exportFileName,
  hasContent,
  buildMarkdown,
  buildPrintHtml,
  downloadText,
  printHtml
} from './notesExport.js';

// An "Export" button for the shared notes: Markdown file, or PDF through the
// print dialog. getNotes / getGoals are called when a choice is made, so the
// file always holds what is on screen at that moment.
export default function NotesExport({ room, getNotes, getGoals, now = () => new Date() }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const box = useRef(null);

  // Close the menu on Escape or a click elsewhere.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    const onDown = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  // The note under the button clears itself.
  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(() => setMessage(''), 6000);
    return () => clearTimeout(t);
  }, [message]);

  const choose = (kind) => {
    setOpen(false);
    const data = { notes: getNotes(), goals: getGoals(), room, date: exportDate(now()) };
    if (!hasContent(data)) {
      setMessage('Nothing to export yet. Write some notes first.');
      return;
    }
    if (kind === 'md') {
      const name = exportFileName(room, 'md', data.date);
      downloadText(name, buildMarkdown(data));
      setMessage(`Saved ${name}`);
    } else if (printHtml(buildPrintHtml(data))) {
      setMessage('In the print window, choose "Save as PDF" as the destination.');
    } else {
      setMessage("Couldn't open the print window. Try the Markdown export instead.");
    }
  };

  return (
    <div className="export" ref={box}>
      <button
        type="button"
        className="export-btn"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
        title="Download these notes"
      >
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 4v11" />
          <path d="M7 11l5 5 5-5" />
          <path d="M5 20h14" />
        </svg>
        Export
      </button>
      {open && (
        <div className="export-menu" role="group" aria-label="Export format">
          <button type="button" onClick={() => choose('md')}>
            Markdown <small>.md file</small>
          </button>
          <button type="button" onClick={() => choose('pdf')}>
            PDF <small>via print</small>
          </button>
        </div>
      )}
      <span className="export-msg" aria-live="polite">
        {message}
      </span>
    </div>
  );
}
