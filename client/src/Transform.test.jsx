import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import Transform, { TIMINGS } from './Transform.jsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const phase = (c) => c.querySelector('.xform').getAttribute('data-phase');
const at = (ms) => act(() => vi.advanceTimersByTime(ms));

describe('Transform', () => {
  it('goes through start, gather, flash and reveal, and finishes', () => {
    const onDone = vi.fn();
    const { container } = render(<Transform to="study" onSwitch={() => {}} onDone={onDone} />);
    expect(phase(container)).toBe('start');
    at(TIMINGS.gather);
    expect(phase(container)).toBe('gather');
    at(TIMINGS.flash - TIMINGS.gather);
    expect(phase(container)).toBe('flash');
    at(TIMINGS.reveal - TIMINGS.flash);
    expect(phase(container)).toBe('reveal');
    expect(onDone).not.toHaveBeenCalled();
    at(TIMINGS.done - TIMINGS.reveal);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('switches the theme once, at the flash (after it has begun, before it fades)', () => {
    const onSwitch = vi.fn();
    const { container } = render(<Transform to="study" onSwitch={onSwitch} onDone={() => {}} />);
    at(TIMINGS.switchAt - 1);
    expect(onSwitch).not.toHaveBeenCalled();
    expect(phase(container)).toBe('flash');
    at(1);
    expect(onSwitch).toHaveBeenCalledTimes(1);
    at(5000);
    expect(onSwitch).toHaveBeenCalledTimes(1);
  });

  it('starts the mascot on top of the one it came from', () => {
    window.innerWidth = 1000;
    window.innerHeight = 800;
    const { container } = render(
      <Transform to="study" from={{ left: 700, top: 100, width: 105, height: 105 }} onSwitch={() => {}} onDone={() => {}} />
    );
    const stage = container.querySelector('.xform-stage');
    expect(stage.style.getPropertyValue('--dx')).toBe('252.5px'); // 700 + 52.5 - 500
    expect(stage.style.getPropertyValue('--dy')).toBe('-247.5px'); // 100 + 52.5 - 400
    expect(Number(stage.style.getPropertyValue('--s'))).toBeCloseTo(105 / 220);
  });

  it('copes with having no position to start from', () => {
    const { container } = render(<Transform to="study" from={null} onSwitch={() => {}} onDone={() => {}} />);
    expect(container.querySelector('.xform-stage').style.getPropertyValue('--s')).toBe('0.3');
    const zero = render(<Transform to="study" from={{ left: 0, top: 0, width: 0, height: 0 }} onSwitch={() => {}} onDone={() => {}} />);
    expect(zero.container.querySelector('.xform-stage').style.getPropertyValue('--dx')).toBe('0px');
  });

  it('says which mode is coming, and is hidden from screen readers', () => {
    const study = render(<Transform to="study" onSwitch={() => {}} onDone={() => {}} />);
    expect(study.container.textContent).toMatch(/Study mode/);
    expect(study.container.querySelector('.xform').getAttribute('aria-hidden')).toBe('true');
    const code = render(<Transform to="code" onSwitch={() => {}} onDone={() => {}} />);
    expect(code.container.textContent).toMatch(/Coding mode/);
  });

  it('does nothing further if removed part-way (no timers left, no callbacks)', () => {
    const onSwitch = vi.fn();
    const onDone = vi.fn();
    const { unmount } = render(<Transform to="study" onSwitch={onSwitch} onDone={onDone} />);
    at(500);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    at(5000);
    expect(onSwitch).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('uses the latest callbacks even if the parent re-renders mid-way', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Transform to="study" onSwitch={first} onDone={() => {}} />);
    at(300);
    rerender(<Transform to="study" onSwitch={second} onDone={() => {}} />);
    at(TIMINGS.switchAt);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
