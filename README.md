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
- **Rooms that survive restarts**: code, chat, owners, locks and member lists
  are stored in Postgres (Supabase), not on the server's disk, so a redeploy
  or restart doesn't wipe them
- **Host controls**: whoever creates a room owns it and can **lock** it (newcomers
  must ask to join; the host sees who is waiting and admits or denies them) and
  **turn chat off** (only the host can post). Both are enforced by the server

## How it works

- **Yjs** is a CRDT library. Every client holds a local `Y.Doc`; edits become
  operations that merge deterministically, even out of order. The same doc
  also holds the chat log (`Y.Array`) and the chosen language (`Y.Map`), so
  those sync exactly like the code does.
- **y-websocket** relays those updates between clients through the Node server
  in `server/`, which saves them through a small storage layer so rooms survive
  restarts. The server never interprets code or chat — it moves opaque updates.
- **Storage.** The server only needs a handful of operations from its store
  (load a document, append an update, read and write a few settings), so the
  store is swappable. In production it is **Postgres** (`pgPersistence.js`,
  Supabase's free tier); for local development it is **LevelDB** files, which
  need no setup. Choosing between them is one environment variable
  (`DATABASE_URL`). The Postgres store keeps each edit as a row and periodically
  merges a document's history into one row so the database doesn't grow without
  bound. Because a hosted database can blip, saves are retried, and if the
  database stays unreachable the updates are held in memory and written as soon
  as it returns; the failure never takes the server down. On a redeploy
  (`SIGTERM`) the server finishes pending saves before exiting. The tables live
  in their own `collab` schema rather than `public`, and have row-level security
  switched on, so the public Supabase API key cannot read them; only the server,
  using the database password, can.
- **y-codemirror.next** binds the shared text to CodeMirror 6, including other
  users' cursors (Yjs "awareness"). The language is swapped live through a
  CodeMirror `Compartment`.
- **Auth.** Supabase handles passwords and the verification email. The client
  sends its access token when opening the WebSocket; the server checks it with
  Supabase and requires a confirmed email *before* the connection is upgraded
  — an unverified or missing token gets a `401` and Yjs sync never starts.
- **Ownership and moderation.** `POST /rooms` makes the server create the room
  and record the caller's account as its owner; settings (locked, chat off) and
  the list of people allowed back in are persisted in the database. Because the shared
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

Leave `DATABASE_URL` out of your local `server/.env`: without it the server
stores rooms in local LevelDB files, which is what you want for development
(setting it would make your local server read and write the live database).

### Environment variables

| Where | Variable | Purpose |
|---|---|---|
| `client/.env` (+ `.env.production` or Vercel settings) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Supabase project (the anon key is designed to be public) |
| same | `VITE_WS_URL` | Server URL, e.g. `wss://your-app.onrender.com` (defaults to `ws://localhost:1234`) |
| `server/.env` (local) / Render dashboard (deployed) | `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Lets the server verify tokens. **If unset, every connection is rejected** |
| Render dashboard (deployed) | `DATABASE_URL` | Postgres connection string (Supabase **session pooler**) where rooms are stored. If unset, rooms go to local LevelDB files (`DB_DIR`, default `./rooms-db`) and are lost when the host restarts. If set but unreachable, the server refuses to start rather than quietly falling back to disk |
| same, optional | `METERED_DOMAIN`, `METERED_SECRET_KEY` | Dedicated TURN relay. Secret key stays server-side |

`server/.env` is git-ignored; `npm start` (used by Render) reads real environment
variables only.

## Tests and CI

```bash
cd server && npm test   # Node's built-in test runner
cd client && npm test   # Vitest
```

- **Server (106 tests):** token verification and its cache, the room store
  (ownership, members, knocks and their expiry), integration tests that boot
  real server instances on ephemeral ports — WebSocket auth gating, room
  persistence, the lock / knock / admit / deny flow, owner-only enforcement,
  settings surviving a restart, and chat being switched off on live connections
  using real Yjs clients — and the Postgres storage layer, tested against a
  real Postgres engine running in-process (PGlite): data surviving a "restart"
  of the whole server, history compaction, writes racing a compaction, the
  server staying up through a database outage and saving queued edits
  afterwards, and the tables being private with row-level security on. A
  further 4 tests exercise the real `pg` driver and run when `TEST_DATABASE_URL`
  points at a Postgres server.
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
  with the environment variables above set in Render's dashboard, including
  `DATABASE_URL`.
- **Database** → a Supabase project's Postgres, reached through its session
  pooler connection string. The server creates its own tables on startup.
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
- **Free-tier hosting.** Render's free web service sleeps after 15 minutes
  without traffic, so the first request afterwards can take 30–60 seconds, and
  Supabase's free projects pause after a period of inactivity (restorable from
  the dashboard). During a short database outage the server holds recent edits
  in memory and saves them when the database returns; a server restart in the
  middle of a long outage would lose those.
- **The database connection is encrypted, but the server's certificate is not
  verified**, because Supabase's pooler certificate is not in Node's default
  trust store.
- **Two languages, browser-only.** Compiled languages would need sandboxed
  server-side execution (e.g. throwaway Docker containers). Python `input()`
  takes pre-supplied values rather than pausing live, because true blocking
  input needs `SharedArrayBuffer`, which requires site-wide cross-origin
  isolation headers.
- **Voice is a peer-to-peer mesh**, so it suits small rooms; each person
  connects to every other person. Default relays are shared and best-effort.
- **Single server process.** Presence state and the in-memory copies of open
  documents live in one process; scaling out would need shared pub/sub (e.g.
  Redis) so several servers can relay to each other. The data itself is already
  in a networked database.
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
6. Redis pub/sub for running more than one server process
