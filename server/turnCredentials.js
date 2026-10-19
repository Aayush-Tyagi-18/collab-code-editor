// Mints a short-lived TURN credential from Metered.ca and returns the
// ready-to-use ICE servers array (STUN + TURN URLs, plus a username/
// password pair). This must run server-side only: the Metered *secret*
// key is powerful (can create/list/revoke credentials) and must never
// reach the browser. The per-credential apiKey this mints is itself
// short-lived and scoped, but we resolve it to the final ICE array
// ourselves so the client only ever receives that, never the apiKey.
//
// fetchImpl is injectable so tests can supply a fake Metered response.
async function getTurnIceServers({
  domain,
  secretKey,
  expirySeconds = 3600,
  fetchImpl = fetch
}) {
  if (!domain || !secretKey) return null;

  const createRes = await fetchImpl(
    `https://${domain}.metered.live/api/v1/turn/credential?secretKey=${secretKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiryInSeconds: expirySeconds, label: 'collab-voice' })
    }
  );
  if (!createRes.ok) return null;
  const created = await createRes.json();
  if (!created || !created.apiKey) return null;

  const iceRes = await fetchImpl(
    `https://${domain}.metered.live/api/v1/turn/credentials?apiKey=${created.apiKey}`
  );
  if (!iceRes.ok) return null;
  const iceServers = await iceRes.json();
  return Array.isArray(iceServers) ? iceServers : null;
}

module.exports = { getTurnIceServers };
