import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useRoomState } from './useRoomState.js';

let fetchMock;
const respond = (data, ok = true, status = 200) => ({ ok, status, json: async () => data });

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn().mockResolvedValue(respond({ isOwner: true, locked: false }));
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const setup = (props = {}) =>
  renderHook(() =>
    useRoomState({ baseUrl: 'http://s', getToken: () => 'tok', room: 'abc123', intervalMs: 3000, ...props })
  );

const tick = (ms) => act(async () => vi.advanceTimersByTimeAsync(ms));

describe('useRoomState', () => {
  it('has no state until the first answer, then exposes it', async () => {
    const { result } = setup();
    expect(result.current.state).toBeNull();
    await tick(0);
    expect(result.current.state).toEqual({ isOwner: true, locked: false });
  });

  it('keeps polling at the interval and picks up changes', async () => {
    const { result } = setup();
    await tick(0);
    fetchMock.mockResolvedValue(respond({ isOwner: true, locked: true }));
    await tick(3000);
    expect(result.current.state.locked).toBe(true);
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps showing the last known state when a poll fails, instead of blanking', async () => {
    const { result } = setup();
    await tick(0);
    fetchMock.mockResolvedValue(respond({ error: 'x' }, false, 500));
    await tick(3000);
    expect(result.current.state).toEqual({ isOwner: true, locked: false });
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await tick(3000);
    expect(result.current.state).toEqual({ isOwner: true, locked: false });
  });

  it('stops polling when the component goes away', async () => {
    const { unmount } = setup();
    await tick(0);
    unmount();
    const calls = fetchMock.mock.calls.length;
    await tick(10000);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it('reads the latest token on each poll, so a refreshed login keeps working', async () => {
    let token = 'old';
    renderHook(() => useRoomState({ baseUrl: 'http://s', getToken: () => token, room: 'r1' }));
    await tick(0);
    expect(fetchMock.mock.calls.at(-1)[1].headers.Authorization).toBe('Bearer old');
    token = 'new';
    await tick(3000);
    expect(fetchMock.mock.calls.at(-1)[1].headers.Authorization).toBe('Bearer new');
  });

  it('refresh() fetches immediately and updates the state', async () => {
    const { result } = setup();
    await tick(0);
    fetchMock.mockResolvedValue(respond({ isOwner: true, locked: true }));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.state.locked).toBe(true);
  });
});

describe('useRoomState: being turned away', () => {
  it('reports "denied" when the server says 403, keeps the last known state, and clears it when answers are fine again', async () => {
    const { result } = setup();
    await tick(0);
    expect(result.current.denied).toBe(false);
    fetchMock.mockResolvedValue(respond({ error: 'Not in this room.' }, false, 403));
    await tick(3000);
    expect(result.current.denied).toBe(true);
    expect(result.current.state).toEqual({ isOwner: true, locked: false });
    fetchMock.mockResolvedValue(respond({ isOwner: true, locked: false }));
    await tick(3000);
    expect(result.current.denied).toBe(false);
  });

  it('other failures (a server error, being offline) are not "denied"', async () => {
    const { result } = setup();
    await tick(0);
    fetchMock.mockResolvedValue(respond({ error: 'x' }, false, 500));
    await tick(3000);
    expect(result.current.denied).toBe(false);
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await tick(3000);
    expect(result.current.denied).toBe(false);
  });

  it('is already denied if the very first answer is 403', async () => {
    fetchMock.mockResolvedValue(respond({ error: 'Not in this room.' }, false, 403));
    const { result } = setup();
    await tick(0);
    expect(result.current.denied).toBe(true);
    expect(result.current.state).toBeNull();
  });
});
