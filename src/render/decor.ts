/**
 * Fort decor, drawn in the fort's own (turned, scaled) frame so it sways with the fort: fluttering banners and pennants in
 * the tribe's colour, little gardens, lanterns that glow (strongly at night) and a campfire. Render only; the placement is
 * sim/decor.ts's decorSlots.
 */
import { TAU, RIVAL_BANNER, RIVAL_BANNER_TRIM } from './creature';
import type { Decor, DecorSlots } from '../sim/decor';

const INK = '#3a2a1c';
/** Below this zoom nothing is drawn; up to FULL only banners and lantern glows; from FULL everything. */
export const DECOR_MIN_ZOOM = 0.12;
export const DECOR_FULL_ZOOM = 0.35;
export const HOME_BANNER = '#ffd21f';
const HOME_TRIM = '#b4781c';
/** Wear above which banners are tattered (every other pennant gone, the rest torn) and gardens dimmed. */
export const TATTERED_WEAR = 0.6;

export interface DecorLook {
  /** Fort units per titan px (1 / the fort's drawing scale). */
  k: number;
  /** The fort's half-width in drawing units. */
  hw: number;
  timeMs: number;
  /** 0 home, 1 rival. */
  tribe: number;
  wear: number;
  /** 0 (day) to 1 (deep night). */
  night: number;
  zoom: number;
  /** The keep already flies the old tribe flag: do not add another. */
  keepFlag: boolean;
}

/** A banner on a pole at (0, 0), streaming along +x, in the shape of the fort's style. */
export function banner(ctx: CanvasRenderingContext2D, len: number, timeMs: number, phase: number, style: number, tribe: number, torn = false): void {
  const wave = Math.sin(timeMs / 200 + phase) * len * 0.14;
  const wave2 = Math.sin(timeMs / 170 + phase + 1.3) * len * 0.1;
  const cloth = tribe ? RIVAL_BANNER : HOME_BANNER;
  const trim = tribe ? RIVAL_BANNER_TRIM : HOME_TRIM;
  const hgt = len * (style === 2 ? 0.4 : 0.34);
  ctx.lineWidth = Math.max(0.8, len * 0.07);
  ctx.strokeStyle = INK;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  if (style === 0) { // swallowtail
    ctx.quadraticCurveTo(len * 0.5, wave, len, wave2);
    ctx.lineTo(len * (torn ? 0.6 : 0.74), hgt * 0.5 + wave * 0.5);
    ctx.lineTo(len, hgt + wave2);
    ctx.quadraticCurveTo(len * 0.5, hgt + wave, 0, hgt);
  } else if (style === 1) { // triangular pennant
    ctx.quadraticCurveTo(len * 0.5, hgt * 0.1 + wave, len, hgt * 0.5 + wave2);
    ctx.quadraticCurveTo(len * 0.5, hgt * 0.8 + wave, 0, hgt);
  } else if (style === 2) { // square banner with a lower edge
    ctx.quadraticCurveTo(len * 0.35, wave, len * 0.7, wave2);
    ctx.lineTo(len * 0.7, hgt + wave2);
    ctx.quadraticCurveTo(len * 0.35, hgt + wave, 0, hgt);
  } else { // rounded streamer
    ctx.quadraticCurveTo(len * 0.6, wave, len, hgt * 0.35 + wave2);
    ctx.quadraticCurveTo(len * 0.6, hgt * 0.9 + wave, 0, hgt);
  }
  ctx.closePath();
  ctx.fillStyle = cloth;
  ctx.globalAlpha = torn ? 0.85 : 1;
  ctx.fill();
  ctx.stroke();
  ctx.globalAlpha = 1;
  // a trim stripe along the middle
  ctx.beginPath();
  ctx.moveTo(len * 0.1, hgt * 0.5);
  ctx.quadraticCurveTo(len * 0.4, hgt * 0.5 + wave * 0.9, len * 0.62, hgt * 0.5 + wave2 * 0.8);
  ctx.strokeStyle = trim;
  ctx.lineWidth = Math.max(0.8, len * 0.06);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.1, len * 0.09), 0, TAU);
  ctx.fillStyle = '#5a4632';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.fill();
  ctx.stroke();
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, alpha: number, soft: boolean): void {
  if (alpha <= 0.01 || r <= 0) return;
  if (soft) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
  } else ctx.fillStyle = `rgba(${rgb},${alpha * 0.5})`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

const GREENS = ['#5faa43', '#86c95a', '#3f8a35'];
const DULL = ['#8d9a4a', '#a8a95a', '#6f7a3b'];
const FLOWERS = ['#ff7aa8', '#fff2a8', '#c58cff', '#ff9a4d'];

function planter(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, kind: 'bed' | 'tree' | 'cabbage', v: number, lush: number, style: number): void {
  const col = lush > 0.55 ? GREENS : DULL;
  ctx.lineWidth = Math.max(0.7, r * 0.12);
  ctx.strokeStyle = INK;
  if (kind === 'bed') {
    ctx.beginPath();
    ctx.roundRect(x - r * 1.2, y - r * 0.75, r * 2.4, r * 1.5, r * 0.3);
    ctx.fillStyle = '#7a5230';
    ctx.fill();
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const px = x + (i - 1.5) * r * 0.55, py = y + (i % 2 ? 0.25 : -0.25) * r;
      ctx.beginPath();
      ctx.arc(px, py, r * 0.3, 0, TAU);
      ctx.fillStyle = i % 3 === 0 && lush > 0.45 ? FLOWERS[(style + i + Math.floor(v * 4)) % 4] : col[i % 3];
      ctx.fill();
    }
  } else if (kind === 'tree') {
    ctx.beginPath();
    ctx.ellipse(x + r * 0.25, y + r * 0.35, r * 0.95, r * 0.7, 0, 0, TAU);
    ctx.fillStyle = 'rgba(30,25,15,0.2)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.2, 0, TAU);
    ctx.fillStyle = '#6b4a2b';
    ctx.fill();
    for (const [dx, dy, rr, c] of [[-0.35, 0.1, 0.62, 2], [0.35, -0.05, 0.62, 0], [0, -0.3, 0.6, 1]] as const) {
      ctx.beginPath();
      ctx.arc(x + dx * r, y + dy * r, rr * r, 0, TAU);
      ctx.fillStyle = col[c];
      ctx.fill();
      ctx.stroke();
    }
    if (lush > 0.7) { // blossom
      ctx.beginPath();
      ctx.arc(x + r * 0.2, y - r * 0.2, r * 0.16, 0, TAU);
      ctx.fillStyle = FLOWERS[(style + 1) % 4];
      ctx.fill();
    }
  } else { // a cabbage in a pot
    ctx.beginPath();
    ctx.arc(x, y, r * 0.8, 0, TAU);
    ctx.fillStyle = '#b5693a';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, TAU);
    ctx.fillStyle = col[2];
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.42, 0, TAU);
    ctx.fillStyle = col[1];
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.05, y - r * 0.05, r * 0.2, 0, TAU);
    ctx.fillStyle = '#d6ef9a';
    ctx.fill();
  }
}

function campfire(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, timeMs: number, night: number, soft: boolean): void {
  const flick = 0.85 + 0.15 * Math.sin(timeMs / 90) * Math.sin(timeMs / 143 + 1);
  // stones
  ctx.lineWidth = Math.max(0.6, r * 0.1);
  ctx.strokeStyle = INK;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.26, 0, TAU);
    ctx.fillStyle = i % 2 ? '#a9a5b0' : '#8b8794';
    ctx.fill();
    ctx.stroke();
  }
  // logs
  ctx.strokeStyle = '#5a3a1c';
  ctx.lineWidth = Math.max(1, r * 0.22);
  ctx.beginPath();
  ctx.moveTo(x - r * 0.6, y - r * 0.35);
  ctx.lineTo(x + r * 0.6, y + r * 0.35);
  ctx.moveTo(x - r * 0.6, y + r * 0.35);
  ctx.lineTo(x + r * 0.6, y - r * 0.35);
  ctx.stroke();
  // flames
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + timeMs / 700;
    const fr = r * (0.55 - i * 0.12) * flick;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r * 0.15 * (3 - i) / 3, y + Math.sin(a) * r * 0.15 * (3 - i) / 3, fr, 0, TAU);
    ctx.fillStyle = ['#ff7a1f', '#ffb52e', '#fff0a0'][i];
    ctx.fill();
  }
  // smoke: pale puffs that drift off and fade
  for (let i = 0; i < 3; i++) {
    const ph = ((timeMs / 1800 + i / 3) % 1);
    ctx.beginPath();
    ctx.arc(x + ph * r * 2.2, y - ph * r * 1.2 + Math.sin(ph * 6 + i) * r * 0.2, r * (0.25 + 0.5 * ph), 0, TAU);
    ctx.fillStyle = `rgba(210,205,200,${0.3 * (1 - ph)})`;
    ctx.fill();
  }
  glow(ctx, x, y, r * 6, '255,160,60', (0.1 + 0.5 * night) * flick, soft);
}

/**
 * Draws a long fort's decor. `slots` are in the titan's px frame; `o.k` turns them into the fort's drawing units.
 * zoom < DECOR_MIN_ZOOM draws nothing; below DECOR_FULL_ZOOM only banners and lantern glows.
 */
export function drawLongDecor(ctx: CanvasRenderingContext2D, slots: DecorSlots, decor: Decor, o: DecorLook): void {
  if (o.zoom < DECOR_MIN_ZOOM || decor.level === 0) return;
  const full = o.zoom >= DECOR_FULL_ZOOM;
  const tattered = o.wear > TATTERED_WEAR;
  const hw = o.hw, k = o.k;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (full) {
    const lush = tattered ? decor.lush * 0.6 : decor.lush;
    if (tattered) ctx.globalAlpha = 0.8;
    for (const g of slots.gardens) planter(ctx, g.x * k, g.y * k, Math.max(2, g.r * k), g.kind, g.v, lush, decor.style);
    ctx.globalAlpha = 1;
    if (slots.campfire) campfire(ctx, slots.campfire.x * k, slots.campfire.y * k, Math.max(2, slots.campfire.r * k), o.timeMs, o.night, true);
  }
  // banners: the keep's has its own flag; a tattered fort has lost every other pennant
  let n = 0;
  const len = Math.max(5, hw * 0.3);
  for (const b of slots.banners) {
    if (b.kind === 'keep' && o.keepFlag) continue;
    if (tattered && n++ % 2 === 1) continue;
    ctx.save();
    ctx.translate(b.x * k, b.y * k);
    banner(ctx, b.kind === 'rim' ? len : len * 1.1, o.timeMs, b.x * 0.37 + b.y * 0.21, decor.style, o.tribe, tattered);
    ctx.restore();
  }
  // lanterns: a warm light on each tower top, with a soft halo that swells at night
  const prev = ctx.globalCompositeOperation;
  for (const l of slots.lanterns) {
    const x = l.x * k + l.r * k * 0.5, y = l.y * k - l.r * k * 0.5;
    const flick = 0.9 + 0.1 * Math.sin(o.timeMs / 130 + l.x);
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.3, hw * 0.045), 0, TAU);
    ctx.fillStyle = o.night > 0.3 ? '#fff0b0' : '#e8b34a';
    ctx.fill();
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, x, y, Math.max(6, hw * (0.35 + 0.25 * o.night)), '255,190,80', (tattered ? 0.5 : 1) * (0.12 + 0.6 * o.night) * flick, full);
    ctx.globalCompositeOperation = prev;
  }
  ctx.restore();
}

/** A ground fort's banners: pennants on its corner towers, count by blocks (a few at most). Same shapes as a carried fort's. */
export function drawGroundBanners(ctx: CanvasRenderingContext2D, decor: Decor, h: number, timeMs: number, tribe: number, wear: number, zoom: number): void {
  if (zoom < DECOR_MIN_ZOOM || decor.banners <= 0) return;
  const n = Math.min(4, Math.max(1, decor.banners - 1));
  const rt = h * 0.27;
  const spots: [number, number][] = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
  const tattered = wear > TATTERED_WEAR;
  for (let i = 0; i < n; i++) {
    if (tattered && i % 2 === 1) continue;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.translate(spots[i][0] * (h - rt), spots[i][1] * (h - rt));
    banner(ctx, Math.max(5, h * 0.24), timeMs, i * 1.7 + decor.seed % 7, decor.style, tribe, tattered);
    ctx.restore();
  }
}
