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
const GAIT_RATE = 1.1;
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
  const stride = 0.2 * Math.sqrt(k) * Math.min(1, 0.25 + gait);
  let along: number, lift = 0;
  if (gait < 0.05) along = 0;
  else if (cycle < 0.5) { along = -stride + 2 * stride * smooth(cycle * 2); lift = Math.sin(cycle * 2 * Math.PI); }
  else along = stride - 2 * stride * ((cycle - 0.5) * 2);
  const reach = 0.2 * k + 0.08;
  const splay = pair === 0 ? 0.12 : pair === 2 ? -0.12 : 0;
  return { x: x + splay + along, y: side * (edge + reach * (1 + 0.15 * lift)), hx, hy, lift };
}
