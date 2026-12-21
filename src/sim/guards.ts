/**
 * Cabbage guards: tiny armoured bugs that hatch from big cabbages, live on them and bite whoever overgrazes.
 * Thorny outer leaves prick the same eaters. Both grow with the cabbage: baby cabbages have neither.
 * Titans are friends (nothing bites or pricks them), and builders and magpies are left alone.
 * Like builders and magpies, a guard's rules are fixed instincts laid over its brain. Deterministic.
 */
import { BRAIN_OUTPUTS } from '../core/types';
import type { Creature, Food, World } from '../core/types';
import { clamp, rand } from '../core/rng';
import { cabbageCap, cabbageRadius, cabbageSize } from './food';
import { MOTHER_GUARDS, MOTHER_THORN_MULT } from './mother';
import { nearest, steer } from './forms';
import { addGuards, maxEnergy, once } from './lifecycle';
import type { SpatialHash } from './spatial';
import { isBlocked } from './terrain';

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;

/** A cabbage keeps guards from this size up. */
export const GUARD_MIN_SIZE = 1.5;
/** A cabbage with enough energy hatches one guard this often, while it has fewer than its quota. */
export const GUARD_HATCH = 150;
/** And only while it holds at least this share of its energy cap. */
export const GUARD_HATCH_ENERGY = 0.3;
/** Health a guard's bite takes from a blob, at a cabbage of size GUARD_MIN_SIZE; it doubles by size 3. */
export const GUARD_BITE = 0.25;
/** Blobs this close to a cabbage's edge are in its zone; guards go this far past the edge at most. */
export const GUARD_ZONE = 25;
export const GUARD_LEASH = 60;
/** A guard whose cabbage is gone lasts this many ticks; one dropped with no cabbage at all, this many. */
export const GUARD_ORPHAN = 60;
export const GUARD_STRAY = 120;
/** Energy a guard gets each tick it stands on its cabbage, more than it spends on living. */
export const GUARD_FEED = 0.1;
/** Health a prickly leaf takes per tick of eating at size 3 (less on smaller cabbages, none at size 1). */
export const THORN_DAMAGE = 0.03;
/** Blobs below this health stop eating a thorny cabbage and back away. */
export const WEAK_HEALTH = 0.4;
/** The brain's eat output counts as wanting to eat above this (as in actions.ts). */
const EAT_ABOVE = -0.5;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** How many guards a cabbage of this size keeps: 1 at size 1.5, 4 at size 3. */
export const guardCount = (size: number, mother = false) =>
  mother ? MOTHER_GUARDS : size < GUARD_MIN_SIZE ? 0 : Math.min(4, Math.floor((size - 1) * 2));

/** Health one guard bite takes, scaled up by the size of its cabbage. */
export const guardBite = (size: number) => GUARD_BITE * clamp(size / GUARD_MIN_SIZE, 1, 2);

/** Health a thorny leaf takes from an eater per tick of eating. */
export const thornDamage = (size: number, mother = false) =>
  THORN_DAMAGE * Math.max(0, Math.min(size, 3) - 1) / 2 * (mother ? MOTHER_THORN_MULT : 1);

/** Whether thorns prick c: ordinary creatures, brutes and darts. Titans (friends), guards, builders and magpies are spared. */
export const isThorned = (c: Creature) => c.form === 'blob' || c.form === 'brute' || c.form === 'dart';

/** The health a guard of this home bites off: the bigger its cabbage, the harder. */
export function biteOf(world: World, c: Creature): number {
  const home = c.home === undefined ? undefined : world.food.find((f) => f.id === c.home);
  return guardBite(home ? cabbageSize(home.age, home.mother) : GUARD_MIN_SIZE);
}

/** Hatches a guard from each big, well-fed cabbage whose turn has come and which has room for another. */
export function hatchGuards(world: World): void {
  let counts: Map<number, number> | null = null;
  let total = 0;
  for (const f of world.food) {
    if (f.giant !== 'cabbage' || f.energy <= 0 || (world.tick + f.id) % GUARD_HATCH !== 0) continue;
    const size = cabbageSize(f.age, f.mother);
    if (size < GUARD_MIN_SIZE || f.energy < GUARD_HATCH_ENERGY * cabbageCap(size, f.mother)) continue;
    if (!counts) {
      counts = new Map();
      for (const c of world.creatures) {
        if (c.form !== 'guard') continue;
        total++;
        if (c.home !== undefined) counts.set(c.home, (counts.get(c.home) ?? 0) + 1);
      }
    }
    if ((counts.get(f.id) ?? 0) >= guardCount(size, f.mother)) continue;
    const a = rand(world) * Math.PI * 2;
    const r = cabbageRadius(f) * 0.9;
    let x = f.x + Math.cos(a) * r, y = f.y + Math.sin(a) * r;
    if (isBlocked(world.terrain, x, y)) [x, y] = [f.x, f.y];
    const [born] = addGuards(world, x, y, 1, f.id);
    if (!born) continue; // at the guard cap or the creature cap
    counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
    total++;
    once(world, `guard:hatch:${f.id}`, { kind: 'guard', detail: 'hatched', actor: born.name, actorId: born.id, speciesId: born.speciesId });
  }
}

/** Overrides this tick's outputs for a guard. `home` is its cabbage, absent when it has been eaten away. */
export function guardInstincts(c: Creature, home: Food | undefined, creatures: SpatialHash<Creature>): void {
  const out = c.outputs;
  out[OUT.eat] = -1;
  out[OUT.attack] = -1;
  if (!home) {
    // Nothing to live on: it fades away. c.work counts the ticks.
    c.work = (c.work ?? 0) + 1;
    if (c.work >= (c.home === undefined ? GUARD_STRAY : GUARD_ORPHAN)) c.energy = 0;
    out[OUT.thrust] = -1;
    return;
  }
  const r = cabbageRadius(home);
  const d = dist(c, home);
  if (d <= r + GUARD_ZONE) c.energy = Math.min(maxEnergy(c.genome), c.energy + GUARD_FEED);
  if (d > r + GUARD_LEASH) {
    steer(c, home.x, home.y);
    return;
  }
  const prey = nearest(c, creatures.query(home.x, home.y, r + GUARD_ZONE + 20)
    .filter((o) => o.form === 'blob' && o.health > 0 && o.rideOn == null && dist(o, home) <= r + GUARD_ZONE));
  if (prey) {
    steer(c, prey.x, prey.y);
    out[OUT.attack] = 1;
    return;
  }
  if (d > r + GUARD_ZONE) {
    steer(c, home.x, home.y);
    return;
  }
  // On watch: stroll round the cabbage's rim after a point that drifts slowly round it, in one direction per guard.
  const phase = (c.id % 2 ? 1 : -1) * c.age * 0.004 + c.id;
  const rim = r + GUARD_ZONE * 0.5;
  const px = home.x + Math.cos(phase) * rim, py = home.y + Math.sin(phase) * rim;
  steer(c, px, py);
  out[OUT.thrust] = dist(c, { x: px, y: py }) < 10 ? -1 : -0.4;
}

/** A badly hurt blob at a thorny cabbage that is trying to eat it thinks better of it and backs away. */
export function weakBlobsBackAway(c: Creature, nearFood: Food[]): void {
  if (c.form !== 'blob' || c.health >= WEAK_HEALTH || c.outputs[OUT.eat] <= EAT_ABOVE) return;
  for (const f of nearFood) {
    if (f.giant !== 'cabbage' || f.energy <= 0 || cabbageSize(f.age, f.mother) <= 1) continue;
    if (dist(c, f) - cabbageRadius(f) > GUARD_ZONE) continue;
    c.outputs[OUT.eat] = -1;
    steer(c, f.x, f.y, true);
    return;
  }
}
