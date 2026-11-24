import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PetPicker from './PetPicker.jsx';

afterEach(cleanup);

const button = () => screen.getByLabelText('Choose a pet');

describe('PetPicker', () => {
  it('starts closed and opens on click', () => {
    render(<PetPicker value="shiro" onChange={() => {}} />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    fireEvent.click(button());
    expect(screen.getByRole('radiogroup', { name: 'Your pet' })).toBeTruthy();
    expect(button().getAttribute('aria-expanded')).toBe('true');
  });

  it('offers the three pets and "No pet", with the current one checked', () => {
    render(<PetPicker value="mew" onChange={() => {}} />);
    fireEvent.click(button());
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(4);
    expect(screen.getByRole('radio', { name: /Mew/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: /Shiro/ }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Jumps when your code works')).toBeTruthy();
  });

  it('choosing one reports it and closes the list', () => {
    const onChange = vi.fn();
    render(<PetPicker value="shiro" onChange={onChange} />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('radio', { name: /Toad/ }));
    expect(onChange).toHaveBeenCalledWith('toad');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('"No pet" is reported as none', () => {
    const onChange = vi.fn();
    render(<PetPicker value="shiro" onChange={onChange} />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('radio', { name: /No pet/ }));
    expect(onChange).toHaveBeenCalledWith('none');
  });

  it('Escape and a click elsewhere both close it', () => {
    render(<PetPicker value="shiro" onChange={() => {}} />);
    fireEvent.click(button());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    fireEvent.click(button());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('the button shows the current pet, or a paw when pets are off', () => {
    const { rerender, container } = render(<PetPicker value="shiro" onChange={() => {}} />);
    expect(container.querySelector('.pet-sprite--shiro')).toBeTruthy();
    expect(button().getAttribute('title')).toMatch(/Shiro/);
    rerender(<PetPicker value="none" onChange={() => {}} />);
    expect(container.querySelector('.pet-sprite')).toBeNull();
    expect(button().getAttribute('title')).toMatch(/off/i);
  });
});
