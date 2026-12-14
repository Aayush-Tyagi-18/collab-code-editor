import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';

// --- fakes: the real sign-in service and the screens ----------------------
const { authState, seen } = vi.hoisted(() => ({
  authState: { session: null, listener: null },
  seen: {}
}));

vi.mock('./supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: authState.session } }),
      onAuthStateChange: (cb) => {
        authState.listener = cb;
        return { data: { subscription: { unsubscribe() {} } } };
      }
    }
  }
}));
vi.mock('./Landing.jsx', async () => {
  const React = await import('react');
  return { default: (p) => ((seen.landing = p), React.createElement('div', { 'data-testid': 'landing' })) };
});
vi.mock('./Auth.jsx', async () => {
  const React = await import('react');
  return { default: (p) => ((seen.auth = p), React.createElement('div', { 'data-testid': 'auth' })) };
});
vi.mock('./Lobby.jsx', async () => {
  const React = await import('react');
  return { default: (p) => ((seen.lobby = p), React.createElement('div', { 'data-testid': 'lobby' })) };
});
vi.mock('./Room.jsx', async () => {
  const React = await import('react');
  return { default: (p) => ((seen.room = p), React.createElement('div', { 'data-testid': 'room' })) };
});

import App from './App.jsx';

const SIGNED_IN = { access_token: 'tok', user: { email: 'me@example.com' } };
const PENDING_KEY = 'collab-pending-invite';
const user = { name: 'Jamie', color: '#fff' };

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  delete document.documentElement.dataset.theme;
  authState.session = null;
  authState.listener = null;
  for (const k of Object.keys(seen)) delete seen[k];
});
afterEach(cleanup);

async function open(path, session = null) {
  window.history.replaceState(null, '', path);
  authState.session = session;
  await act(async () => {
    render(<App />);
  });
}
const enter = (room) => act(async () => seen.lobby.onEnter({ room, user }));
const here = () => window.location.pathname + window.location.search + window.location.hash;

describe('the landing page', () => {
  it('a normal visit shows the landing page first, and Get started leads to sign-in with no invite', async () => {
    await open('/');
    expect(screen.getByTestId('landing')).toBeTruthy();
    expect(screen.queryByTestId('auth')).toBeNull();
    await act(async () => seen.landing.onGetStarted());
    expect(screen.getByTestId('auth')).toBeTruthy();
    expect(seen.auth.inviteRoom).toBeNull();
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('"Back to the intro" on the sign-in screen returns to the landing page', async () => {
    await open('/');
    await act(async () => seen.landing.onGetStarted());
    await act(async () => seen.auth.onBack());
    expect(screen.getByTestId('landing')).toBeTruthy();
  });

  it('signed-in visitors never see it', async () => {
    await open('/', SIGNED_IN);
    expect(screen.queryByTestId('landing')).toBeNull();
    expect(screen.getByTestId('lobby')).toBeTruthy();
  });
});

describe('an invite link, signed out', () => {
  it('skips the landing page, shows the sign-in screen and tells it which room the person was invited to', async () => {
    await open('/r/abc234');
    expect(screen.queryByTestId('landing')).toBeNull();
    expect(screen.getByTestId('auth')).toBeTruthy();
    expect(seen.auth.inviteRoom).toBe('abc234');
  });

  it('remembers the invite, so it survives signing up and confirming an email in another tab', async () => {
    await open('/r/abc234');
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)).room).toBe('abc234');
  });
});

describe('an invite link, signed in', () => {
  it('hands the invite to the lobby', async () => {
    await open('/r/abc234', SIGNED_IN);
    expect(screen.getByTestId('lobby')).toBeTruthy();
    expect(seen.lobby.inviteRoom).toBe('abc234');
  });

  it('after signing in on the same page, the lobby gets the invite that was remembered', async () => {
    await open('/r/abc234'); // signed out
    authState.session = SIGNED_IN;
    await act(async () => authState.listener('SIGNED_IN', SIGNED_IN));
    expect(screen.getByTestId('lobby')).toBeTruthy();
    expect(seen.lobby.inviteRoom).toBe('abc234');
  });

  it('after confirming an email, a visit to the front page still carries the invite', async () => {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ room: 'abc234', at: Date.now() }));
    await open('/', SIGNED_IN);
    expect(seen.lobby.inviteRoom).toBe('abc234');
    expect(window.location.pathname).toBe('/r/abc234');
  });

  it('ignores an invite link with a bad code', async () => {
    await open('/r/bad.code', SIGNED_IN);
    expect(seen.lobby.inviteRoom).toBeNull();
  });

  it('dismissing the invite clears it everywhere and returns the address to the front page', async () => {
    await open('/r/abc234', SIGNED_IN);
    await act(async () => seen.lobby.onInviteDone());
    expect(seen.lobby.inviteRoom).toBeNull();
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(window.location.pathname).toBe('/');
  });
});

describe('being in a room', () => {
  it('entering a room shows it, uses up the invite, and puts the room link in the address bar', async () => {
    await open('/r/abc234', SIGNED_IN);
    await enter('abc234');
    expect(screen.getByTestId('room')).toBeTruthy();
    expect(seen.room.room).toBe('abc234');
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(window.location.pathname).toBe('/r/abc234');
  });

  it('joining a different room than the invited one also uses up the invite', async () => {
    await open('/r/abc234', SIGNED_IN);
    await enter('other9');
    expect(window.location.pathname).toBe('/r/other9');
    await act(async () => seen.room.onLeave());
    expect(seen.lobby.inviteRoom).toBeNull();
  });

  it('a room entered from the plain lobby gets its link in the address bar', async () => {
    await open('/', SIGNED_IN);
    await enter('xyz789');
    expect(window.location.pathname).toBe('/r/xyz789');
  });

  it('leaving returns to the lobby and the front-page address, without bringing the invite back', async () => {
    await open('/r/abc234', SIGNED_IN);
    await enter('abc234');
    await act(async () => seen.room.onLeave());
    expect(screen.getByTestId('lobby')).toBeTruthy();
    expect(seen.lobby.inviteRoom).toBeNull();
    expect(window.location.pathname).toBe('/');
  });

  it('a real sign-out sends you out of the room', async () => {
    await open('/', SIGNED_IN);
    await enter('xyz789');
    await act(async () => authState.listener('SIGNED_OUT', null));
    expect(screen.getByTestId('landing')).toBeTruthy();
    expect(screen.queryByTestId('room')).toBeNull();
    expect(window.location.pathname).toBe('/');
  });

  it('a routine token refresh does NOT throw you out of the room', async () => {
    await open('/', SIGNED_IN);
    await enter('xyz789');
    await act(async () => authState.listener('TOKEN_REFRESHED', { ...SIGNED_IN, access_token: 'fresh' }));
    expect(screen.getByTestId('room')).toBeTruthy();
    expect(seen.room.authSession.access_token).toBe('fresh');
  });
});

describe('the address bar', () => {
  it('keeps any query or hash when it rewrites the path (a login confirmation can carry details there)', async () => {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ room: 'abc234', at: Date.now() }));
    await open('/?x=1#access_token=secret', SIGNED_IN);
    expect(here()).toBe('/r/abc234?x=1#access_token=secret');
  });

  it('is left alone while the sign-in check is still running', async () => {
    window.history.replaceState(null, '', '/?x=1#access_token=secret');
    authState.session = null;
    let release;
    const gate = new Promise((r) => (release = r));
    const original = authState.session;
    // hold getSession open by making the fake wait: re-mock via a pending promise
    const { supabase } = await import('./supabaseClient.js');
    const realGet = supabase.auth.getSession;
    supabase.auth.getSession = () => gate.then(() => ({ data: { session: original } }));
    localStorage.setItem(PENDING_KEY, JSON.stringify({ room: 'abc234', at: Date.now() }));
    await act(async () => {
      render(<App />);
    });
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(here()).toBe('/?x=1#access_token=secret'); // untouched
    await act(async () => release());
    supabase.auth.getSession = realGet;
  });
});

describe('study mode', () => {
  const theme = () => document.documentElement.dataset.theme;

  it('the landing page starts in coding mode, with the coding colours', async () => {
    await open('/');
    expect(seen.landing.mode).toBe('code');
    expect(theme()).toBeUndefined();
  });

  it('the mascot\'s mode change switches the colours and is remembered', async () => {
    await open('/');
    await act(async () => seen.landing.onModeChange('study'));
    expect(seen.landing.mode).toBe('study');
    expect(theme()).toBe('study');
    expect(localStorage.getItem('collab-mode')).toBe('study');
    await act(async () => seen.landing.onModeChange('code'));
    expect(theme()).toBeUndefined();
    expect(localStorage.getItem('collab-mode')).toBe('code');
  });

  it('a returning visitor comes back to the mode they left in', async () => {
    localStorage.setItem('collab-mode', 'study');
    await open('/');
    expect(seen.landing.mode).toBe('study');
    expect(theme()).toBe('study');
  });

  it('ignores a corrupted saved mode', async () => {
    localStorage.setItem('collab-mode', 'hacker');
    await open('/');
    expect(seen.landing.mode).toBe('code');
  });

  it('entering a study room opens it as a study room, in the study colours', async () => {
    await open('/', SIGNED_IN);
    await act(async () => seen.lobby.onEnter({ room: 'stu234', kind: 'study', user }));
    expect(seen.room.kind).toBe('study');
    expect(theme()).toBe('study');
  });

  it('a coding room gets the coding colours even if the front page was in study mode', async () => {
    localStorage.setItem('collab-mode', 'study');
    await open('/', SIGNED_IN);
    expect(theme()).toBe('study'); // the lobby follows the saved mode
    await act(async () => seen.lobby.onEnter({ room: 'abc234', kind: 'code', user }));
    expect(seen.room.kind).toBe('code');
    expect(theme()).toBeUndefined();
  });

  it('a room entered with no kind (or a strange one) is a coding room', async () => {
    await open('/', SIGNED_IN);
    await act(async () => seen.lobby.onEnter({ room: 'abc234', user }));
    expect(seen.room.kind).toBe('code');
    await act(async () => seen.room.onLeave());
    await act(async () => seen.lobby.onEnter({ room: 'abc234', kind: 'weird', user }));
    expect(seen.room.kind).toBe('code');
  });

  it('after leaving a study room the lobby still looks like study, and a sign-out keeps it too', async () => {
    await open('/', SIGNED_IN);
    await act(async () => seen.lobby.onEnter({ room: 'stu234', kind: 'study', user }));
    await act(async () => seen.room.onLeave());
    expect(screen.getByTestId('lobby')).toBeTruthy();
    expect(theme()).toBe('study');
    await act(async () => authState.listener('SIGNED_OUT', null));
    expect(seen.landing.mode).toBe('study');
  });
});

describe('project rooms', () => {
  it('entering a project opens it as a project, in the usual coding colours', async () => {
    await open('/', SIGNED_IN);
    await act(async () => seen.lobby.onEnter({ room: 'pro234', kind: 'project', user }));
    expect(seen.room.kind).toBe('project');
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(window.location.pathname).toBe('/r/pro234');
  });

  it('after leaving a project, the lobby keeps the coding colours even if the last study room was study', async () => {
    localStorage.setItem('collab-mode', 'study');
    await open('/', SIGNED_IN);
    await act(async () => seen.lobby.onEnter({ room: 'pro234', kind: 'project', user }));
    await act(async () => seen.room.onLeave());
    expect(screen.getByTestId('lobby')).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
