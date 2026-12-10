import React, { useEffect, useRef, useState } from 'react';
import LiveDemo from './LiveDemo.jsx';
import { MascotGear } from './Mascot.jsx';
import Transform from './Transform.jsx';

// Put your own profile links here.
export const GITHUB_URL = 'https://github.com/Aayush-Tyagi-18';
export const LINKEDIN_URL = 'https://www.linkedin.com/in/aayush-tyagi-b67059286';

const GithubIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path
      fill="currentColor"
      d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
    />
  </svg>
);
const LinkedinIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path
      fill="currentColor"
      d="M20.45 20.45h-3.56v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"
    />
  </svg>
);

// ---------------------------------------------------------------------------
// The mascot, with moods. Same shapes as Mascot.jsx; only the face changes.
// It winks or laughs now and then by itself, and laughs when clicked.
// ---------------------------------------------------------------------------
const MOOD_MS = { wink: 900, laugh: 1600 };
export const TAP_WINDOW_MS = 1200; // three taps inside this long start the transformation

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// onTripleTap(rect): called with the mascot's position on the page after the
// third quick tap. onTapCount(n): how many quick taps so far (1, 2), and 0 once
// they have run out or the transformation starts; the speech bubble uses it.
export function LiveMascot({ size = 200, onTripleTap, onTapCount }) {
  const [mood, setMood] = useState('smile'); // smile | wink | laugh
  const resetTimer = useRef(null);
  const taps = useRef([]);
  const button = useRef(null);
  const tapReset = useRef(null);

  useEffect(() => {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return undefined;
    let t;
    const schedule = () => {
      t = setTimeout(() => {
        const next = Math.random() < 0.6 ? 'wink' : 'laugh';
        setMood(next);
        t = setTimeout(() => {
          setMood('smile');
          schedule();
        }, MOOD_MS[next]);
      }, 2500 + Math.random() * 3500);
    };
    schedule();
    return () => clearTimeout(t);
  }, []);

  useEffect(
    () => () => {
      clearTimeout(resetTimer.current);
      clearTimeout(tapReset.current);
    },
    []
  );

  const laughNow = () => {
    const t = Date.now();
    taps.current = [...taps.current.filter((x) => t - x < TAP_WINDOW_MS), t];
    if (onTripleTap && taps.current.length >= 3) {
      taps.current = [];
      clearTimeout(tapReset.current);
      if (onTapCount) onTapCount(0);
      onTripleTap(button.current ? button.current.getBoundingClientRect() : null);
      return;
    }
    if (onTapCount) {
      onTapCount(taps.current.length);
      clearTimeout(tapReset.current);
      tapReset.current = setTimeout(() => onTapCount(0), TAP_WINDOW_MS);
    }
    setMood('laugh');
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setMood('smile'), MOOD_MS.laugh);
  };

  return (
    <button
      type="button"
      ref={button}
      className={`live-mascot live-mascot--${mood}`}
      data-mood={mood}
      onClick={laughNow}
      aria-label="Make the mascot laugh"
    >
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect x="22" y="6" width="20" height="52" rx="10" className="mascot-body" />
        <rect x="14" y="6" width="36" height="9" rx="4.5" className="mascot-body" />
        <rect x="14" y="49" width="36" height="9" rx="4.5" className="mascot-body" />
        {mood === 'laugh' ? (
          <>
            <path d="M24 31q3-4 6 0" className="face-line" />
            <path d="M34 31q3-4 6 0" className="face-line" />
            <path d="M25.5 37h13q-1 8-6.5 8t-6.5-8z" className="face-mouth" />
          </>
        ) : (
          <>
            <circle cx="27" cy="30" r="3.4" className="mascot-eye" />
            {mood === 'wink' ? (
              <path d="M34 30.5q3-3 6 0" className="face-line" />
            ) : (
              <circle cx="37" cy="30" r="3.4" className="mascot-eye" />
            )}
            <path d={mood === 'wink' ? 'M25 38c2 4.5 12 4.5 14 0' : 'M26 38c2 3 10 3 12 0'} className="face-line" />
          </>
        )}
        <MascotGear />
      </svg>
    </button>
  );
}

// ---------------------------------------------------------------------------
// What the mascot says. It waits a moment, then speaks up; once someone starts
// tapping it counts them in. The words follow the page's mode.
// ---------------------------------------------------------------------------
export const BUBBLE_DELAY_MS = 1500;
const BUBBLE_LINES = {
  code: "Tap me 3 times if you don't wanna code",
  study: 'Tap me 3 times to get back to coding'
};
const BUBBLE_TAPS = { 1: 'Two more…', 2: 'One more!' };

export function MascotBubble({ mode = 'code', taps = 0 }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), BUBBLE_DELAY_MS);
    return () => clearTimeout(t);
  }, []);
  if (!ready) return null;
  // aria-hidden: it repeats what the (labelled) button already offers
  return (
    <div className="mascot-bubble" aria-hidden="true" data-taps={taps}>
      {BUBBLE_TAPS[taps] || BUBBLE_LINES[mode === 'study' ? 'study' : 'code']}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The architecture flowchart. Pick a box (hover, tap or keyboard) to see what
// it does; the lines that touch it light up and start flowing.
// ---------------------------------------------------------------------------
const W = 150;
const H = 76;
const NODES = [
  {
    id: 'sandbox', x: 20, y: 20, tone: 'mint', title: 'Code runner', sub: 'JS + Python',
    text: 'Your code runs inside your own browser in a locked-down sandbox, so nothing runs on a server and nothing can touch the page around it.',
    tech: ['Web Worker', 'Pyodide', 'iframe sandbox']
  },
  {
    id: 'browser', x: 20, y: 170, tone: 'coral', title: 'Your browser', sub: 'editor + chat',
    text: 'The editor keeps its own copy of the project. Typing changes your copy at once, then the change is shared with everyone else.',
    tech: ['React', 'CodeMirror 6', 'Yjs']
  },
  {
    id: 'voice', x: 20, y: 320, tone: 'pink', title: 'Voice', sub: 'peer to peer',
    text: 'Audio goes straight between people. It never passes through the collab server, which only helps them find each other.',
    tech: ['WebRTC', 'PeerJS']
  },
  {
    id: 'auth', x: 305, y: 20, tone: 'sky', title: 'Sign-in', sub: 'accounts',
    text: 'Handles passwords, GitHub and Google sign-in, and email verification, so the project never stores a password itself.',
    tech: ['Supabase Auth', 'OAuth']
  },
  {
    id: 'server', x: 305, y: 170, tone: 'sun', title: 'Sync server', sub: 'the gatekeeper',
    text: 'Passes edits between people and decides who may enter or write. Locked rooms and chat-off are enforced here, because a modified browser can send anything.',
    tech: ['Node.js', 'y-websocket', 'ws']
  },
  {
    id: 'ai', x: 305, y: 320, tone: 'coral', title: 'Bit', sub: 'AI helper',
    text: 'Answers questions about the open file, or edits it live with its own cursor. The server holds the key and sends the model one file at a time.',
    tech: ['Groq', 'OpenAI-style API']
  },
  {
    id: 'db', x: 590, y: 170, tone: 'mint', title: 'Database', sub: 'rooms survive',
    text: 'Every edit is saved, so rooms are still there after a restart. The tables are private and the server waits for them to load before letting anyone in.',
    tech: ['Postgres', 'Row-level security']
  }
];
const EDGES = [
  ['browser', 'sandbox', 'runs code'],
  ['browser', 'server', 'live edits'],
  ['browser', 'voice', 'audio'],
  ['browser', 'auth', 'sign in'],
  ['server', 'auth', 'checks token'],
  ['server', 'db', 'saves rooms'],
  ['server', 'ai', 'asks Bit']
];
const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));
const center = (n) => ({ x: n.x + W / 2, y: n.y + H / 2 });

export function Flowchart() {
  const [sel, setSel] = useState('server');
  const node = byId[sel];

  const pick = (id) => () => setSel(id);
  const onKey = (id) => (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSel(id);
    }
  };

  return (
    <div className="fc">
      <div className="fc-scroll">
        <svg viewBox="0 0 760 416" role="group" aria-label="How collab is put together">
          {EDGES.map(([a, b, label]) => {
            const p = center(byId[a]);
            const q = center(byId[b]);
            const on = sel === a || sel === b;
            return (
              <g key={`${a}-${b}`}>
                <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className={`fc-edge ${on ? 'fc-edge--on' : ''}`} />
                <text x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 + 4} className={`fc-edge-label ${on ? 'fc-edge-label--on' : ''}`}>
                  {label}
                </text>
              </g>
            );
          })}
          {NODES.map((n) => (
            <g
              key={n.id}
              className={`fc-node fc-node--${n.tone} ${sel === n.id ? 'fc-node--on' : ''}`}
              role="button"
              tabIndex={0}
              aria-pressed={sel === n.id}
              aria-label={`${n.title}: ${n.sub}`}
              onClick={pick(n.id)}
              onMouseEnter={pick(n.id)}
              onFocus={pick(n.id)}
              onKeyDown={onKey(n.id)}
            >
              <rect x={n.x} y={n.y} width={W} height={H} rx="18" />
              <text x={n.x + W / 2} y={n.y + 33} className="fc-title">{n.title}</text>
              <text x={n.x + W / 2} y={n.y + 54} className="fc-sub">{n.sub}</text>
            </g>
          ))}
        </svg>
      </div>

      <div className={`fc-detail fc-detail--${node.tone}`} aria-live="polite">
        <h3>{node.title}</h3>
        <p>{node.text}</p>
        <ul>
          {node.tech.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
// mode: 'code' | 'study'. Three taps on the mascot switch between them with
// a flash; the app owns the mode (it also sets the page's theme), this page
// only asks for the change through onModeChange.
export default function Landing({ onGetStarted, mode = 'code', onModeChange = () => {} }) {
  const [fx, setFx] = useState(null); // { to, rect } while the transformation plays
  const [taps, setTaps] = useState(0); // quick taps on the mascot so far
  const study = mode === 'study';

  const transform = (rect) => {
    const to = study ? 'code' : 'study';
    if (prefersReducedMotion()) onModeChange(to); // no animation, just the change
    else setFx({ to, rect });
  };

  return (
    <div className={`landing ${fx ? 'landing--xform' : ''}`} data-mode={mode}>
      {fx && (
        <Transform to={fx.to} from={fx.rect} onSwitch={() => onModeChange(fx.to)} onDone={() => setFx(null)} />
      )}
      <header className="landing-nav">
        <div className="landing-brand">collab</div>
        <nav className="landing-links" aria-label="Links">
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" aria-label="GitHub profile" title="GitHub">
            <GithubIcon />
          </a>
          <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" aria-label="LinkedIn profile" title="LinkedIn">
            <LinkedinIcon />
          </a>
          <button type="button" className="landing-signin" onClick={onGetStarted}>
            Sign in
          </button>
        </nav>
      </header>

      <section className="landing-hero">
        <div className="landing-hero-text">
          {study ? (
            <>
              <h1>Study together, live.</h1>
              <p>
                The same room, tuned for studying: shared notes everyone can edit, a focus timer, voice, and Bit as a
                tutor that quizzes you from your own notes.
              </p>
            </>
          ) : (
            <>
              <h1>Write code together, live.</h1>
              <p>
                collab is a shared editor for study groups and small teams. Everyone types in the same files at once,
                runs the code in the browser, and can ask Bit, the built-in AI helper, for a hand.
              </p>
            </>
          )}
          <div className="landing-cta">
            <button type="button" className="lobby-primary landing-start" onClick={onGetStarted}>
              Get started
            </button>
            <span className="landing-hint">
              {study
                ? 'Pick coding or study when you start a room.'
                : 'Free to use. Sign in with GitHub, Google or email.'}
            </span>
          </div>
        </div>
        <div className="landing-mascot-wrap">
          {!fx && <MascotBubble key={mode} mode={mode} taps={taps} />}
          <LiveMascot size={210} onTripleTap={transform} onTapCount={setTaps} />
        </div>
      </section>

      {!study && (
        <section className="landing-demo" aria-label="Demo">
          <h2>See it in action</h2>
          <p className="landing-flow-note">
            Two people, one file, no refresh. Start a room and send the link to try it yourself.
          </p>
          <LiveDemo />
        </section>
      )}

      <section className="landing-purpose" aria-label="What collab is for">
        {study ? (
          <>
            <div>
              <h2>Notes, together</h2>
              <p>One page of notes with live cursors. Everyone adds to it while you talk it through on voice.</p>
            </div>
            <div>
              <h2>Focus as a group</h2>
              <p>A shared timer for focus and breaks, and a goals list so the whole room knows what today is for.</p>
            </div>
            <div>
              <h2>Learn with Bit</h2>
              <p>Bit reads your notes and quizzes you, summarises them, or guides you to the answer without giving it away.</p>
            </div>
          </>
        ) : (
          <>
            <div>
              <h2>Edit together</h2>
              <p>Live cursors, several files and chat. Changes merge instantly, even when two people type at the same moment.</p>
            </div>
            <div>
              <h2>Run it in the browser</h2>
              <p>JavaScript and Python run on your own machine in a sandbox. There is nothing to install.</p>
            </div>
            <div>
              <h2>Stay in control</h2>
              <p>Hosts can lock a room, approve who joins and switch chat off. The server enforces it, not the page.</p>
            </div>
          </>
        )}
      </section>

      <section className="landing-flow" aria-label="Architecture">
        <h2>How it works</h2>
        <p className="landing-flow-note">
          Built to learn how real-time collaboration works under the hood. Hover or tap a box to see what it does.
        </p>
        <Flowchart />
      </section>

      <footer className="landing-foot">
        <button type="button" className="lobby-primary landing-start" onClick={onGetStarted}>
          Get started
        </button>
      </footer>
    </div>
  );
}
