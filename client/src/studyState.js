import * as Y from 'yjs';

// The study room's shared state, kept in the room's document so everyone sees
// the same thing and it survives a refresh:
//
//   ydoc.getMap('timer')    { phase, startedAt, durationMs, by }
//   ydoc.getArray('goals')  [ Y.Map { id, text, done, by, doneBy } ]
//   ydoc.getText('notes')   the notes themselves
//
// Anything read back is checked first: a modified browser can write anything
// into a shared document.

export const FOCUS_CHOICES = [15, 25, 50]; // minutes
export const DEFAULT_FOCUS = 25;
export const BREAK_MINUTES = 5;
const MIN_MS = 1000;
const MAX_MS = 3 * 60 * 60 * 1000;

export const MAX_GOALS = 30;
export const MAX_GOAL_CHARS = 120;

// ---------------------------------------------------------------- timer

// phase: 'focus' | 'break'. Everyone's clock is used as it is, so two
// computers whose clocks disagree by a few seconds will show times that differ
// by a few seconds; the timer is a nudge, not a stopwatch.
export function startTimer(ymap, phase, minutes, { now = Date.now, by = '' } = {}) {
  if (phase !== 'focus' && phase !== 'break') return false;
  const durationMs = Math.round(Number(minutes) * 60 * 1000);
  if (!Number.isFinite(durationMs) || durationMs < MIN_MS || durationMs > MAX_MS) return false;
  ymap.doc.transact(() => {
    ymap.set('phase', phase);
    ymap.set('startedAt', now());
    ymap.set('durationMs', durationMs);
    ymap.set('by', String(by).slice(0, 40));
  });
  return true;
}

export function stopTimer(ymap) {
  ymap.doc.transact(() => {
    ymap.set('phase', 'idle');
    ymap.set('by', '');
  });
}

// What is on the timer right now: { phase, startedAt, durationMs, by }.
export function readTimer(ymap) {
  const phase = ymap.get('phase');
  const startedAt = Number(ymap.get('startedAt'));
  const durationMs = Number(ymap.get('durationMs'));
  const by = typeof ymap.get('by') === 'string' ? ymap.get('by').slice(0, 40) : '';
  const valid =
    (phase === 'focus' || phase === 'break') &&
    Number.isFinite(startedAt) &&
    Number.isFinite(durationMs) &&
    durationMs >= MIN_MS &&
    durationMs <= MAX_MS;
  return valid ? { phase, startedAt, durationMs, by } : { phase: 'idle', startedAt: 0, durationMs: 0, by: '' };
}

// How the timer looks at time `now`:
//   { state: 'idle' }
//   { state: 'running', phase, remainingMs, fraction (0..1 elapsed), by }
//   { state: 'done', phase, by }   <- the time ran out; offer the next step
export function timerView(timer, now = Date.now()) {
  if (timer.phase === 'idle') return { state: 'idle' };
  const remaining = timer.startedAt + timer.durationMs - now;
  if (remaining <= 0) return { state: 'done', phase: timer.phase, by: timer.by };
  const elapsed = Math.max(0, now - timer.startedAt);
  return {
    state: 'running',
    phase: timer.phase,
    remainingMs: Math.min(remaining, timer.durationMs),
    fraction: Math.min(1, elapsed / timer.durationMs),
    by: timer.by
  };
}

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- goals

const newId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// Returns { ok: true, id } or { ok: false, error }.
export function addGoal(yarr, text, by = '') {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return { ok: false, error: 'Write the goal first.' };
  if (clean.length > MAX_GOAL_CHARS) return { ok: false, error: `Keep it under ${MAX_GOAL_CHARS} characters.` };
  if (yarr.length >= MAX_GOALS) return { ok: false, error: `A room can have at most ${MAX_GOALS} goals.` };
  const id = newId();
  yarr.doc.transact(() => {
    const goal = new Y.Map();
    goal.set('id', id);
    goal.set('text', clean);
    goal.set('done', false);
    goal.set('by', String(by).slice(0, 40));
    goal.set('doneBy', '');
    yarr.push([goal]);
  });
  return { ok: true, id };
}

// The goals in order. Entries that are not well-formed are skipped, and an id
// that appears twice (two people adding at the same instant can't clash, but a
// modified browser could try) only counts once.
export function listGoals(yarr) {
  const seen = new Set();
  const goals = [];
  for (const g of yarr.toArray()) {
    if (!(g instanceof Y.Map)) continue;
    const id = g.get('id');
    const text = g.get('text');
    if (typeof id !== 'string' || typeof text !== 'string' || !text.trim() || seen.has(id)) continue;
    seen.add(id);
    goals.push({
      id,
      text: text.slice(0, MAX_GOAL_CHARS),
      done: g.get('done') === true,
      by: typeof g.get('by') === 'string' ? g.get('by').slice(0, 40) : '',
      doneBy: typeof g.get('doneBy') === 'string' ? g.get('doneBy').slice(0, 40) : ''
    });
  }
  return goals;
}

const findGoal = (yarr, id) => yarr.toArray().find((g) => g instanceof Y.Map && g.get('id') === id);

export function toggleGoal(yarr, id, by = '') {
  const goal = findGoal(yarr, id);
  if (!goal) return false;
  const done = goal.get('done') !== true;
  goal.doc.transact(() => {
    goal.set('done', done);
    goal.set('doneBy', done ? String(by).slice(0, 40) : '');
  });
  return true;
}

export function removeGoal(yarr, id) {
  const index = yarr.toArray().findIndex((g) => g instanceof Y.Map && g.get('id') === id);
  if (index < 0) return false;
  yarr.delete(index, 1);
  return true;
}

export function goalProgress(goals) {
  const done = goals.filter((g) => g.done).length;
  return { done, total: goals.length };
}
