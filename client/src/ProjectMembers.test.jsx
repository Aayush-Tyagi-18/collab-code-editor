import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import ProjectMembers from './ProjectMembers.jsx';

afterEach(cleanup);

const members = [
  { userId: 'u-owner', name: 'Olly', role: 'owner', you: true, email: 'olly@x.com' },
  { userId: 'u-alice', name: 'Alice', role: 'editor', you: false, email: 'alice@x.com' },
  { userId: 'u-bob', name: 'Bob', role: 'viewer', you: false, email: 'bob@x.com' }
];
const ownerState = { name: 'P', role: 'owner', joinRole: 'editor', members, blocked: [{ userId: 'u-kim', name: 'Kim', email: 'kim@x.com' }] };
const guestState = { name: 'P', role: 'editor', joinRole: 'editor', members: members.map(({ email, ...m }) => m) };

function setup(state, isOwner, extra = {}) {
  const h = { onRole: vi.fn(), onRemove: vi.fn(), onUnblock: vi.fn(), onJoinRole: vi.fn() };
  render(<ProjectMembers state={state} isOwner={isOwner} busy={false} error="" {...h} {...extra} />);
  return h;
}

describe('as the owner', () => {
  it('lists everyone with their email, and marks you', () => {
    setup(ownerState, true);
    expect(screen.getByText('Members (3)')).toBeTruthy();
    expect(screen.getByText('(you)')).toBeTruthy();
    expect(screen.getByText('alice@x.com')).toBeTruthy();
  });

  it('shows the owner a fixed "Owner" badge and a role chooser for everyone else', () => {
    setup(ownerState, true);
    expect(screen.queryByLabelText('Role for Olly')).toBeNull();
    expect(screen.getByLabelText('Role for Alice').value).toBe('editor');
    expect(screen.getByLabelText('Role for Bob').value).toBe('viewer');
  });

  it('changing a role reports who and to what', () => {
    const h = setup(ownerState, true);
    fireEvent.change(screen.getByLabelText('Role for Alice'), { target: { value: 'viewer' } });
    expect(h.onRole).toHaveBeenCalledWith('u-alice', 'viewer');
  });

  it('removing asks first, and only removes when confirmed', () => {
    const h = setup(ownerState, true);
    fireEvent.click(screen.getAllByText('Remove')[0]);
    expect(screen.getByText('Remove Alice?')).toBeTruthy();
    expect(h.onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Keep'));
    expect(h.onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText('Remove')[0]);
    fireEvent.click(within(screen.getByRole('group', { name: 'Remove Alice?' })).getByText('Remove')); // the red confirm button
    expect(h.onRemove).toHaveBeenCalledTimes(1);
    expect(h.onRemove).toHaveBeenCalledWith('u-alice');
  });

  it('chooses the role newcomers get', () => {
    const h = setup(ownerState, true);
    expect(screen.getByLabelText('New members join as').value).toBe('editor');
    fireEvent.change(screen.getByLabelText('New members join as'), { target: { value: 'viewer' } });
    expect(h.onJoinRole).toHaveBeenCalledWith('viewer');
  });

  it('lists removed people and lets the owner allow one back', () => {
    const h = setup(ownerState, true);
    expect(screen.getByText('Kim')).toBeTruthy();
    fireEvent.click(screen.getByText('Allow again'));
    expect(h.onUnblock).toHaveBeenCalledWith('u-kim');
  });

  it('has no removed section when nobody has been removed', () => {
    setup({ ...ownerState, blocked: [] }, true);
    expect(screen.queryByLabelText('Removed people')).toBeNull();
  });

  it('disables the controls while a change is in flight, and shows an error', () => {
    setup(ownerState, true, { busy: true, error: 'Only the room owner can do that.' });
    expect(screen.getByLabelText('Role for Alice').disabled).toBe(true);
    expect(screen.getByLabelText('New members join as').disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/only the room owner/i);
  });
});

describe('as anyone else', () => {
  it('sees names and roles as plain badges, no emails and no controls', () => {
    setup(guestState, false);
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('Editor', { selector: '.member-row .role-pill' })).toBeTruthy();
    expect(screen.getByText('Viewer', { selector: '.member-row .role-pill' })).toBeTruthy();
    expect(screen.queryByText('alice@x.com')).toBeNull();
    expect(screen.queryByLabelText('Role for Alice')).toBeNull();
    expect(screen.queryByText('Remove')).toBeNull();
    expect(screen.queryByLabelText('New members join as')).toBeNull();
    expect(screen.queryByText('Allow again')).toBeNull();
  });

  it('still explains what each role can do', () => {
    setup(guestState, false);
    expect(screen.getByLabelText('What each role can do')).toBeTruthy();
    expect(screen.getByText(/Read everything and chat, but not change anything/)).toBeTruthy();
  });
});
