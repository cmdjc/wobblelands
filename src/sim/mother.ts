/**
 * The mother cabbage: each cabbage patch may grow one huge cabbage at its heart (up to MAX_MOTHERS in the world).
 * She swells to 12x a new cabbage's width, holds a great deal of food, sends out more and longer vines, spreads the patch
 * further, keeps eight guards, and is a landmark for titans and builders. She has a name. Deterministic: world RNG only.
 */
import { CELL, COLS, ROWS } from '../core/config';
import { randInt } from '../core/rng';
import { TERRAIN } from '../core/types';
import type { Food, World } from '../core/types';
import { GROW_TICKS, clearPlantsUnder, cabbageRadius } from './food';
import { emit } from './events';

export const MAX_MOTHERS = 3;
/** The patch check runs this often (a day), at the tick every multiple of it. */
export const MOTHER_CHECK = 300;
/** A would-be mother needs this many patch cells within MOTHER_PATCH_CELLS cells of her. */
export const MOTHER_PATCH_NEED = 5;
export const MOTHER_PATCH_CELLS = 5;
/** No natural mother within this of another. */
export const MOTHER_SPACING = 800;
/** Vines: more of them, longer, and more often. */
export const MOTHER_VINE_MAX = 6;
export const MOTHER_VINE_MIN_LENGTH = 300;
export const MOTHER_VINE_MAX_LENGTH = 700;
export const MOTHER_VINE_GAP = 150;
/** Guards a mother keeps. */
export const MOTHER_GUARDS = 8;
/** Thorns on a mother hit 1.5x as hard as a size-3 cabbage's; they do not grow beyond that. */
export const MOTHER_THORN_MULT = 1.5;
/** Titans lean towards a mother within this; builders start forts near one within MOTHER_FORT_SEEK of them. */
export const MOTHER_LEAN_RANGE = 1600;
export const MOTHER_FORT_SEEK = 1200;
export const MOTHER_FORT_NEAR = 300;

export const MOTHER_NAMES = [
  'Big Gerald', 'Brenda the Brassica', 'Kevin', 'Her Majesty Cabbagina', 'Susan', 'Lord Leafington', 'Gregory',
  'Mrs. Crunch', 'Barry', 'Dame Coleslaw', 'Colin', 'Marjorie', 'Sir Brassica', 'Doris', 'The Leafy One', 'Trevor',
  'Big Sandra', 'Duchess of Sprout', 'Keith', 'Madame Kale-ish', 'Norman', 'Beryl', 'Captain Cabbage', 'Dennis',
  'Aunt Brassy', 'Mildred', 'Lady Loaf', 'Derek', 'Patricia', 'Cabbage Cabbageson',
];

export const isMother = (f: Food) => f.giant === 'cabbage' && f.mother === true;
export const mothersOf = (world: World): Food[] => world.food.filter(isMother);

/** The mother nearest to (x, y) within `range` of her rim, or null. */
export function nearestMother(world: World, x: number, y: number, range: number): Food | null {
  let best: Food | null = null;
  let bestD = range;
  for (const f of world.food) {
    if (!isMother(f) || f.energy <= 0) continue;
    const d = Math.hypot(f.x - x, f.y - y) - cabbageRadius(f);
    if (d <= bestD) [best, bestD] = [f, d];
  }
  return best;
}

const PATCH = TERRAIN.indexOf('patch');

/** The patch cells within MOTHER_PATCH_CELLS cells of (x, y): how many, and where their centre lies. */
export function patchAround(world: World, x: number, y: number): { n: number; cx: number; cy: number } {
  const cells = world.terrain.cells;
  const c0 = Math.floor(x / CELL), r0 = Math.floor(y / CELL);
  const R = MOTHER_PATCH_CELLS;
  let n = 0, sx = 0, sy = 0;
  for (let r = Math.max(0, r0 - R); r <= Math.min(ROWS - 1, r0 + R); r++) {
    for (let c = Math.max(0, c0 - R); c <= Math.min(COLS - 1, c0 + R); c++) {
      if ((c - c0) ** 2 + (r - r0) ** 2 > R * R || cells[r * COLS + c] !== PATCH) continue;
      n++;
      sx += (c + 0.5) * CELL;
      sy += (r + 0.5) * CELL;
    }
  }
  return n ? { n, cx: sx / n, cy: sy / n } : { n, cx: x, cy: y };
}

/** Makes f a mother, naming her and telling the narrator. Does nothing if she is not a cabbage or already one. */
export function promote(world: World, f: Food): boolean {
  if (f.giant !== 'cabbage' || f.mother) return false;
  f.mother = true;
  f.name = MOTHER_NAMES[randInt(world, MOTHER_NAMES.length)];
  f.age = Math.max(f.age, GROW_TICKS);
  clearPlantsUnder(world, [f]);
  emit(world, { kind: 'mother', detail: 'born', actor: f.name });
  return true;
}

/** Once a day: the best candidate (full-grown, in a patch, clear of other mothers) becomes a mother, if the world has room. */
export function updateMothers(world: World): void {
  if (world.tick % MOTHER_CHECK !== 0) return;
  const mothers = mothersOf(world);
  if (mothers.length >= MAX_MOTHERS) return;
  let best: Food | null = null;
  let bestScore = Infinity;
  for (const f of world.food) {
    if (f.giant !== 'cabbage' || f.mother || f.age < GROW_TICKS || f.energy <= 0) continue;
    if (mothers.some((m) => Math.hypot(m.x - f.x, m.y - f.y) < MOTHER_SPACING)) continue;
    const around = patchAround(world, f.x, f.y);
    if (around.n < MOTHER_PATCH_NEED) continue;
    // The oldest wins (older by a day counts as 40 units), then the one nearest the heart of the patch.
    const score = Math.hypot(f.x - around.cx, f.y - around.cy) - (f.age / MOTHER_CHECK) * 40;
    if (score < bestScore) [best, bestScore] = [f, score];
  }
  if (best) promote(world, best);
}
