/**
 * Titan grime. Mud, moss and barnacles build up on a titan's hide with age, faster in a swamp, on a shore or in the rain;
 * magpies over its back add droppings; and once it is dirty enough parasites and ticks move in (a second value, pests).
 * A titan that has been dirty and is clean again regenerates a little faster and carries no parasites; a dirty one with many pests loses a little energy
 * and health. Cleaners (see cleaners.ts) scrub both away. Both values run 0..1 and are optional on a creature (absent: 0).
 * Pure and deterministic: no random draw. Runs every GRIME_STEP ticks, over titans only.
 */
import type { Creature, World } from '../core/types';
import { TITAN_HALF_LEN, TITAN_HALF_WID } from './titanbody';
import { clamp } from '../core/rng';
import { once, maxEnergy, radiusOf } from './lifecycle';
import { terrainAt } from './terrain';

export const GRIME_STEP = 10;
/** Grime a titan gathers per tick in the dry (a full coat takes about 12000 ticks). */
export const GRIME_GROW = 0.00008;
/** Multiples of that on swamp or water ground and under a rain effect (the largest applies). */
export const WET_SWAMP = 3;
export const WET_SHORE = 2;
export const WET_RAIN = 3;
/** Grime a magpie's dropping adds. */
export const DROPPING = 0.02;
/** Below this grime a titan counts as clean: it regenerates and sheds pests. Above PESTS_FROM, pests move in. */
export const CLEAN_LEVEL = 0.15;
export const PESTS_FROM = 0.2;
export const PEST_GROW = 0.00006;
export const PEST_SHED = 0.0001;
/** Pests above this drain a little; at 1 the drain is DRAIN_ENERGY of the maximum energy and DRAIN_HEALTH of health per tick. */
export const PEST_HARM = 0.3;
export const DRAIN_ENERGY = 0.00004;
export const DRAIN_HEALTH = 0.00001;
/** A titan this clean regenerates this much per tick (share of max energy, health). Health drain stops at HEALTH_FLOOR. */
export const REGEN_ENERGY = 0.00002;
export const REGEN_HEALTH = 0.00002;
export const HEALTH_FLOOR = 0.3;

export const grimeOf = (c: Creature): number => c.grime ?? 0;
export const pestsOf = (c: Creature): number => c.pests ?? 0;

/**
 * Where cleaner k works on the titan's back, as fractions of the body's half length and width (along, across): the flanks,
 * left and right in turn, spread along the body. The renderer draws its biggest patches here, so cleaners stand on them.
 */
export function cleanSpot(k: number): { fu: number; fv: number } {
  const side = k % 2 === 0 ? -1 : 1;
  const slot = Math.floor(k / 2) % 5;
  return { fu: -0.55 + 0.28 * slot, fv: side * 0.62 };
}

/** The same spot in the world, for a titan at (x, y) with this heading and body radius. */
export function cleanSpotWorld(t: Creature, k: number): { x: number; y: number } {
  const r = radiusOf(t.genome);
  const s = cleanSpot(k);
  const lx = s.fu * TITAN_HALF_LEN * r, ly = s.fv * TITAN_HALF_WID * r;
  const co = Math.cos(t.heading), si = Math.sin(t.heading);
  return { x: t.x + lx * co - ly * si, y: t.y + lx * si + ly * co };
}

/** How wet the ground is under a titan: the growth multiplier. */
function wetness(world: World, t: Creature): number {
  let m = 1;
  const ground = terrainAt(world.terrain, t.x, t.y);
  if (ground === 'swamp') m = WET_SWAMP;
  else if (ground === 'water') m = WET_SHORE;
  for (const e of world.effects) {
    if (e.kind === 'rain' && Math.hypot(e.x - t.x, e.y - t.y) <= e.radius) { m = Math.max(m, WET_RAIN); break; }
  }
  return m;
}

/** Magpies over a titan's back leave droppings (one in four of its magpies' steps), and the first makes the news. */
function droppings(world: World, titans: Creature[]): void {
  for (const m of world.creatures) {
    if (m.form !== 'magpie' || m.health <= 0 || (world.tick / GRIME_STEP + m.id) % 4 !== 0) continue;
    for (const t of titans) {
      if (Math.hypot(m.x - t.x, m.y - t.y) > radiusOf(t.genome) * TITAN_HALF_LEN * 0.9) continue;
      t.grime = clamp(grimeOf(t) + DROPPING, 0, 1);
      once(world, 'grime:droppings', { kind: 'build', detail: 'droppings', actor: m.name, actorId: m.id, speciesId: m.speciesId, target: t.name });
      break;
    }
  }
}

/** Every GRIME_STEP ticks: grime builds, pests come and go, and a clean or filthy titan feels it. */
export function updateGrime(world: World): void {
  if (world.tick % GRIME_STEP !== 0) return;
  const titans = world.creatures.filter((c) => c.form === 'titan' && c.health > 0);
  if (titans.length === 0) return;
  droppings(world, titans);
  for (const t of titans) {
    const grime = clamp(grimeOf(t) + GRIME_GROW * GRIME_STEP * wetness(world, t), 0, 1);
    let pests = pestsOf(t);
    if (grime >= PESTS_FROM) pests += PEST_GROW * GRIME_STEP * grime;
    else if (grime < CLEAN_LEVEL) pests -= PEST_SHED * GRIME_STEP;
    pests = clamp(pests, 0, 1);
    t.grime = grime;
    // (pests are first recorded once they have had a reason to come; a titan that was never dirty is left alone)
    if (t.pests !== undefined || pests > 0) t.pests = pests;
    const max = maxEnergy(t.genome);
    if (pests > PEST_HARM && grime >= CLEAN_LEVEL) {
      const load = (pests - PEST_HARM) / (1 - PEST_HARM);
      t.energy = Math.max(1, t.energy - load * DRAIN_ENERGY * max * GRIME_STEP);
      if (t.health > HEALTH_FLOOR) t.health = Math.max(HEALTH_FLOOR, t.health - load * DRAIN_HEALTH * GRIME_STEP);
      once(world, 'grime:ticks', { kind: 'build', detail: 'ticks', actor: t.name, actorId: t.id, speciesId: t.speciesId, target: t.name });
    } else if (grime < CLEAN_LEVEL && t.pests !== undefined) {
      t.energy = Math.min(max, t.energy + REGEN_ENERGY * max * GRIME_STEP);
      t.health = Math.min(1, t.health + REGEN_HEALTH * GRIME_STEP);
    }
  }
}
