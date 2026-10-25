// Exercises the real `pg` driver wrapper (connectPostgres) against an actual
// Postgres server. Skipped unless TEST_DATABASE_URL is set, so a plain
// `npm test` needs no database. It matters because PGlite (used by the other
// tests) is a different driver: this is what covers Buffers, bigint arrays
// and transactions the way production uses them.
//
//   TEST_DATABASE_URL=postgres://user:pass@localhost:5432/dbname npm test
const test = require('node:test');
const assert = require('node:assert');
const Y = require('yjs');
const { createPgPersistence, connectPostgres, COMPACT_AFTER } = require('./pgPersistence');

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to run against a real Postgres server';
const quiet = { error() {} };

function edit(text, at = 0) {
  const d = new Y.Doc();
  let u;
  d.on('update', (x) => (u = x));
  d.getText('code').insert(at, text);
  return u;
}

async function setup() {
  const db = connectPostgres(url);
  await db.query('DROP SCHEMA IF EXISTS collab CASCADE');
  const store = await createPgPersistence({ db, ownsDb: true, log: quiet });
  return { db, store };
}

test('real Postgres: store, load, meta and restart', { skip }, async () => {
  const { db, store } = await setup();
  await store.storeUpdate('r1', edit('hello'));
  await store.setMeta('r1', 'settings', '{"ownerId":"u1"}');
  assert.strictEqual((await store.getYDoc('r1')).getText('code').toString(), 'hello');
  assert.deepStrictEqual(await store.getAllDocNames(), ['r1']);
  assert.strictEqual(await store.getMeta('r1', 'settings'), '{"ownerId":"u1"}');
  assert.strictEqual(await store.getMeta('r1', 'missing'), undefined);
  await store.destroy(); // ownsDb: closes the pool

  const db2 = connectPostgres(url);
  const again = await createPgPersistence({ db: db2, ownsDb: true, log: quiet });
  assert.strictEqual((await again.getYDoc('r1')).getText('code').toString(), 'hello');
  await again.destroy();
  void db;
});

test('real Postgres: compaction (bigint ids, bytea payloads, transaction)', { skip }, async () => {
  const { db, store } = await setup();
  const src = new Y.Doc();
  const updates = [];
  src.on('update', (u) => updates.push(u));
  for (let i = 0; i < COMPACT_AFTER * 3; i++) src.getText('code').insert(i, 'z');
  await Promise.all(updates.map((u) => store.storeUpdate('big', u)));
  const { rows } = await db.query("SELECT count(*)::int AS n FROM collab.yjs_updates WHERE doc_name = 'big'");
  assert.ok(rows[0].n < COMPACT_AFTER, `expected fewer rows after compaction, found ${rows[0].n}`);
  assert.strictEqual((await store.getYDoc('big')).getText('code').toString(), src.getText('code').toString());
  await store.destroy();
});

test('real Postgres: a failed transaction rolls back and the connection stays usable', { skip }, async () => {
  const { db, store } = await setup();
  await assert.rejects(() =>
    db.transaction(async (tx) => {
      await tx.query("INSERT INTO collab.room_meta (doc_name, key, value) VALUES ('t', 'k', '1')");
      throw new Error('abort');
    })
  );
  const { rows } = await db.query("SELECT count(*)::int AS n FROM collab.room_meta WHERE doc_name = 't'");
  assert.strictEqual(rows[0].n, 0);
  await store.setMeta('t', 'k', 'still works');
  assert.strictEqual(await store.getMeta('t', 'k'), 'still works');
  await store.destroy();
});

test('real Postgres: the tables are in the private schema with row-level security on', { skip }, async () => {
  const { db, store } = await setup();
  const { rows } = await db.query(
    `SELECT n.nspname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relname IN ('yjs_updates', 'room_meta') AND c.relkind = 'r'`
  );
  assert.strictEqual(rows.length, 2);
  for (const r of rows) {
    assert.strictEqual(r.nspname, 'collab');
    assert.strictEqual(r.relrowsecurity, true);
  }
  await store.destroy();
});
