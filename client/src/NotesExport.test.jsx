import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

const { downloadText, printHtml } = vi.hoisted(() => ({ downloadText: vi.fn(), printHtml: vi.fn(() => true) }));
vi.mock('./notesExport.js', async (orig) => ({ ...(await orig()), downloadText, printHtml }));

import NotesExport from './NotesExport.jsx';

const NOW = () => new Date(2026, 10, 28);
let notes, goals;
beforeEach(() => {
  vi.useFakeTimers();
  notes = 'Photosynthesis turns light into sugar.';
  goals = [{ id: 'g1', text: 'read chapter', done: true, doneBy: 'Sam', by: 'Ava' }];
  downloadText.mockClear();
  printHtml.mockClear();
  printHtml.mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const setup = () => render(<NotesExport room="abc234" now={NOW} getNotes={() => notes} getGoals={() => goals} />);
const open = () => fireEvent.click(screen.getByRole('button', { name: /Export/ }));

describe('NotesExport', () => {
  it('starts closed, and opens a menu with the two formats', () => {
    setup();
    expect(screen.queryByText('Markdown')).toBeNull();
    open();
    expect(screen.getByRole('button', { name: /Export/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Markdown')).toBeTruthy();
    expect(screen.getByText('PDF')).toBeTruthy();
  });

  it('Markdown downloads a named file with the notes and goals, and says so', () => {
    setup();
    open();
    fireEvent.click(screen.getByText('Markdown'));
    expect(downloadText).toHaveBeenCalledTimes(1);
    const [name, text] = downloadText.mock.calls[0];
    expect(name).toBe('study-notes-abc234-2026-11-28.md');
    expect(text).toContain('Photosynthesis turns light into sugar.');
    expect(text).toContain('- [x] read chapter (done by Sam)');
    expect(screen.getByText(/Saved study-notes-abc234/)).toBeTruthy();
    expect(screen.queryByText('Markdown')).toBeNull(); // menu closed
  });

  it('PDF opens the print page with the notes, and explains what to pick', () => {
    setup();
    open();
    fireEvent.click(screen.getByText('PDF'));
    expect(printHtml).toHaveBeenCalledTimes(1);
    expect(printHtml.mock.calls[0][0]).toContain('Photosynthesis turns light into sugar.');
    expect(screen.getByText(/Save as PDF/)).toBeTruthy();
  });

  it('exports what is there at the moment of the click, not what was there when it rendered', () => {
    setup();
    notes = 'changed afterwards';
    open();
    fireEvent.click(screen.getByText('Markdown'));
    expect(downloadText.mock.calls[0][1]).toContain('changed afterwards');
  });

  it('with no notes and no goals it exports nothing and says why', () => {
    notes = '  ';
    goals = [];
    setup();
    open();
    fireEvent.click(screen.getByText('Markdown'));
    expect(downloadText).not.toHaveBeenCalled();
    expect(screen.getByText(/Nothing to export yet/)).toBeTruthy();
  });

  it('goals alone are enough to export', () => {
    notes = '';
    setup();
    open();
    fireEvent.click(screen.getByText('Markdown'));
    expect(downloadText).toHaveBeenCalledTimes(1);
  });

  it('suggests Markdown if the print frame could not be made', () => {
    printHtml.mockReturnValue(false);
    setup();
    open();
    fireEvent.click(screen.getByText('PDF'));
    expect(screen.getByText(/Try the Markdown export/)).toBeTruthy();
  });

  it('closes on Escape and on a click elsewhere', () => {
    setup();
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Markdown')).toBeNull();
    open();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Markdown')).toBeNull();
  });

  it('the confirmation fades after a while, and no timers or listeners are left behind', () => {
    const { unmount } = setup();
    open();
    fireEvent.click(screen.getByText('Markdown'));
    expect(screen.getByText(/Saved/)).toBeTruthy();
    act(() => vi.advanceTimersByTime(6100));
    expect(screen.queryByText(/Saved/)).toBeNull();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
