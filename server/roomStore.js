// Per-room ownership and moderation state.
//
// Persisted (LevelDB meta, survives restarts): owner, locked, chatDisabled,
// and the list of members who may rejoin a locked room. Projects (a third kind
// of room) also keep a name, a role for each member, the role newcomers get,
// the people who have been removed, and a small profile for each member.
// In memory only: pending/denied "knocks". They are short-lived by nature
// (a person waiting at the door); after a restart they simply knock again.

const PENDING_TTL_MS = 15 * 60 * 1000;
const DENIED_TTL_MS = 5 * 60 * 1000;

const ROLES = ['editor', 'viewer']; // the owner is a role of its own, not stored
const NAME_MAX = 60;
const PERSON_NAME_MAX = 40;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const clean = (value, max) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);

// What a person may do in this room: 'owner', 'editor' or 'viewer'. Only projects
// have viewers; everywhere else every member is an editor. A member of a project
// with no role on record (never expected) is treated as an editor, not locked out.
function roleOf(settings, userId) {
  if (!settings) return 'editor'; // a room from before ownership existed has no roles
  if (settings.ownerId === userId) return 'owner';
  if (settings.kind !== 'project') return 'editor';
  return settings.roles[userId] || 'editor';
}

// 'allowed' | 'locked'.
// A room with no settings predates ownership; it stays open to any
// verified user so existing rooms keep working.
function decideAccess(settings, userId) {
  if (!settings) return 'allowed';
  if (settings.ownerId === userId) return 'allowed';
  if (settings.blocked && settings.blocked.includes(userId)) return 'locked'; // removed from a project
  if (!settings.locked) return 'allowed';
  return settings.members.includes(userId) ? 'allowed' : 'locked';
}

// The people in a project, for the members list. Everyone sees names and roles;
// only the owner sees email addresses.
function listPeople(settings, viewerId) {
  const viewerIsOwner = settings.ownerId === viewerId;
  return [settings.ownerId, ...settings.members].map((id) => {
    const p = settings.profiles[id] || {};
    const local = p.email ? p.email.split('@')[0] : '';
    const person = {
      userId: id,
      name: p.name || (viewerIsOwner ? local : '') || (id === settings.ownerId ? 'Owner' : 'Member'),
      role: roleOf(settings, id),
      you: id === viewerId
    };
    if (viewerIsOwner && p.email) person.email = p.email;
    return person;
  });
}

function listBlocked(settings) {
  return settings.blocked.map((id) => {
    const p = settings.profiles[id] || {};
    return { userId: id, name: p.name || (p.email ? p.email.split('@')[0] : '') || 'Member', email: p.email || '' };
  });
}

// What a stored project looks like once it has been checked: stored data can be
// old, edited by hand, or damaged.
function projectFields(s) {
  const roles = {};
  for (const [id, role] of Object.entries(s.roles && typeof s.roles === 'object' ? s.roles : {})) {
    if (ID_RE.test(id) && ROLES.includes(role)) roles[id] = role;
  }
  const profiles = {};
  for (const [id, p] of Object.entries(s.profiles && typeof s.profiles === 'object' ? s.profiles : {})) {
    if (ID_RE.test(id) && p && typeof p === 'object') {
      profiles[id] = { name: clean(p.name, PERSON_NAME_MAX), email: clean(p.email, 120) };
    }
  }
  return {
    name: clean(s.name, NAME_MAX) || 'Untitled project',
    joinRole: ROLES.includes(s.joinRole) ? s.joinRole : 'editor',
    roles,
    profiles,
    blocked: Array.isArray(s.blocked) ? s.blocked.filter((id) => typeof id === 'string' && ID_RE.test(id)).slice(0, 200) : [],
    createdAt: Number.isFinite(s.createdAt) ? s.createdAt : 0
  };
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
          // Rooms made before study rooms existed have no kind: they are coding rooms.
          const kind = s.kind === 'study' ? 'study' : s.kind === 'project' ? 'project' : 'code';
          const settings = {
            ownerId: s.ownerId,
            locked: Boolean(s.locked),
            chatDisabled: Boolean(s.chatDisabled),
            members: Array.isArray(s.members) ? s.members : [],
            kind
          };
          if (kind === 'project') Object.assign(settings, projectFields(s));
          return settings;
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

  // Only projects: the settings object, or null for anything else.
  async function project(room) {
    const settings = await load(room);
    return settings && settings.kind === 'project' ? settings : null;
  }

  return {
    // Live settings object (or null). Mutating methods below keep it current,
    // so callers holding the reference always see up-to-date flags.
    getSettings: load,

    // extra (projects only): { name, ownerName, ownerEmail }
    async createRoom(room, ownerId, kind = 'code', extra = {}) {
      if (await load(room)) throw new Error('Room already exists');
      const k = kind === 'study' ? 'study' : kind === 'project' ? 'project' : 'code';
      const settings = { ownerId, locked: false, chatDisabled: false, members: [], kind: k };
      if (k === 'project') {
        Object.assign(
          settings,
          projectFields({
            name: extra.name,
            joinRole: 'editor',
            roles: {},
            profiles: { [ownerId]: { name: extra.ownerName, email: extra.ownerEmail } },
            blocked: [],
            createdAt: now()
          })
        );
      }
      loading.set(room, Promise.resolve(settings));
      await persist(room, settings);
      return settings;
    },

    // name and joinRole only apply to projects.
    async setFlags(room, { locked, chatDisabled, name, joinRole }) {
      const settings = await load(room);
      if (!settings) return null;
      if (typeof locked === 'boolean') settings.locked = locked;
      if (typeof chatDisabled === 'boolean') settings.chatDisabled = chatDisabled;
      if (settings.kind === 'project') {
        const n = clean(name, NAME_MAX);
        if (typeof name === 'string' && n) settings.name = n;
        if (ROLES.includes(joinRole)) settings.joinRole = joinRole;
      }
      await persist(room, settings);
      return settings;
    },

    // Returns true if the person was newly added. In a project a new member gets
    // the project's join role, and their name and email are kept for the members
    // list. Someone who has been removed from a project is never added again.
    async addMember(room, userId, profile = {}) {
      const settings = await load(room);
      if (!settings) return false;
      let changed = false;
      if (settings.kind === 'project') {
        if (settings.ownerId !== userId && settings.blocked.includes(userId)) return false;
        const p = settings.profiles[userId] || { name: '', email: '' };
        const name = clean(profile.name, PERSON_NAME_MAX);
        const email = clean(profile.email, 120);
        if (name && name !== p.name) (p.name = name), (changed = true);
        if (email && email !== p.email) (p.email = email), (changed = true);
        if (changed) settings.profiles[userId] = p;
      }
      if (settings.ownerId === userId || settings.members.includes(userId)) {
        if (changed) await persist(room, settings);
        return false;
      }
      settings.members.push(userId);
      if (settings.kind === 'project') settings.roles[userId] = settings.joinRole;
      await persist(room, settings);
      return true;
    },

    // ---- projects: roles and removal (the owner's own role never changes) ----
    async setRole(room, userId, role) {
      const settings = await project(room);
      if (!settings || !ROLES.includes(role) || !settings.members.includes(userId)) return false;
      settings.roles[userId] = role;
      await persist(room, settings);
      return true;
    },

    // Removes a member and blocks them from coming back until the owner allows it.
    async removeMember(room, userId) {
      const settings = await project(room);
      if (!settings || !settings.members.includes(userId)) return false;
      settings.members = settings.members.filter((id) => id !== userId);
      delete settings.roles[userId];
      if (!settings.blocked.includes(userId)) settings.blocked.push(userId);
      await persist(room, settings);
      return true;
    },

    async unblock(room, userId) {
      const settings = await project(room);
      if (!settings || !settings.blocked.includes(userId)) return false;
      settings.blocked = settings.blocked.filter((id) => id !== userId);
      await persist(room, settings);
      return true;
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
      await this.addMember(room, userId, { name: r.name, email: r.email });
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

module.exports = {
  createRoomStore,
  decideAccess,
  roleOf,
  listPeople,
  listBlocked,
  PENDING_TTL_MS,
  DENIED_TTL_MS
};
