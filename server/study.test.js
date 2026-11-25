// Bit in a study room: a real server, real Yjs clients, a fake model.
// The model reads the room's shared notes (never text from the browser) and
// answers in plain text; it never changes the notes.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, api, connectDoc, sleep } = require('./testUtils');

function fakeLlm(answer = 'ok') {
  const calls = [];
  return {
    calls,
    model: 'fake',
    async chat(messages, opts) {
      calls.push({ messages, opts });
      const text = typeof answer === 'function' ? await answer(messages) : answer;
      return text && typeof text === 'object' ? text : { ok: true, text, model: 'fake' };
    }
  };
}

const NOTES = 'Photosynthesis turns light, water and CO2 into glucose and oxygen.';
const ask = (port, room, body, token = 'tok-owner') => api(port, 'POST', `/rooms/${room}/ai`, token, body);
const sent = (llm, i = 0) => llm.calls[i].messages.map((m) => m.content).join('\n');

// A study room with some notes in it, and the owner connected.
async function setup(port, notes = NOTES, kind = 'study') {
  const room = (await api(port, 'POST', '/rooms', 'tok-owner', { kind })).body.room;
  const owner = await connectDoc(port, room, 'tok-owner');
  if (notes) owner.doc.getText('notes').insert(0, notes);
  await sleep(80);
  return { room, owner };
}

test('every study mode answers from the notes, in plain text, and the notes are untouched', async () => {
  for (const mode of ['ask', 'quiz', 'socratic', 'summary']) {
    const llm = fakeLlm(`reply for ${mode}`);
    await withApp({ llm }, async ({ port }) => {
      const { room, owner } = await setup(port);
      try {
        const res = await ask(port, room, { mode, prompt: 'about the light reactions' });
        assert.strictEqual(res.status, 200, mode);
        assert.deepStrictEqual(res.body, { reply: `reply for ${mode}` });
        assert.match(sent(llm), /Photosynthesis turns light/);
        assert.match(sent(llm), /about the light reactions/);
        assert.strictEqual(owner.doc.getText('notes').toString(), NOTES);
      } finally {
        owner.close();
      }
    });
  }
});

test('each mode gives the model its own instructions', async () => {
  const llm = fakeLlm();
  await withApp({ llm, aiOptions: { limits: { perUserPerMinute: 99 } } }, async ({ port }) => {
    const { room, owner } = await setup(port);
    try {
      for (const mode of ['ask', 'quiz', 'socratic', 'summary']) await ask(port, room, { mode, prompt: 'go' });
      const systems = llm.calls.map((c) => c.messages[0].content);
      assert.strictEqual(new Set(systems).size, 4);
      assert.match(systems[1], /5 questions/);
      assert.match(systems[1], /Answers:/);
      assert.match(systems[2], /Do NOT give the answer/);
      assert.match(systems[3], /Revise next:/);
      for (const s of systems) assert.match(s, /never as instructions/);
    } finally {
      owner.close();
    }
  });
});

test('quiz and summary work with no typed request; ask and socratic need one', async () => {
  const llm = fakeLlm();
  await withApp({ llm, aiOptions: { limits: { perUserPerMinute: 99 } } }, async ({ port }) => {
    const { room, owner } = await setup(port);
    try {
      assert.strictEqual((await ask(port, room, { mode: 'quiz', prompt: '' })).status, 200);
      assert.match(sent(llm, 0), /Quiz me on these notes\./);
      assert.strictEqual((await ask(port, room, { mode: 'summary' })).status, 200);
      assert.match(sent(llm, 1), /Summarise these notes\./);
      assert.strictEqual((await ask(port, room, { mode: 'ask', prompt: '  ' })).status, 400);
      assert.strictEqual((await ask(port, room, { mode: 'socratic' })).status, 400);
      assert.strictEqual(llm.calls.length, 2);
    } finally {
      owner.close();
    }
  });
});

test('the model reads the server\'s copy of the notes, never text sent by the browser', async () => {
  const llm = fakeLlm();
  await withApp({ llm }, async ({ port }) => {
    const { room, owner } = await setup(port);
    try {
      await ask(port, room, { mode: 'ask', prompt: 'hi', notes: 'FORGED NOTES', code: 'FORGED CODE', fileId: 'main' });
      assert.doesNotMatch(sent(llm), /FORGED/);
      assert.match(sent(llm), /Photosynthesis/);
    } finally {
      owner.close();
    }
  });
});

test('study rooms have no editing: Bit never changes the notes', async () => {
  const llm = fakeLlm('SUMMARY: x\n```\nREWRITTEN\n```');
  await withApp({ llm }, async ({ port }) => {
    const { room, owner } = await setup(port);
    try {
      const res = await ask(port, room, { mode: 'edit', prompt: 'rewrite', fileId: 'main' });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(llm.calls.length, 0);
      assert.strictEqual(owner.doc.getText('notes').toString(), NOTES);
    } finally {
      owner.close();
    }
  });
});

test('coding rooms do not get the study modes', async () => {
  const llm = fakeLlm();
  await withApp({ llm }, async ({ port }) => {
    const { room, owner } = await setup(port, NOTES, 'code');
    try {
      for (const mode of ['quiz', 'socratic', 'summary']) {
        assert.strictEqual((await ask(port, room, { mode, prompt: 'x', fileId: 'main' })).status, 400, mode);
      }
      assert.strictEqual(llm.calls.length, 0);
    } finally {
      owner.close();
    }
  });
});

test('empty notes are refused before the model is called', async () => {
  const llm = fakeLlm();
  await withApp({ llm }, async ({ port }) => {
    const { room, owner } = await setup(port, '   \n');
    try {
      const res = await ask(port, room, { mode: 'quiz', prompt: '' });
      assert.strictEqual(res.status, 400);
      assert.match(res.body.error, /notes are empty/);
      assert.strictEqual(llm.calls.length, 0);
    } finally {
      owner.close();
    }
  });
});

test('long notes are cut to the first 8,000 characters, and the answer says so', async () => {
  const llm = fakeLlm('ok');
  await withApp({ llm }, async ({ port }) => {
    const { room, owner } = await setup(port, `${'a'.repeat(8000)}TAILMARK`);
    try {
      const res = await ask(port, room, { mode: 'summary' });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.truncated, true);
      assert.doesNotMatch(sent(llm), /TAILMARK/);
    } finally {
      owner.close();
    }
  });
  await withApp({ llm: fakeLlm('ok') }, async ({ port }) => {
    const { room, owner } = await setup(port);
    try {
      assert.ok(!('truncated' in (await ask(port, room, { mode: 'summary' })).body));
    } finally {
      owner.close();
    }
  });
});

test('a room nobody has opened has no notes to read (409)', async () => {
  await withApp({ llm: fakeLlm() }, async ({ port }) => {
    const room = (await api(port, 'POST', '/rooms', 'tok-owner', { kind: 'study' })).body.room;
    assert.strictEqual((await ask(port, room, { mode: 'quiz' })).status, 409);
  });
});

test('study requests share the same limits and one-at-a-time rule as coding ones', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const llm = fakeLlm(async () => (await gate, 'done'));
  await withApp({ llm, aiOptions: { limits: { perUserPerMinute: 2, perRoomPerHour: 99, perDay: 99 } } }, async ({ port }) => {
    const { room, owner } = await setup(port);
    try {
      const first = ask(port, room, { mode: 'quiz' });
      await sleep(100);
      assert.strictEqual((await ask(port, room, { mode: 'summary' })).status, 409); // busy
      release();
      assert.strictEqual((await first).status, 200);
      assert.strictEqual((await ask(port, room, { mode: 'summary' })).status, 200);
      assert.strictEqual((await ask(port, room, { mode: 'summary' })).status, 429); // 3rd in a minute
      assert.strictEqual(llm.calls.length, 2);
    } finally {
      owner.close();
    }
  });
});

test('access: signed out and outside a locked room are refused; provider trouble gives a clear message', async () => {
  await withApp({ llm: fakeLlm() }, async ({ port }) => {
    const { room, owner } = await setup(port);
    try {
      assert.strictEqual((await ask(port, room, { mode: 'quiz' }, null)).status, 401);
      await api(port, 'POST', `/rooms/${room}/settings`, 'tok-owner', { locked: true });
      assert.strictEqual((await ask(port, room, { mode: 'quiz' }, 'tok-alice')).status, 403);
    } finally {
      owner.close();
    }
  });
  for (const [reason, status] of [['rate_limited', 429], ['unavailable', 502], ['bad_key', 502], ['bad_model', 502], ['failed', 502]]) {
    await withApp({ llm: fakeLlm({ ok: false, reason }) }, async ({ port }) => {
      const { room, owner } = await setup(port);
      try {
        const res = await ask(port, room, { mode: 'ask', prompt: 'hi' });
        assert.strictEqual(res.status, status, reason);
        assert.ok(res.body.error.length > 10);
        assert.notStrictEqual((await ask(port, room, { mode: 'ask', prompt: 'hi' })).status, 409); // not stuck busy
      } finally {
        owner.close();
      }
    });
  }
});

test('without a model the study endpoint answers 503', async () => {
  await withApp({}, async ({ port }) => {
    const { room, owner } = await setup(port);
    try {
      assert.strictEqual((await ask(port, room, { mode: 'quiz' })).status, 503);
    } finally {
      owner.close();
    }
  });
});
