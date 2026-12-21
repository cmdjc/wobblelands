/** Block piles and forts, drawn in the same chunky cartoon style as the giant food. */
import { clamp } from '../core/rng';
import type { BlockPile, Fort } from '../core/types';
import { CANNON_COOLDOWN, cannonSpot } from '../sim/cannons';
import { FORT_GROUND_CAP, READY_BLOCKS, fortBlocks, shelterRadius } from '../sim/forts';
import { TAU } from './creature';

const INK = '#3a2a1c';
const STONE = ['#a9a5b0', '#c3c0c9', '#8b8794'];
const WOOD = ['#c98f52', '#e0ab6d', '#a8733b'];
const ROOF = '#b9442f';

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
function block(ctx: CanvasRenderingContext2D, wood: boolean, x: number, y: number, s: number, variant: number): void {
  const palette = wood ? WOOD : STONE;
  ctx.lineWidth = Math.max(0.8, s * 0.1);
  ctx.strokeStyle = INK;
  if (wood) {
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
  const wood = pile.kind === 'wood';
  const rowLen = wood ? 3 : 4;
  let k = 0;
  for (let row = 0; k < n; row++) {
    const inRow = Math.min(rowLen - row, n - k);
    if (inRow <= 0) break;
    const width = inRow * s * (wood ? 1.55 : 1.05);
    for (let i = 0; i < inRow; i++, k++) {
      const x = -width / 2 + i * s * (wood ? 1.55 : 1.05);
      block(ctx, wood, x, -row * s * (wood ? 0.58 : 1.0), s, k);
    }
  }
  ctx.restore();
}

/** Survey stakes and a rope square, for a fort that has no blocks yet. */
function foundation(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = '#d8c58a';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(-12, -6, 24, 10);
  ctx.setLineDash([]);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.fillStyle = '#e9d9a6';
  for (const [x, y] of [[-12, -6], [12, -6], [-12, 4], [12, 4]]) {
    ctx.beginPath();
    ctx.rect(x - 1, y - 6, 2, 7);
    ctx.fill();
    ctx.stroke();
  }
}

/** Loose blocks, for forts too young to have walls. */
function heap(ctx: CanvasRenderingContext2D, f: Fort): void {
  const s = 7;
  let i = 0;
  const stoneFirst = f.stone >= f.wood;
  const kinds: boolean[] = [];
  for (let k = 0; k < f.wood + f.stone; k++) kinds.push(stoneFirst ? k >= f.stone : k < f.wood);
  // bottom row of three, then two, then one
  for (const [row, count] of [[0, 3], [1, 2], [2, 1]] as const) {
    for (let c = 0; c < count && i < kinds.length; c++, i++) {
      block(ctx, kinds[i], -count * s * 0.55 + c * s * 1.1, -row * s * 1.05, s, i);
    }
  }
}

function flag(ctx: CanvasRenderingContext2D, x: number, y: number, timeMs: number): void {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 24);
  ctx.stroke();
  const wave = Math.sin(timeMs / 220) * 2.2;
  ctx.fillStyle = '#ffd21f';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x, y - 24);
  ctx.quadraticCurveTo(x + 8, y - 26 + wave, x + 16, y - 22 + wave * 0.6);
  ctx.quadraticCurveTo(x + 8, y - 20 - wave, x, y - 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** A stone wall of courses of bricks, from y (bottom) up by h. */
function wall(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, merlons: boolean): void {
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = INK;
  box(ctx, x, y - h, w, h, STONE[0]);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = STONE[2];
  const course = 5;
  for (let row = 0, yy = y - course; yy > y - h + 1; row++, yy -= course) {
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + w, yy);
    for (let xx = x + (row % 2 ? 4 : 8); xx < x + w - 1; xx += 8) {
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx, yy + course);
    }
    ctx.stroke();
  }
  if (merlons) {
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = INK;
    const n = Math.max(2, Math.floor(w / 9));
    const m = w / (n * 2 - 1);
    for (let i = 0; i < n; i++) box(ctx, x + i * 2 * m, y - h - 4, m, 4, STONE[1]);
  }
}

/** A plank house on top of the walls, with a gable roof. */
function house(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, roof: boolean): void {
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = INK;
  box(ctx, x, y - h, w, h, WOOD[0]);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = WOOD[2];
  ctx.beginPath();
  for (let xx = x + 5; xx < x + w - 1; xx += 5) {
    ctx.moveTo(xx, y - h);
    ctx.lineTo(xx, y);
  }
  ctx.stroke();
  ctx.fillStyle = '#2f2418';
  ctx.beginPath();
  ctx.rect(x + w / 2 - 3, y - Math.min(10, h), 6, Math.min(10, h));
  ctx.fill();
  if (roof) {
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = INK;
    ctx.fillStyle = ROOF;
    ctx.beginPath();
    ctx.moveTo(x - 3, y - h);
    ctx.lineTo(x + w / 2, y - h - Math.max(9, w * 0.42));
    ctx.lineTo(x + w + 3, y - h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/** A fort that visibly grows: stakes, a heap, then walls, a hut, a roof, a tower and a flag. */
export interface FortLook {
  /** Drawing scale: forts on a titan are scaled to its back. */
  scale?: number;
  /** Block count at which the fort is fully grown (the ground cap by default). */
  cap?: number;
  /** Draw at the origin instead of at the fort's position (the caller has already moved there). */
  at?: { x: number; y: number };
}

/** The widest a fort is drawn, in its own units, at full growth. */
export const FORT_WIDTH = 72;

export function drawFort(ctx: CanvasRenderingContext2D, f: Fort, timeMs = 0, look: FortLook = {}): void {
  const b = fortBlocks(f);
  const grow = Math.sqrt(clamp(b, 0, look.cap ?? FORT_GROUND_CAP) / (look.cap ?? FORT_GROUND_CAP));
  ctx.save();
  ctx.translate(look.at?.x ?? f.x, look.at?.y ?? f.y);
  if (look.scale && look.scale !== 1) ctx.scale(look.scale, look.scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  shadow(ctx, 14 + 40 * grow, 5);
  if (b === 0) foundation(ctx);
  else if (b < 6) heap(ctx, f);
  else {
    const w = 18 + 40 * grow;
    const total = 10 + 44 * grow;
    const stoneShare = b > 0 ? f.stone / b : 0;
    const baseH = Math.max(5, total * (0.3 + 0.35 * stoneShare));
    const bodyH = Math.max(6, total - baseH);
    if (b >= 18) {
      // a side tower, the taller the more blocks
      const tw = Math.max(10, w * 0.32), th = baseH + bodyH * 0.85 + 8 * grow;
      wall(ctx, w / 2 - tw * 0.3, 5, tw, th, b >= 25);
    }
    wall(ctx, -w / 2, 5, w, baseH, false);
    house(ctx, -w / 2 + w * 0.06, 5 - baseH, w * 0.88, bodyH, b >= 9);
    if (b >= READY_BLOCKS) flag(ctx, -w * 0.05, 5 - baseH - bodyH - (b >= 9 ? Math.max(9, w * 0.88 * 0.42) : 0), timeMs);
  }
  ctx.restore();
}

/** Most cannons that are drawn; a fort may have more. */
export const MAX_DRAWN_CANNONS = 12;
/** Ticks a cannon takes to settle back after firing. */
const RECOIL_TICKS = 8;

/**
 * The cannons on a carried fort: small barrels poking out of the titan's back, each kicking back when it fires.
 * Drawn at the titan's centre (tx, ty), after the fort.
 */
export function drawCannons(
  ctx: CanvasRenderingContext2D, f: Fort, tx: number, ty: number, titanRadius: number, count: number, tick: number,
): void {
  const n = Math.min(Math.max(0, Math.floor(count)), MAX_DRAWN_CANNONS);
  if (n === 0) return;
  const s = clamp(titanRadius / 45, 0.6, 2.6);
  ctx.save();
  ctx.translate(tx, ty);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const spot = cannonSpot(i, titanRadius);
    const since = tick - (f.shots?.[i] ?? -CANNON_COOLDOWN);
    const kick = since >= 0 && since < RECOIL_TICKS ? 1 - since / RECOIL_TICKS : 0;
    ctx.save();
    ctx.translate(spot.dx, spot.dy);
    ctx.rotate(spot.angle);
    // carriage and wheel
    ctx.lineWidth = Math.max(0.8, s * 0.9);
    ctx.strokeStyle = INK;
    ctx.fillStyle = WOOD[2];
    ctx.beginPath();
    ctx.rect(-3.5 * s, -2.5 * s, 7 * s, 5 * s);
    ctx.fill();
    ctx.stroke();
    // barrel, pulled back while it recoils
    ctx.translate(-kick * 3.5 * s, 0);
    ctx.fillStyle = '#4b4b57';
    ctx.beginPath();
    ctx.rect(-1 * s, -1.9 * s, 10 * s, 3.8 * s);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6d6d7c';
    ctx.fillRect(0, -1.4 * s, 8 * s, 0.9 * s);
    if (kick > 0.75) {
      ctx.fillStyle = 'rgba(255,200,80,0.9)';
      ctx.beginPath();
      ctx.arc(10.5 * s, 0, 2.6 * s * kick, 0, TAU);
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

/** A faint ring showing how far the fort's shelter reaches. */
export function drawShelter(ctx: CanvasRenderingContext2D, f: Fort, zoom: number): void {
  const r = shelterRadius(f);
  ctx.save();
  ctx.fillStyle = 'rgba(255,225,110,0.07)';
  ctx.beginPath();
  ctx.arc(f.x, f.y, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,230,120,0.5)';
  ctx.lineWidth = 1.4 / Math.max(zoom, 0.1);
  ctx.setLineDash([6 / Math.max(zoom, 0.1), 5 / Math.max(zoom, 0.1)]);
  ctx.stroke();
  ctx.restore();
}
