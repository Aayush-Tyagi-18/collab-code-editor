import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';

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
    constructor(url, room, doc, opts) {
      Object.assign(this, { url, room, doc, opts });
      this.awareness = new FakeAwareness();
      this.synced = false;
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
  return { default: (p) => ((seen.editor = p), React.createElement('div', { 'data-testid': 'editor' })) };
});
vi.mock('./VoicePanel.jsx', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div', { 'data-testid': 'voice' }) };
});
vi.mock('./ChatPanel.jsx', async () => {
  const React = await import('react');
  return {
    default: (p) =>
      React.createElement('div', { 'data-testid': 'chat', 'data-disabled': String(p.chatDisabled), 'data-owner': String(p.isOwner) })
  };
});
vi.mock('./supabaseClient.js', () => ({ supabase: { auth: { signOut: vi.fn() } } }));

import Room from './Room.jsx';

const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const CREATED = new Date(2026, 10, 28, 12).getTime();
const ownerState = () => ({
  legacy: false, isOwner: true, locked: false, chatDisabled: false, kind: 'project', name: 'Capstone', role: 'owner',
  joinRole: 'editor', createdAt: CREATED, requests: [],
  members: [
    { userId: 'u-owner', name: 'Olly', role: 'owner', you: true, email: 'olly@x.com' },
    { userId: 'u-alice', name: 'Alice', role: 'editor', you: false, email: 'alice@x.com' },
    { userId: 'u-bob', name: 'Bob', role: 'viewer', you: false, email: 'bob@x.com' }
  ],
  blocked: [{ userId: 'u-kim', name: 'Kim', email: 'kim@x.com' }]
});
const guestState = (role) => ({
  legacy: false, isOwner: false, locked: false, chatDisabled: false, kind: 'project', name: 'Capstone', role,
  joinRole: 'editor', createdAt: CREATED,
  members: [
    { userId: 'u-owner', name: 'Olly', role: 'owner', you: false },
    { userId: 'u-me', name: 'Me', role, you: true }
  ]
});

let roomState, stateStatus, postResponse, posts;
beforeEach(() => {
  vi.useFakeTimers();
  providers.length = 0;
  for (const k of Object.keys(seen)) delete seen[k];
  roomState = ownerState();
  stateStatus = 200;
  posts = [];
  postResponse = () => reply(200, roomState);
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const path = new URL(url).pathname;
    const method = opts.method || 'GET';
    if (method === 'GET' && path.endsWith('/state')) {
      return stateStatus === 200 ? reply(200, roomState) : reply(stateStatus, { error: 'Not in this room.' });
    }
    if (method === 'POST') {
      posts.push({ path, body: opts.body ? JSON.parse(opts.body) : null });
      return postResponse(path);
    }
    throw new Error(`unexpected request: ${method} ${path}`);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
async function open(props = {}) {
  render(
    <Room kind="project" room="pro234" user={{ name: 'Olly', color: '#fff' }} authSession={{ access_token: 'tok-1' }} onLeave={() => {}} {...props} />
  );
  await tick();
}
const docProvider = () => providers.find((p) => p.room === 'pro234');
const goMembers = () => fireEvent.click(screen.getByRole('tab', { name: /Members/ }));

describe('the workspace', () => {
  it('shows the project\'s name, who you are, and when it was created', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Capstone/);
    expect(screen.getByText('You: Owner')).toBeTruthy();
    expect(screen.getByText('Created 28 Nov 2026')).toBeTruthy();
    expect(screen.getByText('project')).toBeTruthy(); // the label next to the brand
    expect(screen.getByTitle('Capstone')).toBeTruthy(); // the name in the top bar
  });

  it('waits for the server to say who the person is before showing anything editable', async () => {
    globalThis.fetch = vi.fn(async () => new Promise(() => {}));
    await open();
    expect(screen.getByText('Loading project…')).toBeTruthy();
    expect(screen.queryByTestId('editor')).toBeNull();
  });

  it('has an Overview and a Members tab, with the number of members on the second', async () => {
    await open();
    expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Members/ }).textContent).toMatch(/3/);
    goMembers();
    expect(screen.getByRole('tab', { name: /Members/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByLabelText('Members')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByLabelText('Project brief')).toBeTruthy();
  });

  it('opens the same connections as any room: the document and the chat, with chat, voice and the host menu', async () => {
    await open();
    expect(providers.map((p) => p.room).sort()).toEqual(['pro234', 'pro234~chat']);
    expect(screen.getByTestId('chat').getAttribute('data-owner')).toBe('true');
    expect(screen.getByTestId('voice')).toBeTruthy();
    expect(screen.getByText(/Host/)).toBeTruthy();
    expect(screen.getByText(/Invite/)).toBeTruthy();
  });

  it('"Lobby" takes you back', async () => {
    const onLeave = vi.fn();
    await open({ onLeave });
    fireEvent.click(screen.getByText('← Lobby'));
    expect(onLeave).toHaveBeenCalled();
  });

  it('the people card shows the members, and "Manage members" opens that tab for the owner', async () => {
    await open();
    expect(screen.getByLabelText('People').textContent).toMatch(/3 members/);
    fireEvent.click(screen.getByText('Manage members'));
    expect(screen.getByLabelText('Members')).toBeTruthy();
  });
});

describe('the brief and the status', () => {
  it('the brief is the room\'s shared "brief" text, with live cursors, editable by an owner', async () => {
    await open();
    expect(seen.editor.language).toBe('brief');
    expect(seen.editor.readOnly).toBe(false);
    expect(seen.editor.awareness).toBe(docProvider().awareness);
    seen.editor.ytext.insert(0, 'Build the thing');
    expect(docProvider().doc.getText('brief').toString()).toBe('Build the thing');
  });

  it('editors can edit the brief; viewers cannot, and are told', async () => {
    roomState = guestState('editor');
    await open();
    expect(seen.editor.readOnly).toBe(false);
    expect(screen.queryByText(/can read this, but not edit/)).toBeNull();
    cleanup();
    roomState = guestState('viewer');
    await open();
    expect(seen.editor.readOnly).toBe(true);
    expect(screen.getByText(/can read this, but not edit/)).toBeTruthy();
  });

  it('a role change while the page is open switches editing on or off by itself', async () => {
    roomState = guestState('viewer');
    await open();
    expect(seen.editor.readOnly).toBe(true);
    roomState = guestState('editor');
    await tick(3000);
    expect(seen.editor.readOnly).toBe(false);
    roomState = guestState('viewer');
    await tick(3000);
    expect(seen.editor.readOnly).toBe(true);
  });

  it('the status is shared: choosing one writes it to the room document, and others\' choices appear', async () => {
    await open();
    const select = () => screen.getByLabelText('Project status');
    expect(select().value).toBe('planning');
    fireEvent.change(select(), { target: { value: 'active' } });
    expect(docProvider().doc.getMap('overview').get('status')).toBe('active');
    await act(async () => docProvider().doc.getMap('overview').set('status', 'done'));
    expect(select().value).toBe('done');
  });

  it('a nonsense status written by a modified browser shows as the default', async () => {
    await open();
    await act(async () => docProvider().doc.getMap('overview').set('status', '<script>'));
    expect(screen.getByLabelText('Project status').value).toBe('planning');
  });

  it('viewers cannot change the status', async () => {
    roomState = guestState('viewer');
    await open();
    expect(screen.getByLabelText('Project status').disabled).toBe(true);
  });
});

describe('renaming', () => {
  it('the owner can rename: the new name goes to the server, and the page shows the answer', async () => {
    await open();
    fireEvent.click(screen.getByText('Rename'));
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: '  Final project ' } });
    roomState = { ...roomState, name: 'Final project' };
    await act(async () => fireEvent.click(screen.getByText('Save')));
    await tick();
    expect(posts[0]).toEqual({ path: '/rooms/pro234/settings', body: { name: 'Final project' } });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Final project/);
    expect(screen.queryByLabelText('Project name')).toBeNull();
  });

  it('a blank name is refused on the page, and Escape cancels', async () => {
    await open();
    fireEvent.click(screen.getByText('Rename'));
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: '   ' } });
    await act(async () => fireEvent.click(screen.getByText('Save')));
    expect(screen.getByRole('alert').textContent).toMatch(/give the project a name/i);
    expect(posts).toHaveLength(0);
    fireEvent.keyDown(screen.getByLabelText('Project name'), { key: 'Escape' });
    expect(screen.queryByLabelText('Project name')).toBeNull();
  });

  it('saving the same name does not bother the server', async () => {
    await open();
    fireEvent.click(screen.getByText('Rename'));
    await act(async () => fireEvent.click(screen.getByText('Save')));
    expect(posts).toHaveLength(0);
  });

  it('shows the server\'s reason if it refuses', async () => {
    postResponse = () => reply(403, { error: 'Only the room owner can do that.' });
    await open();
    fireEvent.click(screen.getByText('Rename'));
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Other' } });
    await act(async () => fireEvent.click(screen.getByText('Save')));
    await tick();
    expect(screen.getByRole('alert').textContent).toMatch(/only the room owner/i);
  });

  it('only the owner is offered it', async () => {
    roomState = guestState('editor');
    await open();
    expect(screen.queryByText('Rename')).toBeNull();
  });
});

describe('managing members', () => {
  it('changing a role goes to the server for that person, then the list refreshes', async () => {
    await open();
    goMembers();
    roomState = { ...ownerState(), members: ownerState().members.map((m) => (m.userId === 'u-alice' ? { ...m, role: 'viewer' } : m)) };
    await act(async () => fireEvent.change(screen.getByLabelText('Role for Alice'), { target: { value: 'viewer' } }));
    await tick();
    expect(posts[0]).toEqual({ path: '/rooms/pro234/members/u-alice/role', body: { role: 'viewer' } });
    expect(screen.getByLabelText('Role for Alice').value).toBe('viewer');
  });

  it('removing someone asks first, then removes them', async () => {
    await open();
    goMembers();
    fireEvent.click(screen.getAllByText('Remove')[0]);
    expect(posts).toHaveLength(0);
    roomState = { ...ownerState(), members: ownerState().members.filter((m) => m.userId !== 'u-alice') };
    await act(async () => fireEvent.click(within(screen.getByRole('group', { name: 'Remove Alice?' })).getByText('Remove')));
    await tick();
    expect(posts[0].path).toBe('/rooms/pro234/members/u-alice/remove');
    expect(screen.queryByText('Alice')).toBeNull();
  });

  it('allowing a removed person back, and choosing the role newcomers get', async () => {
    await open();
    goMembers();
    await act(async () => fireEvent.click(screen.getByText('Allow again')));
    expect(posts[0].path).toBe('/rooms/pro234/members/u-kim/unblock');
    await act(async () => fireEvent.change(screen.getByLabelText('New members join as'), { target: { value: 'viewer' } }));
    expect(posts[1]).toEqual({ path: '/rooms/pro234/settings', body: { joinRole: 'viewer' } });
  });

  it('shows the server\'s reason if a change is refused', async () => {
    postResponse = () => reply(404, { error: 'No such member.' });
    await open();
    goMembers();
    await act(async () => fireEvent.change(screen.getByLabelText('Role for Bob'), { target: { value: 'editor' } }));
    await tick();
    expect(screen.getByRole('alert').textContent).toMatch(/no such member/i);
  });

  it('everyone else sees the list but none of the controls or emails', async () => {
    roomState = guestState('editor');
    await open();
    goMembers();
    expect(screen.getByText('Olly')).toBeTruthy();
    expect(screen.getByText('(you)')).toBeTruthy();
    expect(screen.queryByText('Remove')).toBeNull();
    expect(screen.queryByLabelText('New members join as')).toBeNull();
    expect(document.body.textContent).not.toMatch(/@/);
    expect(screen.queryByText('Manage members')).toBeNull();
  });
});

describe('being removed', () => {
  it('when the server stops letting you in, you are told, and the workspace is gone', async () => {
    const onLeave = vi.fn();
    await open({ onLeave });
    expect(screen.getByLabelText('Project brief')).toBeTruthy();
    stateStatus = 403;
    await tick(3000);
    expect(screen.getByText('You were removed')).toBeTruthy();
    expect(screen.queryByLabelText('Project brief')).toBeNull();
    fireEvent.click(screen.getByText('Back to the lobby'));
    expect(onLeave).toHaveBeenCalled();
  });

  it('a hiccup in the connection does not remove anyone', async () => {
    await open();
    stateStatus = 500;
    await tick(6000);
    expect(screen.queryByText('You were removed')).toBeNull();
    expect(screen.getByLabelText('Project brief')).toBeTruthy();
  });
});
