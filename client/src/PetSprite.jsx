import React from 'react';
import { PETS, PALETTE, OUTLINE } from './pets.js';

const fill = ([x, y, w, h, c], key) => <rect key={key} x={x} y={y} width={w} height={h} fill={PALETTE[c]} />;
// Every body shape also gets a one-pixel outline underneath, which is what gives the sticker look.
const edge = ([x, y, w, h], key) => <rect key={key} x={x - 1} y={y - 1} width={w + 2} height={h + 2} fill={OUTLINE} />;

// One pet, drawn from its shapes. mood: idle | happy | worried. The classes are
// what the CSS animates (tail wag, blinking, the sweat drop).
export default function PetSprite({ pet, mood = 'idle', size = 56 }) {
  const def = PETS[pet];
  if (!def) return null;
  const face = def.face[mood] || def.face.idle;
  return (
    <svg
      className={`pet-sprite pet-sprite--${pet} pet-sprite--${mood}`}
      width={size}
      height={size}
      viewBox="-1 -1 18 18"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <g>{[...def.body, ...def.tail].map(edge)}</g>
      <g>{def.body.map(fill)}</g>
      <g className="pet-tail">{def.tail.map(fill)}</g>
      <g className="pet-face">
        <g className="pet-eyes">{face.eyes.map(fill)}</g>
        <g>{face.mouth.map(fill)}</g>
        <g className="pet-drop">{face.extra.map(fill)}</g>
      </g>
    </svg>
  );
}
