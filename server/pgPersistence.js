// Postgres-backed persistence for rooms, with the same surface the server
// already uses from y-leveldb: getYDoc, storeUpdate, getAllDocNames,
// getMeta, setMeta (plus delMeta and destroy). That is what lets it slot
// into createApp({ persistence }) without the rest of the server changing.
//
// Why: Render's free tier has an ephemeral disk, so LevelDB files (rooms,
// owners, locks, members) vanish whenever the service restarts. A hosted
// database does not.
//
// `db` is anything with:
//   query(sql, params)            -> { rows }
//   transaction(async (tx) => {}) -> tx has query(sql, params)
// connectPostgres() below makes one from a connection string; tests hand in
// PGlite (a real Postgres engine that runs in-process) instead.

const Y = require('yjs');

// Everything lives in its own schema, NOT "public": Supabase exposes the
// public schema through its web API, and the anon key is public. RLS is
// also switched on, so even if the schema were ever exposed, the tables
// would answer nothing without an explicit policy. The server connects
// with the database password, which is not subject to either.
const SCHEMA_SQL = [
  'CREATE SCHEMA IF NOT EXISTS collab',
  `CREATE TABLE IF NOT EXISTS collab.yjs_updates (
     id BIGSERIAL PRIMARY KEY,
     doc_name TEXT NOT NULL,
     payload BYTEA NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  'CREATE INDEX IF NOT EXISTS yjs_updates_doc_idx ON collab.yjs_updates (doc_name, id)',
  `CREATE TABLE IF NOT EXISTS collab.room_meta (
     doc_name TEXT NOT NULL,
     key TEXT NOT NULL,
     value TEXT NOT NULL,
     PRIMARY KEY (doc_name, key)
   )`,
  'ALTER TABLE collab.yjs_updates ENABLE ROW LEVEL SECURITY',
  'ALTER TABLE collab.room_meta ENABLE ROW LEVEL SECURITY'
];

const COMPACT_AFTER = 50; // merge a document's updates into one row after this many
const MAX_DEFERRED = 5000; // updates held in memory while the database is unreachable

const sleep = (ms) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    if (t.unref) t.unref();
  });

const toU8 = (v) => new Uint8Array(v);

async function createPgPersistence({
  db,
  ownsDb = false, // true: destroy() also closes the database connection
  retryDelaysMs = [200, 800, 2000],
  deferredRetryMs = 5000,
  log = console
} = {}) {
  if (!db) throw new Error('createPgPersistence requires a db');

  for (const sql of SCHEMA_SQL) await db.query(sql);

  let destroyed = false;
  const inflight = new Set();
  const storeCounts = new Map(); // docName -> stores since last compaction
  const compacting = new Set();
  let deferred = []; // updates the database refused; retried later, never dropped silently
  let deferredTimer = null;

  // Hosted databases blip (restarts, paused projects waking up, network).
  // Retry a few times before giving up on a single operation.
  async function withRetry(fn) {
    let lastErr;
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        if (destroyed || attempt === retryDelaysMs.length) break;
        await sleep(retryDelaysMs[attempt]);
      }
    }
    throw lastErr;
  }

  const insertUpdate = (docName, update) =>
    db.query('INSERT INTO collab.yjs_updates (doc_name, payload) VALUES ($1, $2)', [docName, update]);

  // Merge all of a document's rows into one. Deletes by the exact ids that
  // were merged (not "id <= max"): a concurrent insert can commit with a
  // smaller id than one we already read, and a range delete would erase it.
  async function compact(docName) {
    if (compacting.has(docName)) return;
    compacting.add(docName);
    try {
      await db.transaction(async (tx) => {
        const { rows } = await tx.query(
          'SELECT id, payload FROM collab.yjs_updates WHERE doc_name = $1 ORDER BY id',
          [docName]
        );
        if (rows.length < 2) return;
        const merged = Y.mergeUpdates(rows.map((r) => toU8(r.payload)));
        await tx.query('INSERT INTO collab.yjs_updates (doc_name, payload) VALUES ($1, $2)', [
          docName,
          merged
        ]);
        await tx.query(
          'DELETE FROM collab.yjs_updates WHERE doc_name = $1 AND id = ANY($2::bigint[])',
          [docName, rows.map((r) => String(r.id))]
        );
      });
    } finally {
      compacting.delete(docName);
    }
  }

  async function tryCompact(docName) {
    try {
      await compact(docName);
    } catch (err) {
      // Compaction is housekeeping; the data is intact without it.
      log.error(`[db] compaction of "${docName}" failed:`, err && err.message);
    }
  }

  function defer(docName, update, err) {
    log.error(
      `[db] could not save an update to "${docName}", will keep retrying:`,
      err && err.message
    );
    if (deferred.length >= MAX_DEFERRED) {
      deferred.shift();
      log.error('[db] too many unsaved updates queued; dropped the oldest one');
    }
    deferred.push({ docName, update });
    scheduleDeferred();
  }

  async function flushDeferred() {
    const batch = deferred;
    deferred = [];
    for (let i = 0; i < batch.length; i++) {
      try {
        await insertUpdate(batch[i].docName, batch[i].update);
      } catch {
        deferred.push(...batch.slice(i)); // still down: keep the rest for next time
        return;
      }
    }
  }

  function scheduleDeferred() {
    if (deferredTimer || destroyed || deferred.length === 0) return;
    deferredTimer = setTimeout(async () => {
      deferredTimer = null;
      await flushDeferred();
      scheduleDeferred();
    }, deferredRetryMs);
    if (deferredTimer.unref) deferredTimer.unref();
  }

  const track = (promise) => {
    inflight.add(promise);
    promise.finally(() => inflight.delete(promise));
    return promise;
  };

  return {
    async getYDoc(docName) {
      const rows = await withRetry(
        async () =>
          (
            await db.query(
              'SELECT payload FROM collab.yjs_updates WHERE doc_name = $1 ORDER BY id',
              [docName]
            )
          ).rows
      );
      const ydoc = new Y.Doc();
      ydoc.transact(() => {
        for (const r of rows) Y.applyUpdate(ydoc, toU8(r.payload));
      });
      if (rows.length > COMPACT_AFTER) await tryCompact(docName);
      return ydoc;
    },

    // Callers (y-websocket's persistence hook) do not await or catch this, so
    // it must never reject: a rejection there would crash the whole server.
    // Resolves true when saved, false when the update had to be queued.
    storeUpdate(docName, update) {
      return track(
        (async () => {
          try {
            await withRetry(() => insertUpdate(docName, update));
          } catch (err) {
            defer(docName, update, err);
            return false;
          }
          const n = (storeCounts.get(docName) || 0) + 1;
          if (n >= COMPACT_AFTER) {
            storeCounts.set(docName, 0);
            await tryCompact(docName);
          } else {
            storeCounts.set(docName, n);
          }
          return true;
        })()
      );
    },

    async getAllDocNames() {
      const { rows } = await withRetry(() =>
        db.query('SELECT DISTINCT doc_name FROM collab.yjs_updates')
      );
      return rows.map((r) => r.doc_name);
    },

    async getMeta(docName, key) {
      const { rows } = await withRetry(() =>
        db.query('SELECT value FROM collab.room_meta WHERE doc_name = $1 AND key = $2', [docName, key])
      );
      return rows.length ? JSON.parse(rows[0].value) : undefined;
    },

    async setMeta(docName, key, value) {
      await withRetry(() =>
        db.query(
          `INSERT INTO collab.room_meta (doc_name, key, value) VALUES ($1, $2, $3)
           ON CONFLICT (doc_name, key) DO UPDATE SET value = EXCLUDED.value`,
          [docName, key, JSON.stringify(value)]
        )
      );
    },

    async delMeta(docName, key) {
      await withRetry(() =>
        db.query('DELETE FROM collab.room_meta WHERE doc_name = $1 AND key = $2', [docName, key])
      );
    },

    // Waits for in-flight saves and makes one last attempt at queued ones, so
    // a redeploy (SIGTERM) does not throw away the last few edits.
    async destroy() {
      await Promise.allSettled([...inflight]);
      destroyed = true;
      if (deferredTimer) clearTimeout(deferredTimer);
      deferredTimer = null;
      await flushDeferred();
      if (deferred.length) {
        log.error(`[db] shutting down with ${deferred.length} unsaved update(s)`);
      }
      if (ownsDb && db.end) await db.end();
    }
  };
}

// A db handle for a real Postgres server (Supabase) via node-postgres.
function connectPostgres(connectionString, { max = 5 } = {}) {
  const { Pool } = require('pg');
  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString);
  const pool = new Pool({
    connectionString,
    max,
    // Hosted Postgres requires TLS. Supabase's pooler certificate is not in
    // Node's default trust store, so the connection is encrypted but the
    // server's identity is not verified.
    ssl: isLocal ? false : { rejectUnauthorized: false },
    keepAlive: true,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
  // Without this, a dropped idle connection emits an unhandled 'error' event
  // and takes the whole process down.
  pool.on('error', (err) => console.error('[db] idle connection error:', err.message));

  const prep = (params = []) =>
    params.map((p) => (p instanceof Uint8Array && !Buffer.isBuffer(p) ? Buffer.from(p) : p));

  return {
    query: (sql, params) => pool.query(sql, prep(params)),
    async transaction(fn) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query('BEGIN');
        const out = await fn({ query: (sql, params) => client.query(sql, prep(params)) });
        await client.query('COMMIT');
        return out;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          broken = true; // the connection itself is bad: discard it
        }
        throw err;
      } finally {
        client.release(broken);
      }
    },
    end: () => pool.end()
  };
}

module.exports = { createPgPersistence, connectPostgres, COMPACT_AFTER };
