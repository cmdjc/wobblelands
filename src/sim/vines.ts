/**
 * Vines: a mature, well-fed cabbage sends out runners. Each creeps along the ground for about half a day and, at its
 * tip, a baby cabbage sprouts. The vine stays on its parent as decoration until the parent is gone.
 * One pass over the cabbages per tick; placing a vine or a sprout scans the cabbages again but that is rare. Deterministic.
 */
import { WORLD_H, WORLD_W } from '../core/config';
import { rand, randRange } from '../core/rng';
import type { Food, Vine, World } from '../core/types';
import { MAX_CABBAGES, addGiant, cabbageCap, cabbageRadius, cabbageSize, GROW_TICKS } from './food';
import {
  MOTHER_VINE_GAP, MOTHER_VINE_MAX, MOTHER_VINE_MAX_LENGTH, MOTHER_VINE_MIN_LENGTH,
} from './mother';
import { once } from './lifecycle';
import { terrainAt } from './terrain';

export const VINE_MAX = 3;
/** A cabbage that can grow vines grows another this often (about a day), staggered by id. */
export const VINE_GAP = 300;
/** Only a cabbage this far through its growth, holding this share of its energy cap. */
export const VINE_AGE = 0.6;
export const VINE_ENERGY = 0.7;
/** Vine length from the rim to the tip, chosen once. */
export const VINE_MIN_LENGTH = 200;
export const VINE_MAX_LENGTH = 400;
/** Ticks a vine takes to creep out (about half a day). */
export const VINE_GROW_TICKS = 150;
/** No vine tip within this many units of another cabbage's edge. */
export const VINE_CLEAR = 60;
/** A new vine keeps at least this angle (radians) from its cabbage's other vines. */
export const VINE_SPREAD = 1;
const TRIES = 5;
/** A mother's vines may sit closer together (six fit round her). */
const MOTHER_VINE_SPREAD = 0.6;
/** A mother has her own, more generous limits. */
const MOTHER_VINE_ENERGY = 0.3;
export const vineMax = (f: Food) => (f.mother ? MOTHER_VINE_MAX : VINE_MAX);

/** Where the vine's tip is (or will be): the cabbage's rim plus the vine's length, along its angle. */
export function vineTip(f: Food, v: Vine, reach = v.length): { x: number; y: number } {
  const d = cabbageRadius(f) + reach;
  return { x: f.x + Math.cos(v.angle) * d, y: f.y + Math.sin(v.angle) * d };
}

/** Whether a baby could sit here: on land, in the world and clear of every other cabbage's edge. */
export function roomAt(world: World, parent: Food | null, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return false;
  const t = terrainAt(world.terrain, x, y);
  if (t === 'water' || t === 'rock') return false;
  for (const g of world.food) {
    if (g.giant !== 'cabbage' || g === parent) continue;
    if (Math.hypot(g.x - x, g.y - y) - cabbageRadius(g) < VINE_CLEAR) return false;
  }
  return true;
}

const gap = (a: number, b: number) => {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
};

/** A baby cabbage at (x, y), if there is room and the cabbage cap allows; parent is the cabbage it sprouted from, if any. */
export function sproutBaby(world: World, x: number, y: number, parent: Food | null = null): Food | null {
  if (!roomAt(world, parent, x, y) || !addGiant(world, 'cabbage', x, y)) return null;
  const baby = world.food[world.food.length - 1];
  if (parent) baby.parent = parent.id;
  return baby;
}

/** Starts one vine on f if it has room for another and a good direction turns up. */
export function startVine(world: World, f: Food): boolean {
  const vines = f.vines ?? [];
  if (vines.length >= vineMax(f)) return false;
  const length = f.mother ? randRange(world, MOTHER_VINE_MIN_LENGTH, MOTHER_VINE_MAX_LENGTH) : randRange(world, VINE_MIN_LENGTH, VINE_MAX_LENGTH);
  for (let i = 0; i < TRIES; i++) {
    const angle = rand(world) * Math.PI * 2;
    if (vines.some((v) => gap(v.angle, angle) < (f.mother ? MOTHER_VINE_SPREAD : VINE_SPREAD))) continue;
    const vine: Vine = { angle, length, grown: 0, sprouted: false };
    const tip = vineTip(f, vine);
    if (!roomAt(world, f, tip.x, tip.y)) continue;
    (f.vines ??= []).push(vine);
    return true;
  }
  return false;
}

/** Starts up to n vines, keeping the cabbage's vine limit (3, or 6 for a mother). */
export function startVines(world: World, f: Food, n: number): void {
  for (let i = 0; i < n; i++) startVine(world, f);
}

/** Whether f is grown and fed enough to send out vines. */
const canVine = (f: Food) => {
  const size = cabbageSize(f.age, f.mother);
  return f.age >= VINE_AGE * GROW_TICKS && f.energy >= (f.mother ? MOTHER_VINE_ENERGY : VINE_ENERGY) * cabbageCap(size, f.mother);
};

/** One tick: vines creep, tips sprout babies, and mature cabbages whose turn has come start another vine. */
export function growVines(world: World): void {
  let cabbages = 0;
  for (const f of world.food) if (f.giant === 'cabbage') cabbages++;
  // Babies are appended; this pass only visits the cabbages that existed when it began.
  const n = world.food.length;
  for (let i = 0; i < n; i++) {
    const f = world.food[i];
    if (f.giant !== 'cabbage') continue;
    const vines = f.vines;
    if (vines) {
      for (const v of vines) {
        if (v.sprouted) continue;
        v.grown = Math.min(v.length, v.grown + v.length / VINE_GROW_TICKS);
        if (v.grown < v.length) continue;
        v.sprouted = true;
        if (cabbages >= MAX_CABBAGES) continue;
        const tip = vineTip(f, v);
        if (!sproutBaby(world, tip.x, tip.y, f)) continue;
        cabbages++;
        once(world, 'vine:first', { kind: 'vine', detail: 'sprouted' });
      }
    }
    if ((world.tick + f.id) % (f.mother ? MOTHER_VINE_GAP : VINE_GAP) === 0 && cabbages < MAX_CABBAGES && (vines?.length ?? 0) < vineMax(f) && canVine(f)) {
      startVine(world, f);
    }
  }
}
