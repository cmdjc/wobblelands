/**
 * Builders and titans living together: a titan loads a finished fort onto its back, the crew rides along,
 * gathers blocks from the forests and quarries it passes and feeds and heals the titan in return.
 * Deterministic: no random numbers.
 */
import { WORLD_H, WORLD_W } from '../core/config';
import { BLOCKS } from '../core/types';
import type { Creature, Fort, World } from '../core/types';
import { emit } from './events';
import { halveUpgrades } from './upgrades';
import { MAX_PILES, QUARRY_TICKS, READY_BLOCKS, addBlocks, blockCount, fortBlocks, scarcest } from './forts';
import { lifespanTicks, maxEnergy, once, radiusOf } from './lifecycle';
import { fallenTitan, forgetFallen, noteFort } from './legacy';
import { bump } from './raids';
import { isBlocked, terrainAt } from './terrain';
import { TITAN_HALF_LEN, TITAN_HALF_WID, fortSeatPoint, fortSlot } from './titanbody';
import { GRANDFATHER_CREW } from './forms';
import { tribeOf } from './tribe';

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
/** A hungry titan with at least this share of its energy still walks to a ready fort: the crew will feed it once aboard. */
export const TITAN_LOAD_FLOOR = 0.2; // loading also starts at this share (not TITAN_HUNGRY)
/** Aboard builders gather one block each this often while the titan stands on or beside forest or rock. */
export const MARKET_TICKS = QUARRY_TICKS * 2;
/** Ticks a rider stands hammering after adding a block. */
export const MARKET_WORK = 12;
/**
 * Energy a rider gets per tick from the titan's food delivery when the titan is well fed (it was 0.045 and paid no heed
 * to the titan: a builder's basal cost is about 0.03, a hot or cold day added up to 0.03 more, so crews slowly starved
 * in the heat while the titan was full and were never hurt by a titan that was starving).
 */
export const RIDER_FEED = 0.06;
/** A titan with at least this share of its energy gives its riders the full RIDER_FEED; below it the ration shrinks in proportion. */
export const RIDER_FED_ABOVE = 0.5;
/** A fort-carrying titan's shade and bulk shelter its riders: they pay this share of the heat-and-cold energy cost. */
export const RIDER_SHADE = 0.5;
/** A rider's ration: the share of RIDER_FEED the titan it rides can give, from its energy share (0..1). */
export const riderRation = (titanShare: number) => Math.min(1, Math.max(0, titanShare / RIDER_FED_ABOVE));
/** Health a titan with no crew loses per tick. Without natural regrowth, about 8000 ticks to die. */
export const CREWLESS_DECAY = 0.00012;
/** Extra share of basal energy a builder spends per tick away from a titan and every fort. */
export const STRAY_DRAIN = 0.3;
/** Health a rider loses when its titan falls. The fall itself never kills. */
export const TOPPLE_HURT = 0.4;
/** The lowest a fall leaves a rider. */
export const TOPPLE_FLOOR = 0.05;
/** Blocks per loose pile when a fort comes apart. */
export const TOPPLE_PILE = 5;
/** A crew of this size or more gives the full effect. */
const FULL_CREW = 10;
const FEED_CAP_CREW = 5;

/** Blocks a carried fort can hold: bigger titans can carry bigger forts. */
export const fortCapacity = (size: number) => Math.round(30 + 8 * size);
/** Blocks one of an old world's several small grandfather forts holds: round(fortCapacity(37) / 4) = 82. */
export const GRANDFATHER_FORT_CAPACITY = 82;
/** Blocks a fort carried by this titan can hold; `forts` is how many it carries (a grandfather with several is an old world's). */
export const fortCapacityOf = (t: Pick<Creature, 'genome' | 'grandfather'>, forts = 1) =>
  t.grandfather && forts > 1 ? GRANDFATHER_FORT_CAPACITY : fortCapacity(t.genome.size);
/** Whether this is a legacy grandfather carrying several small square forts (only an old save has one). */
export const isMultiFort = (world: World, t: Creature): boolean => !!t.grandfather && carriedForts(world, t).length > 1;
/** Builders that can ride this titan. */
const crewCap = (t: Creature) => (t.grandfather ? GRANDFATHER_CREW : Infinity);
/** Speed factor of a titan with n builders aboard. */
export const crewSpeed = (n: number) => 1 + 0.2 * Math.min(n, FULL_CREW) / FULL_CREW;
/** Energy per tick the crew delivers to a titan with the given maximum. A modest trickle, capped from five crew on. */
export const crewFeed = (n: number, max: number) => Math.min(0.02 * n, 0.02 * FEED_CAP_CREW) * max / 900;
/** Health per tick the crew heal. */
export const crewHeal = (n: number) => 0.0005 * Math.min(n, FULL_CREW);

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const TAU = Math.PI * 2;

/** The forts a titan carries, in the order they were loaded. A grandfather may carry several. */
export function carriedForts(world: World, t: Creature): Fort[] {
  return world.forts.filter((f) => f.carrierId === t.id);
}

/** The first fort a titan carries, if any. */
export function carriedFort(world: World, t: Creature): Fort | undefined {
  return world.forts.find((f) => f.carrierId === t.id);
}

/** A fort a free titan could take: ready, on the ground, and not being loaded by someone else. */
export function loadTarget(world: World, t: Creature): Fort | null {
  let best: Fort | null = null;
  let bestD = TITAN_SEEK_RANGE;
  let have = 0;
  for (const f of world.forts) if (f.carrierId === t.id) have++;
  if (have > 0) return null; // one fort per titan, the grandfather's too
  for (const f of world.forts) {
    if (f.carrierId !== null || fortBlocks(f) < READY_BLOCKS || tribeOf(f) !== tribeOf(t)) continue;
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
export function quarryAround(world: World, t: Creature): { wood: boolean; stone: boolean; leaf: boolean } {
  const r = radiusOf(t.genome);
  const found = { wood: false, stone: false, leaf: false };
  const sample = (x: number, y: number) => {
    const kind = terrainAt(world.terrain, x, y);
    if (kind === 'forest') found.wood = true;
    else if (kind === 'rock') found.stone = true;
    else if (kind === 'patch') found.leaf = true;
  };
  sample(t.x, t.y);
  for (let k = 0; k < 8; k++) sample(t.x + Math.cos((k / 8) * TAU) * r, t.y + Math.sin((k / 8) * TAU) * r);
  return found;
}

/**
 * Where on the titan's back a rider sits, as an offset from its centre: fixed by id so it never jitters. Riders keep to
 * the middle band of the oval body (along it within 0.45 of the half-length, across within 0.6 of the half-width),
 * rotated to the titan's heading, so they never sit on its face or tail. Given the shape of the (non-grandfather) fort
 * they ride, they spread over its long footprint instead.
 */
export function seat(id: number, r: number, heading = 0, shape?: { blocks: number; capacity: number }): { dx: number; dy: number } {
  if (shape) {
    // On a long fort the riders spread along its length inside the walls.
    const p = fortSeatPoint(id, shape.blocks, shape.capacity, r);
    const c = Math.cos(heading), s = Math.sin(heading);
    return { dx: p.x * c - p.y * s, dy: p.x * s + p.y * c };
  }
  const angle = (id * 2.399963) % TAU;
  const reach = Math.sqrt((id * 0.6180339887) % 1);
  const lx = Math.cos(angle) * reach * 0.45 * TITAN_HALF_LEN * r;
  const ly = Math.sin(angle) * reach * 0.6 * TITAN_HALF_WID * r;
  const c = Math.cos(heading), s = Math.sin(heading);
  return { dx: lx * c - ly * s, dy: lx * s + ly * c };
}

/** A rider's seat on one of the grandfather's forts: within the fort's footprint, fixed by id. */
export function fortSeat(id: number, tr: number, heading: number, slot: number): { dx: number; dy: number } {
  const angle = (id * 2.399963) % TAU;
  const reach = Math.sqrt((id * 0.6180339887) % 1);
  const c = Math.cos(heading), s = Math.sin(heading);
  const lx = Math.cos(angle) * reach * 0.15 * tr, ly = Math.sin(angle) * reach * 0.15 * tr;
  const at = fortSlot(slot, tr, heading);
  return { dx: at.dx + lx * c - ly * s, dy: at.dy + lx * s + ly * c };
}

const nameOf = (world: World, id: number) => world.lineage[id]?.name;

function complete(world: World, f: Fort, t: Creature): void {
  f.carrierId = t.id;
  f.loaderId = null;
  f.loadStart = null;
  f.x = t.x;
  f.y = t.y;
  let crew = 0;
  let aboard = 0;
  if (t.grandfather) for (const b of world.creatures) if (b.rideOn === t.id) aboard++;
  for (const b of world.creatures) {
    if (b.form !== 'builder' || b.health <= 0 || b.rideOn != null || aboard + crew >= crewCap(t) || tribeOf(b) !== tribeOf(t)) continue;
    if (dist(b, f) <= CREW_RANGE || dist(b, t) <= CREW_RANGE) { b.rideOn = t.id; crew++; }
  }
  noteFort(world, t.id);
  // A fort may be hoisted again later, so the same fort can be remarked on once in a long while.
  once(world, `build:loaded:${f.id}:${Math.floor(world.tick / 3000)}`, {
    kind: 'build', detail: 'loaded', value: crew, actor: t.name, actorId: t.id, speciesId: t.speciesId,
  });
}

/** A spot near (x, y) that is inside the world and not rock, falling back to (x, y) itself. */
function dryPlace(world: World, x: number, y: number, ox: number, oy: number): { x: number; y: number } {
  const px = Math.min(WORLD_W - 5, Math.max(5, ox)), py = Math.min(WORLD_H - 5, Math.max(5, oy));
  return isBlocked(world.terrain, px, py) ? { x: Math.min(WORLD_W - 5, Math.max(5, x)), y: Math.min(WORLD_H - 5, Math.max(5, y)) } : { x: px, y: py };
}

/** Drops loose blocks near (x, y): new piles up to the cap, then onto the nearest pile of the same kind. */
function scatterBlocks(world: World, f: Fort): void {
  let k = 0;
  for (const kind of BLOCKS) {
    for (let left = blockCount(f, kind); left > 0; left -= TOPPLE_PILE, k++) {
      const count = Math.min(TOPPLE_PILE, left);
      const angle = k * 2.399963 + f.id;
      const radius = 40 + ((k * 37) % 81);
      const at = dryPlace(world, f.x, f.y, f.x + Math.cos(angle) * radius, f.y + Math.sin(angle) * radius);
      if (world.blocks.length < MAX_PILES) {
        world.blocks.push({ id: world.nextId++, x: at.x, y: at.y, kind, count });
        continue;
      }
      let near: typeof world.blocks[number] | undefined;
      let bestD = Infinity;
      for (const p of world.blocks) {
        const d = dist(p, at);
        if (p.kind === kind && d < bestD) [near, bestD] = [p, d];
      }
      if (near) near.count += count;
    }
  }
}

/** Forgets the once-only announcements of a fort that no longer exists, so world.firsts does not grow for ever. */
export function forgetFort(world: World, id: number): void {
  const keys = [`build:ready:${id}`, `build:toppled:${id}`];
  world.firsts = world.firsts.filter((k) => !keys.includes(k) && !k.startsWith(`build:loaded:${id}:`));
}

/** The titan carrying fort f is gone: the fort comes apart, its blocks scatter and the crew fall out, hurt but alive. */
function topple(world: World, f: Fort, crew: Creature[], quiet = false): void {
  const spot = { x: f.x, y: f.y };
  const actor = nameOf(world, f.carrierId!);
  scatterBlocks(world, f);
  crew.forEach((b, i) => {
    const angle = (i / Math.max(1, crew.length)) * TAU + f.id;
    const reach = 25 + ((i * 17) % 50);
    const at = dryPlace(world, spot.x, spot.y, spot.x + Math.cos(angle) * reach, spot.y + Math.sin(angle) * reach);
    b.rideOn = null;
    delete b.crewId;
    delete b.job;
    b.x = at.x;
    b.y = at.y;
    b.carrying = null;
    b.work = 0;
    b.mood = 'hurt';
    b.health = Math.min(b.health, Math.max(TOPPLE_FLOOR, b.health - TOPPLE_HURT));
  });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    world.effects.push({
      kind: 'dust', x: spot.x + Math.cos(a) * 40, y: spot.y + Math.sin(a) * 25, radius: 26, age: 0, duration: 20 + (k % 3) * 6,
    });
  }
  if (!quiet) once(world, `build:toppled:${f.id}`, { kind: 'build', detail: 'toppled', value: crew.length, actor });
  forgetFort(world, f.id);
  world.forts.splice(world.forts.indexOf(f), 1);
}

/** A titan with a fort is dying at this health, or this share of its lifespan, or this share of its energy. */
export const DYING_HEALTH = 0.08;
export const DYING_AGE = 0.985;
export const DYING_ENERGY = 0.03;
/** A free titan this close (edge to edge) takes the dying titan's fort and crew. */
export const HANDOVER_RANGE = 1500;

/** A free titan this close (edge to edge) to a titan that has just died may take the fort it carried. */
export const CAPTURE_REACH = 400;

/**
 * A titan that carried a fort has died (its record is already gone from the world). The nearest free titan within
 * CAPTURE_REACH (edge to edge) takes the fort and the riders who survived the death: a titan of its own tribe first,
 * otherwise one of the other tribe, in which case fort and riders change tribe (the capture the design asks for: a fort on
 * a titan is lost only when the titan dies). A taker is a living titan that is not dying, not loading a fort and has room:
 * none carried. A titan takes as many of a grandfather's forts as it
 * has room for; the riders of those forts go with them, the rest fall with the forts left behind. Riders keep their health.
 * Does nothing without rivals, and takes nothing with nobody aboard. Moves riders in `riders` (by carrier id) too.
 */
export function captureOnDeath(world: World, deadId: number, titans: Map<number, Creature>, riders: Map<number, Creature[]>): void {
  if (!world.rivals) return;
  const forts = world.forts.filter((f) => f.carrierId === deadId);
  const aboard = (riders.get(deadId) ?? []).filter((b) => b.health > 0);
  if (forts.length === 0 || aboard.length === 0) return;
  const spot = fallenTitan(world, deadId) ?? { x: forts[0].x, y: forts[0].y, r: radiusOf({ size: 5 } as Creature['genome']) };
  const deadTribe = tribeOf(forts[0]);
  const loading = new Set<number>();
  const carried = new Map<number, number>();
  for (const g of world.forts) {
    if (g.carrierId !== null) carried.set(g.carrierId, (carried.get(g.carrierId) ?? 0) + 1);
    else if (g.loaderId != null) loading.add(g.loaderId);
  }
  const room = (t: Creature) => 1 - (carried.get(t.id) ?? 0);
  const edge = (t: Creature) => dist(t, spot) - radiusOf(t.genome) - spot.r;
  const taken: { fort: Fort; by: Creature }[] = [];
  for (let k = 0; k < forts.length; k++) {
    let best: Creature | null = null, bestKey = Infinity;
    for (const t of titans.values()) {
      if (t.id === deadId || room(t) <= 0 || loading.has(t.id) || isDying(t) || t.health <= 0 || edge(t) > CAPTURE_REACH) continue;
      // Kin first, then the nearest; the lowest id settles a tie.
      const key = (tribeOf(t) === deadTribe ? 0 : 1e6) + edge(t);
      if (key < bestKey || (key === bestKey && best && t.id < best.id)) [best, bestKey] = [t, key];
    }
    if (!best) break;
    carried.set(best.id, (carried.get(best.id) ?? 0) + 1);
    taken.push({ fort: forts[k], by: best });
  }
  if (taken.length === 0) { defect(world, deadId, deadTribe, aboard, titans, riders, loading, edge); return; }
  const slots = forts.length;
  const flipped = new Map<number, number>(); // taker id -> riders moved
  for (const b of aboard) {
    const slot = slots > 1 ? b.id % slots : 0;
    const hit = taken.find((x) => x.fort === forts[slot]);
    if (!hit) continue;
    const t = hit.by;
    const have = riders.get(t.id)?.length ?? 0;
    if (have >= crewCap(t)) continue;
    b.rideOn = t.id;
    if (tribeOf(b) !== tribeOf(t)) { if (tribeOf(t) === 0) delete b.tribe; else b.tribe = tribeOf(t); }
    delete b.crewId; delete b.job; delete b.raidId; delete b.fleeUntil;
    b.carrying = null;
    b.work = 0;
    const list = riders.get(t.id);
    if (list) list.push(b); else riders.set(t.id, [b]);
    riders.set(deadId, (riders.get(deadId) ?? []).filter((x) => x !== b));
    flipped.set(t.id, (flipped.get(t.id) ?? 0) + 1);
  }
  const deadName = nameOf(world, deadId);
  for (const { fort: f, by: t } of taken) {
    const enemy = tribeOf(t) !== tribeOf(f);
    if (enemy) { if (tribeOf(t) === 0) delete f.tribe; else f.tribe = tribeOf(t); halveUpgrades(f); }
    f.carrierId = t.id;
    f.loaderId = null;
    f.loadStart = null;
    delete f.capture;
    f.x = t.x;
    f.y = t.y;
    noteFort(world, t.id);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      world.effects.push({ kind: 'dust', x: t.x + Math.cos(a) * 30, y: t.y + Math.sin(a) * 20, radius: 24, age: 0, duration: 20 + (k % 3) * 6 });
    }
    if (enemy) bump(world, 'captures');
    emit(world, {
      kind: 'build', detail: enemy ? 'taken' : 'handover', value: flipped.get(t.id) ?? 0, actor: deadName, actorId: deadId, target: t.name, targetId: t.id,
    });
  }
  forgetFallen(world, deadId);
}

/**
 * No titan could take the dead one's fort, so the fort topples. The riders who survived defect to the nearest living
 * enemy-tribe titan within CAPTURE_REACH (not dying, not loading), even one carrying a fort of its own, up to its crewCap.
 * Those who do not fit stay in the dead titan's list and fall with the fort.
 */
function defect(
  world: World, deadId: number, deadTribe: number, aboard: Creature[], titans: Map<number, Creature>,
  riders: Map<number, Creature[]>, loading: Set<number>, edge: (t: Creature) => number,
): void {
  let best: Creature | null = null, bestEdge = Infinity;
  for (const t of titans.values()) {
    if (t.id === deadId || tribeOf(t) === deadTribe || loading.has(t.id) || isDying(t) || t.health <= 0) continue;
    const e = edge(t);
    if (e > CAPTURE_REACH) continue;
    if ((riders.get(t.id)?.length ?? 0) >= crewCap(t)) continue;
    if (e < bestEdge || (e === bestEdge && best && t.id < best.id)) [best, bestEdge] = [t, e];
  }
  if (!best) return;
  const t = best;
  let moved = 0;
  for (const b of aboard) {
    if ((riders.get(t.id)?.length ?? 0) >= crewCap(t)) break;
    b.rideOn = t.id;
    if (tribeOf(t) === 0) delete b.tribe; else b.tribe = tribeOf(t);
    delete b.crewId; delete b.job; delete b.raidId; delete b.fleeUntil;
    b.carrying = null;
    b.work = 0;
    const list = riders.get(t.id);
    if (list) list.push(b); else riders.set(t.id, [b]);
    riders.set(deadId, (riders.get(deadId) ?? []).filter((x) => x !== b));
    moved++;
  }
  if (moved > 0) emit(world, { kind: 'build', detail: 'defected', value: moved, actor: nameOf(world, deadId), actorId: deadId, target: t.name, targetId: t.id });
}

/** Whether this titan is on its deathbed. */
export const isDying = (t: Creature): boolean =>
  t.health <= DYING_HEALTH || t.age >= DYING_AGE * lifespanTicks(t) || t.energy <= DYING_ENERGY * maxEnergy(t.genome);

/**
 * A dying titan hands its fort and crew to the nearest free titan, if there is one. Runs before deaths are resolved, so a
 * titan that dies in a single tick (a smite, a meteor) still topples. Cheap: only fort-carrying titans are looked at.
 */
export function updateHandover(world: World): void {
  if (world.forts.length === 0) return;
  let titans: Creature[] | null = null;
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    const old = world.creatures.find((c) => c.id === f.carrierId && c.form === 'titan');
    if (!old || old.health <= 0 || old.grandfather || !isDying(old)) continue; // a grandfather's forts topple
    titans ??= world.creatures.filter((c) => c.form === 'titan' && c.health > 0);
    const busy = new Set<number>();
    for (const g of world.forts) { if (g.carrierId !== null) busy.add(g.carrierId); else if (g.loaderId != null) busy.add(g.loaderId); }
    let next: Creature | null = null;
    let bestScore = Infinity;
    for (const c of titans) {
      if (c === old || busy.has(c.id) || tribeOf(c) !== tribeOf(old) || isDying(c) || c.energy < TITAN_LOAD_FLOOR * maxEnergy(c.genome)) continue;
      const edge = dist(c, old) - radiusOf(c.genome) - radiusOf(old.genome);
      if (edge > HANDOVER_RANGE) continue;
      const score = edge - 25 * c.genome.size; // the nearest, a bigger one winning a close call
      if (score < bestScore || (score === bestScore && next && c.id < next.id)) [next, bestScore] = [c, score];
    }
    if (!next) continue;
    let crew = 0;
    for (const b of world.creatures) {
      if (b.form === 'builder' && b.rideOn === old.id) { b.rideOn = next.id; crew++; }
    }
    f.carrierId = next.id;
    f.loaderId = null;
    f.loadStart = null;
    f.x = next.x;
    f.y = next.y;
    noteFort(world, next.id);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      world.effects.push({
        kind: 'dust', x: next.x + Math.cos(a) * 30, y: next.y + Math.sin(a) * 20, radius: 22, age: 0, duration: 18 + (k % 3) * 6,
      });
    }
    emit(world, { kind: 'build', detail: 'handover', value: crew, actor: old.name, actorId: old.id, target: next.name, targetId: next.id });
  }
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

  // A titan that is gone takes its fort down with it: the blocks scatter and the crew tumble out.
  const fallen = new Set<number>();
  if (world.rivals) {
    const gone = new Set<number>();
    for (const f of world.forts) if (f.carrierId !== null && !titans.has(f.carrierId)) gone.add(f.carrierId);
    for (const id of gone) captureOnDeath(world, id, titans, riders);
  }
  for (const f of [...world.forts]) {
    if (f.carrierId === null || titans.has(f.carrierId)) continue;
    // A grandfather's several forts fall together: one announcement for all of them.
    topple(world, f, riders.get(f.carrierId) ?? [], fallen.has(f.carrierId));
    fallen.add(f.carrierId);
    riders.delete(f.carrierId);
  }
  // A crew with no fort to fall with just climb down.
  for (const [id, list] of riders) {
    if (titans.has(id)) continue;
    for (const b of list) b.rideOn = null;
    riders.delete(id);
    emit(world, { kind: 'build', detail: 'orphaned', value: list.length, actor: nameOf(world, id) });
  }
  for (const b of builders) if (b.rideOn != null && !titans.has(b.rideOn)) b.rideOn = null;

  const busy = new Set<number>();
  const carrying = new Map<number, number>();
  for (const f of world.forts) if (f.carrierId !== null) carrying.set(f.carrierId, (carrying.get(f.carrierId) ?? 0) + 1);
  for (const f of world.forts) {
    if (f.carrierId !== null) {
      busy.add(f.carrierId);
      f.loaderId = null;
      f.loadStart = null;
    } else if (f.loaderId != null) busy.add(f.loaderId);
  }

  // Carried forts follow their titan, and everyone aboard sits at their seat on its back.
  const slotOf = new Map<number, number>();
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    const t = titans.get(f.carrierId)!;
    const r = radiusOf(t.genome);
    const slot = slotOf.get(t.id) ?? 0;
    slotOf.set(t.id, slot + 1);
    if (t.grandfather && (carrying.get(t.id) ?? 0) > 1) {
      const at = fortSlot(slot, r, t.heading);
      f.x = t.x + at.dx;
      f.y = t.y + at.dy;
    } else {
      f.x = t.x;
      f.y = t.y;
    }
    // Builders that walk up to a titan with a fort climb on too (newborns, stragglers).
    for (const b of builders) {
      // (A haul team keeps off the titan: it ferries blocks up the rope instead.)
      if (b.rideOn == null && b.health > 0 && b.job !== 'haul' && tribeOf(b) === tribeOf(t) && dist(b, t) <= r + LOAD_REACH && (riders.get(t.id)?.length ?? 0) < crewCap(t)) {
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
    const n = slotOf.get(id) ?? 0;
    const multi = n > 1 && !!t.grandfather;
    const own = multi ? undefined : carriedFort(world, t);
    const shape = own ? { blocks: fortBlocks(own), capacity: fortCapacityOf(t) } : undefined;
    for (const b of list) {
      const s = multi ? fortSeat(b.id, r, t.heading, b.id % n) : seat(b.id, r, t.heading, shape);
      if ((b.work ?? 0) < 0) b.work = (b.work ?? 0) + 1;
      if (b.crewId !== undefined) continue; // a maintenance team walks the wall (see crews.ts)
      b.x = t.x + s.dx;
      b.y = t.y + s.dy;
      b.speed = 0;
    }
  }

  // The moving market: riders gather wood and stone wherever the titan stands.
  const marketSlot = new Map<number, number>();
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    const t = titans.get(f.carrierId)!;
    const slot = marketSlot.get(t.id) ?? 0;
    marketSlot.set(t.id, slot + 1);
    const everyone = riders.get(t.id);
    if (!everyone) continue;
    // A grandfather's riders each work for the fort they sit on.
    const n = slotOf.get(t.id) ?? 1;
    const crew = t.grandfather && n > 1 ? everyone.filter((b) => b.id % n === slot) : everyone;
    const capacity = fortCapacityOf(t, n);
    let ground: ReturnType<typeof quarryAround> | null = null;
    for (const b of crew) {
      if ((world.tick + b.id) % MARKET_TICKS !== 0 || fortBlocks(f) >= capacity || b.energy < 1 || b.job === 'maintain' || b.job === 'clean') continue;
      ground ??= quarryAround(world, t);
      // The old rule (stone while stone is under half the wood), else the kind the fort has the fewest of.
      const offered = BLOCKS.filter((k) => ground![k]);
      const kind = ground.stone && (!ground.wood || f.stone * 2 < f.wood) ? 'stone' : scarcest(f, offered);
      if (!kind) break;
      addBlocks(f, kind);
      b.work = -MARKET_WORK;
      world.effects.push({ kind: 'dust', x: f.x + (b.x - t.x) * 0.3, y: f.y, radius: 14, age: 0, duration: 14 });
    }
  }

  // Loading: a ready fort on the ground and a free, fed titan standing at it.
  for (const f of world.forts) {
    if (f.carrierId !== null || fortBlocks(f) < READY_BLOCKS) continue;
    let t = f.loaderId != null ? titans.get(f.loaderId) : undefined;
    if (t && (t.energy < TITAN_LOAD_FLOOR * maxEnergy(t.genome) || !atFort(f, t, 15))) t = undefined;
    if (!t) {
      f.loaderId = null;
      f.loadStart = null;
      let bestD = Infinity;
      for (const c of titans.values()) {
        if (busy.has(c.id) || tribeOf(c) !== tribeOf(f) || c.energy < TITAN_LOAD_FLOOR * maxEnergy(c.genome) || !atFort(f, c)) continue;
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

/** Energy share (0..1) of each titan that has riders, taken at the start of the tick. O(creatures). */
export function titanShares(world: World, crew: Map<number, number>): Map<number, number> {
  const shares = new Map<number, number>();
  if (crew.size === 0) return shares;
  for (const c of world.creatures) {
    if (c.form === 'titan' && crew.has(c.id)) shares.set(c.id, c.energy / maxEnergy(c.genome));
  }
  return shares;
}

/** A tick-wide count of riders per titan, built in one pass. */
export function crewCounts(world: World): Map<number, number> {
  const counts = new Map<number, number>();
  for (const c of world.creatures) {
    if (c.rideOn != null) counts.set(c.rideOn, (counts.get(c.rideOn) ?? 0) + 1);
  }
  return counts;
}
