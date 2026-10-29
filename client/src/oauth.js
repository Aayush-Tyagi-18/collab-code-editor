// Social sign-in (GitHub, Google) through Supabase. Kept out of the React
// component so the logic can be tested without rendering anything.
//
// Adding another provider later (Supabase supports many): turn it on in the
// Supabase dashboard, then add one entry here and an icon in Auth.jsx.
export const OAUTH_PROVIDERS = [
  { id: 'github', label: 'Continue with GitHub' },
  { id: 'google', label: 'Continue with Google' }
];

// A message a person can act on for a failed start. Supabase answers with
// "Unsupported provider: provider is not enabled" when a provider has not
// been switched on in the dashboard yet.
export function describeOAuthError(err) {
  const text = String((err && err.message) || '');
  if (/provider is not enabled|unsupported provider/i.test(text)) {
    return "That sign-in option isn't turned on yet.";
  }
  return text || "Couldn't start sign-in. Please try again.";
}

// Sends the browser to the provider's login page; on success the page
// navigates away, so there is nothing to do afterwards.
// redirectTo is the site's own address (not a /r/<code> path): an invite is
// remembered separately in localStorage and picked up again after the return.
export async function startOAuth(client, provider, origin = window.location.origin) {
  try {
    const { error } = await client.auth.signInWithOAuth({
      provider,
      options: { redirectTo: origin }
    });
    return error ? { ok: false, error: describeOAuthError(error) } : { ok: true };
  } catch (err) {
    return { ok: false, error: describeOAuthError(err) };
  }
}
