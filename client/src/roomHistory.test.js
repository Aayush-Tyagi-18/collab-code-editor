import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadRecentRooms,
  saveRecentRoom,
  removeRecentRoom,
  clearRecentRooms,
  timeAgo
} from './roomHistory.js';

const names = () => loadRecentRooms().map((r) => r.room);

beforeEach(() => {
  localStorage.clear();
});

describe('recent rooms storage', () => {
  it('starts empty', () => {
    expect(loadRecentRooms()).toEqual([]);
  });

  it('keeps the most recently saved room first', () => {
    saveRecentRoom('aaa');
    saveRecentRoom('bbb');
    expect(names()).toEqual(['bbb', 'aaa']);
  });

  it('moves a re-saved room to the front instead of duplicating it', () => {
    saveRecentRoom('aaa');
    saveRecentRoom('bbb');
    saveRecentRoom('aaa');
    expect(names()).toEqual(['aaa', 'bbb']);
  });

  it('caps the list at 5, dropping the oldest', () => {
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'].forEach(saveRecentRoom);
    expect(names()).toEqual(['g', 'f', 'e', 'd', 'c']);
  });

  it('removes one room without touching the others', () => {
    ['aaa', 'bbb', 'ccc'].forEach(saveRecentRoom);
    expect(removeRecentRoom('bbb').map((r) => r.room)).toEqual(['ccc', 'aaa']);
    expect(names()).toEqual(['ccc', 'aaa']); // and it was actually persisted
  });

  it('removing a room that is not there changes nothing', () => {
    saveRecentRoom('aaa');
    removeRecentRoom('nope');
    expect(names()).toEqual(['aaa']);
  });

  it('clears everything', () => {
    saveRecentRoom('aaa');
    clearRecentRooms();
    expect(loadRecentRooms()).toEqual([]);
  });

  it('survives corrupted storage instead of throwing', () => {
    localStorage.setItem('collab-recent-rooms-v2', '{not valid json');
    expect(loadRecentRooms()).toEqual([]);
  });
});

describe('timeAgo', () => {
  const ago = (ms) => Date.now() - ms;
  it('says "just now" under a minute', () => expect(timeAgo(ago(30 * 1000))).toBe('just now'));
  it('reports minutes', () => expect(timeAgo(ago(5 * 60000 + 500))).toBe('5m ago'));
  it('reports hours', () => expect(timeAgo(ago(3 * 3600000 + 500))).toBe('3h ago'));
  it('reports days', () => expect(timeAgo(ago(2 * 86400000 + 500))).toBe('2d ago'));
  it('never goes negative for a timestamp slightly in the future', () => {
    expect(timeAgo(Date.now() + 5000)).toBe('just now');
  });
});
