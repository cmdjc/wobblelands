/** Food. Plants are stamped from sprites so thousands stay cheap. */
import { clamp } from '../core/rng';
import type { Food, Terrain } from '../core/types';
import { TAU } from './creature';
import { VINE_MAX_LENGTH } from '../sim/vines';
import { MOTHER_VINE_MAX_LENGTH } from '../sim/mother';
import { CABBAGE_MAX_SCALE, GIANT_RADIUS, MAX_CABBAGE_RADIUS, SLAB_ENERGY, cabbageCap, cabbageRadius, cabbageSize } from '../sim/food';
import { terrainAt } from '../sim/terrain';
import type { SpriteCache } from './sprites';
import { drawCarcass } from './legacy';

export const TOXIC = 0.25;

export const foodRadius = (f: Food) => clamp(2.5 + Math.sqrt(Math.max(0, f.energy)) * 0.55, 3, 8.5);

const PLANT_R = 12;   // berry-bush radius in sprite pixels
const PLANT_EDGE = PLANT_R * 4;

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string): void {
  ctx.beginPath();
  ctx.arc(x * PLANT_R, y * PLANT_R, r * PLANT_R, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function paintPlant(ctx: CanvasRenderingContext2D, toxic: boolean, detail: boolean): void {
  ctx.lineWidth = detail ? 2.5 : 4;
  if (toxic) {
    dot(ctx, 0, 0, 1, '#9b4fc0', '#3d1650');
    if (detail) {
      dot(ctx, -0.35, -0.3, 0.27, '#d8ff62');
      dot(ctx, 0.4, 0.05, 0.2, '#d8ff62');
      dot(ctx, -0.1, 0.45, 0.17, '#d8ff62');
    } else dot(ctx, 0, 0, 0.35, '#d8ff62');
  } else if (detail) {
    // two leaves and a berry
    dot(ctx, -0.55, 0.2, 0.75, '#3f9c34', '#1f5a1c');
    dot(ctx, 0.55, 0.2, 0.75, '#56b83f', '#1f5a1c');
    dot(ctx, 0, -0.45, 0.6, '#d9f56a', '#4c6b14');
  } else dot(ctx, 0, 0, 0.9, '#2f8a2a', '#c9ee6c');
}

/** A baby cabbage: a pale ring of outer leaves round a tighter, lighter heart. Plain plant food that sprouted on a patch. */
function paintSeedling(ctx: CanvasRenderingContext2D, detail: boolean): void {
  ctx.lineWidth = detail ? 2.5 : 4;
  if (!detail) { dot(ctx, 0, 0, 0.95, '#7fd18a', '#1c6a4a'); return; }
  dot(ctx, 0, 0.05, 1, '#58b87a', '#1c6a4a');
  dot(ctx, 0, 0, 0.66, '#8fdc98', '#2c8458');
  dot(ctx, 0.05, -0.05, 0.3, '#d3f5b8');
}

function drumstick(ctx: CanvasRenderingContext2D, f: Food, detail: boolean): void {
  const r = foodRadius(f) * 1.15;
  const rotten = f.age > 300;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate((f.id % 7) * 0.9);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#4a2b1c';
  ctx.lineWidth = r * 0.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(r * 1.4, 0);
  ctx.stroke();
  ctx.strokeStyle = '#fbf3df';
  ctx.lineWidth = r * 0.32;
  ctx.stroke();
  ctx.fillStyle = '#fbf3df';
  ctx.beginPath();
  ctx.arc(r * 1.45, -r * 0.22, r * 0.25, 0, TAU);
  ctx.arc(r * 1.45, r * 0.22, r * 0.25, 0, TAU);
  ctx.fill();
  ctx.fillStyle = f.toxicity > TOXIC ? '#8d4aa0' : rotten ? '#8a7a48' : '#c25a3c';
  ctx.strokeStyle = '#4a2b1c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(-r * 0.2, 0, r, r * 0.82, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  if (detail) {
    ctx.fillStyle = 'rgba(255,230,200,0.45)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.45, -r * 0.3, r * 0.35, r * 0.18, -0.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** Angle difference, wrapped to -PI..PI. */
const turn = (a: number) => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;

/**
 * Path of an ellipse whose edge has bite-shaped notches: one more for every seventh of it that has gone.
 * Spread by the golden angle so the bites never line up.
 */
function chewed(ctx: CanvasRenderingContext2D, rx: number, ry: number, eaten: number, seed: number): void {
  const bites = Math.round(clamp(eaten, 0, 1) * 7);
  const steps = 56;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * TAU;
    let cut = 0;
    for (let b = 0; b < bites; b++) {
      const d = Math.abs(turn(a - (seed * 1.7 + b * 2.399)));
      if (d < 0.3) cut = Math.max(cut, 0.17 * Math.cos((d / 0.3) * (Math.PI / 2)));
    }
    const x = Math.cos(a) * rx * (1 - cut), y = Math.sin(a) * ry * (1 - cut);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function steam(ctx: CanvasRenderingContext2D, r: number, age: number, timeMs: number): void {
  const fade = 1 - age / 260;
  ctx.lineWidth = Math.max(1.5, r * 0.06);
  for (let i = 0; i < 3; i++) {
    const x0 = r * (-0.35 + i * 0.35);
    const sway = Math.sin(timeMs * 0.003 + i * 2) * r * 0.1;
    ctx.strokeStyle = `rgba(255,255,255,${0.5 * fade})`;
    ctx.beginPath();
    ctx.moveTo(x0, -r * 0.62);
    ctx.bezierCurveTo(x0 + sway, -r * 0.85, x0 - sway, -r * 1.0, x0 + sway * 0.5, -r * 1.25);
    ctx.stroke();
  }
}

/**
 * A huge glazed ham on the bone, scored and studded with cloves, tied with string and flying a flag.
 * Steam while fresh, flies when old; bites come out of its edge as it is eaten or rots.
 */
function slab(ctx: CanvasRenderingContext2D, f: Food, timeMs: number, fine: boolean): void {
  const left = clamp(f.energy / SLAB_ENERGY, 0, 1);
  const r = GIANT_RADIUS * (0.55 + 0.45 * left);
  const eaten = 1 - left;
  const old = f.age > 330;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // soft shadow
  ctx.fillStyle = 'rgba(30,25,15,0.2)';
  ctx.beginPath();
  ctx.ellipse(r * 0.15, r * 0.7, r * 1.1, r * 0.35, 0, 0, TAU);
  ctx.fill();
  if (fine && !old && f.age < 260) steam(ctx, r, f.age, timeMs);
  // bone: shaft and a knobbly end
  ctx.strokeStyle = '#4a2b1c';
  ctx.lineWidth = r * 0.3;
  ctx.beginPath();
  ctx.moveTo(-r * 0.5, 0);
  ctx.lineTo(-r * 1.3, 0);
  ctx.stroke();
  ctx.strokeStyle = '#fbf3df';
  ctx.lineWidth = r * 0.18;
  ctx.stroke();
  ctx.fillStyle = '#fbf3df';
  ctx.strokeStyle = '#4a2b1c';
  ctx.lineWidth = Math.max(1.2, r * 0.045);
  for (const [x, y, k] of [[-1.42, -0.17, 0.17], [-1.42, 0.17, 0.17], [-1.52, 0, 0.1]]) {
    ctx.beginPath();
    ctx.arc(r * x, r * y, r * k, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  // fat rim, then the meat
  chewed(ctx, r * 1.05, r * 0.83, eaten, f.id);
  ctx.fillStyle = '#fbe6dc';
  ctx.strokeStyle = '#6b2a2e';
  ctx.lineWidth = Math.max(1.5, r * 0.05);
  ctx.fill();
  ctx.stroke();
  chewed(ctx, r * 0.93, r * 0.71, eaten, f.id);
  ctx.fillStyle = old ? '#b9916b' : '#e5787f';
  ctx.fill();
  if (fine) {
    ctx.save();
    chewed(ctx, r * 0.93, r * 0.71, eaten, f.id);
    ctx.clip();
    // scoring in a diamond pattern, with a clove where the cuts cross
    ctx.strokeStyle = old ? '#8a6a46' : '#b9484f';
    ctx.lineWidth = Math.max(1, r * 0.03);
    const gap = r * 0.3;
    for (let i = -6; i <= 6; i++) {
      ctx.beginPath();
      ctx.moveTo(i * gap - r, -r);
      ctx.lineTo(i * gap + r, r);
      ctx.moveTo(i * gap + r, -r);
      ctx.lineTo(i * gap - r, r);
      ctx.stroke();
    }
    ctx.fillStyle = '#3b2216';
    for (let i = -3; i <= 3; i++) {
      for (let j = -2; j <= 2; j++) {
        if ((i + j) % 2) continue;
        ctx.beginPath();
        ctx.arc(i * gap, j * gap, Math.max(1, r * 0.035), 0, TAU);
        ctx.fill();
      }
    }
    // glaze: a wide soft highlight and a sharp glint
    ctx.fillStyle = 'rgba(255,240,215,0.28)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.2, -r * 0.35, r * 0.6, r * 0.22, -0.3, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(1.5, r * 0.05);
    ctx.beginPath();
    ctx.arc(-r * 0.1, -r * 0.05, r * 0.62, Math.PI * 1.15, Math.PI * 1.45);
    ctx.stroke();
    ctx.restore();
    // string tied around it, with a knot on top
    ctx.strokeStyle = '#d9b97a';
    ctx.lineWidth = Math.max(1.5, r * 0.045);
    ctx.beginPath();
    ctx.ellipse(-r * 0.22, 0, r * 0.1, r * 0.7, 0, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(r * 0.4, 0, r * 0.08, r * 0.58, 0, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#d9b97a';
    ctx.beginPath();
    ctx.arc(-r * 0.22, -r * 0.7, r * 0.07, 0, TAU);
    ctx.fill();
  }
  // the flag
  const px = r * 0.3, top = -r * 1.35;
  ctx.strokeStyle = '#4a2b1c';
  ctx.lineWidth = Math.max(1.5, r * 0.045);
  ctx.beginPath();
  ctx.moveTo(px, -r * 0.2);
  ctx.lineTo(px, top);
  ctx.stroke();
  const wave = (x: number) => Math.sin(timeMs * 0.006 + f.id + x * 5) * r * 0.05 * x;
  ctx.fillStyle = '#ffcf2e';
  ctx.beginPath();
  ctx.moveTo(px, top);
  for (let i = 1; i <= 6; i++) ctx.lineTo(px + (i / 6) * r * 0.85, top + wave(i / 6));
  for (let i = 6; i >= 0; i--) ctx.lineTo(px + (i / 6) * r * 0.85, top + r * 0.42 + wave(i / 6));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (fine) {
    ctx.fillStyle = '#e0301e';
    ctx.beginPath();
    ctx.arc(px + r * 0.3, top + r * 0.21 + wave(0.35), r * 0.09, 0, TAU);
    ctx.fill();
  }
  if (old) {
    ctx.fillStyle = '#2a2622';
    const flies = fine ? 7 : 4;
    for (let i = 0; i < flies; i++) {
      const a = timeMs * 0.004 * (1 + (i % 3) * 0.3) + i * 1.3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 1.0, Math.sin(a * 1.3) * r * 0.75 - r * 0.3, Math.max(1.2, r * 0.045), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** A leaf: a pointed oval along +x from the origin, with a central vein and side veins. */
function leaf(ctx: CanvasRenderingContext2D, len: number, wid: number, fill: string, line: string, fine: boolean, frill: number, veins = 3): void {
  ctx.beginPath();
  const steps = 18;
  for (let i = 0; i <= steps * 2; i++) {
    const t = i <= steps ? i / steps : 2 - i / steps;
    const side = i <= steps ? -1 : 1;
    const x = t * len;
    const w = Math.sin(t * Math.PI) ** 0.8 * wid * (1 + frill * Math.sin(t * 22 + side));
    if (i === 0) ctx.moveTo(x, 0);
    else ctx.lineTo(x, side * w);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
  if (!fine) return;
  ctx.strokeStyle = line;
  ctx.beginPath();
  ctx.moveTo(len * 0.05, 0);
  ctx.lineTo(len * 0.95, 0);
  for (let i = 1; i <= veins; i++) {
    const x = len * (0.18 + i * (0.6 / veins));
    ctx.moveTo(x, 0);
    ctx.lineTo(x + len * 0.12, -wid * 0.6 * Math.sin((x / len) * Math.PI));
    ctx.moveTo(x, 0);
    ctx.lineTo(x + len * 0.12, wid * 0.6 * Math.sin((x / len) * Math.PI));
  }
  ctx.stroke();
}

/** Darkens a #rrggbb colour towards a deep green by k (0..1): old cabbages are a richer green. */
function deepen(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number, to: number) => Math.round(c + (to - c) * k);
  return `rgb(${mix((n >> 16) & 255, 20)},${mix((n >> 8) & 255, 80)},${mix(n & 255, 28)})`;
}

/** Leaf layers, outermost first: [scale, leaves, fill, rotation offset, size that brings the layer in]. */
const LAYERS: readonly (readonly [number, number, string, number, number])[] = [
  [1.05, 8, '#43a037', 0, 0],
  [0.9, 9, '#58b03c', 0.3, 0.67],
  [0.72, 7, '#6cc24a', 0.5, 0],
  [0.62, 8, '#7acb52', 0.9, 0.33],
  [0.5, 6, '#8bd65e', 0.2, 0],
  [0.38, 6, '#9ade6c', 0.6, 0.9],
];

/** A giant cabbage: frilly overlapping leaves with veins around a pale heart, dewy, and with the odd visitor. It gains layers, dew and visitors as it grows. */
function cabbage(ctx: CanvasRenderingContext2D, f: Food, timeMs: number, fine: boolean, zoom = 1): void {
  const size = cabbageSize(f.age, f.mother);
  const grown = Math.min(1, (size - 1) / 2); // 0 when new, 1 when fully grown (a mother stays at 1)
  const left = clamp(f.energy / cabbageCap(size, f.mother), 0, 1);
  const r = cabbageRadius(f) * (0.55 + 0.45 * left);
  const eaten = 1 - left;
  const deep = 0.28 * grown;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.fillStyle = 'rgba(30,25,15,0.2)';
  ctx.beginPath();
  ctx.ellipse(r * 0.1, r * 0.75, r * 1.0, r * 0.3, 0, 0, TAU);
  ctx.fill();
  // silhouette with the nibbled edge; everything else is clipped to it
  chewed(ctx, r, r, eaten, f.id);
  ctx.fillStyle = deepen('#2f7a2c', deep);
  ctx.strokeStyle = '#1f5a1c';
  ctx.lineWidth = Math.max(1.5, r * 0.05 / Math.sqrt(size));
  ctx.fill();
  ctx.save();
  chewed(ctx, r, r, eaten, f.id);
  ctx.clip();
  ctx.lineWidth = Math.max(1, r * 0.035 / Math.sqrt(size));
  // outer leaves, then ever tighter layers: three at first, six when fully grown
  const veins = 3 + Math.round(3 * grown);
  LAYERS.forEach(([scale, count, fill, offset, from], layer) => {
    if (grown < from) return;
    if (f.mother && !fine && layer % 2 === 1) return; // far away a mother skips half her layers
    const leaves = layer === 0 ? count + Math.round(4 * grown) : count;
    for (let i = 0; i < leaves; i++) {
      ctx.save();
      ctx.rotate((i / leaves) * TAU + f.id * (layer % 2 ? 1 : 0.6) + offset);
      const hue = layer === 0 && i % 2 ? '#4fa83a' : fill;
      leaf(ctx, r * scale, r * scale * 0.5, deepen(hue, deep), deepen('#2a6d28', deep), fine, layer === 0 ? 0.07 : 0.04, veins);
      ctx.restore();
    }
  });
  ctx.fillStyle = '#c9f09a';
  ctx.strokeStyle = '#6aa83e';
  ctx.beginPath();
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * TAU;
    const w = r * 0.24 * (1 + 0.1 * Math.sin(a * 4 + f.id));
    if (i === 0) ctx.moveTo(Math.cos(a) * w, Math.sin(a) * w);
    else ctx.lineTo(Math.cos(a) * w, Math.sin(a) * w);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (fine) {
    // dew: more drops on a bigger cabbage, always in the same places
    const drops = 9 + Math.round(15 * grown);
    for (let i = 0; i < drops; i++) {
      const a = i * 2.4 + f.id, d = r * (0.3 + 0.6 * ((i * 37) % 10) / 10);
      const x = Math.cos(a) * d, y = Math.sin(a) * d, dr = r * (0.035 + 0.02 * (i % 3)) * (1 - 0.3 * grown);
      ctx.fillStyle = 'rgba(225,246,255,0.8)';
      ctx.strokeStyle = 'rgba(30,90,110,0.5)';
      ctx.lineWidth = Math.max(0.8, r * 0.015);
      ctx.beginPath();
      ctx.arc(x, y, dr, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x - dr * 0.3, y - dr * 0.3, dr * 0.3, 0, TAU);
      ctx.fill();
    }
    // shine
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.3, -r * 0.4, r * 0.55, r * 0.22, -0.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  if (fine && size > THORNS_FROM) thorns(ctx, f, r, size, eaten);
  if (fine && left > 0.45) visitors(ctx, f, r, timeMs, 1 + Math.round(2 * grown));
  if (f.mother) crown(ctx, f, r, timeMs, zoom);
  ctx.restore();
}

/** A mother's crown of gold points round her heart, a pennant on a pole, and (zoomed in) her name above her. */
function crown(ctx: CanvasRenderingContext2D, f: Food, r: number, timeMs: number, zoom: number): void {
  const c = r * 0.16;
  ctx.lineWidth = Math.max(1.5, r * 0.012);
  ctx.strokeStyle = '#8a6a12';
  ctx.fillStyle = '#f4cf4a';
  ctx.beginPath();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU, d = i % 2 ? c * 0.78 : c * 1.22;
    if (i === 0) ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d);
    else ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e04a4a';
  ctx.beginPath();
  ctx.arc(0, 0, c * 0.3, 0, TAU);
  ctx.fill();
  ctx.stroke();
  // pennant: a pole from the heart and a red flag that waves
  const top = -r * 0.34;
  ctx.strokeStyle = '#5b3a17';
  ctx.lineWidth = Math.max(2, r * 0.012);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, top);
  ctx.stroke();
  const wave = Math.sin(timeMs / 300 + f.id) * r * 0.012;
  ctx.fillStyle = '#e04a4a';
  ctx.strokeStyle = '#7a1c1c';
  ctx.lineWidth = Math.max(1.5, r * 0.008);
  ctx.beginPath();
  ctx.moveTo(0, top);
  ctx.quadraticCurveTo(r * 0.1, top - r * 0.03 + wave, r * 0.2, top + r * 0.025);
  ctx.quadraticCurveTo(r * 0.1, top + r * 0.04 - wave, 0, top + r * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (zoom >= NAME_ZOOM && f.name) {
    // the name, in screen-sized letters above her rim
    const fs = 17 / zoom;
    const y = -r - fs * 1.1;
    const w = f.name.length * fs * 0.56 + fs;
    ctx.fillStyle = 'rgba(30,38,24,0.78)';
    ctx.beginPath();
    ctx.rect(-w / 2, y - fs * 0.95, w, fs * 1.4);
    ctx.fill();
    ctx.fillStyle = '#f4e9b0';
    ctx.font = `bold ${fs}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(f.name, 0, y);
  }
}

/** The mother's name is shown from this zoom in. */
export const NAME_ZOOM = 0.3;

/** Cabbages bigger than this grow thorns on their outer leaves. */
const THORNS_FROM = 1.6;

/** Small pale thorns along the outer leaf edge: more of them on a bigger cabbage, always in the same places. */
function thorns(ctx: CanvasRenderingContext2D, f: Food, r: number, size: number, eaten: number): void {
  const n = Math.round(10 + 22 * clamp((size - THORNS_FROM) / (CABBAGE_MAX_SCALE - THORNS_FROM), 0, 1));
  ctx.fillStyle = '#eef3c8';
  ctx.strokeStyle = '#7d8c43';
  ctx.lineWidth = Math.max(0.8, r * 0.012);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + f.id * 0.37 + Math.sin(i * 12.9898 + f.id) * 0.08;
    const len = r * (0.05 + 0.025 * ((i * 7 + f.id) % 3)), half = r * 0.022;
    const base = r * (0.97 - 0.04 * eaten);
    const ux = Math.cos(a), uy = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(ux * base - uy * half, uy * base + ux * half);
    ctx.lineTo(ux * (base + len), uy * (base + len));
    ctx.lineTo(ux * base + uy * half, uy * base - ux * half);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/** A ladybird that sits still and a caterpillar that has all the time in the world. */
function visitors(ctx: CanvasRenderingContext2D, f: Food, r: number, timeMs: number, count = 1): void {
  for (let k = 0; k < count; k++) {
    const a = (f.id * 0.9 + k * 2.1) % TAU, d = r * (0.58 + 0.12 * k);
    ladybird(ctx, r, Math.cos(a) * d, Math.sin(a) * d);
  }
  for (let k = 0; k < (count > 2 ? 2 : 1); k++) caterpillar(ctx, f, r, timeMs, k);
}

function ladybird(ctx: CanvasRenderingContext2D, r: number, px: number, py: number): void {
  ctx.save();
  ctx.translate(px, py);
  ctx.fillStyle = '#d6322a';
  ctx.strokeStyle = '#1b1b1f';
  ctx.lineWidth = Math.max(0.8, r * 0.015);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.075, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1b1b1f';
  for (const [x, y] of [[-0.03, -0.025], [0.025, 0.02], [-0.02, 0.04]]) {
    ctx.beginPath();
    ctx.arc(r * x, r * y, r * 0.014, 0, TAU);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(r * 0.075, 0, r * 0.03, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** A caterpillar inching around the middle. */
function caterpillar(ctx: CanvasRenderingContext2D, f: Food, r: number, timeMs: number, k: number): void {
  const t = timeMs * 0.0002 * (k ? -0.7 : 1) + f.id + k * 3;
  const ring = r * (0.42 + 0.3 * k);
  for (let i = 3; i >= 0; i--) {
    const ang = t - i * 0.11;
    const x = Math.cos(ang) * ring, y = Math.sin(ang) * ring + Math.sin(timeMs * 0.01 + i) * r * 0.012;
    ctx.fillStyle = i === 0 ? '#e9d34a' : '#b8e04a';
    ctx.strokeStyle = '#4c6b14';
    ctx.lineWidth = Math.max(0.8, r * 0.015);
    ctx.beginPath();
    ctx.arc(x, y, r * (i === 0 ? 0.052 : 0.045), 0, TAU);
    ctx.fill();
    ctx.stroke();
    if (i === 0) {
      ctx.fillStyle = '#1b1b1f';
      ctx.beginPath();
      ctx.arc(x + Math.cos(ang + 1.57) * r * 0.02, y + Math.sin(ang + 1.57) * r * 0.02, r * 0.01, 0, TAU);
      ctx.fill();
    }
  }
}

/** Draws the giant cabbages. Call after drawFood and drawVines: cabbages rise over plants and vines (creatures still draw over them). */
export function drawCabbages(ctx: CanvasRenderingContext2D, food: Food[], zoom: number, timeMs = 0): void {
  for (const f of food) if (f.giant === 'cabbage') cabbage(ctx, f, timeMs, zoom >= 0.35, zoom);
}

/** Draws every food but the giant cabbages (plants, meat, slabs); see drawCabbages. */
export function drawFood(ctx: CanvasRenderingContext2D, sprites: SpriteCache, food: Food[], zoom: number, timeMs = 0, terrain?: Terrain): void {
  const detail = zoom >= 0.9;
  for (const f of food) {
    if (f.giant === 'slab') {
      slab(ctx, f, timeMs, zoom >= 0.35);
      continue;
    }
    if (f.corpse) { drawCarcass(ctx, f, timeMs, zoom >= 0.35); continue; }
    if (f.giant === 'cabbage') continue; // drawn later by drawCabbages, over plants and vines
    if (f.kind === 'meat') {
      drumstick(ctx, f, detail);
      continue;
    }
    const toxic = f.toxicity > TOXIC;
    // On cabbage patch two plants in three show as baby cabbages (look only; they are ordinary plant food).
    const seedling = !toxic && terrain !== undefined && f.id % 3 !== 0 && terrainAt(terrain, f.x, f.y) === 'patch';
    const sprite = seedling ? sprites(`seedling|${detail}`, PLANT_EDGE, (s) => paintSeedling(s, detail)) : sprites(`p${toxic}|${detail}`, PLANT_EDGE, (s) => paintPlant(s, toxic, detail));
    const half = foodRadius(f) * 2;
    ctx.drawImage(sprite, f.x - half, f.y - half, half * 2, half * 2);
  }
}

/** Vines are drawn only this far out; below it they would be a few pixels. */
export const VINE_MIN_ZOOM = 0.15;
/** How far from a cabbage's centre its vines can reach, for culling. */
export const VINE_REACH = GIANT_RADIUS * CABBAGE_MAX_SCALE + VINE_MAX_LENGTH + 60;
/** The same for a mother: her whole body plus her longest vine. */
export const MOTHER_VINE_REACH = MAX_CABBAGE_RADIUS + MOTHER_VINE_MAX_LENGTH + 60;

const VINE_POINTS = 10;

/** Points along a vine from its start (inside the cabbage) to its creeping tip, wobbling gently, seeded by the cabbage and vine. */
function vinePoints(f: Food, i: number, from: number, to: number, angle: number): [number, number][] {
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const phase = f.id * 1.7 + i * 2.3, waves = 1.3 + ((f.id + i) % 3) * 0.4;
  const pts: [number, number][] = [];
  for (let k = 0; k <= VINE_POINTS; k++) {
    const t = k / VINE_POINTS, d = from + (to - from) * t;
    const off = Math.sin(phase + t * waves * TAU) * 11 * Math.min(1, t * 4);
    pts.push([f.x + ux * d - uy * off, f.y + uy * d + ux * off]);
  }
  return pts;
}

/** Draws every vine of these cabbages. Call before drawFood: vines lie under the cabbages and everything else. */
export function drawVines(ctx: CanvasRenderingContext2D, food: Food[], zoom: number, timeMs = 0): void {
  if (zoom < VINE_MIN_ZOOM) return;
  const fine = zoom >= 0.35;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const f of food) {
    if (f.giant !== 'cabbage' || !f.vines || f.vines.length === 0) continue;
    const R = cabbageRadius(f);
    f.vines.forEach((v, i) => {
      const reach = v.sprouted ? v.length : Math.max(v.grown, 0);
      if (reach <= 0 && !v.sprouted) return;
      const pts = vinePoints(f, i, R * 0.8, R + reach, v.angle);
      const thick = 14 - 3 * (v.length > 0 ? reach / v.length : 0);
      const thin = thick * 0.4;
      for (const pass of [0, 1]) {
        ctx.strokeStyle = pass === 0 ? '#1f4f1a' : '#5db43e';
        for (let k = 1; k < pts.length; k++) {
          const t = k / (pts.length - 1);
          const w = thick + (thin - thick) * t;
          ctx.lineWidth = pass === 0 ? w + 4 : w;
          ctx.beginPath();
          ctx.moveTo(pts[k - 1][0], pts[k - 1][1]);
          ctx.lineTo(pts[k][0], pts[k][1]);
          ctx.stroke();
          if (!fine) break; // far away one straight stroke is plenty
        }
        if (!fine) {
          ctx.lineWidth = pass === 0 ? thick * 0.7 + 3 : thick * 0.7;
          ctx.beginPath();
          ctx.moveTo(pts[1][0], pts[1][1]);
          ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
          ctx.stroke();
        }
      }
      if (!fine) return;
      // tiny leaves and curly tendrils along the stem, in the same places every frame
      for (let k = 2; k < pts.length - 1; k++) {
        const [x, y] = pts[k], [px, py] = pts[k - 1];
        const a = Math.atan2(y - py, x - px), side = (k + i) % 2 ? 1 : -1;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a + side * 0.9);
        ctx.fillStyle = '#6fc84a';
        ctx.strokeStyle = '#1f4f1a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(13, 0, 14, 6.5, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        if (k % 2 === 0) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(a - side * 1.1);
          ctx.strokeStyle = '#3f8f30';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(14, side * 8, 22, side * 2);
          ctx.arc(19, -side * 4, 6, side > 0 ? 0.6 : -0.6, side > 0 ? 4.9 : -4.9, side < 0);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (!v.sprouted) {
        // the bud at the creeping tip, pulsing a little
        const [x, y] = pts[pts.length - 1];
        const pulse = 1 + 0.12 * Math.sin(timeMs / 260 + f.id);
        ctx.fillStyle = '#d9f56a';
        ctx.strokeStyle = '#4c6b14';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(x, y, 9 * pulse, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#6fc84a';
        ctx.beginPath();
        ctx.ellipse(x - 6, y - 8, 8, 3.5, -0.9, 0, TAU);
        ctx.ellipse(x + 6, y - 8, 8, 3.5, 0.9, 0, TAU);
        ctx.fill();
      }
    });
  }
  ctx.restore();
}
