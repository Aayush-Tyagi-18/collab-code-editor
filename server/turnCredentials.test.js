const test = require('node:test');
const assert = require('node:assert');
const { getTurnIceServers } = require('./turnCredentials');

test('returns null when domain is missing', async () => {
  const result = await getTurnIceServers({ domain: '', secretKey: 'k' });
  assert.strictEqual(result, null);
});

test('returns null when secretKey is missing', async () => {
  const result = await getTurnIceServers({ domain: 'app', secretKey: '' });
  assert.strictEqual(result, null);
});

test('returns null when the create-credential call fails', async () => {
  const fetchImpl = async () => ({ ok: false, json: async () => ({}) });
  const result = await getTurnIceServers({ domain: 'app', secretKey: 'k', fetchImpl });
  assert.strictEqual(result, null);
});

test('returns null when the create-credential response has no apiKey', async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ username: 'x' }) });
  const result = await getTurnIceServers({ domain: 'app', secretKey: 'k', fetchImpl });
  assert.strictEqual(result, null);
});

test('returns null when the ice-servers fetch fails', async () => {
  let call = 0;
  const fetchImpl = async () => {
    call += 1;
    if (call === 1) return { ok: true, json: async () => ({ apiKey: 'abc' }) };
    return { ok: false, json: async () => ({}) };
  };
  const result = await getTurnIceServers({ domain: 'app', secretKey: 'k', fetchImpl });
  assert.strictEqual(result, null);
});

test('returns the ICE servers array on success', async () => {
  const fakeIceServers = [
    { urls: 'stun:stun.relay.metered.ca:80' },
    { urls: 'turn:global.relay.metered.ca:80', username: 'u', credential: 'p' }
  ];
  let call = 0;
  const fetchImpl = async () => {
    call += 1;
    if (call === 1) return { ok: true, json: async () => ({ apiKey: 'abc', username: 'u', password: 'p' }) };
    return { ok: true, json: async () => fakeIceServers };
  };
  const result = await getTurnIceServers({ domain: 'app', secretKey: 'k', fetchImpl });
  assert.deepStrictEqual(result, fakeIceServers);
});

test('returns null if the ice-servers response is not an array', async () => {
  let call = 0;
  const fetchImpl = async () => {
    call += 1;
    if (call === 1) return { ok: true, json: async () => ({ apiKey: 'abc' }) };
    return { ok: true, json: async () => ({ error: 'Invalid API Key' }) };
  };
  const result = await getTurnIceServers({ domain: 'app', secretKey: 'k', fetchImpl });
  assert.strictEqual(result, null);
});

test('passes expiryInSeconds and the secretKey through correctly', async () => {
  let seenUrl, seenBody;
  const fetchImpl = async (url, opts) => {
    if (opts?.method === 'POST') {
      seenUrl = url;
      seenBody = JSON.parse(opts.body);
      return { ok: true, json: async () => ({ apiKey: 'abc' }) };
    }
    return { ok: true, json: async () => [] };
  };
  await getTurnIceServers({ domain: 'myapp', secretKey: 'topsecret', expirySeconds: 1800, fetchImpl });
  assert.match(seenUrl, /^https:\/\/myapp\.metered\.live\/api\/v1\/turn\/credential\?secretKey=topsecret$/);
  assert.strictEqual(seenBody.expiryInSeconds, 1800);
});
