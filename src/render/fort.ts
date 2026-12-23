/** Block piles and forts, drawn in the same chunky cartoon style as the giant food. */
import { clamp } from '../core/rng';
import type { Block, BlockPile, Fort } from '../core/types';
import { levelOf } from '../sim/upgrades';
import { CANNON_COOLDOWN, MUZZLE_REACH, cannonLayout, fortCannonLayout } from '../sim/cannons';
import { GRANDFATHER_FORT_CAPACITY, fortCapacity } from '../sim/crew';
import {
  BODY_PER_SIZE, FORT_GROUND_CAP, FORT_WIDTH, READY_BLOCKS, fortBlocks, fortHalf, shelterRadius,
} from '../sim/forts';
import {
  type Walkways, FOOTPRINT_FULL, LONG_LEN_FULL, carriedHalfPx, fortOutline, fortRim, fortTowers, longFortDims, longWalkways, rimAt, walkways,
} from '../sim/titanbody';
import { tribeOf } from '../sim/tribe';
import { RIVAL_BANNER, RIVAL_BANNER_TRIM, TAU } from './creature';
import { DECOR_MIN_ZOOM, drawCover, drawGroundBanners, drawLongDecor } from './decor';
import { type Decor, coverSlots, decorSlots } from '../sim/decor';
import { coverShare } from '../sim/shelter';

const INK = '#3a2a1c';
const STONE = ['#a9a5b0', '#c3c0c9', '#8b8794'];
const WOOD = ['#c98f52', '#e0ab6d', '#a8733b'];
const LEAF = ['#7cc05a', '#a3d977', '#4f8f3a'];

/** The kind of the k-th wall piece: pieces are spread over the kinds in proportion to the fort's counts, by a fixed sequence. */
export function pieceKind(f: Fort, k: number): Block {
  const total = Math.max(1, fortBlocks(f));
  const u = ((k + 1) * 0.6180339887) % 1;
  if (u < f.wood / total) return 'wood';
  if (u < (f.wood + f.stone) / total) return 'stone';
  return (f.leaf ?? 0) > 0 ? 'leaf' : f.stone > 0 ? 'stone' : 'wood';
}
const PALETTE: Record<Block, string[]> = { wood: WOOD, stone: STONE, leaf: LEAF };
/** The kind a fort has most of (stone on a tie with wood, so the usual towers stay stone). */
function dominant(f: Fort): Block {
  const leaf = f.leaf ?? 0;
  return leaf > f.stone && leaf > f.wood ? 'leaf' : f.wood > f.stone ? 'wood' : 'stone';
}

/** A green leafy slab: two overlapping leaves with a vein, in the box (x, y, w, h). */
function leafSlab(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, variant: number): void {
  // a dark green bed fills the whole cell so a wall of leaves reads as green, then two leaves lie on it
  ctx.fillStyle = LEAF[2];
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = LEAF[(variant + 1) % 2];
  ctx.beginPath();
  ctx.ellipse(x + w * 0.5, y + h * 0.66, w * 0.46, h * 0.3, 0.1, 0, TAU);
  ctx.fill();
  ctx.fillStyle = LEAF[variant % 2];
  ctx.beginPath();
  ctx.ellipse(x + w * 0.5, y + h * 0.4, w * 0.46, h * 0.34, variant % 2 ? 0.12 : -0.12, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = LEAF[2];
  ctx.lineWidth = Math.max(0.6, w * 0.05);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.1, y + h * 0.5);
  ctx.lineTo(x + w * 0.85, y + h * 0.38);
  ctx.moveTo(x + w * 0.45, y + h * 0.44);
  ctx.lineTo(x + w * 0.6, y + h * 0.12);
  ctx.stroke();
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.fill();
  ctx.stroke();
}

function shadow(ctx: CanvasRenderingContext2D, rx: number, y = 0): void {
  ctx.fillStyle = 'rgba(30,25,15,0.22)';
  ctx.beginPath();
  ctx.ellipse(rx * 0.1, y, rx, rx * 0.3, 0, 0, TAU);
  ctx.fill();
}

/** One plank (wood) or cube (stone), its bottom-left at (x, y). */
function block(ctx: CanvasRenderingContext2D, kind: Block, x: number, y: number, s: number, variant: number): void {
  const wood = kind === 'wood';
  const palette = wood ? WOOD : STONE;
  ctx.lineWidth = Math.max(0.8, s * 0.1);
  ctx.strokeStyle = INK;
  if (kind === 'leaf') {
    leafSlab(ctx, x, y - s * 0.7, s * 1.3, s * 0.7, variant);
  } else if (wood) {
    box(ctx, x, y - s * 0.55, s * 1.5, s * 0.55, palette[variant % 3]);
    ctx.strokeStyle = palette[2];
    ctx.beginPath();
    ctx.moveTo(x + s * 0.2, y - s * 0.28);
    ctx.lineTo(x + s * 1.3, y - s * 0.28);
    ctx.stroke();
  } else {
    box(ctx, x, y - s, s, s, palette[variant % 2]);
    ctx.fillStyle = palette[1];
    ctx.fillRect(x + s * 0.12, y - s * 0.88, s * 0.76, s * 0.22);
    ctx.fillStyle = palette[2];
    ctx.fillRect(x + s * 0.7, y - s * 0.62, s * 0.18, s * 0.5);
  }
}

/** A small heap of planks and cubes, a little bigger for every block in it. */
export function drawBlockPile(ctx: CanvasRenderingContext2D, pile: BlockPile): void {
  const n = clamp(Math.round(pile.count), 1, 12);
  const s = 5 + 0.5 * Math.min(n, 8);
  ctx.save();
  ctx.translate(pile.x, pile.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  shadow(ctx, s * 1.7, 2);
  const wood = pile.kind !== 'stone';
  const rowLen = wood ? 3 : 4;
  let k = 0;
  for (let row = 0; k < n; row++) {
    const inRow = Math.min(rowLen - row, n - k);
    if (inRow <= 0) break;
    const width = inRow * s * (wood ? 1.55 : 1.05);
    for (let i = 0; i < inRow; i++, k++) {
      const x = -width / 2 + i * s * (wood ? 1.55 : 1.05);
      block(ctx, pile.kind, x, -row * s * (wood ? 0.58 : 1.0), s, k);
    }
  }
  ctx.restore();
}

/** Fills the current path, then outlines it. */
function paint(ctx: CanvasRenderingContext2D, fill: string): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
}

function rectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
}

/** Survey stakes round a dashed square, for a fort that has no blocks yet, seen from above. */
function foundation(ctx: CanvasRenderingContext2D): void {
  const h = fortHalf(0, 1) + 2;
  ctx.strokeStyle = '#d8c58a';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(-h, -h, h * 2, h * 2);
  ctx.setLineDash([]);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  for (const [x, y] of [[-h, -h], [h, -h], [-h, h], [h, h]]) {
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, TAU);
    paint(ctx, '#e9d9a6');
  }
}

/** A few planks and cubes laid on the ground in a small square, seen from above. */
function laidBlocks(ctx: CanvasRenderingContext2D, f: Fort, h: number): void {
  const n = fortBlocks(f);
  const cell = h; // 2x2 cells of side h
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = INK;
  for (let k = 0; k < Math.min(n, 4); k++) {
    const kind = pieceKind(f, k);
    const stone = kind === 'stone';
    const x = (k % 2 ? 0 : -cell) + 1, y = (k < 2 ? -cell : 0) + 1;
    if (kind === 'leaf') {
      leafSlab(ctx, x, y, cell - 2, cell - 2, k);
      ctx.strokeStyle = INK;
      continue;
    }
    rectPath(ctx, x, y, cell - 2, cell - 2);
    paint(ctx, stone ? STONE[k % 2] : WOOD[k % 3]);
    ctx.strokeStyle = stone ? STONE[2] : WOOD[2];
    ctx.beginPath();
    if (stone) {
      ctx.moveTo(x + 2, y + 2); ctx.lineTo(x + cell * 0.45, y + 2);
    } else {
      ctx.moveTo(x + 2, y + (cell - 2) * 0.35); ctx.lineTo(x + cell - 4, y + (cell - 2) * 0.35);
      ctx.moveTo(x + 2, y + (cell - 2) * 0.7); ctx.lineTo(x + cell - 4, y + (cell - 2) * 0.7);
    }
    ctx.stroke();
    ctx.strokeStyle = INK;
  }
}

/** The wall ring as separate stone blocks, n to a side, between half-sides h and h - t. */
function wallRing(ctx: CanvasRenderingContext2D, f: Fort, h: number, n: number, gate: number): void {
  const t = (2 * h) / n;
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = INK;
  let k = 0;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const edge = row === 0 || row === n - 1 || col === 0 || col === n - 1;
      if (!edge) continue;
      const x = -h + col * t, y = -h + row * t;
      if (gate > 0 && row === n - 1 && Math.abs(x + t / 2) < gate) continue;
      rectPath(ctx, x, y, t, t);
      const kind = pieceKind(f, k);
      if (kind === 'leaf') { leafSlab(ctx, x, y, t, t, row + col + k++); continue; }
      const pal = PALETTE[kind];
      paint(ctx, pal[(row + col + k++) % 2]);
      ctx.fillStyle = pal[1];
      ctx.fillRect(x + t * 0.12, y + t * 0.12, t * 0.5, t * 0.16);
    }
  }
}

/** A round corner tower seen from above: a ring of stone with notched crenellations and a floor in the middle. */
function tower(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, crenellated: boolean, pal: string[] = STONE): void {
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = INK;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  paint(ctx, pal[0]);
  if (crenellated) {
    const m = r * 0.34;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      ctx.save();
      ctx.translate(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
      ctx.rotate(a);
      ctx.lineWidth = 1;
      rectPath(ctx, -m / 2, -m * 0.55, m, m * 1.1);
      paint(ctx, pal[1]);
      ctx.restore();
    }
  }
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.58, 0, TAU);
  paint(ctx, pal[1]);
  ctx.strokeStyle = pal[2];
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.3, 0, TAU);
  ctx.stroke();
}

/** Small merlon squares round the rim of the walls, leaving the gate gap. */
function crenellations(ctx: CanvasRenderingContext2D, f: Fort, h: number, n: number, gate: number): void {
  const t = (2 * h) / n;
  const m = t * 0.5;
  ctx.lineWidth = 1;
  ctx.strokeStyle = INK;
  for (let side = 0; side < 4; side++) {
    ctx.save();
    ctx.rotate((side * Math.PI) / 2);
    for (let k = 0; k < n; k++) {
      const x = -h + k * t + (t - m) / 2;
      if (side === 2 && gate > 0 && Math.abs(x + m / 2) < gate) continue; // side 2 is the gate side
      rectPath(ctx, x, -h + m * 0.1, m, m);
      paint(ctx, PALETTE[pieceKind(f, side * n + k)][1]);
    }
    ctx.restore();
  }
}

/** A plank drawbridge across the gate gap, lowered over the edge. */
function drawbridge(ctx: CanvasRenderingContext2D, h: number, t: number, gate: number): void {
  const w = gate * 0.9;
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = INK;
  rectPath(ctx, -w, h - t * 0.9, w * 2, t * 1.7);
  paint(ctx, WOOD[1]);
  ctx.strokeStyle = WOOD[2];
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (let k = 1; k < 4; k++) {
    const y = h - t * 0.9 + (t * 1.7 * k) / 4;
    ctx.moveTo(-w + 1, y);
    ctx.lineTo(w - 1, y);
  }
  ctx.stroke();
}

/** A square pyramid roof seen from above: four tile faces meeting at the centre, each shaded differently. */
function pyramidRoof(ctx: CanvasRenderingContext2D, k: number): void {
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK;
  const faces: [number, number, number, number, string][] = [
    [-k, -k, k, -k, '#d9654a'], // north, lit
    [k, -k, k, k, '#a63c29'], // east
    [k, k, -k, k, '#8a2f21'], // south, darkest
    [-k, k, -k, -k, '#c4503a'], // west
  ];
  for (const [x1, y1, x2, y2, fill] of faces) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(0, 0);
    ctx.closePath();
    paint(ctx, fill);
    // tile lines, parallel to the eave
    ctx.strokeStyle = 'rgba(58,42,28,0.45)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const q of [0.35, 0.68]) {
      ctx.moveTo(x1 * (1 - q), y1 * (1 - q));
      ctx.lineTo(x2 * (1 - q), y2 * (1 - q));
    }
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
  }
}

/** A flagpole seen from above: a pole dot with a yellow flag streaming off it. */
function flag(ctx: CanvasRenderingContext2D, len: number, timeMs: number, tribe = 0): void {
  const wave = Math.sin(timeMs / 220) * len * 0.12;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.5, wave, len, len * 0.1 + wave * 0.6);
  ctx.quadraticCurveTo(len * 0.6, len * 0.42 - wave, 0, len * 0.34);
  ctx.closePath();
  paint(ctx, tribe ? RIVAL_BANNER : '#ffd21f');
  if (tribe) {
    // a cream stripe down the middle of the rival banner
    ctx.beginPath();
    ctx.moveTo(len * 0.14, len * 0.05);
    ctx.lineTo(len * 0.8, len * 0.1 + wave * 0.5);
    ctx.lineWidth = Math.max(1, len * 0.07);
    ctx.strokeStyle = RIVAL_BANNER_TRIM;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.4, len * 0.1), 0, TAU);
  paint(ctx, '#5a4632');
}

/** A fort that visibly grows, seen from straight above: stakes, laid blocks, walls, a keep, towers, a crenellated ring. */
export interface FortLook {
  /** Drawing scale: forts on a titan are scaled to its back. */
  scale?: number;
  /** Block count at which the fort is fully grown (the ground cap by default). */
  cap?: number;
  /** Draw at the origin instead of at the fort's position (the caller has already moved there). */
  at?: { x: number; y: number };
  /** Turn the fort to this heading (a fort on a titan's back lines up with its body). */
  heading?: number;
  /** Blocks the footprint is full at; more blocks stack taller instead (a carried fort). Defaults to `cap`. */
  capacity?: number;
  /** A carried fort on a titan: drawn as a long fort along the spine (it needs `tr`). Forts on the ground are unchanged. */
  long?: boolean;
  /** Body radius of the titan carrying the fort, px (long forts only): the outline is worked out from it and the block count. */
  tr?: number;
  /** The rival tribe's fort (1): it flies a crimson banner on every keep. Absent or 0: the home tribe's yellow. */
  tribe?: number;
  /** What the fort carries (sim/decor.ts's decorOf); absent: none is drawn. */
  decor?: Decor;
  /** Weather cover its riders have put up: awnings in heat, roofed huts in cold (a long fort only). Absent: none. */
  cover?: 'awning' | 'roof';
  /** How dark it is, 0..1 (lanterns and campfire glow brighter). Default 0. */
  night?: number;
  /** The camera's zoom, for the decor's level of detail. Default 1. */
  zoom?: number;
}

/** How much taller than its footprint a fort is, 0..1: blocks past the footprint cap, over the rest of the capacity. */
export function towerHeight(blocks: number, footprintCap: number, capacity: number): number {
  if (capacity <= footprintCap) return 0;
  return clamp((blocks - footprintCap) / (capacity - footprintCap), 0, 1);
}

/** Planks laid along the titan's spine from the fort toward the head and the tail, with a rail on each side. */
export function drawWalkways(ctx: CanvasRenderingContext2D, blocks: number, capacity: number, tr: number, long = false): void {
  const w: (Walkways & { tailFrom?: number }) | null = long ? longWalkways(blocks, capacity, tr) : walkways(blocks, capacity, tr);
  if (!w) return;
  const tailFrom = w.tailFrom ?? w.from;
  const inset = long ? 0.9 : 0.8;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  for (const [x0, x1] of [[w.from * inset, w.head], [-tailFrom * inset, w.tail]]) {
    const lo = Math.min(x0, x1), len = Math.abs(x1 - x0);
    ctx.lineWidth = Math.max(0.6, w.half * 0.28);
    ctx.strokeStyle = INK;
    rectPath(ctx, lo, -w.half, len, w.half * 2);
    paint(ctx, WOOD[1]);
    // plank lines across the strip
    ctx.strokeStyle = WOOD[2];
    ctx.lineWidth = Math.max(0.4, w.half * 0.16);
    ctx.beginPath();
    const step = Math.max(1.5, w.half * 1.1);
    for (let x = lo + step; x < lo + len - step * 0.3; x += step) {
      ctx.moveTo(x, -w.half);
      ctx.lineTo(x, w.half);
    }
    ctx.stroke();
    // rails along both edges, with a post at each end
    ctx.strokeStyle = WOOD[2];
    ctx.lineWidth = Math.max(0.6, w.half * 0.3);
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(lo, side * w.half);
      ctx.lineTo(lo + len, side * w.half);
    }
    ctx.stroke();
    ctx.fillStyle = WOOD[0];
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(0.4, w.half * 0.14);
    for (const x of [x1, x0]) for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(x, side * w.half, Math.max(0.5, w.half * 0.28), 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Wear on a fort's footprint (drawn in the fort's turned frame, half-side h): a faint brown tint and soot from 0.3,
 * cracks across the walls and loose planks as it gets worse. Fixed by the fort's id, so it never jitters.
 */
export function drawWear(ctx: CanvasRenderingContext2D, f: Fort, h: number, stretch = 1): void {
  const wear = f.wear ?? 0;
  if (wear <= 0.3) return;
  const k = Math.min(1, (wear - 0.3) / 0.7);
  ctx.save();
  if (stretch !== 1) ctx.scale(stretch, 1); // a long fort: the same wear spread along its length
  ctx.fillStyle = `rgba(70,50,30,${0.08 + 0.2 * k})`;
  ctx.fillRect(-h, -h, h * 2, h * 2);
  // soot in the corners and above the keep
  for (let i = 0; i < 4; i++) {
    const sx = ((i % 2) * 2 - 1) * h * 0.7, sy = (Math.floor(i / 2) * 2 - 1) * h * 0.7;
    ctx.fillStyle = `rgba(25,20,18,${0.12 + 0.22 * k})`;
    ctx.beginPath();
    ctx.ellipse(sx, sy, h * (0.18 + 0.1 * k), h * (0.12 + 0.08 * k), (f.id + i) * 0.7, 0, TAU);
    ctx.fill();
  }
  // cracks: short zigzags that start on the wall
  const cracks = 2 + Math.round(k * 6);
  ctx.strokeStyle = `rgba(20,12,8,${0.7 + 0.3 * k})`;
  ctx.lineWidth = Math.max(0.7, h * 0.04);
  ctx.beginPath();
  for (let i = 0; i < cracks; i++) {
    const a = ((f.id * 0.37 + i * 0.618) % 1) * TAU;
    const x0 = Math.cos(a) * h * 0.95 * Math.min(1, 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))));
    const y0 = Math.sin(a) * h * 0.95 * Math.min(1, 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))));
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 - Math.cos(a) * h * 0.1 + Math.sin(a) * h * 0.06, y0 - Math.sin(a) * h * 0.1 - Math.cos(a) * h * 0.06);
    ctx.lineTo(x0 - Math.cos(a) * h * 0.22 - Math.sin(a) * h * 0.05, y0 - Math.sin(a) * h * 0.22 + Math.cos(a) * h * 0.05);
  }
  ctx.stroke();
  // loose planks leaning on the wall
  const planks = Math.round(k * 4);
  for (let i = 0; i < planks; i++) {
    const a = ((f.id * 0.21 + i * 0.37 + 0.1) % 1) * TAU;
    ctx.save();
    ctx.translate(Math.cos(a) * h * 0.78, Math.sin(a) * h * 0.78);
    ctx.rotate(a + 0.6 * (i % 2 ? 1 : -1));
    ctx.fillStyle = '#e6c58f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(0.5, h * 0.025);
    ctx.fillRect(-h * 0.16, -h * 0.04, h * 0.32, h * 0.08);
    ctx.strokeRect(-h * 0.16, -h * 0.04, h * 0.32, h * 0.08);
    ctx.restore();
  }
  ctx.restore();
}

export { FORT_WIDTH, FOOTPRINT_FULL };

/** The path of the long fort's outline, scaled by k (px to the fort's drawing units). */
function outlinePath(ctx: CanvasRenderingContext2D, pts: [number, number][], k: number, dx = 0, dy = 0): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * k + dx, y * k + dy) : ctx.lineTo(x * k + dx, y * k + dy)));
  ctx.closePath();
}

/**
 * A fort on a titan's back seen from above, as a long rounded castle that tapers to both ends: wooden floor, a wall of
 * separate blocks round the outline (a gate gap at the head end), a keep in the middle, towers by block count, wear.
 * Called in the fort's turned frame, already scaled by `scale`; `tr` is the titan's body radius in px.
 */
function drawLongFort(ctx: CanvasRenderingContext2D, f: Fort, tr: number, scale: number, capacity: number, timeMs: number, tribe = 0, look: FortLook = {}): void {
  const b = fortBlocks(f);
  const k = 1 / scale;
  const d = longFortDims(b, capacity, tr);
  const pts = fortOutline(b, capacity, tr, 64);
  const rim = fortRim(b, capacity, tr);
  const tall = towerHeight(b, LONG_LEN_FULL * capacity, capacity);
  const hw = d.hw * k, hl = d.hl * k, cx = d.cx * k;
  const n = Math.max(4, Math.min(10, Math.round(hw / 3)));
  const t = (2 * hw) / n;
  const ready = b >= 25;
  const gate = ready ? Math.max(t * 0.7, hw * 0.14) : 0;
  const pal = PALETTE[dominant(f)];
  // shadow, down and to the right
  ctx.fillStyle = 'rgba(30,25,15,0.22)';
  outlinePath(ctx, pts, k, hw * 0.14, hw * 0.18);
  ctx.fill();
  // floor
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = INK;
  outlinePath(ctx, pts, k);
  paint(ctx, WOOD[1]);
  ctx.save();
  outlinePath(ctx, pts, k);
  ctx.clip();
  ctx.strokeStyle = WOOD[2];
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (let y = -hw + t; y < hw - t * 0.5; y += t * 0.8) {
    ctx.moveTo(cx - hl, y);
    ctx.lineTo(cx + hl, y);
  }
  ctx.stroke();
  ctx.restore();
  // the wall: separate blocks laid round the outline, leaving the gate gap at the head end
  const count = Math.max(8, Math.round((rim.total * k) / t));
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = INK;
  for (let j = 0; j < count; j++) {
    const p = rimAt(rim, (j + 0.5) / count);
    const px = (p.x - p.nx * t * 0.5 * scale) * k, py = (p.y - p.ny * t * 0.5 * scale) * k;
    if (gate > 0 && p.x * k > cx + hl - t * 1.6 && Math.abs(py) < gate) continue;
    const kind = pieceKind(f, j);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.atan2(p.ny, p.nx));
    rectPath(ctx, -t / 2, -t / 2, t, t);
    if (kind === 'leaf') leafSlab(ctx, -t / 2, -t / 2, t, t, j);
    else {
      const colours = PALETTE[kind];
      paint(ctx, colours[j % 2]);
      ctx.fillStyle = colours[1];
      ctx.fillRect(-t / 2 + t * 0.12, -t / 2 + t * 0.12, t * 0.5, t * 0.16);
    }
    if (ready) {
      // a merlon on the rim
      ctx.lineWidth = 1;
      ctx.strokeStyle = INK;
      rectPath(ctx, t * 0.12, -t * 0.25, t * 0.32, t * 0.5);
      paint(ctx, PALETTE[kind === 'leaf' ? 'stone' : kind][1]);
      ctx.lineWidth = 1.2;
    }
    ctx.restore();
  }
  if (ready) {
    ctx.save();
    ctx.rotate(-Math.PI / 2); // the bridge lies across the gate gap, toward the head
    drawbridge(ctx, cx + hl, t, gate);
    ctx.restore();
  }
  // keep and towers
  for (const tw of fortTowers(b, capacity, tr)) {
    const x = tw.x * k, y = tw.y * k, r = tw.r * k;
    if (tw.kind === 'keep') {
      ctx.save();
      ctx.translate(x, y);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = INK;
      rectPath(ctx, -r - 2, -r - 2, (r + 2) * 2, (r + 2) * 2);
      paint(ctx, STONE[0]);
      pyramidRoof(ctx, r);
      if (tall > 0.45) {
        const k2 = r * (0.7 - 0.2 * tall);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = INK;
        rectPath(ctx, -k2 - 1.5, -k2 - 1.5, (k2 + 1.5) * 2, (k2 + 1.5) * 2);
        paint(ctx, STONE[1]);
        pyramidRoof(ctx, k2);
        ctx.fillStyle = `rgba(255,240,200,${0.1 + 0.14 * tall})`;
        rectPath(ctx, -k2, -k2, k2 * 2, k2);
        ctx.fill();
      }
      if (b >= READY_BLOCKS || tribe) flag(ctx, Math.max(8, hw * 0.5), timeMs, tribe);
      ctx.restore();
    } else if (tw.kind === 'gate') {
      ctx.save();
      ctx.translate(x, y);
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = INK;
      rectPath(ctx, -r, -r * 1.3, r * 2, r * 2.6);
      paint(ctx, pal[0]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.45, 0, TAU);
      paint(ctx, pal[1]);
      ctx.restore();
    } else {
      tower(ctx, x, y, r, tw.kind === 'corner' || tall > 0.5, pal);
    }
  }
  if ((f.wear ?? 0) > 0.3) {
    ctx.save();
    outlinePath(ctx, pts, k);
    ctx.clip();
    drawWear(ctx, f, hw, hl / hw);
    ctx.restore();
  }
  if (look.decor && look.decor.level > 0) {
    drawLongDecor(ctx, decorSlots(b, capacity, tr, look.decor), look.decor, {
      k, hw, timeMs, tribe, wear: f.wear ?? 0, night: look.night ?? 0, zoom: look.zoom ?? 1, keepFlag: b >= READY_BLOCKS || !!tribe,
    });
  }
  if (look.cover && (look.zoom ?? 1) >= DECOR_MIN_ZOOM) {
    drawCover(ctx, coverSlots(b, capacity, tr, f.id, coverShare(b)), look.cover, k, timeMs, look.night ?? 0, look.zoom ?? 1);
  }
}

export function drawFort(ctx: CanvasRenderingContext2D, f: Fort, timeMs = 0, look: FortLook = {}): void {
  const b = fortBlocks(f);
  const cap = look.cap ?? FORT_GROUND_CAP;
  const h = fortHalf(b, cap);
  const tall = look.capacity ? towerHeight(b, cap, look.capacity) : 0;
  ctx.save();
  ctx.translate(look.at?.x ?? f.x, look.at?.y ?? f.y);
  if (look.scale && look.scale !== 1) ctx.scale(look.scale, look.scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (look.long && look.tr && look.capacity && b >= 5) {
    ctx.rotate(look.heading ?? 0);
    drawLongFort(ctx, f, look.tr, look.scale ?? 1, look.capacity, timeMs, look.tribe ?? tribeOf(f), look);
    ctx.restore();
    return;
  }
  // soft drop shadow, down and to the right of the (turned) fort
  ctx.fillStyle = 'rgba(30,25,15,0.22)';
  ctx.save();
  ctx.translate(h * 0.14, h * 0.18);
  ctx.rotate(look.heading ?? 0);
  ctx.beginPath();
  ctx.rect(-h, -h, h * 2, h * 2);
  ctx.fill();
  ctx.restore();
  ctx.rotate(look.heading ?? 0);
  if (b === 0) foundation(ctx);
  else if (b < 5) laidBlocks(ctx, f, h * 0.6);
  else {
    const n = Math.max(4, Math.min(10, Math.round(h / 3)));
    const t = (2 * h) / n;
    const ready = b >= 25;
    const gate = ready ? Math.max(t * 0.7, h * 0.14) : 0;
    // wooden floor inside the walls
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = INK;
    rectPath(ctx, -h, -h, h * 2, h * 2);
    paint(ctx, WOOD[1]);
    ctx.strokeStyle = WOOD[2];
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let y = -h + t; y < h - t * 0.5; y += t * 0.8) {
      ctx.moveTo(-h + t, y);
      ctx.lineTo(h - t, y);
    }
    ctx.stroke();
    wallRing(ctx, f, h, n, gate);
    if (ready) {
      drawbridge(ctx, h, t, gate);
      crenellations(ctx, f, h, n, gate);
    }
    if (b >= 18) {
      const rt = h * 0.27;
      const spots: [number, number][] = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
      const count = b >= 21 ? 4 : 2;
      for (let k = 0; k < count; k++) tower(ctx, spots[k][0] * (h - rt), spots[k][1] * (h - rt), rt, true, PALETTE[dominant(f)]);
    }
    // extra blocks stack up: more towers along the walls (not on the gate side)
    if (tall > 0.2) {
      const rm = h * 0.17;
      for (const [x, y] of [[-1, 0], [1, 0], [0, -1]]) tower(ctx, x * (h - rm), y * (h - rm), rm, tall > 0.5, PALETTE[dominant(f)]);
    }
    if (b >= 9) {
      const k = h * 0.42;
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = INK;
      rectPath(ctx, -k - 2, -k - 2, (k + 2) * 2, (k + 2) * 2);
      paint(ctx, STONE[0]);
      pyramidRoof(ctx, k);
      if (tall > 0.45) {
        // a second keep tier above the first, paler where it catches the light
        const k2 = k * (0.7 - 0.2 * tall);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = INK;
        rectPath(ctx, -k2 - 1.5, -k2 - 1.5, (k2 + 1.5) * 2, (k2 + 1.5) * 2);
        paint(ctx, STONE[1]);
        pyramidRoof(ctx, k2);
        ctx.fillStyle = `rgba(255,240,200,${0.1 + 0.14 * tall})`;
        rectPath(ctx, -k2, -k2, k2 * 2, k2);
        ctx.fill();
      }
      if (b >= READY_BLOCKS || tribeOf(f)) {
        ctx.save();
        flag(ctx, Math.max(8, h * 0.5), timeMs, look.tribe ?? tribeOf(f));
        ctx.restore();
      }
    }
    drawWear(ctx, f, h);
    if (look.decor && look.decor.banners > 0 && b >= READY_BLOCKS) drawGroundBanners(ctx, look.decor, h, timeMs, look.tribe ?? tribeOf(f), f.wear ?? 0, look.zoom ?? 1);
  }
  ctx.restore();
}

/** Most cannons that are drawn; a fort may have more. The grandfather's long wall shows more. */
export const MAX_DRAWN_CANNONS = 12;
export const MAX_DRAWN_CANNONS_BIG = 20;
/** Zoom from which upgraded cannons show their brass, plating and longer barrels. */
export const UPGRADE_DETAIL_ZOOM = 0.5;
/** Ticks a cannon takes to settle back after firing. */
const RECOIL_TICKS = 8;

/**
 * The cannons on a carried fort, seen from above and standing on its wall ring, each kicking back when it fires.
 * Drawn at the titan's centre (tx, ty), after the fort.
 */
export function drawCannons(
  ctx: CanvasRenderingContext2D, f: Fort, tx: number, ty: number, titanRadius: number, count: number, tick: number,
  heading = 0, grandfather = false, big = false, zoom = 1,
): void {
  const n = Math.min(Math.max(0, Math.floor(count)), big ? MAX_DRAWN_CANNONS_BIG : MAX_DRAWN_CANNONS);
  if (n === 0) return;
  const size = titanRadius / BODY_PER_SIZE;
  const half = carriedHalfPx(fortBlocks(f), grandfather ? GRANDFATHER_FORT_CAPACITY : fortCapacity(size), titanRadius, grandfather);
  ctx.save();
  ctx.translate(tx, ty);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const l = grandfather ? cannonLayout(i, titanRadius, half, heading) : fortCannonLayout(f, size, big, i, heading, true);
    const u = l.unit;
    const since = tick - (f.shots?.[i] ?? -CANNON_COOLDOWN);
    const kick = since >= 0 && since < RECOIL_TICKS ? 1 - since / RECOIL_TICKS : 0;
    ctx.save();
    ctx.translate(l.cx, l.cy);
    ctx.rotate(l.angle);
    ctx.lineWidth = Math.max(0.5, u * 0.03);
    ctx.strokeStyle = INK;
    // two wheels, either side of the carriage
    for (const side of [-1, 1]) {
      rectPath(ctx, -0.09 * u, side * 0.115 * u - 0.035 * u, 0.15 * u, 0.07 * u);
      paint(ctx, '#2f2418');
    }
    // round wooden base
    ctx.beginPath();
    ctx.arc(0, 0, 0.1 * u, 0, TAU);
    paint(ctx, WOOD[1]);
    // barrel, pulled back while it recoils; lengthened by range, ringed in brass by rate, plated by armor
    ctx.translate(-kick * 0.07 * u, 0);
    const fine = zoom >= UPGRADE_DETAIL_ZOOM; // upgrade detail only when close enough to see it
    const lr = fine ? levelOf(f, 'range') : 0, ls = fine ? levelOf(f, 'rate') : 0, la = fine ? levelOf(f, 'armor') : 0;
    const extra = lr * 0.035 * u;
    rectPath(ctx, -0.07 * u, -0.064 * u, 0.22 * u + extra, 0.128 * u);
    paint(ctx, '#55556a');
    ctx.fillStyle = '#8a8aa0';
    ctx.fillRect(-0.04 * u, -0.045 * u, 0.15 * u, 0.03 * u);
    // muzzle ring
    rectPath(ctx, 0.11 * u + extra, -0.078 * u, 0.03 * u, 0.156 * u);
    paint(ctx, lr > 0 ? '#b8892c' : '#23232d');
    for (let k = 0; k < ls; k++) {
      ctx.fillStyle = '#e2b845';
      ctx.fillRect((-0.04 + k * 0.045) * u, -0.07 * u, 0.02 * u, 0.14 * u);
    }
    for (const side of [-1, 1]) if (la > 0) {
      ctx.fillStyle = la >= 3 ? '#e2b845' : '#c4c4d4';
      ctx.fillRect(-0.1 * u, side * 0.09 * u - 0.012 * u, (0.05 + la * 0.025) * u, 0.024 * u);
    }
    if (kick > 0.5) {
      const tip = MUZZLE_REACH * u + kick * 0.07 * u;
      ctx.fillStyle = 'rgba(255,200,80,0.9)';
      ctx.beginPath();
      ctx.arc(tip + 0.02 * u, 0, 0.09 * u * kick, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(210,210,210,0.55)';
      ctx.beginPath();
      ctx.arc(tip + 0.11 * u, 0.04 * u, 0.055 * u * kick, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

/** A small bar over a fort that is being loaded, filling as the heave goes on. */
export function drawLoadBar(ctx: CanvasRenderingContext2D, x: number, y: number, progress: number): void {
  const w = 40, h = 5;
  ctx.save();
  ctx.fillStyle = 'rgba(30,25,15,0.7)';
  ctx.fillRect(x - w / 2 - 1.5, y - 1.5, w + 3, h + 3);
  ctx.fillStyle = '#ffd21f';
  ctx.fillRect(x - w / 2, y, w * clamp(progress, 0, 1), h);
  ctx.restore();
}

/** A thin bar over a fort being taken, filling in the attackers' colour (the home tribe's yellow, the rivals' crimson). */
export function drawCaptureBar(ctx: CanvasRenderingContext2D, x: number, y: number, progress: number, tribe: number, zoom = 1): void {
  const k = 1 / clamp(zoom, 0.25, 1); // stays readable when zoomed out
  const w = 44 * k, h = 4 * k;
  ctx.save();
  ctx.fillStyle = 'rgba(30,25,15,0.7)';
  ctx.fillRect(x - w / 2 - k, y - k, w + 2 * k, h + 2 * k);
  ctx.fillStyle = tribe ? RIVAL_BANNER : '#ffd21f';
  ctx.fillRect(x - w / 2, y, w * clamp(progress, 0, 1), h);
  ctx.restore();
}

/** A faint ring showing how far the fort's shelter reaches. */
export function drawShelter(ctx: CanvasRenderingContext2D, f: Fort, zoom: number): void {
  const r = shelterRadius(f);
  ctx.save();
  const rival = tribeOf(f) !== 0;
  ctx.fillStyle = rival ? 'rgba(220,70,60,0.07)' : 'rgba(255,225,110,0.07)';
  ctx.beginPath();
  ctx.arc(f.x, f.y, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rival ? 'rgba(230,90,80,0.5)' : 'rgba(255,230,120,0.5)';
  ctx.lineWidth = 1.4 / Math.max(zoom, 0.1);
  ctx.setLineDash([6 / Math.max(zoom, 0.1), 5 / Math.max(zoom, 0.1)]);
  ctx.stroke();
  ctx.restore();
}
