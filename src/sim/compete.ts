/**
 * Competing for sources: forest and rock are shared by both tribes, but a builder will not join a crowd of the other tribe
 * (CROWD_COUNT or more enemy builders within CROWD_RADIUS of a spot) when another source of the kind lies within ALT_RANGE.
 * Pure and cheap: it looks at the enemy builders only, once a tick per tribe, and does nothing in a world without rivals.
 */
import type { Creature, World } from '../core/types';
import { tribeOf } from './tribe';

export const CROWD_RADIUS = 100;
export const CROWD_COUNT = 4;
export const ALT_RANGE = 600;

interface Pt { x: number; y: number }
interface Cache { tick: number; list: Creature[]; length: number; spots: Map<number, Pt[]> }
const caches = new WeakMap<World, Cache>();

/** The spots where CROWD_COUNT or more builders of tribes other than `tribe` stand within CROWD_RADIUS of each other. */
export function crowdedSpots(world: World, tribe: number): Pt[] {
  if (!world.rivals) return [];
  let k = caches.get(world);
  if (!k || k.tick !== world.tick || k.list !== world.creatures || k.length !== world.creatures.length) {
    k = { tick: world.tick, list: world.creatures, length: world.creatures.length, spots: new Map() };
    caches.set(world, k);
  }
  const hit = k.spots.get(tribe);
  if (hit) return hit;
  const enemies = world.creatures.filter((c) => c.form === 'builder' && c.health > 0 && c.rideOn == null && tribeOf(c) !== tribe);
  const spots: Pt[] = [];
  if (enemies.length >= CROWD_COUNT) {
    for (const a of enemies) {
      let n = 0;
      for (const b of enemies) if (Math.hypot(a.x - b.x, a.y - b.y) <= CROWD_RADIUS) n++;
      if (n >= CROWD_COUNT) spots.push({ x: a.x, y: a.y });
    }
  }
  k.spots.set(tribe, spots);
  return spots;
}

/** Whether a point lies in one of the crowds. */
export const crowded = (spots: Pt[], x: number, y: number): boolean => spots.some((s) => Math.hypot(s.x - x, s.y - y) <= CROWD_RADIUS);
