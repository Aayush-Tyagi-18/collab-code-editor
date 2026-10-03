import React from 'react';

// A small friendly cursor character -- this replaces the fake "pretend
// this is VS Code" chrome (file tabs, status bars) as the thing that
// gives the interface personality. It blinks and bobs gently via CSS
// (see .mascot* rules in styles.css).
export default function Mascot({ size = 56 }) {
  return (
    <svg
      className="mascot"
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
      <g className="mascot-eyes">
        <circle cx="27" cy="30" r="3.4" className="mascot-eye" />
        <circle cx="37" cy="30" r="3.4" className="mascot-eye" />
      </g>
      {/* smile */}
      <path d="M26 38c2 3 10 3 12 0" className="mascot-smile" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
