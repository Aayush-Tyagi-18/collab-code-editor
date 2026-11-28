import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createAmbient, gainFor, midiToHz, isAmbientSupported, CHORDS } from './ambientAudio.js';

// A stand-in for the browser's audio engine that records what is built.
function makeFakeContext() {
  const made = { gains: [], oscs: [], sources: [], filters: [], buffers: [] };
  const param = (v = 0) => ({
    value: v,
    calls: [],
    setValueAtTime(x, t) { this.calls.push(['set', x, t]); },
    linearRampToValueAtTime(x, t) { this.calls.push(['ramp', x, t]); },
    setTargetAtTime(x, t, k) { this.calls.push(['target', x, t, k]); },
    cancelScheduledValues() {}
  });
  const node = (extra) => ({ out: [], connect(n) { this.out.push(n); return n; }, disconnect() { this.disconnected = true; }, ...extra });
  class FakeContext {
    constructor() {
      this.currentTime = 0;
      this.sampleRate = 8000; // small, so buffers are cheap in tests
      this.state = 'running';
      this.destination = node({ isDestination: true });
      this.closed = false;
      FakeContext.last = this;
    }
    createGain() { const n = node({ gain: param(1) }); made.gains.push(n); return n; }
    createBiquadFilter() { const n = node({ type: '', frequency: param(), Q: param() }); made.filters.push(n); return n; }
    createBuffer(ch, length) { const b = { length, data: new Float32Array(length), getChannelData() { return this.data; } }; made.buffers.push(b); return b; }
    createBufferSource() {
      const n = node({ loop: false, started: false, stopped: false, start(when, offset) { this.started = true; this.offset = offset; }, stop() { this.stopped = true; } });
      made.sources.push(n);
      return n;
    }
    createOscillator() {
      const n = node({ type: '', frequency: param(), detune: param(), started: false, stopped: false, start(t) { this.started = true; this.at = t; }, stop() { this.stopped = true; } });
      made.oscs.push(n);
      return n;
    }
    resume() { this.state = 'running'; this.resumed = true; }
    close() { this.closed = true; }
  }
  return { FakeContext, made };
}

let fake;
beforeEach(() => {
  vi.useFakeTimers();
  fake = makeFakeContext();
});
afterEach(() => vi.useRealTimers());

const seeded = () => {
  let s = 12345;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
};
const make = (opts = {}) => createAmbient({ AudioContextClass: fake.FakeContext, random: seeded(), ...opts });
const lastMaster = () => fake.made.gains[0]; // the first gain made is the session's master

describe('helpers', () => {
  it('volume is squared so it feels even, and clamped', () => {
    expect(gainFor(0)).toBe(0);
    expect(gainFor(0.5)).toBe(0.25);
    expect(gainFor(1)).toBe(1);
    expect(gainFor(5)).toBe(1);
    expect(gainFor(-1)).toBe(0);
    expect(gainFor(NaN)).toBe(0);
  });
  it('converts MIDI notes to frequencies', () => {
    expect(midiToHz(69)).toBeCloseTo(440);
    expect(midiToHz(57)).toBeCloseTo(220);
  });
  it('lo-fi chords are four chords of notes in a sensible range', () => {
    expect(CHORDS).toHaveLength(4);
    for (const chord of CHORDS) for (const m of chord) expect(m).toBeGreaterThan(30), expect(m).toBeLessThan(80);
  });
  it('detects whether the browser can play audio at all', () => {
    expect(isAmbientSupported({})).toBe(false);
    expect(isAmbientSupported({ AudioContext: function () {} })).toBe(true);
    expect(isAmbientSupported({ webkitAudioContext: function () {} })).toBe(true);
  });
});

describe('support', () => {
  it('reports itself unsupported and never plays without an audio engine', () => {
    const a = createAmbient({ AudioContextClass: null });
    expect(a.supported).toBe(false);
    expect(a.play('rain')).toBe(false);
    expect(() => { a.stop(); a.setVolume(0.5); a.dispose(); }).not.toThrow();
  });
  it('refuses an unknown sound without starting anything', () => {
    const a = make();
    expect(a.play('thunderstorm')).toBe(false);
    expect(fake.made.sources).toHaveLength(0);
  });
  it('returns false (instead of throwing) if the browser refuses to make the audio context', () => {
    const a = createAmbient({ AudioContextClass: function () { throw new Error('blocked'); } });
    expect(a.play('rain')).toBe(false);
  });
  it('wakes a suspended audio context (some browsers start them paused)', () => {
    const a = make();
    a.play('rain');
    fake.FakeContext.last.state = 'suspended';
    a.play('lofi');
    expect(fake.FakeContext.last.resumed).toBe(true);
  });
});

describe('rain', () => {
  it('starts two looping noise layers and fades in to the chosen volume', () => {
    const a = make({ volume: 0.5 });
    expect(a.play('rain')).toBe(true);
    expect(a.current()).toBe('rain');
    expect(fake.made.sources).toHaveLength(2);
    for (const s of fake.made.sources) {
      expect(s.loop).toBe(true);
      expect(s.started).toBe(true);
    }
    const master = lastMaster();
    expect(master.out).toEqual([fake.FakeContext.last.destination]); // goes to the speakers
    expect(master.gain.calls[0]).toEqual(['set', 0, 0]); // silent at first
    expect(master.gain.calls[1][1]).toBe(0.25); // then up to gainFor(0.5)
    expect(master.gain.calls[1][2]).toBeGreaterThan(0.5); // gradually, not with a click
  });

  it('keeps making raindrops while it plays, and stops when told to', () => {
    const a = make();
    a.play('rain');
    vi.advanceTimersByTime(3000);
    const drops = fake.made.oscs.length;
    expect(drops).toBeGreaterThan(5);
    a.stop();
    vi.advanceTimersByTime(1000); // the fade-out, during which the rain is still falling
    const afterFade = fake.made.oscs.length;
    expect(afterFade).toBeGreaterThanOrEqual(drops);
    vi.advanceTimersByTime(5000);
    expect(vi.getTimerCount()).toBe(0);
    expect(fake.made.oscs.length).toBe(afterFade); // no new drops once it has stopped
  });
});

describe('lo-fi', () => {
  it('plays pad notes, a bass note and a crackle loop, and schedules more chords as time passes', () => {
    const a = make();
    expect(a.play('lofi')).toBe(true);
    expect(fake.made.sources).toHaveLength(1); // the crackle
    expect(fake.made.sources[0].loop).toBe(true);
    const first = fake.made.oscs.length;
    expect(first).toBeGreaterThanOrEqual(CHORDS[0].length * 2 + 1); // two oscillators per note + bass
    const freqs = fake.made.oscs.map((o) => o.frequency.value);
    expect(freqs).toContain(midiToHz(CHORDS[0][0] - 12)); // the bass note of the first chord

    fake.FakeContext.last.currentTime = 6; // time moves on
    vi.advanceTimersByTime(600);
    expect(fake.made.oscs.length).toBeGreaterThan(first);
  });

  it('every note is scheduled to end (nothing plays forever)', () => {
    const a = make();
    a.play('lofi');
    expect(fake.made.oscs.every((o) => o.started && o.stopped)).toBe(true);
  });
});

describe('stopping, switching and leaving', () => {
  it('stop fades out, then silences everything and clears every timer', () => {
    const a = make();
    a.play('lofi');
    a.stop();
    expect(a.current()).toBeNull();
    const fade = lastMaster().gain.calls.find((c) => c[0] === 'target');
    expect(fade[1]).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(fake.made.sources[0].stopped).toBe(true);
    expect(lastMaster().disconnected).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('switching sound fades the old one out and starts the new one', () => {
    const a = make();
    a.play('rain');
    const rainMaster = lastMaster();
    a.play('lofi');
    expect(a.current()).toBe('lofi');
    expect(rainMaster.gain.calls.some((c) => c[0] === 'target' && c[1] === 0)).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(rainMaster.disconnected).toBe(true);
    expect(fake.made.sources.filter((s) => !s.stopped)).toHaveLength(1); // only the lo-fi crackle is left
  });

  it('stop with nothing playing is harmless', () => {
    const a = make();
    expect(() => a.stop()).not.toThrow();
  });

  it('dispose silences straight away, releases the audio device and leaves no timers', () => {
    const a = make();
    a.play('rain');
    const ctx = fake.FakeContext.last;
    a.dispose();
    expect(fake.made.sources.every((s) => s.stopped)).toBe(true);
    expect(ctx.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(a.play('rain')).toBe(true); // and it can be used again afterwards
  });
});

describe('volume', () => {
  it('changes the playing sound smoothly, and is remembered for the next one', () => {
    const a = make({ volume: 0.2 });
    a.play('rain');
    a.setVolume(1);
    const set = lastMaster().gain.calls.filter((c) => c[0] === 'target').pop();
    expect(set[1]).toBe(1);
    a.play('lofi');
    const next = fake.made.gains.find((g, i) => i > 0 && g.out.includes(fake.FakeContext.last.destination));
    expect(next.gain.calls[1][1]).toBe(1);
  });
  it('can be changed with nothing playing, and out-of-range values are clamped', () => {
    const a = make();
    expect(() => a.setVolume(0.7)).not.toThrow();
    a.play('rain');
    a.setVolume(9);
    expect(lastMaster().gain.calls.filter((c) => c[0] === 'target').pop()[1]).toBe(1);
  });
});
