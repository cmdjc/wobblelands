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
/** Gardens keep their own radius plus this (in half-widths) from every cannon. */
export const GARDEN_CLEAR = 0.1;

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
  const offTowers = (x: number, y: number, extra = 0) => towers.every((t) => Math.hypot(x - t.x, y - t.y) > t.r * 1.25 + extra);
  const offKeep = (x: number, y: number, extra = 0) => !keep || Math.max(Math.abs(x - keep.x), Math.abs(y - keep.y)) > keep.r * 1.2 + 2 + extra;

  // banners: towers first (keep, then the order they were built), then pennants on the wall
  const banners: DecorBanner[] = [];
  for (const t of towers) if (banners.length < decor.banners) banners.push({ x: t.x, y: t.y, kind: t.kind === 'keep' ? 'keep' : 'tower' });
  const inset = 0.12 * d.hw;
  // pennants: greedily the rim spot farthest from the cannons and the banners already up, so any count is spread
  const spots: { x: number; y: number; cd: number }[] = [];
  for (let i = 0; i < 96; i++) {
    const p = rimAt(rim, (i + 0.5) / 96);
    const x = p.x - p.nx * inset, y = p.y - p.ny * inset;
    if (!offTowers(x, y)) continue;
    spots.push({ x, y, cd: Math.min(...cannons.map((c) => Math.hypot(x - c.cx, y - c.cy))) });
  }
  while (banners.length < decor.banners) {
    let best = -1, bestScore = 0;
    spots.forEach((q, i) => {
      const bd = banners.reduce((m, o) => Math.min(m, Math.hypot(o.x - q.x, o.y - q.y)), Infinity);
      const score = Math.min(q.cd / clear, bd / (0.3 * d.hw));
      if (score >= 1 && score > bestScore) { best = i; bestScore = score; }
    });
    if (best < 0) break;
    banners.push({ x: spots[best].x, y: spots[best].y, kind: 'rim' });
    spots.splice(best, 1);
  }

  const lanterns = towers.slice(0, decor.lanterns).map((t) => ({ x: t.x, y: t.y, r: t.r }));

  // campfire: on the spine, a good way from the keep, at the first spot clear of towers
  let campfire: DecorSlots['campfire'] = null;
  if (decor.campfire) {
    const r = 0.15 * d.hw;
    search: for (const dy of [0, 0.3, -0.3, 0.5, -0.5]) {
      for (const f of [0.5, 0.62, 0.4, 0.72, 0.3, 0.82, 0.2, 0.9]) for (const side of [-1, 1]) {
        const x = d.cx + side * d.hl * f, y = dy * d.hw;
        if (Math.abs(y) + r > fortHalfWidthAt(d, x, tr) * 0.8) continue;
        if (cannons.every((c) => Math.hypot(x - c.cx, y - c.cy) >= 0.5 * clear + r) && offTowers(x, y, r * 0.5) && offKeep(x, y, r * 0.5)) { campfire = { x, y, r }; break search; }
      }
    }
  }

  // gardens: a hashed scatter of deck spots, taken in order while they are free
  const gardens: DecorGarden[] = [];
  if (decor.gardens > 0) {
    const spots: [number, number, number][] = [];
    let i = 0;
    for (let u = -0.9; u <= 0.901; u += 0.05) {
      for (const v of [0.3, 0.45, 0.6, 0.75]) for (const s of [-1, 1]) spots.push([u, v * s, unit(decor.seed * 977 + i++)]);
    }
    spots.sort((a, b) => a[2] - b[2]);
    for (const [u, v, h] of spots) {
      if (gardens.length >= decor.gardens) break;
      const x = d.cx + u * d.hl;
      const y = v * fortHalfWidthAt(d, x, tr);
      const r = 0.12 * d.hw;
      if (Math.abs(y) < 0.2 * d.hw + r * 0.0 || Math.abs(y) + r > fortHalfWidthAt(d, x, tr) * 0.88) continue;
      if (cannons.some((c) => Math.hypot(x - c.cx, y - c.cy) < r + GARDEN_CLEAR * d.hw) || !offTowers(x, y, r) || !offKeep(x, y, r)) continue;
      if (campfire && Math.hypot(x - campfire.x, y - campfire.y) < 0.35 * d.hw + r) continue;
      if (gardens.some((g) => Math.hypot(g.x - x, g.y - y) < 0.3 * d.hw)) continue;
      const k = gardens.length;
      gardens.push({ x, y, r, kind: (['bed', 'tree', 'cabbage'] as const)[(Math.floor(h * 3) + k) % 3], v: unit(decor.seed + k * 31) });
    }
  }
  return { banners, gardens, lanterns, campfire };
}

// ----- shelter placement -----
export interface CoverSlot { x: number; y: number; r: number }
const coverCache = new Map<string, CoverSlot[]>();

/**
 * Where a fort's awnings or huts go, px in the titan's frame: on the deck near the spine, off the towers and the keep and
 * clear of the cannons where there is room. Their count and size grow with the fort so together they take about
 * `share` of the deck (at most about half). Pure and cached.
 */
export function coverSlots(blocks: number, capacity: number, tr: number, seed: number, share: number): CoverSlot[] {
  const key = `${Math.round(blocks)}|${capacity}|${Math.round(tr * 10)}|${seed}|${Math.round(share * 100)}`;
  const hit = coverCache.get(key);
  if (hit) return hit;
  if (coverCache.size > 200) coverCache.clear();
  const out = placeCover(blocks, capacity, tr, seed, share);
  coverCache.set(key, out);
  return out;
}

function placeCover(blocks: number, capacity: number, tr: number, seed: number, share: number): CoverSlot[] {
  const d = longFortDims(blocks, capacity, tr);
  const towers = fortTowers(blocks, capacity, tr);
  const big = tr >= 300;
  const cannons = Array.from({ length: big ? BIG_SLOTS : 12 }, (_, i) => longCannonSlot(i, blocks, capacity, tr, big));
  const n = Math.max(2, Math.min(5, Math.round(2 + (share - 0.25) * 12)));
  const r0 = Math.min(0.26 * d.hw, Math.sqrt((share * 2.6 * d.hl * d.hw) / (n * Math.PI)));
  const order = [0.5, -0.5, 0.2, -0.2, 0.7, -0.7, 0.35, -0.35, 0.05, 0.85, -0.85];
  const rot = hash32(seed) % order.length;
  let out: CoverSlot[] = [];
  // a crowded deck gets smaller canopies rather than none
  for (const shrink of [1, 0.75, 0.55, 0.4]) {
    const r = r0 * shrink;
    const free = (x: number, y: number, gap: number) =>
      Math.abs(y) + r * 1.2 <= fortHalfWidthAt(d, x, tr) * 0.85 && towers.every((t) => Math.hypot(x - t.x, y - t.y) > t.r * 1.25 + r * 1.5)
      && cannons.every((c) => Math.hypot(x - c.cx, y - c.cy) >= gap * d.hw * DECOR_CLEAR + r * 0.5);
    const got: CoverSlot[] = [];
    for (const gap of [1, 0.4, 0]) {
      for (let i = 0; i < order.length && got.length < n; i++) {
        const u = order[(i + rot) % order.length];
        for (const dy of [0, 0.25, -0.25, 0.4, -0.4, 0.55, -0.55]) {
          const x = d.cx + u * d.hl, y = dy * d.hw;
          if (!free(x, y, gap) || got.some((o) => Math.hypot(o.x - x, o.y - y) < (o.r + r) * 1.1)) continue;
          got.push({ x, y, r });
          break;
        }
      }
      if (got.length >= n) break;
    }
    if (got.length > out.length) out = got;
    if (out.length >= Math.min(n, 2)) break;
  }
  return out;
}
