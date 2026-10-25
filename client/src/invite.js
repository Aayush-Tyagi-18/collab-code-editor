// Pure helpers for invite links ("/r/<room code>") and for remembering an
// invite while the person signs in or signs up first. Kept out of the React
// components so they can be tested without rendering anything.

// Same rule the server applies to room codes.
const ROOM_RE = /^[A-Za-z0-9_-]{1,64}$/;

const PENDING_KEY = 'collab-pending-invite';
const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// "/r/abc234" -> "abc234". Anything else (other paths, bad codes, extra
// segments) -> null, so a mangled link just opens the normal lobby.
export function parseInvitePath(pathname) {
  const match = /^\/r\/([^/]+)\/?$/.exec(pathname || '');
  if (!match) return null;
  let code;
  try {
    code = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return ROOM_RE.test(code) ? code : null;
}

export const roomPath = (room) => `/r/${encodeURIComponent(room)}`;
export const inviteUrl = (origin, room) => `${origin}${roomPath(room)}`;

// A new account has to leave the page to confirm their email and come back
// to the site's front door, so the invite can't live only in the address bar.
// localStorage (not sessionStorage) because the confirmation link opens in a
// new tab.
export function savePendingInvite(room, now = Date.now()) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ room, at: now }));
  } catch {
    /* storage unavailable: the link in the address bar still works */
  }
}

export function loadPendingInvite(now = Date.now()) {
  try {
    const saved = JSON.parse(localStorage.getItem(PENDING_KEY));
    if (!saved || !ROOM_RE.test(saved.room) || now - saved.at > PENDING_MAX_AGE_MS) return null;
    return saved.room;
  } catch {
    return null;
  }
}

export function clearPendingInvite() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* nothing to clear */
  }
}
