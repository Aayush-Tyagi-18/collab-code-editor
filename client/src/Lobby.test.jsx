import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

vi.mock('./supabaseClient.js', () => ({ supabase: { auth: { signOut: vi.fn() } } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

import Lobby from './Lobby.jsx';
import { saveRecentRoom } from './roomHistory.js';

const session = { user: { email: 'me@example.com' }, access_token: 'tok-1' };
const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

let routes; // "METHOD /path" -> response (or function returning one)
let fetchMock;

beforeEach(() => {
  localStorage.clear();
  routes = {};
  fetchMock = vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${new URL(url).pathname}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected request: ${key}`);
    const value = typeof route === 'function' ? route(opts) : route;
    if (value instanceof Error) throw value;
    return value;
  });
  globalThis.fetch = fetchMock;
});
afterEach(cleanup);

function setup() {
  const onEnter = vi.fn();
  render(<Lobby onEnter={onEnter} authSession={session} />);
  return { onEnter };
}
const typeName = (v) => fireEvent.change(screen.getByPlaceholderText('e.g. Jamie'), { target: { value: v } });
const typeCode = (v) => fireEvent.change(screen.getByPlaceholderText('room code'), { target: { value: v } });
const clickJoin = () => fireEvent.click(screen.getByText('Join'));
const joinBodies = () =>
  fetchMock.mock.calls.filter(([, o]) => o && o.body).map(([, o]) => JSON.parse(o.body));

describe('starting a room', () => {
  it('asks the server to create it (so you become the owner) and then enters it', async () => {
    routes['POST /rooms'] = reply(201, { room: 'abc234' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('Start a coding room'));
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].room).toBe('abc234');
    expect(onEnter.mock.calls[0][0].kind).toBe('code');
    const [, opts] = fetchMock.mock.calls.find(([, o]) => o && o.method === 'POST');
    expect(opts.headers.Authorization).toBe('Bearer tok-1');
    expect(JSON.parse(opts.body)).toEqual({ kind: 'code' });
  });

  it('offers a study room next to the coding room, and creates it as a study room', async () => {
    routes['POST /rooms'] = reply(201, { room: 'stu234' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('Start a study room'));
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].room).toBe('stu234');
    expect(onEnter.mock.calls[0][0].kind).toBe('study');
    expect(JSON.parse(fetchMock.mock.calls.find(([, o]) => o && o.method === 'POST')[1].body)).toEqual({ kind: 'study' });
  });

  it('a refused study room shows the reason and does not enter', async () => {
    routes['POST /rooms'] = reply(429, { error: 'You are creating rooms too quickly. Try again later.' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('Start a study room'));
    expect(await screen.findByText(/too quickly/)).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('shows the server\'s message when it refuses (for example, too many rooms)', async () => {
    routes['POST /rooms'] = reply(429, { error: 'You are creating rooms too quickly. Try again later.' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('Start a coding room'));
    expect(await screen.findByText(/too quickly/)).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('says so if the server cannot be reached', async () => {
    routes['POST /rooms'] = new TypeError('Failed to fetch');
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('Start a coding room'));
    expect(await screen.findByText(/reach the server/i)).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('no longer has a "Start a project" button in the card (projects live in the dropdown)', () => {
    setup();
    expect(screen.queryByText('Start a project')).toBeNull();
  });
});

describe('joining with a code', () => {
  it('goes straight in when the room is open, sending the name typed', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'allowed' });
    const { onEnter } = setup();
    typeName('Jamie');
    typeCode('abc234');
    clickJoin();
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].room).toBe('abc234');
    expect(joinBodies()).toEqual([{ name: 'Jamie' }]);
  });

  it('sends a placeholder name when none was typed', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'allowed' });
    setup();
    typeCode('abc234');
    clickJoin();
    await waitFor(() => expect(joinBodies().length).toBe(1));
    expect(joinBodies()[0].name).toBe('Someone');
  });

  it('joining a study room by code lands in a study room', async () => {
    routes['POST /rooms/stu234/join'] = reply(200, { status: 'allowed', kind: 'study' });
    const { onEnter } = setup();
    typeCode('stu234');
    clickJoin();
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].kind).toBe('study');
  });

  it('a room whose answer has no kind (an older server) is a coding room', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'allowed' });
    const { onEnter } = setup();
    typeCode('abc234');
    clickJoin();
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].kind).toBe('code');
  });

  it('a locked study room: after the host admits, they land in a study room', async () => {
    routes['POST /rooms/stu234/join'] = reply(200, { status: 'pending' });
    routes['GET /rooms/stu234/access'] = reply(200, { status: 'allowed', kind: 'study' });
    const { onEnter } = setup();
    typeCode('stu234');
    clickJoin();
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].kind).toBe('study');
  });

  it('shows a waiting screen at a locked room, then enters once the host admits', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'pending' });
    routes['GET /rooms/abc234/access'] = reply(200, { status: 'allowed' });
    const { onEnter } = setup();
    typeCode('abc234');
    clickJoin();
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].room).toBe('abc234');
  });

  it('stays on the waiting screen while the host has not answered, and Cancel goes back', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'pending' });
    routes['GET /rooms/abc234/access'] = reply(200, { status: 'pending' });
    const { onEnter } = setup();
    typeCode('abc234');
    clickJoin();
    expect(await screen.findByText('Waiting for the host')).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Cancel'));
    expect(await screen.findByText('Start a coding room')).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('reports a refusal without entering', async () => {
    routes['POST /rooms/abc234/join'] = reply(200, { status: 'denied' });
    const { onEnter } = setup();
    typeCode('abc234');
    clickJoin();
    expect(await screen.findByText(/declined your request/)).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('reports a code that is not a room', async () => {
    routes['POST /rooms/zzzzzz/join'] = reply(200, { status: 'not-found' });
    const { onEnter } = setup();
    typeCode('zzzzzz');
    clickJoin();
    expect(await screen.findByText(/doesn't exist yet/)).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('asks the person to sign in again if their session has expired', async () => {
    routes['POST /rooms/abc234/join'] = reply(401, { error: 'Sign in required.' });
    setup();
    typeCode('abc234');
    clickJoin();
    expect(await screen.findByText(/sign in again/i)).toBeTruthy();
  });

  it('says so if the server cannot be reached, rather than letting them in', async () => {
    routes['POST /rooms/abc234/join'] = new TypeError('Failed to fetch');
    const { onEnter } = setup();
    typeCode('abc234');
    clickJoin();
    expect(await screen.findByText(/reach the server/i)).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });
});

describe('recent rooms', () => {
  it('go through the same door: a room that has since been locked makes you wait', async () => {
    saveRecentRoom('old123');
    routes['POST /rooms/old123/join'] = reply(200, { status: 'pending' });
    routes['GET /rooms/old123/access'] = reply(200, { status: 'pending' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('old123'));
    expect(await screen.findByText('Waiting for the host')).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('let you straight in when the room is open', async () => {
    saveRecentRoom('old123');
    routes['POST /rooms/old123/join'] = reply(200, { status: 'allowed' });
    const { onEnter } = setup();
    fireEvent.click(screen.getByText('old123'));
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0].room).toBe('old123');
  });
});

describe('the Projects dropdown (top right)', () => {
  const menuButton = () => screen.getByRole('button', { name: 'Projects' });
  const openMenu = () => fireEvent.click(menuButton());
  const newProject = () => fireEvent.click(screen.getByText('+ New project'));
  const projectName = () => screen.getByLabelText('Project name');
  const posts = () => fetchMock.mock.calls.filter(([, o]) => o && o.method === 'POST');

  it('is a Projects button, closed to begin with, and it opens and closes the menu', () => {
    setup();
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('group', { name: 'Projects' })).toBeNull();
    openMenu();
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('group', { name: 'Projects' })).toBeTruthy();
    openMenu();
    expect(screen.queryByRole('group', { name: 'Projects' })).toBeNull();
  });

  it('closes on Escape and on a click elsewhere', () => {
    setup();
    openMenu();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Projects' })).toBeNull();
    openMenu();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('group', { name: 'Projects' })).toBeNull();
  });

  it('"New project" asks for a name first, and Create does nothing until there is one', () => {
    setup();
    openMenu();
    expect(screen.queryByLabelText('Project name')).toBeNull();
    newProject();
    expect(projectName()).toBeTruthy();
    expect(screen.getByText('Create').disabled).toBe(true);
    fireEvent.change(projectName(), { target: { value: '   ' } });
    expect(screen.getByText('Create').disabled).toBe(true);
    expect(posts()).toHaveLength(0);
  });

  it('creates the project with its name and the person\'s own name, then enters it as a project', async () => {
    routes['POST /rooms'] = reply(201, { room: 'pro234', kind: 'project' });
    const { onEnter } = setup();
    typeName('Jamie');
    openMenu();
    newProject();
    fireEvent.change(projectName(), { target: { value: '  Capstone  ' } });
    fireEvent.click(screen.getByText('Create'));
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0]).toMatchObject({ room: 'pro234', kind: 'project' });
    expect(JSON.parse(posts()[0][1].body)).toEqual({ kind: 'project', name: 'Capstone', ownerName: 'Jamie' });
  });

  it('Enter in the box creates it too, and Cancel puts the "New project" button back', async () => {
    routes['POST /rooms'] = reply(201, { room: 'pro234' });
    const { onEnter } = setup();
    openMenu();
    newProject();
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.getByText('+ New project')).toBeTruthy();
    newProject();
    fireEvent.change(projectName(), { target: { value: 'Quick' } });
    fireEvent.keyDown(projectName(), { key: 'Enter' });
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
  });

  it('pressing Enter with no name says so inside the menu, instead of asking the server', () => {
    setup();
    openMenu();
    newProject();
    fireEvent.keyDown(projectName(), { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toBe('Give the project a name.');
    expect(posts()).toHaveLength(0);
    fireEvent.change(projectName(), { target: { value: 'x' } }); // typing clears it
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the server\'s reason in the menu if the project cannot be made, and stays in the lobby', async () => {
    routes['POST /rooms'] = reply(429, { error: 'You are creating rooms too quickly. Try again later.' });
    const { onEnter } = setup();
    openMenu();
    newProject();
    fireEvent.change(projectName(), { target: { value: 'Capstone' } });
    fireEvent.click(screen.getByText('Create'));
    expect(await screen.findByText(/too quickly/)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Projects' })).toBeTruthy(); // still open, so it can be retried
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('lists the projects this account belongs to, with role and size, and opens one through the door', async () => {
    routes['GET /projects'] = reply(200, {
      projects: [
        { room: 'pro111', name: 'Capstone', role: 'owner', memberCount: 3 },
        { room: 'pro222', name: 'Reading group', role: 'viewer', memberCount: 1 }
      ]
    });
    routes['POST /rooms/pro222/join'] = reply(200, { status: 'allowed', kind: 'project' });
    const { onEnter } = setup();
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/projects'))).toBe(true));
    openMenu();
    expect(await screen.findByText('Capstone')).toBeTruthy();
    expect(screen.getByText('Your projects')).toBeTruthy();
    expect(screen.getByText('3 members')).toBeTruthy();
    expect(screen.getByText('1 member')).toBeTruthy();
    expect(screen.getByText('owner')).toBeTruthy();
    expect(screen.getByText('viewer')).toBeTruthy();
    fireEvent.click(screen.getByText('Reading group'));
    await waitFor(() => expect(onEnter).toHaveBeenCalled());
    expect(onEnter.mock.calls[0][0]).toMatchObject({ room: 'pro222', kind: 'project' });
    expect(screen.queryByRole('group', { name: 'Projects' })).toBeNull(); // the menu closed
  });

  it('says there are no projects yet when the list is empty or cannot be loaded, and can still create one', async () => {
    routes['GET /projects'] = reply(200, { projects: [] });
    setup();
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/projects'))).toBe(true));
    openMenu();
    expect(screen.getByText('No projects yet.')).toBeTruthy();
    expect(screen.queryByText('Your projects')).toBeNull();
    cleanup();
    routes['GET /projects'] = reply(500, { error: 'x' });
    setup();
    openMenu();
    expect(screen.getByText('No projects yet.')).toBeTruthy();
    expect(screen.getByText('+ New project')).toBeTruthy();
  });

  it('a project you were removed from comes back as "declined" (shown in the card) when you open it', async () => {
    routes['GET /projects'] = reply(200, { projects: [{ room: 'pro111', name: 'Capstone', role: 'editor', memberCount: 2 }] });
    routes['POST /rooms/pro111/join'] = reply(200, { status: 'denied' });
    const { onEnter } = setup();
    openMenu();
    fireEvent.click(await screen.findByText('Capstone'));
    expect(await screen.findByText(/declined/)).toBeTruthy();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('while an invite is being answered there is no dropdown, and projects are not loaded', async () => {
    render(<Lobby onEnter={() => {}} onInviteDone={() => {}} authSession={session} inviteRoom="abc234" />);
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/projects'))).toBe(false);
    expect(screen.queryByRole('button', { name: 'Projects' })).toBeNull();
  });
});
