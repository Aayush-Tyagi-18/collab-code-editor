// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

// Loads the real public/sandbox.html in a fake browser with a fake Worker, to
// check the page hands each run's full payload (code, Input values, project
// files, file name) to the right worker, and replies correctly.
const html = fs.readFileSync(new URL('../public/sandbox.html', import.meta.url), 'utf8');

let dom, workers, replies;

beforeEach(() => {
  workers = [];
  replies = [];
  dom = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(w) {
      w.Worker = class {
        constructor(url) {
          this.url = url;
          this.sent = [];
          this.terminated = false;
          workers.push(this);
        }
        postMessage(m) {
          this.sent.push(m);
        }
        terminate() {
          this.terminated = true;
        }
      };
      w.URL.createObjectURL = () => 'blob:fake';
      // In a top-level window `parent` is the window itself, so replies come back as messages to it.
      const realPost = w.postMessage.bind(w);
      w.postMessage = (m, o) => {
        replies.push(m);
        return realPost(m, o);
      };
    }
  });
});

const send = (data) =>
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data, source: dom.window }));

describe('sandbox.html', () => {
  it('hands a Python run the code, Input values, project files and file name', () => {
    const files = [{ name: 'helpers.py', code: 'x = 1' }];
    send({ type: 'run', id: 1, language: 'python', code: 'import helpers', stdin: ['a', 'b'], files, fileName: 'main.py' });
    expect(workers).toHaveLength(1);
    expect(workers[0].sent[0]).toEqual({ code: 'import helpers', stdin: ['a', 'b'], files, fileName: 'main.py' });
  });

  it('keeps one Python worker between runs (so the runtime is only loaded once)', () => {
    send({ type: 'run', id: 1, language: 'python', code: 'a', stdin: [], files: [], fileName: 'main.py' });
    send({ type: 'run', id: 2, language: 'python', code: 'b', stdin: [], files: [], fileName: 'main.py' });
    expect(workers).toHaveLength(1);
    expect(workers[0].sent.map((m) => m.code)).toEqual(['a', 'b']);
  });

  it('runs JavaScript in a fresh worker that is thrown away afterwards', () => {
    send({ type: 'run', id: 1, language: 'javascript', code: 'console.log(1)', stdin: [], files: [], fileName: 'a.js' });
    expect(workers).toHaveLength(1);
    workers[0].onmessage({ data: { type: 'done', ok: true, output: '1' } });
    expect(workers[0].terminated).toBe(true);
    expect(replies.at(-1)).toMatchObject({ type: 'done', id: 1, ok: true, output: '1' });
  });

  it('passes a worker\'s progress and result back to the page, tagged with the run id', () => {
    send({ type: 'run', id: 7, language: 'python', code: 'x', stdin: [], files: [], fileName: 'main.py' });
    workers[0].onmessage({ data: { type: 'status', text: 'Loading…' } });
    workers[0].onmessage({ data: { type: 'done', ok: false, output: 'o', error: 'e' } });
    expect(replies).toContainEqual({ type: 'status', id: 7, text: 'Loading…' });
    expect(replies).toContainEqual({ type: 'done', id: 7, ok: false, output: 'o', error: 'e' });
  });

  it('refuses a language it does not know', () => {
    send({ type: 'run', id: 3, language: 'ruby', code: 'x' });
    expect(workers).toHaveLength(0);
    expect(replies.at(-1)).toMatchObject({ type: 'done', id: 3, ok: false, error: expect.stringMatching(/Unsupported/) });
  });

  it('ignores messages that are not from its parent page, and messages that are not runs', () => {
    dom.window.dispatchEvent(
      new dom.window.MessageEvent('message', { data: { type: 'run', id: 1, language: 'python', code: 'x' }, source: null })
    );
    send({ type: 'something-else', id: 2, language: 'python', code: 'x' });
    expect(workers).toHaveLength(0);
  });
});
