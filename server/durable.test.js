// The real server, running on the Postgres-backed store instead of LevelDB,
// and "restarted" (a brand-new server over the same database) to prove the
// things that used to vanish on Render now survive.
const test = require('node:test');
const assert = require('node:assert');
const { PGlite } = require('@electric-sql/pglite');
const { docs } = require('y-websocket/bin/utils');
const { createPgPersistence } = require('./pgPersistence');
const { withApp, api, tryConnect, connectDoc, waitFor, sleep } = require('./testUtils');

const quiet = { error() {} };
const shared = new PGlite();
test.after(() => shared.close());

async function freshDb() {
  await shared.exec('DROP SCHEMA IF EXISTS collab CASCADE');
  return shared;
}

// Runs fn against a server using Postgres storage. Each call is a new
// server process in effect: new store, new in-memory caches.
async function onPostgres(db, fn, opts = {}) {
  const persistence = await createPgPersistence({ db, retryDelaysMs: [5, 5], deferredRetryMs: 30, log: quiet, ...opts });
  await withApp({ persistence }, (app) => fn({ ...app, persistence }));
}

const eventually = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(20);
  }
  return false;
};

// y-websocket keeps a document in memory until its last client leaves. If we
// "restarted" while it was still cached, the data would be coming from RAM,
// not the database, and the test would pass for the wrong reason.
const evicted = (name) => waitFor(() => !docs.has(name), 3000);

test('a room, its owner, lock, chat setting and members survive a restart', async () => {
  const db = await freshDb();
  let room;
  await onPostgres(db, async ({ port }) => {
    room = (await api(port, 'POST', '/rooms', 'tok-owner')).body.room;
    await api(port, 'POST', `/rooms/${room}/join`, 'tok-carol', { name: 'Carol' });
    await api(port, 'POST', `/rooms/${room}/settings`, 'tok-owner', { locked: true, chatDisabled: true });
  });
  await onPostgres(db, async ({ port }) => {
    const owner = (await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body;
    assert.strictEqual(owner.isOwner, true);
    assert.strictEqual(owner.locked, true);
    assert.strictEqual(owner.chatDisabled, true);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/join`, 'tok-carol', {})).body.status, 'allowed');
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/join`, 'tok-alice', {})).body.status, 'pending');
    assert.strictEqual(await tryConnect(port, room, 'tok-alice'), 403); // the lock is still enforced at the door
    const exists = await (await fetch(`http://localhost:${port}/room-exists?room=${room}`)).json();
    assert.strictEqual(exists.exists, true);
  });
});

test('code typed in a room is still there after a restart', async () => {
  const db = await freshDb();
  let room;
  await onPostgres(db, async ({ port, persistence }) => {
    room = (await api(port, 'POST', '/rooms', 'tok-owner')).body.room;
    const client = await connectDoc(port, room, 'tok-owner');
    client.doc.getText('code').insert(0, 'print("still here")');
    assert.ok(
      await eventually(async () => (await persistence.getYDoc(room)).getText('code').toString() === 'print("still here")'),
      'the edit should reach the database'
    );
    client.close();
    assert.ok(await evicted(room), 'document should be dropped from server memory');
  });
  await onPostgres(db, async ({ port }) => {
    const client = await connectDoc(port, room, 'tok-owner');
    try {
      assert.strictEqual(client.doc.getText('code').toString(), 'print("still here")');
    } finally {
      client.close();
    }
    assert.ok(await evicted(room));
  });
});

test('chat messages (a separate document) survive a restart too', async () => {
  const db = await freshDb();
  let room;
  await onPostgres(db, async ({ port, persistence }) => {
    room = (await api(port, 'POST', '/rooms', 'tok-owner')).body.room;
    const client = await connectDoc(port, `${room}~chat`, 'tok-owner');
    client.chat.push([{ id: '1', name: 'Owner', text: 'hello after restart' }]);
    assert.ok(
      await eventually(async () => (await persistence.getYDoc(`${room}~chat`)).getArray('chat').length === 1)
    );
    client.close();
    assert.ok(await evicted(`${room}~chat`));
  });
  await onPostgres(db, async ({ port }) => {
    const client = await connectDoc(port, `${room}~chat`, 'tok-owner');
    try {
      assert.strictEqual(client.chat.get(0).text, 'hello after restart');
    } finally {
      client.close();
    }
    assert.ok(await evicted(`${room}~chat`));
  });
});

test('a room made before ownership existed (content only, no owner) still counts as existing', async () => {
  const db = await freshDb();
  await onPostgres(db, async ({ port, persistence }) => {
    const client = await connectDoc(port, 'oldroom', 'tok-alice');
    client.doc.getText('code').insert(0, 'legacy');
    assert.ok(await eventually(async () => (await persistence.getYDoc('oldroom')).getText('code').length > 0));
    client.close();
    assert.ok(await evicted('oldroom'));
    assert.strictEqual((await api(port, 'POST', '/rooms/oldroom/join', 'tok-bob', {})).body.status, 'allowed');
    assert.strictEqual((await api(port, 'POST', '/rooms/nothere/join', 'tok-bob', {})).body.status, 'not-found');
  });
});

test('the server keeps running through a database outage, and edits made during it are saved afterwards', async () => {
  const db = await freshDb();
  const state = { down: false };
  const guard = () => {
    if (state.down) throw new Error('connection refused');
  };
  const flaky = {
    query: async (sql, params) => (guard(), db.query(sql, params)),
    transaction: async (fn) => (guard(), db.transaction(fn))
  };
  let room;
  await onPostgres(db, async ({ port }) => {
    room = (await api(port, 'POST', '/rooms', 'tok-owner')).body.room;
  });
  const persistence = await createPgPersistence({ db: flaky, retryDelaysMs: [5], deferredRetryMs: 30, log: quiet });
  await withApp({ persistence }, async ({ port }) => {
    const client = await connectDoc(port, room, 'tok-owner');
    state.down = true;
    client.doc.getText('code').insert(0, 'typed while the database was down');
    await sleep(300);
    assert.strictEqual((await fetch(`http://localhost:${port}/`)).status, 200, 'server must still be alive');
    assert.strictEqual(client.provider.wsconnected, true, 'the editing session must stay connected');
    state.down = false;
    assert.ok(
      await eventually(async () => (await db.query('SELECT count(*)::int AS n FROM collab.yjs_updates')).rows[0].n >= 1 &&
        (await createPgPersistence({ db, log: quiet }).then(async (p) => {
          const t = (await p.getYDoc(room)).getText('code').toString();
          await p.destroy();
          return t;
        })) === 'typed while the database was down'),
      'the edit should be saved once the database is back'
    );
    client.close();
    await evicted(room);
  });
});

test('requests fail cleanly (500) rather than crashing the server when the database is down', async () => {
  const db = await freshDb();
  const state = { down: false };
  const flaky = {
    query: async (sql, params) => (state.down ? Promise.reject(new Error('connection refused')) : db.query(sql, params)),
    transaction: async (fn) => (state.down ? Promise.reject(new Error('connection refused')) : db.transaction(fn))
  };
  const persistence = await createPgPersistence({ db: flaky, retryDelaysMs: [], deferredRetryMs: 30, log: quiet });
  await withApp({ persistence }, async ({ port }) => {
    state.down = true;
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner')).status, 500);
    state.down = false;
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner')).status, 201); // recovers by itself
    assert.strictEqual((await fetch(`http://localhost:${port}/`)).status, 200);
  });
});
