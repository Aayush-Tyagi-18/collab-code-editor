# Global Collaborative Coding Environment (v1)

🔗 **Live demo:** https://collab-code-editor-six.vercel.app
(hosted on Vercel; the sync server runs on Render's free tier, so if it's
been idle a while the first connection may take 30–60s to wake up)

A browser-based editor where multiple people can edit code together in
real time — with live cursors, in-browser code execution (JavaScript and
Python), text chat, and voice presence, all in the same room.

## Features

- **Real-time collaborative editing** with live cursors and names, powered
  by a CRDT (see "How it works" below)
- **JavaScript and Python**, switchable per room, with a shared toggle so
  everyone sees the same language
- **In-browser code execution**, sandboxed — JavaScript runs instantly;
  Python runs via Pyodide (a WebAssembly build of the Python interpreter),
  loaded on first use
- **Text chat**, persisted with the room
- **Voice presence** over WebRTC — join/leave, mute, optional camera
- **Rooms with a lobby**: create a room, share the code, or rejoin a
  recent one

## How it works

- **Yjs** is a CRDT (conflict-free replicated data type) library. Every
  client holds a local `Y.Doc`; edits are represented as operations that
  merge automatically and deterministically, even out of order — that's
  what makes concurrent editing not corrupt the document. The same doc
  also holds the chat log (`Y.Array`) and the room's chosen language
  (`Y.Map`), so those stay in sync the same way the code does.
- **y-websocket** is the transport: it relays those CRDT updates between
  clients through the Node server in `server/`. The server doesn't
  understand code or chat content — it just rebroadcasts opaque binary
  updates, and persists them to disk via `y-leveldb` so room state
  survives restarts and reconnects.
- **y-codemirror.next** binds the shared `Y.Text` to a CodeMirror 6
  instance, so typing updates the CRDT and CRDT updates render in the
  editor — including *other users'* cursors (via Yjs "awareness"). The
  language (JS/Python) is swapped live via a CodeMirror `Compartment`
  without losing this binding.
- **Code execution** (`Sandbox.jsx` + `public/sandbox.html`) runs inside
  an `<iframe sandbox="allow-scripts">` with no `allow-same-origin`, so
  it can't touch cookies, localStorage, or the parent page. Inside that
  iframe, code runs in a Web Worker — JavaScript directly, Python via
  Pyodide loaded from a CDN on first run. Stopping a run reloads the
  iframe, which kills the worker instantly. All communication with the
  parent page is one-way `postMessage` calls.
- **Voice** (`VoicePanel.jsx`) uses PeerJS (a WebRTC wrapper) with its
  public signaling broker. Each client publishes its PeerJS ID into Yjs
  awareness — the same channel used for cursor presence — so peers can
  discover each other and connect directly; audio/video then flows
  peer-to-peer, not through either server.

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

Open the link in two browser tabs, create a room in one and join it from
the other (via the lobby) — typing, running code, chatting, and voice
should all sync between them.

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
reachable — expected behavior, not a bug. Voice calls don't touch either
server once connected (see "How it works" above), so Vercel and Render
only need to serve the app and handle sync/signaling, not media.

## Known limitations 

- **No real auth** — names are self-reported in the lobby, not verified.
  Anyone with the room code can join.
- **Two languages, browser-only** — JavaScript and Python both run
  client-side. Compiled languages (C++, Java, Go, ...) need server-side
  execution in a throwaway Docker container with strict resource/time
  limits — a good "v2" to describe.
- **Voice has no TURN server** — PeerJS's free broker only provides
  STUN, so calls can fail on restrictive/corporate NATs. A TURN server
  fixes this.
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
2. Move execution for compiled languages server-side into a Docker
   sandbox
3. Add file-tree support (multiple `Y.Text` instances per room, one
   per file, under a shared `Y.Map`)
4. Swap LevelDB for a networked store (e.g. Postgres + a Yjs adapter)
   so persistence works across multiple server instances
5. Add a Redis-backed awareness relay for horizontal scaling
6. Add a TURN server for voice reliability on restrictive networks
