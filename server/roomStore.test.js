const test = require('node:test');
const assert = require('node:assert');
const { createRoomStore, decideAccess, PENDING_TTL_MS, DENIED_TTL_MS } = require('./roomStore');

// In-memory stand-in for LevelDB's meta API.
function fakeLdb() {
  const data = new Map();
  return {
    data,
    getMeta: async (room, key) => data.get(`${room}:${key}`),
    setMeta: async (room, key, value) => {
      data.set(`${room}:${key}`, value);
    }
  };
}

const base = { ownerId: 'owner', locked: false, chatDisabled: false, members: [] };

test('decideAccess: rooms from before ownership existed stay open', () => {
  assert.strictEqual(decideAccess(null, 'anyone'), 'allowed');
});

test('decideAccess: anyone verified may enter an unlocked room', () => {
  assert.strictEqual(decideAccess(base, 'stranger'), 'allowed');
});

test('decideAccess: the owner always gets in, even when locked', () => {
  assert.strictEqual(decideAccess({ ...base, locked: true }, 'owner'), 'allowed');
});

test('decideAccess: a locked room turns away non-members but not members', () => {
  const locked = { ...base, locked: true, members: ['alice'] };
  assert.strictEqual(decideAccess(locked, 'stranger'), 'locked');
  assert.strictEqual(decideAccess(locked, 'alice'), 'allowed');
});

test('createRoom records the owner with everything open by default', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  const s = await store.createRoom('r1', 'owner');
  assert.deepStrictEqual(s, { ownerId: 'owner', locked: false, chatDisabled: false, members: [], kind: 'code' });
});

test('a room can be created as a study room, and the kind survives a restart', async () => {
  const ldb = fakeLdb();
  const first = createRoomStore({ ldb });
  assert.strictEqual((await first.createRoom('s1', 'owner', 'study')).kind, 'study');
  assert.strictEqual((await createRoomStore({ ldb }).getSettings('s1')).kind, 'study');
});

test('anything other than "study" is a coding room', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  assert.strictEqual((await store.createRoom('a', 'o', 'weird')).kind, 'code');
  assert.strictEqual((await store.createRoom('b', 'o', undefined)).kind, 'code');
});

test('a room saved before study rooms existed (no kind on record) loads as a coding room', async () => {
  const ldb = fakeLdb();
  await ldb.setMeta('old', 'settings', JSON.stringify({ ownerId: 'o', locked: false, chatDisabled: false, members: [] }));
  assert.strictEqual((await createRoomStore({ ldb }).getSettings('old')).kind, 'code');
});

test('createRoom refuses a code that is already taken', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  await store.createRoom('r1', 'owner');
  await assert.rejects(() => store.createRoom('r1', 'someone-else'), /already exists/);
});

test('settings survive a restart (a new store over the same database)', async () => {
  const ldb = fakeLdb();
  const first = createRoomStore({ ldb });
  await first.createRoom('r1', 'owner');
  await first.setFlags('r1', { locked: true, chatDisabled: true });
  await first.addMember('r1', 'alice');

  const second = createRoomStore({ ldb });
  assert.deepStrictEqual(await second.getSettings('r1'), {
    ownerId: 'owner',
    locked: true,
    chatDisabled: true,
    members: ['alice'],
    kind: 'code'
  });
});

test('getSettings returns null for an unknown room, and a miss is not cached', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  assert.strictEqual(await store.getSettings('nope'), null);
  await store.createRoom('nope', 'owner');
  assert.strictEqual((await store.getSettings('nope')).ownerId, 'owner');
});

test('setFlags ignores values that are not booleans', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  await store.createRoom('r1', 'owner');
  await store.setFlags('r1', { locked: 'yes', chatDisabled: 1 });
  const s = await store.getSettings('r1');
  assert.strictEqual(s.locked, false);
  assert.strictEqual(s.chatDisabled, false);
});

test('addMember is idempotent and never adds the owner', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  await store.createRoom('r1', 'owner');
  await store.addMember('r1', 'alice');
  await store.addMember('r1', 'alice');
  await store.addMember('r1', 'owner');
  assert.deepStrictEqual((await store.getSettings('r1')).members, ['alice']);
});

test('simultaneous first lookups share one object, so changes cannot overwrite each other', async () => {
  const ldb = fakeLdb();
  await createRoomStore({ ldb }).createRoom('r1', 'owner');
  const store = createRoomStore({ ldb }); // cold cache
  const [a, b] = await Promise.all([store.getSettings('r1'), store.getSettings('r1')]);
  assert.strictEqual(a, b);
});

test('knocking: a request shows up as pending and appears in the owner\'s list', () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  assert.strictEqual(store.requestEntry('r1', { userId: 'bob', name: 'Bob', email: 'b@x.com' }), 'pending');
  assert.strictEqual(store.getRequestStatus('r1', 'bob'), 'pending');
  const list = store.listRequests('r1');
  assert.strictEqual(list.length, 1);
  assert.deepStrictEqual(
    { userId: list[0].userId, name: list[0].name, email: list[0].email },
    { userId: 'bob', name: 'Bob', email: 'b@x.com' }
  );
});

test('knocking twice keeps one entry and the original time', () => {
  let t = 1000;
  const store = createRoomStore({ ldb: fakeLdb(), now: () => t });
  store.requestEntry('r1', { userId: 'bob', name: 'Bob' });
  t = 5000;
  store.requestEntry('r1', { userId: 'bob', name: 'Bob' });
  const list = store.listRequests('r1');
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].requestedAt, 1000);
});

test('long or missing names are tidied rather than trusted', () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  store.requestEntry('r1', { userId: 'a', name: 'x'.repeat(500) });
  store.requestEntry('r1', { userId: 'b', name: '' });
  const names = Object.fromEntries(store.listRequests('r1').map((r) => [r.userId, r.name]));
  assert.strictEqual(names.a.length, 40);
  assert.strictEqual(names.b, 'Someone');
});

test('admitting makes the person a member and clears the request', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  await store.createRoom('r1', 'owner');
  store.requestEntry('r1', { userId: 'bob', name: 'Bob' });
  assert.strictEqual(await store.admit('r1', 'bob'), true);
  assert.deepStrictEqual((await store.getSettings('r1')).members, ['bob']);
  assert.deepStrictEqual(store.listRequests('r1'), []);
});

test('admitting someone who never knocked does nothing', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  await store.createRoom('r1', 'owner');
  assert.strictEqual(await store.admit('r1', 'ghost'), false);
  assert.deepStrictEqual((await store.getSettings('r1')).members, []);
});

test('denying sticks: knocking again stays denied, and they leave the pending list', () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  store.requestEntry('r1', { userId: 'bob', name: 'Bob' });
  assert.strictEqual(store.deny('r1', 'bob'), true);
  assert.strictEqual(store.getRequestStatus('r1', 'bob'), 'denied');
  assert.strictEqual(store.requestEntry('r1', { userId: 'bob', name: 'Bob' }), 'denied');
  assert.deepStrictEqual(store.listRequests('r1'), []);
});

test('a denial wears off after a while, so the person can ask again', () => {
  let t = 0;
  const store = createRoomStore({ ldb: fakeLdb(), now: () => t });
  store.requestEntry('r1', { userId: 'bob', name: 'Bob' });
  store.deny('r1', 'bob');
  t = DENIED_TTL_MS + 1;
  assert.strictEqual(store.requestEntry('r1', { userId: 'bob', name: 'Bob' }), 'pending');
});

test('knocks nobody answered are dropped after a while', () => {
  let t = 0;
  const store = createRoomStore({ ldb: fakeLdb(), now: () => t });
  store.requestEntry('r1', { userId: 'bob', name: 'Bob' });
  t = PENDING_TTL_MS + 1;
  assert.deepStrictEqual(store.listRequests('r1'), []);
});

test('requests are kept per room', () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  store.requestEntry('r1', { userId: 'bob', name: 'Bob' });
  assert.deepStrictEqual(store.listRequests('r2'), []);
});
