import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

// --- fakes for everything that isn't what's being tested here -----------
const { providers } = vi.hoisted(() => ({ providers: [] }));
vi.mock('y-websocket', () => {
  class WebsocketProvider {
    constructor(url, room, doc, opts) {
      Object.assign(this, { url, room, doc, opts });
      this.awareness = {
        setLocalStateField: vi.fn(),
        on: vi.fn(),
        off: vi.fn(),
        getStates: () => new Map(),
        destroy: vi.fn()
      };
      this.on = vi.fn();
      this.destroy = vi.fn();
      this.connect = vi.fn();
      this.disconnect = vi.fn();
      providers.push(this);
    }
  }
  return { WebsocketProvider };
});
vi.mock('./Editor.jsx', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div', { 'data-testid': 'editor' }) };
});
vi.mock('./Sandbox.jsx', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div', { 'data-testid': 'sandbox' }) };
});
vi.mock('./VoicePanel.jsx', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div', { 'data-testid': 'voice' }) };
});
vi.mock('./ChatPanel.jsx', async () => {
  const React = await import('react');
  return {
    default: (p) =>
      React.createElement('div', {
        'data-testid': 'chat',
        'data-disabled': String(p.chatDisabled),
        'data-owner': String(p.isOwner)
      })
  };
});
vi.mock('./supabaseClient.js', () => ({ supabase: { auth: { signOut: vi.fn() } } }));

import Room from './Room.jsx';

const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const alice = { userId: 'u-alice', name: 'Alice', email: 'alice@example.com' };

let roomState;
let settingsResponse;
let fetchMock;

beforeEach(() => {
  vi.useFakeTimers();
  providers.length = 0;
  roomState = { legacy: false, isOwner: false, locked: false, chatDisabled: false };
  settingsResponse = (body) => reply(200, { ...roomState, ...body });
  fetchMock = vi.fn(async (url, opts = {}) => {
    const path = new URL(url).pathname;
    const method = opts.method || 'GET';
    if (method === 'GET' && path.endsWith('/state')) return reply(200, roomState);
    if (method === 'POST' && path.endsWith('/settings')) return settingsResponse(JSON.parse(opts.body));
    if (method === 'POST' && /\/requests\/[^/]+\/(admit|deny)$/.test(path)) return reply(200, { ok: true });
    throw new Error(`unexpected request: ${method} ${path}`);
  });
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
async function setup() {
  const utils = render(
    <Room room="abc234" user={{ name: 'Jamie', color: '#fff' }} authSession={{ access_token: 'tok-1' }} onLeave={() => {}} />
  );
  await tick();
  return utils;
}
const posts = () => fetchMock.mock.calls.filter(([, o]) => o && o.method === 'POST');
const chatProvider = () => providers.find((p) => p.room === 'abc234~chat');
const docProvider = () => providers.find((p) => p.room === 'abc234');
const openHostPanel = () => {
  if (!screen.queryByRole('dialog')) fireEvent.click(screen.getByText(/Host/));
};

describe('connections', () => {
  it('opens the room document and a separate chat document, both with the login token', async () => {
    await setup();
    expect(providers.map((p) => p.room).sort()).toEqual(['abc234', 'abc234~chat']);
    for (const p of providers) expect(p.opts.params.token).toBe('tok-1');
  });

  it('closes both connections, and their presence timers, when you leave', async () => {
    const { unmount } = await setup();
    unmount();
    for (const p of providers) {
      expect(p.destroy).toHaveBeenCalled();
      expect(p.awareness.destroy).toHaveBeenCalled();
    }
  });
});

describe('who sees the host controls', () => {
  it('guests do not', async () => {
    await setup();
    expect(screen.queryByText(/Host/)).toBeNull();
  });

  it('rooms from before ownership existed show nobody any controls', async () => {
    roomState = { legacy: true, isOwner: false, locked: false, chatDisabled: false };
    await setup();
    expect(screen.queryByText(/Host/)).toBeNull();
  });

  it('the owner does', async () => {
    roomState = { ...roomState, isOwner: true, requests: [] };
    await setup();
    expect(screen.getByText(/Host/)).toBeTruthy();
  });
});

describe('what everyone sees', () => {
  it('a locked badge, for guests too', async () => {
    roomState = { ...roomState, locked: true };
    await setup();
    expect(screen.getByText(/Locked/)).toBeTruthy();
  });

  it('no badge while the room is open', async () => {
    await setup();
    expect(screen.queryByText(/Locked/)).toBeNull();
  });

  it('the chat panel is told whether chat is off and whether you are the owner', async () => {
    roomState = { ...roomState, chatDisabled: true };
    await setup();
    expect(screen.getByTestId('chat').getAttribute('data-disabled')).toBe('true');
    expect(screen.getByTestId('chat').getAttribute('data-owner')).toBe('false');
    cleanup();
    roomState = { ...roomState, isOwner: true, requests: [] };
    await setup();
    expect(screen.getByTestId('chat').getAttribute('data-owner')).toBe('true');
  });
});

describe('owner actions go to the server', () => {
  beforeEach(() => {
    roomState = { legacy: false, isOwner: true, locked: false, chatDisabled: false, requests: [] };
  });

  it('locking the room', async () => {
    await setup();
    openHostPanel();
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: /Lock room/ })));
    await tick();
    const [url, opts] = posts()[0];
    expect(new URL(url).pathname).toBe('/rooms/abc234/settings');
    expect(JSON.parse(opts.body)).toEqual({ locked: true });
    expect(opts.headers.Authorization).toBe('Bearer tok-1');
  });

  it('turning chat off', async () => {
    await setup();
    openHostPanel();
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: /Turn chat off/ })));
    await tick();
    expect(JSON.parse(posts()[0][1].body)).toEqual({ chatDisabled: true });
  });

  it('unlocking sends the opposite of the current state', async () => {
    roomState = { ...roomState, locked: true };
    await setup();
    openHostPanel();
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: /Lock room/ })));
    await tick();
    expect(JSON.parse(posts()[0][1].body)).toEqual({ locked: false });
  });

  it('admitting and denying someone who is waiting', async () => {
    roomState = { ...roomState, locked: true, requests: [alice] };
    await setup();
    openHostPanel();
    await act(async () => fireEvent.click(screen.getByText('Admit')));
    await tick();
    expect(new URL(posts()[0][0]).pathname).toBe('/rooms/abc234/requests/u-alice/admit');
    await act(async () => fireEvent.click(screen.getByText('Deny')));
    await tick();
    expect(new URL(posts()[1][0]).pathname).toBe('/rooms/abc234/requests/u-alice/deny');
  });

  it('refreshes the room state right after an action instead of waiting for the next poll', async () => {
    await setup();
    const before = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/state')).length;
    openHostPanel();
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: /Lock room/ })));
    await tick();
    const after = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/state')).length;
    expect(after).toBeGreaterThan(before);
  });

  it('shows the reason when the server refuses', async () => {
    settingsResponse = () => reply(403, { error: 'Only the room owner can do that.' });
    await setup();
    openHostPanel();
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: /Lock room/ })));
    await tick();
    expect(screen.getByRole('alert').textContent).toMatch(/only the room owner/i);
  });
});

describe('chat resync', () => {
  it('reconnects the chat connection when chat is switched back on', async () => {
    roomState = { ...roomState, chatDisabled: true };
    await setup();
    expect(chatProvider().disconnect).not.toHaveBeenCalled();
    roomState = { ...roomState, chatDisabled: false };
    await tick(3000);
    expect(chatProvider().disconnect).toHaveBeenCalledTimes(1);
    expect(chatProvider().connect).toHaveBeenCalledTimes(1);
    expect(docProvider().disconnect).not.toHaveBeenCalled(); // the code editor is left alone
  });

  it('does nothing if chat was never off', async () => {
    await setup();
    await tick(6000);
    expect(chatProvider().disconnect).not.toHaveBeenCalled();
    expect(chatProvider().connect).not.toHaveBeenCalled();
  });

  it('does not reconnect while chat stays off', async () => {
    roomState = { ...roomState, chatDisabled: true };
    await setup();
    await tick(9000);
    expect(chatProvider().connect).not.toHaveBeenCalled();
  });
});
