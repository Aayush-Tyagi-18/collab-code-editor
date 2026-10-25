const { createApp } = require('./app');
const { createPgPersistence, connectPostgres } = require('./pgPersistence');

const PORT = process.env.PORT || 1234;
const DB_DIR = process.env.DB_DIR || './rooms-db';
const DATABASE_URL = process.env.DATABASE_URL || '';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const METERED_DOMAIN = process.env.METERED_DOMAIN || '';
const METERED_SECRET_KEY = process.env.METERED_SECRET_KEY || '';

async function main() {
  // With DATABASE_URL set, rooms live in Postgres and survive restarts and
  // redeploys. Without it, they live in LevelDB files on local disk (fine for
  // development; wiped whenever Render's free tier restarts the service).
  let persistence = null;
  if (DATABASE_URL) {
    try {
      persistence = await createPgPersistence({ db: connectPostgres(DATABASE_URL), ownsDb: true });
    } catch (err) {
      // Fail loudly instead of quietly falling back to disk: a silent
      // fallback would look fine and lose everyone's rooms on the next restart.
      console.error('Could not connect to the database set in DATABASE_URL:', err.message);
      process.exit(1);
    }
  }

  const { server, ldb } = createApp({
    dbDir: DB_DIR,
    persistence,
    allowedOrigin: ALLOWED_ORIGIN,
    supabaseUrl: SUPABASE_URL,
    supabaseAnonKey: SUPABASE_ANON_KEY,
    meteredDomain: METERED_DOMAIN,
    meteredSecretKey: METERED_SECRET_KEY
  });

  server.listen(PORT, () => {
    console.log(`Collab server listening on ws://localhost:${PORT}`);
    console.log(
      persistence
        ? 'Storage: Postgres (rooms survive restarts).'
        : `Storage: LevelDB files in ${DB_DIR} (rooms are LOST when the host restarts; set DATABASE_URL to use Postgres).`
    );
    console.log(
      SUPABASE_URL
        ? 'Auth verification enabled via Supabase.'
        : 'WARNING: SUPABASE_URL not set — every websocket connection will be REJECTED (set SUPABASE_URL and SUPABASE_ANON_KEY).'
    );
    console.log(
      METERED_DOMAIN && METERED_SECRET_KEY
        ? 'TURN relay enabled via Metered.ca.'
        : 'Dedicated TURN relay not configured — voice falls back to PeerJS\'s default relays (optional: set METERED_DOMAIN and METERED_SECRET_KEY).'
    );
  });

  // Render sends SIGTERM on every redeploy. Give in-flight saves a moment to
  // finish so the last few edits are not thrown away.
  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal} received, saving and shutting down…`);
    setTimeout(() => process.exit(1), 8000).unref(); // never hang a deploy
    server.close();
    try {
      await ldb.destroy();
    } catch (err) {
      console.error('Error while shutting down storage:', err.message);
    }
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();
