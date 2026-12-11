import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StudyStats from './StudyStats.jsx';
import { emptyStats, addFocusMinutes, addGoalDelta } from './studyStats.js';

afterEach(cleanup);
const NOW = new Date(2026, 10, 28, 15).getTime();
const at = (n) => new Date(2026, 10, 28 - n, 12);
const build = (rows) => {
  let s = emptyStats();
  for (const [n, m, g] of rows) {
    if (m) s = addFocusMinutes(s, m, at(n));
    for (let i = 0; i < (g || 0); i++) s = addGoalDelta(s, 1, at(n));
  }
  return s;
};
const stat = (label) => screen.getByText(label).previousSibling.textContent;

describe('StudyStats', () => {
  it('a new person sees zeros and how to start a streak', () => {
    render(<StudyStats stats={emptyStats()} nowMs={NOW} onReset={() => {}} />);
    expect(screen.getByText('No streak yet')).toBeTruthy();
    expect(screen.getByText(/Focus for 10 minutes or tick off a goal/)).toBeTruthy();
    expect(stat('Focus time')).toBe('0m');
    expect(stat('Today')).toBe('0m');
    expect(stat('Goals done')).toBe('0');
  });

  it('shows the streak, the totals and today\'s time', () => {
    render(<StudyStats stats={build([[0, 40, 2], [1, 30, 0], [2, 130, 1]])} nowMs={NOW} onReset={() => {}} />);
    expect(screen.getByText('3 day streak')).toBeTruthy();
    expect(screen.getByText('You studied today. Nice.')).toBeTruthy();
    expect(stat('Focus time')).toBe('3h 20m');
    expect(stat('Today')).toBe('40m');
    expect(stat('Goals done')).toBe('3');
    expect(screen.getByText('Best streak: 3 days')).toBeTruthy();
  });

  it('a streak that is waiting on today says so', () => {
    render(<StudyStats stats={build([[1, 30], [2, 30]])} nowMs={NOW} onReset={() => {}} />);
    expect(screen.getByText('2 day streak')).toBeTruthy();
    expect(screen.getByText('Study today to keep it going.')).toBeTruthy();
  });

  it('draws seven days and describes them for screen readers', () => {
    const { container } = render(<StudyStats stats={build([[0, 40], [6, 20]])} nowMs={NOW} onReset={() => {}} />);
    expect(container.querySelectorAll('.stats-col')).toHaveLength(7);
    expect(container.querySelectorAll('.stats-bar--on')).toHaveLength(2);
    expect(container.querySelector('.stats-col--today')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/last 7 days: 20 minutes, 0 minutes.*40 minutes/);
  });

  it('says the stats are private and on this device', () => {
    render(<StudyStats stats={emptyStats()} nowMs={NOW} onReset={() => {}} />);
    expect(screen.getByText(/Saved on this device. Only you see this./)).toBeTruthy();
  });

  it('reset asks first, and only resets on confirmation', () => {
    const onReset = vi.fn();
    render(<StudyStats stats={build([[0, 20]])} nowMs={NOW} onReset={onReset} />);
    fireEvent.click(screen.getByText('Reset'));
    expect(onReset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Keep'));
    expect(onReset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Reset'));
    fireEvent.click(screen.getAllByText('Reset').at(-1));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
