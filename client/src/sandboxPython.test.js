// @vitest-environment node
//
// Runs the Python worker that ships inside public/sandbox.html, unchanged,
// against a real Python engine (Pyodide, the same version the sandbox loads in
// the browser). The worker's source is cut out of the page and executed with a
// stand-in `self`, so this tests the code that really runs, not a copy of it.
//
// Needs the `pyodide` dev dependency (same version as the sandbox loads); the
// file is skipped if it isn't installed.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// Loaded through Node's own module loader rather than Vitest's, which does not
// cope with Pyodide's way of locating its WebAssembly files.
let loadPyodide = null;
try {
  ({ loadPyodide } = createRequire(import.meta.url)('pyodide'));
} catch {
  /* not installed: tests below are skipped */
}
const skip = !loadPyodide;

const page = fs.readFileSync(new URL('../public/sandbox.html', import.meta.url), 'utf8');
const workerSource = page.slice(page.indexOf('function pyWorkerMain()'), page.indexOf('const workerUrl'));

let worker;
beforeAll(async () => {
  if (skip) return;
  const pyodide = loadPyodide();
  const inbox = [];
  worker = {
    inbox,
    waiting: null,
    postMessage(m) {
      inbox.push(m);
      if (m.type === 'done' && this.waiting) this.waiting(m);
    }
  };
  new Function('self', 'importScripts', 'loadPyodide', `${workerSource}\npyWorkerMain();`)(
    worker,
    () => {},
    () => pyodide
  );
}, 120000);

// One run, the way the sandbox page sends it. Resolves with the 'done' message.
const run = (data) =>
  new Promise((resolve) => {
    worker.waiting = resolve;
    worker.onmessage({ data });
  });
const py = (name, code) => ({ name, code });

describe.skipIf(skip)('the Python worker in sandbox.html, on a real Python engine', () => {
  it('runs a plain script and returns its output', async () => {
    const r = await run({ code: 'print("hello")', files: [], fileName: 'main.py' });
    expect(r).toMatchObject({ ok: true, output: 'hello' });
  }, 60000);

  it('lets one file import another', async () => {
    const r = await run({
      code: 'import helpers\nprint(helpers.greet("Sam"))',
      files: [py('main.py', ''), py('helpers.py', 'def greet(n):\n    return "hi " + n')],
      fileName: 'main.py'
    });
    expect(r).toMatchObject({ ok: true, output: 'hi Sam' });
  });

  it('picks up an edit to an imported file on the next run (no stale cached module)', async () => {
    const files = (v) => [py('main.py', ''), py('config.py', `VALUE = ${v}`)];
    const first = await run({ code: 'import config\nprint(config.VALUE)', files: files(1), fileName: 'main.py' });
    const second = await run({ code: 'import config\nprint(config.VALUE)', files: files(2), fileName: 'main.py' });
    expect(first.output).toBe('1');
    expect(second.output).toBe('2'); // same file name, same length, edited straight away
  });

  it('a file that was deleted can no longer be imported', async () => {
    await run({ code: 'import gone_soon', files: [py('gone_soon.py', 'X = 1')], fileName: 'main.py' });
    const r = await run({ code: 'import gone_soon', files: [], fileName: 'main.py' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/ModuleNotFoundError|No module named/);
  });

  it('a renamed file is importable under its new name only', async () => {
    await run({ code: 'pass', files: [py('old_name.py', 'V = 1')], fileName: 'main.py' });
    const r = await run({
      code: 'import new_name\nprint(new_name.V)\ntry:\n    import old_name\nexcept ImportError:\n    print("old name gone")',
      files: [py('new_name.py', 'V = 1')],
      fileName: 'main.py'
    });
    expect(r).toMatchObject({ ok: true, output: '1\nold name gone' });
  });

  it('runs the `if __name__ == "__main__":` block', async () => {
    const r = await run({
      code: 'if __name__ == "__main__":\n    print("ran as main")',
      files: [],
      fileName: 'main.py'
    });
    expect(r).toMatchObject({ ok: true, output: 'ran as main' });
  });

  it('an imported file does NOT run its __main__ block', async () => {
    const r = await run({
      code: 'import lib\nprint("done")',
      files: [py('lib.py', 'print("lib loaded")\nif __name__ == "__main__":\n    print("WRONG")')],
      fileName: 'main.py'
    });
    expect(r).toMatchObject({ ok: true, output: 'lib loaded\ndone' });
  });

  it('feeds the Input box lines to input()', async () => {
    const r = await run({
      code: 'name = input()\nage = input()\nprint(name, age)',
      files: [],
      stdin: ['Alice', '25'],
      fileName: 'main.py'
    });
    expect(r).toMatchObject({ ok: true, output: 'Alice 25' });
  });

  it('when input() runs out of values it fails the way Python does (EOFError) and says what to do', async () => {
    const r = await run({ code: 'input()\ninput()', files: [], stdin: ['only one'], fileName: 'main.py' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/EOFError/);
    expect(r.error).toMatch(/Input box/);
    expect(r.error).not.toMatch(/Errno 29/);
  });

  it('a program that reads until the input ends works, because the end is reported as EOF', async () => {
    const r = await run({
      code: 'lines = []\nwhile True:\n    try:\n        lines.append(input())\n    except EOFError:\n        break\nprint(len(lines), lines)',
      files: [],
      stdin: ['a', 'b', 'c'],
      fileName: 'main.py'
    });
    expect(r).toMatchObject({ ok: true, output: "3 ['a', 'b', 'c']" });
  });

  it('no hint is added to an unrelated error', async () => {
    const r = await run({ code: 'raise ValueError("nope")', files: [], stdin: [], fileName: 'main.py' });
    expect(r.error).not.toMatch(/Input box/);
  });

  it('input() works inside an imported file too', async () => {
    const r = await run({
      code: 'import asker\nprint(asker.ask())',
      files: [py('asker.py', 'def ask():\n    return input().upper()')],
      stdin: ['shout'],
      fileName: 'main.py'
    });
    expect(r).toMatchObject({ ok: true, output: 'SHOUT' });
  });

  it('reports an error in an imported file, with the file named in the traceback', async () => {
    const r = await run({
      code: 'import broken',
      files: [py('broken.py', 'x = 1\nraise ValueError("bad helper")')],
      fileName: 'main.py'
    });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/ValueError: bad helper/);
    expect(r.error).toMatch(/broken\.py/);
  });

  it('names the file being run in its own tracebacks', async () => {
    const r = await run({ code: 'x = 1\nraise RuntimeError("oops")', files: [], fileName: 'app.py' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/app\.py/);
  });

  it('keeps output printed before an error', async () => {
    const r = await run({ code: 'print("before")\nraise RuntimeError("x")', files: [], fileName: 'main.py' });
    expect(r.ok).toBe(false);
    expect(r.output).toBe('before');
  });

  it('never writes files whose names are not plain module names', async () => {
    const r = await run({
      code: 'import os\nprint(sorted(f for f in os.listdir("/home/pyodide") if f.endswith(".py")))',
      files: [
        py('ok_name.py', ''),
        py('../escape.py', 'x'),
        py('sub/dir.py', 'x'),
        py('my-file.py', 'x'),
        py('1bad.py', 'x'),
        py('notpython.js', 'x'),
        { name: 'nocode.py' },
        null
      ],
      fileName: 'main.py'
    });
    expect(r).toMatchObject({ ok: true, output: "['ok_name.py']" });
  });

  it('each run starts with fresh variables', async () => {
    await run({ code: 'leftover = 123', files: [], fileName: 'main.py' });
    const r = await run({ code: 'print("leftover" in dir())', files: [], fileName: 'main.py' });
    expect(r.output).toBe('False');
  });

  it('a run with no files field at all still works (older callers)', async () => {
    const r = await run({ code: 'print(1 + 1)' });
    expect(r).toMatchObject({ ok: true, output: '2' });
  });
});
