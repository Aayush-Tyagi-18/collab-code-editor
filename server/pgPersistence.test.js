const test = require('node:test');
const assert = require('node:assert');
const Y = require('yjs');
const { PGlite } = require('@electric-sql/pglite');
const { createPgPersistence, COMPACT_AFTER } = require('./pgPersistence');

const quiet = { error() {} }; // keep expected-failure noise out of the test output
const FAST = { retryDelaysMs: [5, 5], deferredRetryMs: 30, log: quiet };

// One in-process Postgres for the whole file (starting one takes a couple of
// seconds), wiped clean before each test so tests cannot affect each other.
const shared = new PGlite();
test.after(() => shared.close());

async function withDb(fn) {
  await shared.exec('DROP SCHEMA IF EXISTS collab CASCADE');
  await fn(shared);
}

// A database that can be switched off, to behave like a network outage.
function flaky(db) {
  const state = { down: false, failNext: 0, calls: 0 };
  const guard = () => {
    state.calls += 1;
    if (state.failNext > 0) {
      state.failNext -= 1;
      throw new Error('connection refused');
    }
    if (state.down) throw new Error('connection refused');
  };
  return {
    state,
    query: async (sql, params) => {
      guard();
      return db.query(sql, params);
    },
    transaction: async (fn) => {
      guard();
      return db.transaction(fn);
    }
  };
}

// An update that sets `text` in doc's "code" field, as a client's edit would.
function edit(text, at = 0) {
  const d = new Y.Doc();
  let captured;
  d.on('update', (u) => (captured = u));
  d.getText('code').insert(at, text);
  return captured;
}

const eventually = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 15));
  }
  return false;
};

test('an unknown document loads as empty', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    const doc = await p.getYDoc('nope');
    assert.strictEqual(doc.getText('code').toString(), '');
    await p.destroy();
  });
});

test('updates are stored and come back merged into one document', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    const a = new Y.Doc();
    const updates = [];
    a.on('update', (u) => updates.push(u));
    a.getText('code').insert(0, 'hello');
    a.getText('code').insert(5, ' world');
    for (const u of updates) assert.strictEqual(await p.storeUpdate('room1', u), true);
    assert.strictEqual((await p.getYDoc('room1')).getText('code').toString(), 'hello world');
    await p.destroy();
  });
});

test('documents are kept apart from each other', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    await p.storeUpdate('room1', edit('one'));
    await p.storeUpdate('room2', edit('two'));
    assert.strictEqual((await p.getYDoc('room1')).getText('code').toString(), 'one');
    assert.strictEqual((await p.getYDoc('room2')).getText('code').toString(), 'two');
    assert.deepStrictEqual((await p.getAllDocNames()).sort(), ['room1', 'room2']);
    await p.destroy();
  });
});

test('data survives a restart (a new store over the same database)', async () => {
  await withDb(async (db) => {
    const first = await createPgPersistence({ db });
    await first.storeUpdate('room1', edit('kept'));
    await first.setMeta('room1', 'settings', '{"ownerId":"u1"}');
    await first.destroy();

    const second = await createPgPersistence({ db });
    assert.strictEqual((await second.getYDoc('room1')).getText('code').toString(), 'kept');
    assert.strictEqual(await second.getMeta('room1', 'settings'), '{"ownerId":"u1"}');
    await second.destroy();
  });
});

test('meta: missing is undefined, writes overwrite, strings and objects round-trip, delete works', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    assert.strictEqual(await p.getMeta('r', 'settings'), undefined);
    await p.setMeta('r', 'settings', 'first');
    await p.setMeta('r', 'settings', 'second');
    assert.strictEqual(await p.getMeta('r', 'settings'), 'second');
    await p.setMeta('r', 'other', { a: [1, 2] });
    assert.deepStrictEqual(await p.getMeta('r', 'other'), { a: [1, 2] });
    await p.delMeta('r', 'settings');
    assert.strictEqual(await p.getMeta('r', 'settings'), undefined);
    assert.deepStrictEqual(await p.getMeta('r', 'other'), { a: [1, 2] }); // only that key
    await p.destroy();
  });
});

test('meta for one room does not leak into another', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    await p.setMeta('r1', 'settings', 'x');
    assert.strictEqual(await p.getMeta('r2', 'settings'), undefined);
    await p.destroy();
  });
});

test('many small updates are compacted into few rows without changing the content', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    const src = new Y.Doc();
    const updates = [];
    src.on('update', (u) => updates.push(u));
    for (let i = 0; i < COMPACT_AFTER * 2 + 10; i++) src.getText('code').insert(i, 'x');
    for (const u of updates) await p.storeUpdate('big', u);

    const { rows } = await db.query("SELECT count(*)::int AS n FROM collab.yjs_updates WHERE doc_name = 'big'");
    assert.ok(rows[0].n < 25, `expected compaction, found ${rows[0].n} rows`);
    assert.strictEqual(
      (await p.getYDoc('big')).getText('code').toString(),
      src.getText('code').toString()
    );
    await p.destroy();
  });
});

test('writes that land while a compaction is running are not lost', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    const src = new Y.Doc();
    const updates = [];
    src.on('update', (u) => updates.push(u));
    for (let i = 0; i < 300; i++) src.getText('code').insert(i, String.fromCharCode(97 + (i % 26)));
    // Fire everything at once so inserts and compactions interleave.
    await Promise.all(updates.map((u) => p.storeUpdate('race', u)));
    assert.strictEqual(
      (await p.getYDoc('race')).getText('code').toString(),
      src.getText('code').toString()
    );
    await p.destroy();
  });
});

test('loading a document with a long history compacts it', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    for (let i = 0; i < COMPACT_AFTER + 5; i++) {
      await db.query('INSERT INTO collab.yjs_updates (doc_name, payload) VALUES ($1, $2)', ['old', edit('y', 0)]);
    }
    await p.getYDoc('old');
    const { rows } = await db.query("SELECT count(*)::int AS n FROM collab.yjs_updates WHERE doc_name = 'old'");
    assert.strictEqual(rows[0].n, 1);
    await p.destroy();
  });
});

test('a database outage does not reject: the update is queued, then saved when the database returns', async () => {
  await withDb(async (real) => {
    const db = flaky(real);
    const p = await createPgPersistence({ db, ...FAST });
    db.state.down = true;
    const result = await p.storeUpdate('r', edit('typed during outage')); // must not throw
    assert.strictEqual(result, false);

    db.state.down = false;
    const saved = await eventually(
      async () => (await real.query('SELECT count(*)::int AS n FROM collab.yjs_updates')).rows[0].n === 1
    );
    assert.ok(saved, 'the queued update should be written once the database is back');
    assert.strictEqual((await p.getYDoc('r')).getText('code').toString(), 'typed during outage');
    await p.destroy();
  });
});

test('a brief blip is retried transparently and the update is saved straight away', async () => {
  await withDb(async (real) => {
    const db = flaky(real);
    const p = await createPgPersistence({ db, ...FAST });
    db.state.failNext = 2;
    assert.strictEqual(await p.storeUpdate('r', edit('blip')), true);
    assert.strictEqual((await p.getYDoc('r')).getText('code').toString(), 'blip');
    await p.destroy();
  });
});

test('loading retries a transient failure, but reports a lasting one', async () => {
  await withDb(async (real) => {
    const db = flaky(real);
    const p = await createPgPersistence({ db, ...FAST });
    await p.storeUpdate('r', edit('here'));
    db.state.failNext = 1;
    assert.strictEqual((await p.getYDoc('r')).getText('code').toString(), 'here');
    db.state.down = true;
    await assert.rejects(() => p.getYDoc('r'), /connection refused/);
    db.state.down = false;
    await p.destroy();
  });
});

test('destroy makes a last attempt at queued updates', async () => {
  await withDb(async (real) => {
    const db = flaky(real);
    const p = await createPgPersistence({ db, ...FAST, deferredRetryMs: 60000 });
    db.state.down = true;
    await p.storeUpdate('r', edit('last words'));
    db.state.down = false;
    await p.destroy();
    const { rows } = await real.query('SELECT count(*)::int AS n FROM collab.yjs_updates');
    assert.strictEqual(rows[0].n, 1);
  });
});

test('destroy leaves the database open unless the store owns it', async () => {
  await withDb(async (db) => {
    let ended = false;
    const wrapped = { query: db.query.bind(db), transaction: db.transaction.bind(db), end: async () => (ended = true) };
    await (await createPgPersistence({ db: wrapped })).destroy();
    assert.strictEqual(ended, false);
    await (await createPgPersistence({ db: wrapped, ownsDb: true })).destroy();
    assert.strictEqual(ended, true);
  });
});

test('creating the store twice over one database is harmless (schema setup is idempotent)', async () => {
  await withDb(async (db) => {
    await (await createPgPersistence({ db })).destroy();
    await (await createPgPersistence({ db })).destroy();
  });
});

test('the tables are private: not in the public schema, and row-level security is on', async () => {
  await withDb(async (db) => {
    const p = await createPgPersistence({ db });
    const { rows } = await db.query(
      `SELECT c.relname, n.nspname, c.relrowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relname IN ('yjs_updates', 'room_meta') AND c.relkind = 'r'`
    );
    assert.strictEqual(rows.length, 2);
    for (const r of rows) {
      assert.strictEqual(r.nspname, 'collab');
      assert.strictEqual(r.relrowsecurity, true);
    }
    await p.destroy();
  });
});
