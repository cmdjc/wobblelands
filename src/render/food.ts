/** Food. Plants are stamped from sprites so thousands stay cheap. */
import { clamp } from '../core/rng';
import type { Food } from '../core/types';
import { TAU } from './creature';
import type { SpriteCache } from './sprites';

export const TOXIC = 0.25;

const foodRadius = (f: Food) => clamp(2.5 + Math.sqrt(Math.max(0, f.energy)) * 0.55, 3, 8.5);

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

const GIANT_MAX = 26; // world radius of a fresh giant, as GIANT_RADIUS in sim/food.ts

/** A big ham on the bone with a tiny flag stuck in it; flies gather as it ages. */
function slab(ctx: CanvasRenderingContext2D, f: Food, timeMs: number): void {
  const k = clamp(Math.sqrt(f.energy / 900), 0.25, 1);
  const r = GIANT_MAX * k;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // bone, sticking out at the left
  ctx.strokeStyle = '#4a2b1c';
  ctx.lineWidth = r * 0.34;
  ctx.beginPath();
  ctx.moveTo(-r * 0.4, 0);
  ctx.lineTo(-r * 1.25, 0);
  ctx.stroke();
  ctx.strokeStyle = '#fbf3df';
  ctx.lineWidth = r * 0.2;
  ctx.stroke();
  ctx.fillStyle = '#fbf3df';
  ctx.beginPath();
  ctx.arc(-r * 1.3, -r * 0.16, r * 0.15, 0, TAU);
  ctx.arc(-r * 1.3, r * 0.16, r * 0.15, 0, TAU);
  ctx.fill();
  // meat
  const old = f.age > 330;
  ctx.fillStyle = old ? '#b9916b' : '#e57f86';
  ctx.strokeStyle = '#6b2a2e';
  ctx.lineWidth = Math.max(1.2, r * 0.07);
  ctx.beginPath();
  ctx.ellipse(r * 0.1, 0, r, r * 0.78, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  // fat marbling and shine
  ctx.strokeStyle = '#fde9e4';
  ctx.lineWidth = r * 0.07;
  for (const [a, b] of [[-0.4, -0.2], [0.1, 0.25], [0.45, -0.3]]) {
    ctx.beginPath();
    ctx.moveTo(r * a - r * 0.25, r * b - r * 0.15);
    ctx.quadraticCurveTo(r * a, r * b + r * 0.25, r * a + r * 0.3, r * b - r * 0.1);
    ctx.stroke();
  }
  // the flag
  ctx.strokeStyle = '#4a2b1c';
  ctx.lineWidth = Math.max(1, r * 0.05);
  ctx.beginPath();
  ctx.moveTo(r * 0.2, -r * 0.2);
  ctx.lineTo(r * 0.2, -r * 1.1);
  ctx.stroke();
  const wave = Math.sin(timeMs * 0.006 + f.id) * r * 0.06;
  ctx.fillStyle = '#ffcf2e';
  ctx.beginPath();
  ctx.moveTo(r * 0.2, -r * 1.1);
  ctx.lineTo(r * 0.75, -r * 0.98 + wave);
  ctx.lineTo(r * 0.2, -r * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (old) {
    ctx.fillStyle = '#2a2622';
    for (let i = 0; i < 4; i++) {
      const a = timeMs * 0.004 + i * 1.6;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.9, Math.sin(a * 1.3) * r * 0.7 - r * 0.2, Math.max(1, r * 0.05), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** A big, round, layered cabbage. It shrinks as it is eaten and swells back as it regrows. */
function cabbage(ctx: CanvasRenderingContext2D, f: Food): void {
  const k = clamp(Math.sqrt(f.energy / 500), 0.25, 1);
  const r = GIANT_MAX * k;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.2, r * 0.08);
  ctx.strokeStyle = '#1f5a1c';
  const rings: [number, string][] = [[1, '#4fa83a'], [0.82, '#6cc24a'], [0.62, '#8bd65e'], [0.4, '#b4ea84']];
  for (const [scale, fill] of rings) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * TAU;
      const wobble = 1 + 0.07 * Math.sin(a * 5 + f.id + scale * 3);
      const x = Math.cos(a) * r * scale * wobble, y = Math.sin(a) * r * scale * wobble;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // veins
  ctx.strokeStyle = '#2f7a2c';
  ctx.lineWidth = Math.max(1, r * 0.05);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + f.id;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.15, Math.sin(a) * r * 0.15);
    ctx.quadraticCurveTo(Math.cos(a + 0.4) * r * 0.5, Math.sin(a + 0.4) * r * 0.5, Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawFood(ctx: CanvasRenderingContext2D, sprites: SpriteCache, food: Food[], zoom: number, timeMs = 0): void {
  const detail = zoom >= 0.9;
  for (const f of food) {
    if (f.giant === 'slab') {
      slab(ctx, f, timeMs);
      continue;
    }
    if (f.giant === 'cabbage') {
      cabbage(ctx, f);
      continue;
    }
    if (f.kind === 'meat') {
      drumstick(ctx, f, detail);
      continue;
    }
    const toxic = f.toxicity > TOXIC;
    const sprite = sprites(`p${toxic}|${detail}`, PLANT_EDGE, (s) => paintPlant(s, toxic, detail));
    const half = foodRadius(f) * 2;
    ctx.drawImage(sprite, f.x - half, f.y - half, half * 2, half * 2);
  }
}
