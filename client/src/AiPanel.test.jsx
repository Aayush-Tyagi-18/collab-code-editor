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

describe('in a study room', () => {
  const studyPosts = () => posts().map(([, o]) => JSON.parse(o.body));
  async function studySetup(props = {}) {
    return setup({ kind: 'study', fileId: null, fileName: '', ...props });
  }

  it('offers the four study modes instead of Ask / Edit the file', async () => {
    await studySetup();
    await openPanel();
    for (const label of ['Ask', 'Quiz me', 'Guide me', 'Summarise']) {
      expect(screen.getByRole('button', { name: label, pressed: label === 'Ask' })).toBeTruthy();
    }
    expect(screen.queryByText('Edit the file')).toBeNull();
    expect(screen.getByText(/using the shared notes/)).toBeTruthy();
  });

  it('is usable with no open file (it works from the notes)', async () => {
    await studySetup();
    await openPanel();
    expect(screen.queryByText('Open a file first.')).toBeNull();
    expect(screen.getByLabelText('Message for Bit').disabled).toBe(false);
  });

  it('asks about the notes: the mode and prompt go to the server, with no file', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, { reply: 'It is how plants make food.' });
    await studySetup();
    await openPanel();
    type('What is photosynthesis?');
    fireEvent.click(screen.getByText('Ask', { selector: '.ai-input-row button' }));
    expect(await screen.findByText('It is how plants make food.')).toBeTruthy();
    expect(studyPosts()[0]).toEqual({ mode: 'ask', prompt: 'What is photosynthesis?', fileId: null });
  });

  it('Quiz me and Summarise can be sent with nothing typed; Ask and Guide me cannot', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, { reply: '1. Question?' });
    await studySetup();
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Quiz me' }));
    const send = screen.getByText('Quiz', { selector: '.ai-input-row button' });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(await screen.findByText('1. Question?')).toBeTruthy();
    expect(studyPosts()[0]).toMatchObject({ mode: 'quiz', prompt: '' });

    fireEvent.click(screen.getByRole('button', { name: 'Guide me' }));
    expect(screen.getByText('Guide', { selector: '.ai-input-row button' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(screen.getByText('Ask', { selector: '.ai-input-row button' }).disabled).toBe(true);
  });

  it('each mode has its own suggestions, and a suggestion sends in that mode', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, { reply: 'ok' });
    await studySetup();
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Summarise' }));
    fireEvent.click(screen.getByText('What should I revise?'));
    await waitFor(() => expect(studyPosts()).toHaveLength(1));
    expect(studyPosts()[0]).toMatchObject({ mode: 'summary', prompt: 'What should I revise?' });
  });

  it('says when Bit only read the start of long notes', async () => {
    routes['POST /rooms/abc234/ai'] = reply(200, { reply: 'Summary here', truncated: true });
    await studySetup();
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Summarise' }));
    fireEvent.click(screen.getByText('Go', { selector: '.ai-input-row button' }));
    expect(await screen.findByText('Summary here')).toBeTruthy();
    expect(screen.getByText(/first 8,000 characters/)).toBeTruthy();
  });

  it('shows the server\'s reason, such as empty notes', async () => {
    routes['POST /rooms/abc234/ai'] = reply(400, { error: 'The notes are empty, so there is nothing to work from yet. Write something first.' });
    await studySetup();
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Quiz me' }));
    fireEvent.click(screen.getByText('Quiz', { selector: '.ai-input-row button' }));
    expect(await screen.findByText(/notes are empty/)).toBeTruthy();
  });

  it('a coding room still has Ask / Edit the file and no study modes', async () => {
    await setup();
    await openPanel();
    expect(screen.getByText('Edit the file')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Quiz me' })).toBeNull();
  });
});
