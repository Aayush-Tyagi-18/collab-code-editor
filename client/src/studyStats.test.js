import { describe, it, expect, vi } from 'vitest';
import {
  dayKey, emptyStats, sanitizeStats, addFocusMinutes, addGoalDelta, readStats, writeStats, statsKey,
  currentStreak, longestStreak, lastDays, formatMinutes, createFocusTracker, STREAK_MIN_MINUTES
} from './studyStats.js';

const D = (y, m, d, h = 12) => new Date(y, m - 1, d, h);
const MIN = 60000;
const fakeStorage = () => {
  const data = new Map();
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => void data.set(k, String(v)) };
};
// stats with the given [date, minutes, goals] days
const withDays = (rows) => {
  let s = emptyStats();
  for (const [date, m, g] of rows) {
    if (m) s = addFocusMinutes(s, m, date);
    for (let i = 0; i < (g || 0); i++) s = addGoalDelta(s, 1, date);
  }
  return s;
};

describe('adding to the stats', () => {
  it('formats days in the local calendar', () => {
    expect(dayKey(D(2026, 1, 5))).toBe('2026-01-05');
    expect(dayKey(D(2026, 11, 28, 23))).toBe('2026-11-28');
  });

  it('focus minutes add up in the day and in the total, without touching the original', () => {
    const base = emptyStats();
    const a = addFocusMinutes(base, 25, D(2026, 11, 28));
    const b = addFocusMinutes(a, 10, D(2026, 11, 28, 20));
    const c = addFocusMinutes(b, 5, D(2026, 11, 29));
    expect(base).toEqual(emptyStats());
    expect(c.totals.m).toBe(40);
    expect(c.days['2026-11-28'].m).toBe(35);
    expect(c.days['2026-11-29'].m).toBe(5);
  });

  it('ignores less than a minute and nonsense, and caps a single huge value', () => {
    const base = emptyStats();
    for (const m of [0, 0.9, -5, NaN, undefined, 'abc']) expect(addFocusMinutes(base, m, D(2026, 11, 28)), String(m)).toBe(base);
    expect(addFocusMinutes(base, 99999, D(2026, 11, 28)).totals.m).toBe(600);
  });

  it('goals go up on a tick and down on an un-tick, and never below zero', () => {
    let s = addGoalDelta(emptyStats(), 1, D(2026, 11, 28));
    s = addGoalDelta(s, 1, D(2026, 11, 28));
    s = addGoalDelta(s, -1, D(2026, 11, 28));
    expect(s.totals.g).toBe(1);
    expect(s.days['2026-11-28'].g).toBe(1);
    s = addGoalDelta(addGoalDelta(s, -1, D(2026, 11, 28)), -1, D(2026, 11, 28));
    expect(s.totals.g).toBe(0);
    expect(s.days['2026-11-28'].g).toBe(0);
    expect(addGoalDelta(s, 5, D(2026, 11, 28))).toBe(s);
  });

  it('keeps only the most recent 400 days but keeps the totals', () => {
    let s = emptyStats();
    for (let i = 0; i < 420; i++) s = addFocusMinutes(s, 1, new Date(2025, 0, 1 + i, 12));
    expect(Object.keys(s.days)).toHaveLength(400);
    expect(s.totals.m).toBe(420);
    expect(s.days['2025-01-01']).toBeUndefined();
  });
});

describe('storage', () => {
  it('round-trips, and keeps one account apart from another', () => {
    const st = fakeStorage();
    writeStats(st, 'ava', withDays([[D(2026, 11, 28), 30, 2]]));
    expect(readStats(st, 'ava').totals).toEqual({ m: 30, g: 2 });
    expect(readStats(st, 'sam')).toEqual(emptyStats());
    expect(statsKey('ava')).not.toBe(statsKey('sam'));
  });

  it('copes with missing, broken or tampered data', () => {
    const st = fakeStorage();
    expect(readStats(st, 'x')).toEqual(emptyStats());
    st.setItem(statsKey('x'), '{not json');
    expect(readStats(st, 'x')).toEqual(emptyStats());
    st.setItem(statsKey('x'), JSON.stringify({ totals: { m: -5, g: 'lots' }, days: { 'not-a-date': { m: 9 }, '2026-11-28': { m: 1e12, g: -3 }, '2026-11-27': 'x' } }));
    const s = readStats(st, 'x');
    expect(s.totals).toEqual({ m: 0, g: 0 });
    expect(Object.keys(s.days).sort()).toEqual(['2026-11-27', '2026-11-28']);
    expect(s.days['2026-11-28']).toEqual({ m: 1440, g: 0 });
    expect(s.days['2026-11-27']).toEqual({ m: 0, g: 0 });
  });

  it('never throws if storage is full or blocked', () => {
    const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('full'); } };
    expect(readStats(broken, 'x')).toEqual(emptyStats());
    expect(() => writeStats(broken, 'x', emptyStats())).not.toThrow();
  });

  it('sanitizeStats accepts junk of any type', () => {
    for (const junk of [null, undefined, 5, 'x', [], { days: 3 }]) expect(sanitizeStats(junk)).toEqual(emptyStats());
  });
});

describe('streaks', () => {
  const today = D(2026, 11, 28);
  const day = (n) => new Date(2026, 10, 28 - n, 12); // n days before today

  it('counts consecutive days up to today', () => {
    expect(currentStreak(withDays([[day(0), 20], [day(1), 15], [day(2), 30]]), today)).toBe(3);
  });

  it('a gap breaks it', () => {
    expect(currentStreak(withDays([[day(0), 20], [day(1), 15], [day(3), 30]]), today)).toBe(2);
  });

  it('today not studied yet does not break it: you still have today', () => {
    expect(currentStreak(withDays([[day(1), 20], [day(2), 15]]), today)).toBe(2);
  });

  it('but missing yesterday as well ends it', () => {
    expect(currentStreak(withDays([[day(2), 20], [day(3), 15]]), today)).toBe(0);
  });

  it('a day needs enough focus, or a ticked goal', () => {
    expect(currentStreak(withDays([[day(0), STREAK_MIN_MINUTES - 1]]), today)).toBe(0);
    expect(currentStreak(withDays([[day(0), STREAK_MIN_MINUTES]]), today)).toBe(1);
    expect(currentStreak(withDays([[day(0), 0, 1]]), today)).toBe(1);
    expect(currentStreak(emptyStats(), today)).toBe(0);
  });

  it('works across a month and a year boundary', () => {
    const s = withDays([[new Date(2026, 0, 1, 9), 20], [new Date(2025, 11, 31, 9), 20], [new Date(2025, 11, 30, 9), 20]]);
    expect(currentStreak(s, new Date(2026, 0, 1, 18))).toBe(3);
  });

  it('works across the clocks changing (days are whole calendar days)', () => {
    const s = withDays([[new Date(2026, 2, 28, 12), 20], [new Date(2026, 2, 29, 12), 20], [new Date(2026, 2, 30, 12), 20]]);
    expect(currentStreak(s, new Date(2026, 2, 30, 23))).toBe(3);
    expect(longestStreak(s)).toBe(3);
  });

  it('longest streak is the best run ever, and at least the current one', () => {
    const s = withDays([[day(10), 20], [day(9), 20], [day(8), 20], [day(7), 20], [day(1), 20], [day(0), 20]]);
    expect(longestStreak(s)).toBe(4);
    expect(currentStreak(s, today)).toBe(2);
    expect(longestStreak(emptyStats())).toBe(0);
  });
});

describe('the week view and formatting', () => {
  it('lists seven days, oldest first, ending today, with weekday letters', () => {
    const today = D(2026, 11, 28); // a Saturday, so the week runs Sunday to Saturday
    const week = lastDays(withDays([[today, 40], [D(2026, 11, 26), 5]]), today);
    expect(week).toHaveLength(7);
    expect(week.map((d) => d.weekday).join('')).toBe('SMTWTFS');
    expect(week[6]).toMatchObject({ key: '2026-11-28', minutes: 40, studied: true, today: true });
    expect(week[4]).toMatchObject({ key: '2026-11-26', minutes: 5, studied: false, today: false });
    expect(week[0].key).toBe('2026-11-22');
  });

  it('formats minutes as minutes, or hours and minutes', () => {
    expect(formatMinutes(0)).toBe('0m');
    expect(formatMinutes(59)).toBe('59m');
    expect(formatMinutes(60)).toBe('1h');
    expect(formatMinutes(125)).toBe('2h 5m');
    expect(formatMinutes(-4)).toBe('0m');
  });
});

describe('focus tracker', () => {
  const T0 = 1_000_000_000_000;
  const focus = (startedAt, minutes) => ({ phase: 'focus', startedAt, durationMs: minutes * MIN, by: '' });
  const IDLE = { phase: 'idle', startedAt: 0, durationMs: 0, by: '' };
  const make = () => {
    const credits = [];
    return { credits, t: createFocusTracker((m) => credits.push(m)) };
  };

  it('credits the full length when a session runs to the end', () => {
    const { t, credits } = make();
    const s = focus(T0, 25);
    t.observe(s, T0);
    expect(t.active()).toBe(true);
    t.observe(s, T0 + 10 * MIN);
    expect(credits).toEqual([]);
    t.observe(s, T0 + 25 * MIN + 1000);
    expect(credits).toEqual([25]);
    expect(t.active()).toBe(false);
  });

  it('never counts the same session twice, however long the timer sits at "done"', () => {
    const { t, credits } = make();
    const s = focus(T0, 25);
    t.observe(s, T0);
    t.observe(s, T0 + 26 * MIN);
    t.observe(s, T0 + 27 * MIN);
    t.observe(s, T0 + 60 * MIN);
    t.flush(T0 + 61 * MIN);
    expect(credits).toEqual([25]);
  });

  it('a stop part-way credits the whole minutes done', () => {
    const { t, credits } = make();
    t.observe(focus(T0, 25), T0);
    t.observe(IDLE, T0 + 7.5 * MIN);
    expect(credits).toEqual([7]);
  });

  it('under a minute earns nothing', () => {
    const { t, credits } = make();
    t.observe(focus(T0, 25), T0);
    t.observe(IDLE, T0 + 50_000);
    expect(credits).toEqual([]);
  });

  it('joining a session that is already running counts only from when you arrived', () => {
    const { t, credits } = make();
    const s = focus(T0, 25);
    t.observe(s, T0 + 10 * MIN);
    t.observe(s, T0 + 25 * MIN + 500);
    expect(credits).toEqual([15]);
  });

  it('leaving the room counts what you did', () => {
    const { t, credits } = make();
    t.observe(focus(T0, 50), T0);
    t.flush(T0 + 12 * MIN + 5000);
    expect(credits).toEqual([12]);
    t.flush(T0 + 99 * MIN);
    expect(credits).toEqual([12]);
  });

  it('a new session replacing the old one counts the old one, then tracks the new', () => {
    const { t, credits } = make();
    t.observe(focus(T0, 25), T0);
    t.observe(focus(T0 + 5 * MIN, 15), T0 + 5 * MIN);
    expect(credits).toEqual([5]);
    t.observe(focus(T0 + 5 * MIN, 15), T0 + 20 * MIN);
    expect(credits).toEqual([5, 15]);
  });

  it('focus turned straight into a break counts the focus part only', () => {
    const { t, credits } = make();
    t.observe(focus(T0, 25), T0);
    t.observe({ phase: 'break', startedAt: T0 + 3 * MIN, durationMs: 5 * MIN, by: '' }, T0 + 3 * MIN);
    expect(credits).toEqual([3]);
    t.observe({ phase: 'break', startedAt: T0 + 3 * MIN, durationMs: 5 * MIN, by: '' }, T0 + 9 * MIN);
    expect(credits).toEqual([3]);
  });

  it('breaks and an idle timer never count', () => {
    const { t, credits } = make();
    t.observe({ phase: 'break', startedAt: T0, durationMs: 5 * MIN, by: '' }, T0);
    t.observe(IDLE, T0 + MIN);
    t.flush(T0 + 10 * MIN);
    expect(credits).toEqual([]);
  });

  it('arriving after a session has already ended counts nothing', () => {
    const { t, credits } = make();
    t.observe(focus(T0, 25), T0 + 40 * MIN);
    expect(t.active()).toBe(false);
    expect(credits).toEqual([]);
  });

  it('a start time a little in the future (a clock that is behind) cannot credit time that has not happened', () => {
    const { t, credits } = make();
    t.observe(focus(T0 + 3000, 25), T0);
    t.flush(T0 + 30_000);
    expect(credits).toEqual([]);
  });

  it('an observation that arrives late (a background tab) still credits no more than the session length', () => {
    const { t, credits } = make();
    const s = focus(T0, 25);
    t.observe(s, T0);
    t.observe(s, T0 + 3 * 60 * MIN);
    expect(credits).toEqual([25]);
  });
});
