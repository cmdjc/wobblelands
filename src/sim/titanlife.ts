/** A titan's long life: it grows as it ages, and a grown, well-kept, crewed titan rarely has a baby. */
import type { Creature, World } from '../core/types';
import { FORM_CAP, TITAN_MIN_SIZE, titanSizeAt, growthFactor, pinGenome } from './forms';
import { addCreature, inherit, lifespanTicks, maxEnergy, radiusOf } from './lifecycle';
import { noteBaby, notePeak } from './legacy';
import { isBlocked } from './terrain';

/** Size, energy and health are recomputed this often (ticks, staggered by id). */
export const GROW_INTERVAL = 50;
/** A titan is checked for a baby this often (a multiple of GROW_INTERVAL). */
export const BREED_CHECK = 150;
/** Conditions for a baby (all must hold). */
export const BREED_SIZE = 6;
export const BREED_AGE = 0.3;   // share of its lifespan
export const BREED_SHARE = 0.8; // energy and health
export const BREED_CREW = 5;
/** Ticks between one baby and the next. */
export const BREED_GAP = 6000;
/** Share of its maximum energy a birth costs the parent. */
export const BREED_COST = 0.3;

/** Gives a titan the size its age calls for, keeping its energy share. */
function grow(world: World, c: Creature): void {
  if (c.grandfather) return; // its size is its own business: see grandfather.ts
  const span = lifespanTicks(c);
  // Old saves and freshly made titans: the base size is whatever would give today's size.
  c.baseSize ??= c.genome.size / growthFactor(c.age, span);
  const size = titanSizeAt(c.baseSize, c.age, span);
  if (size === c.genome.size) return;
  const share = c.energy / maxEnergy(c.genome);
  c.genome = pinGenome('titan', { ...c.genome, size });
  notePeak(world, c);
  c.energy = Math.min(share * maxEnergy(c.genome), maxEnergy(c.genome));
}

/** A free spot just beside the titan's rim for a newborn, or null. */
function beside(world: World, c: Creature): { x: number; y: number } | null {
  const gap = radiusOf(c.genome) + 9 * TITAN_MIN_SIZE + 8;
  for (const side of [1, -1]) {
    const a = c.heading + side * Math.PI / 2;
    const x = c.x + Math.cos(a) * gap, y = c.y + Math.sin(a) * gap;
    if (!isBlocked(world.terrain, x, y)) return { x, y };
  }
  return null;
}

function ready(world: World, c: Creature, titanCount: number): boolean {
  if (titanCount >= FORM_CAP.titan || c.genome.size < BREED_SIZE) return false;
  if (c.age < BREED_AGE * lifespanTicks(c) || c.age - (c.lastBirth ?? 0) < BREED_GAP) return false;
  const max = maxEnergy(c.genome);
  if (c.energy < BREED_SHARE * max || c.health < BREED_SHARE || world.creatures.length >= world.settings.maxCreatures) return false;
  let crew = 0;
  for (const o of world.creatures) if (o.rideOn === c.id && o.health > 0) crew++;
  return crew >= BREED_CREW;
}

function haveBaby(world: World, c: Creature): void {
  const spot = beside(world, c);
  if (!spot) return;
  const child = inherit(world, c.genome, c.brain);
  const mother = c.name.replace(/^Little /, '');
  addCreature(world, {
    ...spot, genome: { ...child.genome, size: TITAN_MIN_SIZE }, brain: child.brain, parents: [c], form: 'titan',
    name: `Little ${mother}`,
  });
  c.energy -= BREED_COST * maxEnergy(c.genome);
  c.lastBirth = c.age;
  noteBaby(world, c.id);
  c.mood = 'love';
}

/** Growing with age and, rarely, babies. Cheap: touches titans only, and only on their staggered ticks. */
export function updateTitanLife(world: World): void {
  let count = 0;
  for (const c of world.creatures) if (c.form === 'titan' && c.health > 0) count++;
  if (count === 0) return;
  for (const c of world.creatures) {
    if (c.form !== 'titan' || c.health <= 0 || (world.tick + c.id) % GROW_INTERVAL !== 0) continue;
    grow(world, c);
    if ((world.tick + c.id) % BREED_CHECK === 0 && ready(world, c, count)) {
      haveBaby(world, c);
      count++;
    }
  }
}
