const { createApp } = require('./app');
const { createPgPersistence, connectPostgres } = require('./pgPersistence');
const { createLlm } = require('./llm');

const PORT = process.env.PORT || 1234;
const DB_DIR = process.env.DB_DIR || './rooms-db';
const DATABASE_URL = process.env.DATABASE_URL || '';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const METERED_DOMAIN = process.env.METERED_DOMAIN || '';
const METERED_SECRET_KEY = process.env.METERED_SECRET_KEY || '';
// Optional AI helper. Defaults target Groq's free tier; any OpenAI-compatible
// provider works by changing AI_BASE_URL and AI_MODEL.
const AI_API_KEY = process.env.AI_API_KEY || process.env.GROQ_API_KEY || '';
const AI_BASE_URL = process.env.AI_BASE_URL || undefined;
// Providers retire models (Groq shut down its two Llama defaults on 16 Aug 2026),
// so check these against the provider's current model list if the helper stops working.
const AI_MODEL = process.env.AI_MODEL || 'openai/gpt-oss-120b';
const AI_FALLBACK_MODEL = process.env.AI_FALLBACK_MODEL || 'openai/gpt-oss-20b';
const AI_REASONING_EFFORT = process.env.AI_REASONING_EFFORT || '';
const AI_DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 700;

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

  const llm = createLlm({ apiKey: AI_API_KEY, baseUrl: AI_BASE_URL, model: AI_MODEL, fallbackModel: AI_FALLBACK_MODEL, reasoningEffort: AI_REASONING_EFFORT });

  const { server, ldb } = createApp({
    dbDir: DB_DIR,
    persistence,
    allowedOrigin: ALLOWED_ORIGIN,
    supabaseUrl: SUPABASE_URL,
    supabaseAnonKey: SUPABASE_ANON_KEY,
    meteredDomain: METERED_DOMAIN,
    meteredSecretKey: METERED_SECRET_KEY,
    llm,
    aiOptions: { limits: { perDay: AI_DAILY_LIMIT } }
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
      llm
        ? `AI helper enabled (model ${AI_MODEL}).`
        : 'AI helper not configured (optional: set AI_API_KEY, e.g. a free Groq key).'
    );
    console.log(
      METERED_DOMAIN && METERED_SECRET_KEY
        ? 'TURN relay enabled via Metered.ca.'
        : 'Dedicated TURN relay not configured — voice falls back to PeerJS\'s default relays (optional: set METERED_DOMAIN and METERED_SECRET_KEY).'
    );
  });

  // A retired or misspelled model name is the most likely reason for the helper
  // to fail, so say so at startup rather than on the first request.
  if (llm) {
    llm.listModels().then((ids) => {
      if (!ids) return console.warn('AI helper: could not fetch the provider\'s model list to check the model names.');
      for (const name of [AI_MODEL, AI_FALLBACK_MODEL]) {
        if (name && !ids.includes(name)) console.warn(`AI helper: model "${name}" is not in the provider's current list. Set AI_MODEL / AI_FALLBACK_MODEL.`);
      }
    });
  }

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
