import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import LiveDemo, { typed, FRAME_MS, RUN_AT, OUTPUT_AT, LOOP } from './LiveDemo.jsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  delete window.matchMedia;
  vi.useRealTimers();
});

const frames = (n) => act(() => vi.advanceTimersByTime(FRAME_MS * n));
const text = (c) => c.textContent;

describe('typed', () => {
  const lines = ['ab', 'cd'];
  it('types one character per frame from its start frame', () => {
    expect(typed(lines, 5, 4).shown).toEqual(['', '']);
    expect(typed(lines, 5, 6).shown).toEqual(['a', '']);
    expect(typed(lines, 5, 7).shown).toEqual(['ab', '']);
  });
  it('pauses at the end of a line, then starts the next', () => {
    expect(typed(lines, 0, 5)).toEqual({ shown: ['ab', ''], caret: 0 });
    expect(typed(lines, 0, 100)).toEqual({ shown: ['ab', 'cd'], caret: 1 });
  });
});

describe('LiveDemo', () => {
  it('starts with an empty file and nothing run', () => {
    const { container } = render(<LiveDemo />);
    expect(text(container)).not.toMatch(/def greet/);
    expect(text(container)).toMatch(/Ready/);
  });

  it('shows both people with their name flags, typing into the same file', () => {
    const { container } = render(<LiveDemo />);
    expect(container.querySelectorAll('.demo-flag')).toHaveLength(2);
    expect(text(container)).toMatch(/Ava/);
    expect(text(container)).toMatch(/Sam/);
    frames(40);
    // Ava is well into her lines while Sam has only just started his
    expect(text(container)).toMatch(/def greet\(name\):/);
    expect(text(container)).not.toMatch(/print\(greet\(who\)\)/);
  });

  it('both finish typing, then the run happens and the output appears', () => {
    const { container } = render(<LiveDemo />);
    frames(RUN_AT - 2);
    expect(text(container)).toMatch(/print\(greet\(who\)\)/);
    expect(text(container)).toMatch(/return f"Hello, \{name\}!"/);
    expect(text(container)).toMatch(/Ready/);
    frames(3);
    expect(text(container)).toMatch(/Running/);
    expect(container.querySelector('.demo-run--pulse')).toBeTruthy();
    frames(OUTPUT_AT - RUN_AT);
    expect(text(container)).toMatch(/Finished in/);
    expect(text(container)).toMatch(/Hello, Sam!\s*Hello, Ava!/);
  });

  it('loops: after the end it starts again from an empty file', () => {
    const { container } = render(<LiveDemo />);
    frames(LOOP - 1);
    expect(text(container)).toMatch(/Hello, Sam!/);
    frames(2);
    expect(text(container)).not.toMatch(/def greet/);
    expect(text(container)).toMatch(/Ready/);
  });

  it('is described for screen readers, and the moving parts are hidden from them', () => {
    const { container } = render(<LiveDemo />);
    const root = container.firstChild;
    expect(root.getAttribute('role')).toBe('img');
    expect(root.getAttribute('aria-label')).toMatch(/two people/i);
    expect(root.querySelector('.demo-window').getAttribute('aria-hidden')).toBe('true');
  });

  it('stands still on the finished picture for people who ask for reduced motion', () => {
    window.matchMedia = () => ({ matches: true });
    const { container } = render(<LiveDemo />);
    expect(text(container)).toMatch(/def greet/);
    expect(text(container)).toMatch(/Hello, Ava!/);
    frames(500);
    expect(text(container)).toMatch(/Hello, Ava!/);
  });

  it('stops its timer when removed', () => {
    const { unmount } = render(<LiveDemo />);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
