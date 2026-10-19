# Global Collaborative Coding Environment

🔗 **Live demo:** https://collab-code-editor-six.vercel.app
(client on Vercel; the sync server runs on Render's free tier, so if it has
been idle the first connection can take 30–60s to wake up)

A browser-based editor where multiple people write code together in real
time — live cursors, in-browser code execution (JavaScript and Python), text
chat and voice — behind real, email-verified accounts.

## Features

- **Real-time collaborative editing** with live cursors and names, built on a
  CRDT so concurrent edits merge instead of conflicting
- **Accounts**: email + password sign-up with mandatory email verification
  (Supabase Auth). The sync server verifies every connection itself, so the
  UI can't be bypassed
- **JavaScript and Python**, switchable per room (the choice is shared by
  everyone in the room), executed in a sandbox in the browser
- **Text chat** that persists with the room
- **Voice** (WebRTC): join/leave, mute, optional camera
- **Rooms**: create one, join by code, or reopen a recent one. Joining a code
  that doesn't exist yields an error rather than silently creating an empty room
- **Host controls**: whoever creates a room owns it and can **lock** it (newcomers
  must ask to join; the host sees who is waiting and admits or denies them) and
  **turn chat off** (only the host can post). Both are enforced by the server

## How it works

- **Yjs** is a CRDT library. Every client holds a local `Y.Doc`; edits become
  operations that merge deterministically, even out of order. The same doc
  also holds the chat log (`Y.Array`) and the chosen language (`Y.Map`), so
  those sync exactly like the code does.
- **y-websocket** relays those updates between clients through the Node server
  in `server/`, which persists them to disk with `y-leveldb` so rooms survive
  restarts. The server never interprets code or chat — it moves opaque updates.
- **y-codemirror.next** binds the shared text to CodeMirror 6, including other
  users' cursors (Yjs "awareness"). The language is swapped live through a
  CodeMirror `Compartment`.
- **Auth.** Supabase handles passwords and the verification email. The client
  sends its access token when opening the WebSocket; the server checks it with
  Supabase and requires a confirmed email *before* the connection is upgraded
  — an unverified or missing token gets a `401` and Yjs sync never starts.
- **Ownership and moderation.** `POST /rooms` makes the server create the room
  and record the caller's account as its owner; settings (locked, chat off) and
  the list of people allowed back in are persisted in LevelDB. Because the shared
  document relays whatever a client sends, none of this lives there — a modified
  browser could overwrite it. Instead the server enforces it: a locked room
  refuses new WebSocket connections at the door (`403`) unless the person is the
  owner or already a member; people who knock wait on a screen that polls
  `/rooms/:room/access` until the host answers. Chat is its own document
  (`<room>~chat`), and while chat is off the server drops document writes from
  everyone but the owner — including on connections that are already open — so
  switching chat off isn't just a greyed-out box. The host's panel and the
  guests' view poll `/rooms/:room/state` every few seconds.
- **Code execution** runs inside an `<iframe sandbox="allow-scripts">` with no
  `allow-same-origin` (so it can't touch cookies, storage or the page), in a
  Web Worker. Python uses Pyodide (Python compiled to WebAssembly), downloaded
  on first run. Stopping a run reloads the iframe, which kills the worker.
  `input()` reads from a box of pre-supplied values.
- **Voice** uses PeerJS (a WebRTC wrapper). Each client publishes its PeerJS ID
  through Yjs awareness, so peers discover each other and connect directly —
  audio doesn't pass through this project's servers. PeerJS's own shared TURN
  relays are the default fallback when a direct connection fails. Optionally,
  the server can mint short-lived credentials for a dedicated
  [Metered](https://www.metered.ca) TURN relay (`GET /turn-credentials`, sign-in
  required), whose relay list typically includes port 443/TCP options for strict firewalls. If it isn't
  configured, voice simply uses PeerJS's defaults.

## Run it locally

```bash
# Terminal 1 — sync server
cd server
npm install
npm run dev        # loads server/.env (see below). `npm start` does NOT read .env
# -> ws://localhost:1234

# Terminal 2 — client
cd client
npm install
npm run dev
# -> http://localhost:5173
```

### Environment variables

| Where | Variable | Purpose |
|---|---|---|
| `client/.env` (+ `.env.production` or Vercel settings) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Supabase project (the anon key is designed to be public) |
| same | `VITE_WS_URL` | Server URL, e.g. `wss://your-app.onrender.com` (defaults to `ws://localhost:1234`) |
| `server/.env` (local) / Render dashboard (deployed) | `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Lets the server verify tokens. **If unset, every connection is rejected** |
| same, optional | `METERED_DOMAIN`, `METERED_SECRET_KEY` | Dedicated TURN relay. Secret key stays server-side |

`server/.env` is git-ignored; `npm start` (used by Render) reads real environment
variables only.

## Tests and CI

```bash
cd server && npm test   # Node's built-in test runner
cd client && npm test   # Vitest
```

- **Server (84 tests):** token verification and its cache, the room store
  (ownership, members, knocks and their expiry), and integration tests that boot
  real server instances on ephemeral ports — WebSocket auth gating, room
  persistence, the lock / knock / admit / deny flow, owner-only enforcement,
  settings surviving a restart, and chat being switched off on live connections
  using real Yjs clients.
- **Client (98 tests):** the API layer, polling hook, host panel, waiting screen,
  chat panel, and the lobby and room screens (with the network and heavy children
  faked), plus recent-rooms storage and the language registry.
- **Not covered:** React components, the Pyodide sandbox, voice/WebRTC, and
  real Supabase/Metered calls (those are faked). These need a browser-level
  (e.g. Playwright) test layer.

GitHub Actions (`.github/workflows/ci.yml`) runs install, tests and build for
both packages on every push and pull request to `main`, plus a boot check that
starts the real server entry point. Vercel and Render then auto-deploy `main`,
which is the CD half.

Writing the tests found real bugs: the persistence hook attached its
save-listener only after loading existing data, so an edit made during that
window could go unsaved (it now matches the reference implementation in
`y-websocket`); and, while building host controls, an authorization check that
answered `403` but let the change through anyway.

## Deployment

- **Server** (`server/`) → Render Web Service (`npm install` / `npm start`),
  with the environment variables above set in Render's dashboard.
- **Client** (`client/`) → Vercel static Vite build (`npm run build`, output `dist`).

## Known limitations

- **Host controls are deliberately small.** One owner per room (no transfer),
  and no way to remove someone who is already in. Rooms are open until the host
  locks them; the host's approval only applies to a *locked* room, and a knock
  waits for a host who is actually there (unanswered knocks expire after 15
  minutes). The host sees each requester's verified email next to the name they
  typed, so a stranger can't pass as someone the host knows. `/room-exists` is unauthenticated (it reveals
  only a boolean).
- **Moderation changes take a few seconds to show up**, since clients poll
  rather than being pushed updates.
- **Rooms created before ownership existed have no host** and stay open to any
  verified user. Chat history from before chat moved to its own document is not
  shown.
- **Ephemeral storage on Render's free tier.** Room data lives in LevelDB on
  local disk, which can be wiped on redeploy.
- **Two languages, browser-only.** Compiled languages would need sandboxed
  server-side execution (e.g. throwaway Docker containers). Python `input()`
  takes pre-supplied values rather than pausing live, because true blocking
  input needs `SharedArrayBuffer`, which requires site-wide cross-origin
  isolation headers.
- **Voice is a peer-to-peer mesh**, so it suits small rooms; each person
  connects to every other person. Default relays are shared and best-effort.
- **Single server process.** Presence state and the LevelDB store live on one
  machine; scaling out needs shared pub/sub (e.g. Redis) and a networked store.
- **The auth token is read when the socket opens.** A reconnect long after the
  token has expired would need a page reload.
- **Recent rooms are stored per browser**, not per account.

## Ideas for next

1. AI pair-programmer that joins a room as a participant and edits the shared doc
2. Multi-file projects (a map of shared files per room)
3. More host tools: remove a participant, transfer ownership, a push channel
   instead of polling
4. Browser-level end-to-end tests
5. Sandboxed compiled-language execution
6. Redis + a networked database for horizontal scaling
