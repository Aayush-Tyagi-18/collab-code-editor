// Per-room ownership and moderation state.
//
// Persisted (LevelDB meta, survives restarts): owner, locked, chatDisabled,
// and the list of members who may rejoin a locked room.
// In memory only: pending/denied "knocks". They are short-lived by nature
// (a person waiting at the door); after a restart they simply knock again.

const PENDING_TTL_MS = 15 * 60 * 1000;
const DENIED_TTL_MS = 5 * 60 * 1000;

// 'allowed' | 'locked'.
// A room with no settings predates ownership; it stays open to any
// verified user so existing rooms keep working.
function decideAccess(settings, userId) {
  if (!settings) return 'allowed';
  if (settings.ownerId === userId) return 'allowed';
  if (!settings.locked) return 'allowed';
  return settings.members.includes(userId) ? 'allowed' : 'locked';
}

function createRoomStore({ ldb, now = Date.now }) {
  const loading = new Map(); // room -> Promise<settings|null>; caching the promise
  // (not the value) means concurrent first lookups share ONE object, so
  // two simultaneous changes can't overwrite each other.
  const requests = new Map(); // room -> Map(userId -> { userId, name, email, requestedAt, status, decidedAt })

  function load(room) {
    if (!loading.has(room)) {
      loading.set(
        room,
        ldb.getMeta(room, 'settings').then((raw) => {
          if (!raw) {
            loading.delete(room); // don't cache misses; probing random names must not grow memory
            return null;
          }
          const s = JSON.parse(raw);
          return {
            ownerId: s.ownerId,
            locked: Boolean(s.locked),
            chatDisabled: Boolean(s.chatDisabled),
            members: Array.isArray(s.members) ? s.members : [],
            // Rooms made before study rooms existed have no kind: they are coding rooms.
            kind: s.kind === 'study' ? 'study' : 'code'
          };
        })
      );
    }
    return loading.get(room);
  }

  const persist = (room, settings) => ldb.setMeta(room, 'settings', JSON.stringify(settings));

  function roomRequests(room) {
    if (!requests.has(room)) requests.set(room, new Map());
    return requests.get(room);
  }

  // Drop knocks that have gone stale, so abandoned ones can't pile up.
  function prune(room) {
    const map = roomRequests(room);
    for (const [id, r] of map) {
      const age = now() - (r.status === 'denied' ? r.decidedAt : r.requestedAt);
      if (age > (r.status === 'denied' ? DENIED_TTL_MS : PENDING_TTL_MS)) map.delete(id);
    }
    return map;
  }

  return {
    // Live settings object (or null). Mutating methods below keep it current,
    // so callers holding the reference always see up-to-date flags.
    getSettings: load,

    async createRoom(room, ownerId, kind = 'code') {
      if (await load(room)) throw new Error('Room already exists');
      const settings = {
        ownerId,
        locked: false,
        chatDisabled: false,
        members: [],
        kind: kind === 'study' ? 'study' : 'code'
      };
      loading.set(room, Promise.resolve(settings));
      await persist(room, settings);
      return settings;
    },

    async setFlags(room, { locked, chatDisabled }) {
      const settings = await load(room);
      if (!settings) return null;
      if (typeof locked === 'boolean') settings.locked = locked;
      if (typeof chatDisabled === 'boolean') settings.chatDisabled = chatDisabled;
      await persist(room, settings);
      return settings;
    },

    async addMember(room, userId) {
      const settings = await load(room);
      if (!settings || settings.ownerId === userId || settings.members.includes(userId)) return;
      settings.members.push(userId);
      await persist(room, settings);
    },

    // Someone is at the door of a locked room. Returns 'pending' or 'denied'.
    requestEntry(room, { userId, name, email }) {
      const map = prune(room);
      const existing = map.get(userId);
      if (existing && existing.status === 'denied') return 'denied'; // a "no" sticks for a while
      map.set(userId, {
        userId,
        name: String(name || 'Someone').slice(0, 40),
        email: email || '',
        requestedAt: existing ? existing.requestedAt : now(),
        status: 'pending'
      });
      return 'pending';
    },

    getRequestStatus(room, userId) {
      const r = prune(room).get(userId);
      return r ? r.status : null;
    },

    listRequests(room) {
      return [...prune(room).values()]
        .filter((r) => r.status === 'pending')
        .sort((a, b) => a.requestedAt - b.requestedAt)
        .map(({ userId, name, email, requestedAt }) => ({ userId, name, email, requestedAt }));
    },

    async admit(room, userId) {
      const map = prune(room);
      const r = map.get(userId);
      if (!r || r.status !== 'pending') return false;
      map.delete(userId);
      await this.addMember(room, userId);
      return true;
    },

    deny(room, userId) {
      const r = prune(room).get(userId);
      if (!r || r.status !== 'pending') return false;
      r.status = 'denied';
      r.decidedAt = now();
      return true;
    }
  };
}

module.exports = { createRoomStore, decideAccess, PENDING_TTL_MS, DENIED_TTL_MS };
