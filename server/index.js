const http = require('http');
const WebSocket = require('ws');
const Y = require('yjs');
const { setupWSConnection, setPersistence } = require('y-websocket/bin/utils');
const { LeveldbPersistence } = require('y-leveldb');

const PORT = process.env.PORT || 1234;
const DB_DIR = process.env.DB_DIR || './rooms-db';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

// ---------- persistence (unchanged from before) ----------
const ldb = new LeveldbPersistence(DB_DIR);

setPersistence({
  bindState: async (docName, ydoc) => {
    const persistedState = await ldb.getYDoc(docName);
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(persistedState));
    ydoc.on('update', (update) => {
      ldb.storeUpdate(docName, update);
    });
  },
  writeState: async () => {}
});

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

// ---------- auth ----------
// Verifies a Supabase access token by asking Supabase itself who it
// belongs to. Using the anon key here (not the service_role key) is
// deliberate -- this only ever needs to answer "is this token valid and
// is the email confirmed?", never anything more privileged.
async function verifyToken(token) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !token) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY
      }
    });
    if (!res.ok) return false;
    const user = await res.json();
    return Boolean(user && user.email_confirmed_at);
  } catch {
    return false;
  }
}

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const url = new URL(req.url, `http://${req.headers.host}`);

  // Lets the lobby distinguish "join an existing room" from "this code
  // doesn't exist yet" instead of silently creating an empty room on typo.
  if (req.method === 'GET' && url.pathname === '/room-exists') {
    const room = (url.searchParams.get('room') || '').trim();
    if (!room) return sendJson(res, 400, { error: 'Missing room parameter.' });
    try {
      const names = await ldb.getAllDocNames();
      return sendJson(res, 200, { exists: names.includes(room) });
    } catch (err) {
      return sendJson(res, 500, { error: 'Could not check room.' });
    }
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Collab code server is running.\n');
});

// ---------- WebSocket, gated behind a verified Supabase session ----------
// noServer + a manual 'upgrade' handler (instead of just `new
// WebSocket.Server({ server })`) is what lets us reject the connection
// BEFORE the Yjs sync handshake ever starts, rather than accepting it
// and closing it a moment later.
const wss = new WebSocket.Server({ noServer: true });

server.on('upgrade', async (req, socket, head) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const token = url.searchParams.get('token');
    const ok = await verifyToken(token);
    if (!ok) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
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

server.listen(PORT, () => {
  console.log(`Collab server listening on ws://localhost:${PORT}`);
  console.log(
    SUPABASE_URL ? 'Auth verification enabled via Supabase.' : 'WARNING: SUPABASE_URL not set — connections are unauthenticated.'
  );
});
