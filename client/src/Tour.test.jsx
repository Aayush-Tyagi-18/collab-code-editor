import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import Tour from './Tour.jsx';

const KEY = 'collab-tour-done';

// Stand-ins for the parts of the room the tour points at.
function Room({ bit = true, run = true, files = true }) {
  return (
    <div>
      {files && <aside className="file-tree" />}
      {run && <button className="run-btn">run</button>}
      {bit && <button className="ai-toggle">Bit</button>}
      <Tour delayMs={1000} />
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (ms) => act(() => vi.advanceTimersByTime(ms));
const tip = () => screen.queryByRole('group', { name: 'Quick tour' });

describe('Tour', () => {
  it('waits a moment, then starts on the files', () => {
    render(<Room />);
    expect(tip()).toBeNull();
    wait(1000);
    expect(tip()).toBeTruthy();
    expect(screen.getByText('1 of 3')).toBeTruthy();
    expect(screen.getByText('Your files')).toBeTruthy();
  });

  it('walks through files, run and Bit, and finishing remembers it', () => {
    const { unmount } = render(<Room />);
    wait(1000);
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByText('Run it here')).toBeTruthy();
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByText('Meet Bit')).toBeTruthy();
    expect(screen.queryByText('Next')).toBeNull();
    fireEvent.click(screen.getByText('Got it'));
    expect(tip()).toBeNull();
    expect(localStorage.getItem(KEY)).toBe('1');

    unmount();
    render(<Room />);
    wait(5000);
    expect(tip()).toBeNull(); // never again in this browser
  });

  it('Back goes to the previous tip, and is not offered on the first', () => {
    render(<Room />);
    wait(1000);
    expect(screen.queryByText('Back')).toBeNull();
    fireEvent.click(screen.getByText('Next'));
    fireEvent.click(screen.getByText('Back'));
    expect(screen.getByText('Your files')).toBeTruthy();
  });

  it('Skip tour and Escape both end it for good', () => {
    render(<Room />);
    wait(1000);
    fireEvent.click(screen.getByText('Skip tour'));
    expect(tip()).toBeNull();
    expect(localStorage.getItem(KEY)).toBe('1');

    cleanup();
    localStorage.clear();
    render(<Room />);
    wait(1000);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(tip()).toBeNull();
    expect(localStorage.getItem(KEY)).toBe('1');
  });

  it('leaves out Bit when the AI helper is not set up', () => {
    render(<Room bit={false} />);
    wait(1000);
    expect(screen.getByText('1 of 2')).toBeTruthy();
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByText('Run it here')).toBeTruthy();
    expect(screen.getByText('Got it')).toBeTruthy(); // the last step
  });

  it('does not start with fewer than two things to point at', () => {
    render(<Room bit={false} run={false} />);
    wait(5000);
    expect(tip()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull(); // not used up, so it can show another time
  });

  it('does not start for someone who has seen it', () => {
    localStorage.setItem(KEY, '1');
    render(<Room />);
    wait(5000);
    expect(tip()).toBeNull();
  });

  it('puts a spotlight ring on the target, and moves the focus to the button', () => {
    const { container } = render(<Room />);
    wait(1000);
    expect(container.ownerDocument.querySelector('.tour-ring')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByText('Next'));
  });

  it('is not an alert or a dialog, so it does not disturb the screens it sits on', () => {
    render(<Room />);
    wait(1000);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('cancels its timer if the room is left before it starts', () => {
    const { unmount } = render(<Room />);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
