import { CELL, COLS, ROWS } from '../core/config';
import type { World } from '../core/types';

/** Fraction kept per tick, and the level below which a cell snaps to 0. */
export const SCENT_KEEP = 0.99;
export const SCENT_FLOOR = 0.001;

/** Grid index for a position, or -1 outside the world. */
function cellIndex(x: number, y: number): number {
  if (!(x >= 0 && y >= 0)) return -1;
  const c = Math.floor(x / CELL), r = Math.floor(y / CELL);
  return c < COLS && r < ROWS ? r * COLS + c : -1;
}

export function depositScent(world: World, x: number, y: number, amount: number): void {
  const i = cellIndex(x, y);
  if (i >= 0) world.scent[i] = Math.min(1, Math.max(0, world.scent[i] + amount));
}

export function sampleScent(world: World, x: number, y: number): number {
  const i = cellIndex(x, y);
  return i >= 0 ? world.scent[i] : 0;
}

export function decayScent(world: World): void {
  const scent = world.scent;
  for (let i = 0; i < scent.length; i++) {
    const v = scent[i];
    if (v !== 0) scent[i] = v * SCENT_KEEP < SCENT_FLOOR ? 0 : v * SCENT_KEEP;
  }
}
