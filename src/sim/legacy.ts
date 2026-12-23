/** A titan's legacy: its record in the hall of fame, and the memorial builders raise when it dies. */
import { WORLD_H, WORLD_W } from '../core/config';
import type { Creature, DeathCause, Monument, TitanRecord, World } from '../core/types';
import { radiusOf } from './lifecycle';
import { isBlocked, terrainAt } from './terrain';

/** Titan records kept (the living and the latest dead). */
export const MAX_RECORDS = 40;
/** Memorials kept. */
export const MAX_MONUMENTS = 8;
/** Blocks a monument needs: 24 plus 2 per point of the titan's size. */
export const monumentBlocks = (size: number, grandfather = false): number => (grandfather ? 60 : Math.ceil(24 + 2 * size));
/** Ticks after which an unbuilt monument is given up on by builders. */
export const MONUMENT_PATIENCE = 6000;

export const recordOf = (world: World, id: number): TitanRecord | undefined => world.titanRecords?.find((r) => r.id === id);

/** A newborn titan enters the hall of fame. */
export function startRecord(world: World, c: Creature): void {
  const list = (world.titanRecords ??= []);
  list.push({ id: c.id, name: c.name, born: world.tick, size: c.genome.size, babies: 0, kills: 0, forts: 0, ...(c.tribe ? { tribe: c.tribe } : {}) });
  while (list.length > MAX_RECORDS) {
    // The oldest of the dead go first; if everyone is alive, the oldest.
    let drop = list.findIndex((r) => r.died !== undefined);
    if (drop < 0) drop = 0;
    list.splice(drop, 1);
  }
}

export function notePeak(world: World, c: Creature): void {
  const r = recordOf(world, c.id);
  if (r && c.genome.size > r.size) r.size = c.genome.size;
}
export function noteBaby(world: World, id: number): void {
  const r = recordOf(world, id);
  if (r) r.babies++;
}
export function noteFort(world: World, id: number): void {
  const r = recordOf(world, id);
  if (r) r.forts++;
}

/** A dry spot at or near (x, y) for a memorial. */
function dryNear(world: World, x: number, y: number): { x: number; y: number } {
  const ok = (px: number, py: number) => px > 30 && py > 30 && px < WORLD_W - 30 && py < WORLD_H - 30
    && !isBlocked(world.terrain, px, py) && terrainAt(world.terrain, px, py) !== 'water';
  if (ok(x, y)) return { x, y };
  for (const r of [60, 120, 200, 300]) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (ok(px, py)) return { x: px, y: py };
    }
  }
  return { x: Math.min(WORLD_W - 30, Math.max(30, x)), y: Math.min(WORLD_H - 30, Math.max(30, y)) };
}

/** Where and how big titans that died lately stood, for the fort they carried (not saved: only the tick of death matters). */
const fallen = new WeakMap<World, Map<number, { x: number; y: number; r: number }>>();
export function fallenTitan(world: World, id: number): { x: number; y: number; r: number } | undefined {
  return fallen.get(world)?.get(id);
}
export function forgetFallen(world: World, id: number): void { fallen.get(world)?.delete(id); }

/** A titan has died: its record is closed and a monument site is marked where it fell. */
export function titanDied(world: World, c: Creature, cause: DeathCause): void {
  if (world.rivals) {
    let m = fallen.get(world);
    if (!m) fallen.set(world, (m = new Map()));
    if (m.size > 16) m.clear();
    m.set(c.id, { x: c.x, y: c.y, r: radiusOf(c.genome) });
  }
  const r = recordOf(world, c.id);
  if (r) {
    r.died = world.tick;
    r.cause = cause;
    r.kills = c.kills;
    r.size = Math.max(r.size, c.genome.size);
    if (c.grandfather) r.grandfather = true;
  }
  const list = (world.monuments ??= []);
  const at = dryNear(world, c.x, c.y);
  list.push({ id: world.nextId++, x: at.x, y: at.y, name: c.name, size: c.genome.size, blocks: 0, built: false, born: world.tick, ...(c.grandfather ? { grandfather: true as const } : {}), ...(c.tribe ? { tribe: c.tribe } : {}) });
  while (list.length > MAX_MONUMENTS) {
    // Over the cap: an unbuilt site goes before a finished landmark, the oldest first.
    let drop = list.findIndex((m, i) => !m.built && i < list.length - 1);
    if (drop < 0) drop = 0;
    list.splice(drop, 1);
  }
}

/** A monument builders still work on: not built, and younger than MONUMENT_PATIENCE. */
export const active = (world: World, m: Monument): boolean => !m.built && world.tick - m.born < MONUMENT_PATIENCE;
