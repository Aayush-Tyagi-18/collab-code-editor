import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

const { engines, supported } = vi.hoisted(() => ({ engines: [], supported: { value: true } }));
vi.mock('./ambientAudio.js', async (orig) => ({
  ...(await orig()),
  isAmbientSupported: () => supported.value,
  createAmbient: vi.fn((opts) => {
    const e = {
      opts,
      play: vi.fn(() => !e.failNext),
      stop: vi.fn(),
      setVolume: vi.fn(),
      dispose: vi.fn(),
      failNext: false
    };
    engines.push(e);
    return e;
  })
}));

import AmbientSound from './AmbientSound.jsx';

beforeEach(() => {
  localStorage.clear();
  engines.length = 0;
  supported.value = true;
});
afterEach(cleanup);

const rain = () => screen.getByRole('button', { name: 'Rain' });
const lofi = () => screen.getByRole('button', { name: 'Lo-fi' });
const slider = () => screen.getByLabelText('Ambient volume');

describe('AmbientSound', () => {
  it('starts silent, and creates no audio until the first click', () => {
    render(<AmbientSound />);
    expect(rain().getAttribute('aria-pressed')).toBe('false');
    expect(engines).toHaveLength(0);
    expect(screen.getByText(/Only you|your device only/)).toBeTruthy();
  });

  it('clicking a sound plays it, marks it pressed and says only you can hear it', () => {
    render(<AmbientSound />);
    fireEvent.click(rain());
    expect(engines[0].play).toHaveBeenCalledWith('rain');
    expect(rain().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Playing rain. Only you can hear it.')).toBeTruthy();
  });

  it('clicking the playing sound again turns it off', () => {
    render(<AmbientSound />);
    fireEvent.click(lofi());
    fireEvent.click(lofi());
    expect(engines[0].stop).toHaveBeenCalledTimes(1);
    expect(lofi().getAttribute('aria-pressed')).toBe('false');
  });

  it('picking the other sound switches to it', () => {
    render(<AmbientSound />);
    fireEvent.click(rain());
    fireEvent.click(lofi());
    expect(engines[0].play).toHaveBeenLastCalledWith('lofi');
    expect(rain().getAttribute('aria-pressed')).toBe('false');
    expect(lofi().getAttribute('aria-pressed')).toBe('true');
    expect(engines).toHaveLength(1); // one player, reused
  });

  it('the volume slider changes the volume, and is remembered for next time', () => {
    const first = render(<AmbientSound />);
    fireEvent.click(rain());
    fireEvent.change(slider(), { target: { value: '70' } });
    expect(engines[0].setVolume).toHaveBeenCalledWith(0.7);
    expect(localStorage.getItem('collab-ambient-volume')).toBe('0.7');
    first.unmount();
    render(<AmbientSound />);
    expect(slider().value).toBe('70');
    fireEvent.click(rain());
    expect(engines.at(-1).opts.volume).toBe(0.7);
  });

  it('ignores a damaged saved volume', () => {
    localStorage.setItem('collab-ambient-volume', 'loud');
    render(<AmbientSound />);
    expect(slider().value).toBe('40');
  });

  it('says so, and stays off, if the browser will not start the sound', () => {
    render(<AmbientSound />);
    fireEvent.click(rain()); // creates the engine
    fireEvent.click(rain()); // off again
    engines[0].failNext = true;
    fireEvent.click(lofi());
    expect(screen.getByText("Couldn't start the sound in this browser.")).toBeTruthy();
    expect(lofi().getAttribute('aria-pressed')).toBe('false');
  });

  it('silences and releases the audio when the room is left', () => {
    const { unmount } = render(<AmbientSound />);
    fireEvent.click(rain());
    unmount();
    expect(engines[0].dispose).toHaveBeenCalledTimes(1);
  });

  it('with no audio support everything is disabled and it explains why', () => {
    supported.value = false;
    render(<AmbientSound />);
    expect(rain().disabled).toBe(true);
    expect(lofi().disabled).toBe(true);
    expect(slider().disabled).toBe(true);
    expect(screen.getByText(/can't play ambient sound/)).toBeTruthy();
  });
});
