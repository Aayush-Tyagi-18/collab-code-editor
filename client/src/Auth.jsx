import React, { useState } from 'react';
import { supabase } from './supabaseClient.js';
import Mascot from './Mascot.jsx';

// Gates the app behind a real account. Supabase handles password hashing
// and the verification email itself -- we just call its API and react to
// the states it gives back (signed up but unverified, verified, error).
export default function Auth({ onAuthed, inviteRoom}) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [awaitingVerification, setAwaitingVerification] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'signup') {
        const { data, error: err } = await supabase.auth.signUp({ email, password });
        if (err) throw err;
        // A session here with no confirmed identity means "check your email" --
        // Supabase still returns a user object, just unconfirmed.
        if (!data.session) {
          setAwaitingVerification(true);
        } else {
          onAuthed(data.session);
        }
      } else {
        const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
        if (!data.user.email_confirmed_at) {
          await supabase.auth.signOut();
          setError('Please verify your email before signing in — check your inbox for the link.');
          return;
        }
        onAuthed(data.session);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  if (awaitingVerification) {
    return (
      <div className="lobby">
        <div className="lobby-card">
          <div className="lobby-hero">
            <Mascot />
            <div className="lobby-wordmark">Almost there</div>
            <p className="lobby-tagline">
              We sent a verification link to <strong>{email}</strong>. Click it, then come back
              and sign in.
            </p>
          </div>
          <button className="lobby-primary" onClick={() => setAwaitingVerification(false)}>
            Back to sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="lobby">
      <div className="lobby-card">
        <div className="lobby-hero">
          <Mascot />
          <div className="lobby-wordmark">collab</div>
          <p className="lobby-tagline">
            {mode === 'signup' ? 'Create an account to get started.' : 'Welcome back.'}
          </p>
          {inviteRoom && (
            <p className="lobby-invite-note">
              You&apos;ve been invited to room <code>{inviteRoom}</code>. Sign in or sign up to join.
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit}>
          <label className="lobby-label">
            Email
            <input
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="lobby-label">
            Password
            <input
              type="password"
              required
              minLength={6}
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error && <p className="lobby-error">{error}</p>}

          <div className="lobby-actions">
            <button type="submit" className="lobby-primary" disabled={loading}>
              {loading ? 'Please wait…' : mode === 'signup' ? 'Sign up' : 'Sign in'}
            </button>
          </div>
        </form>

        <div className="lobby-rule" style={{ marginTop: 16 }}>
          {mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <button className="lobby-link" onClick={() => { setMode('signin'); setError(''); }}>
                Sign in
              </button>
            </>
          ) : (
            <>
              New here?{' '}
              <button className="lobby-link" onClick={() => { setMode('signup'); setError(''); }}>
                Sign up
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
