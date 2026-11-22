import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

// A short first-visit tour of the room: three tooltips that point at real parts
// of the screen. It finds its targets by CSS selector, so it needs no changes to
// the components it points at, and it quietly leaves out any step whose target
// isn't there (for example, Bit when the AI helper isn't set up on the server).
// It shows once per browser.

const DONE_KEY = 'collab-tour-done';
const TIP_W = 290;

export const STEPS = [
  {
    id: 'files',
    sel: '.file-tree, .tree-rail',
    where: 'right',
    title: 'Your files',
    text: 'Every file in the project is listed here. Click one to open it, or press + to add another. Ctrl+B tucks the list away.'
  },
  {
    id: 'run',
    sel: '.run-btn',
    where: 'below',
    title: 'Run it here',
    text: 'Press the green button to run the open file right in your browser. Python files can import each other.'
  },
  {
    id: 'bit',
    sel: '.ai-toggle',
    where: 'above',
    title: 'Meet Bit',
    text: 'Ask Bit about your code, or let it edit the file while everyone watches. You can undo what it does.'
  }
];

const readDone = () => {
  try {
    return localStorage.getItem(DONE_KEY) === '1';
  } catch {
    return false;
  }
};
const markDone = () => {
  try {
    localStorage.setItem(DONE_KEY, '1');
  } catch {
    /* storage unavailable: the tour may show again next time */
  }
};

function place(where, r) {
  const vw = window.innerWidth;
  if (!r) return { left: Math.max(12, vw / 2 - TIP_W / 2), top: 96 }; // target moved away: centre it
  const clampX = (x) => Math.min(Math.max(12, x), vw - TIP_W - 12);
  if (where === 'right') return { left: clampX(r.right + 16), top: Math.max(12, r.top) };
  if (where === 'above') {
    return { left: Math.min(Math.max(TIP_W + 12, r.right), vw - 12), top: Math.max(12, r.top - 16), transform: 'translate(-100%, -100%)' };
  }
  return { left: clampX(r.left), top: r.bottom + 16 };
}

export default function Tour({ delayMs = 2000 }) {
  const [steps, setSteps] = useState(null); // null until the tour has started
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const nextRef = useRef(null);

  // Start a moment after the room opens, so the screen has settled and Bit's
  // button (which appears once the server says it is available) is there.
  useEffect(() => {
    if (readDone()) return undefined;
    const t = setTimeout(() => {
      const found = STEPS.filter((s) => document.querySelector(s.sel));
      if (found.length >= 2) setSteps(found); // one lonely tooltip is not a tour
    }, delayMs);
    return () => clearTimeout(t);
  }, [delayMs]);

  const step = steps ? steps[i] : null;

  // Keep the spotlight on its target through resizes and scrolling.
  useLayoutEffect(() => {
    if (!step) return undefined;
    const measure = () => {
      const el = document.querySelector(step.sel);
      if (!el) return setRect(null);
      const r = el.getBoundingClientRect();
      setRect({ left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step]);

  const finish = () => {
    markDone();
    setSteps(null);
  };

  // Escape skips; focus moves to the button so Enter carries on.
  useEffect(() => {
    if (!step) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKey);
    if (nextRef.current) nextRef.current.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  if (!step) return null;
  const last = i === steps.length - 1;

  return (
    <>
      {rect && (
        <div
          className="tour-ring"
          aria-hidden="true"
          style={{ left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 }}
        />
      )}
      <div className="tour-tip" role="group" aria-label="Quick tour" style={place(step.where, rect)}>
        <div className="tour-count">
          {i + 1} of {steps.length}
        </div>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={finish}>
            Skip tour
          </button>
          <span className="tour-nav">
            {i > 0 && (
              <button type="button" className="tour-back" onClick={() => setI(i - 1)}>
                Back
              </button>
            )}
            <button type="button" ref={nextRef} className="tour-next" onClick={last ? finish : () => setI(i + 1)}>
              {last ? 'Got it' : 'Next'}
            </button>
          </span>
        </div>
      </div>
    </>
  );
}
