// Personal study statistics: focus minutes, goals ticked off, and a streak of
// days studied. Kept on this device (localStorage), per account, and shown only
// to the person themselves. Nothing here goes to the room or the server.
//
// Pure functions where possible, so they can be tested without a browser.

export const STREAK_MIN_MINUTES = 10; // a day counts if you focused this long...
// ...or ticked off at least one goal.
const MAX_DAYS = 400; // older days are dropped (totals are kept separately)
const MAX_DAY_MINUTES = 1440;
const MAX_DAY_GOALS = 1000;
const MAX_TOTAL = 10_000_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const pad = (n) => String(n).padStart(2, '0');
// 2026-11-28, in the person's own time zone: "a day" means their calendar day.
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);
// Whole-day number for a key, so "consecutive" ignores daylight-saving shifts.
const dayNumber = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

export const emptyStats = () => ({ totals: { m: 0, g: 0 }, days: {} });

const count = (v, max) => (Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), max) : 0);

// Anything read back from storage is checked first: it can be edited by hand or
// left over from something else.
export function sanitizeStats(raw) {
  if (!raw || typeof raw !== 'object') return emptyStats();
  const totals = raw.totals && typeof raw.totals === 'object' ? raw.totals : {};
  const out = { totals: { m: count(totals.m, MAX_TOTAL), g: count(totals.g, MAX_TOTAL) }, days: {} };
  const days = raw.days && typeof raw.days === 'object' ? raw.days : {};
  const keys = Object.keys(days).filter((k) => DAY_RE.test(k)).sort().slice(-MAX_DAYS);
  for (const k of keys) {
    const v = days[k] && typeof days[k] === 'object' ? days[k] : {};
    out.days[k] = { m: count(v.m, MAX_DAY_MINUTES), g: count(v.g, MAX_DAY_GOALS) };
  }
  return out;
}

function prune(stats) {
  const keys = Object.keys(stats.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete stats.days[k];
  return stats;
}

const withDay = (stats, date) => {
  const key = dayKey(date);
  const next = { totals: { ...stats.totals }, days: { ...stats.days } };
  next.days[key] = { m: 0, g: 0, ...next.days[key] };
  return { next, key };
};

// Adds minutes of focus to the day of `date`. Less than a whole minute is ignored.
export function addFocusMinutes(stats, minutes, date = new Date()) {
  const m = Math.floor(minutes);
  if (!(m >= 1)) return stats;
  const add = Math.min(m, 600);
  const { next, key } = withDay(stats, date);
  next.days[key].m = Math.min(MAX_DAY_MINUTES, next.days[key].m + add);
  next.totals.m = Math.min(MAX_TOTAL, next.totals.m + add);
  return prune(next);
}

// +1 when a goal is ticked off, -1 when it is un-ticked again (so ticking and
// un-ticking can't pile up the count). Never goes below zero.
export function addGoalDelta(stats, delta, date = new Date()) {
  if (delta !== 1 && delta !== -1) return stats;
  const { next, key } = withDay(stats, date);
  next.days[key].g = Math.max(0, Math.min(MAX_DAY_GOALS, next.days[key].g + delta));
  next.totals.g = Math.max(0, Math.min(MAX_TOTAL, next.totals.g + delta));
  return prune(next);
}

// ---------------------------------------------------------------- storage

const memory = new Map();
const memoryStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => void memory.set(k, String(v))
};

// localStorage if the browser allows it (it can be blocked), otherwise a
// stand-in that lasts until the page is closed.
export function getStorage() {
  try {
    const s = globalThis.localStorage;
    const probe = '__collab_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return memoryStorage;
  }
}

export const statsKey = (userId) => `collab-study-stats-v1:${String(userId || 'guest').slice(0, 64)}`;

export function readStats(storage, userId) {
  try {
    return sanitizeStats(JSON.parse(storage.getItem(statsKey(userId))));
  } catch {
    return emptyStats();
  }
}

export function writeStats(storage, userId, stats) {
  try {
    storage.setItem(statsKey(userId), JSON.stringify(stats));
  } catch {
    /* storage full or blocked: the numbers still show until the page closes */
  }
}

// ---------------------------------------------------------------- streaks

const studied = (day) => Boolean(day) && (day.m >= STREAK_MIN_MINUTES || day.g >= 1);

// Days in a row up to today. If today hasn't counted yet the streak isn't
// broken (you still have today), so it shows the run up to yesterday.
export function currentStreak(stats, date = new Date()) {
  let d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (!studied(stats.days[dayKey(d)])) d = daysAgo(d, 1);
  let n = 0;
  while (studied(stats.days[dayKey(d)])) {
    n++;
    d = daysAgo(d, 1);
  }
  return n;
}

export function longestStreak(stats) {
  const keys = Object.keys(stats.days).filter((k) => studied(stats.days[k])).sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const k of keys) {
    const n = dayNumber(k);
    run = prev !== null && n - prev === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = n;
  }
  return best;
}

// The last `n` days, oldest first, ending today.
export function lastDays(stats, date = new Date(), n = 7) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = daysAgo(date, i);
    const key = dayKey(d);
    const day = stats.days[key] || { m: 0, g: 0 };
    out.push({ key, weekday: WEEKDAY[d.getDay()], minutes: day.m, goals: day.g, studied: studied(day), today: i === 0 });
  }
  return out;
}

export function formatMinutes(total) {
  const m = Math.max(0, Math.floor(total));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

// ---------------------------------------------------------------- focus tracking

// Watches the shared timer and works out how much focus time THIS person was
// there for: from when they arrived (or the start, if later) until the focus
// ended, was stopped, was replaced, or they left. Whole minutes only.
//
//   observe(timer, nowMs): call whenever the timer changes, and about once a
//                          second while active() is true
//   flush(nowMs):          call when the person leaves
export function createFocusTracker(onMinutes) {
  let tracked = null; // { startedAt, durationMs, from }

  const credit = (until) => {
    const end = Math.min(until, tracked.startedAt + tracked.durationMs);
    const minutes = Math.floor((end - tracked.from) / 60000);
    tracked = null;
    if (minutes >= 1) onMinutes(minutes);
  };

  return {
    active: () => tracked !== null,
    observe(timer, nowMs) {
      if (tracked) {
        const same =
          timer.phase === 'focus' && timer.startedAt === tracked.startedAt && timer.durationMs === tracked.durationMs;
        if (same) {
          if (nowMs >= tracked.startedAt + tracked.durationMs) credit(nowMs); // ran its full length
          return;
        }
        credit(nowMs); // stopped early, replaced by another, or turned into a break
      }
      const running = timer.phase === 'focus' && nowMs < timer.startedAt + timer.durationMs;
      if (running) {
        tracked = { startedAt: timer.startedAt, durationMs: timer.durationMs, from: Math.max(timer.startedAt, nowMs) };
      }
    },
    flush(nowMs) {
      if (tracked) credit(nowMs);
    }
  };
}
