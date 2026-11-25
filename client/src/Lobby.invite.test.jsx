import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

vi.mock('./supabaseClient.js', () => ({ supabase: { auth: { signOut: vi.fn() } } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

import Lobby from './Lobby.jsx';
import { saveRecentRoom } from './roomHistory.js';

const session = { user: { email: 'me@example.com' }, access_token: 'tok-1' };
const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

let routes;
let fetchMock;

beforeEach(() => {
  localStorage.clear();
  routes = {};
  fetchMock = vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${new URL(url).pathname}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected request: ${key}`);
    return route;
  });
  globalThis.fetch = fetchMock;
});
afterEach(cleanup);

function setup(props = {}) {
  const onEnter = vi.fn();
  const onInviteDone = vi.fn();
  render(<Lobby onEnter={onEnter} onInviteDone={onInviteDone} authSession={session} inviteRoom="abc234" {...props} />);
  return { onEnter, onInviteDone };
}
const joinBodies = () => fetchMock.mock.calls.filter(([, o]) => o && o.body).map(([, o]) => JSON.parse(o.body));

describe('opening an invite link', () => {
  it('offers to join that room, in place of the usual start/join controls', () => {
    setup();
    expect(screen.getByText('abc234')).toBeTruthy();
    expect(screen.getByText('Join room')).toBeTruthy();
    expect(screen.queryByText('Start a coding room')).toBeNull();
    expect(screen.queryByText('Start a study room')).toBeNull();
    expect(screen.queryByPlaceholderText('room code')).toBeNull();
  });

  it('does not hide the name field, so guests can say who they are', () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText('e.g. Jamie'), { target: { value: 'Sam' } });
    expect(screen.getByPlaceholderText('e.g. Jamie').value).toBe('Sam');
  });

  it('shows no invite card without an invite', () => {
    setup({ inviteRoom: null });
    expect(screen.getByText('Start a coding room')).toBeTruthy();
    expect(screen.getByText('Start a study room')).toBeTruthy();
    expect(screen.queryByText('Join room')).toBeNull();
    expect(screen.queryByText(/invited/i)).toBeNull();
  });

  it('joins through the same server door, with the name typed, and goes in when the room is open', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'allowed' });
    const { onEnter } = setup();
    fireEvent.change(screen.getByPlaceholderText('e.g. Jamie'), { target: { value: 'Sam' } });
    fireEvent.click(screen.getByText('Join room'));
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].room).toBe('abc234');
    expect(onEnter.mock.calls[0][0].user.name).toBe('Sam');
    expect(joinBodies()).toEqual([{ name: 'Sam' }]);
  });

  it('an invite to a study room lands the guest in a study room', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'allowed', kind: 'study' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('Join room'));
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].kind).toBe('study');
  });

  it('a locked room still makes the guest wait for the host (an invite is not a key)', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'pending' });
    routes['GET /rooms/abc234/access'] = reply(200, { status: 'pending' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('Join room'));
    expect(await screen.findByText('Waiting for the host')).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('says so when the link points at a room that does not exist', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'not-found' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('Join room'));
    expect(await screen.findByText(/doesn't exist/)).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
    expect(screen.getByText('Join room')).toBeTruthy(); // still able to retry or leave
  });

  it('reports a refusal from the host', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'denied' });
    setup();
    fireEvent.click(screen.getByText('Join room'));
    expect(await screen.findByText(/declined/)).toBeTruthy();
  });

  it('"Go to the lobby instead" dismisses the invite without joining anything', () => {
    const { onEnter, onInviteDone } = setup();
    fireEvent.click(screen.getByText('Go to the lobby instead'));
    expect(onInviteDone).toHaveBeenCalledTimes(1);
    expect(onEnter).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hides the recent-rooms list while an invite is showing', () => {
    saveRecentRoom('old123');
    setup();
    expect(screen.queryByText('old123')).toBeNull();
  });
});
