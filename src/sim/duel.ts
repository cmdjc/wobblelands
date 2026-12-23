/**
 * Titans of the two tribes meet. A fed titan that carries guns (or a crew of five) walks towards the nearest enemy titan
 * within RIVAL_SEEK, stops at a stand-off just inside its cannons' reach and holds there facing it, so the fight is a cannon
 * duel; a titan below 35% health turns tail until it has healed above 60%. A titan with no guns left is walked up to and
 * stomped (see actions.ts). Goals are committed for RIVAL_COMMIT ticks and steered with the usual limited turn, so nothing
 * flips from tick to tick. Deterministic, no random numbers, and nothing at all happens in a world without rivals.
 */
import { WORLD_H, WORLD_W } from '../core/config';
import { BRAIN_OUTPUTS } from '../core/types';
import type { Creature, World } from '../core/types';
import { CANNON_RANGE, cannonCount } from './cannons';
import { carriedForts } from './crew';
import { steer } from './forms';
import { once, radiusOf } from './lifecycle';
import { tribeOf } from './tribe';

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;

/** A titan looks for an enemy titan within this distance (centre to centre). */
export const RIVAL_SEEK = 2500;
/** A titan holds at this share of its cannon range (220 plus its radius) from the enemy's centre. */
export const RIVAL_STANDOFF = 0.8;
/** Ticks a seeking or fleeing goal holds before the titan thinks again. */
export const RIVAL_COMMIT = 90;
/** A titan below this health turns tail, and walks away until it has healed above FLEE_ABOVE. */
export const FLEE_BELOW = 0.35;
export const FLEE_ABOVE = 0.6;
/** How far a fleeing titan aims. */
const FLEE_DISTANCE = 700;
/** A crew of this many makes an unarmed titan worth sending at an unarmed enemy. */
export const SEEK_CREW = 5;
/** Share of a brute-stomp's damage a titan's stomp does to a cannonless titan of the other tribe: a finisher, not a slaughter. */
export const RIVAL_STOMP_SHARE = 0.15;
/** How close (edge to edge) a titan must be to bring its stomp to bear. */
const STOMP_APPROACH = 20;

/** Whether this titan carries a fort with at least one cannon. */
export function hasCannons(world: World, t: Creature): boolean {
  for (const f of carriedForts(world, t)) if (cannonCount(f, t.genome.size) > 0) return true;
  return false;
}

/** The distance from an enemy's centre at which this titan holds: 0.8 of its cannon range. */
export const standoffDistance = (t: Creature): number => RIVAL_STANDOFF * (CANNON_RANGE + radiusOf(t.genome));

/** The living titans of each tribe, built once a tick. */
interface Cache { tick: number; list: Creature[]; length: number; titans: Creature[] }
const caches = new WeakMap<World, Cache>();
function titansOf(world: World): Creature[] {
  let k = caches.get(world);
  if (!k || k.tick !== world.tick || k.list !== world.creatures || k.length !== world.creatures.length) {
    k = { tick: world.tick, list: world.creatures, length: world.creatures.length, titans: world.creatures.filter((c) => c.form === 'titan' && c.health > 0) };
    caches.set(world, k);
  }
  return k.titans;
}

/** Keeps a point 80 units inside the world. */
const clampTo = (x: number, y: number) => ({ x: Math.min(WORLD_W - 80, Math.max(80, x)), y: Math.min(WORLD_H - 80, Math.max(80, y)) });
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** The point at which `from` holds against `foe`: on the line between them, at from's stand-off distance from the foe. */
export function standoffPoint(from: Creature, foe: Creature): { x: number; y: number } {
  const d = dist(from, foe) || 1;
  const s = standoffDistance(from);
  return clampTo(foe.x + (from.x - foe.x) / d * s, foe.y + (from.y - foe.y) / d * s);
}

/** Commits a titan to a rival goal at `at`, about `foe`. */
function commit(world: World, c: Creature, kind: 'rival' | 'flee', foe: Creature, at: { x: number; y: number }): void {
  c.goalKind = kind;
  c.goalX = at.x;
  c.goalY = at.y;
  c.goalTarget = foe.id;
  c.goalUntil = world.tick + RIVAL_COMMIT;
}

const clearGoal = (c: Creature) => { if (c.goalKind === 'rival' || c.goalKind === 'flee') { c.goalKind = undefined; c.goalTarget = undefined; } };

/** Slows to a halt at the goal, as the titan's other walks do. */
function ease(c: Creature, gap: number): void {
  const throttle = Math.min(1, Math.max(0.2, gap / 120));
  if (throttle < 1) c.outputs[OUT.thrust] = Math.min(c.outputs[OUT.thrust], throttle * 2 - 1);
}

/**
 * One tick of a titan's dealings with the enemy titans. Returns true when it set this tick's steering (the caller then does
 * nothing else), false when the titan has no business with them (the caller carries on with feeding and wandering).
 * A hungry titan, and every titan of a world without rivals, is left alone.
 */
export function duelDrive(world: World | undefined, c: Creature, crew: number, hungry: boolean): boolean {
  if (!world || !world.rivals) return false;
  if (hungry) return false;
  const me = tribeOf(c);
  let nearest: Creature | undefined, nearestD = RIVAL_SEEK;
  for (const o of titansOf(world)) {
    if (tribeOf(o) === me) continue;
    const d = dist(c, o);
    if (d <= nearestD) [nearest, nearestD] = [o, d];
  }
  const fleeing = c.goalKind === 'flee' ? c.health < FLEE_ABOVE : c.health < FLEE_BELOW;
  if (!nearest) { clearGoal(c); return false; }
  const now = world.tick;
  // A hurt titan walks away from the nearest enemy until the crew have mended it.
  if (fleeing) {
    if (c.goalKind !== 'flee' || now >= (c.goalUntil ?? 0)) {
      const d = nearestD || 1;
      commit(world, c, 'flee', nearest, clampTo(c.x + (c.x - nearest.x) / d * FLEE_DISTANCE, c.y + (c.y - nearest.y) / d * FLEE_DISTANCE));
    }
    steer(c, c.goalX!, c.goalY!);
    if (dist(c, { x: c.goalX!, y: c.goalY! }) < 40) c.outputs[OUT.thrust] = -1;
    return true;
  }
  if (c.goalKind === 'flee') clearGoal(c);
  const armed = hasCannons(world, c);
  if (!armed && crew < SEEK_CREW) { clearGoal(c); return false; }
  // The committed enemy, or the nearest one worth walking to: an unarmed titan only goes for another unarmed one.
  let foe = c.goalKind === 'rival' && now < (c.goalUntil ?? 0) ? titansOf(world).find((o) => o.id === c.goalTarget && tribeOf(o) !== me) : undefined;
  if (!foe) {
    nearestD = RIVAL_SEEK;
    for (const o of titansOf(world)) {
      if (tribeOf(o) === me || (!armed && hasCannons(world, o))) continue;
      const d = dist(c, o);
      if (d <= nearestD) [foe, nearestD] = [o, d];
    }
    if (!foe) { clearGoal(c); return false; }
    const foeArmed = hasCannons(world, foe);
    const dFoe = dist(c, foe);
    commit(world, c, 'rival', foe, armed && foeArmed ? (dFoe <= standoffDistance(c) ? { x: c.x, y: c.y } : standoffPoint(c, foe)) : { x: foe.x, y: foe.y });
  }
  const d = dist(c, foe);
  const foeArmed = hasCannons(world, foe);
  const touching = radiusOf(c.genome) + radiusOf(foe.genome);
  if (armed && foeArmed) {
    // A cannon duel: hold at the stand-off, facing the enemy.
    if (d <= standoffDistance(c) + 10) {
      steer(c, foe.x, foe.y);
      c.outputs[OUT.thrust] = -1;
    } else {
      steer(c, c.goalX!, c.goalY!);
      ease(c, dist(c, { x: c.goalX!, y: c.goalY! }));
    }
    return true;
  }
  // The enemy has no guns: walk up and stomp it.
  steer(c, foe.x, foe.y);
  if (d - touching <= STOMP_APPROACH) { c.outputs[OUT.thrust] = -1; c.outputs[OUT.attack] = 1; } else ease(c, d - touching);
  return true;
}

/** The first hit each way is remarked on. Called when a cannonball of `shooter`'s tribe lands on a titan of the other. */
export function noteDuelHit(world: World, shooter: Creature | undefined, tribe: number, target: Creature): void {
  once(world, `duel:${tribe}`, {
    kind: 'build', detail: 'duel', value: tribe, actor: shooter?.name ?? 'A distant titan', actorId: shooter?.id, target: target.name, targetId: target.id,
  });
}

/** Every 60 ticks: once the rivals have come, announces it when either tribe has no creature left. */
export function updateDuelNews(world: World): void {
  const r = world.rivals;
  if (!r || world.tick % 60 !== 0 || world.tick <= r.arrived) return;
  let rivals = false, home = false;
  for (const c of world.creatures) {
    if (c.health <= 0) continue;
    if (tribeOf(c) === 1) rivals = true;
    else if (c.form === 'builder' || c.form === 'titan') home = true;
    if (rivals && home) return;
  }
  if (!rivals) once(world, 'rivals:gone', { kind: 'build', detail: 'rivals-gone', target: r.name });
  if (!home) once(world, 'rivals:home-gone', { kind: 'build', detail: 'home-gone', target: r.name });
}
