/**
 * The rival tribe: once in a long while, when the home tribe has a titan walking about with a fort and a crew on its back,
 * a second tribe arrives from the edge of the world with a titan, a fort and a crew of its own. They come at most once;
 * `world.rivals` is the flag that they exist or existed. Deterministic. The world's random numbers are drawn only once every
 * condition holds (the dice, then the spot), so a world the rivals never come to keeps its random stream untouched.
 */
import { WORLD_H, WORLD_W } from '../core/config';
import { chance, rand, randRange } from '../core/rng';
import type { Creature, Fort, World } from '../core/types';
import { rivalName } from '../flavor/names';
import { emit } from './events';
import { FORM_CAP, formCap } from './forms';
import { addBuilderCrew, addTitan, radiusOf } from './lifecycle';
import { noteFort } from './legacy';
import { terrainAt } from './terrain';
import { RIVAL_TRIBE, tribeOf } from './tribe';

/** Chance per arrival check (every 300 ticks) once the conditions hold. */
export const RIVAL_ODDS = 0.015;
/** Not before the world has had this long. */
export const RIVAL_MIN_TICK = 4000;
/** A home titan must carry a fort with at least this many riders, or there is nothing to rival. */
export const RIVAL_MIN_RIDERS = 5;
/** The rivals arrive at least this far from every home titan. */
export const RIVAL_DISTANCE = 900;
/** The rival titan's fort and crew: an even match for the home tribe's. */
export const RIVAL_FORT_BLOCKS = 30;
export const RIVAL_CREW = 12;
/** Room the party needs: titans below the cap (so the home tribe can still raise one), and builders for the whole crew. */
const TITAN_ROOM = 1;
const SPOT_TRIES = 16;

/** A home titan with a fort on its back and enough riders. */
function hasRivalFodder(world: World): boolean {
  const riders = new Map<number, number>();
  for (const c of world.creatures) if (c.form === 'builder' && c.rideOn != null && c.health > 0) riders.set(c.rideOn, (riders.get(c.rideOn) ?? 0) + 1);
  for (const f of world.forts) {
    if (f.carrierId === null || tribeOf(f) !== 0 || (riders.get(f.carrierId) ?? 0) < RIVAL_MIN_RIDERS) continue;
    if (world.creatures.some((c) => c.id === f.carrierId && c.form === 'titan' && c.health > 0 && tribeOf(c) === 0)) return true;
  }
  return false;
}

/** Whether the rivals could arrive now (everything but the dice). Draws no random number. */
export function rivalConditions(world: World): boolean {
  if (world.tick < RIVAL_MIN_TICK || world.rivals) return false;
  let titans = 0, builders = 0;
  for (const c of world.creatures) {
    if (c.form === 'titan') titans++;
    else if (c.form === 'builder') builders++;
  }
  if (titans >= FORM_CAP.titan - TITAN_ROOM || builders >= formCap(world, 'builder') - RIVAL_CREW) return false;
  if (world.creatures.length + 1 + RIVAL_CREW > world.settings.maxCreatures) return false;
  return hasRivalFodder(world);
}

/** A spot on the world's edge, dry, at least RIVAL_DISTANCE from every home titan; null after SPOT_TRIES tries. */
function rivalSpot(world: World): { x: number; y: number } | null {
  const homeTitans = world.creatures.filter((c) => c.form === 'titan' && tribeOf(c) === 0);
  for (let k = 0; k < SPOT_TRIES; k++) {
    const side = rand(world) < 0.5;
    const x = side ? (rand(world) < 0.5 ? 40 : WORLD_W - 40) : randRange(world, 40, WORLD_W - 40);
    const y = side ? randRange(world, 40, WORLD_H - 40) : (rand(world) < 0.5 ? 40 : WORLD_H - 40);
    const ground = terrainAt(world.terrain, x, y);
    if (ground === 'rock' || ground === 'water') continue;
    if (homeTitans.every((t) => Math.hypot(t.x - x, t.y - y) - radiusOf(t.genome) >= RIVAL_DISTANCE)) return { x, y };
  }
  return null;
}

/**
 * Brings the rival party in at the world's edge: a titan with a fort already on its back and a crew aboard, and announces
 * it. No dice, and no check of the conditions (the lab and the dice call this). Returns false when there is nowhere to put them.
 */
export function spawnRivals(world: World): boolean {
  if (world.rivals) return false;
  const at = rivalSpot(world);
  if (!at) return false;
  const t: Creature = addTitan(world, at.x, at.y, { tribe: RIVAL_TRIBE });
  const name = rivalName(world.seed, t.id);
  t.name = name;
  const entry = world.lineage[t.id];
  if (entry) entry.name = name;
  const rec = world.titanRecords?.find((r) => r.id === t.id);
  if (rec) rec.name = name;
  const fort: Fort = {
    id: world.nextId++, x: t.x, y: t.y, wood: Math.ceil(RIVAL_FORT_BLOCKS * 0.6), stone: RIVAL_FORT_BLOCKS - Math.ceil(RIVAL_FORT_BLOCKS * 0.6),
    carrierId: t.id, tribe: RIVAL_TRIBE,
  };
  world.forts.push(fort);
  const crew = addBuilderCrew(world, at.x, at.y, RIVAL_CREW, RIVAL_TRIBE);
  for (const b of crew) b.rideOn = t.id;
  noteFort(world, t.id);
  world.rivals = { arrived: world.tick, name };
  emit(world, { kind: 'arrival', detail: 'rivals', target: name, targetId: t.id, speciesId: t.speciesId, value: crew.length });
  return true;
}

/** The arrival check: the conditions, then the dice, then the party. Returns whether the rivals arrived. */
export function maybeRivals(world: World): boolean {
  if (!rivalConditions(world) || !chance(world, RIVAL_ODDS)) return false;
  return spawnRivals(world);
}
