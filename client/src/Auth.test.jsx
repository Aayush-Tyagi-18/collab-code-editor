import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

const { auth } = vi.hoisted(() => ({
  auth: {
    signInWithOAuth: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn()
  }
}));
vi.mock('./supabaseClient.js', () => ({ supabase: { auth } }));

import Auth from './Auth.jsx';

beforeEach(() => {
  for (const fn of Object.values(auth)) fn.mockReset();
  auth.signInWithOAuth.mockResolvedValue({ data: {}, error: null });
});
afterEach(cleanup);

const github = () => screen.getByRole('button', { name: /Continue with GitHub|Opening/ });
const google = () => screen.getByRole('button', { name: /Continue with Google/ });

describe('social sign-in buttons', () => {
  it('shows both, above the email form', () => {
    render(<Auth onAuthed={() => {}} />);
    expect(github()).toBeTruthy();
    expect(google()).toBeTruthy();
    expect(screen.getByText('or use your email')).toBeTruthy();
    expect(screen.getByPlaceholderText('you@example.com')).toBeTruthy();
  });

  it('GitHub starts the GitHub flow and returns to this site', async () => {
    render(<Auth onAuthed={() => {}} />);
    await act(async () => fireEvent.click(github()));
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'github',
      options: { redirectTo: window.location.origin }
    });
  });

  it('Google starts the Google flow', async () => {
    render(<Auth onAuthed={() => {}} />);
    await act(async () => fireEvent.click(google()));
    expect(auth.signInWithOAuth.mock.calls[0][0].provider).toBe('google');
  });

  it('while the provider page is opening, every sign-in control is disabled (no double clicks)', async () => {
    auth.signInWithOAuth.mockReturnValue(new Promise(() => {})); // the browser is leaving; never resolves
    render(<Auth onAuthed={() => {}} />);
    await act(async () => fireEvent.click(github()));
    expect(screen.getByText('Opening…')).toBeTruthy();
    expect(google().disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Sign in' }).disabled).toBe(true);
  });

  it('shows why it failed and lets the person try again', async () => {
    auth.signInWithOAuth.mockResolvedValue({
      error: { message: 'Unsupported provider: provider is not enabled' }
    });
    render(<Auth onAuthed={() => {}} />);
    await act(async () => fireEvent.click(google()));
    expect(screen.getByText(/isn't turned on yet/)).toBeTruthy();
    expect(google().disabled).toBe(false);
  });

  it('is still there on the sign-up screen, and an invite note is unaffected', () => {
    render(<Auth onAuthed={() => {}} inviteRoom="abc234" />);
    expect(screen.getByText('abc234')).toBeTruthy();
    fireEvent.click(screen.getByText('Sign up'));
    expect(google()).toBeTruthy();
  });
});

describe('the email form still works', () => {
  it('signs in with a password and reports the session', async () => {
    const session = { access_token: 't' };
    auth.signInWithPassword.mockResolvedValue({
      data: { user: { email_confirmed_at: '2026-01-01' }, session },
      error: null
    });
    const onAuthed = vi.fn();
    render(<Auth onAuthed={onAuthed} />);
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'a@b.com' } });
    fireEvent.change(screen.getByPlaceholderText(/At least 6/), { target: { value: 'secret1' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign in' })));
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.com', password: 'secret1' });
    expect(onAuthed).toHaveBeenCalledWith(session);
  });
});
