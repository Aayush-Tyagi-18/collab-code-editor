import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { STATUSES, DEFAULT_STATUS, readStatus, writeStatus, canEdit, formatDate, initials, colorFor, ROLE_LABELS, ROLE_HELP } from './projectState.js';

describe('status', () => {
  const map = () => new Y.Doc().getMap('overview');
  it('starts as planning, and a status that was written reads back', () => {
    const m = map();
    expect(readStatus(m)).toBe(DEFAULT_STATUS);
    expect(writeStatus(m, 'active')).toBe(true);
    expect(readStatus(m)).toBe('active');
    for (const s of STATUSES) expect(writeStatus(m, s.id)).toBe(true);
  });
  it('refuses to write anything that is not a known status', () => {
    const m = map();
    for (const bad of ['launched', '', null, undefined, 5, '<script>']) expect(writeStatus(m, bad)).toBe(false);
    expect(readStatus(m)).toBe('planning');
  });
  it('a junk value put into the shared document by a modified browser reads as the default', () => {
    const m = map();
    for (const junk of ['hacked', 42, { a: 1 }, null, '<img src=x>']) {
      m.set('status', junk);
      expect(readStatus(m)).toBe('planning');
    }
  });
});

describe('roles', () => {
  it('owners and editors may edit; viewers and unknown roles may not', () => {
    expect(canEdit('owner')).toBe(true);
    expect(canEdit('editor')).toBe(true);
    expect(canEdit('viewer')).toBe(false);
    expect(canEdit(null)).toBe(false);
    expect(canEdit(undefined)).toBe(false);
    expect(canEdit('admin')).toBe(false);
  });
  it('every role has a label and an explanation', () => {
    for (const r of ['owner', 'editor', 'viewer']) {
      expect(ROLE_LABELS[r].length).toBeGreaterThan(2);
      expect(ROLE_HELP[r].length).toBeGreaterThan(20);
    }
  });
});

describe('small helpers', () => {
  it('formats a date as day, month and year, and says nothing for a missing one', () => {
    expect(formatDate(new Date(2026, 10, 28, 15).getTime())).toBe('28 Nov 2026');
    expect(formatDate(new Date(2027, 0, 5).getTime())).toBe('5 Jan 2027');
    for (const bad of [0, -1, NaN, undefined, null, 'x']) expect(formatDate(bad)).toBe('');
  });
  it('makes initials, even for odd names', () => {
    expect(initials('Jamie')).toBe('JA');
    expect(initials('x')).toBe('X');
    expect(initials('')).toBe('?');
    expect(initials(undefined)).toBe('?');
  });
  it('a person always gets the same colour', () => {
    expect(colorFor('u-alice')).toBe(colorFor('u-alice'));
    expect(colorFor('u-alice')).toMatch(/^#[0-9A-F]{6}$/);
    const colours = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(colorFor));
    expect(colours.size).toBeGreaterThan(1);
  });
});
