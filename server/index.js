/**
 * Minimal real-time sync server for the collaborative code editor.
 *
 * Each "room" (identified by the WebSocket connection path) gets its own
 * Yjs document on the server. y-websocket's setupWSConnection handles the
 * CRDT sync protocol (diffing, merging, broadcasting) for us — we're just
 * providing the transport.
 */
const http = require('http');
const WebSocket = require('ws');
const { setupWSConnection, setPersistence } = require('y-websocket/bin/utils');
const { LeveldbPersistence } = require('y-leveldb');

const PORT = process.env.PORT || 1234;
const DB_DIR = process.env.DB_DIR || './rooms-db';

// Every update to a document is appended to a LevelDB store on disk,
// keyed by room name. On the next connection for that room, the stored
// state is loaded back into a fresh Y.Doc before syncing new clients —
// so a server restart (or the last person leaving) no longer wipes work.
const ldb = new LeveldbPersistence(DB_DIR);

setPersistence({
  bindState: async (docName, ydoc) => {
    const persistedState = await ldb.getYDoc(docName);
    const Y = require('yjs');
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(persistedState));
    ydoc.on('update', (update) => {
      ldb.storeUpdate(docName, update);
    });
  },
  writeState: async () => {
    // No extra flush needed — storeUpdate already persists incrementally.
  }
});

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Collab code server is running.\n');
});

const wss = new WebSocket.Server({ server });

wss.on('connection', (conn, req) => {
  // req.url looks like "/my-room-name" — that becomes the Yjs doc name,
  // so anyone connecting with the same room name shares the same document,
  // and (now) the same on-disk persisted state.
  setupWSConnection(conn, req);
});

server.listen(PORT, () => {
  console.log(`Collab server listening on ws://localhost:${PORT}`);
  console.log('Connect clients with a room name, e.g. ws://localhost:1234/room-42');
});
