import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import * as Y from 'yjs';
import GoalsPanel from './GoalsPanel.jsx';
import { addGoal, listGoals } from './studyState.js';

afterEach(cleanup);
const setup = (name = 'Ava') => {
  const yarr = new Y.Doc().getArray('goals');
  render(<GoalsPanel yarr={yarr} name={name} />);
  return yarr;
};
const add = (text) => {
  fireEvent.change(screen.getByLabelText('New goal'), { target: { value: text } });
  fireEvent.click(screen.getByText('Add'));
};

describe('GoalsPanel', () => {
  it('starts with a prompt and no progress bar', () => {
    setup();
    expect(screen.getByText(/finish chapter 4/)).toBeTruthy();
    expect(screen.queryByLabelText(/done$/)).toBeNull();
  });

  it('adds a goal (button or Enter), clears the box, and shows it', () => {
    const yarr = setup('Ava');
    add('finish chapter 4');
    expect(screen.getByText('finish chapter 4')).toBeTruthy();
    expect(screen.getByLabelText('New goal').value).toBe('');
    fireEvent.change(screen.getByLabelText('New goal'), { target: { value: 'second' } });
    fireEvent.keyDown(screen.getByLabelText('New goal'), { key: 'Enter' });
    expect(listGoals(yarr).map((g) => [g.text, g.by])).toEqual([['finish chapter 4', 'Ava'], ['second', 'Ava']]);
  });

  it('cannot add a blank goal', () => {
    setup();
    expect(screen.getByText('Add').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('New goal'), { target: { value: '   ' } });
    expect(screen.getByText('Add').disabled).toBe(true);
  });

  it('shows the reason when a goal is refused, and clears it when typing again', () => {
    setup();
    add('x'.repeat(130));
    expect(screen.getByRole('alert').textContent).toMatch(/under/);
    fireEvent.change(screen.getByLabelText('New goal'), { target: { value: 'ok' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ticking a goal marks it done, records who, and updates the count', () => {
    const yarr = setup('Sam');
    add('read notes');
    add('make cards');
    fireEvent.click(screen.getByLabelText('read notes'));
    expect(screen.getByLabelText('1 of 2 done')).toBeTruthy();
    expect(listGoals(yarr)[0]).toMatchObject({ done: true, doneBy: 'Sam' });
    expect(screen.getByLabelText('read notes').checked).toBe(true);
    fireEvent.click(screen.getByLabelText('read notes'));
    expect(screen.getByLabelText('0 of 2 done')).toBeTruthy();
  });

  it('removes a goal', () => {
    setup();
    add('temporary');
    fireEvent.click(screen.getByLabelText('Remove goal: temporary'));
    expect(screen.queryByText('temporary')).toBeNull();
    expect(screen.getByText(/finish chapter 4/)).toBeTruthy(); // back to the empty prompt
  });

  it('shows goals other people add, live', () => {
    const yarr = setup();
    act(() => void addGoal(yarr, 'from someone else', 'Sam'));
    expect(screen.getByText('from someone else')).toBeTruthy();
  });

  it('tells its parent when this person ticks or un-ticks a goal (so stats can count it)', () => {
    const yarr = new Y.Doc().getArray('goals');
    const seen = [];
    render(<GoalsPanel yarr={yarr} name="Ava" onGoalToggled={(done) => seen.push(done)} />);
    add('read notes');
    fireEvent.click(screen.getByLabelText('read notes'));
    fireEvent.click(screen.getByLabelText('read notes'));
    expect(seen).toEqual([true, false]);
  });

  it('works without that callback', () => {
    setup();
    add('read notes');
    expect(() => fireEvent.click(screen.getByLabelText('read notes'))).not.toThrow();
  });
});
