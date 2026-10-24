import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import VoicePanel from './VoicePanel.jsx';
import { OPEN_TIMEOUT_MS, CALL_TIMEOUT_MS } from './voiceStatus.js';

// A stand-in for PeerJS: tests decide whether the "signaling service" ever
// answers, so we can exercise the failure paths a real network produces.
const { peers } = vi.hoisted(() => ({ peers: [] }));
vi.mock('peerjs', () => {
  class FakePeer {
    constructor() {
      this.handlers = {};
      this.open = false;
      this.id = undefined;
      this.destroyed = false;
      this.call = vi.fn(() => undefined);
      peers.push(this);
    }
    on(evt, fn) {
      this.handlers[evt] = fn;
      return this;
    }
    emit(evt, ...args) {
      // Real PeerJS sets `open` (and the id) *before* emitting 'open'.
      if (evt === 'open') {
        this.open = true;
        this.id = args[0];
      }
      this.handlers[evt]?.(...args);
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { default: FakePeer };
});

const stopMic = vi.fn();
const fakeStream = () => ({
  getTracks: () => [{ stop: stopMic }],
  getAudioTracks: () => [{ enabled: true }],
  getVideoTracks: () => []
});

function makeAwareness(states = new Map()) {
  const handlers = [];
  return {
    setLocalStateField: vi.fn(),
    on: vi.fn((evt, fn) => handlers.push(fn)),
    off: vi.fn(),
    getStates: () => states,
    fire: () => handlers.forEach((fn) => fn())
  };
}

function setup(awareness = makeAwareness()) {
  render(
    <VoicePanel
      awareness={awareness}
      user={{ name: 'me' }}
      httpUrl="http://server"
      authSession={{ access_token: 'tok' }}
    />
  );
  return awareness;
}

// Click "Join voice" and let the getUserMedia + TURN-fetch promises settle.
async function join() {
  fireEvent.click(screen.getByText(/Join voice/));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  peers.length = 0;
  stopMic.mockClear();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue(fakeStream()) }
  });
  globalThis.fetch = vi.fn().mockResolvedValue({ ok: false }); // no dedicated TURN configured
  window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('joining voice', () => {
  it('gives up with a clear message, and releases the mic, when the voice service never answers', async () => {
    setup();
    await join();
    expect(peers).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 100);
    });

    expect(screen.getByRole('alert').textContent).toMatch(/voice service/i);
    expect(stopMic).toHaveBeenCalled(); // mic is no longer live
    expect(peers[0].destroyed).toBe(true);
    expect(screen.getByText(/Join voice/)).toBeTruthy(); // can try again
  });

  it('switches to the controls once the service answers, and does not time out afterwards', async () => {
    setup();
    await join();
    await act(async () => peers[0].emit('open', 'abc'));
    expect(screen.getByText(/Mute/)).toBeTruthy();
    expect(screen.getByText('Leave')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 5000);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Leave')).toBeTruthy();
    expect(stopMic).not.toHaveBeenCalled();
  });

  it('shows the error and releases the mic if the service errors before opening', async () => {
    setup();
    await join();
    await act(async () => peers[0].emit('error', { type: 'server-error' }));
    expect(screen.getByRole('alert').textContent).toMatch(/lost contact/i);
    expect(stopMic).toHaveBeenCalled();
  });

  it('explains a blocked microphone and never creates a connection', async () => {
    navigator.mediaDevices.getUserMedia.mockRejectedValue({ name: 'NotAllowedError' });
    setup();
    await join();
    expect(screen.getByRole('alert').textContent).toMatch(/blocked/i);
    expect(peers).toHaveLength(0);
  });

  it("ignores 'peer-unavailable' (the other person already left)", async () => {
    setup();
    await join();
    await act(async () => peers[0].emit('open', 'abc'));
    await act(async () => peers[0].emit('error', { type: 'peer-unavailable' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('cannot be started twice by double-clicking', async () => {
    setup();
    fireEvent.click(screen.getByText(/Join voice/));
    fireEvent.click(screen.getByText(/Connecting/));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(peers).toHaveLength(1);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('clears the error when the person leaves and the timers do not fire later', async () => {
    setup();
    await join();
    await act(async () => peers[0].emit('open', 'abc'));
    fireEvent.click(screen.getByText('Leave'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + CALL_TIMEOUT_MS + 1000);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/Join voice/)).toBeTruthy();
  });
});

describe('call status', () => {
  const states = () =>
    new Map([
      [1, { peerId: 'aaa', user: { name: 'me', color: '#fff' } }],
      [2, { peerId: 'zzz', user: { name: 'Sam', color: '#0f0' } }]
    ]);

  async function joinWithSam() {
    const awareness = setup(makeAwareness(states()));
    await join();
    const call = { handlers: {}, on(evt, fn) { this.handlers[evt] = fn; }, close: vi.fn() };
    peers[0].call = vi.fn(() => call);
    peers[0].id = 'aaa'; // sorts before 'zzz', so we are the one who calls
    await act(async () => {
      peers[0].emit('open', 'aaa');
      awareness.fire();
    });
    return call;
  }

  it('shows "connecting" first, "failed" if audio never connects, then recovers on a stream', async () => {
    const call = await joinWithSam();
    expect(peers[0].call).toHaveBeenCalledWith('zzz', expect.anything());
    const chip = () => screen.getByText('Sam');
    expect(chip().getAttribute('title')).toMatch(/connecting/i);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS + 100);
    });
    expect(chip().getAttribute('title')).toMatch(/couldn't connect/i);

    await act(async () => call.handlers.stream({ getVideoTracks: () => [] }));
    expect(chip().getAttribute('title')).toMatch(/audio connected/i);
  });

  it('labels you as yourself rather than with a connection status', async () => {
    await joinWithSam();
    expect(screen.getByText('me').getAttribute('title')).toBe('You');
  });

  it('offers a tap-to-enable button when the browser blocks playback, and plays when tapped', async () => {
    const call = await joinWithSam();
    window.HTMLMediaElement.prototype.play = vi
      .fn()
      .mockRejectedValueOnce({ name: 'NotAllowedError' })
      .mockResolvedValue(undefined);
    await act(async () => call.handlers.stream({ getVideoTracks: () => [] }));

    const btn = screen.getByText(/Tap to enable audio/);
    await act(async () => fireEvent.click(btn));
    expect(screen.queryByText(/Tap to enable audio/)).toBeNull();
    expect(window.HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
  });

  it('does not treat an interrupted play() as blocked playback', async () => {
    const call = await joinWithSam();
    window.HTMLMediaElement.prototype.play = vi.fn().mockRejectedValue({ name: 'AbortError' });
    await act(async () => call.handlers.stream({ getVideoTracks: () => [] }));
    expect(screen.queryByText(/Tap to enable audio/)).toBeNull();
  });
});
