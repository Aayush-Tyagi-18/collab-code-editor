// Shared helpers for the integration tests (not itself a test file).
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const Y = require('yjs');
const { WebsocketProvider } = require('y-websocket');
const { createApp } = require('./app');

// Fake Supabase: each token maps to a confirmed account with a distinct id.
const USERS = {
  'tok-owner': { id: 'u-owner', email: 'owner@example.com' },
  'tok-alice': { id: 'u-alice', email: 'alice@example.com' },
  'tok-bob': { id: 'u-bob', email: 'bob@example.com' },
  'tok-carol': { id: 'u-carol', email: 'carol@example.com' },
  'tok-dave': { id: 'u-dave', email: 'dave@example.com' }
};

function fakeSupabase(users = USERS) {
  return async (url, opts = {}) => {
    const token = String((opts.headers && opts.headers.Authorization) || '').replace('Bearer ', '');
    const user = users[token];
    if (!user) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => ({ ...user, email_confirmed_at: '2026-01-01T00:00:00Z' }) };
  };
}

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'collab-rooms-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(predicate, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await sleep(25);
  }
  return false;
}

// Boots a real server on an ephemeral port against a fake Supabase.
async function withApp(opts, fn) {
  const app = createApp({
    dbDir: opts.dbDir || tmpDir(),
    supabaseUrl: 'https://fake',
    supabaseAnonKey: 'anon',
    fetchImpl: fakeSupabase(),
    ...opts
  });
  // If a test fails while a client is still connected, server.close() would
  // wait on that socket forever; force-closing makes failures report cleanly.
  const sockets = new Set();
  app.server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise((resolve) => app.server.listen(0, resolve));
  const port = app.server.address().port;
  try {
    await fn({ port, ...app });
  } finally {
    sockets.forEach((s) => s.destroy());
    await new Promise((resolve) => app.server.close(resolve));
    await app.ldb.destroy();
  }
}

async function api(port, method, pathname, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`http://localhost:${port}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

// Opens a raw websocket and reports 'open' or the HTTP status that refused it.
function tryConnect(port, docName, token) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${port}/${docName}?token=${token}`);
    ws.on('open', () => {
      ws.terminate();
      resolve('open');
    });
    ws.on('unexpected-response', (req, res) => {
      res.destroy();
      ws.terminate();
      resolve(res.statusCode);
    });
    ws.on('error', () => {});
    setTimeout(() => resolve('timeout'), 3000).unref();
  });
}

// A real Yjs client. disableBc is REQUIRED here: with BroadcastChannel on,
// two clients in this same process would sync with each other directly and
// bypass the server, which would make any "the server blocked it" test pass
// for the wrong reason.
async function connectDoc(port, docName, token) {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`ws://localhost:${port}`, docName, doc, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
    params: { token }
  });
  await new Promise((resolve) => provider.once('sync', resolve));
  return {
    doc,
    provider,
    chat: doc.getArray('chat'),
    close() {
      provider.destroy();
      provider.awareness.destroy(); // destroy() alone leaves awareness' 3s timer running
    }
  };
}

module.exports = { USERS, fakeSupabase, tmpDir, sleep, waitFor, withApp, api, tryConnect, connectDoc };
