/**
 * The cannons on a carried fort. Every cannon fires on its own cooldown at the nearest brute or hungry carnivore near
 * the titan; the ball flies for CANNONBALL_FLIGHT ticks and hurts the target only if it is still near the aimed point
 * when it lands. Deterministic: no random numbers.
 */
import { CANNONBALL_FLIGHT, CANNONBALL_LIFE } from '../core/config';
import type { Creature, Fort, Strike, World } from '../core/types';
import type { Tick } from './actions';
import { emit } from './events';
import { CARNIVORE_DIET } from './forms';
import { GRANDFATHER_FORT_CAPACITY, fortCapacity } from './crew';
import { BODY_PER_SIZE, WEAR_PER_SHOT, addWear, fortBlocks, fortHalf, wearOf } from './forts';
import { carriedHalfPx, carriedScale, fortSlot, longCannonSlot } from './titanbody';
import { maxEnergy, radiusOf } from './lifecycle';
import { noteDuelHit } from './duel';
import { tribeOf } from './tribe';
import { noteHit, noteShot, rangeFactor, reloadFactor, titanArmor, topLevel } from './upgrades';

/** Ticks between shots from one cannon. */
export const CANNON_COOLDOWN = 45;
/** A kept-up fort (no wear) fires this much faster; a neglected one (wear above WEAR_NEGLECT) this much slower. */
export const WELL_KEPT_BONUS = 0.15;
export const WEAR_NEGLECT = 0.8;
export const NEGLECT_RATE = 0.75;
/** Ticks between shots from one cannon of this fort: 15% shorter with no wear, and a quarter slower past 0.8 wear. */
export function cannonCooldown(f: Fort): number {
  const w = wearOf(f);
  return CANNON_COOLDOWN * reloadFactor(f) * (1 - WELL_KEPT_BONUS * (1 - w)) / (w > WEAR_NEGLECT ? NEGLECT_RATE : 1);
}
/** How far past the titan's body a cannon reaches. */
export const CANNON_RANGE = 220;
/** Health a cannonball takes, brutes' armour or not. */
export const CANNON_DAMAGE = 0.12;
/** Health a cannonball takes from a titan (the other tribe's): less than a brute's, or a duel of two titans would be over in a minute. */
export const CANNON_TITAN_DAMAGE = 0.04;
/** A carnivore below this share of its energy is hungry enough to be shot. */
export const CANNON_HUNGRY = 0.6;
/** A ball lands harmlessly unless its target is within this many units of the aimed point. */
export const CANNON_HIT_RADIUS = 40;
/** One cannon for this many blocks. */
export const BLOCKS_PER_CANNON = 8;


/** Cannons on a fort carried by a titan of this size: one per eight blocks, at most one more than the size. */
export const cannonCount = (f: Fort, titanSize: number) =>
  Math.max(0, Math.min(Math.floor(fortBlocks(f) / BLOCKS_PER_CANNON), 1 + Math.floor(titanSize)));

/** Slots around the fort's wall, in firing order: any prefix is spread evenly (twelve slots, 30 degrees apart). */
const SLOT_ORDER = [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11];

/** A cannon on the fort's wall, as offsets from the titan's centre. All of it lies inside the fort's square outline. */
export interface CannonLayout {
  /** Carriage centre. */
  cx: number; cy: number;
  /** Muzzle tip, where the ball leaves. */
  mx: number; my: number;
  /** Outward direction, from the fort's centre (world angle: slot angle plus the titan's heading). */
  angle: number;
  /** Drawing unit: half the fort's side, in px. */
  unit: number;
}

/** Muzzle tip, past the carriage centre, in units of half the fort's side. */
export const MUZZLE_REACH = 0.14;

/**
 * Where cannon i sits on the fort carried by a titan facing `heading`, whose footprint has half-side `half` in px.
 * The fort sits at the middle of the back and turns with the titan, so the slots are laid out in the titan's own
 * frame and then rotated. Fixed by number so it never jitters.
 */
export function cannonLayout(i: number, _r: number, half: number, heading = 0): CannonLayout {
  const slot = (SLOT_ORDER[i % 12] * 30 + 15) * Math.PI / 180;
  const c = Math.cos(slot), s = Math.sin(slot);
  const edge = half / Math.max(Math.abs(c), Math.abs(s)); // distance from the centre to the outline along this angle
  const d = 0.8 * edge;
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const at = (dist: number): [number, number] => [(c * dist) * ch - (s * dist) * sh, (c * dist) * sh + (s * dist) * ch];
  const [cx, cy] = at(d);
  const [mx, my] = at(d + MUZZLE_REACH * half);
  return { cx, cy, mx, my, angle: slot + heading, unit: half };
}

/**
 * Where cannon i's muzzle is, as an offset from the titan's centre. `half` is the fort's half-side in px; without it
 * the fort is taken as fully grown.
 */
export function cannonSpot(
  i: number, r: number, half = fortHalf(Infinity, 1) * carriedScale(r), heading = 0,
): { dx: number; dy: number; angle: number } {
  const l = cannonLayout(i, r, half, heading);
  return { dx: l.mx, dy: l.my, angle: l.angle };
}

/** Half-side in px of the fort carried by a titan of this size (the footprint stops growing at half capacity). */
export const carriedHalf = (f: Fort, titanSize: number, grandfather = false) =>
  carriedHalfPx(fortBlocks(f), grandfather ? GRANDFATHER_FORT_CAPACITY : fortCapacity(titanSize), BODY_PER_SIZE * titanSize, grandfather);

/**
 * Where cannon i stands on fort f carried by a titan of this size facing `heading`, as offsets from the titan's centre
 * (a legacy grandfather's fort ignores its slot offset here). A long fort's cannons are spread round its whole wall (`single`
 * says a grandfather's is one long fort); only an old world's several small square forts keep the old square layout. The sim's shot origin and the drawing both use this.
 */
export function fortCannonLayout(f: Fort, titanSize: number, grandfather: boolean, i: number, heading = 0, single = false): CannonLayout {
  const tr = BODY_PER_SIZE * titanSize;
  if (grandfather && !single) return cannonLayout(i, tr, carriedHalf(f, titanSize, true), heading);
  const l = longCannonSlot(i, fortBlocks(f), fortCapacity(titanSize), tr, grandfather);
  const c = Math.cos(heading), s = Math.sin(heading);
  const rot = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c];
  const [cx, cy] = rot(l.cx, l.cy), [mx, my] = rot(l.mx, l.my);
  return { cx, cy, mx, my, angle: Math.atan2(l.ny, l.nx) + heading, unit: l.unit };
}

/**
 * Whether the crew of a fort of this tribe would shoot c: a brute, a carnivore that is hungry or in the middle of a bite, or a
 * titan or builder of the other tribe (builders aboard a titan are out of reach). Their own tribe is never a target.
 */
export const isCannonTarget = (c: Creature, tribe = 0) =>
  c.health > 0 && c.rideOn == null
  && (c.form === 'brute'
    || (c.form === 'blob' && c.genome.diet >= CARNIVORE_DIET
      && (c.mood === 'attacking' || c.energy < CANNON_HUNGRY * maxEnergy(c.genome)))
    || ((c.form === 'titan' || c.form === 'builder') && tribeOf(c) !== tribe));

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
  const slotOf = new Map<number, number>();
  const carriedCount = new Map<number, number>();
  for (const f of world.forts) if (f.carrierId !== null) carriedCount.set(f.carrierId, (carriedCount.get(f.carrierId) ?? 0) + 1);
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    const slot = slotOf.get(f.carrierId) ?? 0;
    slotOf.set(f.carrierId, slot + 1);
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
    const many = carriedCount.get(f.carrierId) ?? 1;
    const r = radiusOf(t.genome);
    const range = CANNON_RANGE * rangeFactor(f) + r;
    // A new cannon starts partway through its cooldown, so a fort does not fire all its guns at once.
    const shots = (f.shots ??= []);
    for (let i = shots.length; i < n; i++) shots[i] = world.tick - CANNON_COOLDOWN + (i * 7) % CANNON_COOLDOWN;
    const tribe = tribeOf(t);
    const targets = tick.creatures.query(t.x, t.y, range).filter((o) => isCannonTarget(o, tribe));
    if (targets.length === 0) continue;
    const cooldown = cannonCooldown(f);
    for (let i = 0; i < n; i++) {
      if (world.tick - shots[i] < cooldown) continue;
      let target: Creature | undefined;
      let best = Infinity;
      for (const o of targets) {
        if (o.health <= 0) continue;
        const d = dist(t, o);
        if (d < best) [target, best] = [o, d];
      }
      if (!target) break;
      shots[i] = world.tick;
      addWear(f, WEAR_PER_SHOT);
      const spot = fortCannonLayout(f, t.genome.size, !!t.grandfather, i, t.heading, many === 1);
      const at = t.grandfather && many > 1 ? fortSlot(slot, BODY_PER_SIZE * t.genome.size, t.heading) : { dx: 0, dy: 0 };
      const mx = t.x + at.dx + spot.mx, my = t.y + at.dy + spot.my;
      const who = gunner(world, t, riders!.get(t.id) ?? []);
      world.effects.push({ kind: 'cannonball', x: mx, y: my, tx: target.x, ty: target.y, radius: 5, age: 0, duration: CANNONBALL_LIFE, ...(topLevel(f) > 0 ? { tier: topLevel(f) } : {}) });
      world.effects.push({ kind: 'dust', x: mx, y: my, radius: 12, age: 0, duration: 16 });
      (world.strikes ??= []).push({
        kind: 'cannon', x: target.x, y: target.y, targetId: target.id, gunnerId: who.id, shooterId: t.id,
        due: world.tick + CANNONBALL_FLIGHT, ...(tribe ? { tribe } : {}),
      });
    }
  }
}

/** A cannonball lands: it hurts its target if the target is still close to where it was aimed. */
export function strikeCannon(tick: Tick, s: Strike): void {
  const { world } = tick;
  const target = world.creatures.find((c) => c.id === s.targetId);
  if (!target || target.health <= 0 || dist(target, s) > CANNON_HIT_RADIUS) return;
  // No friendly fire: a ball never hurts the tribe that fired it.
  if ((target.form === 'titan' || target.form === 'builder') && tribeOf(target) === tribeOf(s)) return;
  target.health = Math.max(target.protected ? 0.1 : 0, target.health - (target.form === 'titan' ? CANNON_TITAN_DAMAGE * titanArmor(world, target.id) : CANNON_DAMAGE));
  target.mood = 'hurt';
  if (target.form === 'titan') {
    noteDuelHit(world, world.creatures.find((c) => c.id === s.shooterId), tribeOf(s), target);
    noteHit(world, target.id);
    if (s.shooterId !== undefined) noteShot(world, s.shooterId);
  }
  if (target.health > 0) return;
  tick.causes.set(target.id, target.form === 'titan' ? 'rival' : 'eaten');
  const gunnerCreature = world.creatures.find((c) => c.id === s.gunnerId && c.health > 0);
  if (gunnerCreature) gunnerCreature.kills++;
  emit(world, {
    kind: 'kill', detail: 'cannon', actor: gunnerCreature?.name ?? world.lineage[s.gunnerId ?? -1]?.name ?? 'Someone aboard',
    actorId: s.gunnerId, target: target.name, targetId: target.id, speciesId: gunnerCreature?.speciesId,
  });
}
