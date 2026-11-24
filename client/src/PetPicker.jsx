import React, { useEffect, useRef, useState } from 'react';
import PetSprite from './PetSprite.jsx';
import { PET_CHOICES } from './pets.js';

const PawIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">
    <ellipse cx="12" cy="16.5" rx="5.2" ry="4" />
    <circle cx="5.8" cy="10.6" r="2.2" />
    <circle cx="9.9" cy="6.6" r="2.2" />
    <circle cx="14.1" cy="6.6" r="2.2" />
    <circle cx="18.2" cy="10.6" r="2.2" />
  </svg>
);
const NoPetIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="8" />
    <path d="M6.5 17.5l11-11" />
  </svg>
);

// A small button in the output toolbar that opens a list of pets (and "No pet").
// The choice itself is kept by the parent; this only shows it and reports clicks.
export default function PetPicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (root.current && !root.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = PET_CHOICES.find((c) => c.id === value) || PET_CHOICES[0];

  return (
    <div className="pet-picker" ref={root}>
      <button
        type="button"
        className="pet-picker-btn"
        aria-label="Choose a pet"
        aria-haspopup="true"
        aria-expanded={open}
        title={value === 'none' ? 'Pets are off' : `Your pet: ${current.label}`}
        onClick={() => setOpen((o) => !o)}
      >
        {value === 'none' ? <PawIcon /> : <PetSprite pet={value} size={22} />}
      </button>

      {open && (
        <div className="pet-menu" role="radiogroup" aria-label="Your pet">
          {PET_CHOICES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={c.id === value}
              className="pet-menu-item"
              onClick={() => {
                onChange(c.id);
                setOpen(false);
              }}
            >
              <span className="pet-menu-art">{c.id === 'none' ? <NoPetIcon /> : <PetSprite pet={c.id} size={34} />}</span>
              <span className="pet-menu-text">
                <strong>{c.label}</strong>
                <small>{c.blurb}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
