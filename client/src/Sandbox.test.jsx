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

const runButton = () => screen.getByLabelText('Run');
const inputButton = () => screen.getByRole('button', { name: /Input/ });
const pyRun = { language: 'python', fileName: 'app.py', code: 'import helpers', files: [{ name: 'helpers.py', code: 'x = 1' }] };

describe('Sandbox', () => {
  it('sends the open file, the project files and the Input lines to the sandbox', () => {
    mount({ language: 'python', fileName: 'app.py', getRun: () => pyRun });
    fireEvent.click(inputButton());
    fireEvent.change(screen.getByPlaceholderText(/Values for input/), { target: { value: 'Alice\n25' } });
    fireEvent.click(runButton());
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
    fireEvent.click(runButton());
    expect(posted[0].code).toBe('print(2)');
  });

  it('runs whatever language the file is, not the one in the toolbar props at mount time', () => {
    mount({ language: 'javascript', getRun: () => ({ language: 'javascript', fileName: 'a.js', code: 'console.log(1)', files: [] }) });
    fireEvent.click(runButton());
    expect(posted[0]).toMatchObject({ language: 'javascript', fileName: 'a.js' });
  });

  it('names the open file and language in the toolbar, and offers Input only for Python', () => {
    const { rerender } = render(<Sandbox language="python" fileName="app.py" getRun={() => null} />);
    expect(screen.getByText(/app\.py · Python/)).toBeTruthy();
    expect(inputButton()).toBeTruthy();
    rerender(<Sandbox language="javascript" fileName="main.js" getRun={() => null} />);
    expect(screen.getByText(/main\.js · JavaScript/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Input/ })).toBeNull();
  });

  it('the Input chip opens and closes the box, and shows how many values are in it', () => {
    mount({ language: 'python', getRun: () => pyRun });
    expect(screen.queryByPlaceholderText(/Values for input/)).toBeNull();
    fireEvent.click(inputButton());
    expect(inputButton().getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(screen.getByPlaceholderText(/Values for input/), { target: { value: 'a\n\nb\n' } });
    fireEvent.click(inputButton()); // close
    expect(screen.queryByPlaceholderText(/Values for input/)).toBeNull();
    expect(inputButton().textContent).toMatch(/2/); // blank lines are not counted
  });

  it('does not run an empty file, or when there is no file', () => {
    mount({ language: 'python', getRun: () => ({ ...pyRun, code: '   ', files: [] }) });
    fireEvent.click(runButton());
    expect(screen.getByText(/Nothing to run yet/)).toBeTruthy();
    expect(posted).toHaveLength(0);
    cleanup();
    mount({ language: 'python', getRun: () => null });
    fireEvent.click(runButton());
    expect(posted).toHaveLength(0);
  });

  it('shows the output and a finished status when the run completes, and an error after it', async () => {
    const { fakeWindow } = mount({ language: 'python', getRun: () => pyRun });
    fireEvent.click(runButton());
    const id = posted[0].id;
    await reply(fakeWindow, { type: 'done', id, ok: true, output: 'hello' });
    expect(screen.getByText('hello')).toBeTruthy();
    expect(screen.getByText(/Finished in/)).toBeTruthy();
    fireEvent.click(runButton());
    await reply(fakeWindow, { type: 'done', id: posted[1].id, ok: false, output: 'partial', error: 'boom' });
    expect(screen.getByText(/partial/).textContent).toMatch(/Error: boom/);
    expect(screen.getByText(/Failed after/)).toBeTruthy();
  });

  it('turns the play button into a stop button while running, and Stop ends the run', async () => {
    mount({ language: 'python', getRun: () => pyRun });
    fireEvent.click(runButton());
    expect(screen.queryByLabelText('Run')).toBeNull();
    fireEvent.click(screen.getByLabelText('Stop'));
    expect(screen.getByText('Stopped.', { selector: 'pre' })).toBeTruthy();
    expect(screen.getByLabelText('Run')).toBeTruthy();
  });

  it('Clear resets the output, and Copy puts it on the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { fakeWindow } = mount({ language: 'python', getRun: () => pyRun });
    expect(screen.getByLabelText('Copy output').disabled).toBe(true); // nothing to copy yet
    fireEvent.click(runButton());
    await reply(fakeWindow, { type: 'done', id: posted[0].id, ok: true, output: 'hello' });
    await act(async () => fireEvent.click(screen.getByLabelText('Copy output')));
    expect(writeText).toHaveBeenCalledWith('hello');
    fireEvent.click(screen.getByLabelText('Clear output'));
    expect(screen.getByText('Run your code to see output here.')).toBeTruthy();
  });

  it('ignores replies from a run that has been replaced, and from other windows', async () => {
    const { fakeWindow } = mount({ language: 'python', getRun: () => pyRun });
    fireEvent.click(runButton());
    await reply(fakeWindow, { type: 'done', id: 999, ok: true, output: 'stale' });
    await reply({}, { type: 'done', id: posted[0].id, ok: true, output: 'stranger' });
    expect(screen.queryByText('stale')).toBeNull();
    expect(screen.queryByText('stranger')).toBeNull();
    expect(screen.getByText('Running…', { selector: 'pre' })).toBeTruthy();
  });

  it('stops a run that takes too long', async () => {
    mount({ language: 'javascript', getRun: () => ({ language: 'javascript', fileName: 'a.js', code: 'while(true){}', files: [] }) });
    fireEvent.click(runButton());
    await act(async () => vi.advanceTimersByTimeAsync(10100));
    expect(screen.getByText(/took longer than 10s/)).toBeTruthy();
  });
});
