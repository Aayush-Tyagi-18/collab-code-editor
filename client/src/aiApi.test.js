import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getAiStatus, askAi } from './aiApi.js';

const ctx = { baseUrl: 'http://server', token: 'tok-1' };
let fetchMock;
beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ enabled: true }) });
  globalThis.fetch = fetchMock;
});

describe('aiApi', () => {
  it('asks the server whether the helper is set up, with the login token in a header', async () => {
    const res = await getAiStatus(ctx);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('http://server/ai/status');
    expect(opts.method).toBe('GET');
    expect(opts.headers.Authorization).toBe('Bearer tok-1');
    expect(res.data).toEqual({ enabled: true });
  });

  it('sends the mode, the prompt and which file, and nothing else (the server reads the code itself)', async () => {
    await askAi(ctx, 'abc234', { mode: 'edit', prompt: 'add comments', fileId: 'main', code: 'SHOULD NOT BE SENT' });
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('http://server/rooms/abc234/ai');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body)).toEqual({ mode: 'edit', prompt: 'add comments', fileId: 'main' });
  });

  it('encodes unusual room codes', async () => {
    await askAi(ctx, 'a b', { mode: 'ask', prompt: 'x', fileId: 'f' });
    expect(fetchMock.mock.calls[0][0]).toBe('http://server/rooms/a%20b/ai');
  });

  it('reports a network failure as status 0 instead of throwing', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(await askAi(ctx, 'r', { mode: 'ask', prompt: 'x', fileId: 'f' })).toEqual({ ok: false, status: 0, data: null });
  });
});
