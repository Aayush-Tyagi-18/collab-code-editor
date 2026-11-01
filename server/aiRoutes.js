// HTTP side of the AI participant:
//   GET  /ai/status            -> { enabled, name }                (sign-in required)
//   POST /rooms/:room/ai       -> ask a question, or let Bit edit a file
//
// The model is only ever given the text of ONE file, read by the server from
// the room's shared document (never text supplied by the browser), and the only
// thing it can change is that file. A free tier has hard limits, so requests are
// limited per person, per room and per day, and only one runs per room at a time.
const Y = require('yjs');
const { docs } = require('y-websocket/bin/utils');
const { createRateLimiter } = require('./rateLimit');
const agent = require('./aiAgent');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

function createAiRoutes({
  llm,
  now = Date.now,
  limits = {},
  typing = {},
  lingerMs = 6000,
  getDoc = (room) => docs.get(room)
} = {}) {
  const perUser = createRateLimiter({ limit: limits.perUserPerMinute ?? 6, windowMs: MIN, now });
  const perRoom = createRateLimiter({ limit: limits.perRoomPerHour ?? 40, windowMs: HOUR, now });
  const perDay = createRateLimiter({ limit: limits.perDay ?? 700, windowMs: 24 * HOUR, now });
  const busy = new Set(); // rooms where Bit is working right now
  const leaving = new Map(); // room -> timer that removes Bit's cursor after it finishes

  const enabled = Boolean(llm);

  function status() {
    return { enabled, name: agent.AI_USER.name };
  }

  function scheduleLeave(room, doc) {
    clearTimeout(leaving.get(room));
    const t = setTimeout(() => {
      leaving.delete(room);
      doc.awareness.setLocalState(null);
    }, lingerMs);
    if (t.unref) t.unref();
    leaving.set(room, t);
  }

  // Returns { status, body }; the caller has already checked sign-in and that
  // the person may be in this room.
  async function handle({ room, user, body }) {
    if (!enabled) return { status: 503, body: { error: 'The AI helper is not set up on this server.' } };

    const mode = body && body.mode;
    const prompt = typeof (body && body.prompt) === 'string' ? body.prompt.trim().slice(0, agent.MAX_PROMPT_CHARS) : '';
    if (mode !== 'ask' && mode !== 'edit') return { status: 400, body: { error: 'mode must be "ask" or "edit".' } };
    if (!prompt) return { status: 400, body: { error: 'Say what you would like Bit to do.' } };

    const doc = getDoc(room);
    if (!doc) return { status: 409, body: { error: 'Open the room first, then ask again.' } };
    const file = agent.readFile(doc, body.fileId);
    if (!file) return { status: 404, body: { error: 'That file no longer exists.' } };

    const before = file.text.toString();
    if (before.length > agent.MAX_FILE_CHARS) {
      return {
        status: 413,
        body: { error: `This file is too long for Bit (limit ${agent.MAX_FILE_CHARS} characters). Try a shorter file.` }
      };
    }
    if (!before.trim()) return { status: 400, body: { error: 'This file is empty, so there is nothing to work on yet.' } };

    if (busy.has(room)) return { status: 409, body: { error: 'Bit is busy with another request in this room.' } };
    if (!perUser(user.id)) return { status: 429, body: { error: 'You are asking too quickly. Try again in a minute.' } };
    if (!perRoom(room)) return { status: 429, body: { error: 'This room has used its AI requests for now. Try again later.' } };
    if (!perDay('all')) return { status: 429, body: { error: "Bit has used up today's free AI allowance. Try again tomorrow." } };

    busy.add(room);
    try {
      const input = { fileName: file.name, language: file.language, code: before, prompt };
      const result = await llm.chat(
        mode === 'ask' ? agent.buildAskMessages(input) : agent.buildEditMessages(input),
        { maxTokens: mode === 'ask' ? 700 : 2000 }
      );
      if (!result.ok) {
        const message = {
          rate_limited: 'The AI service is busy right now (free-tier limit). Try again in a minute.',
          unavailable: "Couldn't reach the AI service. Try again.",
          bad_key: "The AI helper's key was rejected. Whoever runs this server needs to check it.",
          bad_model: "The AI model isn't available any more. Whoever runs this server needs to update it.",
          failed: 'The AI service had a problem. Try again.'
        }[result.reason] || 'The AI service had a problem. Try again.';
        return { status: result.reason === 'rate_limited' ? 429 : 502, body: { error: message } };
      }

      if (mode === 'ask') return { status: 200, body: { reply: result.text.trim() } };

      const parsed = agent.parseEditReply(result.text);
      if (!parsed) return { status: 502, body: { error: "Bit didn't come back with code. Try rephrasing." } };
      if (parsed.code.length > agent.MAX_FILE_CHARS * 2) {
        return { status: 502, body: { error: 'Bit’s answer was too long to apply.' } };
      }
      // Models routinely drop the file's final newline inside a code block;
      // keep whatever the file already had so a no-op isn't seen as a change.
      let after = parsed.code;
      if (before.endsWith('\n') && !after.endsWith('\n')) after += '\n';
      if (after === before) return { status: 200, body: { changed: false, summary: parsed.summary } };

      // People kept typing while the model was thinking: applying a change that
      // was worked out against older text would garble the file, so don't.
      if (file.text.toString() !== before) {
        return { status: 409, body: { error: 'The file changed while Bit was working. Ask again.' } };
      }

      clearTimeout(leaving.get(room));
      await agent.typeChange({
        Y,
        doc,
        ytext: file.text,
        fileId: body.fileId,
        change: agent.diffRange(before, after),
        ...typing
      });
      scheduleLeave(room, doc);
      return { status: 200, body: { changed: true, summary: parsed.summary, before, after } };
    } finally {
      busy.delete(room);
    }
  }

  return { status, handle };
}

module.exports = { createAiRoutes };
