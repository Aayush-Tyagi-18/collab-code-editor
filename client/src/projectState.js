// Small pure helpers for project workspaces. A project's shared state lives in
// the room's document (read back defensively: a modified browser can write
// anything into it) and its people live on the server (see roomStore.js).

export const STATUSES = [
  { id: 'planning', label: 'Planning' },
  { id: 'active', label: 'Active' },
  { id: 'on-hold', label: 'On hold' },
  { id: 'done', label: 'Done' }
];
export const DEFAULT_STATUS = 'planning';

// The project's status from the shared 'overview' map; anything unexpected reads as the default.
export function readStatus(ymap) {
  const v = ymap.get('status');
  return STATUSES.some((s) => s.id === v) ? v : DEFAULT_STATUS;
}

export function writeStatus(ymap, status) {
  if (!STATUSES.some((s) => s.id === status)) return false;
  ymap.set('status', status);
  return true;
}

export const ROLE_LABELS = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };
export const ROLE_HELP = {
  owner: 'Everything: rename the project, manage members and roles, lock the room, turn chat off.',
  editor: 'Edit the project brief and everything else shared in the workspace.',
  viewer: 'Read everything and chat, but not change anything.'
};

// Only owners and editors may change what is shared. (The server enforces this;
// the page only uses it to switch editing off for viewers.)
export const canEdit = (role) => role === 'owner' || role === 'editor';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatDate(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export const initials = (name) => (String(name || '?').trim().slice(0, 2) || '?').toUpperCase();

const AVATAR_COLORS = ['#FF6B5B', '#FFD166', '#06D6A0', '#F15BB5', '#4EA8DE', '#9B5DE5'];
// The same person always gets the same colour.
export function colorFor(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
