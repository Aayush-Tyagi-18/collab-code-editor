# Global Collaborative Coding Environment

🔗 **Live demo:** https://collab-code-editor-six.vercel.app
(client on Vercel; the sync server runs on Render's free tier, so if it has
been idle the first connection can take 30–60s to wake up)

A browser-based editor where multiple people write code together in real
time — live cursors, multi-file projects, in-browser code execution
(JavaScript and Python), text chat and voice — behind real, email-verified
accounts.

## Features

- **Real-time collaborative editing** with live cursors and names, built on a
  CRDT so concurrent edits merge instead of conflicting
- **Accounts**: email + password sign-up with mandatory email verification
  (Supabase Auth). The sync server verifies every connection itself, so the
  UI can't be bypassed
- **Multi-file projects**: a file list beside the editor to add, rename and
  delete `.js` and `.py` files. Everyone edits the same project live, each
  person has their own open file, and dots in the list show who else is in each
  file. Each file's language comes from its extension
- **Run in the browser** (sandboxed): JavaScript runs the open file; Python files
  can `import` each other, so `import helpers` finds `helpers.py`
- **Text chat** that persists with the room
- **Voice** (WebRTC): join/leave, mute, optional camera, with clear errors and a
  per-person indicator that shows whether audio actually connected
- **Rooms**: create one, join by code, or reopen a recent one. Joining a code
  that doesn't exist yields an error rather than silently creating an empty room
- **Invite links**: every room has a link (`/r/<code>`) that one click copies;
  opening it takes you straight to a join card, after signing in if needed
- **Rooms that survive restarts**: code, chat, owners, locks and member lists
  are stored in Postgres (Supabase), not on the server's disk, so a redeploy
  or restart doesn't wipe them
- **Sign in with GitHub or Google**, as well as email and password. The
  provider has already verified the address, so there is no confirmation email
- **AI helper ("Bit")**: ask questions about the open file in private, or let Bit
  edit it. Bit joins the room with its own cursor and types the change in where
  everyone can watch; Undo puts the file back if nobody has touched it since.
  It runs on a free model tier, entirely optional
- **Room niceties**: a collapsible file list (Ctrl+B), a draggable divider that
  resizes the output panel, a round play/stop button, and an output bar showing
  how long a run took with Copy and Clear
- **Study rooms**: a second kind of room on the same platform. Shared notes
  everyone edits live (with cursors), a shared focus/break timer, a goals
  checklist, voice and chat, and Bit as a tutor that quizzes you from the notes,
  summarises them, answers questions or guides you with questions instead of
  answers. Start one from the lobby, or tap the landing-page mascot three times
  (its speech bubble says "Tap me 3 times if you don't wanna code", then counts
  you in) to watch it fly to the middle, flash and evolve into its study form
- **Host controls**: whoever creates a room owns it and can **lock** it (newcomers
  must ask to join; the host sees who is waiting and admits or denies them) and
  **turn chat off** (only the host can post). Both are enforced by the server

## How it works

- **Yjs** is a CRDT library. Every client holds a local `Y.Doc`; edits become
  operations that merge deterministically, even out of order. The room's
  document holds the project's files, so they sync exactly like typing does.
  Chat is a separate document (see Ownership and moderation).
- **Project files.** The document has a map of files, each with a name and its
  own `Y.Text`, so people editing different files never touch each other's
  data, and the server stores all of it without knowing files exist. Rooms from
  before multi-file support held a single text; the first client to open one
  turns it into `main.js` or `main.py`. Two people opening a new room at the same
  moment must not each create a first file, so that file has a fixed id and is
  only created after the first sync with the server — both writes land on the
  same key and merge into one. A shared document can't forbid two people
  creating `utils.py` at the same instant, so duplicate names are made unique at
  read time (`utils.py` and `utils_2.py`) and every client works out the same
  names. File names are restricted to plain identifiers ending in `.js` or `.py`
  (so a Python file is always importable and never a path), and malformed
  entries written by a modified browser are ignored.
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
  users' cursors (Yjs "awareness"). Switching files rebuilds the editor on that
  file's text, and the language (from the file's extension) is applied through a
  CodeMirror `Compartment`. A cursor is tied to one file's text, so people only
  see each other's cursors while they are in the same file.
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
  The page sends the open file plus every Python file in the project. Before
  each Python run the worker clears the previous run's files, writes the current
  ones into Python's working folder, forgets any module imported earlier (so an
  edit to `helpers.py` takes effect on the next run instead of a cached copy)
  and runs the open file as `__main__`. Only plain module names are accepted as
  file names, so nothing can be written outside that folder. JavaScript files
  run on their own: there is no module loader inside the sandbox. `input()`
  reads from a box of pre-supplied values.
- **Voice** uses PeerJS (a WebRTC wrapper). Each client publishes its PeerJS ID
  through Yjs awareness, so peers discover each other and connect directly —
  audio doesn't pass through this project's servers. PeerJS's own shared TURN
  relays are the default fallback when a direct connection fails. Optionally,
  the server can mint short-lived credentials for a dedicated
  [Metered](https://www.metered.ca) TURN relay (`GET /turn-credentials`, sign-in
  required), whose relay list typically includes port 443/TCP options for strict firewalls. If it isn't
  configured, voice simply uses PeerJS's defaults. The panel gives up with a
  readable message if the signaling service never answers (releasing the
  microphone), explains microphone permission problems, and shows a dot per
  person for whether their audio connected, since the name chips alone only say
  who joined.
- **Loading before syncing.** `y-websocket` starts loading a room's saved
  contents when it is first opened but does not wait for the load before
  syncing the first client. With a networked database, the first person back
  after a restart could be handed an empty room, and their browser would then
  create a fresh starter file that could overwrite the real one (reproduced:
  7 times in 12 with a database that took 400 ms). The server now remembers each
  room's loading promise and holds a connection at the door until it has settled.
- **Social sign-in.** Supabase does the OAuth round trip (`signInWithOAuth`) and
  returns to the site root; an invite link is remembered separately in
  `localStorage`, so it survives the trip. The server is unchanged: it still asks
  Supabase who a token belongs to and still requires a confirmed email.
- **AI helper.** Everything runs on the server, which holds the provider key.
  `GET /ai/status` tells the client whether to show the helper at all. In **ask**
  mode the server reads one file out of the room's shared document (never code
  supplied by the browser), sends it to an OpenAI-compatible chat endpoint (Groq
  by default; Gemini and others by changing environment variables) and returns
  the answer. In **edit** mode it asks for the complete new file, works out the
  smallest change (common start and end kept), checks nobody has typed in the
  file since it read it, and then applies the change straight into the shared
  `Y.Text`: the old part is deleted, the new part is typed in small chunks, and
  Bit's presence is published through the server document's awareness (a user
  entry, the file it is in, and a relative-position cursor the editor already
  knows how to draw). Prompt injection is limited by construction: the model has
  no tools, only one file is ever in play, and the only side effect is replacing
  that file. Limits (per person, per room, per day) and one request at a time per
  room protect a free tier.
- **Room kinds.** A room is `code` or `study`, chosen when it is created and
  stored with the room's other server-side settings (owner, lock, members). The
  server tells the client the kind when it lets someone in, so a guest lands in
  the right kind of room; rooms from before study rooms existed are coding
  rooms. Both kinds share one connection hook (`useRoomSession`), one top bar,
  and the same chat, voice, invite and host-control code; only the middle of the
  screen differs. A study room keeps its state in the same shared document as
  everything else: `notes` (text), `timer` (a map) and `goals` (a list of maps),
  so it syncs, persists and survives restarts with no new server code. Things
  read back from the document are validated, since a modified browser can write
  anything into it.
- **Bit as a study tutor.** In a study room the server reads the room's shared
  notes (never text sent by the browser), cuts them to the first 8,000
  characters, and asks the model in one of four modes (ask, quiz, guide,
  summarise). Every mode answers in plain text in the panel and none changes the
  notes. Each request is independent, so "guide me" is one hint and one question
  per ask, not a remembered conversation.
- **The theme and the mascot.** The study look is a set of CSS variables switched
  on by `data-theme="study"` on the page, so the whole interface changes colour
  at once. The mascot is always drawn with a graduation cap and glasses that the
  study theme reveals; the landing-page transformation is a short overlay that
  flies a copy of the mascot to the middle, flashes, flips the theme at the peak
  of the flash and fades. With reduced motion the theme just switches.
- **Invite links.** A room's link is `/r/<code>`. Opening it signs you in first
  if needed — the invite is remembered through sign-up and email confirmation
  — and then shows a one-click join card. It goes through the same server door
  as typing a code, so a locked room still makes the guest wait for the host: an
  invite is not a key. Inside a room the address bar shows the same link. The
  client's `vercel.json` rewrites `/r/<code>` to the app so the link also works
  when opened directly.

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
| same, optional | `AI_API_KEY` (or `GROQ_API_KEY`) | Key for the AI helper. Without it the helper is simply not shown |
| same, optional | `AI_BASE_URL`, `AI_MODEL`, `AI_FALLBACK_MODEL` | Any OpenAI-compatible provider (default Groq, `openai/gpt-oss-120b`, fallback `openai/gpt-oss-20b`). **Providers retire models**, so check these against the provider's current list if the helper stops working; the server warns at startup. When switching provider, set the fallback too |
| same, optional | `AI_DAILY_LIMIT`, `AI_REASONING_EFFORT` | Daily request cap (default 700); `low` for reasoning models that otherwise use the whole reply budget thinking |

`server/.env` is git-ignored; `npm start` (used by Render) reads real environment
variables only.

## Tests and CI

```bash
cd server && npm test   # Node's built-in test runner
cd client && npm test   # Vitest
```

- **Server (174 tests):** token verification and its cache, the room store
  (ownership, members, knocks and their expiry), integration tests that boot
  real server instances on ephemeral ports — WebSocket auth gating, room
  persistence, the lock / knock / admit / deny flow, owner-only enforcement,
  settings surviving a restart, and chat being switched off on live connections
  using real Yjs clients — and the Postgres storage layer, tested against a
  real Postgres engine running in-process (PGlite): data surviving a "restart"
  of the whole server, history compaction, writes racing a compaction, the
  server staying up through a database outage and saving queued edits
  afterwards, and the tables being private with row-level security on. The
  AI helper has its own tests (a fake model against a real server and real Yjs
  clients: edits reach everyone, limits, access, a file changing mid-request,
  provider errors) and so does the load-before-sync fix (a deliberately slow
  store). A
  further 4 tests exercise the real `pg` driver and run when `TEST_DATABASE_URL`
  points at a Postgres server.
- **Client (416 tests):** the API layer, polling hook, host panel, waiting
  screen, chat panel, and the lobby, room and app screens (with the network and
  heavy children faked); the multi-file data model, including concurrent cases
  simulated with several copies of a document (two people opening an empty room
  at once, creating the same file name at once, deleting a file while someone is
  typing in it); the file list; invite-link parsing and the sign-in and
  address-bar behaviour; the voice panel's failure handling; and the sandbox —
  the Python worker that ships in `sandbox.html` is run unchanged on a real
  Python engine (Pyodide, a dev dependency) to check imports between files,
  edits being picked up on the next run, `input()` and tracebacks, and the
  page's message passing is checked in a fake browser.
- **Not covered:** the CodeMirror editor component itself, real WebRTC audio,
  real Supabase/Metered calls (those are faked), and anything in a real browser.
  These need a browser-level (e.g. Playwright) test layer.

GitHub Actions (`.github/workflows/ci.yml`) runs install, tests and build for
both packages on every push and pull request to `main`, plus a boot check that
starts the real server entry point. Vercel and Render then auto-deploy `main`,
which is the CD half.

Writing the tests found real bugs: the persistence hook attached its
save-listener only after loading existing data, so an edit made during that
window could go unsaved (it now matches the reference implementation in
`y-websocket`); while building host controls, an authorization check that
answered `403` but let the change through anyway; and running the sandbox on a
real Python engine showed that `input()` values never reached the Python worker
and that `if __name__ == "__main__":` blocks silently never ran.

## Deployment

- **Server** (`server/`) → Render Web Service (`npm install` / `npm start`),
  with the environment variables above set in Render's dashboard, including
  `DATABASE_URL`.
- **Database** → a Supabase project's Postgres, reached through its session
  pooler connection string. The server creates its own tables on startup.
- **Client** (`client/`) → Vercel static Vite build (`npm run build`, output `dist`).
  `client/vercel.json` rewrites `/r/<code>` to the app so invite links work when
  opened directly.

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
- **Multi-file projects are deliberately simple.** Flat file names (no
  folders), only `.js` and `.py`, and up to 20 files. Python files can import each
  other; JavaScript files can't, so a JavaScript file runs on its own. If two
  people create the same file name at the same instant, one shows up as
  `name_2.py`. The file limit is enforced in the browser only, because the server
  relays opaque updates and can't see inside them.
- **Two languages, browser-only.** Compiled languages would need sandboxed
  server-side execution (e.g. throwaway Docker containers). Python `input()`
  takes pre-supplied values rather than pausing live, because true blocking
  input needs `SharedArrayBuffer`, which requires site-wide cross-origin
  isolation headers.
- **Invite links** need the app's rewrite rule on the host (included for
  Vercel). Reloading inside a room shows the join card again, one click to
  rejoin.
- **Voice is a peer-to-peer mesh**, so it suits small rooms; each person
  connects to every other person. Default relays are shared and best-effort.
- **Single server process.** Presence state and the in-memory copies of open
  documents live in one process; scaling out would need shared pub/sub (e.g.
  Redis) so several servers can relay to each other. The data itself is already
  in a networked database.
- **The auth token is read when the socket opens.** A reconnect long after the
  token has expired would need a page reload.
- **Study rooms are a first version.** Shared notes, a timer and goals, with Bit
  as a tutor; no whiteboard or flashcards yet. The timer uses each person's own
  clock, so computers whose clocks differ show times a few seconds apart. Bit
  reads only the first 8,000 characters of the notes. Anyone in the room can
  start or stop the timer and tick goals; only chat and the lock are host-only.
- **Recent rooms are stored per browser**, not per account.

- **The AI helper depends on a free tier.** Limits are small and providers change
  or retire models without much notice; the helper reports clearly when it is
  rate limited or when its model is gone. Whatever is in the open file is sent
  to the provider, so check its terms (some free tiers use content to improve
  their products) before inviting strangers. Bit handles one file of up to 8,000
  characters at a time, an edit is refused if people typed in the file while it
  was thinking, and Undo only works while the file is unchanged.
- **Social sign-in needs setup** in the Supabase dashboard and with each
  provider (GitHub OAuth app, Google Cloud OAuth client).

## Ideas for next

1. A host switch to turn the AI helper off in a room
2. Semantic search over a project and its chat (embeddings), and an
   evaluation harness for the AI features run in CI
3. In-browser models (voice captions with Whisper, local code suggestions)
4. Folders and tabs for projects, and sharing a run's output with the whole room
5. More host tools: remove a participant, transfer ownership, a push channel
   instead of polling
6. Browser-level end-to-end tests
7. Sandboxed compiled-language execution
8. Redis pub/sub for running more than one server process

