import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import Sandbox from './Sandbox.jsx';

let posted; // what the page would send into the sandbox iframe

beforeEach(() => {
  vi.useFakeTimers();
  posted = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// jsdom does not load the iframe, so stand in for its window and its load event.
function mount(props) {
  const utils = render(<Sandbox {...props} />);
  const frame = utils.container.querySelector('iframe');
  const fakeWindow = { postMessage: (m) => posted.push(m) };
  Object.defineProperty(frame, 'contentWindow', { configurable: true, get: () => fakeWindow });
  fireEvent.load(frame);
  return { ...utils, frame, fakeWindow };
}
const reply = (fakeWindow, data) =>
  act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data, source: fakeWindow }));
  });

const pyRun = { language: 'python', fileName: 'app.py', code: 'import helpers', files: [{ name: 'helpers.py', code: 'x = 1' }] };

describe('Sandbox', () => {
  it('sends the open file, the project files and the Input lines to the sandbox', () => {
    mount({ language: 'python', fileName: 'app.py', getRun: () => pyRun });
    fireEvent.click(screen.getByText('+ Input'));
    fireEvent.change(screen.getByPlaceholderText(/Values for input/), { target: { value: 'Alice\n25' } });
    fireEvent.click(screen.getByText('▶ Run'));
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      type: 'run',
      language: 'python',
      code: 'import helpers',
      fileName: 'app.py',
      files: [{ name: 'helpers.py', code: 'x = 1' }],
      stdin: ['Alice', '25']
    });
  });

  it('asks for the code at the moment Run is pressed, so it is never out of date', () => {
    let code = 'print(1)';
    mount({ language: 'python', getRun: () => ({ ...pyRun, code, files: [] }) });
    code = 'print(2)';
    fireEvent.click(screen.getByText('▶ Run'));
    expect(posted[0].code).toBe('print(2)');
  });

  it('runs whatever language the file is, not the one in the toolbar props at mount time', () => {
    mount({ language: 'javascript', getRun: () => ({ language: 'javascript', fileName: 'a.js', code: 'console.log(1)', files: [] }) });
    fireEvent.click(screen.getByText('▶ Run'));
    expect(posted[0]).toMatchObject({ language: 'javascript', fileName: 'a.js' });
  });

  it('names the open file and language in the toolbar, and offers Input only for Python', () => {
    const { rerender } = render(<Sandbox language="python" fileName="app.py" getRun={() => null} />);
    expect(screen.getByText(/app\.py · Python/)).toBeTruthy();
    expect(screen.getByText('+ Input')).toBeTruthy();
    rerender(<Sandbox language="javascript" fileName="main.js" getRun={() => null} />);
    expect(screen.getByText(/main\.js · JavaScript/)).toBeTruthy();
    expect(screen.queryByText('+ Input')).toBeNull();
  });

  it('does not run an empty file, or when there is no file', () => {
    mount({ language: 'python', getRun: () => ({ ...pyRun, code: '   ', files: [] }) });
    fireEvent.click(screen.getByText('▶ Run'));
    expect(screen.getByText(/Nothing to run yet/)).toBeTruthy();
    expect(posted).toHaveLength(0);
    cleanup();
    mount({ language: 'python', getRun: () => null });
    fireEvent.click(screen.getByText('▶ Run'));
    expect(posted).toHaveLength(0);
  });

  it('shows the output when the run finishes, and an error after it', async () => {
    const { fakeWindow } = mount({ language: 'python', getRun: () => pyRun });
    fireEvent.click(screen.getByText('▶ Run'));
    const id = posted[0].id;
    await reply(fakeWindow, { type: 'done', id, ok: true, output: 'hello' });
    expect(screen.getByText('hello')).toBeTruthy();
    fireEvent.click(screen.getByText('▶ Run'));
    await reply(fakeWindow, { type: 'done', id: posted[1].id, ok: false, output: 'partial', error: 'boom' });
    expect(screen.getByText(/partial/).textContent).toMatch(/Error: boom/);
  });

  it('ignores replies from a run that has been replaced, and from other windows', async () => {
    const { fakeWindow } = mount({ language: 'python', getRun: () => pyRun });
    fireEvent.click(screen.getByText('▶ Run'));
    await reply(fakeWindow, { type: 'done', id: 999, ok: true, output: 'stale' });
    await reply({}, { type: 'done', id: posted[0].id, ok: true, output: 'stranger' });
    expect(screen.queryByText('stale')).toBeNull();
    expect(screen.queryByText('stranger')).toBeNull();
    expect(screen.getByText('Running…', { selector: 'pre' })).toBeTruthy();
  });

  it('stops a run that takes too long', async () => {
    mount({ language: 'javascript', getRun: () => ({ language: 'javascript', fileName: 'a.js', code: 'while(true){}', files: [] }) });
    fireEvent.click(screen.getByText('▶ Run'));
    await act(async () => vi.advanceTimersByTimeAsync(10100));
    expect(screen.getByText(/took longer than 10s/)).toBeTruthy();
  });
});
