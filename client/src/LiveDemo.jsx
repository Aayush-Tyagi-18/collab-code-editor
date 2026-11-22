import React, { useEffect, useRef, useState } from 'react';

// A scripted, looping demo for the landing page: two people type into the same
// file at the same time, then run it. Nothing here is real collaboration; it is
// a timeline of "frames" that decides what each person has typed so far.

export const FRAME_MS = 60;
const LINE_PAUSE = 6; // frames spent "thinking" at the end of a line

const AVA = {
  name: 'Ava',
  color: '#FF6B5B',
  start: 0,
  lines: ['def greet(name):', '    return f"Hello, {name}!"']
};
const SAM = {
  name: 'Sam',
  color: '#4EA8DE',
  start: 22,
  lines: ['for who in ["Sam", "Ava"]:', '    print(greet(who))']
};
const OUTPUT = ['Hello, Sam!', 'Hello, Ava!'];

export const RUN_AT = 88; // the run button is pressed
export const OUTPUT_AT = 96; // the result appears
export const LOOP = 150; // then everything starts over

// What a person has typed after `t` frames, and which of their lines the caret is on.
export function typed(lines, start, t) {
  let n = Math.max(0, t - start);
  const shown = lines.map(() => '');
  let caret = 0;
  for (let i = 0; i < lines.length; i++) {
    caret = i;
    shown[i] = lines[i].slice(0, n);
    if (n < lines[i].length + LINE_PAUSE) break;
    n -= lines[i].length + LINE_PAUSE;
  }
  return { shown, caret };
}

// Light syntax colouring, enough to look like the real editor.
function highlight(text) {
  const token = /(\b(?:def|return|for|in)\b)|(f?"[^"]*"?)|(\bprint\b|\bgreet\b)/g;
  const parts = [];
  let last = 0;
  let m;
  while ((m = token.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const kind = m[1] ? 'k' : m[2] ? 's' : 'f';
    parts.push(
      <span key={m.index} className={`demo-${kind}`}>
        {m[0]}
      </span>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function LiveDemo() {
  const [reduced] = useState(prefersReducedMotion);
  const [t, setT] = useState(reduced ? OUTPUT_AT + 10 : 0); // reduced motion: show the finished picture
  const [visible, setVisible] = useState(true);
  const box = useRef(null);

  // Only animate while it is on screen.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !box.current) return undefined;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    io.observe(box.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || !visible) return undefined;
    const id = setInterval(() => setT((x) => (x + 1) % LOOP), FRAME_MS);
    return () => clearInterval(id);
  }, [reduced, visible]);

  const a = typed(AVA.lines, AVA.start, t);
  const s = typed(SAM.lines, SAM.start, t);
  const rows = [
    { text: a.shown[0], who: AVA, caret: a.caret === 0 },
    { text: a.shown[1], who: AVA, caret: a.caret === 1 },
    { text: '', who: null, caret: false },
    { text: s.shown[0], who: SAM, caret: s.caret === 0 },
    { text: s.shown[1], who: SAM, caret: s.caret === 1 }
  ];

  const running = t >= RUN_AT && t < OUTPUT_AT;
  const finished = t >= OUTPUT_AT;
  const status = finished ? 'Finished in 0.1s' : running ? 'Running…' : 'Ready';

  return (
    <div
      ref={box}
      className="demo"
      role="img"
      aria-label="Animated demo: two people type into the same Python file at the same time, then run it."
    >
      <div className="demo-window" aria-hidden="true">
        <div className="demo-top">
          <span className="demo-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="demo-file">main.py</span>
          <span className="demo-people">
            {[AVA, SAM].map((p) => (
              <span key={p.name} className="demo-avatar" style={{ backgroundColor: p.color }}>
                {p.name.slice(0, 2).toUpperCase()}
              </span>
            ))}
          </span>
        </div>

        <div className="demo-code">
          {rows.map((row, i) => (
            <div
              key={i}
              className="demo-row"
              style={row.who ? { '--c': row.who.color } : undefined}
              data-owner={row.who ? row.who.name : ''}
            >
              <span className="demo-gutter">{i + 1}</span>
              <span className="demo-text">
                {highlight(row.text)}
                {row.caret && (
                  <span className="demo-caret" style={{ '--c': row.who.color }}>
                    <i className="demo-flag">{row.who.name}</i>
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>

        <div className="demo-out">
          <span className={`demo-run ${running ? 'demo-run--pulse' : ''}`}>
            <svg viewBox="0 0 24 24" width="12" height="12">
              <path d="M8 5.6v12.8a1 1 0 0 0 1.52.85l10.4-6.4a1 1 0 0 0 0-1.7L9.52 4.75A1 1 0 0 0 8 5.6z" fill="currentColor" />
            </svg>
          </span>
          <span className={`demo-status ${finished ? 'demo-status--ok' : ''}`}>{status}</span>
          <pre className="demo-result">{finished ? OUTPUT.join('\n') : 'Run your code to see output here.'}</pre>
        </div>
      </div>
    </div>
  );
}
