// Pure helpers behind the lobby's "recent rooms" list, kept out of the
// React component so they can be unit-tested without rendering anything.

const RECENT_ROOMS_KEY = 'collab-recent-rooms-v2';
const MAX_RECENT = 5;

export function loadRecentRooms() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_ROOMS_KEY)) || [];
  } catch {
    return [];
  }
}

export function saveRecentRoom(room) {
  const rooms = loadRecentRooms().filter((r) => r.room !== room);
  rooms.unshift({ room, at: Date.now() });
  localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(rooms.slice(0, MAX_RECENT)));
}

export function removeRecentRoom(room) {
  const rooms = loadRecentRooms().filter((r) => r.room !== room);
  localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(rooms));
  return rooms;
}

export function clearRecentRooms() {
  localStorage.removeItem(RECENT_ROOMS_KEY);
}

export function timeAgo(ts) {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}
