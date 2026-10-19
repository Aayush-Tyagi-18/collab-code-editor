import React from 'react';
import * as Y from 'yjs';
import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ChatPanel from './ChatPanel.jsx';

// jsdom doesn't implement Element.scrollTo (every real browser does).
beforeAll(() => {
  Element.prototype.scrollTo = () => {};
});
afterEach(cleanup);

const user = { name: 'Jamie', color: '#ff0' };
function setup(props = {}) {
  const ychat = new Y.Doc().getArray('chat');
  const utils = render(<ChatPanel ychat={ychat} user={user} {...props} />);
  fireEvent.click(screen.getByText(/Chat/)); // open the drawer
  return { ychat, ...utils };
}
const input = () => screen.getByRole('textbox');
const type = (text) => fireEvent.change(input(), { target: { value: text } });
const send = () => fireEvent.keyDown(input(), { key: 'Enter' });

describe('ChatPanel', () => {
  it('posts a message with the sender\'s name and colour', () => {
    const { ychat } = setup();
    type('hello team');
    send();
    expect(ychat.length).toBe(1);
    expect(ychat.get(0)).toMatchObject({ name: 'Jamie', color: '#ff0', text: 'hello team' });
  });

  it('does not post blank messages', () => {
    const { ychat } = setup();
    type('   ');
    send();
    expect(ychat.length).toBe(0);
  });

  it('shows no notice while chat is on', () => {
    setup();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('while chat is off, guests can read but not write, and are told why', () => {
    setup({ chatDisabled: true, isOwner: false });
    expect(screen.getByRole('status').textContent).toMatch(/host turned chat off/i);
    expect(input().disabled).toBe(true);
    expect(input().placeholder).toMatch(/chat is off/i);
    expect(screen.getByText('Send').disabled).toBe(true);
  });

  it('a guest cannot slip a message in by turning chat off mid-typing', () => {
    const ychat = new Y.Doc().getArray('chat');
    const { rerender } = render(<ChatPanel ychat={ychat} user={user} />);
    fireEvent.click(screen.getByText(/Chat/));
    type('half-written');
    rerender(<ChatPanel ychat={ychat} user={user} chatDisabled isOwner={false} />);
    send();
    expect(ychat.length).toBe(0);
  });

  it('the owner can still post while chat is off for everyone else', () => {
    const { ychat } = setup({ chatDisabled: true, isOwner: true });
    expect(screen.getByRole('status').textContent).toMatch(/still post/i);
    expect(input().disabled).toBe(false);
    type('announcement');
    send();
    expect(ychat.length).toBe(1);
  });

  it('existing messages stay readable while chat is off', () => {
    const ychat = new Y.Doc().getArray('chat');
    ychat.push([{ id: '1', name: 'Sam', color: '#0f0', text: 'earlier message', at: Date.now() }]);
    render(<ChatPanel ychat={ychat} user={user} chatDisabled isOwner={false} />);
    fireEvent.click(screen.getByText(/Chat/));
    expect(screen.getByText('earlier message')).toBeTruthy();
  });
});
