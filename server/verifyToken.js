// Verifies a Supabase access token by asking Supabase itself who it
// belongs to. Using the anon key (not the service_role key) is
// deliberate -- this only ever needs to answer "is this token valid and
// is the email confirmed?", never anything more privileged.
//
// fetchImpl is injectable so tests can supply a fake Supabase response
// instead of hitting the real network.

async function fetchConfirmedUser(token, { url, anonKey, fetchImpl = fetch } = {}) {
  if (!url || !anonKey || !token) return null;
  try {
    const res = await fetchImpl(`${url}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: anonKey
      }
    });
    if (!res.ok) return null;
    const user = await res.json();
    return user && user.email_confirmed_at ? user : null;
  } catch {
    return null;
  }
}

// True if the token belongs to a confirmed account.
async function verifyToken(token, opts) {
  return (await fetchConfirmedUser(token, opts)) !== null;
}

// The confirmed account behind a token as { id, email }, or null. Room
// ownership is keyed on this id, so a response without one is rejected.
async function getVerifiedUser(token, opts) {
  const user = await fetchConfirmedUser(token, opts);
  return user && user.id ? { id: user.id, email: user.email || '' } : null;
}

// Wraps getVerifiedUser with a short cache. The owner's screen and every
// waiting guest poll the server every few seconds; without this each poll
// would be a round trip to Supabase. Only successes are cached, and for a
// short time, so a revoked session stops working within ttlMs.
function createUserLookup({ ttlMs = 60000, maxEntries = 500, now = Date.now, ...opts } = {}) {
  const cache = new Map(); // token -> { user, expires }
  return async function lookup(token) {
    if (!token) return null;
    const hit = cache.get(token);
    if (hit && hit.expires > now()) return hit.user;
    cache.delete(token);

    const user = await getVerifiedUser(token, opts);
    if (user) {
      if (cache.size >= maxEntries) {
        for (const [t, v] of cache) if (v.expires <= now()) cache.delete(t);
        if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
      }
      cache.set(token, { user, expires: now() + ttlMs });
    }
    return user;
  };
}

module.exports = { verifyToken, getVerifiedUser, createUserLookup };
