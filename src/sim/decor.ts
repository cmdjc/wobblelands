/**
 * Fort decor: banners, gardens, lanterns and a campfire that builders add as a fort grows. Pure and derived: nothing is
 * stored in the world and nothing draws a random number; every choice is a hash of the fort's id, so a fort looks the same
 * on every machine and every frame. A decorated carried fort gives its crew a small morale bonus (see moraleOf).
 */
import type { Creature, Fort, World } from '../core/types';
import { carriedForts, fortCapacityOf } from './crew';
import { fortBlocks, wearOf } from './forts';
import {
  fortHalfWidthAt, fortRim, fortTowerCount, fortTowers, longCannonSlot, longFortDims, rimAt, BIG_SLOTS,
} from './titanbody';

/** A day lasts this many ticks (a 2400-tick year is eight days); the last NIGHT_SHARE of it is night. */
export const DAY_TICKS = 300;
export const NIGHT_SHARE = 0.35;
/** Whether it is night at this world tick. */
export const isNight = (tick: number): boolean => (((tick % DAY_TICKS) + DAY_TICKS) % DAY_TICKS) / DAY_TICKS >= 1 - NIGHT_SHARE;
/** How dark it is, 0 (day) to 1 (deep night): dusk takes the 0.1 of a day before night falls, dawn the last 0.05. Render only. */
export function nightness(tick: number): number {
  const f = (((tick % DAY_TICKS) + DAY_TICKS) % DAY_TICKS) / DAY_TICKS;
  const start = 1 - NIGHT_SHARE;
  if (f < start - 0.1) return 0;
  if (f < start) return (f - (start - 0.1)) / 0.1;
  if (f < 0.95) return 1;
  return Math.min(1, (1 - f) / 0.05);
}

/** Blocks at which each kind of decor begins, and its caps. */
export const BANNER_FROM = 12;
export const GARDEN_FROM = 24;
export const GARDEN_PER = 12;
export const LANTERN_FROM = 30;
export const CAMPFIRE_FROM = 18;
export const CAMPFIRE_CREW = 4;
export const PENNANT_PER = 8;
export const MAX_BANNERS = 12;
export const MAX_GARDENS = 6;
export const MAX_LANTERNS = 8;
/** Level 2 from this many blocks; level 3 from this too, with at least half the capacity filled and CAMPFIRE_CREW riders. */
export const LEVEL2_FROM = 30;
/** Morale: each level of decor is worth this share of extra healing and breeding readiness (level 3: +15%). */
export const MORALE_PER_LEVEL = 0.05;
/** Decor keeps this far (in half-widths of the fort) from every cannon. */
export const DECOR_CLEAR = 0.28;

export interface Decor {
  banners: number; gardens: number; lanterns: number; campfire: boolean;
  /** 0..3: which banner shape and plants this fort favours, from its id. */
  style: number;
  /** 0..3: how decorated, for the morale bonus. */
  level: number;
  /** 0..1: how green the gardens are (tended by a farm hand, kept up). */
  lush: number;
  /** The fort id's hash, for placement. */
  seed: number;
}

/** A well-mixed 32-bit hash of an integer (pure; not the world RNG). */
export function hash32(n: number): number {
  let h = (n | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const unit = (n: number): number => hash32(n) / 4294967296;

/**
 * What a fort carries: banners (one per keep and tower, and a pennant every PENNANT_PER blocks past 12) from 12 blocks,
 * gardens from 24 (one per 12 blocks, one more if a farm hand rides), lanterns on the towers from 30, a campfire from 18
 * with four riders. `crew` is the riders aboard, `farmers` those of them with the farm job.
 */
export function decorOf(f: Fort, crew: number, capacity: number, farmers = 0): Decor {
  const b = fortBlocks(f);
  const seed = hash32(f.id);
  const style = seed & 3;
  if (b < BANNER_FROM) return { banners: 0, gardens: 0, lanterns: 0, campfire: false, style, level: 0, lush: 0, seed };
  const towers = fortTowerCount(b);
  const banners = Math.min(MAX_BANNERS, towers + Math.floor((b - BANNER_FROM) / PENNANT_PER));
  const lush = Math.min(1, 0.3 + (farmers > 0 ? 0.3 : 0) + 0.4 * (1 - Math.min(1, wearOf(f))));
  const gardens = b < GARDEN_FROM ? 0 : Math.min(MAX_GARDENS, 1 + Math.floor((b - GARDEN_FROM) / GARDEN_PER) + (farmers > 0 ? 1 : 0));
  const lanterns = b < LANTERN_FROM ? 0 : Math.min(MAX_LANTERNS, towers);
  const campfire = b >= CAMPFIRE_FROM && crew >= CAMPFIRE_CREW;
  const level = b >= LEVEL2_FROM && b >= 0.5 * capacity && crew >= CAMPFIRE_CREW ? 3 : b >= LEVEL2_FROM ? 2 : 1;
  return { banners, gardens, lanterns, campfire, style, level, lush, seed };
}

/** The morale factor of a decorated fort: 1 for none, up to 1.15. Applied to the crew's healing and breeding readiness. */
export const moraleOf = (d: Decor): number => 1 + MORALE_PER_LEVEL * d.level;

/** Morale by titan id for every titan carrying a single fort with decor (absent: none). A legacy multi-fort grandfather has none. */
export function moraleByTitan(world: World, crew: Map<number, number>): Map<number, number> {
  const out = new Map<number, number>();
  let titans: Map<number, Creature> | undefined;
  for (const f of world.forts) {
    if (f.carrierId === null || fortBlocks(f) < BANNER_FROM) continue;
    titans ??= new Map(world.creatures.filter((c) => c.form === 'titan').map((c) => [c.id, c]));
    const t = titans.get(f.carrierId);
    if (!t || carriedForts(world, t).length !== 1) continue;
    const m = moraleOf(decorOf(f, crew.get(t.id) ?? 0, fortCapacityOf(t, 1)));
    if (m > 1) out.set(t.id, m);
  }
  return out;
}

/** Whether a rider with a morale factor gets an extra tick off its breeding cooldown now: (m-1)*20 of every 20 ticks, no random draw. */
export const moraleBreedTick = (morale: number, tick: number, id: number): boolean =>
  (((tick + id) % 20) + 20) % 20 < Math.round((morale - 1) * 20);

// ----- placement -----
export interface DecorBanner { x: number; y: number; kind: 'keep' | 'tower' | 'rim' }
export interface DecorGarden { x: number; y: number; r: number; kind: 'bed' | 'tree' | 'cabbage'; v: number }
export interface DecorSlots {
  banners: DecorBanner[];
  gardens: DecorGarden[];
  /** On a tower (px, the titan's frame). */
  lanterns: { x: number; y: number; r: number }[];
  campfire: { x: number; y: number; r: number } | null;
}

/** The order the rim's twelve pennant spots fill: spread round the wall whatever the count. */
const PENNANT_ORDER = [3, 9, 6, 0, 1, 7, 4, 10, 2, 8, 5, 11];
const cache = new Map<string, DecorSlots>();

/**
 * Where a fort's decor goes, px in the titan's frame (+x toward the head): banners on the towers then pennants on the wall
 * between the cannons; lanterns on the towers; gardens on the deck, off the keep, towers, cannons and the spine; the
 * campfire on the spine beside the keep. Pure and cached; render and tests share it.
 */
export function decorSlots(blocks: number, capacity: number, tr: number, decor: Decor): DecorSlots {
  const key = `${Math.round(blocks)}|${capacity}|${Math.round(tr * 10)}|${decor.seed}|${decor.banners}|${decor.gardens}|${decor.lanterns}|${decor.campfire ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size > 200) cache.clear();
  const out = place(blocks, capacity, tr, decor);
  cache.set(key, out);
  return out;
}

function place(blocks: number, capacity: number, tr: number, decor: Decor): DecorSlots {
  const d = longFortDims(blocks, capacity, tr);
  const towers = fortTowers(blocks, capacity, tr);
  const keep = towers.find((t) => t.kind === 'keep');
  const big = tr >= 300;
  const nCannon = big ? BIG_SLOTS : 12;
  const cannons = Array.from({ length: nCannon }, (_, i) => longCannonSlot(i, blocks, capacity, tr, big));
  const clear = DECOR_CLEAR * d.hw;
  const rim = fortRim(blocks, capacity, tr);
  const offCannons = (x: number, y: number, extra = 0) => cannons.every((c) => Math.hypot(x - c.cx, y - c.cy) >= clear + extra);
  const offTowers = (x: number, y: number, extra = 0) => towers.every((t) => Math.hypot(x - t.x, y - t.y) > t.r * 1.25 + extra);
  const offKeep = (x: number, y: number, extra = 0) => !keep || Math.max(Math.abs(x - keep.x), Math.abs(y - keep.y)) > keep.r * 1.2 + 2 + extra;

  // banners: towers first (keep, then the order they were built), then pennants on the wall
  const banners: DecorBanner[] = [];
  for (const t of towers) if (banners.length < decor.banners) banners.push({ x: t.x, y: t.y, kind: t.kind === 'keep' ? 'keep' : 'tower' });
  const inset = 0.12 * d.hw;
  const cands: number[] = [];
  for (const o of PENNANT_ORDER) cands.push(o / 12);
  for (const o of PENNANT_ORDER) cands.push((o + 0.25) / 12);
  for (const fr of cands) {
    if (banners.length >= decor.banners) break;
    const p = rimAt(rim, fr);
    const x = p.x - p.nx * inset, y = p.y - p.ny * inset;
    if (!offCannons(x, y) || !offTowers(x, y) || banners.some((q) => Math.hypot(q.x - x, q.y - y) < 0.3 * d.hw)) continue;
    banners.push({ x, y, kind: 'rim' });
  }

  const lanterns = towers.slice(0, decor.lanterns).map((t) => ({ x: t.x, y: t.y, r: t.r }));

  // campfire: on the spine, a good way from the keep, at the first spot clear of towers
  let campfire: DecorSlots['campfire'] = null;
  if (decor.campfire) {
    const r = 0.12 * d.hw;
    search: for (const dy of [0, 0.3, -0.3]) {
      for (const f of [0.5, 0.62, 0.4, 0.72, 0.3, 0.82]) for (const side of [-1, 1]) {
        const x = d.cx + side * d.hl * f, y = dy * d.hw;
        if (Math.abs(y) + r > fortHalfWidthAt(d, x, tr) * 0.8) continue;
        if (cannons.every((c) => Math.hypot(x - c.cx, y - c.cy) >= 0.6 * clear + r) && offTowers(x, y, r * 0.5) && offKeep(x, y, r)) { campfire = { x, y, r }; break search; }
      }
    }
  }

  // gardens: a hashed scatter of deck spots, taken in order while they are free
  const gardens: DecorGarden[] = [];
  if (decor.gardens > 0) {
    const spots: [number, number, number][] = [];
    let i = 0;
    for (let u = -0.85; u <= 0.851; u += 0.1) {
      for (const v of [0.38, 0.55, 0.7]) for (const s of [-1, 1]) spots.push([u, v * s, unit(decor.seed * 977 + i++)]);
    }
    spots.sort((a, b) => a[2] - b[2]);
    for (const [u, v, h] of spots) {
      if (gardens.length >= decor.gardens) break;
      const x = d.cx + u * d.hl;
      const y = v * fortHalfWidthAt(d, x, tr);
      const r = 0.1 * d.hw;
      if (Math.abs(y) < 0.2 * d.hw + r * 0.0 || Math.abs(y) + r > fortHalfWidthAt(d, x, tr) * 0.88) continue;
      if (!offCannons(x, y, r) || !offTowers(x, y, r) || !offKeep(x, y, r)) continue;
      if (campfire && Math.hypot(x - campfire.x, y - campfire.y) < 0.35 * d.hw + r) continue;
      if (gardens.some((g) => Math.hypot(g.x - x, g.y - y) < 0.3 * d.hw)) continue;
      const k = gardens.length;
      gardens.push({ x, y, r, kind: (['bed', 'tree', 'cabbage'] as const)[(Math.floor(h * 3) + k) % 3], v: unit(decor.seed + k * 31) });
    }
  }
  return { banners, gardens, lanterns, campfire };
}
