/**
 * Cabbage patch terrain. Grass beside three or more big cabbages slowly turns to patch; patch with no cabbage
 * around slowly reverts to grass. The grid is covered once a day by visiting every DAY_TICKS-th cell each tick,
 * so the cost is a few cells a tick plus one pass over the cabbages. Deterministic: only the world RNG.
 */
import { CELL, COLS, ROWS } from '../core/config';
import { chance } from '../core/rng';
import { TERRAIN } from '../core/types';
import type { Food, World } from '../core/types';
import { cabbageRadius, cabbageSize } from './food';
import { once } from './lifecycle';

/** Ticks in a day (10 seconds at 30 ticks a second); every cell is visited once in this many ticks. */
export const DAY_TICKS = 300;
/** A cabbage must be at least this size to count towards a new patch. */
export const PATCH_BIG = 1.5;
/** How many big cabbages grass needs, and how close their rims must reach to the cell centre (3 cells). */
export const PATCH_NEED = 3;
export const PATCH_NEAR = 3 * CELL;
/** Patch with no cabbage (any size) within this reach of its centre (5 cells) may revert. */
export const PATCH_FAR = 5 * CELL;
/** Chance per visit (about once a day) that eligible grass turns to patch, and that unsupported patch reverts. */
export const PATCH_SPREAD_CHANCE = 0.25;
export const PATCH_REVERT = 0.15;
/** Temperature stress on patch is multiplied by this (40% less). */
export const PATCH_STRESS = 0.6;

const GRASS = TERRAIN.indexOf('grass');
const PATCH = TERRAIN.indexOf('patch');

export function updatePatch(world: World): void {
  const cells = world.terrain.cells;
  const total = COLS * ROWS;
  const phase = world.tick % DAY_TICKS;
  const cabbages: Food[] = [];
  for (const f of world.food) if (f.giant === 'cabbage') cabbages.push(f);
  for (let i = phase; i < total; i += DAY_TICKS) {
    const kind = cells[i];
    if (kind !== GRASS && kind !== PATCH) continue;
    const x = ((i % COLS) + 0.5) * CELL, y = (Math.floor(i / COLS) + 0.5) * CELL;
    if (kind === GRASS) {
      let big = 0;
      for (const f of cabbages) {
        if (cabbageSize(f.age) < PATCH_BIG) continue;
        if (Math.hypot(f.x - x, f.y - y) - cabbageRadius(f) <= PATCH_NEAR && ++big >= PATCH_NEED) break;
      }
      if (big >= PATCH_NEED && chance(world, PATCH_SPREAD_CHANCE)) {
        cells[i] = PATCH;
        once(world, 'patch:first', { kind: 'patch', detail: 'formed' });
      }
    } else {
      let near = false;
      for (const f of cabbages) {
        if (Math.hypot(f.x - x, f.y - y) - cabbageRadius(f) <= PATCH_FAR) { near = true; break; }
      }
      if (!near && chance(world, PATCH_REVERT)) cells[i] = GRASS;
    }
  }
}
