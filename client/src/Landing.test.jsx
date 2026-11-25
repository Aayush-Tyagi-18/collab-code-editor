import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import Landing, { GITHUB_URL, LINKEDIN_URL, TAP_WINDOW_MS } from './Landing.jsx';
import { TIMINGS } from './Transform.jsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Landing', () => {
  it('links to the GitHub and LinkedIn profiles, opening in a new tab safely', () => {
    render(<Landing onGetStarted={() => {}} />);
    const gh = screen.getByLabelText('GitHub profile');
    const li = screen.getByLabelText('LinkedIn profile');
    expect(gh.getAttribute('href')).toBe(GITHUB_URL);
    expect(li.getAttribute('href')).toBe(LINKEDIN_URL);
    for (const a of [gh, li]) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toMatch(/noopener/);
    }
  });

  it('every call to action leads to sign-in', () => {
    const onGetStarted = vi.fn();
    render(<Landing onGetStarted={onGetStarted} />);
    fireEvent.click(screen.getByText('Sign in'));
    for (const b of screen.getAllByText('Get started')) fireEvent.click(b);
    expect(onGetStarted).toHaveBeenCalledTimes(1 + screen.getAllByText('Get started').length);
  });

  it('explains the purpose', () => {
    render(<Landing onGetStarted={() => {}} />);
    expect(screen.getByText('Write code together, live.')).toBeTruthy();
    expect(screen.getByText('Edit together')).toBeTruthy();
  });
});

describe('flowchart', () => {
  it('starts on the sync server and shows another box when it is picked', () => {
    render(<Landing onGetStarted={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Sync server' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Database/ }));
    expect(screen.getByRole('heading', { name: 'Database' })).toBeTruthy();
    expect(screen.getByText('Postgres')).toBeTruthy();
  });

  it('can be used from the keyboard', () => {
    render(<Landing onGetStarted={() => {}} />);
    fireEvent.keyDown(screen.getByRole('button', { name: /Voice/ }), { key: 'Enter' });
    expect(screen.getByRole('heading', { name: 'Voice' })).toBeTruthy();
  });

  it('marks the picked box as pressed and lights up its lines', () => {
    const { container } = render(<Landing onGetStarted={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Sign-in/ }));
    expect(screen.getByRole('button', { name: /Sign-in/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /Sync server/ }).getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelectorAll('.fc-edge--on')).toHaveLength(2); // browser-auth, server-auth
  });
});

describe('mascot', () => {
  const mascot = () => screen.getByLabelText('Make the mascot laugh');

  it('smiles to begin with, laughs when clicked, then settles back', () => {
    render(<Landing onGetStarted={() => {}} />);
    expect(mascot().getAttribute('data-mood')).toBe('smile');
    fireEvent.click(mascot());
    expect(mascot().getAttribute('data-mood')).toBe('laugh');
    act(() => vi.advanceTimersByTime(1700));
    expect(mascot().getAttribute('data-mood')).not.toBe('laugh');
  });

  it('winks or laughs by itself every few seconds, and goes back to smiling', () => {
    const moods = new Set();
    render(<Landing onGetStarted={() => {}} />);
    for (let i = 0; i < 40; i++) {
      act(() => vi.advanceTimersByTime(500));
      moods.add(mascot().getAttribute('data-mood'));
    }
    expect(moods.has('smile')).toBe(true);
    expect(moods.has('wink') || moods.has('laugh')).toBe(true);
  });

  it('stays still for people who ask for reduced motion', () => {
    window.matchMedia = () => ({ matches: true });
    render(<Landing onGetStarted={() => {}} />);
    act(() => vi.advanceTimersByTime(30000));
    expect(mascot().getAttribute('data-mood')).toBe('smile');
    delete window.matchMedia;
  });
});

describe('the transformation', () => {
  const mascot = () => screen.getByLabelText('Make the mascot laugh');
  const tap = (n, gap = 200) => {
    for (let i = 0; i < n; i++) {
      fireEvent.click(mascot());
      act(() => vi.advanceTimersByTime(gap));
    }
  };

  it('code mode shows the coding pitch and the demo', () => {
    render(<Landing onGetStarted={() => {}} mode="code" onModeChange={() => {}} />);
    expect(screen.getByText('Write code together, live.')).toBeTruthy();
    expect(screen.getByText('See it in action')).toBeTruthy();
  });

  it('three quick taps play the flash and then switch to study mode, once', () => {
    const onModeChange = vi.fn();
    const { container } = render(<Landing onGetStarted={() => {}} mode="code" onModeChange={onModeChange} />);
    tap(3);
    expect(container.querySelector('.xform')).toBeTruthy(); // the mascot is flying to the middle
    expect(container.querySelector('.landing--xform')).toBeTruthy(); // the original is hidden meanwhile
    expect(onModeChange).not.toHaveBeenCalled(); // not until the flash peaks
    act(() => vi.advanceTimersByTime(TIMINGS.switchAt));
    expect(onModeChange).toHaveBeenCalledTimes(1);
    expect(onModeChange).toHaveBeenCalledWith('study');
    act(() => vi.advanceTimersByTime(TIMINGS.done));
    expect(container.querySelector('.xform')).toBeNull();
    expect(onModeChange).toHaveBeenCalledTimes(1);
  });

  it('two taps, or three slow ones, do nothing but laugh', () => {
    const onModeChange = vi.fn();
    const { container } = render(<Landing onGetStarted={() => {}} mode="code" onModeChange={onModeChange} />);
    tap(2);
    expect(mascot().getAttribute('data-mood')).toBe('laugh');
    act(() => vi.advanceTimersByTime(TAP_WINDOW_MS + 100));
    tap(2, TAP_WINDOW_MS / 2 + 100); // the first tap has expired by the third
    expect(container.querySelector('.xform')).toBeNull();
    act(() => vi.advanceTimersByTime(5000));
    expect(onModeChange).not.toHaveBeenCalled();
  });

  it('study mode shows the study pitch, no coding demo, and three taps go back', () => {
    const onModeChange = vi.fn();
    render(<Landing onGetStarted={() => {}} mode="study" onModeChange={onModeChange} />);
    expect(screen.getByText('Study together, live.')).toBeTruthy();
    expect(screen.getByText('Notes, together')).toBeTruthy();
    expect(screen.queryByText('See it in action')).toBeNull();
    expect(screen.getByText(/three times to go back/)).toBeTruthy();
    tap(3);
    act(() => vi.advanceTimersByTime(TIMINGS.switchAt));
    expect(onModeChange).toHaveBeenCalledWith('code');
  });

  it('with reduced motion there is no flash, the mode just changes', () => {
    window.matchMedia = () => ({ matches: true });
    const onModeChange = vi.fn();
    const { container } = render(<Landing onGetStarted={() => {}} mode="code" onModeChange={onModeChange} />);
    tap(3, 100);
    expect(onModeChange).toHaveBeenCalledWith('study');
    expect(container.querySelector('.xform')).toBeNull();
    delete window.matchMedia;
  });

  it('works without any mode props (the page can still be used on its own)', () => {
    const { container } = render(<Landing onGetStarted={() => {}} />);
    tap(3);
    act(() => vi.advanceTimersByTime(TIMINGS.done + 100));
    expect(container.querySelector('.xform')).toBeNull();
    expect(screen.getByText('Write code together, live.')).toBeTruthy(); // nobody changed the mode
  });
});
