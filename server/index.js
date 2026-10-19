const { createApp } = require('./app');

const PORT = process.env.PORT || 1234;
const DB_DIR = process.env.DB_DIR || './rooms-db';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const METERED_DOMAIN = process.env.METERED_DOMAIN || '';
const METERED_SECRET_KEY = process.env.METERED_SECRET_KEY || '';

const { server } = createApp({
  dbDir: DB_DIR,
  allowedOrigin: ALLOWED_ORIGIN,
  supabaseUrl: SUPABASE_URL,
  supabaseAnonKey: SUPABASE_ANON_KEY,
  meteredDomain: METERED_DOMAIN,
  meteredSecretKey: METERED_SECRET_KEY
});

server.listen(PORT, () => {
  console.log(`Collab server listening on ws://localhost:${PORT}`);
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
