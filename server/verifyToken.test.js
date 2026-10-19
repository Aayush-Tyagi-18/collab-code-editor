const test = require('node:test');
const assert = require('node:assert');
const { verifyToken } = require('./verifyToken');

test('returns false when the url is missing', async () => {
  assert.strictEqual(await verifyToken('tok', { url: '', anonKey: 'key' }), false);
});

test('returns false when the anon key is missing', async () => {
  assert.strictEqual(await verifyToken('tok', { url: 'https://x', anonKey: '' }), false);
});

test('returns false when the token is missing', async () => {
  assert.strictEqual(await verifyToken('', { url: 'https://x', anonKey: 'key' }), false);
});

test('returns true for a confirmed user', async () => {
  const fakeFetch = async () => ({
    ok: true,
    json: async () => ({ id: 'u1', email_confirmed_at: '2026-01-01T00:00:00Z' })
  });
  assert.strictEqual(
    await verifyToken('tok', { url: 'https://x', anonKey: 'key', fetchImpl: fakeFetch }),
    true
  );
});

test('returns false for an unconfirmed user', async () => {
  const fakeFetch = async () => ({
    ok: true,
    json: async () => ({ id: 'u2', email_confirmed_at: null })
  });
  assert.strictEqual(
    await verifyToken('tok', { url: 'https://x', anonKey: 'key', fetchImpl: fakeFetch }),
    false
  );
});

test('returns false when Supabase responds non-ok (bad token)', async () => {
  const fakeFetch = async () => ({ ok: false, json: async () => ({ error: 'invalid' }) });
  assert.strictEqual(
    await verifyToken('tok', { url: 'https://x', anonKey: 'key', fetchImpl: fakeFetch }),
    false
  );
});

test('returns false when the network call itself throws', async () => {
  const fakeFetch = async () => {
    throw new Error('network down');
  };
  assert.strictEqual(
    await verifyToken('tok', { url: 'https://x', anonKey: 'key', fetchImpl: fakeFetch }),
    false
  );
});

test('sends the token and anon key in the expected headers', async () => {
  let seenHeaders;
  const fakeFetch = async (url, opts) => {
    seenHeaders = opts.headers;
    return { ok: true, json: async () => ({ email_confirmed_at: '2026-01-01' }) };
  };
  await verifyToken('my-token', { url: 'https://x', anonKey: 'my-anon-key', fetchImpl: fakeFetch });
  assert.strictEqual(seenHeaders.Authorization, 'Bearer my-token');
  assert.strictEqual(seenHeaders.apikey, 'my-anon-key');
});

const { getVerifiedUser, createUserLookup } = require('./verifyToken');

const okResponse = (user) => async () => ({ ok: true, json: async () => user });

test('getVerifiedUser returns the id and email of a confirmed account', async () => {
  const user = await getVerifiedUser('tok', {
    url: 'https://x',
    anonKey: 'key',
    fetchImpl: okResponse({ id: 'u1', email: 'a@b.com', email_confirmed_at: '2026-01-01', extra: 'ignored' })
  });
  assert.deepStrictEqual(user, { id: 'u1', email: 'a@b.com' });
});

test('getVerifiedUser rejects an unconfirmed account', async () => {
  const user = await getVerifiedUser('tok', {
    url: 'https://x',
    anonKey: 'key',
    fetchImpl: okResponse({ id: 'u1', email_confirmed_at: null })
  });
  assert.strictEqual(user, null);
});

test('getVerifiedUser rejects a response with no id (ownership is keyed on it)', async () => {
  const user = await getVerifiedUser('tok', {
    url: 'https://x',
    anonKey: 'key',
    fetchImpl: okResponse({ email_confirmed_at: '2026-01-01' })
  });
  assert.strictEqual(user, null);
});

test('createUserLookup caches a successful lookup', async () => {
  let calls = 0;
  const lookup = createUserLookup({
    url: 'https://x',
    anonKey: 'key',
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, json: async () => ({ id: 'u1', email_confirmed_at: '2026-01-01' }) };
    }
  });
  await lookup('tok');
  await lookup('tok');
  assert.strictEqual(calls, 1);
});

test('createUserLookup asks again once the cache entry has expired', async () => {
  let calls = 0;
  let t = 0;
  const lookup = createUserLookup({
    url: 'https://x',
    anonKey: 'key',
    ttlMs: 1000,
    now: () => t,
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, json: async () => ({ id: 'u1', email_confirmed_at: '2026-01-01' }) };
    }
  });
  await lookup('tok');
  t = 1001;
  await lookup('tok');
  assert.strictEqual(calls, 2);
});

test('createUserLookup never caches a failure', async () => {
  let calls = 0;
  const lookup = createUserLookup({
    url: 'https://x',
    anonKey: 'key',
    fetchImpl: async () => {
      calls += 1;
      return { ok: false, json: async () => ({}) };
    }
  });
  assert.strictEqual(await lookup('bad'), null);
  assert.strictEqual(await lookup('bad'), null);
  assert.strictEqual(calls, 2);
});

test('createUserLookup stays within its size cap', async () => {
  const lookup = createUserLookup({
    url: 'https://x',
    anonKey: 'key',
    maxEntries: 2,
    fetchImpl: async (u, o) => ({
      ok: true,
      json: async () => ({ id: o.headers.Authorization, email_confirmed_at: '2026-01-01' })
    })
  });
  for (const t of ['a', 'b', 'c', 'd']) await lookup(t); // must not throw or grow without bound
  assert.deepStrictEqual((await lookup('d')).id, 'Bearer d');
});
