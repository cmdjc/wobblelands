/**
 * Carnivore packs that hunt a titan together. Hungry carnivores near a titan gather into a pack once there are enough
 * of them to matter; members commit to the titan for a while, walk up and bite. Deterministic: no random numbers.
 */
import { BRAIN_OUTPUTS } from '../core/types';
import type { Creature, World } from '../core/types';
import { clamp } from '../core/rng';
import { emit } from './events';
import { CARNIVORE_DIET, SNACK_HUNGER, mobNeeded, steer } from './forms';
import { maxEnergy, radiusOf } from './lifecycle';

/** Fewest hungry carnivores that can make a pack, however small the titan. */
export const PACK_MIN = 5;
/** Carnivores this close to a titan's edge may join. */
export const PACK_GATHER = 800;
/** Ticks a pack hunts before it gives up. */
export const PACK_TTL = 900;
/** Fewest members left before a pack falls apart. */
export const PACK_KEEP = 3;
/** Members that have eaten above this share of their energy leave the pack. */
export const PACK_SATED = 0.75;
/** A titan is checked for a pack to form this often (ticks, staggered by id). */
export const PACK_INTERVAL = 60;
/** Ticks after a pack forms before the same titan can draw another. */
export const PACK_COOLDOWN = 3000;
/** Share of mobNeeded a pack needs before it forms. */
export const PACK_SHARE = 0.7;

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Hungry carnivores needed near a titan of this size before they gang up on it. */
export const packNeeded = (titanSize: number) => Math.max(PACK_MIN, Math.ceil(PACK_SHARE * mobNeeded(titanSize)));

/** Whether c is the sort that joins a pack: a brute, or a blob with a carnivore's diet. */
export const isCarnivore = (c: Creature) =>
  c.health > 0 && c.rideOn == null && (c.form === 'brute' || (c.form === 'blob' && c.genome.diet >= CARNIVORE_DIET));

const leave = (c: Creature) => { delete c.pack; delete c.packTarget; delete c.packUntil; };

/** Puts the members in one pack, led by the biggest (ties: lowest id), hunting the titan until `until`. Returns the leader. */
export function formPack(world: World, members: Creature[], titan: Creature, ttl = PACK_TTL, announce = true): Creature {
  let leader = members[0];
  for (const m of members) if (m.genome.size > leader.genome.size || (m.genome.size === leader.genome.size && m.id < leader.id)) leader = m;
  titan.packedAt = world.tick;
  for (const m of members) { m.pack = leader.id; m.packTarget = titan.id; m.packUntil = world.tick + ttl; }
  if (announce) emit(world, { kind: 'pack', detail: 'formed', actor: leader.name, actorId: leader.id, target: titan.name, targetId: titan.id, speciesId: leader.speciesId, value: members.length });
  return leader;
}

/**
 * One tick of pack bookkeeping, before anyone moves: members whose titan is gone, whose hunt has run out or who have
 * eaten their fill leave; packs left with too few members fall apart; and, once per PACK_INTERVAL per titan, hungry
 * carnivores near a titan form a new pack if there are enough of them. Returns the living titans by id.
 */
export function updatePacks(world: World): Map<number, Creature> {
  const titans = new Map<number, Creature>();
  for (const c of world.creatures) if (c.form === 'titan' && c.health > 0) titans.set(c.id, c);
  let members: Map<number, number> | null = null;
  let any = false;
  for (const c of world.creatures) {
    if (c.pack === undefined) continue;
    any = true;
    // Hunters are on a mission: they only stop when the hunt does.
    const sated = !c.hunter && c.energy > PACK_SATED * maxEnergy(c.genome);
    if (c.health <= 0 || !titans.has(c.packTarget ?? -1) || world.tick >= (c.packUntil ?? 0) || sated) { leave(c); continue; }
    members ??= new Map();
    members.set(c.pack, (members.get(c.pack) ?? 0) + 1);
  }
  if (any && members) {
    for (const c of world.creatures) if (c.pack !== undefined && (members.get(c.pack) ?? 0) < PACK_KEEP) leave(c);
  } else if (any) {
    for (const c of world.creatures) if (c.pack !== undefined) leave(c);
  }

  // Formation: only on a titan's own staggered tick, with one pass over the creatures shared by all titans due now.
  let due: Creature[] | null = null;
  for (const t of titans.values()) {
    if ((world.tick + t.id) % PACK_INTERVAL === 0 && world.tick - (t.packedAt ?? -PACK_COOLDOWN) >= PACK_COOLDOWN) (due ??= []).push(t);
  }
  if (!due) return titans;
  const hungry: Creature[] = [];
  for (const c of world.creatures) {
    if (c.pack === undefined && isCarnivore(c) && c.energy < SNACK_HUNGER * maxEnergy(c.genome)) hungry.push(c);
  }
  if (hungry.length < PACK_MIN) return titans;
  const taken = new Set<number>();
  for (const t of due) {
    const reach = radiusOf(t.genome) + PACK_GATHER;
    const near = hungry.filter((c) => !taken.has(c.id) && dist(c, t) - radiusOf(c.genome) <= reach);
    if (near.length < packNeeded(t.genome.size)) continue;
    for (const c of near) taken.add(c.id);
    formPack(world, near, t);
  }
  return titans;
}

/**
 * A pack member's turn: walk straight at the titan and bite it, but only once enough of the mob is touching it for
 * bites to count (a bite that does nothing still costs the biter). Overrides the brain's steering.
 */
export function packDrive(c: Creature, titan: Creature, touching = Infinity): void {
  const gap = dist(c, titan) - radiusOf(titan.genome) - radiusOf(c.genome);
  c.outputs[OUT.eat] = 1;
  steer(c, titan.x, titan.y);
  if (gap <= 2) c.outputs[OUT.thrust] = -1;
  c.outputs[OUT.attack] = gap <= 12 && touching >= mobNeeded(titan.genome.size) ? 1 : -1;
}

/** Chance, at each arrival check, that titan hunters turn up (when a titan is old enough and nobody is hunting). */
export const HUNTER_ODDS = 0.04;
/** A titan must have lived this many ticks before word of it reaches the carnivores. */
export const HUNTER_AGE = 3000;
/** Fewest and most hunters in a party, and how far from the titan they start. */
export const HUNTER_MIN = 12;
export const HUNTER_MAX = 30;
export const HUNTER_DISTANCE = 800;
/** Ticks the hunters' pack hunts for. */
export const HUNTER_TTL = 2400;

export const HUNTER_SURPLUS = 1.5;
/** Hunters sent after a titan of this size: a good deal more than a mob needs to bite it. */
export const hunterCount = (titanSize: number) => clamp(Math.ceil(HUNTER_SURPLUS * mobNeeded(titanSize)), HUNTER_MIN, HUNTER_MAX);

/** The titan the hunters would go after: the biggest that is old enough (ties: lowest id), or undefined. */
export function huntedTitan(world: World): Creature | undefined {
  let best: Creature | undefined;
  for (const c of world.creatures) {
    if (c.form !== 'titan' || c.health <= 0 || c.age < HUNTER_AGE) continue;
    if (!best || c.genome.size > best.genome.size) best = c;
  }
  return best;
}

/** Whether any pack is hunting, or any hunter is still alive. */
export const hunting = (world: World) => world.creatures.some((c) => c.pack !== undefined || c.hunter);
