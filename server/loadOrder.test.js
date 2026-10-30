// A room's saved contents must be loaded BEFORE the first client is synced.
// y-websocket starts loading when a room is first opened but does not wait for
// it, so with a slow database (a hosted one, over the network) the first person
// back after a restart saw an EMPTY project, created a fresh starter file, and
// that could overwrite the real one. These tests use a deliberately slow store.
const test = require('node:test');
const assert = require('node:assert');
const Y = require('yjs');
const { LeveldbPersistence } = require('y-leveldb');
const { docs } = require('y-websocket/bin/utils');
const { withApp, api, connectDoc, waitFor, sleep, tmpDir } = require('./testUtils');

// What the client does once synced if the project has no files (see projectFiles.js).
function ensureProject(ydoc) {
  const files = ydoc.getMap('files');
  if (files.size > 0) return;
  ydoc.transact(() => {
    const f = new Y.Map();
    f.set('name', 'main.js');
    f.set('createdAt', 0);
    f.set('text', new Y.Text('console.log("Hello, world!");\n'));
    files.set('main', f);
  });
}

// LevelDB, but loading a room takes `delayMs`, like a database across a network.
function slowStore(dir, delayMs) {
  const real = new LeveldbPersistence(dir);
  return {
    getYDoc: async (n) => {
      await sleep(delayMs);
      return real.getYDoc(n);
    },
    storeUpdate: (n, u) => real.storeUpdate(n, u),
    getAllDocNames: () => real.getAllDocNames(),
    getMeta: (n, k) => real.getMeta(n, k),
    setMeta: (n, k, v) => real.setMeta(n, k, v),
    delMeta: (n, k) => real.delMeta(n, k),
    destroy: () => real.destroy()
  };
}

async function seedRoom(dbDir, code) {
  let room;
  await withApp({ dbDir }, async ({ port }) => {
    room = (await api(port, 'POST', '/rooms', 'tok-owner')).body.room;
    const c = await connectDoc(port, room, 'tok-owner');
    const file = new Y.Map();
    file.set('name', 'main.js');
    file.set('createdAt', 0);
    file.set('text', new Y.Text(code));
    c.doc.getMap('files').set('main', file);
    await sleep(300);
    c.close();
  });
  assert.ok(await waitFor(() => !docs.has(room), 8000), 'room should be dropped from server memory');
  return room;
}

test('the first client to connect after a restart is synced the saved room, not an empty one', async () => {
  const dbDir = tmpDir();
  const room = await seedRoom(dbDir, 'MY PRECIOUS CODE');
  await withApp({ persistence: slowStore(dbDir, 250) }, async ({ port }) => {
    const c = await connectDoc(port, room, 'tok-owner'); // resolves at the first sync
    try {
      assert.strictEqual(c.doc.getMap('files').size, 1, 'the saved project must already be there at first sync');
      assert.strictEqual(c.doc.getMap('files').get('main').get('text').toString(), 'MY PRECIOUS CODE');
    } finally {
      c.close();
    }
    assert.ok(await waitFor(() => !docs.has(room), 8000));
  });
});

test('so the starter file is never created over an existing project (run several times: it used to be luck)', async () => {
  const dbDir = tmpDir();
  const room = await seedRoom(dbDir, 'MY PRECIOUS CODE');
  for (let i = 0; i < 6; i++) {
    await withApp({ persistence: slowStore(dbDir, 120) }, async ({ port }) => {
      const c = await connectDoc(port, room, 'tok-owner');
      try {
        ensureProject(c.doc); // what the client does as soon as it is synced
        await sleep(400);
        assert.strictEqual(
          c.doc.getMap('files').get('main').get('text').toString(),
          'MY PRECIOUS CODE',
          `attempt ${i + 1}: the project was overwritten`
        );
      } finally {
        c.close();
      }
      assert.ok(await waitFor(() => !docs.has(room), 8000));
    });
  }
});

test('the chat document is loaded before sync as well', async () => {
  const dbDir = tmpDir();
  let room;
  await withApp({ dbDir }, async ({ port }) => {
    room = (await api(port, 'POST', '/rooms', 'tok-owner')).body.room;
    const c = await connectDoc(port, `${room}~chat`, 'tok-owner');
    c.chat.push([{ id: '1', name: 'Owner', text: 'earlier message' }]);
    await sleep(300);
    c.close();
  });
  assert.ok(await waitFor(() => !docs.has(`${room}~chat`), 8000));
  await withApp({ persistence: slowStore(dbDir, 250) }, async ({ port }) => {
    const c = await connectDoc(port, `${room}~chat`, 'tok-owner');
    try {
      assert.strictEqual(c.chat.length, 1);
    } finally {
      c.close();
    }
    assert.ok(await waitFor(() => !docs.has(`${room}~chat`), 8000));
  });
});

test('a failed load does not leave people stuck at the door', async () => {
  const dbDir = tmpDir();
  const room = await seedRoom(dbDir, 'code');
  const broken = slowStore(dbDir, 10);
  broken.getYDoc = async () => {
    throw new Error('database down');
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    await withApp({ persistence: broken }, async ({ port }) => {
      const c = await connectDoc(port, room, 'tok-owner'); // connects, with an empty view, rather than hanging
      c.close();
    });
  } finally {
    console.error = quiet;
  }
});
