// Ambient sound for the study room: rain, or a slow lo-fi loop.
//
// Both are generated live with the Web Audio API, so there are no audio files
// to host or license, and nothing is downloaded. It all plays on this person's
// own device; nothing is shared with the room.
//
// Browsers only allow sound after a click, so play() must be called from one.

export const SOUNDS = [
  { id: 'rain', label: 'Rain' },
  { id: 'lofi', label: 'Lo-fi' }
];

const FADE_IN_S = 1.2;
const FADE_OUT_MS = 900;

const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
// Loudness is not linear: squaring the slider feels even to the ear.
export const gainFor = (volume) => clamp01(volume) ** 2;
export const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12);

export function isAmbientSupported(root = globalThis) {
  return Boolean(root.AudioContext || root.webkitAudioContext);
}

// A few seconds of soft, rain-like noise (pink-ish: less hiss than white).
function pinkNoiseBuffer(ctx, seconds, random) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  return buffer;
}

// Mostly silence with the odd tiny click: the crackle of an old record.
function crackleBuffer(ctx, seconds, random) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const perSample = 14 / ctx.sampleRate; // about 14 clicks a second
  for (let i = 0; i < length - 3; i++) {
    if (random() < perSample) {
      const amp = (random() * 0.8 + 0.2) * (random() < 0.5 ? -1 : 1);
      data[i] = amp;
      data[i + 1] = amp * 0.5;
      data[i + 2] = amp * 0.2;
    }
  }
  return buffer;
}

function makeKit(ctx) {
  const timers = [];
  const sources = new Set(); // everything that has been started and may still be sounding
  const nodes = [];
  const track = (n) => (nodes.push(n), n);
  return {
    timers,
    gain: (v) => {
      const g = track(ctx.createGain());
      g.gain.value = v;
      return g;
    },
    filter: (type, hz, q = 0.7) => {
      const f = track(ctx.createBiquadFilter());
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      return f;
    },
    loop(buffer, offset = 0) {
      const s = track(ctx.createBufferSource());
      s.buffer = buffer;
      s.loop = true;
      s.start(0, offset);
      sources.add(s);
      return s;
    },
    osc(type, hz, detune = 0) {
      const o = track(ctx.createOscillator());
      o.type = type;
      o.frequency.value = hz;
      o.detune.value = detune;
      sources.add(o);
      o.onended = () => sources.delete(o);
      return o;
    },
    // Stops the timers and everything still sounding, and lets go of the graph.
    stop() {
      timers.forEach((t) => (clearTimeout(t), clearInterval(t)));
      timers.length = 0;
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          /* already stopped */
        }
      }
      sources.clear();
      nodes.forEach((n) => {
        try {
          n.disconnect();
        } catch {
          /* already disconnected */
        }
      });
    }
  };
}

// ------------------------------------------------------------------ rain
function buildRain(ctx, dest, random) {
  const kit = makeKit(ctx);
  const noise = pinkNoiseBuffer(ctx, 6, random);

  // The steady wash of rain, and a low rumble underneath it.
  const wash = kit.loop(noise);
  const washHp = kit.filter('highpass', 500);
  const washLp = kit.filter('lowpass', 7000);
  const washGain = kit.gain(0.5);
  wash.connect(washHp);
  washHp.connect(washLp);
  washLp.connect(washGain);
  washGain.connect(dest);

  const rumble = kit.loop(noise, 2.5);
  const rumbleLp = kit.filter('lowpass', 260);
  const rumbleGain = kit.gain(0.55);
  rumble.connect(rumbleLp);
  rumbleLp.connect(rumbleGain);
  rumbleGain.connect(dest);

  // Individual drops, at random moments.
  const drop = () => {
    const t = ctx.currentTime;
    const o = kit.osc('sine', 1500 + random() * 3500);
    const g = kit.gain(0);
    o.connect(g);
    g.connect(dest);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.03 + random() * 0.05, t + 0.003);
    g.gain.setTargetAtTime(0, t + 0.003, 0.018);
    o.start(t);
    o.stop(t + 0.12);
    kit.timers.push(setTimeout(drop, 60 + random() * 380));
  };
  kit.timers.push(setTimeout(drop, 120));

  return { stop: () => kit.stop() };
}

// ------------------------------------------------------------------ lo-fi
const BPM = 74;
const BEAT_S = 60 / BPM;
const CHORD_S = BEAT_S * 4;
// Dm9, G13, Cmaj9, Am9 (as MIDI note numbers): the classic lo-fi turnaround.
export const CHORDS = [
  [50, 53, 57, 60, 64],
  [43, 59, 62, 64, 65],
  [48, 52, 59, 62, 64],
  [45, 52, 55, 59, 60]
];
const PENTATONIC = [72, 74, 76, 79, 81]; // C major pentatonic: every note fits every chord

function buildLofi(ctx, dest, random) {
  const kit = makeKit(ctx);

  // Warm and a little dull on purpose: everything goes through a low-pass.
  const padLp = kit.filter('lowpass', 900, 0.5);
  const padGain = kit.gain(0.9);
  padLp.connect(padGain);
  padGain.connect(dest);
  const melodyLp = kit.filter('lowpass', 2200, 0.4);
  const melodyGain = kit.gain(0.9);
  melodyLp.connect(melodyGain);
  melodyGain.connect(dest);

  // Vinyl crackle underneath.
  const crackle = kit.loop(crackleBuffer(ctx, 5, random));
  const crackleHp = kit.filter('highpass', 2000);
  const crackleGain = kit.gain(0.1);
  crackle.connect(crackleHp);
  crackleHp.connect(crackleGain);
  crackleGain.connect(dest);

  const note = (type, midi, at, length, peak, target, detune = 0) => {
    const o = kit.osc(type, midiToHz(midi), detune);
    const g = kit.gain(0);
    o.connect(g);
    g.connect(target);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.5);
    g.gain.setTargetAtTime(0, at + length - 0.7, 0.3);
    o.start(at);
    o.stop(at + length + 1);
  };

  const scheduleChord = (chord, at) => {
    for (const m of chord) {
      note('triangle', m, at, CHORD_S, 0.045, padLp, -7);
      note('triangle', m, at, CHORD_S, 0.045, padLp, 7);
    }
    note('sine', chord[0] - 12, at, CHORD_S, 0.12, padLp); // soft bass
    for (let beat = 0; beat < 4; beat++) {
      if (random() < 0.35) {
        const m = PENTATONIC[Math.floor(random() * PENTATONIC.length)];
        const t = at + beat * BEAT_S;
        const o = kit.osc('triangle', midiToHz(m));
        const g = kit.gain(0);
        o.connect(g);
        g.connect(melodyLp);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.07, t + 0.01);
        g.gain.setTargetAtTime(0, t + 0.01, 0.25);
        o.start(t);
        o.stop(t + 1.8);
      }
    }
  };

  // Keep a couple of seconds of music scheduled ahead of the clock.
  let next = ctx.currentTime + 0.1;
  let index = 0;
  const tick = () => {
    while (next < ctx.currentTime + 2) {
      scheduleChord(CHORDS[index % CHORDS.length], next);
      next += CHORD_S;
      index++;
    }
  };
  tick();
  kit.timers.push(setInterval(tick, 500));

  return { stop: () => kit.stop() };
}

const BUILDERS = { rain: buildRain, lofi: buildLofi };

// The player. One sound at a time; switching fades the old one out.
export function createAmbient({
  AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext,
  random = Math.random,
  volume = 0.4
} = {}) {
  let ctx = null;
  let level = clamp01(volume);
  let current = null; // { id, master, session }

  const fadeOutAndStop = (c, quick = false) => {
    const { master, session } = c;
    try {
      master.gain.cancelScheduledValues?.(ctx.currentTime);
      master.gain.setTargetAtTime(0, ctx.currentTime, quick ? 0.01 : 0.12);
    } catch {
      /* the context is already gone */
    }
    const finish = () => {
      session.stop();
      try {
        master.disconnect();
      } catch {
        /* already disconnected */
      }
    };
    if (quick) finish();
    else setTimeout(finish, FADE_OUT_MS);
  };

  return {
    supported: Boolean(AudioContextClass),
    current: () => (current ? current.id : null),

    // Returns true if the sound started.
    play(id) {
      const build = BUILDERS[id];
      if (!AudioContextClass || !build) return false;
      try {
        if (!ctx) ctx = new AudioContextClass();
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
        if (current) fadeOutAndStop(current);
        const master = ctx.createGain();
        master.gain.setValueAtTime(0, ctx.currentTime);
        master.gain.linearRampToValueAtTime(gainFor(level), ctx.currentTime + FADE_IN_S);
        master.connect(ctx.destination);
        current = { id, master, session: build(ctx, master, random) };
        return true;
      } catch {
        return false;
      }
    },

    stop() {
      if (!current) return;
      fadeOutAndStop(current);
      current = null;
    },

    setVolume(v) {
      level = clamp01(v);
      if (current) current.master.gain.setTargetAtTime(gainFor(level), ctx.currentTime, 0.05);
    },

    // Leaving the room: silence immediately and release the audio device.
    dispose() {
      if (current) fadeOutAndStop(current, true);
      current = null;
      if (ctx && ctx.close) {
        try {
          ctx.close();
        } catch {
          /* already closed */
        }
      }
      ctx = null;
    }
  };
}
