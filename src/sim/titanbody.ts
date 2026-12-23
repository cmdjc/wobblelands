/**
 * The titan's drawn body and what rides on it. All lengths are in units of the titan's sim radius (radiusOf), with +x
 * along its heading (head at the front, tail at the back) and +y across. Pure and shared by the sim (seats, cannons)
 * and the renderer, so the two can never disagree about where the back is.
 */
import { FORT_WIDTH } from './forts';

/** Half the body's length, in radii: the body is drawn a little longer than the sim radius. */
export const TITAN_HALF_LEN = 1.15;
/** Length over width. */
export const TITAN_ASPECT = 1.5;
export const TITAN_HALF_WID = TITAN_HALF_LEN / TITAN_ASPECT;

/** The face (eyes, mouth, third eye) lies in front of this x; nothing carried may reach it. */
export const FACE_START = 0.58;
/** The tail's root lies behind this x. */
export const TAIL_START = -0.64;

/** Half the side of a fully grown fort footprint on the back, in radii. */
export const FORT_HALF_R = 0.42;
/** A carried fort reaches its widest at this share of its capacity; more blocks stack taller instead. */
export const FOOTPRINT_FULL = 0.5;
/** A carried fort with this many blocks grows plank walkways toward the head and the tail. */
export const WALKWAY_BLOCKS = 20;
/** Half the width of a walkway, in radii. */
export const WALKWAY_HALF_R = 0.07;
/** How far a walkway may go toward the head and the tail, in radii: just short of the face and the tail root. */
export const WALKWAY_HEAD_R = FACE_START - 0.04;
export const WALKWAY_TAIL_R = TAIL_START + 0.03;

/** Half the body's width at x along its length, in radii (the oval). */
export function bodyHalfWidth(x: number): number {
  const u = x / TITAN_HALF_LEN;
  return u * u >= 1 ? 0 : TITAN_HALF_WID * Math.sqrt(1 - u * u);
}

/** A grandfather's forts are this many radii in half-side when fully grown: four fit in two rows on its back. */
export const GF_FORT_HALF_R = 0.2;
/** The four fort slots of a grandfather, in radii from its centre: [along the body, across it]. */
export const GF_SLOTS: readonly (readonly [number, number])[] = [[0.3, -0.25], [-0.3, 0.25], [0.3, 0.25], [-0.3, -0.25]];

/** Where fort `index` sits on a grandfather of body radius tr facing `heading`, as an offset from its centre. */
export function fortSlot(index: number, tr: number, heading = 0): { dx: number; dy: number } {
  const [lx, ly] = GF_SLOTS[index % GF_SLOTS.length];
  const c = Math.cos(heading), s = Math.sin(heading);
  return { dx: (lx * c - ly * s) * tr, dy: (lx * s + ly * c) * tr };
}

/**
 * Drawing scale of the fort carried by a titan of body radius tr: fully grown, its half-side is FORT_HALF_R radii
 * (GF_FORT_HALF_R for each of a grandfather's several forts).
 */
export const carriedScale = (tr: number, multi = false) =>
  Math.min(Math.max((tr * (multi ? GF_FORT_HALF_R : FORT_HALF_R)) / (FORT_WIDTH / 2), 0.05), 6);

/** Half-side in px of the footprint of a fort with this many blocks on a titan of this body radius and capacity. */
export function carriedHalfPx(blocks: number, capacity: number, tr: number, multi = false): number {
  const cap = Math.max(1, capacity * FOOTPRINT_FULL);
  const h = 8 + (FORT_WIDTH / 2 - 8) * Math.sqrt(Math.min(Math.max(blocks, 0), cap) / cap);
  return h * carriedScale(tr, multi);
}

/** Share of the walkway's reach used: none below WALKWAY_BLOCKS, then growing to full at capacity. */
export function walkwayGrowth(blocks: number, capacity: number): number {
  if (blocks < WALKWAY_BLOCKS) return 0;
  return 0.4 + 0.6 * Math.min(1, (blocks - WALKWAY_BLOCKS) / Math.max(1, capacity - WALKWAY_BLOCKS));
}

export interface Walkways {
  /** Where the head-side strip ends (+x, px from the titan's centre). It starts at the fort's edge. */
  head: number;
  /** Where the tail-side strip ends (-x). */
  tail: number;
  /** Half-width of both strips, px. */
  half: number;
  /** The fort's own half-side, px: where the strips start. */
  from: number;
}

/** The plank strips along the spine of a carried fort, or null for a fort too small to have them. */
export function walkways(blocks: number, capacity: number, tr: number): Walkways | null {
  const k = walkwayGrowth(blocks, capacity);
  if (k === 0) return null;
  const from = carriedHalfPx(blocks, capacity, tr);
  return {
    from,
    head: from + Math.max(0, WALKWAY_HEAD_R * tr - from) * k,
    tail: -(from + Math.max(0, -WALKWAY_TAIL_R * tr - from) * k),
    half: WALKWAY_HALF_R * tr,
  };
}

/** The legs, numbered pair by pair from the front: 0 front left, 1 front right, 2 middle left, ... 5 rear right. */
export const LEG_COUNT = 6;
/** Tripod A (front left, middle right, rear left) steps together; tripod B (the others) in the other half of the cycle. */
export const tripodOf = (leg: number) => (leg === 0 || leg === 3 || leg === 4 ? 0 : 1);
/** Where each pair's hip sits along the body, in radii. */
export const LEG_X = [0.5, -0.02, -0.55];
/** Leg length and thickness factor of a titan of this size. */
export const legScale = (size: number) => Math.min(Math.max(Math.sqrt(size / 5), 0.7), 2);

/** Phase of the gait clock per radian of the pose's animation phase. */
export const GAIT_RATE = 1.1;
/**
 * Half the sweep of a planted foot, in radii: at gait g the foot travels 2*strideRadii back relative to the body during
 * one stance (half a cycle), so the body advances that far in the same time and the foot stays still on the ground.
 */
export const strideRadii = (size: number, gait: number) => 0.2 * Math.sqrt(legScale(size)) * Math.min(1, 0.25 + gait);
/** Animation phase gained per px walked, for a titan of body radius `tr` px: one full leg cycle is 4 strides of ground. */
export const phasePerPx = (size: number, gait: number, tr: number) => (2 * Math.PI) / GAIT_RATE / (4 * strideRadii(size, gait) * tr);
/** Index of the step the titan is in: it changes each time a tripod plants. */
export const stepIndex = (phase: number) => Math.floor((phase * GAIT_RATE) / Math.PI);
/** The tripod that has just planted when step k began (the other one lifts). */
export const plantingTripod = (k: number) => (((k % 2) + 2) % 2 === 0 ? 1 : 0);
/** True when the phase went from `prev` to `now` across a step boundary. */
export const stepCrossed = (prev: number, now: number) => stepIndex(prev) !== stepIndex(now);

export interface Foot {
  /** Foot position in radii, body frame. */
  x: number; y: number;
  /** Hip position in radii. */
  hx: number; hy: number;
  /** 0 planted .. 1 at the top of a swing. */
  lift: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** One leg's hip and foot for a pose phase and gait (0 standing .. 1 running), for a titan of this size. */
export function legFoot(leg: number, size: number, phase: number, gait: number): Foot {
  const k = legScale(size);
  const side = leg % 2 === 0 ? -1 : 1;
  const pair = leg >> 1;
  const x = LEG_X[pair];
  const edge = bodyHalfWidth(x);
  const hx = x * 0.96, hy = side * edge * 0.55;
  // cycle position 0..1: swing in the first half, stance in the second; the two tripods are half a cycle apart
  const cycle = (((phase * GAIT_RATE) / (2 * Math.PI) + tripodOf(leg) * 0.5) % 1 + 1) % 1;
  const stride = strideRadii(size, gait);
  let along: number, lift = 0;
  if (gait < 0.05) along = 0;
  else if (cycle < 0.5) { along = -stride + 2 * stride * smooth(cycle * 2); lift = Math.sin(cycle * 2 * Math.PI); }
  else along = stride - 2 * stride * ((cycle - 0.5) * 2);
  const reach = 0.2 * k + 0.08;
  const splay = pair === 0 ? 0.12 : pair === 2 ? -0.12 : 0;
  return { x: x + splay + along, y: side * (edge + reach * (1 + 0.15 * lift)), hx, hy, lift };
}

// ---- the long fort: a rounded rectangle along the spine that tapers at both ends ----

/** Where the long fort's middle lies on the spine, in radii (a hair toward the tail, away from the face). */
export const LONG_CX = -0.02;
/** Half the length and half the width of a fully grown long fort, in radii. Its ends stay inside [TAIL_START + 0.1, FACE_START - 0.08]. */
export const LONG_HALF_R = 0.5;
export const LONG_WID_R = 0.3;
/** The fort reaches its full width at this share of its capacity, its full length at this one; more blocks stack taller. */
export const LONG_WID_FULL = 0.3;
export const LONG_LEN_FULL = 0.6;
/** The outline never goes wider than this share of the body's half-width at any x. */
export const LONG_OVAL_SHARE = 0.7;
/** The outline is a superellipse |x/hl|^p + |y/hw|^p = 1: p = 3 is a rounded rectangle that still tapers visibly to its tips. */
export const LONG_P = 3;

/** Middle (x, px from the titan's centre along its heading) and half-length and half-width, px, of a long fort. */
export interface LongDims { cx: number; hl: number; hw: number }

/** How big a long fort is: a small square at few blocks, widening first, then lengthening, then stacking taller. */
export function longFortDims(blocks: number, capacity: number, tr: number): LongDims {
  const sc = carriedScale(tr);
  const min = 8 * sc;
  const b = Math.max(0, blocks), cap = Math.max(1, capacity);
  const tw = Math.sqrt(Math.min(1, b / (LONG_WID_FULL * cap)));
  const tl = Math.sqrt(Math.min(1, b / (LONG_LEN_FULL * cap)));
  const hw = min + Math.max(0, LONG_WID_R * tr - min) * tw;
  const hl = Math.max(hw, min + Math.max(0, LONG_HALF_R * tr - min) * tl);
  return { cx: LONG_CX * tr, hl, hw };
}

/** Half-width of the fort at x (px): the rounded rectangle, held inside LONG_OVAL_SHARE of the body oval. 0 beyond its ends. */
export function fortHalfWidthAt(d: LongDims, x: number, tr: number): number {
  const u = Math.abs(x - d.cx) / d.hl;
  if (u >= 1) return 0;
  return Math.min(d.hw * Math.pow(1 - u ** LONG_P, 1 / LONG_P), LONG_OVAL_SHARE * bodyHalfWidth(x / tr) * tr);
}

const caches = { outline: new Map<string, [number, number][]>(), rim: new Map<string, Rim>(), towers: new Map<string, FortTower[]>() };
function memo<T>(m: Map<string, T>, key: string, make: () => T): T {
  let v = m.get(key);
  if (!v) {
    if (m.size > 200) m.clear();
    v = make();
    m.set(key, v);
  }
  return v;
}
const keyOf = (blocks: number, capacity: number, tr: number, extra = '') => `${Math.round(blocks)}|${capacity}|${Math.round(tr * 10)}|${extra}`;

/** n points round the long fort's outline in the titan's frame (px; +x toward the head), counter-clockwise from the front tip. Cached. */
export function fortOutline(blocks: number, capacity: number, tr: number, n = 64): [number, number][] {
  return memo(caches.outline, keyOf(blocks, capacity, tr, String(n)), () => {
    const d = longFortDims(blocks, capacity, tr);
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const x = d.cx + d.hl * Math.sign(c) * Math.pow(Math.abs(c), 2 / LONG_P);
      const y = d.hw * Math.sign(s) * Math.pow(Math.abs(s), 2 / LONG_P);
      const lim = fortHalfWidthAt(d, x, tr);
      pts.push([x, Math.max(-lim, Math.min(lim, y))]);
    }
    return pts;
  });
}

/** The outline as a loop with its arc lengths, for placing things evenly along the wall. */
export interface Rim { pts: [number, number][]; cum: number[]; total: number }
export function fortRim(blocks: number, capacity: number, tr: number): Rim {
  return memo(caches.rim, keyOf(blocks, capacity, tr), () => {
    const pts = fortOutline(blocks, capacity, tr, 128);
    const cum = [0];
    for (let i = 1; i <= pts.length; i++) {
      const a = pts[i - 1], b = pts[i % pts.length];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    return { pts, cum, total: cum[pts.length] };
  });
}

/** The point a fraction (0..1, wrapping) of the way round the rim from the front tip, with the outward unit normal. */
export function rimAt(rim: Rim, frac: number): { x: number; y: number; nx: number; ny: number } {
  const f = ((frac % 1) + 1) % 1;
  const want = f * rim.total;
  let lo = 0, hi = rim.pts.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rim.cum[mid] <= want) lo = mid; else hi = mid;
  }
  const a = rim.pts[lo], b = rim.pts[(lo + 1) % rim.pts.length];
  const seg = rim.cum[lo + 1] - rim.cum[lo];
  const k = seg > 0 ? (want - rim.cum[lo]) / seg : 0;
  const tx = b[0] - a[0], ty = b[1] - a[1];
  const len = Math.hypot(tx, ty) || 1;
  return { x: a[0] + tx * k, y: a[1] + ty * k, nx: ty / len, ny: -tx / len };
}

export interface FortTower { x: number; y: number; r: number; kind: 'keep' | 'gate' | 'corner' | 'side' }

/** How many keeps and towers a long fort has: the keep from 9 blocks, two tail corners from 18, a gatehouse from 24, two front corners from 36, two side towers from 48. */
export function fortTowerCount(blocks: number): number {
  return (blocks >= 9 ? 1 : 0) + (blocks >= 18 ? 2 : 0) + (blocks >= 24 ? 1 : 0) + (blocks >= 36 ? 2 : 0) + (blocks >= 48 ? 2 : 0);
}

/** The keep and towers of a long fort, px in the titan's frame: keep first, then in the order they are added. Cached. */
export function fortTowers(blocks: number, capacity: number, tr: number): FortTower[] {
  return memo(caches.towers, keyOf(blocks, capacity, tr), () => {
    const d = longFortDims(blocks, capacity, tr);
    const out: FortTower[] = [];
    const rt = d.hw * 0.27;
    if (blocks >= 9) out.push({ x: d.cx, y: 0, r: Math.min(d.hw * 0.42, d.hl * 0.3), kind: 'keep' });
    const corner = (end: number) => {
      const x = d.cx + end * d.hl * 0.78;
      const y = fortHalfWidthAt(d, x, tr) - rt * 0.85;
      return [{ x, y: -y, r: rt, kind: 'corner' as const }, { x, y, r: rt, kind: 'corner' as const }];
    };
    if (blocks >= 18) out.push(...corner(-1));
    if (blocks >= 24) out.push({ x: d.cx + d.hl - rt * 1.5, y: 0, r: rt * 0.9, kind: 'gate' });
    if (blocks >= 36) out.push(...corner(1));
    if (blocks >= 48) {
      const x = d.cx - d.hl * 0.3;
      const y = fortHalfWidthAt(d, x, tr) - rt * 0.7;
      out.push({ x, y: -y, r: rt * 0.8, kind: 'side' }, { x, y, r: rt * 0.8, kind: 'side' });
    }
    return out;
  });
}

/** Muzzle reach past the carriage, in units of the fort's half-width (the same as MUZZLE_REACH in cannons.ts). */
const CANNON_MUZZLE = 0.14;
/** Slots round the wall in firing order: any prefix is spread evenly (twelve slots a twelfth of the perimeter apart). */
const SLOT_ORDER = [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11];
/** A big titan's wall (the grandfather's) shows this many slots: golden-ratio steps round the rim, so any prefix is spread. */
export const BIG_SLOTS = 20;

export interface LongCannonSlot { cx: number; cy: number; mx: number; my: number; nx: number; ny: number; unit: number }

/** Where cannon i stands on a long fort (px, titan's frame): on the wall, spread evenly round the whole perimeter. */
export function longCannonSlot(i: number, blocks: number, capacity: number, tr: number, big = false): LongCannonSlot {
  const rim = fortRim(blocks, capacity, tr);
  const d = longFortDims(blocks, capacity, tr);
  const p = rimAt(rim, big ? (((i % BIG_SLOTS) * 0.6180339887) % 1) : (SLOT_ORDER[i % 12] + 0.5) / 12);
  const inset = 0.2 * d.hw, reach = CANNON_MUZZLE * d.hw;
  const cx = p.x - p.nx * inset, cy = p.y - p.ny * inset;
  return { cx, cy, mx: cx + p.nx * reach, my: cy + p.ny * reach, nx: p.nx, ny: p.ny, unit: d.hw };
}

/** Seat rows on a fort: two, or four on a body this big (the grandfather's), so many riders have room. */
export const seatRows = (tr: number) => (tr >= 300 ? 4 : 2);

/** A rider's seat on a long fort (px, titan's frame): along its length in rows, inside the walls, fixed by id. */
export function fortSeatPoint(id: number, blocks: number, capacity: number, tr: number): { x: number; y: number } {
  const d = longFortDims(blocks, capacity, tr);
  const along = (id * 0.6180339887) % 1;
  const x = d.cx + d.hl * 0.72 * (2 * along - 1);
  const room = fortHalfWidthAt(d, x, tr);
  const rows = seatRows(tr);
  const jitter = (((id * 0.754877666) % 1) - 0.5) * 0.3;
  if (rows === 2) return { x, y: (id % 2 === 0 ? 1 : -1) * room * (0.45 + jitter * 0.5) };
  // four rows, at 0.3 and 0.72 of the room either side of the spine
  const k = id % 4;
  return { x, y: (k < 2 ? 1 : -1) * room * ((k % 2 === 0 ? 0.3 : 0.72) + jitter * 0.3) };
}

/** Plank strips from a long fort's two ends toward the face and the tail root (same shape as Walkways; tailFrom is the tail end, px, positive). */
export function longWalkways(blocks: number, capacity: number, tr: number): (Walkways & { tailFrom: number }) | null {
  const k = walkwayGrowth(blocks, capacity);
  if (k === 0) return null;
  const d = longFortDims(blocks, capacity, tr);
  const headFrom = d.cx + d.hl, tailFrom = -(d.cx - d.hl);
  return {
    from: headFrom, tailFrom,
    head: headFrom + Math.max(0, WALKWAY_HEAD_R * tr - headFrom) * k,
    tail: -(tailFrom + Math.max(0, -WALKWAY_TAIL_R * tr - tailFrom) * k),
    half: WALKWAY_HALF_R * tr,
  };
}

/**
 * How the carried fort sways with each stride, in the titan's frame: a sideways shift (px) and a roll (radians), at twice
 * the stride frequency, scaled by speed (0..1) and zero when standing. Render only.
 */
export function fortSway(phase: number, speed: number, tr: number): { dy: number; rot: number } {
  const v = Math.min(1, Math.max(0, speed));
  if (v < 0.05) return { dy: 0, rot: 0 };
  const a = 2 * GAIT_RATE * phase;
  return { dy: 0.02 * tr * v * Math.sin(a), rot: 0.03 * v * Math.sin(a + 1.2) };
}
