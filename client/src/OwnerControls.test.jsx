import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import OwnerControls from './OwnerControls.jsx';

afterEach(cleanup);

const base = { locked: false, chatDisabled: false, requests: [] };
const handlers = () => ({
  onToggleLock: vi.fn(),
  onToggleChat: vi.fn(),
  onAdmit: vi.fn(),
  onDeny: vi.fn()
});
const toggle = () => fireEvent.click(screen.getByText(/Host/));
// Opens the panel only if it isn't already (it opens itself when guests are waiting).
const open = () => {
  if (!screen.queryByRole('dialog')) toggle();
};
const alice = { userId: 'u-alice', name: 'Alice', email: 'alice@example.com' };
const bob = { userId: 'u-bob', name: 'Bob', email: 'bob@example.com' };

describe('OwnerControls', () => {
  it('starts collapsed and opens on click', () => {
    render(<OwnerControls state={base} {...handlers()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    toggle();
    expect(screen.getByRole('dialog')).toBeTruthy();
    toggle();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows how many people are waiting on the button', () => {
    render(<OwnerControls state={{ ...base, locked: true, requests: [alice, bob] }} {...handlers()} />);
    expect(screen.getByLabelText('2 waiting')).toBeTruthy();
  });

  it('shows no badge when nobody is waiting', () => {
    render(<OwnerControls state={base} {...handlers()} />);
    expect(screen.queryByLabelText(/waiting/)).toBeNull();
  });

  it('reflects the lock and chat settings in its switches', () => {
    render(<OwnerControls state={{ ...base, locked: true, chatDisabled: false }} {...handlers()} />);
    open();
    expect(screen.getByRole('switch', { name: /Lock room/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: /Turn chat off/ }).getAttribute('aria-checked')).toBe('false');
  });

  it('reports clicks on the switches', () => {
    const h = handlers();
    render(<OwnerControls state={base} {...h} />);
    open();
    fireEvent.click(screen.getByRole('switch', { name: /Lock room/ }));
    fireEvent.click(screen.getByRole('switch', { name: /Turn chat off/ }));
    expect(h.onToggleLock).toHaveBeenCalledTimes(1);
    expect(h.onToggleChat).toHaveBeenCalledTimes(1);
  });

  it('lists who is waiting with name and email', () => {
    render(<OwnerControls state={{ ...base, locked: true, requests: [alice] }} {...handlers()} />);
    open();
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('alice@example.com')).toBeTruthy();
  });

  it('Admit and Deny act on the right person', () => {
    const h = handlers();
    render(<OwnerControls state={{ ...base, locked: true, requests: [alice, bob] }} {...h} />);
    open();
    const bobRow = screen.getByText('Bob').closest('.owner-request');
    fireEvent.click(bobRow.querySelector('.owner-admit'));
    expect(h.onAdmit).toHaveBeenCalledWith('u-bob');
    const aliceRow = screen.getByText('Alice').closest('.owner-request');
    fireEvent.click(aliceRow.querySelector('.owner-deny'));
    expect(h.onDeny).toHaveBeenCalledWith('u-alice');
  });

  it('explains the empty list differently depending on whether the room is locked', () => {
    const { rerender } = render(<OwnerControls state={base} {...handlers()} />);
    open();
    expect(screen.getByText(/Lock the room/)).toBeTruthy();
    rerender(<OwnerControls state={{ ...base, locked: true }} {...handlers()} />);
    expect(screen.getByText('No one is waiting.')).toBeTruthy();
  });

  it('opens by itself when someone new knocks, so a request cannot go unseen', () => {
    const { rerender } = render(<OwnerControls state={{ ...base, locked: true }} {...handlers()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<OwnerControls state={{ ...base, locked: true, requests: [alice] }} {...handlers()} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('opens straight away if people were already waiting when the owner arrived', () => {
    render(<OwnerControls state={{ ...base, locked: true, requests: [alice] }} {...handlers()} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Alice')).toBeTruthy();
  });

  it('does not pop open again when requests are answered', () => {
    const { rerender } = render(
      <OwnerControls state={{ ...base, locked: true, requests: [alice] }} {...handlers()} />
    );
    toggle(); // close the auto-opened panel
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<OwnerControls state={{ ...base, locked: true, requests: [] }} {...handlers()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('disables the controls while an action is in flight', () => {
    render(<OwnerControls state={{ ...base, locked: true, requests: [alice] }} busy {...handlers()} />);
    open();
    expect(screen.getByRole('switch', { name: /Lock room/ }).disabled).toBe(true);
    expect(screen.getByText('Admit').disabled).toBe(true);
  });

  it('shows an error when an action failed', () => {
    render(<OwnerControls state={base} error="Couldn't reach the server." {...handlers()} />);
    open();
    expect(screen.getByRole('alert').textContent).toMatch(/reach the server/);
  });
});
