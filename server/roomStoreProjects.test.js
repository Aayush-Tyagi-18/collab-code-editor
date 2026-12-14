const test = require('node:test');
const assert = require('node:assert');
const { createRoomStore, decideAccess, roleOf, listPeople, listBlocked } = require('./roomStore');

function fakeLdb() {
  const data = new Map();
  return {
    data,
    getMeta: async (room, key) => data.get(`${room}:${key}`),
    setMeta: async (room, key, value) => void data.set(`${room}:${key}`, value)
  };
}
const make = async (extra = { name: 'Capstone', ownerName: 'Ava', ownerEmail: 'ava@x.com' }) => {
  const ldb = fakeLdb();
  const store = createRoomStore({ ldb, now: () => 1000 });
  await store.createRoom('p1', 'ava', 'project', extra);
  return { ldb, store };
};

test('a project starts with a name, newcomers joining as editors, nobody removed, and the owner\'s profile', async () => {
  const { store } = await make();
  const s = await store.getSettings('p1');
  assert.strictEqual(s.kind, 'project');
  assert.strictEqual(s.name, 'Capstone');
  assert.strictEqual(s.joinRole, 'editor');
  assert.deepStrictEqual(s.roles, {});
  assert.deepStrictEqual(s.blocked, []);
  assert.strictEqual(s.createdAt, 1000);
  assert.deepStrictEqual(s.profiles.ava, { name: 'Ava', email: 'ava@x.com' });
});

test('coding and study rooms keep exactly the settings they always had', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  const code = await store.createRoom('c1', 'o');
  const study = await store.createRoom('s1', 'o', 'study');
  assert.deepStrictEqual(code, { ownerId: 'o', locked: false, chatDisabled: false, members: [], kind: 'code' });
  assert.deepStrictEqual(study, { ownerId: 'o', locked: false, chatDisabled: false, members: [], kind: 'study' });
  await store.addMember('c1', 'bob', { name: 'Bob' });
  assert.deepStrictEqual((await store.getSettings('c1')).members, ['bob']);
  assert.ok(!('roles' in (await store.getSettings('c1'))));
});

test('a new member of a project gets the project\'s join role, and a profile', async () => {
  const { store } = await make();
  assert.strictEqual(await store.addMember('p1', 'sam', { name: 'Sam', email: 'sam@x.com' }), true);
  const s = await store.getSettings('p1');
  assert.strictEqual(s.roles.sam, 'editor');
  assert.deepStrictEqual(s.profiles.sam, { name: 'Sam', email: 'sam@x.com' });
  await store.setFlags('p1', { joinRole: 'viewer' });
  await store.addMember('p1', 'kim', { name: 'Kim' });
  assert.strictEqual((await store.getSettings('p1')).roles.kim, 'viewer');
  assert.strictEqual((await store.getSettings('p1')).roles.sam, 'editor'); // existing members keep theirs
});

test('adding someone twice, or the owner, adds nobody, but a later name fills in the profile', async () => {
  const { store } = await make();
  assert.strictEqual(await store.addMember('p1', 'sam', { email: 'sam@x.com' }), true);
  assert.strictEqual(await store.addMember('p1', 'sam', { name: 'Sam' }), false);
  assert.strictEqual(await store.addMember('p1', 'ava', { name: 'Ava B.' }), false);
  const s = await store.getSettings('p1');
  assert.deepStrictEqual(s.members, ['sam']);
  assert.strictEqual(s.profiles.sam.name, 'Sam');
  assert.strictEqual(s.profiles.sam.email, 'sam@x.com');
  assert.strictEqual(s.profiles.ava.name, 'Ava B.');
});

test('roleOf: owner, editor, viewer, and everybody is an editor outside projects', async () => {
  const { store } = await make();
  await store.addMember('p1', 'sam');
  await store.setRole('p1', 'sam', 'viewer');
  const s = await store.getSettings('p1');
  assert.strictEqual(roleOf(s, 'ava'), 'owner');
  assert.strictEqual(roleOf(s, 'sam'), 'viewer');
  assert.strictEqual(roleOf(s, 'stranger'), 'editor'); // joins as an editor the moment they connect
  const code = await createRoomStore({ ldb: fakeLdb() }).createRoom('c', 'o');
  assert.strictEqual(roleOf(code, 'anyone'), 'editor');
  assert.strictEqual(roleOf(code, 'o'), 'owner');
  assert.strictEqual(roleOf(null, 'anyone'), 'editor');
});

test('setRole changes a member\'s role, but never the owner\'s, a stranger\'s, or to an unknown role', async () => {
  const { store } = await make();
  await store.addMember('p1', 'sam');
  assert.strictEqual(await store.setRole('p1', 'sam', 'viewer'), true);
  assert.strictEqual((await store.getSettings('p1')).roles.sam, 'viewer');
  assert.strictEqual(await store.setRole('p1', 'ava', 'viewer'), false);
  assert.strictEqual(await store.setRole('p1', 'stranger', 'viewer'), false);
  assert.strictEqual(await store.setRole('p1', 'sam', 'owner'), false);
  assert.strictEqual(await store.setRole('p1', 'sam', 'admin'), false);
  assert.strictEqual((await store.getSettings('p1')).roles.sam, 'viewer');
});

test('removing a member blocks them: not a member, no role, locked out, and addMember refuses them', async () => {
  const { store } = await make();
  await store.addMember('p1', 'sam', { name: 'Sam' });
  assert.strictEqual(await store.removeMember('p1', 'sam'), true);
  const s = await store.getSettings('p1');
  assert.deepStrictEqual(s.members, []);
  assert.deepStrictEqual(s.blocked, ['sam']);
  assert.ok(!('sam' in s.roles));
  assert.strictEqual(decideAccess(s, 'sam'), 'locked');
  assert.strictEqual(await store.addMember('p1', 'sam', { name: 'Sam' }), false);
  assert.deepStrictEqual(s.members, []);
  assert.strictEqual(await store.removeMember('p1', 'sam'), false); // already gone
  assert.strictEqual(await store.removeMember('p1', 'ava'), false); // the owner can't be removed
});

test('unblocking lets them back in as a new member with the current join role', async () => {
  const { store } = await make();
  await store.addMember('p1', 'sam');
  await store.removeMember('p1', 'sam');
  assert.strictEqual(await store.unblock('p1', 'sam'), true);
  assert.strictEqual(decideAccess(await store.getSettings('p1'), 'sam'), 'allowed');
  assert.strictEqual(await store.addMember('p1', 'sam'), true);
  assert.strictEqual(await store.unblock('p1', 'sam'), false);
});

test('roles and removal only exist for projects', async () => {
  const store = createRoomStore({ ldb: fakeLdb() });
  await store.createRoom('c1', 'o');
  await store.addMember('c1', 'bob');
  assert.strictEqual(await store.setRole('c1', 'bob', 'viewer'), false);
  assert.strictEqual(await store.removeMember('c1', 'bob'), false);
  assert.strictEqual(await store.unblock('c1', 'bob'), false);
  await store.setFlags('c1', { name: 'Hacked', joinRole: 'viewer' });
  assert.ok(!('name' in (await store.getSettings('c1'))));
});

test('the name can be changed (trimmed, never empty or huge); join role only to a real role', async () => {
  const { store } = await make();
  await store.setFlags('p1', { name: '  New   name  ' });
  assert.strictEqual((await store.getSettings('p1')).name, 'New name');
  await store.setFlags('p1', { name: '   ' });
  await store.setFlags('p1', { name: 42 });
  assert.strictEqual((await store.getSettings('p1')).name, 'New name');
  await store.setFlags('p1', { name: 'x'.repeat(500) });
  assert.strictEqual((await store.getSettings('p1')).name.length, 60);
  await store.setFlags('p1', { joinRole: 'owner' });
  assert.strictEqual((await store.getSettings('p1')).joinRole, 'editor');
});

test('everything about a project survives a restart', async () => {
  const { ldb, store } = await make();
  await store.addMember('p1', 'sam', { name: 'Sam', email: 'sam@x.com' });
  await store.addMember('p1', 'kim', { name: 'Kim' });
  await store.setRole('p1', 'sam', 'viewer');
  await store.removeMember('p1', 'kim');
  await store.setFlags('p1', { name: 'Renamed', joinRole: 'viewer', locked: true });
  const again = await createRoomStore({ ldb }).getSettings('p1');
  assert.strictEqual(again.name, 'Renamed');
  assert.strictEqual(again.joinRole, 'viewer');
  assert.strictEqual(again.locked, true);
  assert.deepStrictEqual(again.members, ['sam']);
  assert.strictEqual(again.roles.sam, 'viewer');
  assert.deepStrictEqual(again.blocked, ['kim']);
  assert.strictEqual(again.profiles.sam.email, 'sam@x.com');
});

test('damaged stored settings are cleaned up instead of trusted', async () => {
  const ldb = fakeLdb();
  ldb.data.set('p9:settings', JSON.stringify({
    ownerId: 'ava', kind: 'project', members: ['sam'], name: '   ', joinRole: 'god',
    roles: { sam: 'superuser', 'bad id': 'editor', kim: 'viewer' },
    profiles: { sam: { name: 'S'.repeat(300), email: 5 }, 'bad id': { name: 'x' }, kim: 'oops' },
    blocked: ['ok1', 5, 'bad id'], createdAt: 'yesterday'
  }));
  const s = await createRoomStore({ ldb }).getSettings('p9');
  assert.strictEqual(s.name, 'Untitled project');
  assert.strictEqual(s.joinRole, 'editor');
  assert.deepStrictEqual(s.roles, { kim: 'viewer' });
  assert.strictEqual(s.profiles.sam.name.length, 40);
  assert.deepStrictEqual(Object.keys(s.profiles), ['sam']);
  assert.deepStrictEqual(s.blocked, ['ok1']);
  assert.strictEqual(s.createdAt, 0);
});

test('the members list: names and roles for everyone, emails only for the owner', async () => {
  const { store } = await make();
  await store.addMember('p1', 'sam', { name: 'Sam', email: 'sam@x.com' });
  await store.addMember('p1', 'kim', { email: 'kim@x.com' }); // joined without a name
  await store.setRole('p1', 'kim', 'viewer');
  const s = await store.getSettings('p1');

  const asOwner = listPeople(s, 'ava');
  assert.deepStrictEqual(asOwner.map((p) => [p.name, p.role, p.you]), [['Ava', 'owner', true], ['Sam', 'editor', false], ['kim', 'viewer', false]]);
  assert.strictEqual(asOwner[1].email, 'sam@x.com');

  const asGuest = listPeople(s, 'sam');
  assert.deepStrictEqual(asGuest.map((p) => [p.name, p.you]), [['Ava', false], ['Sam', true], ['Member', false]]);
  assert.ok(asGuest.every((p) => !('email' in p)));
});

test('the blocked list names who was removed', async () => {
  const { store } = await make();
  await store.addMember('p1', 'sam', { name: 'Sam', email: 'sam@x.com' });
  await store.removeMember('p1', 'sam');
  assert.deepStrictEqual(listBlocked(await store.getSettings('p1')), [{ userId: 'sam', name: 'Sam', email: 'sam@x.com' }]);
});

test('admitting a knock on a locked project makes them a member with the join role and their name', async () => {
  const { store } = await make();
  await store.setFlags('p1', { locked: true, joinRole: 'viewer' });
  store.requestEntry('p1', { userId: 'sam', name: 'Sam', email: 'sam@x.com' });
  assert.strictEqual(await store.admit('p1', 'sam'), true);
  const s = await store.getSettings('p1');
  assert.strictEqual(s.roles.sam, 'viewer');
  assert.strictEqual(s.profiles.sam.name, 'Sam');
});
