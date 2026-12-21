/**
 * The cannons on a carried fort. Instant hits, no projectiles: every cannon fires on its own cooldown at the nearest
 * brute or hungry carnivore near the titan, and the effect is only for show. Deterministic: no random numbers.
 */
import type { Creature, Fort, World } from '../core/types';
import type { Tick } from './actions';
import { emit } from './events';
import { CARNIVORE_DIET } from './forms';
import { fortBlocks } from './forts';
import { maxEnergy, radiusOf } from './lifecycle';

/** Ticks between shots from one cannon. */
export const CANNON_COOLDOWN = 45;
/** How far past the titan's body a cannon reaches. */
export const CANNON_RANGE = 220;
/** Health a cannonball takes, brutes' armour or not. */
export const CANNON_DAMAGE = 0.12;
/** A carnivore below this share of its energy is hungry enough to be shot. */
export const CANNON_HUNGRY = 0.6;
/** One cannon for this many blocks. */
export const BLOCKS_PER_CANNON = 8;

const TAU = Math.PI * 2;

/** Cannons on a fort carried by a titan of this size: one per eight blocks, at most one more than the size. */
export const cannonCount = (f: Fort, titanSize: number) =>
  Math.max(0, Math.min(Math.floor(fortBlocks(f) / BLOCKS_PER_CANNON), 1 + Math.floor(titanSize)));

/** Where cannon i sits on the titan's back, as an offset from its centre. Fixed by number so it never jitters. */
export function cannonSpot(i: number, r: number): { dx: number; dy: number; angle: number } {
  const angle = (i * 2.399963) % TAU;
  const reach = r * (0.5 + 0.35 * ((i * 0.6180339887) % 1));
  return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach, angle };
}

/** Whether the crew would shoot c: a brute, or a carnivore that is hungry or in the middle of a bite. */
export const isCannonTarget = (c: Creature) =>
  c.health > 0 && c.rideOn == null
  && (c.form === 'brute'
    || (c.form === 'blob' && c.genome.diet >= CARNIVORE_DIET
      && (c.mood === 'attacking' || c.energy < CANNON_HUNGRY * maxEnergy(c.genome))));

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** The day's gunner: a rider chosen by the tick, so the credit is shared out. */
function gunner(world: World, titan: Creature, riders: Creature[]): { name: string; id: number; creature?: Creature } {
  if (riders.length === 0) return { name: titan.name, id: titan.id, creature: titan };
  const rider = riders[world.tick % riders.length];
  return { name: rider.name, id: rider.id, creature: rider };
}

/** One tick of gunnery for every carried fort. Costs one spatial query per fort that has any cannons. */
export function updateCannons(tick: Tick): void {
  const { world } = tick;
  if (world.forts.length === 0) return;
  let titans: Map<number, Creature> | null = null;
  let riders: Map<number, Creature[]> | null = null;
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    if (!titans) {
      titans = new Map();
      riders = new Map();
      for (const c of world.creatures) {
        if (c.form === 'titan' && c.health > 0) titans.set(c.id, c);
        else if (c.form === 'builder' && c.rideOn != null && c.health > 0) {
          const list = riders.get(c.rideOn);
          if (list) list.push(c); else riders.set(c.rideOn, [c]);
        }
      }
    }
    const t = titans.get(f.carrierId);
    if (!t) continue;
    const n = cannonCount(f, t.genome.size);
    if (n === 0) continue;
    const r = radiusOf(t.genome);
    const range = CANNON_RANGE + r;
    // A new cannon starts partway through its cooldown, so a fort does not fire all its guns at once.
    const shots = (f.shots ??= []);
    for (let i = shots.length; i < n; i++) shots[i] = world.tick - CANNON_COOLDOWN + (i * 7) % CANNON_COOLDOWN;
    const targets = tick.creatures.query(t.x, t.y, range).filter(isCannonTarget);
    if (targets.length === 0) continue;
    for (let i = 0; i < n; i++) {
      if (world.tick - shots[i] < CANNON_COOLDOWN) continue;
      let target: Creature | undefined;
      let best = Infinity;
      for (const o of targets) {
        if (o.health <= 0) continue;
        const d = dist(t, o);
        if (d < best) [target, best] = [o, d];
      }
      if (!target) break;
      shots[i] = world.tick;
      const spot = cannonSpot(i, r);
      const mx = t.x + spot.dx, my = t.y + spot.dy;
      world.effects.push({ kind: 'cannonball', x: mx, y: my, tx: target.x, ty: target.y, radius: 5, age: 0, duration: 10 });
      world.effects.push({ kind: 'dust', x: mx, y: my, radius: 12, age: 0, duration: 16 });
      target.health = Math.max(target.protected ? 0.1 : 0, target.health - CANNON_DAMAGE);
      target.mood = 'hurt';
      if (target.health > 0) continue;
      tick.causes.set(target.id, 'eaten');
      const who = gunner(world, t, riders!.get(t.id) ?? []);
      if (who.creature) who.creature.kills++;
      emit(world, {
        kind: 'kill', detail: 'cannon', actor: who.name, actorId: who.id, target: target.name, targetId: target.id,
        speciesId: who.creature?.speciesId,
      });
    }
  }
}
