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

export function drawFood(ctx: CanvasRenderingContext2D, sprites: SpriteCache, food: Food[], zoom: number): void {
  const detail = zoom >= 0.9;
  for (const f of food) {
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
