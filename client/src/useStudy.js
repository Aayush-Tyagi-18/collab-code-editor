import { useEffect, useMemo, useState } from 'react';
import { readTimer, timerView, listGoals } from './studyState.js';

// Follows the shared timer, ticking once a second only while it is running.
export function useTimer(ymap, { tickMs = 1000, now = Date.now } = {}) {
  const [timer, setTimer] = useState(() => readTimer(ymap));
  const [clock, setClock] = useState(() => now());

  useEffect(() => {
    const read = () => {
      setTimer(readTimer(ymap));
      setClock(now());
    };
    ymap.observe(read);
    read();
    return () => ymap.unobserve(read);
  }, [ymap, now]);

  const running = timer.phase !== 'idle';
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => setClock(now()), tickMs);
    return () => clearInterval(id);
  }, [running, timer.startedAt, tickMs, now]);

  return useMemo(() => timerView(timer, clock), [timer, clock]);
}

// Follows the shared goals list.
export function useGoals(yarr) {
  const [goals, setGoals] = useState(() => listGoals(yarr));
  useEffect(() => {
    const read = () => setGoals(listGoals(yarr));
    yarr.observeDeep(read);
    read();
    return () => yarr.unobserveDeep(read);
  }, [yarr]);
  return goals;
}
