import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

// A provider we can drive by hand: tests decide when the "server" has synced,
// and can put other people into the room's awareness.
const { providers, seen } = vi.hoisted(() => ({ providers: [], seen: {} }));
vi.mock('y-websocket', () => {
  class FakeAwareness {
    constructor() {
      this.clientID = 1;
      this.states = new Map([[1, {}]]);
      this.handlers = new Set();
    }
    setLocalStateField(k, v) {
      this.states.set(1, { ...this.states.get(1), [k]: v });
      this.emit();
    }
    setOther(id, state) {
      this.states.set(id, state);
      this.emit();
    }
    getStates() {
      return this.states;
    }
    on(_e, fn) {
      this.handlers.add(fn);
    }
    off(_e, fn) {
      this.handlers.delete(fn);
    }
    emit() {
      this.handlers.forEach((fn) => fn());
    }
    destroy() {}
  }
  class WebsocketProvider {
    constructor(url, room, doc) {
      Object.assign(this, { url, room, doc });
      this.awareness = new FakeAwareness();
      this.synced = false;
      this.handlers = {};
      providers.push(this);
    }
    on(evt, fn) {
      this.handlers[evt] = fn;
    }
    sync() {
      this.synced = true;
      this.handlers.sync?.(true);
    }
    connect() {}
    disconnect() {}
    destroy() {}
  }
  return { WebsocketProvider };
});
vi.mock('./Editor.jsx', async () => {
  const React = await import('react');
  return { default: (p) => ((seen.editor = p), React.createElement('div', { 'data-testid': 'editor' })) };
});
vi.mock('./Sandbox.jsx', async () => {
  const React = await import('react');
  return { default: (p) => ((seen.sandbox = p), React.createElement('div', { 'data-testid': 'sandbox' })) };
});
vi.mock('./VoicePanel.jsx', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div') };
});
vi.mock('./ChatPanel.jsx', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div') };
});
vi.mock('./supabaseClient.js', () => ({ supabase: { auth: { signOut: vi.fn() } } }));

import Room from './Room.jsx';

const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const docProvider = () => providers.find((p) => p.room === 'abc234');

beforeEach(() => {
  vi.useFakeTimers();
  providers.length = 0;
  for (const k of Object.keys(seen)) delete seen[k];
  globalThis.fetch = vi.fn(async () => reply(200, { legacy: false, isOwner: false, locked: false, chatDisabled: false }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
async function open() {
  render(<Room room="abc234" user={{ name: 'Jamie', color: '#fff' }} authSession={{ access_token: 't' }} onLeave={() => {}} />);
  await tick();
}
const syncServer = () => act(async () => docProvider().sync());
const newFile = (name) => {
  fireEvent.click(screen.getByLabelText('New file'));
  fireEvent.change(screen.getByLabelText('File name'), { target: { value: name } });
  fireEvent.click(screen.getByLabelText('Create file'));
};

describe('the project in a room', () => {
  it('waits for the server before showing any files (it must not invent a project that has not arrived)', async () => {
    await open();
    expect(screen.getByText('Loading project…')).toBeTruthy();
    expect(screen.queryByText('main.js')).toBeNull();
    expect(screen.queryByTestId('editor')).toBeNull();
  });

  it('after syncing, a new room shows its starter file in the editor', async () => {
    await open();
    await syncServer();
    expect(screen.getByText('main.js')).toBeTruthy();
    expect(seen.editor.language).toBe('javascript');
    expect(seen.editor.ytext.toString()).toMatch(/Hello, world/);
    expect(seen.sandbox.fileName).toBe('main.js');
  });

  it('there is no room-wide language switch any more', async () => {
    await open();
    await syncServer();
    expect(screen.queryByText('JavaScript')).toBeNull();
    expect(screen.queryByText('Python')).toBeNull();
  });

  it('creating a Python file opens it in the editor with Python highlighting, and Run uses it', async () => {
    await open();
    await syncServer();
    newFile('helpers.py');
    expect(seen.editor.language).toBe('python');
    expect(seen.sandbox.language).toBe('python');
    expect(seen.sandbox.fileName).toBe('helpers.py');
    seen.editor.ytext.insert(0, 'x = 1');
    const payload = seen.sandbox.getRun();
    expect(payload.fileName).toBe('helpers.py');
    expect(payload.code).toBe('x = 1');
    expect(payload.files.map((f) => f.name)).toEqual(['helpers.py']);
  });

  it('switching files switches the editor and the run target', async () => {
    await open();
    await syncServer();
    newFile('helpers.py');
    fireEvent.click(screen.getByText('main.js'));
    expect(seen.editor.language).toBe('javascript');
    expect(seen.sandbox.getRun().fileName).toBe('main.js');
  });

  it('tells everyone which file you are in', async () => {
    await open();
    await syncServer();
    const mainId = seen.sandbox.getRun && docProvider().awareness.getStates().get(1).file;
    expect(mainId).toBe('main');
    newFile('other.py');
    expect(docProvider().awareness.getStates().get(1).file).not.toBe('main');
  });

  it('shows where the other people are, but not yourself', async () => {
    await open();
    await syncServer();
    newFile('other.py');
    const otherId = docProvider().awareness.getStates().get(1).file;
    await act(async () => docProvider().awareness.setOther(2, { user: { name: 'Sam', color: '#0f0' }, file: otherId }));
    expect(screen.getByTitle('Sam is here')).toBeTruthy();
    expect(screen.queryByTitle('Jamie is here')).toBeNull();
    await act(async () => docProvider().awareness.setOther(2, { user: { name: 'Sam', color: '#0f0' }, file: 'main' }));
    expect(screen.queryByTitle('Sam is here').closest('li').textContent).toMatch(/main\.js/);
  });

  it('a room that already has files (from the server) is not overwritten when you arrive', async () => {
    await open();
    const doc = docProvider().doc;
    const { createFile } = await import('./projectFiles.js');
    createFile(doc, 'existing.py', { content: 'kept = True' }); // arrives before the sync completes
    await syncServer();
    expect(screen.getByText('existing.py')).toBeTruthy();
    expect(screen.queryByText('main.js')).toBeNull();
  });

  it('shows the invite button', async () => {
    await open();
    expect(screen.getByText(/Invite/)).toBeTruthy();
  });
});
