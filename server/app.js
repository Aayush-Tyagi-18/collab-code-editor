const http = require('http');
const crypto = require('crypto');
const WebSocket = require('ws');
const Y = require('yjs');
const decoding = require('lib0/decoding');
const { setupWSConnection, setPersistence, getYDoc } = require('y-websocket/bin/utils');
const { LeveldbPersistence } = require('y-leveldb');
const { createUserLookup } = require('./verifyToken');
const { getTurnIceServers } = require('./turnCredentials');
const { createRoomStore, decideAccess, roleOf, listPeople, listBlocked } = require('./roomStore');
const { createProjectIndex } = require('./projectIndex');
const { createRateLimiter } = require('./rateLimit');
const { createAiRoutes } = require('./aiRoutes');

const ROOM_RE = /^[A-Za-z0-9_-]{1,64}$/;
// Chat lives in its own document ("<room>~chat") so the server can make it
// read-only as a whole without having to understand what a Yjs update contains.
const CHAT_SUFFIX = '~chat';
const ROOM_KINDS = ['code', 'study', 'project'];
const PROJECT_NAME_MAX = 60;
const CODE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // no ambiguous chars (0/1/l/o)

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readJson(req, limit = 10000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

function bearerToken(req, url) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  return url.searchParams.get('token');
}

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return code;
}

// The raw path segment is the Yjs document name -- exactly what y-websocket
// itself uses -- so this check and the sync layer can never disagree.
function parseDocName(raw) {
  const isChat = raw.endsWith(CHAT_SUFFIX);
  const room = isChat ? raw.slice(0, -CHAT_SUFFIX.length) : raw;
  return ROOM_RE.test(room) ? { room, isChat } : null;
}

// Does this websocket message change the document? (Sync step 2 or an
// incremental update; sync step 1 is just "send me what you have", and
// awareness messages carry presence, neither of which write anything.)
function isDocumentWrite(data) {
  try {
    const decoder = decoding.createDecoder(new Uint8Array(data));
    if (decoding.readVarUint(decoder) !== 0) return false; // 0 = sync message
    const syncType = decoding.readVarUint(decoder);
    return syncType === 1 || syncType === 2;
  } catch {
    return true; // can't parse it -> treat as a write; only restricted users are affected
  }
}

// Drops document writes that a person is not allowed to make, and reads the live
// settings object on every message, so a change (chat switched off, a role
// changed) takes effect on connections that are already open, not just new ones.
//   chat document:      guests may not write while chat is off (the owner always may)
//   a project's main document: viewers may read but never write
function guardWrites(ws, settings, userId, isChat) {
  const originalOn = ws.on.bind(ws);
  ws.on = (event, listener) => {
    if (event !== 'message') return originalOn(event, listener);
    return originalOn('message', (data, isBinary) => {
      const restricted = isChat
        ? settings.chatDisabled && userId !== settings.ownerId
        : roleOf(settings, userId) === 'viewer';
      if (restricted && isDocumentWrite(data)) return;
      listener(data, isBinary);
    });
  };
}

function rejectUpgrade(socket, code, text) {
  socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

// Builds the server without starting it, so tests can create isolated
// instances (their own temp DB dir, their own ephemeral port, a fake
// Supabase fetch) instead of fighting over one real process.
function createApp({
  dbDir,
  persistence = null,
  allowedOrigin = '*',
  supabaseUrl = '',
  supabaseAnonKey = '',
  meteredDomain = '',
  meteredSecretKey = '',
  fetchImpl = fetch,
  now = Date.now,
  userCacheMs = 60000,
  roomCreateLimit = { limit: 10, windowMs: 60 * 60 * 1000 },
  llm = null,
  aiOptions = {}
} = {}) {
  if (!dbDir && !persistence) throw new Error('createApp requires a dbDir (or a persistence)');

  // `ldb` is anything with LeveldbPersistence's surface (getYDoc, storeUpdate,
  // getAllDocNames, getMeta, setMeta, destroy): LevelDB on local disk, or the
  // Postgres-backed store (pgPersistence.js) in production.
  const ldb = persistence || new LeveldbPersistence(dbDir);
  const rooms = createRoomStore({ ldb, now });
  const getUser = createUserLookup({
    url: supabaseUrl,
    anonKey: supabaseAnonKey,
    fetchImpl,
    ttlMs: userCacheMs,
    now
  });
  const mayCreateRoom = createRateLimiter({ ...roomCreateLimit, now });
  const index = createProjectIndex({ ldb });
  const ai = createAiRoutes({ llm, now, ...aiOptions });

  // y-websocket starts loading a room's saved contents the first time it is
  // opened but does NOT wait for it before syncing the first client. With a
  // networked database that meant the first person back after a restart could
  // be handed an empty room, and their browser would then create a fresh
  // starter file that could overwrite the real one. So remember each room's
  // loading promise, and make connections wait for it (see the upgrade handler).
  const loaded = new WeakMap(); // shared document -> Promise that settles once it is loaded

  const bindOnce = async (docName, ydoc) => {
    // ldb.getYDoc is async, so edits can land on `ydoc` while we're still
    // awaiting it -- those updates fire before any listener is attached
    // below and would otherwise be silently lost. Snapshotting and
    // storing whatever has accumulated so far, before attaching the
    // live listener, closes that race.
    //
    // A failed load must not become an unhandled rejection (that would take
    // the whole process down): log it and carry on, still saving new edits.
    let persistedYdoc = null;
    try {
      persistedYdoc = await ldb.getYDoc(docName);
    } catch (err) {
      console.error(`[persistence] could not load "${docName}":`, err && err.message);
    }
    const accumulatedDuringLoad = Y.encodeStateAsUpdate(ydoc);
    // Deliberately NOT awaited: an await here would reopen a gap between
    // capturing this snapshot and attaching the listener below, which is
    // exactly the race this is meant to close.
    ldb.storeUpdate(docName, accumulatedDuringLoad);
    if (persistedYdoc) Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(persistedYdoc));
    ydoc.on('update', (update) => {
      ldb.storeUpdate(docName, update);
    });
  };

  setPersistence({
    bindState: (docName, ydoc) => {
      const done = bindOnce(docName, ydoc);
      loaded.set(ydoc, done);
      return done;
    },
    writeState: async () => {}
  });

  // A doc entry can exist purely from someone having connected (we
  // snapshot on bind to avoid losing a fast first edit), so "exists" means
  // real content, not merely "has this name ever been touched".
  async function roomHasContent(room) {
    const names = await ldb.getAllDocNames();
    if (!names.includes(room)) return false;
    const doc = await ldb.getYDoc(room);
    return (
      doc.getText('code').length > 0 ||
      doc.getArray('chat').length > 0 ||
      doc.getMap('meta').size > 0
    );
  }

  function statePayload(settings, userId) {
    const isOwner = settings.ownerId === userId;
    const payload = {
      legacy: false,
      isOwner,
      locked: settings.locked,
      chatDisabled: settings.chatDisabled,
      kind: settings.kind
    };
    if (settings.kind === 'project') {
      payload.name = settings.name;
      payload.role = roleOf(settings, userId);
      payload.joinRole = settings.joinRole;
      payload.createdAt = settings.createdAt;
      payload.members = listPeople(settings, userId);
      if (isOwner) payload.blocked = listBlocked(settings);
    }
    return payload;
  }

  // A project member who has been removed may not come back (until the owner allows it).
  const isBlocked = (settings, userId) =>
    Boolean(settings && settings.kind === 'project' && settings.ownerId !== userId && settings.blocked.includes(userId));

  // Adds the person to the room, and in a project also to their "Your projects" list.
  async function recordMember(room, settings, userId, profile) {
    const added = await rooms.addMember(room, userId, profile);
    if (added && settings.kind === 'project') await index.add(userId, room);
  }

  // Open connections to projects, so removing someone can close theirs at once.
  const open = new Map(); // room -> Set<{ ws, userId }>
  function trackSocket(room, userId, ws) {
    let set = open.get(room);
    if (!set) open.set(room, (set = new Set()));
    const entry = { ws, userId };
    set.add(entry);
    ws.on('close', () => {
      set.delete(entry);
      if (set.size === 0) open.delete(room);
    });
  }
  function closeUser(room, userId) {
    for (const entry of [...(open.get(room) || [])]) {
      if (entry.userId !== userId) continue;
      try {
        entry.ws.close(4003, 'removed');
      } catch {
        /* already closing */
      }
    }
  }

  // ---- room endpoints: /rooms, /rooms/:room/{join,access,state,settings},
  //      /rooms/:room/requests/:userId/{admit,deny} ----
  async function handleRooms(req, res, url) {
    const user = await getUser(bearerToken(req, url));
    if (!user) return sendJson(res, 401, { error: 'Sign in required.' });

    if (url.pathname === '/rooms') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });
      let createBody;
      try {
        createBody = await readJson(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      if (!createBody || typeof createBody !== 'object') {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      // No body (older clients) means a coding room.
      const kind = createBody.kind === undefined ? 'code' : createBody.kind;
      if (!ROOM_KINDS.includes(kind)) {
        return sendJson(res, 400, { error: 'kind must be "code", "study" or "project".' });
      }
      let extra = {};
      if (kind === 'project') {
        const name = typeof createBody.name === 'string' ? createBody.name.replace(/\s+/g, ' ').trim() : '';
        if (!name || name.length > PROJECT_NAME_MAX) {
          return sendJson(res, 400, { error: `Give the project a name (up to ${PROJECT_NAME_MAX} characters).` });
        }
        extra = {
          name,
          ownerName: typeof createBody.ownerName === 'string' ? createBody.ownerName : '',
          ownerEmail: user.email
        };
      }
      if (!mayCreateRoom(user.id)) {
        return sendJson(res, 429, { error: 'You are creating rooms too quickly. Try again later.' });
      }
      for (let attempt = 0; attempt < 5; attempt++) {
        const room = generateRoomCode();
        if (await rooms.getSettings(room)) continue;
        await rooms.createRoom(room, user.id, kind, extra);
        if (kind === 'project') await index.add(user.id, room);
        return sendJson(res, 201, { room, kind });
      }
      return sendJson(res, 500, { error: 'Could not allocate a room code.' });
    }

    const match = url.pathname.match(
      /^\/rooms\/([^/]+)(?:\/(join|access|state|settings|ai)|\/requests\/([^/]+)\/(admit|deny)|\/members\/([^/]+)\/(role|remove|unblock))?$/
    );
    if (!match) return sendJson(res, 404, { error: 'Not found.' });
    const [, room, action, targetId, decision, memberId, memberAction] = match;
    if (!ROOM_RE.test(room)) return sendJson(res, 400, { error: 'Invalid room code.' });

    const settings = await rooms.getSettings(room);

    if (action === 'join' && req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      if (!settings) {
        // No owner on record: either a room from before ownership existed
        // (left open so it keeps working) or no room at all.
        return sendJson(res, 200, { status: (await roomHasContent(room)) ? 'allowed' : 'not-found' });
      }
      if (isBlocked(settings, user.id)) return sendJson(res, 200, { status: 'denied' });
      if (decideAccess(settings, user.id) === 'allowed') {
        // so they can still get back in once it's locked
        await recordMember(room, settings, user.id, { name: body.name, email: user.email });
        return sendJson(res, 200, { status: 'allowed', kind: settings.kind });
      }
      const status = rooms.requestEntry(room, { userId: user.id, name: body.name, email: user.email });
      return sendJson(res, 200, { status });
    }

    if (action === 'ai' && req.method === 'POST') {
      if (decideAccess(settings, user.id) !== 'allowed') return sendJson(res, 403, { error: 'Not in this room.' });
      let body;
      try {
        body = await readJson(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      const out = await ai.handle({ room, user, body, kind: settings ? settings.kind : 'code' });
      return sendJson(res, out.status, out.body);
    }

    if (action === 'access' && req.method === 'GET') {
      if (!settings) {
        return sendJson(res, 200, { status: (await roomHasContent(room)) ? 'allowed' : 'not-found' });
      }
      if (isBlocked(settings, user.id)) return sendJson(res, 200, { status: 'denied' });
      if (decideAccess(settings, user.id) === 'allowed') {
        return sendJson(res, 200, { status: 'allowed', kind: settings.kind });
      }
      return sendJson(res, 200, { status: rooms.getRequestStatus(room, user.id) || 'locked' });
    }

    if (action === 'state' && req.method === 'GET') {
      if (!settings) {
        return sendJson(res, 200, { legacy: true, isOwner: false, locked: false, chatDisabled: false, kind: 'code' });
      }
      if (decideAccess(settings, user.id) !== 'allowed') return sendJson(res, 403, { error: 'Not in this room.' });
      const payload = statePayload(settings, user.id);
      if (payload.isOwner) payload.requests = rooms.listRequests(room);
      return sendJson(res, 200, payload);
    }

    // Everything below is owner-only.
    // Returns true if it already sent an error response, so callers must
    // stop. (Returning sendJson's result here would be `undefined` either
    // way, which silently lets a refused request carry on and take effect.)
    const refuseUnlessOwner = () => {
      if (!settings) {
        sendJson(res, 404, { error: 'Room not found.' });
        return true;
      }
      if (settings.ownerId !== user.id) {
        sendJson(res, 403, { error: 'Only the room owner can do that.' });
        return true;
      }
      return false;
    };

    if (action === 'settings' && req.method === 'POST') {
      if (refuseUnlessOwner()) return;
      let body;
      try {
        body = await readJson(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      for (const key of ['locked', 'chatDisabled']) {
        if (key in body && typeof body[key] !== 'boolean') {
          return sendJson(res, 400, { error: `${key} must be true or false.` });
        }
      }
      if ('name' in body || 'joinRole' in body) {
        if (settings.kind !== 'project') return sendJson(res, 400, { error: 'Only projects have those settings.' });
        if ('name' in body && (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > PROJECT_NAME_MAX)) {
          return sendJson(res, 400, { error: `name must be 1 to ${PROJECT_NAME_MAX} characters.` });
        }
        if ('joinRole' in body && body.joinRole !== 'editor' && body.joinRole !== 'viewer') {
          return sendJson(res, 400, { error: 'joinRole must be "editor" or "viewer".' });
        }
      }
      await rooms.setFlags(room, body);
      const payload = statePayload(settings, user.id);
      payload.requests = rooms.listRequests(room);
      return sendJson(res, 200, payload);
    }

    if (decision && req.method === 'POST') {
      if (refuseUnlessOwner()) return;
      if (!ROOM_RE.test(targetId)) return sendJson(res, 400, { error: 'Invalid user.' });
      if (decision === 'admit') {
        if (!(await rooms.admit(room, targetId))) return sendJson(res, 404, { error: 'No such pending request.' });
        if (settings.kind === 'project') await index.add(targetId, room);
        return sendJson(res, 200, { ok: true });
      }
      if (!rooms.deny(room, targetId)) return sendJson(res, 404, { error: 'No such pending request.' });
      return sendJson(res, 200, { ok: true });
    }

    // Project roles: change someone's role, remove them (and block them from coming
    // back), or let a removed person back in.
    if (memberAction && req.method === 'POST') {
      if (refuseUnlessOwner()) return;
      if (settings.kind !== 'project') return sendJson(res, 400, { error: 'Only projects have members with roles.' });
      if (!ROOM_RE.test(memberId)) return sendJson(res, 400, { error: 'Invalid user.' });
      let ok;
      if (memberAction === 'role') {
        let body;
        try {
          body = await readJson(req);
        } catch {
          return sendJson(res, 400, { error: 'Invalid request body.' });
        }
        if (body.role !== 'editor' && body.role !== 'viewer') {
          return sendJson(res, 400, { error: 'role must be "editor" or "viewer".' });
        }
        ok = await rooms.setRole(room, memberId, body.role);
      } else if (memberAction === 'remove') {
        ok = await rooms.removeMember(room, memberId);
        if (ok) {
          await index.remove(memberId, room);
          closeUser(room, memberId);
        }
      } else {
        ok = await rooms.unblock(room, memberId);
      }
      if (!ok) return sendJson(res, 404, { error: 'No such member.' });
      const payload = statePayload(settings, user.id);
      payload.requests = rooms.listRequests(room);
      return sendJson(res, 200, payload);
    }

    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    // An async handler that throws would otherwise be an unhandled
    // rejection, which takes the whole server down.
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);

      // Lets the client know whether to show the AI helper at all.
      if (req.method === 'GET' && url.pathname === '/ai/status') {
        const authed = await getUser(bearerToken(req, url));
        if (!authed) return sendJson(res, 401, { error: 'Sign in required.' });
        return sendJson(res, 200, ai.status());
      }

      // The projects this account belongs to, for the lobby's "Your projects" list.
      if (url.pathname === '/projects') {
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed.' });
        const me = await getUser(bearerToken(req, url));
        if (!me) return sendJson(res, 401, { error: 'Sign in required.' });
        const projects = [];
        for (const code of await index.list(me.id)) {
          const s = await rooms.getSettings(code);
          if (!s || s.kind !== 'project') continue;
          if (s.ownerId !== me.id && !s.members.includes(me.id)) continue;
          projects.push({ room: code, name: s.name, role: roleOf(s, me.id), memberCount: 1 + s.members.length });
        }
        return sendJson(res, 200, { projects });
      }

      if (url.pathname === '/rooms' || url.pathname.startsWith('/rooms/')) {
        return await handleRooms(req, res, url);
      }

      // Lets the lobby distinguish "join an existing room" from "this code
      // doesn't exist yet" instead of silently creating an empty room on typo.
      if (req.method === 'GET' && url.pathname === '/room-exists') {
        const room = (url.searchParams.get('room') || '').trim();
        if (!room) return sendJson(res, 400, { error: 'Missing room parameter.' });
        // A freshly created room has an owner on record but no content yet.
        if (await rooms.getSettings(room)) return sendJson(res, 200, { exists: true });
        return sendJson(res, 200, { exists: await roomHasContent(room) });
      }

      // Lets voice fall back to a TURN relay when a direct peer-to-peer
      // connection fails (restrictive/corporate NATs). Gated behind the
      // same sign-in check as the WebSocket connection -- minting a
      // credential isn't free on Metered's end, so this shouldn't be open
      // to anonymous traffic.
      if (req.method === 'GET' && url.pathname === '/turn-credentials') {
        const authed = await getUser(url.searchParams.get('token'));
        if (!authed) return sendJson(res, 401, { error: 'Sign in required.' });
        const iceServers = await getTurnIceServers({
          domain: meteredDomain,
          secretKey: meteredSecretKey,
          fetchImpl
        });
        if (!iceServers) return sendJson(res, 503, { error: 'TURN is not configured on this server.' });
        return sendJson(res, 200, { iceServers });
      }

      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('Collab code server is running.\n');
    } catch {
      if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong.' });
      else res.end();
    }
  });

  // noServer + a manual 'upgrade' handler (instead of just `new
  // WebSocket.Server({ server })`) is what lets us reject the connection
  // BEFORE the Yjs sync handshake ever starts, rather than accepting it
  // and closing it a moment later.
  const wss = new WebSocket.Server({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const user = await getUser(url.searchParams.get('token'));
      if (!user) return rejectUpgrade(socket, 401, 'Unauthorized');

      const parsed = parseDocName((req.url || '').slice(1).split('?')[0]);
      if (!parsed) return rejectUpgrade(socket, 400, 'Bad Request');

      const settings = await rooms.getSettings(parsed.room);
      if (decideAccess(settings, user.id) !== 'allowed') return rejectUpgrade(socket, 403, 'Forbidden');
      // Connected directly while the room was open: count them as a member
      // so locking the room later doesn't lock them out.
      if (settings) await recordMember(parsed.room, settings, user.id, { email: user.email });

      // Hold the connection at the door until the room's saved contents are
      // in memory, so the first thing a client is synced is the real room.
      await loaded.get(getYDoc((req.url || '').slice(1).split('?')[0]));
      if (socket.destroyed) return; // they gave up while we were loading

      wss.handleUpgrade(req, socket, head, (ws) => {
        if (settings && settings.kind === 'project') trackSocket(parsed.room, user.id, ws);
        if (settings && (parsed.isChat || settings.kind === 'project')) guardWrites(ws, settings, user.id, parsed.isChat);
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (conn, req) => {
    // req.url looks like "/my-room-name?token=..." — the room-name part
    // becomes the Yjs doc name; y-websocket ignores the query string.
    setupWSConnection(conn, req);
  });

  return { server, ldb, rooms };
}

module.exports = { createApp };
