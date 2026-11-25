import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import WaitingRoom from './WaitingRoom.jsx';

let accessStatus;
let fetchMock;

beforeEach(() => {
  vi.useFakeTimers();
  accessStatus = { ok: true, status: 'pending' };
  fetchMock = vi.fn(async (url, opts) => {
    if (String(url).endsWith('/access')) {
      if (!accessStatus.ok) throw new TypeError('offline');
      return { ok: true, status: 200, json: async () => ({ status: accessStatus.status }) };
    }
    return { ok: true, status: 200, json: async () => ({ status: 'pending' }) }; // the re-knock
  });
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const accessCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/access')).length;
const tick = (ms) => act(async () => vi.advanceTimersByTimeAsync(ms));

function setup(extra = {}) {
  const onAllowed = vi.fn();
  const onCancel = vi.fn();
  render(
    <WaitingRoom
      room="abc123"
      name="Jamie"
      baseUrl="http://s"
      token="tok"
      onAllowed={onAllowed}
      onCancel={onCancel}
      {...extra}
    />
  );
  return { onAllowed, onCancel };
}

describe('WaitingRoom', () => {
  it('tells the person they are waiting for the host', async () => {
    setup();
    await tick(0);
    expect(screen.getByText('Waiting for the host')).toBeTruthy();
  });

  it('keeps asking, and lets them in as soon as the host says yes', async () => {
    const { onAllowed } = setup();
    await tick(0);
    await tick(2000);
    expect(onAllowed).not.toHaveBeenCalled();
    accessStatus.status = 'allowed';
    await tick(2000);
    expect(onAllowed).toHaveBeenCalledTimes(1);
  });

  it('tells the lobby what kind of room they were let into', async () => {
    const { onAllowed } = setup();
    fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ status: 'allowed', kind: 'study' }) }));
    await tick(2000);
    expect(onAllowed).toHaveBeenCalledWith('study');
  });

  it('lets them in only once, however long the page stays open afterwards', async () => {
    const { onAllowed } = setup();
    accessStatus.status = 'allowed';
    await tick(0);
    await tick(10000);
    expect(onAllowed).toHaveBeenCalledTimes(1);
  });

  it('shows the host\'s refusal and stops asking', async () => {
    const { onAllowed } = setup();
    accessStatus.status = 'denied';
    await tick(0);
    expect(screen.getByText('Not this time')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/declined/i);
    const calls = accessCalls();
    await tick(10000);
    expect(accessCalls()).toBe(calls);
    expect(onAllowed).not.toHaveBeenCalled();
  });

  it('says so when the room no longer exists', async () => {
    setup();
    accessStatus.status = 'not-found';
    await tick(0);
    expect(screen.getByText('Room not found')).toBeTruthy();
  });

  it('knocks again if the server lost their request (for example after a restart)', async () => {
    setup();
    accessStatus.status = 'locked';
    await tick(0);
    const join = fetchMock.mock.calls.find(([u, o]) => String(u).endsWith('/join') && o.method === 'POST');
    expect(join).toBeTruthy();
    expect(JSON.parse(join[1].body)).toEqual({ name: 'Jamie' });
  });

  it('carries on waiting through a network hiccup', async () => {
    const { onAllowed } = setup();
    accessStatus = { ok: false };
    await tick(0);
    await tick(2000);
    expect(screen.getByText('Waiting for the host')).toBeTruthy();
    accessStatus = { ok: true, status: 'allowed' };
    await tick(2000);
    expect(onAllowed).toHaveBeenCalledTimes(1);
  });

  it('cancel goes back, and nothing keeps polling afterwards', async () => {
    const { onCancel } = setup();
    await tick(0);
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalled();
    cleanup(); // the lobby removes this screen
    const calls = accessCalls();
    await tick(10000);
    expect(accessCalls()).toBe(calls);
  });

  it('offers "Back" instead of "Cancel" once the host has answered', async () => {
    setup();
    accessStatus.status = 'denied';
    await tick(0);
    expect(screen.getByText('Back')).toBeTruthy();
  });
});
