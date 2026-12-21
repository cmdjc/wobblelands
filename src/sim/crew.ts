/**
 * Builders and titans living together: a titan loads a finished fort onto its back, the crew rides along,
 * gathers blocks from the forests and quarries it passes and feeds and heals the titan in return.
 * Deterministic: no random numbers.
 */
import type { Creature, Fort, World } from '../core/types';
import { emit } from './events';
import { QUARRY_TICKS, READY_BLOCKS, fortBlocks } from './forts';
import { maxEnergy, once, radiusOf } from './lifecycle';
import { terrainAt } from './terrain';

/** A free titan goes for the nearest ready fort within this distance (the whole 2400 x 1600 world). */
export const TITAN_SEEK_RANGE = 3000;
/** Ticks (about five seconds) a titan stands still while its fort is heaved aboard. */
export const LOAD_TICKS = 150;
/** The titan's edge must be within this of the fort to load it. */
export const LOAD_REACH = 40;
/** Builders this close to the fort or the titan climb aboard when loading ends. */
export const CREW_RANGE = 250;
/** A hungry titan (under this share of its energy) thinks about nothing but food. */
export const TITAN_HUNGRY = 0.35;
/** Aboard builders gather one block each this often while the titan stands on or beside forest or rock. */
export const MARKET_TICKS = QUARRY_TICKS * 2;
/** Ticks a rider stands hammering after adding a block. */
export const MARKET_WORK = 12;
/** Energy a rider gets per tick from the titan's food delivery. */
export const RIDER_FEED = 0.045;
/** Health a titan with no crew loses per tick. Without natural regrowth, about 8000 ticks to die. */
export const CREWLESS_DECAY = 0.00012;
/** Extra share of basal energy a builder spends per tick away from a titan and every fort. */
export const STRAY_DRAIN = 0.3;
/** A crew of this size or more gives the full effect. */
const FULL_CREW = 10;
const FEED_CAP_CREW = 5;

/** Blocks a carried fort can hold: bigger titans can carry bigger forts. */
export const fortCapacity = (size: number) => Math.round(30 + 8 * size);
/** Speed factor of a titan with n builders aboard. */
export const crewSpeed = (n: number) => 1 + 0.2 * Math.min(n, FULL_CREW) / FULL_CREW;
/** Energy per tick the crew delivers to a titan with the given maximum. A modest trickle, capped from five crew on. */
export const crewFeed = (n: number, max: number) => Math.min(0.02 * n, 0.02 * FEED_CAP_CREW) * max / 900;
/** Health per tick the crew heal. */
export const crewHeal = (n: number) => 0.0005 * Math.min(n, FULL_CREW);

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const TAU = Math.PI * 2;

/** The fort a titan carries, if any. */
export function carriedFort(world: World, t: Creature): Fort | undefined {
  return world.forts.find((f) => f.carrierId === t.id);
}

/** A fort a free titan could take: ready, on the ground, and not being loaded by someone else. */
export function loadTarget(world: World, t: Creature): Fort | null {
  let best: Fort | null = null;
  let bestD = TITAN_SEEK_RANGE;
  for (const f of world.forts) {
    if (f.carrierId === t.id) return null; // already has one
    if (f.carrierId !== null || fortBlocks(f) < READY_BLOCKS) continue;
    if (f.loaderId === t.id) return f; // already on it
    if (f.loaderId != null) continue;
    const d = dist(f, t);
    if (d <= bestD) [best, bestD] = [f, d];
  }
  return best;
}

/** Whether the titan stands near enough to a fort to load it. */
export const atFort = (f: Fort, t: Creature, slack = 0) => dist(f, t) <= radiusOf(t.genome) + LOAD_REACH + slack;

/** Which blocks the ground around a titan offers: its centre and a ring at its body edge. */
export function quarryAround(world: World, t: Creature): { wood: boolean; stone: boolean } {
  const r = radiusOf(t.genome);
  const found = { wood: false, stone: false };
  const sample = (x: number, y: number) => {
    const kind = terrainAt(world.terrain, x, y);
    if (kind === 'forest') found.wood = true;
    else if (kind === 'rock') found.stone = true;
  };
  sample(t.x, t.y);
  for (let k = 0; k < 8; k++) sample(t.x + Math.cos((k / 8) * TAU) * r, t.y + Math.sin((k / 8) * TAU) * r);
  return found;
}

/** Where on the titan's back a rider sits, as an offset from its centre: fixed by id so it never jitters. */
export function seat(id: number, r: number): { dx: number; dy: number } {
  const angle = (id * 2.399963) % TAU;
  const reach = r * 0.6 * Math.sqrt((id * 0.6180339887) % 1);
  return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach };
}

const nameOf = (world: World, id: number) => world.lineage[id]?.name;

function complete(world: World, f: Fort, t: Creature): void {
  f.carrierId = t.id;
  f.loaderId = null;
  f.loadStart = null;
  f.x = t.x;
  f.y = t.y;
  let crew = 0;
  for (const b of world.creatures) {
    if (b.form !== 'builder' || b.health <= 0 || b.rideOn != null) continue;
    if (dist(b, f) <= CREW_RANGE || dist(b, t) <= CREW_RANGE) { b.rideOn = t.id; crew++; }
  }
  // A fort may be hoisted again later, so the same fort can be remarked on once in a long while.
  once(world, `build:loaded:${f.id}:${Math.floor(world.tick / 3000)}`, {
    kind: 'build', detail: 'loaded', value: crew, actor: t.name, actorId: t.id, speciesId: t.speciesId,
  });
}

/** One tick of loading, carrying, boarding and gathering. Runs at the end of a tick, after everyone has moved. */
export function updateCrew(world: World): void {
  if (world.forts.length === 0 && !world.creatures.some((c) => c.rideOn != null)) return;
  const titans = new Map<number, Creature>();
  const riders = new Map<number, Creature[]>();
  const builders: Creature[] = [];
  for (const c of world.creatures) {
    if (c.form === 'titan' && c.health > 0) titans.set(c.id, c);
    else if (c.form === 'builder') builders.push(c);
  }
  for (const b of builders) {
    if (b.rideOn == null) continue;
    const list = riders.get(b.rideOn);
    if (list) list.push(b); else riders.set(b.rideOn, [b]);
  }

  // A titan that is gone sets its riders down where it stood and leaves its fort as a ground fort.
  for (const [id, list] of riders) {
    if (titans.has(id)) continue;
    for (const b of list) b.rideOn = null;
    riders.delete(id);
    emit(world, { kind: 'build', detail: 'orphaned', value: list.length, actor: nameOf(world, id) });
  }
  for (const b of builders) if (b.rideOn != null && !titans.has(b.rideOn)) b.rideOn = null;

  const busy = new Set<number>();
  for (const f of world.forts) {
    if (f.carrierId !== null && !titans.has(f.carrierId)) f.carrierId = null;
    if (f.carrierId !== null) { busy.add(f.carrierId); f.loaderId = null; f.loadStart = null; }
    else if (f.loaderId != null) busy.add(f.loaderId);
  }

  // Carried forts follow their titan, and everyone aboard sits at their seat on its back.
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    const t = titans.get(f.carrierId)!;
    f.x = t.x;
    f.y = t.y;
    const r = radiusOf(t.genome);
    // Builders that walk up to a titan with a fort climb on too (newborns, stragglers).
    for (const b of builders) {
      if (b.rideOn == null && b.health > 0 && dist(b, t) <= r + LOAD_REACH) {
        b.rideOn = t.id;
        let list = riders.get(t.id);
        if (!list) riders.set(t.id, (list = []));
        list.push(b);
      }
    }
  }
  for (const [id, list] of riders) {
    const t = titans.get(id)!;
    const r = radiusOf(t.genome);
    for (const b of list) {
      const s = seat(b.id, r);
      b.x = t.x + s.dx;
      b.y = t.y + s.dy;
      b.speed = 0;
      if ((b.work ?? 0) < 0) b.work = (b.work ?? 0) + 1;
    }
  }

  // The moving market: riders gather wood and stone wherever the titan stands.
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    const t = titans.get(f.carrierId)!;
    const crew = riders.get(t.id);
    if (!crew) continue;
    const capacity = fortCapacity(t.genome.size);
    let ground: { wood: boolean; stone: boolean } | null = null;
    for (const b of crew) {
      if ((world.tick + b.id) % MARKET_TICKS !== 0 || fortBlocks(f) >= capacity || b.energy < 1) continue;
      ground ??= quarryAround(world, t);
      const kind = ground.stone && (!ground.wood || f.stone * 2 < f.wood) ? 'stone' : ground.wood ? 'wood' : null;
      if (!kind) break;
      f[kind]++;
      b.work = -MARKET_WORK;
      world.effects.push({ kind: 'dust', x: f.x + (b.x - t.x) * 0.3, y: f.y, radius: 14, age: 0, duration: 14 });
    }
  }

  // Loading: a ready fort on the ground and a free, fed titan standing at it.
  for (const f of world.forts) {
    if (f.carrierId !== null || fortBlocks(f) < READY_BLOCKS) continue;
    let t = f.loaderId != null ? titans.get(f.loaderId) : undefined;
    if (t && (t.energy < TITAN_HUNGRY * maxEnergy(t.genome) || !atFort(f, t, 15))) t = undefined;
    if (!t) {
      f.loaderId = null;
      f.loadStart = null;
      let bestD = Infinity;
      for (const c of titans.values()) {
        if (busy.has(c.id) || c.energy < TITAN_HUNGRY * maxEnergy(c.genome) || !atFort(f, c)) continue;
        const d = dist(f, c);
        if (d < bestD) [t, bestD] = [c, d];
      }
      if (!t) continue;
      f.loaderId = t.id;
      f.loadStart = world.tick;
      busy.add(t.id);
    }
    if (world.tick - f.loadStart! >= LOAD_TICKS) {
      complete(world, f, t);
    } else if (world.tick % 10 === 0) {
      const a = (world.tick / 10) * 2.4;
      world.effects.push({ kind: 'dust', x: f.x + Math.cos(a) * 16, y: f.y + Math.sin(a) * 5, radius: 12, age: 0, duration: 14 });
    }
  }
}

/** A tick-wide count of riders per titan, built in one pass. */
export function crewCounts(world: World): Map<number, number> {
  const counts = new Map<number, number>();
  for (const c of world.creatures) {
    if (c.rideOn != null) counts.set(c.rideOn, (counts.get(c.rideOn) ?? 0) + 1);
  }
  return counts;
}
