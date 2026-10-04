import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LANGUAGES, getLanguage } from './languages.js';

// Max wall-clock time per run. Python's is generous because the first
// run downloads the Pyodide runtime (~10 MB).
const LIMITS_MS = { javascript: 10000, python: 90000 };

export default function Sandbox({ ytext, language }) {
  const lang = LANGUAGES[getLanguage(language)];
  const iframeRef = useRef(null);
  const readyRef = useRef(false);
  const pendingRef = useRef(null);
  const runRef = useRef(null); // { id, timer } for the run in flight
  const idRef = useRef(0);
  const [frameKey, setFrameKey] = useState(0);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState('Run your code to see output here.');

  const finish = useCallback((text) => {
    if (runRef.current?.timer) clearTimeout(runRef.current.timer);
    runRef.current = null;
    setRunning(false);
    if (text !== undefined) setOutput(text);
  }, []);

  // Stopping = reloading the sandbox iframe, which kills any running worker.
  const stop = useCallback(
    (text) => {
      readyRef.current = false;
      pendingRef.current = null;
      finish(text);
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
        finish(parts.join('\n') || '(no output)');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (runRef.current?.timer) clearTimeout(runRef.current.timer);
    };
  }, [finish]);

  const send = (msg) => {
    if (readyRef.current) iframeRef.current.contentWindow.postMessage(msg, '*');
    else pendingRef.current = msg; // iframe still (re)loading; flushed in onLoad
  };

  const run = () => {
    const code = ytext.toString();
    if (!code.trim()) {
      setOutput('Nothing to run yet — write some code first.');
      return;
    }
    setRunning(true);
    setOutput('Running…');
    const id = ++idRef.current;
    const ms = LIMITS_MS[getLanguage(language)] || 10000;
    runRef.current = {
      id,
      timer: setTimeout(() => stop(`Stopped: took longer than ${ms / 1000}s.`), ms)
    };
    send({ type: 'run', id, language: getLanguage(language), code });
  };

  return (
    <div className="sandbox-pane">
      <div className="sandbox-toolbar">
        <button onClick={run} disabled={running}>
          {running ? 'Running…' : '▶ Run'}
        </button>
        {running && (
          <button className="stop-btn" onClick={() => stop('Stopped.')}>
            ■ Stop
          </button>
        )}
        <span className="sandbox-note">{lang.label} · runs in your browser</span>
      </div>
      <pre className="sandbox-output">{output}</pre>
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
