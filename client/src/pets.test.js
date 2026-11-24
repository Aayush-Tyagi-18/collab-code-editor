import { describe, it, expect, beforeEach } from 'vitest';
import { PETS, PET_CHOICES, PALETTE, GRID, DEFAULT_PET, loadPet, savePet } from './pets.js';

beforeEach(() => localStorage.clear());

describe('pet drawings', () => {
  const MOODS = ['idle', 'happy', 'worried'];
  const shapesOf = (p) => [
    ...p.body,
    ...p.tail,
    ...MOODS.flatMap((m) => [...p.face[m].eyes, ...p.face[m].mouth, ...p.face[m].extra])
  ];

  it('every pet has a name, a line for each mood, and a face for every mood', () => {
    for (const p of Object.values(PETS)) {
      expect(p.name.length, p.id).toBeGreaterThan(0);
      expect(p.says.happy && p.says.worried, p.id).toBeTruthy();
      for (const m of MOODS) {
        expect(p.face[m], `${p.id} ${m}`).toBeDefined();
        expect(p.face[m].eyes.length, `${p.id} ${m} eyes`).toBeGreaterThan(0);
        expect(p.face[m].mouth.length, `${p.id} ${m} mouth`).toBeGreaterThan(0);
      }
    }
  });

  it('every shape stays on the grid and uses a colour that exists', () => {
    for (const p of Object.values(PETS)) {
      for (const [x, y, w, h, c] of shapesOf(p)) {
        expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= GRID && y + h <= GRID, `${p.id} ${[x, y, w, h]}`).toBe(true);
        expect(PALETTE[c], `${p.id} colour ${c}`).toBeDefined();
      }
    }
  });

  it('a worried pet is not drawn the same as a happy or an idle one', () => {
    for (const p of Object.values(PETS)) {
      const key = (m) => JSON.stringify(p.face[m]);
      expect(new Set(MOODS.map(key)).size, p.id).toBe(3);
    }
  });

  it('the picker offers every pet plus "No pet", and Shiro is the default', () => {
    expect(PET_CHOICES.map((c) => c.id)).toEqual(['shiro', 'mew', 'toad', 'none']);
    for (const c of PET_CHOICES) if (c.id !== 'none') expect(PETS[c.id]).toBeDefined();
    expect(DEFAULT_PET).toBe('shiro');
  });
});

describe('remembering the choice', () => {
  it('is Shiro for someone who has never picked', () => {
    expect(loadPet()).toBe('shiro');
  });
  it('remembers any pet, and "none"', () => {
    for (const id of ['mew', 'toad', 'none', 'shiro']) {
      savePet(id);
      expect(loadPet()).toBe(id);
    }
  });
  it('ignores a value that is not a pet, in storage or when saving', () => {
    localStorage.setItem('collab-pet', 'dragon');
    expect(loadPet()).toBe('shiro');
    savePet('toad');
    savePet('dragon');
    expect(loadPet()).toBe('toad');
  });
});
