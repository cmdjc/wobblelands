/**
 * The grandfather titan: once in a long while the oldest, best-fed, best-crewed titan is crowned. It swells to size 37,
 * carries up to four forts and a crew of sixty, grows a forest on its back and sows the land as it walks.
 * Deterministic. The world's random numbers are drawn only for a titan that meets every condition (the crowning roll)
 * and by a living grandfather (the seeding), so a world without either keeps its random stream untouched.
 */
import { chance, clamp, rand } from '../core/rng';
import type { Creature, World } from '../core/types';
import { emit } from './events';
import { GRANDFATHER_SIZE, pinGenome } from './forms';
import { MAX_PLANTS, PLANT_ENERGY, addFood, cabbagesOf, insideCabbage } from './food';
import { sproutBaby } from './vines';
import { lifespanTicks, maxEnergy, radiusOf } from './lifecycle';
import { notePeak, recordOf } from './legacy';
import { terrainAt } from './terrain';
import { carriedForts } from './crew';

/** Every titan is looked at this often (ticks, staggered by id) for the crown. */
export const CHECK_INTERVAL = 300;
/** Its fed-ness is tracked this often (a divisor of CHECK_INTERVAL). */
export const TRACK_INTERVAL = 50;
/** Shares of its lifespan, riders aboard, fed time, health and the dice. */
export const MIN_AGE = 0.6;
export const MIN_RIDERS = 10;
export const FED_SHARE = 0.8;
/** The fed clock restarts only when the energy share falls below this. */
export const FED_RESET = 0.7;
export const FED_TICKS = 3000;
export const MIN_HEALTH = 0.7;
export const CROWN_CHANCE = 0.2;
/** Ticks the body takes to swell to its full size. */
export const GROWTH_TICKS = 600;
/** A grandfather's memorial and corpse. */
export const GRANDFATHER_MONUMENT_BLOCKS = 60;

export const isGrandfather = (c: Creature): boolean => !!c.grandfather;

/** The living grandfather, if any. */
export function livingGrandfather(world: World): Creature | undefined {
  return world.creatures.find((c) => c.grandfather && c.health > 0);
}

/** How many living builders ride this titan. */
function riderCount(world: World, t: Creature): number {
  let n = 0;
  for (const b of world.creatures) if (b.rideOn === t.id && b.health > 0) n++;
  return n;
}

/** Whether the titan meets every condition for the crown (the dice are rolled separately). Pure. */
export function readyToCrown(world: World, t: Creature): boolean {
  if (t.form !== 'titan' || t.health < MIN_HEALTH || t.grandfather) return false;
  if (t.age < MIN_AGE * lifespanTicks(t)) return false;
  if (t.fedSince == null || world.tick - t.fedSince < FED_TICKS) return false;
  if (livingGrandfather(world)) return false;
  if (carriedForts(world, t).length === 0) return false;
  return riderCount(world, t) >= MIN_RIDERS;
}

/** The grandfather's size at a tick: the size it had when crowned, swelling smoothly to GRANDFATHER_SIZE. */
export function grandfatherSizeAt(c: Creature, tick: number): number {
  const from = c.crownSize ?? c.genome.size;
  const k = clamp((tick - (c.crownedAt ?? tick)) / GROWTH_TICKS, 0, 1);
  return from + (GRANDFATHER_SIZE - from) * k * k * (3 - 2 * k);
}

/** Gives the grandfather the size it should have now, keeping its energy share. */
export function growGrandfather(world: World, c: Creature): void {
  const size = grandfatherSizeAt(c, world.tick);
  if (size === c.genome.size) return;
  const share = c.energy / maxEnergy(c.genome);
  c.genome = pinGenome('titan', { ...c.genome, size }, GRANDFATHER_SIZE);
  notePeak(world, c);
  c.energy = Math.min(share * maxEnergy(c.genome), maxEnergy(c.genome));
}

/** Crowns a titan: the flag, the title, the record and the announcement. Its size then grows over GROWTH_TICKS. */
export function crown(world: World, c: Creature): void {
  c.grandfather = true;
  c.crownedAt = world.tick;
  c.crownSize = c.genome.size;
  c.name = `Grandfather ${c.name.replace(/^Little /, '')}`;
  const entry = world.lineage[c.id];
  if (entry) entry.name = c.name;
  const rec = recordOf(world, c.id);
  if (rec) {
    rec.name = c.name;
    rec.grandfather = true;
  }
  emit(world, { kind: 'build', detail: 'grandfather', actor: c.name, actorId: c.id, speciesId: c.speciesId, value: world.tick });
}

/** Tracks how long each titan has been well fed: starts at FED_SHARE, restarts only below FED_RESET. */
function track(world: World, c: Creature): void {
  const share = c.energy / maxEnergy(c.genome);
  if (share >= FED_SHARE) {
    if (c.fedSince == null) c.fedSince = world.tick;
  } else if (share < FED_RESET) c.fedSince = null;
}

/** A grandfather seeds the land this often, while it walks. */
export const SEED_INTERVAL = 150;
/** It must be walking faster than this to seed. */
export const SEED_SPEED = 0.04;
/** Shares of a seeding that drop plants, then a baby cabbage; the rest drops nothing. */
export const SEED_PLANTS = 0.7;
export const SEED_CABBAGE = 0.95;
/** Plants in a burst, and how far they scatter. */
export const SEED_BURST = 3;
export const SEED_SCATTER = 60;
/** The narrator remarks on the forest at most this often. */
export const SEED_NOTE_GAP = 3000;

/** Where the grandfather drops seed: 0.8 radius behind it. */
const seedSpot = (c: Creature) => ({
  x: c.x - Math.cos(c.heading) * 0.8 * radiusOf(c.genome), y: c.y - Math.sin(c.heading) * 0.8 * radiusOf(c.genome),
});
const dry = (world: World, x: number, y: number) => {
  const kind = terrainAt(world.terrain, x, y);
  return kind !== 'water' && kind !== 'rock';
};

/** What a seeding drops, for a roll in [0, 1): a burst of plants, a baby cabbage or nothing. Returns whether anything was dropped. */
export function seedAround(world: World, c: Creature, roll: number): boolean {
  const spot = seedSpot(c);
  if (roll < SEED_PLANTS) {
    let plants = 0;
    for (const f of world.food) if (f.kind === 'plant' && !f.giant) plants++;
    const cabbages = cabbagesOf(world);
    let dropped = false;
    for (let i = 0; i < SEED_BURST; i++) {
      const a = rand(world) * Math.PI * 2, d = Math.sqrt(rand(world)) * SEED_SCATTER;
      const x = spot.x + Math.cos(a) * d, y = spot.y + Math.sin(a) * d;
      if (plants >= MAX_PLANTS || !dry(world, x, y) || insideCabbage(world, x, y, cabbages)) continue;
      addFood(world, 'plant', x, y, PLANT_ENERGY, 0);
      plants++;
      dropped = true;
    }
    return dropped;
  }
  if (roll < SEED_CABBAGE) return sproutBaby(world, spot.x, spot.y) !== null;
  return false;
}

/** A walking grandfather sows the land behind it. The only random numbers it draws are these. */
function seed(world: World, c: Creature): void {
  if (c.speed <= SEED_SPEED) return;
  const spot = seedSpot(c);
  if (!dry(world, spot.x, spot.y)) return;
  if (seedAround(world, c, rand(world)) && world.tick - (c.seedNoteAt ?? -Infinity) >= SEED_NOTE_GAP) {
    c.seedNoteAt = world.tick;
    emit(world, { kind: 'build', detail: 'seeds', actor: c.name, actorId: c.id, speciesId: c.speciesId });
  }
}

/** One tick of grandfather business. Cheap: looks at titans only, each on its own staggered tick. */
export function updateGrandfather(world: World): void {
  let crowned = false;
  for (const c of world.creatures) {
    if (c.form !== 'titan' || c.health <= 0) continue;
    if (c.grandfather) {
      growGrandfather(world, c); // cheap: one creature, and a stray mutation is pulled back to size 37
      if ((world.tick + c.id) % SEED_INTERVAL === 0) seed(world, c);
      continue;
    }
    if ((world.tick + c.id) % TRACK_INTERVAL !== 0) continue;
    track(world, c);
    if (crowned || (world.tick + c.id) % CHECK_INTERVAL !== 0) continue;
    if (readyToCrown(world, c) && chance(world, CROWN_CHANCE)) {
      crown(world, c);
      crowned = true;
    }
  }
}

