// The tiny pets that live in the output panel. Each one is drawn from a handful
// of rectangles on a 16 x 16 pixel grid (see PetSprite.jsx), so there are no image
// files: a pet is just data. To add one, add an entry to PETS and to PET_CHOICES.
//
// A shape is [x, y, width, height, colour]. `body` and `tail` are always drawn;
// `face` holds the eyes, mouth and extras for each mood.

export const PALETTE = {
  w: '#FFFFFF', // white
  g: '#D9E0EC', // light grey
  k: '#2A2238', // eyes and mouths
  p: '#FF8FB1', // pink
  b: '#7FC8FF', // sweat drop
  r: '#FF6B5B', // collar
  o: '#FFB066', // orange fur
  d: '#E58A3A', // darker orange
  G: '#6FD38A', // toad green
  n: '#43A767', // darker green spots
  l: '#CDF2BE' // light green belly
};
export const OUTLINE = '#4A3F68';
export const GRID = 16;

const arcEyes = [
  [3, 5, 1, 1, 'k'], [4, 4, 1, 1, 'k'], [5, 5, 1, 1, 'k'],
  [10, 5, 1, 1, 'k'], [11, 4, 1, 1, 'k'], [12, 5, 1, 1, 'k']
];
const dogEyes = [[4, 4, 1, 2, 'k'], [11, 4, 1, 2, 'k']];
const drop = (x, y) => [[x, y, 1, 2, 'b']];

export const PETS = {
  shiro: {
    id: 'shiro',
    name: 'Shiro',
    says: { happy: 'Woof!', worried: 'Uh oh…' },
    body: [
      [2, 3, 12, 6, 'w'], // head
      [4, 9, 8, 5, 'w'], // body
      [3, 1, 3, 3, 'w'], [10, 1, 3, 3, 'w'], // ears
      [4, 2, 1, 2, 'g'], [11, 2, 1, 2, 'g'], // inner ears
      [4, 13, 3, 3, 'w'], [9, 13, 3, 3, 'w'], // paws
      [5, 9, 6, 1, 'r'], // collar
      [5, 6, 6, 3, 'g'], // muzzle
      [7, 6, 2, 1, 'k'] // nose
    ],
    tail: [[12, 10, 3, 2, 'w'], [14, 8, 1, 2, 'w']],
    face: {
      idle: { eyes: dogEyes, mouth: [[6, 7, 1, 1, 'k'], [7, 8, 2, 1, 'k'], [9, 7, 1, 1, 'k']], extra: [] },
      happy: { eyes: arcEyes, mouth: [[6, 7, 4, 2, 'k'], [7, 8, 2, 1, 'p']], extra: [] },
      worried: { eyes: dogEyes, mouth: [[6, 8, 1, 1, 'k'], [7, 7, 2, 1, 'k'], [9, 8, 1, 1, 'k']], extra: drop(14, 3) }
    }
  },

  mew: {
    id: 'mew',
    name: 'Mew',
    says: { happy: 'Meow!', worried: 'Uh oh…' },
    body: [
      [2, 3, 12, 6, 'o'], // head
      [4, 9, 8, 5, 'o'], // body
      [6, 10, 4, 3, 'w'], // belly
      [3, 2, 3, 2, 'o'], [3, 1, 1, 1, 'o'], [10, 2, 3, 2, 'o'], [12, 1, 1, 1, 'o'], // ears
      [4, 3, 1, 1, 'p'], [11, 3, 1, 1, 'p'], // inner ears
      [6, 3, 1, 2, 'd'], [7, 3, 2, 1, 'd'], [9, 3, 1, 2, 'd'], // forehead stripes
      [4, 13, 3, 3, 'w'], [9, 13, 3, 3, 'w'], // white socks
      [6, 6, 4, 2, 'w'], // muzzle
      [7, 6, 2, 1, 'p'], // nose
      [0, 6, 2, 1, 'g'], [0, 8, 2, 1, 'g'], [14, 6, 2, 1, 'g'], [14, 8, 2, 1, 'g'] // whiskers
    ],
    tail: [[12, 10, 3, 2, 'o'], [14, 6, 1, 4, 'o'], [14, 8, 1, 1, 'd']],
    face: {
      idle: { eyes: dogEyes, mouth: [[7, 7, 1, 1, 'k'], [8, 7, 1, 1, 'k']], extra: [] },
      happy: { eyes: arcEyes, mouth: [[7, 7, 2, 2, 'k'], [7, 8, 2, 1, 'p']], extra: [] },
      worried: { eyes: dogEyes, mouth: [[6, 8, 1, 1, 'k'], [7, 7, 2, 1, 'k'], [9, 8, 1, 1, 'k']], extra: drop(14, 3) }
    }
  },

  toad: {
    id: 'toad',
    name: 'Toad',
    says: { happy: 'Ribbit!', worried: 'Uh oh…' },
    body: [
      [1, 13, 4, 3, 'G'], [11, 13, 4, 3, 'G'], // feet
      [2, 7, 12, 7, 'G'], // body
      [3, 3, 4, 4, 'G'], [9, 3, 4, 4, 'G'], // eye bumps
      [5, 10, 6, 4, 'l'], // belly
      [4, 4, 2, 2, 'w'], [10, 4, 2, 2, 'w'], // eye whites
      [3, 9, 1, 1, 'n'], [12, 10, 1, 1, 'n'], [6, 8, 1, 1, 'n'], [9, 8, 1, 1, 'n'] // spots
    ],
    tail: [],
    face: {
      idle: {
        eyes: [[5, 5, 1, 1, 'k'], [10, 5, 1, 1, 'k']],
        mouth: [[3, 8, 1, 1, 'k'], [4, 9, 8, 1, 'k'], [12, 8, 1, 1, 'k']],
        extra: []
      },
      happy: {
        eyes: [
          [4, 4, 2, 2, 'G'], [10, 4, 2, 2, 'G'], // hide the whites, then draw happy arcs
          [4, 5, 1, 1, 'k'], [5, 4, 1, 1, 'k'], [6, 5, 1, 1, 'k'],
          [9, 5, 1, 1, 'k'], [10, 4, 1, 1, 'k'], [11, 5, 1, 1, 'k']
        ],
        mouth: [[4, 9, 8, 2, 'k'], [6, 10, 4, 1, 'p']],
        extra: []
      },
      worried: {
        eyes: [[5, 5, 1, 1, 'k'], [10, 5, 1, 1, 'k']],
        mouth: [
          [4, 10, 1, 1, 'k'], [5, 9, 1, 1, 'k'], [6, 10, 1, 1, 'k'], [7, 9, 1, 1, 'k'],
          [8, 10, 1, 1, 'k'], [9, 9, 1, 1, 'k'], [10, 10, 1, 1, 'k'], [11, 9, 1, 1, 'k']
        ],
        extra: drop(13, 3)
      }
    }
  }
};

export const DEFAULT_PET = 'shiro';

// What the picker offers, in order.
export const PET_CHOICES = [
  { id: 'shiro', label: 'Shiro', blurb: 'A white pixel dog' },
  { id: 'mew', label: 'Mew', blurb: 'A pixel cat' },
  { id: 'toad', label: 'Toad', blurb: 'Jumps when your code works' },
  { id: 'none', label: 'No pet', blurb: 'Keep the panel plain' }
];

const KEY = 'collab-pet';
const isValid = (id) => id === 'none' || Boolean(PETS[id]);

// The saved choice, or Shiro for someone who has never picked.
export function loadPet() {
  try {
    const saved = localStorage.getItem(KEY);
    return saved && isValid(saved) ? saved : DEFAULT_PET;
  } catch {
    return DEFAULT_PET;
  }
}

export function savePet(id) {
  if (!isValid(id)) return;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* storage unavailable: the choice just won't be remembered */
  }
}
