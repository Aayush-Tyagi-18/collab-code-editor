import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LANGUAGES, getLanguage } from './languages.js';
import PetCompanion from './PetCompanion.jsx';
import PetPicker from './PetPicker.jsx';
import { loadPet, savePet } from './pets.js';

// Max wall-clock time per run. Python's is generous because the first
// run downloads the Pyodide runtime (~10 MB).
const LIMITS_MS = { javascript: 10000, python: 90000 };
const IDLE_TEXT = 'Run your code to see output here.';

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path
      d="M8 5.6v12.8a1 1 0 0 0 1.52.85l10.4-6.4a1 1 0 0 0 0-1.7L9.52 4.75A1 1 0 0 0 8 5.6z"
      fill="currentColor"
    />
  </svg>
);
const StopIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <rect x="5.5" y="5.5" width="13" height="13" rx="3" fill="currentColor" />
  </svg>
);
const InputIcon = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7l5 5-5 5" />
    <path d="M12 18h8" />
  </svg>
);
const CopyIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2.5" />
    <path d="M5 15V6.5A1.5 1.5 0 0 1 6.5 5H15" />
  </svg>
);
const CheckIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
const ClearIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16" />
    <path d="M9 7V5h6v2" />
    <path d="M6.5 7l1 12a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l1-12" />
  </svg>
);

const seconds = (ms) => (ms < 100 ? '<0.1' : (ms / 1000).toFixed(1)) + 's';

function statusLabel(status, elapsed) {
  switch (status) {
    case 'running':
      return 'Running…';
    case 'ok':
      return `Finished in ${seconds(elapsed)}`;
    case 'error':
      return `Failed after ${seconds(elapsed)}`;
    case 'stopped':
      return 'Stopped';
    default:
      return 'Ready';
  }
}

// language / fileName describe the open file (shown in the toolbar). getRun()
// is called when Run is pressed and returns what to execute right then:
// { language, fileName, code, files } -- see getRunPayload in projectFiles.js.
export default function Sandbox({ language, fileName = '', getRun }) {
  const lang = LANGUAGES[getLanguage(language)];
  const iframeRef = useRef(null);
  const readyRef = useRef(false);
  const pendingRef = useRef(null);
  const runRef = useRef(null); // { id, timer, startedAt } for the run in flight
  const idRef = useRef(0);
  const copyTimer = useRef(null);
  const [frameKey, setFrameKey] = useState(0);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | running | ok | error | stopped
  const [elapsed, setElapsed] = useState(0);
  const [copied, setCopied] = useState(false);
  const [output, setOutput] = useState(IDLE_TEXT);
  const [showStdin, setShowStdin] = useState(false);
  const [stdinText, setStdinText] = useState('');
  const [pet, setPet] = useState(loadPet); // shiro | mew | toad | none, remembered per browser

  const choosePet = (id) => {
    setPet(id);
    savePet(id);
  };

  const finish = useCallback((text, nextStatus = 'idle') => {
    if (runRef.current) {
      if (runRef.current.timer) clearTimeout(runRef.current.timer);
      setElapsed(Date.now() - runRef.current.startedAt);
    }
    runRef.current = null;
    setRunning(false);
    setStatus(nextStatus);
    if (text !== undefined) setOutput(text);
  }, []);

  // Stopping = reloading the sandbox iframe, which kills any running worker.
  const stop = useCallback(
    (text) => {
      readyRef.current = false;
      pendingRef.current = null;
      finish(text, 'stopped');
      setFrameKey((k) => k + 1);
    },
    [finish]
  );

  useEffect(() => {
    const onMessage = (e) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const msg = e.data || {};
      if (!runRef.current || msg.id !== runRef.current.id) return;
      if (msg.type === 'status') setOutput(msg.text);
      if (msg.type === 'done') {
        const parts = [msg.output, msg.ok ? '' : `Error: ${msg.error}`].filter(Boolean);
        finish(parts.join('\n') || '(no output)', msg.ok ? 'ok' : 'error');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (runRef.current?.timer) clearTimeout(runRef.current.timer);
      clearTimeout(copyTimer.current);
    };
  }, [finish]);

  const send = (msg) => {
    if (readyRef.current) iframeRef.current.contentWindow.postMessage(msg, '*');
    else pendingRef.current = msg; // iframe still (re)loading; flushed in onLoad
  };

  const run = () => {
    const payload = getRun ? getRun() : null;
    if (!payload || !payload.code.trim()) {
      setStatus('idle');
      setOutput('Nothing to run yet — write some code first.');
      return;
    }
    setRunning(true);
    setStatus('running');
    setOutput('Running…');
    const id = ++idRef.current;
    const runLanguage = getLanguage(payload.language);
    const ms = LIMITS_MS[runLanguage] || 10000;
    runRef.current = {
      id,
      startedAt: Date.now(),
      timer: setTimeout(() => stop(`Stopped: took longer than ${ms / 1000}s.`), ms)
    };
    send({
      type: 'run',
      id,
      language: runLanguage,
      code: payload.code,
      fileName: payload.fileName,
      files: payload.files,
      stdin: stdinText.split('\n')
    });
  };

  const clear = () => {
    setOutput(IDLE_TEXT);
    setStatus('idle');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: nothing useful to do */
    }
  };

  const stdinCount = stdinText.split('\n').filter((l) => l.trim() !== '').length;
  const hasResult = status === 'ok' || status === 'error' || status === 'stopped';
  // With nothing to show yet, the pet sits in the middle of the panel instead of the plain text.
  const petEmpty = pet !== 'none' && status === 'idle' && output === IDLE_TEXT;

  return (
    <div className="sandbox-pane">
      <div className="sandbox-toolbar">
        <button
          className={`run-btn ${running ? 'run-btn--stop run-btn--running' : ''}`}
          onClick={() => (running ? stop('Stopped.') : run())}
          aria-label={running ? 'Stop' : 'Run'}
          title={running ? 'Stop' : `Run ${fileName || 'this file'}`}
        >
          {running ? <StopIcon /> : <PlayIcon />}
        </button>
        <span className="sandbox-note" title={`${fileName} · ${lang.label}`}>
          {fileName ? `${fileName} · ` : ''}
          {lang.label} · runs in your browser
        </span>
        {getLanguage(language) === 'python' && (
          <button
            className="stdin-toggle"
            onClick={() => setShowStdin((s) => !s)}
            aria-expanded={showStdin}
            title="Values for input()"
          >
            <InputIcon />
            Input
            {stdinCount > 0 && <span className="stdin-count">{stdinCount}</span>}
          </button>
        )}
        <PetPicker value={pet} onChange={choosePet} />
      </div>

      {showStdin && (
        <div className="stdin-panel">
          <div className="stdin-head">
            <span>
              Answers for <code>input()</code>
            </span>
            <span>one per line</span>
          </div>
          <textarea
            className="stdin-box"
            placeholder={'Values for input(), one per line\ne.g.\nAlice\n25'}
            value={stdinText}
            onChange={(e) => setStdinText(e.target.value)}
            rows={3}
            spellCheck={false}
            aria-label="Input values"
          />
        </div>
      )}

      <div className={`output-bar status--${status}`}>
        <span className="status-dot" />
        <span className="status-text" aria-live="polite">
          {statusLabel(status, elapsed)}
        </span>
        <span className="output-actions">
          <button className="out-btn" onClick={copy} disabled={!hasResult} aria-label="Copy output" title="Copy output">
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
          <button className="out-btn" onClick={clear} disabled={running || status === 'idle'} aria-label="Clear output" title="Clear output">
            <ClearIcon />
          </button>
        </span>
      </div>

      <div className={`output-wrap ${pet !== 'none' ? 'has-pet' : ''} ${petEmpty ? 'output-wrap--empty' : ''}`}>
        {pet !== 'none' && <PetCompanion pet={pet} status={status} empty={petEmpty} />}
        <pre className={`sandbox-output ${status === 'idle' ? 'is-idle' : ''} ${status === 'error' ? 'is-error' : ''}`}>{output}</pre>
      </div>
      <iframe
        key={frameKey}
        ref={iframeRef}
        title="sandbox"
        src="/sandbox.html"
        sandbox="allow-scripts"
        style={{ display: 'none' }}
        onLoad={() => {
          readyRef.current = true;
          if (pendingRef.current) {
            iframeRef.current.contentWindow.postMessage(pendingRef.current, '*');
            pendingRef.current = null;
          }
        }}
      />
    </div>
  );
}
