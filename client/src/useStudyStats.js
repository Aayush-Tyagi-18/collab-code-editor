import { useCallback, useEffect, useMemo, useState } from 'react';
import { readTimer } from './studyState.js';
import {
  emptyStats,
  readStats,
  writeStats,
  getStorage,
  addFocusMinutes,
  addGoalDelta,
  createFocusTracker
} from './studyStats.js';

// This person's own study stats. Focus time is worked out by watching the
// room's shared timer; goals are reported by the goals list when this person
// ticks one. Saved on this device, under the account's id.
//
// timer: the room's shared Y.Map 'timer'. now / storage are only injectable for tests.
export function useStudyStats({ userId, timer, now = Date.now, storage }) {
  const store = useMemo(() => storage || getStorage(), [storage]);
  const [stats, setStats] = useState(() => readStats(store, userId));
  const [nowMs, setNowMs] = useState(() => now());

  // Read, change, write: so two tabs of the same account don't overwrite each other.
  const update = useCallback(
    (change) => {
      const next = change(readStats(store, userId), new Date(now()));
      writeStats(store, userId, next);
      setStats(next);
    },
    [store, userId, now]
  );

  useEffect(() => setStats(readStats(store, userId)), [store, userId]);

  // The date shown on the card follows the clock (a room left open past midnight).
  useEffect(() => {
    const id = setInterval(() => setNowMs(now()), 60000);
    return () => clearInterval(id);
  }, [now]);

  // Focus time: watch the timer; tick once a second only while a focus session is being tracked.
  useEffect(() => {
    const tracker = createFocusTracker((minutes) => update((s, d) => addFocusMinutes(s, minutes, d)));
    let id = null;
    const sync = () => {
      tracker.observe(readTimer(timer), now());
      if (tracker.active() && id === null) id = setInterval(sync, 1000);
      else if (!tracker.active() && id !== null) {
        clearInterval(id);
        id = null;
      }
    };
    const onHide = () => tracker.flush(now());
    timer.observe(sync);
    window.addEventListener('pagehide', onHide);
    sync();
    return () => {
      timer.unobserve(sync);
      window.removeEventListener('pagehide', onHide);
      if (id !== null) clearInterval(id);
      tracker.flush(now()); // leaving the room counts what you did
    };
  }, [timer, update, now]);

  const recordGoal = useCallback((delta) => update((s, d) => addGoalDelta(s, delta, d)), [update]);
  const reset = useCallback(() => {
    const fresh = emptyStats();
    writeStats(store, userId, fresh);
    setStats(fresh);
  }, [store, userId]);

  return { stats, nowMs, recordGoal, reset };
}
