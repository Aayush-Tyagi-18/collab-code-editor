import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import InviteButton from './InviteButton.jsx';

let writeText;

beforeEach(() => {
  vi.useFakeTimers();
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  window.prompt = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const click = () => act(async () => fireEvent.click(screen.getByRole('button')));

describe('InviteButton', () => {
  it('copies a link to this room on this site', async () => {
    render(<InviteButton room="abc234" />);
    await click();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/r/abc234`);
  });

  it('confirms with "Link copied", then goes back to normal', async () => {
    render(<InviteButton room="abc234" />);
    expect(screen.getByRole('button').textContent).toMatch(/Invite/);
    await click();
    expect(screen.getByRole('button').textContent).toMatch(/Link copied/);
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByRole('button').textContent).toMatch(/Invite/);
  });

  it('shows the link to copy by hand if the browser will not allow clipboard access', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(<InviteButton room="abc234" />);
    await click();
    expect(window.prompt).toHaveBeenCalledWith(expect.any(String), `${window.location.origin}/r/abc234`);
    expect(screen.getByRole('button').textContent).not.toMatch(/Link copied/);
  });

  it('does the same on a page with no clipboard at all', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    render(<InviteButton room="abc234" />);
    await click();
    expect(window.prompt).toHaveBeenCalled();
  });

  it('copies the right room after the room changes', async () => {
    const { rerender } = render(<InviteButton room="aaa111" />);
    rerender(<InviteButton room="bbb222" />);
    await click();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/r/bbb222`);
  });

  it('does not update state after it has been removed', async () => {
    const { unmount } = render(<InviteButton room="abc234" />);
    await click();
    unmount();
    await act(async () => vi.advanceTimersByTimeAsync(5000)); // would warn or throw if the timer survived
  });
});
