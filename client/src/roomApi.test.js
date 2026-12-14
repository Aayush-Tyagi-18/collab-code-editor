import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createRoom,
  joinRoom,
  getAccess,
  getRoomState,
  updateSettings,
  decideRequest,
  describeFailure,
  listProjects,
  setMemberRole,
  removeMember,
  unblockMember
} from './roomApi.js';

const ctx = { baseUrl: 'http://server', token: 'tok-123' };
let fetchMock;

beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ hello: 'world' }) });
  globalThis.fetch = fetchMock;
});

const lastCall = () => fetchMock.mock.calls.at(-1);

describe('requests', () => {
  it('sends the login token as a bearer header, never in the URL', async () => {
    await getRoomState(ctx, 'abc123');
    const [url, opts] = lastCall();
    expect(url).toBe('http://server/rooms/abc123/state');
    expect(opts.headers.Authorization).toBe('Bearer tok-123');
    expect(url).not.toContain('tok-123');
  });

  it('createRoom POSTs to /rooms, as a coding room unless told otherwise', async () => {
    await createRoom(ctx);
    const [url, opts] = lastCall();
    expect(url).toBe('http://server/rooms');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body)).toEqual({ kind: 'code' });
  });

  it('createRoom can ask for a study room', async () => {
    await createRoom(ctx, 'study');
    expect(JSON.parse(lastCall()[1].body)).toEqual({ kind: 'study' });
  });

  it('joinRoom sends the display name as JSON', async () => {
    await joinRoom(ctx, 'abc123', 'Jamie');
    const [url, opts] = lastCall();
    expect(url).toBe('http://server/rooms/abc123/join');
    expect(opts.method).toBe('POST');
    expect(opts.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(opts.body)).toEqual({ name: 'Jamie' });
  });

  it('getAccess is a GET', async () => {
    await getAccess(ctx, 'abc123');
    expect(lastCall()[1].method).toBe('GET');
    expect(lastCall()[0]).toBe('http://server/rooms/abc123/access');
  });

  it('updateSettings POSTs only the settings given', async () => {
    await updateSettings(ctx, 'abc123', { locked: true });
    const [url, opts] = lastCall();
    expect(url).toBe('http://server/rooms/abc123/settings');
    expect(JSON.parse(opts.body)).toEqual({ locked: true });
  });

  it('decideRequest targets the right person and decision', async () => {
    await decideRequest(ctx, 'abc123', 'u-1', 'admit');
    expect(lastCall()[0]).toBe('http://server/rooms/abc123/requests/u-1/admit');
    await decideRequest(ctx, 'abc123', 'u-1', 'deny');
    expect(lastCall()[0]).toBe('http://server/rooms/abc123/requests/u-1/deny');
  });

  it('encodes unusual characters in codes and ids', async () => {
    await getRoomState(ctx, 'a b/c');
    expect(lastCall()[0]).toBe('http://server/rooms/a%20b%2Fc/state');
  });
});

describe('results', () => {
  it('returns ok, status and parsed data', async () => {
    expect(await getRoomState(ctx, 'r')).toEqual({ ok: true, status: 200, data: { hello: 'world' } });
  });

  it('reports a server error without throwing', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: 'nope' }) });
    expect(await getRoomState(ctx, 'r')).toEqual({ ok: false, status: 403, data: { error: 'nope' } });
  });

  it('turns a network failure into status 0 instead of throwing', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await getRoomState(ctx, 'r')).toEqual({ ok: false, status: 0, data: null });
  });

  it('copes with a response that has no JSON body', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError('Unexpected end of JSON input');
      }
    });
    expect(await getRoomState(ctx, 'r')).toEqual({ ok: false, status: 502, data: null });
  });
});

describe('describeFailure', () => {
  it('explains a network problem', () => {
    expect(describeFailure({ status: 0, data: null })).toMatch(/reach the server/i);
  });
  it('explains an expired session', () => {
    expect(describeFailure({ status: 401, data: null })).toMatch(/sign in again/i);
  });
  it("prefers the server's own message", () => {
    expect(describeFailure({ status: 429, data: { error: 'Slow down.' } })).toBe('Slow down.');
  });
  it('falls back to a generic message', () => {
    expect(describeFailure({ status: 500, data: null })).toMatch(/try again/i);
    expect(describeFailure({ status: 500, data: null }, 'Custom fallback')).toBe('Custom fallback');
  });
});

describe('projects', () => {
  it('createRoom can make a project, sending the name and the owner\'s own name along with the kind', async () => {
    await createRoom(ctx, 'project', { name: 'Capstone', ownerName: 'Jamie' });
    const [url, opts] = lastCall();
    expect(url).toBe('http://server/rooms');
    expect(JSON.parse(opts.body)).toEqual({ kind: 'project', name: 'Capstone', ownerName: 'Jamie' });
  });

  it('the extras can never override the kind', async () => {
    await createRoom(ctx, 'study', { name: 'x' });
    expect(JSON.parse(lastCall()[1].body).kind).toBe('study');
  });

  it('listProjects is a GET of /projects with the login in a header', async () => {
    await listProjects(ctx);
    const [url, opts] = lastCall();
    expect(url).toBe('http://server/projects');
    expect(opts.method).toBe('GET');
    expect(opts.headers.Authorization).toBe('Bearer tok-123');
  });

  it('role, remove and unblock go to the right member', async () => {
    await setMemberRole(ctx, 'abc123', 'u-1', 'viewer');
    expect(lastCall()[0]).toBe('http://server/rooms/abc123/members/u-1/role');
    expect(JSON.parse(lastCall()[1].body)).toEqual({ role: 'viewer' });
    await removeMember(ctx, 'abc123', 'u-1');
    expect(lastCall()[0]).toBe('http://server/rooms/abc123/members/u-1/remove');
    expect(lastCall()[1].method).toBe('POST');
    await unblockMember(ctx, 'abc123', 'u-1');
    expect(lastCall()[0]).toBe('http://server/rooms/abc123/members/u-1/unblock');
  });

  it('odd characters in an id are encoded', async () => {
    await removeMember(ctx, 'abc123', 'a/b c');
    expect(lastCall()[0]).toBe('http://server/rooms/abc123/members/a%2Fb%20c/remove');
  });
});
