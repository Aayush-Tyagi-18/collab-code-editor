const test = require('node:test');
const assert = require('node:assert');
const { createLlm } = require('./llm');

const okBody = (text) => ({ choices: [{ message: { content: text } }] });
const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

test('is switched off (null) without a key or a model', () => {
  assert.strictEqual(createLlm({ apiKey: '', model: 'm' }), null);
  assert.strictEqual(createLlm({ apiKey: 'k', model: '' }), null);
  assert.strictEqual(createLlm({}), null);
});

test('sends an OpenAI-style request with the key in the header, not the body', async () => {
  let seen;
  const llm = createLlm({
    apiKey: 'secret',
    model: 'big',
    fetchImpl: async (url, opts) => {
      seen = { url, opts, body: JSON.parse(opts.body) };
      return reply(200, okBody('hi'));
    }
  });
  const res = await llm.chat([{ role: 'user', content: 'x' }], { maxTokens: 123 });
  assert.deepStrictEqual(res, { ok: true, text: 'hi', model: 'big' });
  assert.strictEqual(seen.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.strictEqual(seen.opts.headers.Authorization, 'Bearer secret');
  assert.strictEqual(seen.body.model, 'big');
  assert.strictEqual(seen.body.max_tokens, 123);
  assert.ok(!seen.opts.body.includes('secret'));
});

test('another provider is just a different base URL', async () => {
  let url;
  const llm = createLlm({
    apiKey: 'k',
    model: 'm',
    baseUrl: 'https://example.test/v1/',
    fetchImpl: async (u) => ((url = u), reply(200, okBody('ok')))
  });
  await llm.chat([]);
  assert.strictEqual(url, 'https://example.test/v1/chat/completions');
});

test('when the main model is rate limited, it tries the smaller fallback model', async () => {
  const tried = [];
  const llm = createLlm({
    apiKey: 'k',
    model: 'big',
    fallbackModel: 'small',
    fetchImpl: async (u, o) => {
      const m = JSON.parse(o.body).model;
      tried.push(m);
      return m === 'big' ? reply(429, {}) : reply(200, okBody('from small'));
    }
  });
  assert.deepStrictEqual(await llm.chat([]), { ok: true, text: 'from small', model: 'small' });
  assert.deepStrictEqual(tried, ['big', 'small']);
});

test('reports rate limiting when there is no fallback, or the fallback is limited too', async () => {
  const limited = async () => reply(429, {});
  assert.deepStrictEqual(await createLlm({ apiKey: 'k', model: 'a', fetchImpl: limited }).chat([]), {
    ok: false,
    reason: 'rate_limited'
  });
  assert.deepStrictEqual(
    await createLlm({ apiKey: 'k', model: 'a', fallbackModel: 'b', fetchImpl: limited }).chat([]),
    { ok: false, reason: 'rate_limited' }
  );
});

test('other failures are reported without trying the fallback', async () => {
  let calls = 0;
  const llm = createLlm({
    apiKey: 'k',
    model: 'a',
    fallbackModel: 'b',
    fetchImpl: async () => (calls++, reply(500, {}))
  });
  assert.deepStrictEqual(await llm.chat([]), { ok: false, reason: 'failed' });
  assert.strictEqual(calls, 1);
});

test('a network error or timeout is "unavailable", never a thrown error', async () => {
  const llm = createLlm({
    apiKey: 'k',
    model: 'a',
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    }
  });
  assert.deepStrictEqual(await llm.chat([]), { ok: false, reason: 'unavailable' });
});

test('an empty or malformed answer counts as a failure', async () => {
  for (const data of [{}, { choices: [] }, okBody(''), okBody('   '), { choices: [{ message: {} }] }]) {
    const llm = createLlm({ apiKey: 'k', model: 'a', fetchImpl: async () => reply(200, data) });
    assert.deepStrictEqual(await llm.chat([]), { ok: false, reason: 'failed' });
  }
  const badJson = createLlm({
    apiKey: 'k',
    model: 'a',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('x');
      }
    })
  });
  assert.deepStrictEqual(await badJson.chat([]), { ok: false, reason: 'failed' });
});
