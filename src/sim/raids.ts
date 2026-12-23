/**
 * Raids, fights and capture between the two tribes (only once rivals exist, and only while both have living builders).
 *  - A free ground builder may set out to rob the other tribe's ground fort (never one on a titan), one block per
 *    RAID_COOLDOWN ticks, and carries it home like any block. A rotating 3 in 10 of the builders may start a raid.
 *  - Ground builders near their fort come at raiders. Builders in contact hurt each other (the same both ways) and a
 *    builder beaten below a quarter of its health runs away; the ones who lose it all die of 'fought'.
 *  - A ground fort whose neighbourhood holds at least three and twice as many builders of the other tribe as of its own for
 *    CAPTURE_TICKS changes hands, blocks and all.
 * Deterministic: no random numbers. Every scan runs over builders and forts only, and nothing happens without rivals.
 */
import { BRAIN_OUTPUTS, BLOCKS } from '../core/types';
import type { Block, Creature, Fort, RivalStats, World } from '../core/types';
import type { Tick } from './actions';
import { FORT_REACH, nearestSourceDistance } from './builders';
import { emit } from './events';
import { nearest, steer } from './forms';
import { FORT_GROUND_CAP, MAX_PILES, addBlocks, blockCount, fortBlocks, maxForts } from './forts';
import { active } from './legacy';
import { maxEnergy, once } from './lifecycle';
import { hungryNow } from './motion';
import { tribeColour, tribeOf } from './tribe';

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;

/** A raider looks for enemy forts within this. */
export const RAID_RANGE = 700;
/** Blocks taken at a time, and ticks of work between takes. */
export const RAID_TAKE = 1;
export const RAID_COOLDOWN = 20;
/** An enemy fort needs this many blocks to be worth a raid. */
export const RAID_MIN_BLOCKS = 6;
/** Builders need this share of their energy to raid or defend. */
export const RAID_ENERGY = 0.4;
/** Close enough to take from a fort. */
export const RAID_REACH = 30;
/** Raids may start in a window of this many ticks for 3 builders in 10, rotating by id. */
export const RAID_WINDOW = 100;
/** A builder with no fort of its own needing blocks within this (or an enemy fort nearer than any source) looks to raid. */
export const RAID_NEED_NEAR = 900;
/** A builder only sets out when the enemy builders about the fort (within DEFEND_RANGE) number at most this share of its own tribe's nearby. */
export const RAID_ODDS = 1;
/** Raid news at most this often after the first. */
export const RAID_NEWS_GAP = 3000;

/** Builders within this of an own fort that has an enemy near it come to its defence. */
export const DEFEND_RANGE = 300;
/** An enemy builder this close to a ground fort is a threat to it. */
export const THREAT_ZONE = 150;
/** Builders within this of each other fight, each dealing BUILDER_FIGHT_DAMAGE a tick and paying FIGHT_COST energy. */
export const FIGHT_RANGE = 24;
export const BUILDER_FIGHT_DAMAGE = 0.01;
export const FIGHT_COST = 0.0004;
/** Below this health a builder breaks off and runs for FLEE_TICKS. */
export const FLEE_HEALTH = 0.25;
export const FLEE_TICKS = 80;
/** A fight is "new" after this many quiet ticks (for the count). */
const FIGHT_GAP = 30;

/** Capture: attackers within CAPTURE_RADIUS of a ground fort, at least CAPTURE_MIN and CAPTURE_RATIO times the defenders, for CAPTURE_TICKS. */
export const CAPTURE_RADIUS = 200;
export const CAPTURE_MIN = 3;
export const CAPTURE_RATIO = 2;
export const CAPTURE_TICKS = 150;
export const CAPTURE_EVERY = 10;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Counts something that happened between the tribes; the record is made when the first thing does. */
export function bump(world: World, key: keyof RivalStats, n = 1): void {
  const r = world.rivals;
  if (!r) return;
  const s = (r.stats ??= { raids: 0, stolen: 0, fights: 0, kills: 0, captures: 0 });
  s[key] += n;
}

/** Whether builder c is among the three in ten whose turn it is to start a raid in this window. Deterministic. */
export const raidSlot = (world: World, c: Creature): boolean => (Math.floor(world.tick / RAID_WINDOW) + c.id) % 10 < 3;

// ---- per-tick lookups ----

interface Cache {
  tick: number; list: Creature[]; length: number;
  /** Living ground builders, by tribe (0, 1). */
  ground: [Creature[], Creature[]];
  /** Whether both tribes have a living builder (aboard or not). */
  both: boolean;
  /** Ground forts, and for each tribe the enemy builders threatening one of its ground forts. */
  forts: Fort[];
  threats: [Creature[] | null, Creature[] | null];
}
const caches = new WeakMap<World, Cache>();

function cache(world: World): Cache {
  const hit = caches.get(world);
  if (hit && hit.tick === world.tick && hit.list === world.creatures && hit.length === world.creatures.length) return hit;
  const ground: [Creature[], Creature[]] = [[], []];
  const any = [false, false];
  for (const c of world.creatures) {
    if (c.form !== 'builder' || c.health <= 0) continue;
    const t = tribeOf(c) === 0 ? 0 : 1;
    any[t] = true;
    if (c.rideOn == null) ground[t].push(c);
  }
  const forts = world.forts.filter((f) => f.carrierId === null);
  const made: Cache = {
    tick: world.tick, list: world.creatures, length: world.creatures.length, ground, both: any[0] && any[1], forts, threats: [null, null],
  };
  caches.set(world, made);
  return made;
}

const fleeing = (world: World, c: Creature) => c.fleeUntil !== undefined && c.fleeUntil > world.tick;

/** The enemy builders (on the ground, not running) near one of this tribe's ground forts. */
function threatsTo(world: World, k: Cache, tribe: number): Creature[] {
  const t = tribe === 0 ? 0 : 1;
  const hit = k.threats[t];
  if (hit) return hit;
  const found: Creature[] = [];
  const own = k.forts.filter((f) => tribeOf(f) === tribe);
  if (own.length > 0) {
    for (const e of k.ground[1 - t]) {
      if (fleeing(world, e)) continue;
      if (own.some((f) => dist(e, f) <= THREAT_ZONE)) found.push(e);
    }
  }
  k.threats[t] = found;
  return found;
}

/** The block a fort has most of: wood on a tie. */
const richest = (f: Fort): Block => {
  let best: Block = 'wood';
  for (const k of BLOCKS) if (blockCount(f, k) > blockCount(f, best)) best = k;
  return best;
};

/** Whether f is a fort c's tribe may raid now: on the ground, not being loaded, another tribe's, with blocks to spare. */
const raidable = (c: Creature, f: Fort): boolean =>
  f.carrierId === null && f.loaderId == null && tribeOf(f) !== tribeOf(c) && fortBlocks(f) >= RAID_MIN_BLOCKS;

function takeBlock(world: World, c: Creature, f: Fort): void {
  const kind = richest(f);
  addBlocks(f, kind, -RAID_TAKE);
  c.carrying = kind;
  c.work = 0;
  delete c.raidId;
  bump(world, 'stolen');
  world.effects.push({ kind: 'dust', x: f.x, y: f.y, radius: 10, age: 0, duration: 12 });
  const who = { actor: c.name, actorId: c.id, speciesId: c.speciesId, detail: 'rivals', target: tribeColour(tribeOf(c)) };
  const r = world.rivals!;
  if (once(world, 'raid:first', { kind: 'steal', ...who })) r.raidNews = world.tick;
  else if (r.raidNews === undefined || world.tick - r.raidNews >= RAID_NEWS_GAP) {
    emit(world, { kind: 'steal', ...who });
    r.raidNews = world.tick;
  }
}

/** The own ground fort with room that is nearest to c within RAID_NEED_NEAR, if any. */
function ownOpenFort(k: Cache, c: Creature): Fort | undefined {
  return nearest(c, k.forts.filter((f) => tribeOf(f) === tribeOf(c) && fortBlocks(f) < FORT_GROUND_CAP && dist(c, f) <= RAID_NEED_NEAR));
}

/** Whether c should set out on a raid on f now: its own tribe needs a base for blocks, or the enemy's fort is the nearest thing to work at. */
function wantsRaid(world: World, k: Cache, c: Creature, f: Fort): boolean {
  // Never into a crowd: the fort's defenders must be few next to the friends who would come along.
  const t = tribeOf(c) === 0 ? 0 : 1;
  let defenders = 0, friends = 0;
  for (const e of k.ground[1 - t]) if (!fleeing(world, e) && dist(e, f) <= DEFEND_RANGE) defenders++;
  for (const o of k.ground[t]) if (dist(o, c) <= DEFEND_RANGE) friends++;
  if (defenders > RAID_ODDS * friends) return false;
  const open = ownOpenFort(k, c);
  if (open) return dist(c, f) < nearestSourceDistance(world, c);
  // Nothing of its own to build: the stolen block has to go somewhere, so room for a new fort, or a fort to set it down at.
  return world.forts.length < maxForts(world) || ownFortNear(k, c) !== undefined;
}

/** The nearest own ground fort within RAID_NEED_NEAR, full or not. */
const ownFortNear = (k: Cache, c: Creature): Fort | undefined =>
  nearest(c, k.forts.filter((f) => tribeOf(f) === tribeOf(c) && dist(c, f) <= RAID_NEED_NEAR));

/** Whether the old block work has somewhere to put a block c carries: an own fort with room, room for a new one, a monument. */
function hasPlaceFor(world: World, k: Cache, c: Creature): boolean {
  if (c.job === 'haul' || world.forts.length < maxForts(world) || ownOpenFort(k, c)) return true;
  return !!world.monuments?.some((m) => tribeOf(m) === tribeOf(c) && active(world, m));
}

/** Sets a carried block down in a pile at the fort (or on the nearest pile of its kind), where the tribe's builders take it up again. */
function setDown(world: World, c: Creature, f: Fort): void {
  const kind = c.carrying!;
  const near = nearest(f as unknown as Creature, world.blocks.filter((p) => p.kind === kind && dist(p, f) <= 40));
  if (near) near.count++;
  else if (world.blocks.length < MAX_PILES) world.blocks.push({ id: world.nextId++, x: f.x + 24, y: f.y + 24, kind, count: 1 });
  else { const any = nearest(f as unknown as Creature, world.blocks.filter((p) => p.kind === kind)); if (any) any.count++; }
  c.carrying = null;
  c.work = -2;
}

/**
 * The raiding, defending and fleeing rules of a free ground builder. Returns true when it set the builder's moves this tick
 * (the old block work then does not run), false to leave the builder to its usual work. A builder carrying a block always
 * does the usual work: it carries it home.
 */
export function raidInstincts(world: World, c: Creature): boolean {
  if (!world.rivals) return false;
  const k = cache(world);
  if (!k.both) {
    if (c.raidId !== undefined) delete c.raidId;
    return false;
  }
  const tribe = tribeOf(c);
  const enemies = k.ground[tribe === 0 ? 1 : 0];

  // 1. Beaten builders run from the nearest enemy, then go back to work.
  if (c.fleeUntil !== undefined) {
    if (world.tick >= c.fleeUntil) delete c.fleeUntil;
    else {
      delete c.raidId;
      const foe = nearest(c, enemies.filter((e) => dist(c, e) <= 300));
      if (foe) steer(c, foe.x, foe.y, true);
      else c.outputs[OUT.thrust] = -1;
      return true;
    }
  }
  if (hungryNow(c, 0.35) || (c.work ?? 0) < 0) return false;
  if (c.carrying) {
    if (c.raidId !== undefined) delete c.raidId;
    if (hasPlaceFor(world, k, c)) return false;
    // No fort has room and no new one may be made: take it to the nearest fort of its own and set it down in a pile there.
    const home = ownFortNear(k, c);
    if (!home) return false;
    if (dist(c, home) <= FORT_REACH) { setDown(world, c, home); c.outputs[OUT.thrust] = -1; } else steer(c, home.x, home.y);
    return true;
  }
  const strong = c.energy >= RAID_ENERGY * maxEnergy(c.genome);

  // 2. Carry on a raid in hand.
  if (c.raidId !== undefined) {
    const f = k.forts.find((x) => x.id === c.raidId);
    if (!f || !raidable(c, f) || !strong) delete c.raidId;
    else {
      if (dist(c, f) > RAID_REACH) { c.work = 0; steer(c, f.x, f.y); return true; }
      c.outputs[OUT.thrust] = -1;
      c.work = (c.work ?? 0) + 1;
      if (c.work >= RAID_COOLDOWN) takeBlock(world, c, f);
      return true;
    }
  }
  if (!strong) return false;

  // 3. Defend: come at the nearest enemy near an own ground fort.
  const threats = threatsTo(world, k, tribe);
  if (threats.length > 0) {
    const foe = nearest(c, threats.filter((e) => dist(c, e) <= DEFEND_RANGE));
    if (foe) {
      c.work = 0;
      if (dist(c, foe) <= FIGHT_RANGE * 0.6) c.outputs[OUT.thrust] = -1;
      else steer(c, foe.x, foe.y);
      return true;
    }
  }

  // 4. Start a raid, in the builder's turn.
  if (!raidSlot(world, c)) return false;
  const f = nearest(c, k.forts.filter((x) => raidable(c, x) && dist(c, x) <= RAID_RANGE));
  if (!f || !wantsRaid(world, k, c, f)) return false;
  c.raidId = f.id;
  c.work = 0;
  bump(world, 'raids');
  steer(c, f.x, f.y);
  return true;
}

// ---- fights ----

/**
 * One tick of brawling: every builder on the ground, not running, hurts the nearest enemy builder within FIGHT_RANGE by
 * BUILDER_FIGHT_DAMAGE and pays FIGHT_COST (all blows land together, so the fight is the same for both sides). Builders under
 * FLEE_HEALTH with an enemy near break off. Costs one spatial query per builder.
 */
export function updateFights(tick: Tick): void {
  const { world } = tick;
  if (!world.rivals) return;
  const k = cache(world);
  if (!k.both) return;
  const [home, rival] = k.ground;
  if (home.length === 0 || rival.length === 0) return;
  const blows = new Map<number, number>();
  const foes = (c: Creature, range: number) => tick.creatures.query(c.x, c.y, range + 12)
    .filter((o) => o.form === 'builder' && o.health > 0 && o.rideOn == null && tribeOf(o) !== tribeOf(c) && dist(o, c) <= range);
  for (const c of [...home, ...rival]) {
    if (fleeing(world, c)) continue;
    const foe = nearest(c, foes(c, FIGHT_RANGE)); // a runner can still be hit while it is in reach: it just cannot hit back
    if (!foe) continue;
    blows.set(foe.id, (blows.get(foe.id) ?? 0) + BUILDER_FIGHT_DAMAGE);
    c.energy = Math.max(0, c.energy - FIGHT_COST);
    if (c.fightAt === undefined || world.tick - c.fightAt > FIGHT_GAP) bump(world, 'fights');
    c.fightAt = world.tick;
  }
  for (const c of [...home, ...rival]) {
    const hit = blows.get(c.id);
    if (!hit) continue;
    c.health = Math.max(c.protected ? 0.1 : 0, c.health - hit);
    c.mood = 'hurt';
    if (c.health <= 0) { tick.causes.set(c.id, 'fought'); bump(world, 'kills'); }
  }
  for (const c of [...home, ...rival]) {
    if (c.health <= 0 || c.health >= FLEE_HEALTH || fleeing(world, c)) continue;
    if (foes(c, 100).length > 0) c.fleeUntil = world.tick + FLEE_TICKS;
  }
}

// ---- capture ----

/** One tick of capture: every CAPTURE_EVERY ticks per fort (staggered by id) the builders round each ground fort are counted. */
export function updateCaptures(world: World): void {
  if (!world.rivals) return;
  const k = cache(world);
  for (const f of world.forts) {
    if (f.capture === undefined && (f.carrierId !== null || !k.both)) continue;
    if (f.carrierId !== null || f.loaderId != null || !k.both) { delete f.capture; continue; }
    if ((world.tick + f.id) % CAPTURE_EVERY !== 0) continue;
    const mine = tribeOf(f), theirs = mine === 0 ? 1 : 0;
    let attackers = 0, defenders = 0;
    for (const c of k.ground[theirs]) if (!fleeing(world, c) && dist(c, f) <= CAPTURE_RADIUS) attackers++;
    for (const c of k.ground[mine === 0 ? 0 : 1]) if (dist(c, f) <= CAPTURE_RADIUS) defenders++;
    if (attackers < CAPTURE_MIN || attackers < CAPTURE_RATIO * Math.max(defenders, 1)) { delete f.capture; continue; }
    if (!f.capture || f.capture.tribe !== theirs) { f.capture = { tribe: theirs, since: world.tick }; continue; }
    if (world.tick - f.capture.since < CAPTURE_TICKS) continue;
    // The fort changes hands, blocks and all. Whoever of the old tribe stood in its shelter simply is not sheltered any more.
    if (theirs === 0) delete f.tribe; else f.tribe = theirs;
    delete f.capture;
    bump(world, 'captures');
    world.effects.push({ kind: 'dust', x: f.x, y: f.y, radius: 46, age: 0, duration: 26 });
    emit(world, { kind: 'build', detail: 'capture', target: tribeColour(theirs), value: fortBlocks(f) });
  }
}
