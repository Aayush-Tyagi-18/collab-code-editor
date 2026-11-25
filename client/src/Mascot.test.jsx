import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import Mascot, { MascotGear } from './Mascot.jsx';

afterEach(cleanup);

describe('Mascot', () => {
  it('always carries the evolved look (cap and glasses); the study theme is what shows it', () => {
    const { container } = render(<Mascot />);
    const gear = container.querySelector('.mascot-gear');
    expect(gear).toBeTruthy();
    expect(gear.querySelector('.gear-cap')).toBeTruthy();
    expect(gear.querySelectorAll('.gear-lens')).toHaveLength(2);
    expect(gear.getAttribute('aria-hidden')).toBe('true');
  });

  it('has open eyes normally and closed ones when napping', () => {
    const awake = render(<Mascot />).container;
    expect(awake.querySelectorAll('.mascot-eye')).toHaveLength(2);
    expect(awake.querySelector('.mascot--nap')).toBeNull();
    const asleep = render(<Mascot nap />).container;
    expect(asleep.querySelectorAll('.mascot-eye')).toHaveLength(0);
    expect(asleep.querySelector('.mascot--nap')).toBeTruthy();
  });

  it('the gear can be drawn inside another mascot', () => {
    const { container } = render(<svg><MascotGear /></svg>);
    expect(container.querySelector('.mascot-gear')).toBeTruthy();
  });
});
