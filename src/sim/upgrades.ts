/**
 * Cannon upgrades: each carried fort has a tech level (0..4) on three tracks. Range lengthens every cannon's reach, rate
 * shortens its reload, armor cuts the damage enemy cannons do to the titan carrying the fort. The builders aboard buy
 * levels out of the fort's own blocks, on the track the fort's recent fights call for. Pure helpers plus one periodic
 * step; deterministic, no random numbers.
 */
import { BLOCKS } from '../core/types';
import type { Block, Creature, Fort, World } from '../core/types';
import { carriedForts, fortCapacityOf } from './crew';
import { addBlocks, blockCount, fortBlocks, READY_BLOCKS } from './forts';
import { once } from './lifecycle';
import { tribeOf } from './tribe';

export const UPGRADE_TRACKS = ['range', 'rate', 'armor'] as const;
export type UpgradeTrack = (typeof UPGRADE_TRACKS)[number];
export const MAX_UPGRADE = 4;
/** Range grows by this share of the base per level, reload shrinks and incoming titan damage shrinks by these shares. */
export const RANGE_PER_LEVEL = 0.15;
export const RATE_PER_LEVEL = 0.12;
export const ARMOR_PER_LEVEL = 0.12;
/** Fort sizes (blocks) that gate levels 1..4. */
export const UPGRADE_GATES = [READY_BLOCKS, 12, 24, 30] as const;
/** Ticks between a fort's purchase checks. */
export const UPGRADE_INTERVAL = 300;
/** Ticks a hit or a duel shot counts as recent need. */
export const UPGRADE_MEMORY = 3000;

export const levelOf = (f: Fort | undefined, track: UpgradeTrack): number => f?.upgrades?.[track] ?? 0;
/** Multiplier on the cannon range. */
export const rangeFactor = (f: Fort): number => 1 + RANGE_PER_LEVEL * levelOf(f, 'range');
/** Multiplier on the reload time. */
export const reloadFactor = (f: Fort): number => 1 - RATE_PER_LEVEL * levelOf(f, 'rate');
/** Multiplier on the damage enemy cannons do to a titan carrying this fort. */
export const armorFactor = (f: Fort): number => 1 - ARMOR_PER_LEVEL * levelOf(f, 'armor');
/** Blocks level `level` of one track costs. */
export const upgradeCost = (level: number): number => 3 * level;
/** Blocks a fort needs before it may buy `level`. */
export const upgradeGate = (level: number): number => UPGRADE_GATES[level - 1] ?? Infinity;
/** The highest tier (0..4) among the fort's tracks, for looks. */
export const topLevel = (f: Fort): number => Math.max(levelOf(f, 'range'), levelOf(f, 'rate'), levelOf(f, 'armor'));
/** The damage factor for a titan hit by cannons: its best armour among the forts on its back. */
export function titanArmor(world: World, titanId: number): number {
  let k = 1;
  for (const f of world.forts) if (f.carrierId === titanId) k = Math.min(k, armorFactor(f));
  return k;
}

/**
 * Whether the fort could buy the next level of a track now: the level exists, the size gate is met, and `keep` blocks
 * remain (at least READY_BLOCKS; the crew's own purchases keep the fort's full capacity, so only surplus is spent).
 */
export function canUpgrade(f: Fort, track: UpgradeTrack, keep = READY_BLOCKS): boolean {
  const next = levelOf(f, track) + 1;
  if (next > MAX_UPGRADE) return false;
  const b = fortBlocks(f);
  return b >= upgradeGate(next) && b - upgradeCost(next) >= Math.max(keep, READY_BLOCKS);
}

/** Takes n blocks out of the fort, always from the kind it has most of (ties: wood, stone, leaf). */
function spend(f: Fort, n: number): void {
  for (let i = 0; i < n; i++) {
    let best: Block = BLOCKS[0];
    for (const k of BLOCKS) if (blockCount(f, k) > blockCount(f, best)) best = k;
    addBlocks(f, best, -1);
  }
}

/** Buys the next level of a track, paying from the fort's blocks. Returns the new level, or 0 if it could not. */
export function buyUpgrade(f: Fort, track: UpgradeTrack, keep = READY_BLOCKS): number {
  if (!canUpgrade(f, track, keep)) return 0;
  const next = levelOf(f, track) + 1;
  spend(f, upgradeCost(next));
  (f.upgrades ??= { range: 0, rate: 0, armor: 0 })[track] = next;
  return next;
}

/** A capture keeps half of every track, rounded down. */
export function halveUpgrades(f: Fort): void {
  if (f.upgrades) {
    for (const t of UPGRADE_TRACKS) f.upgrades[t] = Math.floor(f.upgrades[t] / 2);
    if (UPGRADE_TRACKS.every((t) => f.upgrades![t] === 0)) delete f.upgrades;
  }
  delete f.battle;
}

/** The titan carrying f was hit by an enemy cannon. */
export const noteHit = (world: World, titanId: number): void => {
  for (const f of world.forts) if (f.carrierId === titanId) (f.battle ??= {}).hit = world.tick;
};
/** A cannon of the fort on titan `titanId` hit an enemy titan. */
export const noteShot = (world: World, titanId: number): void => {
  for (const f of world.forts) if (f.carrierId === titanId) (f.battle ??= {}).shot = world.tick;
};

/** The track the fort's crew would buy next, or null if none can be bought. */
export function wantedTrack(world: World, f: Fort, keep = READY_BLOCKS): UpgradeTrack | null {
  const recent = (t: number | undefined) => t !== undefined && world.tick - t <= UPGRADE_MEMORY;
  const hit = recent(f.battle?.hit);
  const duel = hit || recent(f.battle?.shot);
  let best: UpgradeTrack | null = null, bestScore = Infinity;
  for (const t of UPGRADE_TRACKS) {
    if (!canUpgrade(f, t, keep)) continue;
    // A hit on the titan tips the choice to armor (first), a duel to range and rate; ties go in track order.
    const bonus = t === 'armor' ? (hit ? 1.5 : 0) : duel ? 1 : 0;
    const score = levelOf(f, t) - bonus;
    if (score < bestScore) [best, bestScore] = [t, score];
  }
  return best;
}

/** Every fort is looked at once per UPGRADE_INTERVAL ticks (staggered by id); its crew buy at most one level. */
export function updateUpgrades(world: World): void {
  if (world.forts.length === 0) return;
  let crew: Set<number> | null = null;
  for (const f of world.forts) {
    if (f.carrierId === null || (world.tick + f.id) % UPGRADE_INTERVAL !== 0) continue;
    if (!crew) {
      crew = new Set();
      for (const c of world.creatures) if (c.form === 'builder' && c.rideOn != null && c.health > 0) crew.add(c.rideOn);
    }
    if (!crew.has(f.carrierId)) continue;
    const titan = world.creatures.find((c: Creature) => c.id === f.carrierId);
    if (!titan) continue;
    // Spare blocks are those beyond what the titan's fort can hold when full: the crew never spend blocks the fort still needs.
    const keep = fortCapacityOf(titan, carriedForts(world, titan).length);
    const track = wantedTrack(world, f, keep);
    if (!track) continue;
    const level = buyUpgrade(f, track, keep);
    if (level === 0) continue;
    once(world, 'build:upgrade', { kind: 'build', detail: 'upgrade', value: tribeOf(f), actor: titan.name, actorId: f.carrierId, target: track });
  }
}
