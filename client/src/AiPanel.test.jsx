import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AiPanel from './AiPanel.jsx';

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
});

const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
let routes;
let fetchMock;

beforeEach(() => {
  routes = { 'GET /ai/status': reply(200, { enabled: true, name: 'Bit' }) };
  fetchMock = vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${new URL(url).pathname}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected request: ${key}`);
    return typeof route === 'function' ? route(opts) : route;
  });
  globalThis.fetch = fetchMock;
});
afterEach(cleanup);

const getToken = () => 'tok-1';
async function setup(props = {}) {
  const onRevert = vi.fn(() => true);
  render(
    <AiPanel
      baseUrl="http://s"
      getToken={getToken}
      room="abc234"
      fileId="main"
      fileName="main.py"
      onRevert={onRevert}
      {...props}
    />
  );
  return { onRevert };
}
const openPanel = async () => {
  fireEvent.click(await screen.findByText(/Bit/));
};
const type = (v) => fireEvent.change(screen.getByLabelText('Message for Bit'), { target: { value: v } });
const posts = () => fetchMock.mock.calls.filter(([, o]) => o && o.method === 'POST');

describe('availability', () => {
  it('shows nothing when the server has no AI helper', async () => {
    routes['GET /ai/status'] = reply(200, { enabled: false, name: 'Bit' });
    const { container } = render(<AiPanel baseUrl="http://s" getToken={getToken} room="r" fileId="f" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('shows nothing if the status check fails (offline, signed out)', async () => {
    routes['GET /ai/status'] = reply(401, { error: 'Sign in required.' });
    const { container } = render(<AiPanel baseUrl="http://s" getToken={getToken} room="r" fileId="f" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('shows the button when it is available, closed to begin with', async () => {
    await setup();
    expect(await screen.findByText(/Bit/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('asking', () => {
  it('sends the question for the open file and shows the answer', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, { reply: 'It prints a greeting.' });
    await setup();
    await openPanel();
    type('What does this do?');
    fireEvent.click(screen.getByText('Ask', { selector: '.ai-input-row button' }));
    expect(await screen.findByText('It prints a greeting.')).toBeTruthy();
    expect(JSON.parse(posts()[0][1].body)).toEqual({ mode: 'ask', prompt: 'What does this do?', fileId: 'main' });
    expect(screen.getByText('What does this do?')).toBeTruthy(); // the question stays in the conversation
  });

  it('a suggestion chip asks straight away', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, { reply: 'ok' });
    await setup();
    await openPanel();
    fireEvent.click(screen.getByText('Find bugs'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(posts()[0][1].body).prompt).toBe('Find bugs');
  });

  it('Enter sends, Shift+Enter does not', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, { reply: 'ok' });
    await setup();
    await openPanel();
    type('hello');
    fireEvent.keyDown(screen.getByLabelText('Message for Bit'), { key: 'Enter', shiftKey: true });
    expect(posts()).toHaveLength(0);
    fireEvent.keyDown(screen.getByLabelText('Message for Bit'), { key: 'Enter' });
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it('does not send blank messages, and cannot be double-sent while waiting', async () => {
    let release;
    routes['POST /rooms/abc234/ai'] = () => new Promise((r) => (release = () => r(reply(200, { reply: 'done' }))));
    await setup();
    await openPanel();
    const send = screen.getByText('Ask', { selector: '.ai-input-row button' });
    expect(send.disabled).toBe(true);
    type('   ');
    expect(send.disabled).toBe(true);
    type('real question');
    fireEvent.click(send);
    expect(await screen.findByRole('status')).toBeTruthy(); // "Bit is thinking"
    type('another');
    expect(send.disabled).toBe(true);
    release();
    expect(await screen.findByText('done')).toBeTruthy();
    expect(posts()).toHaveLength(1);
  });

  it('shows the server\'s reason when it says no, such as a limit', async () => {
    routes['POST /rooms/abc234/ai'] = reply(429, { error: 'You are asking too quickly. Try again in a minute.' });
    await setup();
    await openPanel();
    type('hi');
    fireEvent.click(screen.getByText('Ask', { selector: '.ai-input-row button' }));
    expect(await screen.findByText(/asking too quickly/)).toBeTruthy();
  });

  it('says so when the server cannot be reached', async () => {
    routes['POST /rooms/abc234/ai'] = () => {
      throw new TypeError('offline');
    };
    await setup();
    await openPanel();
    type('hi');
    fireEvent.click(screen.getByText('Ask', { selector: '.ai-input-row button' }));
    expect(await screen.findByText(/reach the server/i)).toBeTruthy();
  });

  it('with no file open there is nothing to ask about', async () => {
    await setup({ fileId: null });
    await openPanel();
    expect(screen.getByText('Open a file first.')).toBeTruthy();
    expect(screen.getByLabelText('Message for Bit').disabled).toBe(true);
  });
});

describe('editing', () => {
  const editReply = { changed: true, summary: 'Added comments.', before: 'a\n', after: '# c\na\n' };

  it('says clearly that an edit changes the file for everyone, and sends mode "edit"', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, editReply);
    await setup();
    await openPanel();
    fireEvent.click(screen.getByText('Edit the file'));
    expect(screen.getByText(/for everyone, live/)).toBeTruthy();
    type('add comments');
    fireEvent.click(screen.getByText('Edit', { selector: '.ai-input-row button' }));
    expect(await screen.findByText('Added comments.')).toBeTruthy();
    expect(JSON.parse(posts()[0][1].body).mode).toBe('edit');
    expect(screen.getByText('edited main.py')).toBeTruthy();
  });

  it('Undo restores the file through the room, then shows "undone"', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, editReply);
    const { onRevert } = await setup();
    await openPanel();
    fireEvent.click(screen.getByText('Edit the file'));
    type('add comments');
    fireEvent.click(screen.getByText('Edit', { selector: '.ai-input-row button' }));
    fireEvent.click(await screen.findByText('Undo'));
    expect(onRevert).toHaveBeenCalledWith('main', 'a\n', '# c\na\n');
    expect(screen.getByText('undone')).toBeTruthy();
    expect(screen.queryByText('Undo')).toBeNull();
  });

  it('if the file has changed since, Undo explains instead of wiping people\'s work', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, editReply);
    await setup();
    await openPanel();
    fireEvent.click(screen.getByText('Edit the file'));
    type('add comments');
    fireEvent.click(screen.getByText('Edit', { selector: '.ai-input-row button' }));
    cleanup();
    const onRevert = vi.fn(() => false);
    await setup({ onRevert });
    await openPanel();
    fireEvent.click(screen.getByText('Edit the file'));
    type('add comments');
    fireEvent.click(screen.getByText('Edit', { selector: '.ai-input-row button' }));
    fireEvent.click(await screen.findByText('Undo'));
    expect(screen.getByText(/file has changed since/)).toBeTruthy();
    expect(screen.queryByText('undone')).toBeNull();
    expect(screen.getByText('Undo')).toBeTruthy(); // still there to try again
  });

  it('when there is nothing to change it says so and offers no Undo', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, { changed: false, summary: 'Already fine.' });
    await setup();
    await openPanel();
    fireEvent.click(screen.getByText('Edit the file'));
    type('improve');
    fireEvent.click(screen.getByText('Edit', { selector: '.ai-input-row button' }));
    expect(await screen.findByText(/nothing to change/)).toBeTruthy();
    expect(screen.queryByText('Undo')).toBeNull();
  });
});
