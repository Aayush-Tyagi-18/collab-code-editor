const test = require('node:test');
const assert = require('node:assert');
const { createLlm } = require('./llm');

const okBody = (text) => ({ choices: [{ message: { content: text } }] });
const quiet = { error() {}, warn() {} };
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
  assert.deepStrictEqual(await createLlm({ apiKey: 'k', model: 'a', fetchImpl: limited, log: quiet }).chat([]), {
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

test('a retired model (404, or 400 naming the model) is reported as bad_model, and the log says what the provider said', async () => {
  const logged = [];
  const log = { error: (m) => logged.push(m) };
  for (const [status, message] of [[404, 'The model `gone` does not exist'], [400, 'model_decommissioned: gone has been shut down']]) {
    logged.length = 0;
    const llm = createLlm({
      apiKey: 'secret-key',
      model: 'gone',
      fetchImpl: async () => reply(status, { error: { message } }),
      log
    });
    assert.deepStrictEqual(await llm.chat([]), { ok: false, reason: 'bad_model' });
    assert.match(logged.join('\n'), new RegExp(`HTTP ${status}`));
    assert.match(logged.join('\n'), /gone/);
    assert.doesNotMatch(logged.join('\n'), /secret-key/); // the key never reaches the logs
  }
});

test('a rejected key (401/403) is reported as bad_key', async () => {
  for (const status of [401, 403]) {
    const llm = createLlm({ apiKey: 'k', model: 'a', fetchImpl: async () => reply(status, { error: { message: 'Invalid API Key' } }), log: quiet });
    assert.deepStrictEqual(await llm.chat([]), { ok: false, reason: 'bad_key' });
  }
});

test('an unrelated 400 stays a plain failure', async () => {
  const llm = createLlm({ apiKey: 'k', model: 'a', fetchImpl: async () => reply(400, { error: { message: 'bad parameter' } }), log: quiet });
  assert.deepStrictEqual(await llm.chat([]), { ok: false, reason: 'failed' });
});

test('when the main model has been retired, the fallback model is tried', async () => {
  const tried = [];
  const llm = createLlm({
    apiKey: 'k',
    model: 'retired',
    fallbackModel: 'current',
    log: quiet,
    fetchImpl: async (u, o) => {
      const m = JSON.parse(o.body).model;
      tried.push(m);
      return m === 'retired' ? reply(404, { error: { message: 'model not found' } }) : reply(200, okBody('works'));
    }
  });
  assert.deepStrictEqual(await llm.chat([]), { ok: true, text: 'works', model: 'current' });
  assert.deepStrictEqual(tried, ['retired', 'current']);
});

test('an empty answer is logged with its finish reason, with a hint about reasoning models', async () => {
  const logged = [];
  const llm = createLlm({
    apiKey: 'k',
    model: 'a',
    log: { error: (m) => logged.push(m) },
    fetchImpl: async () => reply(200, { choices: [{ message: { content: '' }, finish_reason: 'length' }] })
  });
  assert.deepStrictEqual(await llm.chat([]), { ok: false, reason: 'failed' });
  assert.match(logged.join(' '), /finish_reason: length/);
  assert.match(logged.join(' '), /reasoning/i);
});

test('reasoning_effort is sent only when configured', async () => {
  const bodies = [];
  const fetchImpl = async (u, o) => (bodies.push(JSON.parse(o.body)), reply(200, okBody('x')));
  await createLlm({ apiKey: 'k', model: 'a', fetchImpl }).chat([]);
  await createLlm({ apiKey: 'k', model: 'a', reasoningEffort: 'low', fetchImpl }).chat([]);
  assert.ok(!('reasoning_effort' in bodies[0]));
  assert.strictEqual(bodies[1].reasoning_effort, 'low');
});

test('listModels returns the provider\'s current model ids (stripping a "models/" prefix), or null', async () => {
  let seenUrl;
  const llm = createLlm({
    apiKey: 'k',
    model: 'a',
    fetchImpl: async (u) => ((seenUrl = u), reply(200, { data: [{ id: 'openai/gpt-oss-120b' }, { id: 'models/gemini-x' }] }))
  });
  assert.deepStrictEqual(await llm.listModels(), ['openai/gpt-oss-120b', 'gemini-x']);
  assert.strictEqual(seenUrl, 'https://api.groq.com/openai/v1/models');
  assert.strictEqual(await createLlm({ apiKey: 'k', model: 'a', fetchImpl: async () => reply(500, {}) }).listModels(), null);
  assert.strictEqual(await createLlm({ apiKey: 'k', model: 'a', fetchImpl: async () => { throw new Error('x'); } }).listModels(), null);
  assert.strictEqual(await createLlm({ apiKey: 'k', model: 'a', fetchImpl: async () => reply(200, {}) }).listModels(), null);
});
