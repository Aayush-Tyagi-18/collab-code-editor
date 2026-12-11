import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import * as Y from 'yjs';
import { useStudyStats } from './useStudyStats.js';
import { startTimer, stopTimer } from './studyState.js';
import { readStats } from './studyStats.js';

const MIN = 60000;
const fakeStorage = () => {
  const data = new Map();
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => void data.set(k, String(v)) };
};
let timer, storage;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 28, 10, 0, 0));
  timer = new Y.Doc().getMap('timer');
  storage = fakeStorage();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const setup = (userId = 'ava') => renderHook(() => useStudyStats({ userId, timer, storage }));
const advance = (ms) => act(() => vi.advanceTimersByTime(ms));
const saved = (userId = 'ava') => readStats(storage, userId);

describe('focus time', () => {
  it('a focus session that runs to the end is credited in full, and saved', () => {
    const { result } = setup();
    act(() => void startTimer(timer, 'focus', 25));
    advance(25 * MIN + 2000);
    expect(result.current.stats.totals.m).toBe(25);
    expect(saved().totals.m).toBe(25);
    advance(10 * MIN);
    expect(result.current.stats.totals.m).toBe(25); // not twice
  });

  it('stopping early credits the whole minutes done', () => {
    const { result } = setup();
    act(() => void startTimer(timer, 'focus', 25));
    advance(7.5 * MIN);
    act(() => stopTimer(timer));
    expect(result.current.stats.totals.m).toBe(7);
  });

  it('arriving in the middle of someone else\'s session counts only your part', () => {
    act(() => void startTimer(timer, 'focus', 25));
    advance(10 * MIN);
    const { result } = setup();
    advance(15 * MIN + 2000);
    expect(result.current.stats.totals.m).toBe(15);
  });

  it('leaving the room counts what you did so far', () => {
    const { result, unmount } = setup();
    act(() => void startTimer(timer, 'focus', 50));
    advance(5 * MIN + 1000);
    unmount();
    expect(saved().totals.m).toBe(5);
    void result;
  });

  it('a break earns nothing', () => {
    const { result } = setup();
    act(() => void startTimer(timer, 'break', 5));
    advance(6 * MIN);
    expect(result.current.stats.totals.m).toBe(0);
  });

  it('comes back after a reload (a new mount reads what was saved)', () => {
    const first = setup();
    act(() => void startTimer(timer, 'focus', 15));
    advance(15 * MIN + 1000);
    first.unmount();
    const again = setup();
    expect(again.result.current.stats.totals.m).toBe(15);
  });

  it('one account\'s numbers are not another\'s', () => {
    const a = setup('ava');
    act(() => void startTimer(timer, 'focus', 15));
    advance(15 * MIN + 1000);
    const b = setup('sam');
    expect(a.result.current.stats.totals.m).toBe(15);
    expect(b.result.current.stats.totals.m).toBe(0);
  });
});

describe('goals', () => {
  it('ticking counts one, un-ticking takes it back, and it is saved', () => {
    const { result } = setup();
    act(() => result.current.recordGoal(1));
    act(() => result.current.recordGoal(1));
    expect(result.current.stats.totals.g).toBe(2);
    act(() => result.current.recordGoal(-1));
    expect(result.current.stats.totals.g).toBe(1);
    expect(saved().totals.g).toBe(1);
  });
});

describe('reset and cleanup', () => {
  it('reset clears everything, including what was saved', () => {
    const { result } = setup();
    act(() => result.current.recordGoal(1));
    act(() => result.current.reset());
    expect(result.current.stats.totals).toEqual({ m: 0, g: 0 });
    expect(saved().totals).toEqual({ m: 0, g: 0 });
  });

  it('keeps the date current when the room stays open overnight', () => {
    const { result } = setup();
    const first = result.current.nowMs;
    advance(61 * 1000);
    expect(result.current.nowMs).toBeGreaterThan(first);
  });

  it('leaves no timers or listeners behind', () => {
    const { unmount } = setup();
    act(() => void startTimer(timer, 'focus', 25));
    advance(3000);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
