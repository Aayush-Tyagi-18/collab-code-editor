import React, { useEffect, useRef, useState } from 'react';
import PetSprite from './PetSprite.jsx';
import { PETS } from './pets.js';

const HAPPY_MS = 2600; // how long it celebrates a successful run
const WORRIED_MS = 3600; // how long it frets over a failed one
const PET_MS = 1400; // how long it enjoys being clicked

// The pet in the output panel. It reacts to how the last run went: it celebrates
// when the code works (the toad leaps), looks worried when it fails, and calms down
// again after a few seconds. Clicking it makes it happy. `empty` is the panel with
// nothing in it yet: then the pet sits in the middle, bigger, with a little caption.
export default function PetCompanion({ pet, status, empty = false }) {
  const def = PETS[pet];
  const [mood, setMood] = useState('idle'); // idle | happy | worried
  const timer = useRef(null);

  const feel = (next, ms) => {
    clearTimeout(timer.current);
    setMood(next);
    if (ms) timer.current = setTimeout(() => setMood('idle'), ms);
  };

  useEffect(() => {
    if (status === 'ok') feel('happy', HAPPY_MS);
    else if (status === 'error') feel('worried', WORRIED_MS);
    else feel('idle');
  }, [status]);

  useEffect(() => () => clearTimeout(timer.current), []);

  if (!def) return null;
  const line = mood === 'happy' ? def.says.happy : mood === 'worried' ? def.says.worried : '';

  return (
    <div className={`pet-spot pet-mood--${mood} ${empty ? 'pet-spot--empty' : ''}`} data-pet={pet} data-mood={mood}>
      {line && (
        <span className="pet-bubble" aria-hidden="true">
          {line}
        </span>
      )}
      <button
        type="button"
        className="pet-btn"
        onClick={() => feel('happy', PET_MS)}
        aria-label={`Say hi to ${def.name}`}
        title={def.name}
      >
        <PetSprite pet={pet} mood={mood} size={empty ? 88 : 52} />
      </button>
      {empty && <div className="pet-caption">{def.name} is ready when you are.</div>}
    </div>
  );
}
