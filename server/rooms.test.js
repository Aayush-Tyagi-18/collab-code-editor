const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { createApp } = require('./app');
const { withApp, api, tryConnect, connectDoc, waitFor, sleep, fakeSupabase, tmpDir } = require('./testUtils');

async function createRoom(port, token = 'tok-owner') {
  const res = await api(port, 'POST', '/rooms', token);
  assert.strictEqual(res.status, 201);
  return res.body.room;
}
const join = (port, room, token, name = 'Guest') =>
  api(port, 'POST', `/rooms/${room}/join`, token, { name });
const setSettings = (port, room, body, token = 'tok-owner') =>
  api(port, 'POST', `/rooms/${room}/settings`, token, body);

// ---------- creating rooms ----------

test('creating a room requires a signed-in account', async () => {
  await withApp({}, async ({ port }) => {
    assert.strictEqual((await api(port, 'POST', '/rooms')).status, 401);
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-nobody')).status, 401);
  });
});

test('a created room gets a short code from the readable alphabet, and exists immediately', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    assert.match(room, /^[abcdefghijkmnpqrstuvwxyz23456789]{6}$/);
    const exists = await (await fetch(`http://localhost:${port}/room-exists?room=${room}`)).json();
    assert.strictEqual(exists.exists, true); // even though nothing has been typed yet
  });
});

test('room creation is rate limited per account', async () => {
  await withApp({ roomCreateLimit: { limit: 2, windowMs: 60000 } }, async ({ port }) => {
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner')).status, 201);
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner')).status, 201);
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner')).status, 429);
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-alice')).status, 201); // someone else is unaffected
  });
});

// ---------- joining ----------

test('joining a code that is not a room reports not-found', async () => {
  await withApp({}, async ({ port }) => {
    assert.strictEqual((await join(port, 'zzzzzz', 'tok-alice')).body.status, 'not-found');
  });
});

test('joining requires a signed-in account and a valid code', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/join`, null, {})).status, 401);
    assert.strictEqual((await join(port, 'bad.code', 'tok-alice')).status, 400);
  });
});

test('an unlocked room lets anyone verified straight in', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    assert.strictEqual((await join(port, room, 'tok-owner')).body.status, 'allowed');
    assert.strictEqual((await join(port, room, 'tok-alice')).body.status, 'allowed');
  });
});

test('a room from before ownership existed stays open and shows no host controls', async () => {
  await withApp({}, async ({ port }) => {
    const legacy = await connectDoc(port, 'oldroom', 'tok-alice'); // no owner on record
    legacy.doc.getText('code').insert(0, 'hello');
    await waitFor(() => false, 300);
    legacy.close();
    assert.strictEqual((await join(port, 'oldroom', 'tok-bob')).body.status, 'allowed');
    const state = await api(port, 'GET', '/rooms/oldroom/state', 'tok-bob');
    assert.strictEqual(state.body.legacy, true);
    assert.strictEqual(state.body.isOwner, false);
  });
});

// ---------- the lock, and seeing who wants in ----------

test('locking: a newcomer waits, the owner sees them, and admitting lets them in', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await setSettings(port, room, { locked: true });

    assert.strictEqual((await join(port, room, 'tok-alice', 'Alice')).body.status, 'pending');
    assert.strictEqual((await api(port, 'GET', `/rooms/${room}/access`, 'tok-alice')).body.status, 'pending');

    const seen = (await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body.requests;
    assert.strictEqual(seen.length, 1);
    assert.strictEqual(seen[0].userId, 'u-alice');
    assert.strictEqual(seen[0].name, 'Alice');
    assert.strictEqual(seen[0].email, 'alice@example.com'); // verified, so a stranger can't pass as someone else

    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/requests/u-alice/admit`, 'tok-owner')).status, 200);
    assert.strictEqual((await api(port, 'GET', `/rooms/${room}/access`, 'tok-alice')).body.status, 'allowed');
    assert.strictEqual(await tryConnect(port, room, 'tok-alice'), 'open');
    assert.deepStrictEqual((await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body.requests, []);
  });
});

test('denying: the person is told no, stays out, and cannot just knock again', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await setSettings(port, room, { locked: true });
    await join(port, room, 'tok-bob', 'Bob');
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/requests/u-bob/deny`, 'tok-owner')).status, 200);

    assert.strictEqual((await api(port, 'GET', `/rooms/${room}/access`, 'tok-bob')).body.status, 'denied');
    assert.strictEqual((await join(port, room, 'tok-bob', 'Bob')).body.status, 'denied');
    assert.strictEqual(await tryConnect(port, room, 'tok-bob'), 403);
    assert.deepStrictEqual((await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body.requests, []);
  });
});

test('people who were already in can still get back in after the room is locked', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await join(port, room, 'tok-carol'); // joined while it was open
    await setSettings(port, room, { locked: true });
    assert.strictEqual((await join(port, room, 'tok-carol')).body.status, 'allowed');
    assert.strictEqual(await tryConnect(port, room, 'tok-carol'), 'open');
  });
});

test('someone who connected directly while open also counts as already in', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    assert.strictEqual(await tryConnect(port, room, 'tok-dave'), 'open'); // never called /join
    await setSettings(port, room, { locked: true });
    assert.strictEqual((await join(port, room, 'tok-dave')).body.status, 'allowed');
  });
});

test('the owner can always get back into their own locked room', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await setSettings(port, room, { locked: true });
    assert.strictEqual((await join(port, room, 'tok-owner')).body.status, 'allowed');
    assert.strictEqual(await tryConnect(port, room, 'tok-owner'), 'open');
  });
});

test('a locked room refuses the websocket door to non-members, for the document and for chat', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await setSettings(port, room, { locked: true });
    assert.strictEqual(await tryConnect(port, room, 'tok-alice'), 403);
    assert.strictEqual(await tryConnect(port, `${room}~chat`, 'tok-alice'), 403);
    assert.strictEqual(await tryConnect(port, room, 'tok-owner'), 'open');
    assert.strictEqual(await tryConnect(port, `${room}~chat`, 'tok-owner'), 'open');
  });
});

test('locking does not throw out people who are already connected', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    const ws = new WebSocket(`ws://localhost:${port}/${room}?token=tok-alice`);
    await new Promise((resolve) => ws.on('open', resolve));
    await setSettings(port, room, { locked: true });
    await sleep(300);
    assert.strictEqual(ws.readyState, WebSocket.OPEN);
    ws.terminate();
  });
});

test('unlocking lets newcomers straight in again', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await setSettings(port, room, { locked: true });
    assert.strictEqual((await join(port, room, 'tok-alice')).body.status, 'pending');
    await setSettings(port, room, { locked: false });
    assert.strictEqual((await join(port, room, 'tok-alice')).body.status, 'allowed');
  });
});

test('a document name the server does not recognise is refused', async () => {
  await withApp({}, async ({ port }) => {
    assert.strictEqual(await tryConnect(port, 'bad.name', 'tok-alice'), 400);
  });
});

// ---------- only the owner may moderate ----------

test('only the owner can change settings or answer requests', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await join(port, room, 'tok-alice');
    await setSettings(port, room, { locked: true });
    await join(port, room, 'tok-bob', 'Bob');

    assert.strictEqual((await setSettings(port, room, { locked: false }, 'tok-alice')).status, 403);
    assert.strictEqual((await setSettings(port, room, { chatDisabled: true }, 'tok-bob')).status, 403);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/requests/u-bob/admit`, 'tok-alice')).status, 403);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/requests/u-bob/deny`, 'tok-alice')).status, 403);

    // ...and none of those attempts did anything
    const state = (await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body;
    assert.strictEqual(state.locked, true);
    assert.strictEqual(state.chatDisabled, false);
    assert.strictEqual(state.requests.length, 1);
  });
});

test('moderation endpoints require sign-in', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/settings`, null, { locked: true })).status, 401);
    assert.strictEqual((await api(port, 'GET', `/rooms/${room}/state`, null)).status, 401);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/requests/u-x/admit`, null)).status, 401);
  });
});

test('settings reject values that are not true/false', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    assert.strictEqual((await setSettings(port, room, { locked: 'yes' })).status, 400);
    assert.strictEqual((await setSettings(port, room, { chatDisabled: 1 })).status, 400);
  });
});

test('admitting or denying someone who is not waiting is a 404', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/requests/u-ghost/admit`, 'tok-owner')).status, 404);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/requests/u-ghost/deny`, 'tok-owner')).status, 404);
  });
});

test('room state: guests see the flags only; the owner also sees the waiting list', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await join(port, room, 'tok-alice');
    await setSettings(port, room, { chatDisabled: true });

    const guest = (await api(port, 'GET', `/rooms/${room}/state`, 'tok-alice')).body;
    assert.deepStrictEqual(guest, { legacy: false, isOwner: false, locked: false, chatDisabled: true, kind: 'code' });

    const owner = (await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body;
    assert.strictEqual(owner.isOwner, true);
    assert.deepStrictEqual(owner.requests, []);
  });
});

test('someone outside a locked room cannot read its state', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await setSettings(port, room, { locked: true });
    assert.strictEqual((await api(port, 'GET', `/rooms/${room}/state`, 'tok-alice')).status, 403);
  });
});

test('a new room starts with chat on and the door open', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    const s = (await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body;
    assert.strictEqual(s.locked, false);
    assert.strictEqual(s.chatDisabled, false);
  });
});

test('ownership and settings survive a server restart', async () => {
  const dbDir = tmpDir();
  let room;
  await withApp({ dbDir }, async ({ port }) => {
    room = await createRoom(port);
    await join(port, room, 'tok-carol');
    await setSettings(port, room, { locked: true, chatDisabled: true });
  });
  await withApp({ dbDir }, async ({ port }) => {
    const owner = (await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body;
    assert.strictEqual(owner.isOwner, true);
    assert.strictEqual(owner.locked, true);
    assert.strictEqual(owner.chatDisabled, true);
    assert.strictEqual((await join(port, room, 'tok-carol')).body.status, 'allowed'); // still a member
    assert.strictEqual((await join(port, room, 'tok-alice')).body.status, 'pending'); // still locked
  });
});

// ---------- turning chat off ----------

test('while chat is off the server drops writes from guests, never from the owner, and it resyncs when turned back on', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await join(port, room, 'tok-alice');
    const owner = await connectDoc(port, `${room}~chat`, 'tok-owner');
    const alice = await connectDoc(port, `${room}~chat`, 'tok-alice');
    try {
      // baseline: chat works
      alice.chat.push(['hello']);
      assert.ok(await waitFor(() => owner.chat.length === 1), 'a guest message reaches the owner while chat is on');

      // turn it off on a live connection
      await setSettings(port, room, { chatDisabled: true });
      alice.chat.push(['sneaky']);
      await sleep(500);
      assert.strictEqual(owner.chat.length, 1, 'the guest\'s message must never arrive while chat is off');

      // the owner is exempt
      owner.chat.push(['host announcement']);
      assert.ok(await waitFor(() => alice.chat.toArray().includes('host announcement')));
      assert.deepStrictEqual(owner.chat.toArray(), ['hello', 'host announcement']);

      // turn it back on; reconnecting resyncs what the guest had written meanwhile
      await setSettings(port, room, { chatDisabled: false });
      alice.provider.disconnect();
      alice.provider.connect();
      assert.ok(
        await waitFor(() => owner.chat.toArray().includes('sneaky')),
        'after chat is re-enabled and the guest reconnects, their message syncs'
      );
    } finally {
      owner.close();
      alice.close();
    }
  });
});

test('chat being off does not affect the code document', async () => {
  await withApp({}, async ({ port }) => {
    const room = await createRoom(port);
    await join(port, room, 'tok-alice');
    await setSettings(port, room, { chatDisabled: true });
    const owner = await connectDoc(port, room, 'tok-owner');
    const alice = await connectDoc(port, room, 'tok-alice');
    try {
      alice.doc.getText('code').insert(0, 'print(1)');
      assert.ok(await waitFor(() => owner.doc.getText('code').toString() === 'print(1)'));
    } finally {
      owner.close();
      alice.close();
    }
  });
});

test('a server error in a handler returns 500 instead of crashing the server', async () => {
  const app = createApp({
    dbDir: tmpDir(),
    supabaseUrl: 'https://fake',
    supabaseAnonKey: 'anon',
    fetchImpl: fakeSupabase()
  });
  const original = app.rooms.getSettings;
  app.rooms.getSettings = async () => {
    throw new Error('boom');
  };
  await new Promise((r) => app.server.listen(0, r));
  const port = app.server.address().port;
  try {
    assert.strictEqual((await api(port, 'GET', '/rooms/abc123/state', 'tok-owner')).status, 500);
    // and it is still alive afterwards
    app.rooms.getSettings = original;
    assert.strictEqual((await fetch(`http://localhost:${port}/`)).status, 200);
  } finally {
    await new Promise((r) => app.server.close(r));
    await app.ldb.destroy();
  }
});

// ---------- room kinds: coding rooms and study rooms ----------

test('a room is a coding room unless the creator asks for a study room', async () => {
  await withApp({}, async ({ port }) => {
    const plain = await createRoom(port);
    assert.strictEqual((await api(port, 'GET', `/rooms/${plain}/state`, 'tok-owner')).body.kind, 'code');

    const code = (await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'code' })).body.room;
    assert.strictEqual((await api(port, 'GET', `/rooms/${code}/state`, 'tok-owner')).body.kind, 'code');

    const study = (await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'study' })).body.room;
    assert.strictEqual((await api(port, 'GET', `/rooms/${study}/state`, 'tok-owner')).body.kind, 'study');
  });
});

test('an unknown kind is refused and no room is made', async () => {
  await withApp({}, async ({ port }) => {
    for (const kind of ['nope', 'STUDY', 5, null, ['study']]) {
      assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner', { kind })).status, 400, String(kind));
    }
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner', null)).status, 400);
  });
});

test('joining tells the person what kind of room it is, so they land in the right one', async () => {
  await withApp({}, async ({ port }) => {
    const study = (await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'study' })).body.room;
    const code = await createRoom(port);
    assert.deepStrictEqual((await join(port, study, 'tok-alice')).body, { status: 'allowed', kind: 'study' });
    assert.deepStrictEqual((await join(port, code, 'tok-alice')).body, { status: 'allowed', kind: 'code' });
    assert.deepStrictEqual((await api(port, 'GET', `/rooms/${study}/access`, 'tok-alice')).body, { status: 'allowed', kind: 'study' });
  });
});

test('a locked study room still makes a newcomer wait, then reports the kind once they are admitted', async () => {
  await withApp({}, async ({ port }) => {
    const room = (await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'study' })).body.room;
    await setSettings(port, room, { locked: true });
    assert.strictEqual((await join(port, room, 'tok-bob', 'Bob')).body.status, 'pending');
    await api(port, 'POST', `/rooms/${room}/requests/u-bob/admit`, 'tok-owner');
    assert.deepStrictEqual((await api(port, 'GET', `/rooms/${room}/access`, 'tok-bob')).body, { status: 'allowed', kind: 'study' });
  });
});

test('a room from before ownership existed is a coding room', async () => {
  await withApp({}, async ({ port }) => {
    const legacy = await connectDoc(port, 'oldroom', 'tok-alice');
    legacy.doc.getText('code').insert(0, 'hello');
    await waitFor(() => false, 300);
    legacy.close();
    assert.strictEqual((await api(port, 'GET', '/rooms/oldroom/state', 'tok-bob')).body.kind, 'code');
  });
});

test('the kind survives a server restart', async () => {
  const dbDir = tmpDir();
  let room;
  await withApp({ dbDir }, async ({ port }) => {
    room = (await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'study' })).body.room;
  });
  await withApp({ dbDir }, async ({ port }) => {
    assert.strictEqual((await api(port, 'GET', `/rooms/${room}/state`, 'tok-owner')).body.kind, 'study');
  });
});
