const test = require('node:test');
const assert = require('node:assert');
const { createProjectIndex } = require('./projectIndex');

function fakeLdb() {
  const data = new Map();
  return {
    data,
    getMeta: async (doc, key) => data.get(`${doc}|${key}`),
    setMeta: async (doc, key, value) => {
      await new Promise((r) => setImmediate(r)); // writes take a moment, as a database's do
      data.set(`${doc}|${key}`, value);
    }
  };
}

test('lists a person\'s projects newest first, without duplicates', async () => {
  const index = createProjectIndex({ ldb: fakeLdb() });
  await index.add('ava', 'aaa111');
  await index.add('ava', 'bbb222');
  await index.add('ava', 'aaa111');
  assert.deepStrictEqual(await index.list('ava'), ['bbb222', 'aaa111']);
});

test('each person has their own list', async () => {
  const index = createProjectIndex({ ldb: fakeLdb() });
  await index.add('ava', 'aaa111');
  await index.add('sam', 'bbb222');
  assert.deepStrictEqual(await index.list('ava'), ['aaa111']);
  assert.deepStrictEqual(await index.list('sam'), ['bbb222']);
  assert.deepStrictEqual(await index.list('nobody'), []);
});

test('removing takes one project out and leaves the rest; removing a missing one is harmless', async () => {
  const index = createProjectIndex({ ldb: fakeLdb() });
  await index.add('ava', 'aaa111');
  await index.add('ava', 'bbb222');
  await index.remove('ava', 'aaa111');
  await index.remove('ava', 'zzz999');
  assert.deepStrictEqual(await index.list('ava'), ['bbb222']);
});

test('many changes at the same moment for one person are all kept (none overwrite another)', async () => {
  const index = createProjectIndex({ ldb: fakeLdb() });
  const codes = Array.from({ length: 25 }, (_, i) => `room${String(i).padStart(2, '0')}`);
  await Promise.all(codes.map((c) => index.add('ava', c)));
  assert.deepStrictEqual((await index.list('ava')).sort(), [...codes].sort());
});

test('the list survives a restart (a new index over the same storage)', async () => {
  const ldb = fakeLdb();
  await createProjectIndex({ ldb }).add('ava', 'aaa111');
  assert.deepStrictEqual(await createProjectIndex({ ldb }).list('ava'), ['aaa111']);
});

test('anything that is not a valid id or room code is ignored, and damaged storage reads as empty', async () => {
  const ldb = fakeLdb();
  const index = createProjectIndex({ ldb });
  await index.add('../evil', 'aaa111');
  await index.add('ava', 'bad code!');
  await index.add('ava', undefined);
  await index.add(undefined, 'aaa111');
  assert.deepStrictEqual(await index.list('ava'), []);
  assert.deepStrictEqual(await index.list('../evil'), []);
  assert.strictEqual(ldb.data.size, 0);
  ldb.data.set('@user:ava|projects', '{not json');
  assert.deepStrictEqual(await index.list('ava'), []);
  ldb.data.set('@user:ava|projects', JSON.stringify(['ok1', 5, 'bad code', { a: 1 }]));
  assert.deepStrictEqual(await index.list('ava'), ['ok1']);
});
