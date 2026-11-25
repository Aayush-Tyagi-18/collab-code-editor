import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import {
  startTimer, stopTimer, readTimer, timerView, formatClock,
  addGoal, listGoals, toggleGoal, removeGoal, goalProgress, MAX_GOALS, MAX_GOAL_CHARS
} from './studyState.js';

const MIN = 60 * 1000;
const room = () => {
  const doc = new Y.Doc();
  return { doc, timer: doc.getMap('timer'), goals: doc.getArray('goals') };
};
// two copies of one room, like two browsers
function pair() {
  const a = room();
  const b = room();
  const sync = () => {
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc));
  };
  return { a, b, sync };
}

describe('timer', () => {
  it('starts idle', () => {
    expect(readTimer(room().timer).phase).toBe('idle');
    expect(timerView(readTimer(room().timer)).state).toBe('idle');
  });

  it('a started focus session counts down and then reports done', () => {
    const { timer } = room();
    expect(startTimer(timer, 'focus', 25, { now: () => 1000, by: 'Ava' })).toBe(true);
    const t = readTimer(timer);
    expect(t).toEqual({ phase: 'focus', startedAt: 1000, durationMs: 25 * MIN, by: 'Ava' });
    expect(timerView(t, 1000)).toMatchObject({ state: 'running', phase: 'focus', remainingMs: 25 * MIN, fraction: 0, by: 'Ava' });
    const half = timerView(t, 1000 + 12.5 * MIN);
    expect(half.remainingMs).toBe(12.5 * MIN);
    expect(half.fraction).toBeCloseTo(0.5);
    expect(timerView(t, 1000 + 25 * MIN)).toMatchObject({ state: 'done', phase: 'focus' });
    expect(timerView(t, 1000 + 99 * MIN).state).toBe('done');
  });

  it('a break is its own phase', () => {
    const { timer } = room();
    startTimer(timer, 'break', 5, { now: () => 0 });
    expect(timerView(readTimer(timer), 1).phase).toBe('break');
  });

  it('stop returns it to idle for everyone', () => {
    const { a, b, sync } = pair();
    startTimer(a.timer, 'focus', 25);
    sync();
    expect(readTimer(b.timer).phase).toBe('focus');
    stopTimer(b.timer);
    sync();
    expect(readTimer(a.timer).phase).toBe('idle');
  });

  it('both people see the same timer; the later start wins if two start at once', () => {
    const { a, b, sync } = pair();
    startTimer(a.timer, 'focus', 25, { now: () => 100, by: 'Ava' });
    startTimer(b.timer, 'break', 5, { now: () => 200, by: 'Sam' });
    sync();
    expect(readTimer(a.timer)).toEqual(readTimer(b.timer)); // they agree, whichever won
  });

  it('refuses nonsense lengths and phases', () => {
    const { timer } = room();
    for (const m of [0, -5, NaN, 'abc', 10000, Infinity]) expect(startTimer(timer, 'focus', m), String(m)).toBe(false);
    expect(startTimer(timer, 'party', 25)).toBe(false);
    expect(readTimer(timer).phase).toBe('idle');
  });

  it('a modified browser cannot break the timer: junk reads as idle', () => {
    const { timer } = room();
    timer.set('phase', 'focus');
    timer.set('startedAt', 'yesterday');
    timer.set('durationMs', 5000);
    expect(readTimer(timer).phase).toBe('idle');
    timer.set('startedAt', 0);
    timer.set('durationMs', 10 ** 12); // absurdly long
    expect(readTimer(timer).phase).toBe('idle');
    timer.set('phase', '<script>');
    timer.set('durationMs', 5000);
    expect(readTimer(timer).phase).toBe('idle');
  });

  it('a zero, negative or tiny length reads as idle too (it would show as instantly done)', () => {
    for (const ms of [0, -60000, 500]) {
      const { timer } = room();
      timer.set('phase', 'focus');
      timer.set('startedAt', 0);
      timer.set('durationMs', ms);
      expect(readTimer(timer).phase, String(ms)).toBe('idle');
    }
  });

  it('a start time slightly in the future (a clock that is behind) never shows more than the full length', () => {
    const t = { phase: 'focus', startedAt: 10_000, durationMs: 25 * MIN, by: '' };
    const v = timerView(t, 5_000);
    expect(v.remainingMs).toBe(25 * MIN);
    expect(v.fraction).toBe(0);
  });

  it('formats a clock', () => {
    expect(formatClock(25 * MIN)).toBe('25:00');
    expect(formatClock(61_000)).toBe('01:01');
    expect(formatClock(999)).toBe('00:01'); // rounds up so it never shows 00:00 while running
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(-5)).toBe('00:00');
  });
});

describe('goals', () => {
  it('adds, lists in order, ticks off, unticks and removes', () => {
    const { goals } = room();
    const first = addGoal(goals, '  finish   chapter 4 ', 'Ava');
    addGoal(goals, 'review flashcards', 'Sam');
    expect(listGoals(goals).map((g) => g.text)).toEqual(['finish chapter 4', 'review flashcards']);
    expect(toggleGoal(goals, first.id, 'Sam')).toBe(true);
    expect(listGoals(goals)[0]).toMatchObject({ done: true, doneBy: 'Sam', by: 'Ava' });
    toggleGoal(goals, first.id, 'Sam');
    expect(listGoals(goals)[0]).toMatchObject({ done: false, doneBy: '' });
    expect(removeGoal(goals, first.id)).toBe(true);
    expect(listGoals(goals).map((g) => g.text)).toEqual(['review flashcards']);
    expect(toggleGoal(goals, 'nope')).toBe(false);
    expect(removeGoal(goals, 'nope')).toBe(false);
  });

  it('refuses empty, over-long and too many goals, with a reason', () => {
    const { goals } = room();
    expect(addGoal(goals, '   ')).toMatchObject({ ok: false });
    expect(addGoal(goals, 'x'.repeat(MAX_GOAL_CHARS + 1))).toMatchObject({ ok: false, error: expect.stringMatching(/under/) });
    for (let i = 0; i < MAX_GOALS; i++) expect(addGoal(goals, `g${i}`).ok).toBe(true);
    expect(addGoal(goals, 'one more')).toMatchObject({ ok: false, error: expect.stringMatching(/at most/) });
  });

  it('two people adding at once keep both goals, in the same order for both', () => {
    const { a, b, sync } = pair();
    addGoal(a.goals, 'from Ava', 'Ava');
    addGoal(b.goals, 'from Sam', 'Sam');
    sync();
    expect(listGoals(a.goals).map((g) => g.text)).toEqual(listGoals(b.goals).map((g) => g.text));
    expect(listGoals(a.goals)).toHaveLength(2);
  });

  it('ticking off while someone else removes it does not throw or resurrect it', () => {
    const { a, b, sync } = pair();
    const { id } = addGoal(a.goals, 'doomed');
    sync();
    removeGoal(a.goals, id);
    toggleGoal(b.goals, id, 'Sam');
    sync();
    expect(listGoals(a.goals)).toEqual([]);
    expect(listGoals(b.goals)).toEqual([]);
  });

  it('malformed or duplicate entries written by a modified browser are skipped', () => {
    const { goals } = room();
    addGoal(goals, 'real one');
    goals.push(['just a string']);
    const noText = new Y.Map();
    noText.set('id', 'x');
    goals.push([noText]);
    const blank = new Y.Map();
    blank.set('id', 'y');
    blank.set('text', '   ');
    goals.push([blank]);
    const long = new Y.Map();
    long.set('id', 'z');
    long.set('text', 'q'.repeat(5000));
    goals.push([long]);
    const real = listGoals(goals);
    const dupe = new Y.Map();
    dupe.set('id', real[0].id);
    dupe.set('text', 'copy of the first');
    goals.push([dupe]);
    const out = listGoals(goals);
    expect(out.map((g) => g.id)).toEqual([real[0].id, 'z']);
    expect(out[1].text.length).toBe(MAX_GOAL_CHARS);
  });

  it('counts progress', () => {
    expect(goalProgress([])).toEqual({ done: 0, total: 0 });
    expect(goalProgress([{ done: true }, { done: false }, { done: true }])).toEqual({ done: 2, total: 3 });
  });
});
