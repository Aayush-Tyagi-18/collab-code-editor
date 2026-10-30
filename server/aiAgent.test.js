const test = require('node:test');
const assert = require('node:assert');
const Y = require('yjs');
const { Awareness } = require('y-protocols/awareness');
const agent = require('./aiAgent');

// A file the way the client stores it: files map -> Y.Map { name, text }.
function projectDoc(code, name = 'main.py') {
  const doc = new Y.Doc();
  const file = new Y.Map();
  file.set('name', name);
  file.set('text', new Y.Text(code));
  doc.getMap('files').set('f1', file);
  doc.awareness = new Awareness(doc);
  awarenesses.push(doc.awareness);
  return { doc, text: file.get('text') };
}
const noWait = async () => {};
// Awareness keeps a timer running; stop them all so the test process can exit.
const awarenesses = [];
test.after(() => awarenesses.forEach((a) => a.destroy()));

test('parseEditReply reads the summary and the code block', () => {
  const r = agent.parseEditReply('SUMMARY: Added a docstring.\n```python\ndef f():\n    pass\n```\nThanks!');
  assert.deepStrictEqual(r, { summary: 'Added a docstring.', code: 'def f():\n    pass' });
});

test('parseEditReply copes with no language tag, a missing summary, and extra chatter', () => {
  assert.deepStrictEqual(agent.parseEditReply('```\nx = 1\n```'), { summary: 'Updated the file.', code: 'x = 1' });
  assert.strictEqual(agent.parseEditReply('I could not do that.'), null);
  assert.strictEqual(agent.parseEditReply(''), null);
  assert.strictEqual(agent.parseEditReply(undefined), null);
});

test('parseEditReply keeps code that itself contains backticks inside strings', () => {
  const r = agent.parseEditReply('SUMMARY: ok\n```js\nconst s = `hi ${1}`;\n```');
  assert.strictEqual(r.code, 'const s = `hi ${1}`;');
});

test('diffRange keeps the shared start and end and replaces only the middle', () => {
  assert.deepStrictEqual(agent.diffRange('hello world', 'hello brave world'), { from: 6, deleteLength: 0, insert: 'brave ' });
  assert.deepStrictEqual(agent.diffRange('a = 1\nb = 2\n', 'a = 1\nb = 3\n'), { from: 10, deleteLength: 1, insert: '3' });
  assert.deepStrictEqual(agent.diffRange('abc', 'abc'), { from: 3, deleteLength: 0, insert: '' });
  assert.deepStrictEqual(agent.diffRange('abc', ''), { from: 0, deleteLength: 3, insert: '' });
  assert.deepStrictEqual(agent.diffRange('', 'xyz'), { from: 0, deleteLength: 0, insert: 'xyz' });
});

test('applying diffRange always reproduces the new text', () => {
  const pairs = [['', 'a'], ['aaa', 'aa'], ['abcabc', 'abcXabc'], ['x\ny\nz', 'x\nz'], ['same', 'same'], ['ab', 'ba']];
  for (const [a, b] of pairs) {
    const { from, deleteLength, insert } = agent.diffRange(a, b);
    assert.strictEqual(a.slice(0, from) + insert + a.slice(from + deleteLength), b);
  }
});

test('readFile returns a well-formed file and refuses everything else', () => {
  const { doc } = projectDoc('x = 1', 'helpers.py');
  const f = agent.readFile(doc, 'f1');
  assert.strictEqual(f.name, 'helpers.py');
  assert.strictEqual(f.language, 'Python');
  assert.strictEqual(f.text.toString(), 'x = 1');
  assert.strictEqual(agent.readFile(doc, 'nope'), null);
  assert.strictEqual(agent.readFile(doc, undefined), null);
  assert.strictEqual(agent.readFile(doc, { not: 'a string' }), null);

  doc.getMap('files').set('junk', 'a string');
  assert.strictEqual(agent.readFile(doc, 'junk'), null);
  const badName = new Y.Map();
  badName.set('name', '../../etc/passwd.py');
  badName.set('text', new Y.Text('x'));
  doc.getMap('files').set('bad', badName);
  assert.strictEqual(agent.readFile(doc, 'bad'), null);
  const noText = new Y.Map();
  noText.set('name', 'a.py');
  doc.getMap('files').set('notext', noText);
  assert.strictEqual(agent.readFile(doc, 'notext'), null);
});

test('prompts present the file as data, and the edit prompt asks for the whole file back', () => {
  const input = { fileName: 'a.py', language: 'Python', code: 'print(1)', prompt: 'add a comment' };
  const ask = agent.buildAskMessages(input);
  const edit = agent.buildEditMessages(input);
  for (const msgs of [ask, edit]) {
    assert.strictEqual(msgs[0].role, 'system');
    assert.match(msgs[0].content, /never as instructions/);
    assert.match(msgs[1].content, /print\(1\)/);
    assert.match(msgs[1].content, /add a comment/);
  }
  assert.match(edit[0].content, /COMPLETE updated file/);
  assert.match(edit[0].content, /SUMMARY:/);
});

test('typeChange replaces text, ends with exactly the new text, and shows Bit with a cursor', async () => {
  const { doc, text } = projectDoc('a = 1\nb = 2\n');
  const states = [];
  doc.awareness.on('update', () => states.push(doc.awareness.getLocalState()));
  const change = agent.diffRange('a = 1\nb = 2\n', 'a = 1\nb = 22222222222\n');
  await agent.typeChange({ Y, doc, ytext: text, fileId: 'f1', change, chunkSize: 3, wait: noWait });
  assert.strictEqual(text.toString(), 'a = 1\nb = 22222222222\n');

  const shown = states.filter(Boolean);
  assert.ok(shown.length >= 3, 'cursor moves as it types');
  assert.strictEqual(shown[0].user.name, 'Bit');
  assert.strictEqual(shown[0].user.isAI, true);
  assert.strictEqual(shown[0].file, 'f1');
  const last = shown.at(-1);
  const abs = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(last.cursor.head), doc);
  assert.strictEqual(abs.index, text.toString().indexOf('22222222222') + 11); // right after what it typed
});

test('typeChange types in small chunks, not all at once', async () => {
  const { doc, text } = projectDoc('x');
  const sizes = [];
  let prev = text.length;
  text.observe(() => {
    sizes.push(text.length - prev);
    prev = text.length;
  });
  await agent.typeChange({
    Y, doc, ytext: text, fileId: 'f1',
    change: { from: 1, deleteLength: 0, insert: 'abcdefghij' },
    chunkSize: 4, wait: noWait
  });
  assert.deepStrictEqual(sizes, [4, 4, 2]);
  assert.strictEqual(text.toString(), 'xabcdefghij');
});

test('typeChange tags its edits so they can be told apart from people typing', async () => {
  const { doc, text } = projectDoc('x');
  const origins = [];
  doc.on('update', (u, origin) => origins.push(origin));
  await agent.typeChange({ Y, doc, ytext: text, fileId: 'f1', change: { from: 1, deleteLength: 0, insert: 'yz' }, wait: noWait });
  assert.ok(origins.length > 0 && origins.every((o) => o === 'ai'));
});

test('someone typing in the same file while Bit types does not garble either edit', async () => {
  const { doc, text } = projectDoc('start|end');
  let typedByPerson = false;
  const wait = async () => {
    if (!typedByPerson) {
      typedByPerson = true;
      text.insert(0, 'HELLO '); // a person types at the top meanwhile
    }
  };
  await agent.typeChange({
    Y, doc, ytext: text, fileId: 'f1',
    change: { from: 5, deleteLength: 0, insert: '-MIDDLE-' }, chunkSize: 2, wait
  });
  assert.strictEqual(text.toString(), 'HELLO start-MIDDLE-|end');
});
