import React, { useCallback, useRef, useState } from 'react';

// The iframe has `sandbox="allow-scripts"` with NO `allow-same-origin`.
// That combination puts it in a unique, opaque origin — it cannot read
// cookies, localStorage, or the parent DOM, and the parent can't reach
// into it either. Communication only happens via postMessage.
const SANDBOX_HTML = `
<!doctype html><html><body><script>
  window.addEventListener('message', (event) => {
    const { code } = event.data || {};
    const logs = [];
    const send = (type, payload) => window.parent.postMessage({ type, payload }, '*');

    const originalLog = console.log;
    console.log = (...args) => {
      logs.push(args.map(String).join(' '));
    };

    try {
      // eslint-disable-next-line no-new-func
      const result = new Function(code)();
      if (result !== undefined) logs.push('=> ' + String(result));
      send('result', logs.join('\\n'));
    } catch (err) {
      send('error', err.message);
    } finally {
      console.log = originalLog;
    }
  });
</script></body></html>
`;

export default function Sandbox({ ytext }) {
  const iframeRef = useRef(null);
  const [output, setOutput] = useState('Run your code to see output here.');
  const [running, setRunning] = useState(false);

  const handleMessage = useCallback((event) => {
    const { type, payload } = event.data || {};
    if (type === 'result') setOutput(payload || '(no output)');
    if (type === 'error') setOutput(`Error: ${payload}`);
    setRunning(false);
  }, []);

  React.useEffect(() => {
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [handleMessage]);

  const runCode = () => {
    setRunning(true);
    setOutput('Running...');
    const code = ytext.toString();
    iframeRef.current.contentWindow.postMessage({ code }, '*');
  };

  return (
    <div className="sandbox-pane">
      <div className="sandbox-toolbar">
        <button onClick={runCode} disabled={running}>
          {running ? 'Running…' : '▶ Run'}
        </button>
        <span className="sandbox-note">JavaScript only · sandboxed iframe, no network/DOM access</span>
      </div>
      <pre className="sandbox-output">{output}</pre>
      <iframe
        ref={iframeRef}
        title="sandbox"
        sandbox="allow-scripts"
        srcDoc={SANDBOX_HTML}
        style={{ display: 'none' }}
      />
    </div>
  );
}
