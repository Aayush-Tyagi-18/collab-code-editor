import { useCallback, useEffect, useRef, useState } from 'react';
import { getRoomState } from './roomApi.js';

// Polls the server for the room's moderation state (locked? chat off?
// who is waiting?). Polling is deliberate: the server is the source of
// truth for these, a modified browser can't fake what this returns, and a
// few-second delay is fine for moderation.
//
// getToken is a function so a refreshed login token is picked up without
// restarting the polling.
//
// `denied` becomes true when the server answers 403: the person is no longer
// allowed in this room (a project owner removed them).
export function useRoomState({ baseUrl, getToken, room, intervalMs = 3000 }) {
  const [state, setState] = useState(null);
  const [denied, setDenied] = useState(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const res = await getRoomState({ baseUrl, token: getToken() }, room);
    // On a hiccup keep showing the last known state rather than flickering.
    if (alive.current) {
      if (res.ok) {
        setState(res.data);
        setDenied(false);
      } else if (res.status === 403) {
        setDenied(true);
      }
    }
    return res;
  }, [baseUrl, getToken, room]);

  useEffect(() => {
    alive.current = true;
    refresh();
    const id = setInterval(refresh, intervalMs);
    return () => {
      alive.current = false;
      clearInterval(id);
    };
  }, [refresh, intervalMs]);

  return { state, refresh, denied };
}
