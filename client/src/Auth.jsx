import React, { useState } from 'react';
import { supabase } from './supabaseClient.js';
import Mascot from './Mascot.jsx';
import { OAUTH_PROVIDERS, startOAuth } from './oauth.js';

const GithubIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path
      fill="currentColor"
      d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
    />
  </svg>
);
const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </svg>
);
const ICONS = { github: GithubIcon, google: GoogleIcon };

// Gates the app behind a real account. Supabase handles password hashing
// and the verification email itself -- we just call its API and react to
// the states it gives back (signed up but unverified, verified, error).
// GitHub / Google sign-in skips the email step: the provider has already
// verified the address.
// onBack (optional): returns to the landing page.
export default function Auth({ onAuthed, inviteRoom, onBack }) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [oauthProvider, setOauthProvider] = useState(null); // provider being opened, or null

  const handleOAuth = async (provider) => {
    setError('');
    setOauthProvider(provider);
    const res = await startOAuth(supabase, provider);
    // On success the browser is already leaving for the provider's page.
    if (!res.ok) {
      setOauthProvider(null);
      setError(res.error);
    }
  };

  const busy = loading || oauthProvider !== null;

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

        <div className="oauth-buttons">
          {OAUTH_PROVIDERS.map(({ id, label }) => {
            const Icon = ICONS[id];
            return (
              <button
                key={id}
                type="button"
                className={`oauth-btn oauth-btn--${id}`}
                onClick={() => handleOAuth(id)}
                disabled={busy}
              >
                <Icon />
                {oauthProvider === id ? 'Opening…' : label}
              </button>
            );
          })}
        </div>

        <div className="auth-divider">
          <span>or use your email</span>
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
            <button type="submit" className="lobby-primary" disabled={busy}>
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

        {onBack && (
          <div className="lobby-rule">
            <button className="lobby-link" onClick={onBack}>
              Back to the intro
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
