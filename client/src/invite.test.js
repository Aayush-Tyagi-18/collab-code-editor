import { describe, it, expect, beforeEach } from 'vitest';
import {
  parseInvitePath,
  roomPath,
  inviteUrl,
  savePendingInvite,
  loadPendingInvite,
  clearPendingInvite
} from './invite.js';

beforeEach(() => localStorage.clear());

describe('parseInvitePath', () => {
  it('reads the room code from an invite path', () => {
    expect(parseInvitePath('/r/abc234')).toBe('abc234');
  });
  it('allows a trailing slash', () => {
    expect(parseInvitePath('/r/abc234/')).toBe('abc234');
  });
  it('keeps the code exactly as written, including capitals, dashes and underscores', () => {
    expect(parseInvitePath('/r/Room_1-X')).toBe('Room_1-X');
  });
  it('ignores the front page and unrelated paths', () => {
    expect(parseInvitePath('/')).toBeNull();
    expect(parseInvitePath('/sandbox.html')).toBeNull();
    expect(parseInvitePath('/room/abc234')).toBeNull();
    expect(parseInvitePath('/xr/abc234')).toBeNull();
  });
  it('rejects a missing code or extra path segments', () => {
    expect(parseInvitePath('/r/')).toBeNull();
    expect(parseInvitePath('/r')).toBeNull();
    expect(parseInvitePath('/r/abc/def')).toBeNull();
  });
  it('rejects codes the server would refuse', () => {
    expect(parseInvitePath('/r/bad.code')).toBeNull();
    expect(parseInvitePath('/r/has%20space')).toBeNull();
    expect(parseInvitePath('/r/abc~chat')).toBeNull(); // the chat document is never an invite target
    expect(parseInvitePath(`/r/${'a'.repeat(65)}`)).toBeNull();
    expect(parseInvitePath(`/r/${'a'.repeat(64)}`)).toBe('a'.repeat(64));
  });
  it('does not throw on a broken escape sequence or missing input', () => {
    expect(parseInvitePath('/r/%E0%A4%A')).toBeNull();
    expect(parseInvitePath(undefined)).toBeNull();
  });
});

describe('links', () => {
  it('builds the path and full link for a room', () => {
    expect(roomPath('abc234')).toBe('/r/abc234');
    expect(inviteUrl('https://collab.example', 'abc234')).toBe('https://collab.example/r/abc234');
  });
  it('a link built here is read back to the same room', () => {
    expect(parseInvitePath(roomPath('Room_1-X'))).toBe('Room_1-X');
  });
});

describe('remembering an invite across sign-in', () => {
  it('starts with nothing', () => {
    expect(loadPendingInvite()).toBeNull();
  });
  it('remembers the room, and clearing forgets it', () => {
    savePendingInvite('abc234');
    expect(loadPendingInvite()).toBe('abc234');
    clearPendingInvite();
    expect(loadPendingInvite()).toBeNull();
  });
  it('a newer invite replaces an older one', () => {
    savePendingInvite('first1');
    savePendingInvite('second');
    expect(loadPendingInvite()).toBe('second');
  });
  it('forgets an invite after a day, so an old link cannot resurface weeks later', () => {
    const t0 = 1_000_000;
    savePendingInvite('abc234', t0);
    expect(loadPendingInvite(t0 + 23 * 3600_000)).toBe('abc234');
    expect(loadPendingInvite(t0 + 25 * 3600_000)).toBeNull();
  });
  it('ignores corrupted or tampered storage', () => {
    localStorage.setItem('collab-pending-invite', '{not json');
    expect(loadPendingInvite()).toBeNull();
    localStorage.setItem('collab-pending-invite', JSON.stringify({ room: '../../etc', at: Date.now() }));
    expect(loadPendingInvite()).toBeNull();
  });
});
