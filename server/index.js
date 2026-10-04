const http = require('http');
const WebSocket = require('ws');
const Y = require('yjs');
const { setupWSConnection, setPersistence } = require('y-websocket/bin/utils');
const { LeveldbPersistence } = require('y-leveldb');

const PORT = process.env.PORT || 1234;
const DB_DIR = process.env.DB_DIR || './rooms-db';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';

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

// ---------- HTTP + WebSocket ----------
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

const wss = new WebSocket.Server({ server });

wss.on('connection', (conn, req) => {
  // req.url looks like "/my-room-name" — that becomes the Yjs doc name.
  setupWSConnection(conn, req);
});

server.listen(PORT, () => {
  console.log(`Collab server listening on ws://localhost:${PORT}`);
});
