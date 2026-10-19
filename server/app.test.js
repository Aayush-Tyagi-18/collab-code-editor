const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const Y = require('yjs');
const { WebsocketProvider } = require('y-websocket');
const { createApp } = require('./app');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'collab-test-'));
}

// Spins up a real server on an OS-assigned port, runs fn against it, then
// tears it down -- so tests never collide with each other or anything
// already running on a fixed port.
async function withServer(opts, fn) {
  const { server, ldb } = createApp({ dbDir: tmpDir(), ...opts });

  // If a test fails while a client is still connected (e.g. a connection
  // that should have been rejected wasn't), server.close() would wait on
  // that socket forever and the whole file would hang instead of
  // reporting which assertion failed. Force-closing makes failures clean.
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  try {
    await fn(port);
  } finally {
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => server.close(resolve));
    // LevelDB keeps file handles open until explicitly closed -- without
    // this, Node's test runner hangs after the last test finishes.
    await ldb.destroy();
  }
}

// Polls /room-exists until it reports true or the timeout elapses, instead
// of a fixed sleep -- the write has to round-trip client -> server -> disk,
// and a flat delay is either too slow (flaky) or wastefully long.
async function waitForRoomToExist(port, room, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`http://localhost:${port}/room-exists?room=${room}`);
    const data = await res.json();
    if (data.exists) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

const confirmedFetch = async () => ({
  ok: true,
  json: async () => ({ id: 'u-test', email: 'test@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' })
});
const rejectingFetch = async () => ({ ok: false, json: async () => ({}) });

test('GET / responds that the server is running', async () => {
  await withServer({}, async (port) => {
    const res = await fetch(`http://localhost:${port}/`);
    assert.strictEqual(res.status, 200);
    assert.match(await res.text(), /running/);
  });
});

test('/room-exists returns false for a room nothing ever touched', async () => {
  await withServer({}, async (port) => {
    const res = await fetch(`http://localhost:${port}/room-exists?room=never-seen`);
    const data = await res.json();
    assert.strictEqual(data.exists, false);
  });
});

test('/room-exists requires a room parameter', async () => {
  await withServer({}, async (port) => {
    const res = await fetch(`http://localhost:${port}/room-exists`);
    assert.strictEqual(res.status, 400);
  });
});

test('a websocket connection without a token is rejected with 401', async () => {
  await withServer(
    { supabaseUrl: 'https://fake', supabaseAnonKey: 'anon', fetchImpl: rejectingFetch },
    async (port) => {
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://localhost:${port}/some-room`);
        ws.on('unexpected-response', (req, res) => {
          assert.strictEqual(res.statusCode, 401);
          res.destroy(); // the response object itself holds the socket open too
          ws.terminate();
          resolve();
        });
        ws.on('open', () => {
          ws.terminate();
          reject(new Error('should not have connected'));
        });
        ws.on('error', () => {}); // the 401 itself surfaces as a connection error too; unexpected-response already asserted
        setTimeout(resolve, 2000);
      });
    }
  );
});

test('a websocket connection with an invalid token is rejected with 401', async () => {
  await withServer(
    { supabaseUrl: 'https://fake', supabaseAnonKey: 'anon', fetchImpl: rejectingFetch },
    async (port) => {
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://localhost:${port}/some-room?token=bad`);
        ws.on('unexpected-response', (req, res) => {
          assert.strictEqual(res.statusCode, 401);
          res.destroy();
          ws.terminate();
          resolve();
        });
        ws.on('open', () => {
          ws.terminate();
          reject(new Error('should not have connected'));
        });
        ws.on('error', () => {});
        setTimeout(resolve, 2000);
      });
    }
  );
});

test('a websocket connection with a valid, confirmed token is accepted', async () => {
  await withServer(
    { supabaseUrl: 'https://fake', supabaseAnonKey: 'anon', fetchImpl: confirmedFetch },
    async (port) => {
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://localhost:${port}/some-room?token=good`);
        ws.on('open', () => {
          ws.close();
          resolve();
        });
        ws.on('unexpected-response', () => reject(new Error('should have connected')));
        ws.on('error', reject);
      });
    }
  );
});

test('a room becomes "exists: true" after a real client writes to it', async () => {
  await withServer(
    { supabaseUrl: 'https://fake', supabaseAnonKey: 'anon', fetchImpl: confirmedFetch },
    async (port) => {
      const doc = new Y.Doc();
      const provider = new WebsocketProvider(`ws://localhost:${port}`, 'persisted-room', doc, {
        WebSocketPolyfill: WebSocket,
        params: { token: 'good' }
      });
      await new Promise((resolve) => provider.once('sync', resolve));
      doc.getText('code').insert(0, 'hello');

      const exists = await waitForRoomToExist(port, 'persisted-room');
      provider.destroy();
      provider.awareness.destroy(); // destroy() alone leaves awareness' 3s interval running
      assert.strictEqual(exists, true);
    }
  );
});

test('a room that was never written to still reports false even if someone briefly connected', async () => {
  await withServer(
    { supabaseUrl: 'https://fake', supabaseAnonKey: 'anon', fetchImpl: confirmedFetch },
    async (port) => {
      const doc = new Y.Doc();
      const provider = new WebsocketProvider(`ws://localhost:${port}`, 'untouched-room', doc, {
        WebSocketPolyfill: WebSocket,
        params: { token: 'good' }
      });
      await new Promise((resolve) => provider.once('sync', resolve));
      // deliberately never write anything
      provider.destroy();
      provider.awareness.destroy();

      const res = await fetch(`http://localhost:${port}/room-exists?room=untouched-room`);
      const data = await res.json();
      assert.strictEqual(data.exists, false);
    }
  );
});


test('/turn-credentials requires a valid token', async () => {
  await withServer(
    { supabaseUrl: 'https://fake', supabaseAnonKey: 'anon', fetchImpl: rejectingFetch },
    async (port) => {
      const res = await fetch(`http://localhost:${port}/turn-credentials?token=bad`);
      assert.strictEqual(res.status, 401);
    }
  );
});

test('/turn-credentials returns 503 when TURN is not configured, even with a valid token', async () => {
  await withServer(
    { supabaseUrl: 'https://fake', supabaseAnonKey: 'anon', fetchImpl: confirmedFetch },
    async (port) => {
      // no meteredDomain/meteredSecretKey passed -> getTurnIceServers short-circuits to null
      const res = await fetch(`http://localhost:${port}/turn-credentials?token=good`);
      assert.strictEqual(res.status, 503);
    }
  );
});

test('/turn-credentials returns ICE servers when configured and authorized', async () => {
  const fakeIce = [{ urls: 'stun:stun.relay.metered.ca:80' }];
  let call = 0;
  // This fetchImpl has to serve BOTH verifyToken's Supabase call AND
  // getTurnIceServers' two Metered calls, since app.js shares one
  // fetchImpl across both. Distinguish by URL.
  const mixedFetch = async (url, opts) => {
    if (String(url).includes('/auth/v1/user')) {
      return { ok: true, json: async () => ({ id: 'u-test', email: 'test@example.com', email_confirmed_at: '2026-01-01' }) };
    }
    call += 1;
    if (call === 1) return { ok: true, json: async () => ({ apiKey: 'abc' }) };
    return { ok: true, json: async () => fakeIce };
  };
  await withServer(
    {
      supabaseUrl: 'https://fake',
      supabaseAnonKey: 'anon',
      meteredDomain: 'myapp',
      meteredSecretKey: 'secret',
      fetchImpl: mixedFetch
    },
    async (port) => {
      const res = await fetch(`http://localhost:${port}/turn-credentials?token=good`);
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.deepStrictEqual(data.iceServers, fakeIce);
    }
  );
});
