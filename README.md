# Global Collaborative Coding Environment (v1)

🔗 **Live demo:** https://collab-code-editor-six.vercel.app
(hosted on Vercel; the sync server runs on Render's free tier, so if it's
been idle a while the first connection may take 30–60s to wake up)

A browser-based editor where multiple people can edit the same code in
real time, see each other's cursors, and run the code in a sandboxed
iframe. This is the v1 scope: single JS file, no auth, no persistence.

## How it works

- **Yjs** is a CRDT (conflict-free replicated data type) library. Every
  client holds a local `Y.Doc`; edits are represented as operations that
  merge automatically and deterministically, even out of order — that's
  what makes concurrent editing not corrupt the document.
- **y-websocket** is the transport: it relays those CRDT updates between
  clients through the Node server in `server/`. The server doesn't
  understand code — it just rebroadcasts opaque binary updates.
- **y-codemirror.next** binds the shared `Y.Text` to a CodeMirror 6
  instance, so typing updates the CRDT and CRDT updates render in the
  editor — including *other users'* cursors (via Yjs "awareness").
- **Sandbox.jsx** runs submitted code inside an `<iframe sandbox="allow-scripts">`
  with no `allow-same-origin`, so it can't touch cookies, localStorage,
  or the parent page. Communication is one-way `postMessage` calls.

## Run it locally

```bash
# Terminal 1 — start the sync server
cd server
npm install
npm start
# -> listening on ws://localhost:1234

# Terminal 2 — start the client
cd client
npm install
npm run dev
# -> open http://localhost:5173
```

Open the same URL in two browser tabs (or add `?room=my-room` to the
URL to pick a specific room) — typing in one tab should appear in the
other instantly, with a colored cursor showing who's typing where.

## Deployment

This is deployed as two independent services:

- **Server** (`server/`) → Render, as a Web Service (`npm install` /
  `npm start`). Public URL becomes the WebSocket endpoint at
  `wss://<render-url>`.
- **Client** (`client/`) → Vercel, as a static Vite build
  (`npm run build`, output `dist`). A `client/.env.production` file sets
  `VITE_WS_URL` to the Render server's `wss://` URL so the production
  build points at the live server instead of `localhost:1234`.

Render's free tier spins the server down after inactivity, so the first
request after idle time triggers a cold start (~30-60s) before it's
reachable — expected behavior, not a bug.

## What's new in this version

- **Persistence**: the server now uses `y-leveldb` to store every
  document update on disk (`server/rooms-db/` by default). Room state
  survives server restarts and reconnects — bound via y-websocket's
  `setPersistence` hook in `server/index.js`.
- **Lobby UI**: instead of hand-editing `?room=` in the URL, you now
  land on a lobby screen (`Lobby.jsx`) where you enter a display name,
  create a new room (random code) or join an existing one. Recently
  visited rooms are remembered per-browser via `localStorage` so you
  can rejoin with one click. `App.jsx` just switches between `Lobby`
  and `Room` (the old editor screen, now `Room.jsx`) based on session
  state.

## Known limitations (be upfront about these in interviews — they're good discussion points)

- **No real auth** — names are self-reported in the lobby, not verified.
  Anyone with the room code can join.
- **JS only** — the sandbox just uses `new Function()`. Supporting
  other languages means running code server-side in throwaway Docker
  containers with strict resource/time limits — a good "v2" to describe.
- **No horizontal scaling** — awareness/state and the LevelDB store
  both live on one server process/machine. Scaling to multiple server
  instances needs a shared pub/sub layer (Redis) for awareness and a
  shared/networked store instead of local LevelDB.
- **No room discovery beyond localStorage** — recent rooms are
  per-browser, not per-account. A real "workspace" concept needs a
  backend room registry.

## Suggested next steps, in order

1. Add real auth (e.g. a lightweight JWT or OAuth) so room membership
   and names aren't self-reported
2. Move execution server-side into a Docker sandbox to support
   multiple languages
3. Add file-tree support (multiple `Y.Text` instances per room, one
   per file, under a shared `Y.Map`)
4. Swap LevelDB for a networked store (e.g. Postgres + a Yjs adapter)
   so persistence works across multiple server instances
5. Add a Redis-backed awareness relay for horizontal scaling