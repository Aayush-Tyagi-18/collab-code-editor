import React from 'react';
import Mascot from './Mascot.jsx';
import { useTimer } from './useStudy.js';
import {
  FOCUS_CHOICES,
  DEFAULT_FOCUS,
  BREAK_MINUTES,
  startTimer,
  stopTimer,
  formatClock
} from './studyState.js';

// A focus / break timer the whole room shares. Anyone can start or stop it.
// While it runs the mascot is awake; on a break it naps.
export default function FocusTimer({ ymap, name = '' }) {
  const view = useTimer(ymap);
  const [minutes, setMinutes] = React.useState(DEFAULT_FOCUS);

  const start = (phase, mins) => startTimer(ymap, phase, mins, { by: name });
  const napping = (view.state === 'running' || view.state === 'done') && view.phase === 'break';
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const progress = view.state === 'running' ? view.fraction : view.state === 'done' ? 1 : 0;

  let label = 'Ready when you are';
  if (view.state === 'running') label = view.phase === 'focus' ? 'Focus' : 'Break';
  if (view.state === 'done') label = view.phase === 'focus' ? 'Nice work: time for a break' : 'Break is over';

  return (
    <section className="study-card timer-card" aria-label="Focus timer">
      <h2 className="study-card-title">Focus timer</h2>

      <div className={`timer-dial timer-dial--${view.state === 'running' ? view.phase : view.state}`}>
        <svg viewBox="0 0 100 100" width="132" height="132" aria-hidden="true">
          <circle cx="50" cy="50" r={radius} className="timer-track" />
          <circle
            cx="50"
            cy="50"
            r={radius}
            className="timer-arc"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            transform="rotate(-90 50 50)"
          />
        </svg>
        <div className="timer-centre">
          {view.state === 'running' ? (
            <span className="timer-clock" role="timer" aria-label="Time left">
              {formatClock(view.remainingMs)}
            </span>
          ) : (
            <Mascot size={46} nap={napping} />
          )}
        </div>
      </div>

      <p className="timer-label" role="status">
        {label}
        {view.state === 'running' && view.by ? <span className="timer-by"> · started by {view.by}</span> : null}
      </p>

      {view.state === 'running' ? (
        <button type="button" className="timer-btn timer-btn--stop" onClick={() => stopTimer(ymap)}>
          Stop
        </button>
      ) : (
        <>
          <div className="timer-choices" role="group" aria-label="Focus length">
            {FOCUS_CHOICES.map((m) => (
              <button
                key={m}
                type="button"
                className={`timer-chip ${minutes === m ? 'timer-chip--on' : ''}`}
                aria-pressed={minutes === m}
                onClick={() => setMinutes(m)}
              >
                {m} min
              </button>
            ))}
          </div>
          <div className="timer-actions">
            <button type="button" className="timer-btn" onClick={() => start('focus', minutes)}>
              Start focus
            </button>
            <button type="button" className="timer-btn timer-btn--ghost" onClick={() => start('break', BREAK_MINUTES)}>
              {BREAK_MINUTES} min break
            </button>
          </div>
        </>
      )}
    </section>
  );
}
