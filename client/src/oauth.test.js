import { describe, it, expect, vi } from 'vitest';
import { OAUTH_PROVIDERS, describeOAuthError, startOAuth } from './oauth.js';

const clientWith = (impl) => ({ auth: { signInWithOAuth: vi.fn(impl) } });

describe('providers', () => {
  it('offers GitHub and Google, each with a label', () => {
    expect(OAUTH_PROVIDERS.map((p) => p.id)).toEqual(['github', 'google']);
    for (const p of OAUTH_PROVIDERS) expect(p.label).toMatch(/^Continue with /);
  });
});

describe('startOAuth', () => {
  it('asks Supabase to sign in with the chosen provider and return to the site root', async () => {
    const client = clientWith(async () => ({ data: {}, error: null }));
    const res = await startOAuth(client, 'github', 'https://collab.example');
    expect(res).toEqual({ ok: true });
    expect(client.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'github',
      options: { redirectTo: 'https://collab.example' }
    });
  });

  it('never puts an invite path in redirectTo (invites are remembered separately)', async () => {
    const client = clientWith(async () => ({ error: null }));
    await startOAuth(client, 'google', 'https://collab.example');
    expect(client.auth.signInWithOAuth.mock.calls[0][0].options.redirectTo).not.toMatch(/\/r\//);
  });

  it('defaults to this site\'s own origin', async () => {
    const client = clientWith(async () => ({ error: null }));
    await startOAuth(client, 'google');
    expect(client.auth.signInWithOAuth.mock.calls[0][0].options.redirectTo).toBe(window.location.origin);
  });

  it('reports an error returned by Supabase', async () => {
    const client = clientWith(async () => ({ error: { message: 'Something broke' } }));
    expect(await startOAuth(client, 'github')).toEqual({ ok: false, error: 'Something broke' });
  });

  it('turns "provider is not enabled" into a plain message', async () => {
    const client = clientWith(async () => ({
      error: { message: 'Unsupported provider: provider is not enabled' }
    }));
    const res = await startOAuth(client, 'google');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/isn't turned on yet/);
  });

  it('does not throw if the call itself throws (for example, offline)', async () => {
    const client = clientWith(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await startOAuth(client, 'github')).toMatchObject({ ok: false, error: 'Failed to fetch' });
  });
});

describe('describeOAuthError', () => {
  it('has a fallback for an empty error', () => {
    expect(describeOAuthError(undefined)).toMatch(/try again/i);
    expect(describeOAuthError({})).toMatch(/try again/i);
  });
});
