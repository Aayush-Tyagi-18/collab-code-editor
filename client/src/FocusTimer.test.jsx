import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import * as Y from 'yjs';
import FocusTimer from './FocusTimer.jsx';
import { startTimer, readTimer } from './studyState.js';

let doc, ymap;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
  doc = new Y.Doc();
  ymap = doc.getMap('timer');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms) => act(() => vi.advanceTimersByTime(ms));
const clock = () => screen.queryByRole('timer');

describe('FocusTimer', () => {
  it('starts idle, with the mascot awake and a start button', () => {
    const { container } = render(<FocusTimer ymap={ymap} name="Ava" />);
    expect(screen.getByText('Ready when you are')).toBeTruthy();
    expect(clock()).toBeNull();
    expect(container.querySelector('.mascot--nap')).toBeNull();
  });

  it('starts a 25 minute focus by default and counts down every second', () => {
    render(<FocusTimer ymap={ymap} name="Ava" />);
    fireEvent.click(screen.getByText('Start focus'));
    expect(readTimer(ymap)).toMatchObject({ phase: 'focus', durationMs: 25 * 60 * 1000, by: 'Ava' });
    expect(clock().textContent).toBe('25:00');
    tick(3000);
    expect(clock().textContent).toBe('24:57');
    expect(screen.getByText(/started by Ava/)).toBeTruthy();
  });

  it('the length can be chosen before starting', () => {
    render(<FocusTimer ymap={ymap} />);
    fireEvent.click(screen.getByText('50 min'));
    expect(screen.getByText('50 min').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('25 min').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByText('Start focus'));
    expect(clock().textContent).toBe('50:00');
  });

  it('stopping returns to idle', () => {
    render(<FocusTimer ymap={ymap} />);
    fireEvent.click(screen.getByText('Start focus'));
    fireEvent.click(screen.getByText('Stop'));
    expect(clock()).toBeNull();
    expect(readTimer(ymap).phase).toBe('idle');
    expect(screen.getByText('Start focus')).toBeTruthy();
  });

  it('when focus ends it says so; a break makes the mascot nap', () => {
    const { container } = render(<FocusTimer ymap={ymap} />);
    fireEvent.click(screen.getByText('Start focus'));
    tick(25 * 60 * 1000 + 1000);
    expect(screen.getByText(/time for a break/)).toBeTruthy();
    expect(clock()).toBeNull();
    fireEvent.click(screen.getByText('5 min break'));
    expect(screen.getByText('Break')).toBeTruthy();
    expect(clock().textContent).toBe('05:00');
    expect(container.querySelector('.mascot--nap')).toBeNull(); // running shows the clock, not the mascot
    tick(5 * 60 * 1000 + 1000);
    expect(screen.getByText('Break is over')).toBeTruthy();
    expect(container.querySelector('.mascot--nap')).toBeTruthy(); // asleep once the break is done
  });

  it('shows a timer that someone else started, and follows their stop', () => {
    render(<FocusTimer ymap={ymap} name="Me" />);
    act(() => void startTimer(ymap, 'focus', 15, { by: 'Sam' }));
    expect(clock().textContent).toBe('15:00');
    expect(screen.getByText(/started by Sam/)).toBeTruthy();
    act(() => ymap.set('phase', 'idle'));
    expect(clock()).toBeNull();
  });

  it('only ticks while running, and cleans up its timers', () => {
    const { unmount } = render(<FocusTimer ymap={ymap} />);
    expect(vi.getTimerCount()).toBe(0);
    fireEvent.click(screen.getByText('Start focus'));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
