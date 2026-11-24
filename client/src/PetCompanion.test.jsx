import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import PetCompanion from './PetCompanion.jsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const spot = () => document.querySelector('.pet-spot');
const mood = () => spot().getAttribute('data-mood');
const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

describe('PetCompanion', () => {
  it('is calm to begin with', () => {
    render(<PetCompanion pet="shiro" status="idle" />);
    expect(mood()).toBe('idle');
    expect(screen.queryByText('Woof!')).toBeNull();
  });

  it('celebrates when the code works, in its own voice, then calms down', () => {
    const { rerender } = render(<PetCompanion pet="shiro" status="running" />);
    rerender(<PetCompanion pet="shiro" status="ok" />);
    expect(mood()).toBe('happy');
    expect(screen.getByText('Woof!')).toBeTruthy();
    wait(2700);
    expect(mood()).toBe('idle');
    expect(screen.queryByText('Woof!')).toBeNull();
  });

  it('each pet has its own cheer', () => {
    const cheers = { shiro: 'Woof!', mew: 'Meow!', toad: 'Ribbit!' };
    for (const [pet, cheer] of Object.entries(cheers)) {
      const { rerender, unmount } = render(<PetCompanion pet={pet} status="running" />);
      rerender(<PetCompanion pet={pet} status="ok" />);
      expect(screen.getByText(cheer)).toBeTruthy();
      expect(spot().getAttribute('data-pet')).toBe(pet);
      unmount();
    }
  });

  it('looks worried when the code fails, for a little longer, then calms down', () => {
    const { rerender } = render(<PetCompanion pet="mew" status="running" />);
    rerender(<PetCompanion pet="mew" status="error" />);
    expect(mood()).toBe('worried');
    wait(3000);
    expect(mood()).toBe('worried');
    wait(800);
    expect(mood()).toBe('idle');
  });

  it('a new run settles it down at once, and a second success celebrates again', () => {
    const { rerender } = render(<PetCompanion pet="toad" status="ok" />);
    expect(mood()).toBe('happy');
    rerender(<PetCompanion pet="toad" status="running" />);
    expect(mood()).toBe('idle');
    rerender(<PetCompanion pet="toad" status="ok" />);
    expect(mood()).toBe('happy');
  });

  it('being clicked makes it happy for a moment, even a worried one', () => {
    const { rerender } = render(<PetCompanion pet="shiro" status="running" />);
    rerender(<PetCompanion pet="shiro" status="error" />);
    fireEvent.click(screen.getByLabelText('Say hi to Shiro'));
    expect(mood()).toBe('happy');
    wait(1500);
    expect(mood()).toBe('idle');
  });

  it('in the empty panel it is bigger and has a caption; otherwise it has none', () => {
    const { rerender, container } = render(<PetCompanion pet="mew" status="idle" empty />);
    expect(screen.getByText('Mew is ready when you are.')).toBeTruthy();
    expect(container.querySelector('svg').getAttribute('width')).toBe('88');
    rerender(<PetCompanion pet="mew" status="idle" />);
    expect(screen.queryByText('Mew is ready when you are.')).toBeNull();
    expect(container.querySelector('svg').getAttribute('width')).toBe('52');
  });

  it('draws nothing for a pet it does not know, and cleans up its timer', () => {
    const { container, unmount } = render(<PetCompanion pet="dragon" status="ok" />);
    expect(container.firstChild).toBeNull();
    unmount();
    const again = render(<PetCompanion pet="shiro" status="ok" />);
    again.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('draws a different picture for each mood', () => {
    const { rerender, container } = render(<PetCompanion pet="toad" status="idle" />);
    const idle = container.querySelector('svg').innerHTML;
    rerender(<PetCompanion pet="toad" status="ok" />);
    const happy = container.querySelector('svg').innerHTML;
    rerender(<PetCompanion pet="toad" status="error" />);
    const worried = container.querySelector('svg').innerHTML;
    expect(new Set([idle, happy, worried]).size).toBe(3);
  });
});
