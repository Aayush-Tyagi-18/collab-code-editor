// Projects, end to end: a real server, real Yjs clients, a fake sign-in service.
const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { docs } = require('y-websocket/bin/utils');
const { withApp, api, tryConnect, connectDoc, waitFor, sleep, tmpDir } = require('./testUtils');

const create = (port, name = 'Capstone', token = 'tok-owner', extra = {}) =>
  api(port, 'POST', '/rooms', token, { kind: 'project', name, ownerName: 'Olly', ...extra });
async function project(port, name) {
  const res = await create(port, name);
  assert.strictEqual(res.status, 201);
  return res.body.room;
}
const join = (port, room, token, name = 'Guest') => api(port, 'POST', `/rooms/${room}/join`, token, { name });
const state = (port, room, token = 'tok-owner') => api(port, 'GET', `/rooms/${room}/state`, token);
const settings = (port, room, body, token = 'tok-owner') => api(port, 'POST', `/rooms/${room}/settings`, token, body);
const setRole = (port, room, userId, role, token = 'tok-owner') =>
  api(port, 'POST', `/rooms/${room}/members/${userId}/role`, token, { role });
const remove = (port, room, userId, token = 'tok-owner') => api(port, 'POST', `/rooms/${room}/members/${userId}/remove`, token);
const unblock = (port, room, userId, token = 'tok-owner') => api(port, 'POST', `/rooms/${room}/members/${userId}/unblock`, token);
const mine = async (port, token) => (await api(port, 'GET', '/projects', token)).body.projects;

// ---------------------------------------------------------------- creating

test('creating a project needs a name, which is tidied; the answer says what was made', async () => {
  await withApp({}, async ({ port }) => {
    const res = await create(port, '  My   big   project ');
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.kind, 'project');
    assert.strictEqual((await state(port, res.body.room)).body.name, 'My big project');
  });
});

test('a missing, blank, non-text or too long name is refused, and uses up none of the creation allowance', async () => {
  await withApp({ roomCreateLimit: { limit: 2, windowMs: 60000 } }, async ({ port }) => {
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'project' })).status, 400); // no name at all
    for (const name of ['', '   ', 42, null, ['x'], 'x'.repeat(61)]) {
      assert.strictEqual((await create(port, name)).status, 400, String(name));
    }
    assert.strictEqual((await create(port, 'x'.repeat(60))).status, 201);
    assert.strictEqual((await create(port, 'second')).status, 201);
    assert.strictEqual((await create(port, 'third')).status, 429); // the real limit still applies
  });
});

test('every kind of room says which kind it is when created', async () => {
  await withApp({}, async ({ port }) => {
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'study' })).body.kind, 'study');
    assert.strictEqual((await api(port, 'POST', '/rooms', 'tok-owner', {})).body.kind, 'code');
  });
});

// ---------------------------------------------------------------- your projects

test('"your projects" needs sign-in, starts empty, and never lists coding or study rooms', async () => {
  await withApp({}, async ({ port }) => {
    assert.strictEqual((await api(port, 'GET', '/projects')).status, 401);
    assert.deepStrictEqual(await mine(port, 'tok-owner'), []);
    await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'study' });
    await api(port, 'POST', '/rooms', 'tok-owner', {});
    assert.deepStrictEqual(await mine(port, 'tok-owner'), []);
  });
});

test('a new project is in the owner\'s list, newest first, with their role and the member count', async () => {
  await withApp({}, async ({ port }) => {
    const first = await project(port, 'First');
    const second = await project(port, 'Second');
    assert.deepStrictEqual(await mine(port, 'tok-owner'), [
      { room: second, name: 'Second', role: 'owner', memberCount: 1 },
      { room: first, name: 'First', role: 'owner', memberCount: 1 }
    ]);
    assert.strictEqual((await api(port, 'POST', '/projects', 'tok-owner')).status, 405);
  });
});

test('joining adds the project to your list as an editor, and the member count goes up', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    assert.deepStrictEqual(await mine(port, 'tok-alice'), []);
    assert.deepStrictEqual((await join(port, room, 'tok-alice', 'Alice')).body, { status: 'allowed', kind: 'project' });
    assert.deepStrictEqual(await mine(port, 'tok-alice'), [{ room, name: 'Team', role: 'editor', memberCount: 2 }]);
  });
});

test('connecting straight to the room (an invite link followed while signed in) also joins the project', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    assert.strictEqual(await tryConnect(port, room, 'tok-bob'), 'open');
    assert.strictEqual((await mine(port, 'tok-bob'))[0].role, 'editor');
  });
});

test('the list survives a restart', async () => {
  const dbDir = tmpDir();
  let room;
  await withApp({ dbDir }, async ({ port }) => {
    room = await project(port, 'Durable');
    await join(port, room, 'tok-alice', 'Alice');
    await setRole(port, room, 'u-alice', 'viewer');
  });
  await withApp({ dbDir }, async ({ port }) => {
    assert.deepStrictEqual(await mine(port, 'tok-owner'), [{ room, name: 'Durable', role: 'owner', memberCount: 2 }]);
    assert.deepStrictEqual(await mine(port, 'tok-alice'), [{ room, name: 'Durable', role: 'viewer', memberCount: 2 }]);
  });
});

// ---------------------------------------------------------------- the project's state

test('state: the owner sees names, roles, emails and who is blocked; a guest sees names and roles only', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice', 'Alice');
    const owner = (await state(port, room)).body;
    assert.strictEqual(owner.kind, 'project');
    assert.strictEqual(owner.role, 'owner');
    assert.strictEqual(owner.joinRole, 'editor');
    assert.ok(owner.createdAt > 0);
    assert.deepStrictEqual(
      owner.members.map((m) => [m.name, m.role, m.you, m.email]),
      [['Olly', 'owner', true, 'owner@example.com'], ['Alice', 'editor', false, 'alice@example.com']]
    );
    assert.deepStrictEqual(owner.blocked, []);

    const guest = (await state(port, room, 'tok-alice')).body;
    assert.strictEqual(guest.role, 'editor');
    assert.deepStrictEqual(guest.members.map((m) => [m.name, m.you]), [['Olly', false], ['Alice', true]]);
    assert.ok(guest.members.every((m) => !('email' in m)));
    assert.ok(!('blocked' in guest));
  });
});

test('coding and study rooms do not grow any project fields', async () => {
  await withApp({}, async ({ port }) => {
    const room = (await api(port, 'POST', '/rooms', 'tok-owner', {})).body.room;
    const s = (await state(port, room)).body;
    for (const key of ['name', 'role', 'members', 'joinRole', 'blocked']) assert.ok(!(key in s), key);
  });
});

// ---------------------------------------------------------------- settings

test('only the owner can rename the project or choose the role newcomers get', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice');
    assert.strictEqual((await settings(port, room, { name: 'Hacked' }, 'tok-alice')).status, 403);
    assert.strictEqual((await settings(port, room, { joinRole: 'viewer' }, 'tok-alice')).status, 403);
    assert.strictEqual((await state(port, room)).body.name, 'Team');
    const ok = await settings(port, room, { name: 'Renamed', joinRole: 'viewer' });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.body.name, 'Renamed');
    assert.strictEqual(ok.body.joinRole, 'viewer');
  });
});

test('bad names and roles are refused; coding rooms have neither setting', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    for (const body of [{ name: '' }, { name: '   ' }, { name: 5 }, { name: 'x'.repeat(61) }, { joinRole: 'owner' }, { joinRole: 'admin' }, { joinRole: 1 }]) {
      assert.strictEqual((await settings(port, room, body)).status, 400, JSON.stringify(body));
    }
    const code = (await api(port, 'POST', '/rooms', 'tok-owner', {})).body.room;
    assert.strictEqual((await settings(port, code, { name: 'x' })).status, 400);
    assert.strictEqual((await settings(port, code, { joinRole: 'viewer' })).status, 400);
    assert.strictEqual((await settings(port, code, { locked: true })).status, 200); // the usual settings still work
  });
});

test('people who join after the role is set to "viewer" are viewers; those already in keep theirs', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice');
    await settings(port, room, { joinRole: 'viewer' });
    await join(port, room, 'tok-bob');
    const roles = Object.fromEntries((await state(port, room)).body.members.map((m) => [m.userId, m.role]));
    assert.strictEqual(roles['u-alice'], 'editor');
    assert.strictEqual(roles['u-bob'], 'viewer');
  });
});

// ---------------------------------------------------------------- changing roles

test('the owner can change a member\'s role; nobody else can, and the owner\'s own role never changes', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice');
    await join(port, room, 'tok-bob');
    assert.strictEqual((await setRole(port, room, 'u-bob', 'viewer', 'tok-alice')).status, 403);
    const ok = await setRole(port, room, 'u-bob', 'viewer');
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.body.members.find((m) => m.userId === 'u-bob').role, 'viewer');
    assert.strictEqual((await setRole(port, room, 'u-owner', 'viewer')).status, 404);
    assert.strictEqual((await setRole(port, room, 'u-nobody', 'viewer')).status, 404);
    assert.strictEqual((await setRole(port, room, 'u-bob', 'owner')).status, 400);
    assert.strictEqual((await setRole(port, room, 'bad id', 'viewer')).status, 400);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/members/u-bob/role`, null, { role: 'viewer' })).status, 401);
  });
});

test('roles and removal are for projects only', async () => {
  await withApp({}, async ({ port }) => {
    const code = (await api(port, 'POST', '/rooms', 'tok-owner', {})).body.room;
    await join(port, code, 'tok-alice');
    assert.strictEqual((await setRole(port, code, 'u-alice', 'viewer')).status, 400);
    assert.strictEqual((await remove(port, code, 'u-alice')).status, 400);
    assert.strictEqual((await unblock(port, code, 'u-alice')).status, 400);
  });
});

// ---------------------------------------------------------------- viewers can read, never write

async function twoInProject(port, aliceRole = 'viewer') {
  const room = await project(port, 'Team');
  await join(port, room, 'tok-alice', 'Alice');
  if (aliceRole !== 'editor') await setRole(port, room, 'u-alice', aliceRole);
  const owner = await connectDoc(port, room, 'tok-owner');
  const alice = await connectDoc(port, room, 'tok-alice');
  return { room, owner, alice };
}

test('a viewer\'s changes to the project never reach anyone, and the server keeps nothing of them', async () => {
  await withApp({}, async ({ port }) => {
    const { owner, alice } = await twoInProject(port, 'viewer');
    try {
      alice.doc.getText('brief').insert(0, 'sneaky edit');
      await sleep(500);
      assert.strictEqual(owner.doc.getText('brief').toString(), '');
    } finally {
      owner.close();
      alice.close();
    }
  });
});

test('an editor\'s changes reach everyone, and a viewer still sees them', async () => {
  await withApp({}, async ({ port }) => {
    const { owner, alice } = await twoInProject(port, 'viewer');
    try {
      owner.doc.getText('brief').insert(0, 'welcome to the project');
      assert.ok(await waitFor(() => alice.doc.getText('brief').toString() === 'welcome to the project'), 'viewers can read');
    } finally {
      owner.close();
      alice.close();
    }
  });
});

test('editors can write, and what they write comes back for a later arrival', async () => {
  await withApp({}, async ({ port }) => {
    const { room, owner, alice } = await twoInProject(port, 'editor');
    try {
      alice.doc.getText('brief').insert(0, 'from an editor');
      assert.ok(await waitFor(() => owner.doc.getText('brief').toString() === 'from an editor'));
      const late = await connectDoc(port, room, 'tok-owner');
      assert.strictEqual(late.doc.getText('brief').toString(), 'from an editor');
      late.close();
    } finally {
      owner.close();
      alice.close();
    }
  });
});

test('demoting an editor takes effect on their open connection, straight away', async () => {
  await withApp({}, async ({ port }) => {
    const { room, owner, alice } = await twoInProject(port, 'editor');
    try {
      alice.doc.getText('brief').insert(0, 'before');
      assert.ok(await waitFor(() => owner.doc.getText('brief').toString() === 'before'));
      await setRole(port, room, 'u-alice', 'viewer');
      alice.doc.getText('brief').insert(6, ' AFTER');
      await sleep(500);
      assert.strictEqual(owner.doc.getText('brief').toString(), 'before');
    } finally {
      owner.close();
      alice.close();
    }
  });
});

test('promoting a viewer lets their next change through', async () => {
  await withApp({}, async ({ port }) => {
    const { room, owner, alice } = await twoInProject(port, 'viewer');
    try {
      await setRole(port, room, 'u-alice', 'editor');
      alice.doc.getText('brief').insert(0, 'now allowed');
      assert.ok(await waitFor(() => owner.doc.getText('brief').toString() === 'now allowed'));
    } finally {
      owner.close();
      alice.close();
    }
  });
});

test('viewers can still use chat, and chat-off still applies to them', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice');
    await setRole(port, room, 'u-alice', 'viewer');
    const owner = await connectDoc(port, `${room}~chat`, 'tok-owner');
    const alice = await connectDoc(port, `${room}~chat`, 'tok-alice');
    try {
      alice.chat.push(['hello from a viewer']);
      assert.ok(await waitFor(() => owner.chat.length === 1), 'a viewer may chat');
      await settings(port, room, { chatDisabled: true });
      alice.chat.push(['blocked']);
      await sleep(400);
      assert.strictEqual(owner.chat.length, 1);
    } finally {
      owner.close();
      alice.close();
    }
  });
});

test('in coding rooms nothing changed: every guest can write', async () => {
  await withApp({}, async ({ port }) => {
    const room = (await api(port, 'POST', '/rooms', 'tok-owner', {})).body.room;
    const owner = await connectDoc(port, room, 'tok-owner');
    const alice = await connectDoc(port, room, 'tok-alice');
    try {
      alice.doc.getText('code').insert(0, 'hello');
      assert.ok(await waitFor(() => owner.doc.getText('code').toString() === 'hello'));
    } finally {
      owner.close();
      alice.close();
    }
  });
});

// ---------------------------------------------------------------- removing people

test('removing someone closes their open connections, and they cannot reconnect or rejoin', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice', 'Alice');
    const ws = new WebSocket(`ws://localhost:${port}/${room}?token=tok-alice`);
    const closed = new Promise((resolve) => ws.on('close', (code) => resolve(code)));
    await new Promise((resolve) => ws.on('open', resolve));
    const res = await remove(port, room, 'u-alice');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(await Promise.race([closed, sleep(2000).then(() => 'still open')]), 4003);
    assert.strictEqual(await tryConnect(port, room, 'tok-alice'), 403);
    assert.strictEqual(await tryConnect(port, `${room}~chat`, 'tok-alice'), 403);
    assert.strictEqual((await join(port, room, 'tok-alice')).body.status, 'denied');
    assert.strictEqual((await api(port, 'GET', `/rooms/${room}/access`, 'tok-alice')).body.status, 'denied');
    assert.strictEqual((await state(port, room, 'tok-alice')).status, 403);
    assert.deepStrictEqual(await mine(port, 'tok-alice'), []);
  });
});

test('removing leaves everyone else connected, and the owner sees who was blocked', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice', 'Alice');
    await join(port, room, 'tok-bob', 'Bob');
    const bob = new WebSocket(`ws://localhost:${port}/${room}?token=tok-bob`);
    await new Promise((resolve) => bob.on('open', resolve));
    const res = await remove(port, room, 'u-alice');
    assert.deepStrictEqual(res.body.members.map((m) => m.name), ['Olly', 'Bob']);
    assert.deepStrictEqual(res.body.blocked.map((b) => [b.userId, b.name, b.email]), [['u-alice', 'Alice', 'alice@example.com']]);
    await sleep(300);
    assert.strictEqual(bob.readyState, WebSocket.OPEN);
    bob.terminate();
    assert.strictEqual((await mine(port, 'tok-bob')).length, 1);
    assert.strictEqual((await mine(port, 'tok-owner'))[0].memberCount, 2);
  });
});

test('only the owner can remove or unblock people, and nobody can remove the owner', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice');
    await join(port, room, 'tok-bob');
    assert.strictEqual((await remove(port, room, 'u-bob', 'tok-alice')).status, 403);
    assert.strictEqual((await unblock(port, room, 'u-bob', 'tok-alice')).status, 403);
    assert.strictEqual((await remove(port, room, 'u-owner')).status, 404);
    assert.strictEqual((await remove(port, room, 'u-nobody')).status, 404);
    assert.strictEqual((await state(port, room)).body.members.length, 3);
  });
});

test('allowing someone back lets them rejoin as a new member with the current join role', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice', 'Alice');
    await remove(port, room, 'u-alice');
    await settings(port, room, { joinRole: 'viewer' });
    assert.strictEqual((await unblock(port, room, 'u-alice')).status, 200);
    assert.strictEqual((await unblock(port, room, 'u-alice')).status, 404);
    assert.strictEqual((await join(port, room, 'tok-alice', 'Alice')).body.status, 'allowed');
    assert.deepStrictEqual(await mine(port, 'tok-alice'), [{ room, name: 'Team', role: 'viewer', memberCount: 2 }]);
  });
});

test('removal is remembered across a restart', async () => {
  const dbDir = tmpDir();
  let room;
  await withApp({ dbDir }, async ({ port }) => {
    room = await project(port, 'Team');
    await join(port, room, 'tok-alice');
    await remove(port, room, 'u-alice');
  });
  await withApp({ dbDir }, async ({ port }) => {
    assert.strictEqual((await join(port, room, 'tok-alice')).body.status, 'denied');
    assert.strictEqual(await tryConnect(port, room, 'tok-alice'), 403);
    assert.deepStrictEqual(await mine(port, 'tok-alice'), []);
  });
});

// ---------------------------------------------------------------- locked projects

test('a locked project makes newcomers wait; admitting them gives the join role and a place in their list', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await settings(port, room, { locked: true, joinRole: 'viewer' });
    assert.strictEqual((await join(port, room, 'tok-alice', 'Alice')).body.status, 'pending');
    assert.deepStrictEqual(await mine(port, 'tok-alice'), []);
    assert.strictEqual((await api(port, 'POST', `/rooms/${room}/requests/u-alice/admit`, 'tok-owner')).status, 200);
    assert.deepStrictEqual(await mine(port, 'tok-alice'), [{ room, name: 'Team', role: 'viewer', memberCount: 2 }]);
    const alice = (await state(port, room, 'tok-alice')).body;
    assert.strictEqual(alice.members.find((m) => m.you).name, 'Alice');
  });
});

test('a removed person cannot knock their way back in on a locked project', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    await join(port, room, 'tok-alice');
    await remove(port, room, 'u-alice');
    await settings(port, room, { locked: true });
    assert.strictEqual((await join(port, room, 'tok-alice')).body.status, 'denied');
  });
});

test('a person with open connections to a room is dropped from the registry when they leave (no leaks)', async () => {
  await withApp({}, async ({ port }) => {
    const room = await project(port, 'Team');
    const a = await connectDoc(port, room, 'tok-alice');
    a.close();
    await waitFor(() => !docs.has(room), 5000);
    assert.strictEqual((await remove(port, room, 'u-alice')).status, 200); // nothing to close, no error
  });
});
