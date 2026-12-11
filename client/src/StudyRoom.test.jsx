import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

const { providers, seen } = vi.hoisted(() => ({ providers: [], seen: {} }));
vi.mock('y-websocket', () => {
  class FakeAwareness {
    constructor() {
      this.clientID = 1;
      this.states = new Map([[1, {}]]);
      this.handlers = new Set();
    }
    setLocalStateField(k, v) {
      this.states.set(1, { ...this.states.get(1), [k]: v });
      this.emit();
    }
    getStates() {
      return this.states;
    }
    on(_e, fn) {
      this.handlers.add(fn);
    }
    off(_e, fn) {
      this.handlers.delete(fn);
    }
    emit() {
      this.handlers.forEach((fn) => fn());
    }
    destroy() {}
  }
  class WebsocketProvider {
    constructor(url, room, doc, opts) {
      Object.assign(this, { url, room, doc, opts });
      this.awareness = new FakeAwareness();
      this.synced = false;
      this.on = vi.fn();
      this.destroy = vi.fn();
      this.connect = vi.fn();
      this.disconnect = vi.fn();
      providers.push(this);
    }
  }
  return { WebsocketProvider };
});
vi.mock('./Editor.jsx', async () => {
  const React = await import('react');
  return { default: (p) => ((seen.editor = p), React.createElement('div', { 'data-testid': 'editor' })) };
});
vi.mock('./Sandbox.jsx', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div', { 'data-testid': 'sandbox' }) };
});
vi.mock('./VoicePanel.jsx', async () => {
  const React = await import('react');
  return { default: () => React.createElement('div', { 'data-testid': 'voice' }) };
});
vi.mock('./ChatPanel.jsx', async () => {
  const React = await import('react');
  return {
    default: (p) =>
      React.createElement('div', { 'data-testid': 'chat', 'data-disabled': String(p.chatDisabled), 'data-owner': String(p.isOwner) })
  };
});
vi.mock('./AiPanel.jsx', async () => {
  const React = await import('react');
  return { default: (p) => ((seen.ai = p), React.createElement('div', { 'data-testid': 'ai', 'data-kind': p.kind || 'code' })) };
});
vi.mock('./supabaseClient.js', () => ({ supabase: { auth: { signOut: vi.fn() } } }));

import Room from './Room.jsx';
import { listGoals } from './studyState.js';

const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
let roomState;
beforeEach(() => {
  vi.useFakeTimers();
  providers.length = 0;
  for (const k of Object.keys(seen)) delete seen[k];
  roomState = { legacy: false, isOwner: false, locked: false, chatDisabled: false, kind: 'study' };
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const path = new URL(url).pathname;
    if ((opts.method || 'GET') === 'GET' && path.endsWith('/state')) return reply(200, roomState);
    throw new Error(`unexpected request: ${path}`);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
async function open(props = {}) {
  render(
    <Room kind="study" room="stu234" user={{ name: 'Jamie', color: '#fff' }} authSession={{ access_token: 'tok-1' }} onLeave={() => {}} {...props} />
  );
  await tick();
}
const docProvider = () => providers.find((p) => p.room === 'stu234');

describe('a study room', () => {
  it('shows shared notes, a timer and goals, not a code editor with files and a runner', async () => {
    await open();
    expect(screen.getByLabelText('Shared notes')).toBeTruthy();
    expect(screen.getByLabelText('Focus timer')).toBeTruthy();
    expect(screen.getByLabelText('Session goals')).toBeTruthy();
    expect(screen.queryByLabelText('Project files')).toBeNull();
    expect(screen.queryByTestId('sandbox')).toBeNull();
    expect(screen.getByText('study')).toBeTruthy(); // the label next to the brand
  });

  it('the notes editor is bound to the room\'s shared notes, in notes mode, with live cursors', async () => {
    await open();
    expect(seen.editor.language).toBe('notes');
    expect(seen.editor.awareness).toBe(docProvider().awareness);
    seen.editor.ytext.insert(0, 'photosynthesis');
    expect(docProvider().doc.getText('notes').toString()).toBe('photosynthesis');
  });

  it('opens the room document and the chat document, both with the login token, and cleans up', async () => {
    const { unmount } = render(
      <Room kind="study" room="stu234" user={{ name: 'J', color: '#fff' }} authSession={{ access_token: 'tok-1' }} onLeave={() => {}} />
    );
    await tick();
    expect(providers.map((p) => p.room).sort()).toEqual(['stu234', 'stu234~chat']);
    for (const p of providers) expect(p.opts.params.token).toBe('tok-1');
    unmount();
    for (const p of providers) expect(p.destroy).toHaveBeenCalled();
  });

  it('goals added here live in the room document, where everyone else gets them', async () => {
    await open();
    fireEvent.change(screen.getByLabelText('New goal'), { target: { value: 'finish chapter 4' } });
    fireEvent.click(screen.getByText('Add'));
    expect(listGoals(docProvider().doc.getArray('goals')).map((g) => [g.text, g.by])).toEqual([['finish chapter 4', 'Jamie']]);
  });

  it('the timer lives in the room document too', async () => {
    await open();
    fireEvent.click(screen.getByText('Start focus'));
    expect(docProvider().doc.getMap('timer').get('phase')).toBe('focus');
  });

  it('Bit is the study tutor here, and chat and voice are the same as in any room', async () => {
    await open();
    expect(seen.ai.kind).toBe('study');
    expect(screen.getByTestId('voice')).toBeTruthy();
    expect(screen.getByTestId('chat').getAttribute('data-disabled')).toBe('false');
  });

  it('host controls and the locked badge work as in a coding room', async () => {
    roomState = { ...roomState, isOwner: true, locked: true, requests: [] };
    await open();
    expect(screen.getByText(/Host/)).toBeTruthy();
    expect(screen.getByText(/Locked/)).toBeTruthy();
    expect(screen.getByTestId('chat').getAttribute('data-owner')).toBe('true');
  });

  it('has the invite button, and Lobby takes you back', async () => {
    const onLeave = vi.fn();
    await open({ onLeave });
    expect(screen.getByText(/Invite/)).toBeTruthy();
    fireEvent.click(screen.getByText('← Lobby'));
    expect(onLeave).toHaveBeenCalled();
  });
});

describe('which kind of room opens', () => {
  it('no kind (or an unknown one) is a coding room', async () => {
    render(<Room room="abc234" user={{ name: 'J', color: '#fff' }} authSession={{ access_token: 't' }} onLeave={() => {}} />);
    await tick();
    expect(screen.queryByLabelText('Focus timer')).toBeNull();
    expect(screen.getByTestId('sandbox')).toBeTruthy();
    cleanup();
    render(<Room kind="weird" room="abc234" user={{ name: 'J', color: '#fff' }} authSession={{ access_token: 't' }} onLeave={() => {}} />);
    await tick();
    expect(screen.getByTestId('sandbox')).toBeTruthy();
  });
});

// jsdom's Blob can't be read back (and FileReader hangs under fake timers), so remember what went in.
const trackBlobs = () => {
  const Real = globalThis.Blob;
  const made = [];
  globalThis.Blob = class extends Real {
    constructor(parts, opts) {
      super(parts, opts);
      made.push(parts.join(''));
    }
  };
  return { made, restore: () => (globalThis.Blob = Real) };
};

describe('your progress', () => {
  it('a study room shows a private progress card, and ticking a goal counts toward it', async () => {
    localStorage.clear();
    await open();
    expect(screen.getByLabelText('Your progress')).toBeTruthy();
    expect(screen.getByText('Goals done').previousSibling.textContent).toBe('0');
    fireEvent.change(screen.getByLabelText('New goal'), { target: { value: 'finish chapter 4' } });
    fireEvent.click(screen.getByText('Add'));
    fireEvent.click(screen.getByLabelText('finish chapter 4'));
    expect(screen.getByText('Goals done').previousSibling.textContent).toBe('1');
    expect(screen.getByText('1 day streak')).toBeTruthy(); // a goal today counts as a day studied
    fireEvent.click(screen.getByLabelText('finish chapter 4')); // un-tick
    expect(screen.getByText('Goals done').previousSibling.textContent).toBe('0');
  });

  it('nothing about personal stats is written to the shared room document', async () => {
    localStorage.clear();
    await open();
    fireEvent.change(screen.getByLabelText('New goal'), { target: { value: 'a goal' } });
    fireEvent.click(screen.getByText('Add'));
    fireEvent.click(screen.getByLabelText('a goal'));
    expect([...docProvider().doc.share.keys()].filter((k) => /stat|streak|progress/i.test(k))).toEqual([]);
  });

  it('coding rooms do not have it', async () => {
    render(<Room room="abc234" user={{ name: 'J', color: '#fff' }} authSession={{ access_token: 't' }} onLeave={() => {}} />);
    await tick();
    expect(screen.queryByLabelText('Your progress')).toBeNull();
  });
});

describe('ambient sound', () => {
  it('a study room has the ambient sound card, off to begin with and local to this person', async () => {
    await open();
    expect(screen.getByLabelText('Ambient sound')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rain' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Rain' })); // (no audio in the test browser; the click must not break the room)
    expect([...docProvider().doc.share.keys()].filter((k) => /ambient|sound/i.test(k))).toEqual([]); // nothing about sound is ever shared
  });

  it('coding rooms do not have it', async () => {
    render(<Room room="abc234" user={{ name: 'J', color: '#fff' }} authSession={{ access_token: 't' }} onLeave={() => {}} />);
    await tick();
    expect(screen.queryByLabelText('Ambient sound')).toBeNull();
  });
});

describe('exporting the notes', () => {
  it('the notes header has an Export button that saves the room\'s notes and goals as Markdown', async () => {
    const blobs = trackBlobs();
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await open();
    docProvider().doc.getText('notes').insert(0, 'Mitochondria: the powerhouse');
    fireEvent.change(screen.getByLabelText('New goal'), { target: { value: 'revise cell biology' } });
    fireEvent.click(screen.getByText('Add'));
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    fireEvent.click(screen.getByText('Markdown'));
    expect(blobs.made).toHaveLength(1);
    blobs.restore();
    const text = blobs.made[0];
    expect(text).toContain('Mitochondria: the powerhouse');
    expect(text).toContain('- [ ] revise cell biology');
    expect(text).toContain('Room stu234');
    click.mockRestore();
  });

  it('coding rooms have no export button', async () => {
    render(<Room room="abc234" user={{ name: 'J', color: '#fff' }} authSession={{ access_token: 't' }} onLeave={() => {}} />);
    await tick();
    expect(screen.queryByRole('button', { name: /Export/ })).toBeNull();
  });
});
