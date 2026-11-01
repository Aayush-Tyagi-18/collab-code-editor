// A tiny client for any OpenAI-compatible chat endpoint. The default is Groq's
// free tier, but Gemini (AI Studio), OpenRouter and others expose the same
// shape, so switching providers is a change of environment variables, not code.
//
// The API key stays on the server: the browser never sees it.
//
// fetchImpl is injectable so tests can supply a fake provider.
const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';

function createLlm({
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  model,
  fallbackModel = '',
  timeoutMs = 30000,
  reasoningEffort = '',
  fetchImpl = fetch,
  log = console
} = {}) {
  if (!apiKey || !model) return null; // not configured: the feature stays switched off

  const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;

  async function callModel(name, messages, { maxTokens, temperature }) {
    const body = { model: name, messages, max_tokens: maxTokens, temperature };
    // Only for providers/models that understand it (for example reasoning models
    // that otherwise spend most of the reply budget "thinking").
    if (reasoningEffort) body.reasoning_effort = reasoningEffort;
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (err) {
      log.error(`[ai] ${name}: could not reach the provider (${err && err.message})`);
      return { ok: false, reason: 'unavailable' }; // network failure or timeout
    }
    if (res.status === 429) return { ok: false, reason: 'rate_limited' };
    if (!res.ok) {
      // Say what the provider actually answered (never the key) so a bad model
      // name or key can be diagnosed from the server logs instead of guessed at.
      let detail = '';
      try {
        const data = await res.json();
        detail = String((data && data.error && (data.error.message || data.error)) || '').slice(0, 300);
      } catch {
        /* no JSON body */
      }
      log.error(`[ai] ${name}: provider answered HTTP ${res.status}${detail ? ` - ${detail}` : ''}`);
      if (res.status === 401 || res.status === 403) return { ok: false, reason: 'bad_key' };
      if (res.status === 404 || (res.status === 400 && /model/i.test(detail))) return { ok: false, reason: 'bad_model' };
      return { ok: false, reason: 'failed' };
    }
    let data;
    try {
      data = await res.json();
    } catch {
      log.error(`[ai] ${name}: the provider's answer was not valid JSON`);
      return { ok: false, reason: 'failed' };
    }
    const choice = data && data.choices && data.choices[0];
    const text = choice && choice.message && choice.message.content;
    if (typeof text !== 'string' || !text.trim()) {
      log.error(
        `[ai] ${name}: empty answer (finish_reason: ${(choice && choice.finish_reason) || 'unknown'}). ` +
          'Reasoning models can use the whole reply budget thinking; try a non-reasoning model or set AI_REASONING_EFFORT=low.'
      );
      return { ok: false, reason: 'failed' };
    }
    return { ok: true, text, model: name };
  }

  // { ok: true, text, model } or { ok: false, reason } where reason is one of
  // 'rate_limited' | 'unavailable' | 'bad_key' | 'bad_model' | 'failed'.
  // A free tier's per-model limit is easy to hit, and providers retire models,
  // so when the main model says "slow down" or no longer exists we try the
  // fallback model before giving up.
  return {
    model,
    // Ids of the models the provider offers right now (null if it can't say).
    // Used at startup to warn when a configured model has been retired.
    async listModels() {
      try {
        const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/models`, {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!res.ok) return null;
        const data = await res.json();
        return Array.isArray(data && data.data) ? data.data.map((m) => String(m.id).replace(/^models\//, '')) : null;
      } catch {
        return null;
      }
    },
    async chat(messages, { maxTokens = 1500, temperature = 0.2 } = {}) {
      const first = await callModel(model, messages, { maxTokens, temperature });
      const retryable = first.reason === 'rate_limited' || first.reason === 'bad_model';
      if (retryable && fallbackModel && fallbackModel !== model) {
        return callModel(fallbackModel, messages, { maxTokens, temperature });
      }
      return first;
    }
  };
}

module.exports = { createLlm, DEFAULT_BASE_URL };
