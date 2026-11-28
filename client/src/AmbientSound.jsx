import React, { useEffect, useRef, useState } from 'react';
import { SOUNDS, createAmbient, isAmbientSupported } from './ambientAudio.js';

const VOLUME_KEY = 'collab-ambient-volume';
const DEFAULT_VOLUME = 0.4;

const readVolume = () => {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    return localStorage.getItem(VOLUME_KEY) !== null && v >= 0 && v <= 1 ? v : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
};
const saveVolume = (v) => {
  try {
    localStorage.setItem(VOLUME_KEY, String(v));
  } catch {
    /* not remembered, still applies for now */
  }
};

// Background sound for studying: rain or lo-fi. It plays on this device only,
// starts off every time (browsers need a click before they allow sound), and
// stops when you leave the room.
export default function AmbientSound() {
  const engine = useRef(null);
  const [playing, setPlaying] = useState(null);
  const [volume, setVolume] = useState(readVolume);
  const [error, setError] = useState('');
  const supported = isAmbientSupported();

  // Silence and release the audio device when the room is left. (Set back to
  // null so a development double-mount doesn't keep a disposed player.)
  useEffect(
    () => () => {
      if (engine.current) engine.current.dispose();
      engine.current = null;
    },
    []
  );

  const toggle = (id) => {
    setError('');
    if (!engine.current) engine.current = createAmbient({ volume });
    if (playing === id) {
      engine.current.stop();
      setPlaying(null);
    } else if (engine.current.play(id)) {
      setPlaying(id);
    } else {
      setError("Couldn't start the sound in this browser.");
    }
  };

  const changeVolume = (e) => {
    const v = Number(e.target.value) / 100;
    setVolume(v);
    saveVolume(v);
    if (engine.current) engine.current.setVolume(v);
  };

  const label = SOUNDS.find((s) => s.id === playing);

  return (
    <section className="study-card ambient-card" aria-label="Ambient sound">
      <h2 className="study-card-title">Ambient sound</h2>
      <div className="ambient-choices" role="group" aria-label="Sound">
        {SOUNDS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`ambient-chip ${playing === s.id ? 'ambient-chip--on' : ''}`}
            aria-pressed={playing === s.id}
            disabled={!supported}
            onClick={() => toggle(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <label className="ambient-volume">
        <span>Volume</span>
        <input
          type="range"
          min="0"
          max="100"
          value={Math.round(volume * 100)}
          onChange={changeVolume}
          disabled={!supported}
          aria-label="Ambient volume"
        />
      </label>
      <p className="ambient-note" aria-live="polite">
        {!supported
          ? "This browser can't play ambient sound."
          : error ||
            (label
              ? `Playing ${label.label.toLowerCase()}. Only you can hear it.`
              : 'Plays on your device only. On voice? Use headphones.')}
      </p>
    </section>
  );
}
