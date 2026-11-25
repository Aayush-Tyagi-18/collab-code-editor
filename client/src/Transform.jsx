import React, { useEffect, useRef, useState } from 'react';
import Mascot from './Mascot.jsx';

// The reveal: after three taps on the landing-page mascot it flies from where
// it sits to the middle of the screen, the page flashes, and when the flash
// fades the colours have changed and the mascot has evolved. The overlay does
// not know about the theme: at the flash's peak it calls onSwitch, the app
// flips the theme, and the mascot (which is drawn with the theme's colours and
// reveals its cap and glasses under the study theme) changes by itself.
//
// Under reduced motion the landing page skips this and just switches.

export const STAGE_SIZE = 220;
// ms from the start of the animation
export const TIMINGS = { gather: 30, flash: 850, switchAt: 1000, reveal: 1250, done: 2300 };

export default function Transform({ to = 'study', from = null, onSwitch, onDone }) {
  const [phase, setPhase] = useState('start'); // start -> gather -> flash -> reveal
  const live = useRef({ onSwitch, onDone });
  live.current = { onSwitch, onDone };

  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase('gather'), TIMINGS.gather),
      setTimeout(() => setPhase('flash'), TIMINGS.flash),
      setTimeout(() => live.current.onSwitch && live.current.onSwitch(), TIMINGS.switchAt),
      setTimeout(() => setPhase('reveal'), TIMINGS.reveal),
      setTimeout(() => live.current.onDone && live.current.onDone(), TIMINGS.done)
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  // Where the mascot starts: on top of the one it came from.
  let start = { '--dx': '0px', '--dy': '0px', '--s': 0.3 };
  if (from && from.width > 0 && typeof window !== 'undefined') {
    start = {
      '--dx': `${from.left + from.width / 2 - window.innerWidth / 2}px`,
      '--dy': `${from.top + from.height / 2 - window.innerHeight / 2}px`,
      '--s': from.width / STAGE_SIZE
    };
  }

  return (
    <div className={`xform xform--${phase}`} data-phase={phase} data-to={to} aria-hidden="true">
      <div className="xform-stage" style={start}>
        <Mascot size={STAGE_SIZE} />
      </div>
      <p className="xform-caption">{to === 'study' ? 'Study mode' : 'Coding mode'}</p>
      <div className="xform-flash" />
    </div>
  );
}
