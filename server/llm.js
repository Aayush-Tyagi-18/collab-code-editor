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
  fetchImpl = fetch
} = {}) {
  if (!apiKey || !model) return null; // not configured: the feature stays switched off

  const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;

  async function callModel(name, messages, { maxTokens, temperature }) {
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: name, messages, max_tokens: maxTokens, temperature }),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch {
      return { ok: false, reason: 'unavailable' }; // network failure or timeout
    }
    if (res.status === 429) return { ok: false, reason: 'rate_limited' };
    if (!res.ok) return { ok: false, reason: 'failed' };
    let data;
    try {
      data = await res.json();
    } catch {
      return { ok: false, reason: 'failed' };
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'failed' };
    return { ok: true, text, model: name };
  }

  // { ok: true, text, model } or { ok: false, reason: 'rate_limited' | 'unavailable' | 'failed' }.
  // A free tier's per-model limit is easy to hit, so when the main model says
  // "slow down" we try the smaller fallback model before giving up.
  return {
    model,
    async chat(messages, { maxTokens = 1500, temperature = 0.2 } = {}) {
      const first = await callModel(model, messages, { maxTokens, temperature });
      if (first.reason === 'rate_limited' && fallbackModel && fallbackModel !== model) {
        return callModel(fallbackModel, messages, { maxTokens, temperature });
      }
      return first;
    }
  };
}

module.exports = { createLlm, DEFAULT_BASE_URL };
