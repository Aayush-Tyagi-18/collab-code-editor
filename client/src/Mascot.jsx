import React from 'react';

// The "evolved" look: a graduation cap and round glasses. It is always drawn
// but hidden by CSS; the study theme (data-theme="study" on the page) reveals
// it, so every mascot on screen evolves the moment the theme switches, with no
// props to pass around.
export function MascotGear() {
  return (
    <g className="mascot-gear" aria-hidden="true">
      {/* mortarboard + tassel */}
      <path d="M32 1.5 55 9 32 16.5 9 9z" className="gear-cap" />
      <path d="M51 10.4V19" className="gear-tassel" />
      <circle cx="51" cy="20.5" r="1.9" className="gear-tassel-end" />
      {/* round glasses over the eyes */}
      <circle cx="27" cy="30" r="5.8" className="gear-lens" />
      <circle cx="37" cy="30" r="5.8" className="gear-lens" />
      <path d="M32.8 30h-1.6" className="gear-bridge" />
    </g>
  );
}

// A small friendly cursor character -- this replaces the fake "pretend
// this is VS Code" chrome (file tabs, status bars) as the thing that
// gives the interface personality. It blinks and bobs gently via CSS
// (see .mascot* rules in styles.css). `nap` closes its eyes (used on break).
export default function Mascot({ size = 56, nap = false }) {
  return (
    <svg
      className={`mascot ${nap ? 'mascot--nap' : ''}`}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* body: a rounded text-cursor (I-beam) shape */}
      <rect x="22" y="6" width="20" height="52" rx="10" className="mascot-body" />
      {/* serifs, like a real text cursor */}
      <rect x="14" y="6" width="36" height="9" rx="4.5" className="mascot-body" />
      <rect x="14" y="49" width="36" height="9" rx="4.5" className="mascot-body" />
      {/* eyes */}
      {nap ? (
        <g className="mascot-eyes">
          <path d="M23.8 30.5q3.2 3 6.4 0" className="face-line" />
          <path d="M33.8 30.5q3.2 3 6.4 0" className="face-line" />
        </g>
      ) : (
        <g className="mascot-eyes">
          <circle cx="27" cy="30" r="3.4" className="mascot-eye" />
          <circle cx="37" cy="30" r="3.4" className="mascot-eye" />
        </g>
      )}
      {/* smile */}
      <path d="M26 38c2 3 10 3 12 0" className="mascot-smile" strokeWidth="2.4" strokeLinecap="round" />
      <MascotGear />
    </svg>
  );
}
