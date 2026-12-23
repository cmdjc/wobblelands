/** God powers and absurd events. All progress comes from the effect's own age/duration. */
import { CANNONBALL_FLIGHT, CANNONBALL_LIFE, METEOR_FALL, METEOR_LIFE } from '../core/config';
import { clamp } from '../core/rng';
import type { Effect } from '../core/types';
import { TAU, disc } from './creature';

function outlined(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, angle = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
  ctx.fill();
  ctx.stroke();
}

function meteor(ctx: CanvasRenderingContext2D, e: Effect, t: number, r: number): void {
  const impact = METEOR_FALL / METEOR_LIFE; // the strike lands exactly here
  if (t < impact) {
    const k = t / impact;
    // warning shadow, then the rock
    ctx.fillStyle = `rgba(20,10,10,${0.15 + 0.3 * k})`;
    disc(ctx, e.x, e.y, r * (0.3 + 0.7 * k));
    ctx.strokeStyle = `rgba(255,90,60,${0.25 + 0.5 * k})`; // the warning ring: this is where it lands
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r, 0, TAU);
    ctx.stroke();
    const x = e.x - (1 - k) * 320, y = e.y - (1 - k) * 420;
    const size = Math.max(14, r * 0.45) * (0.45 + 0.55 * k); // grows as it nears the ground
    ctx.fillStyle = 'rgba(255,140,30,0.75)';
    ctx.beginPath();
    ctx.moveTo(x - size, y);
    ctx.lineTo(x - size * 2.6, y - size * 3.6);
    ctx.lineTo(x + size * 0.3, y - size);
    ctx.fill();
    ctx.fillStyle = '#7a5244';
    ctx.strokeStyle = '#2e1a14';
    ctx.lineWidth = 3;
    outlined(ctx, x, y, size, size * 0.9);
    ctx.fillStyle = '#4f332a';
    disc(ctx, x - size * 0.3, y - size * 0.2, size * 0.25);
    disc(ctx, x + size * 0.35, y + size * 0.3, size * 0.18);
    return;
  }
  const k = (t - impact) / (1 - impact);
  const fade = 1 - k;
  ctx.fillStyle = `rgba(45,30,25,${0.55 * fade})`;
  disc(ctx, e.x, e.y, r * 0.85);
  ctx.fillStyle = `rgba(255,190,50,${0.85 * fade * fade})`;
  disc(ctx, e.x, e.y, r * (0.4 + 0.8 * k));
  ctx.strokeStyle = `rgba(255,245,220,${fade})`;
  ctx.lineWidth = 3 + 10 * fade;
  ctx.beginPath();
  ctx.arc(e.x, e.y, r * (0.6 + 0.8 * k), 0, TAU);
  ctx.stroke();
  ctx.fillStyle = `rgba(90,60,50,${fade})`;
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, d = r * (0.3 + k * (0.9 + (i % 3) * 0.25));
    disc(ctx, e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, 3 + (i % 4) * 2);
  }
}

function lightning(ctx: CanvasRenderingContext2D, e: Effect, t: number, r: number, timeMs: number): void {
  const fade = 1 - t;
  const flicker = Math.floor(timeMs / 70);
  ctx.fillStyle = `rgba(255,255,210,${0.5 * fade})`;
  disc(ctx, e.x, e.y, Math.max(18, r));
  ctx.beginPath();
  ctx.moveTo(e.x + 40, e.y - 360);
  for (let i = 1; i < 8; i++) {
    const jag = (((i * 37 + flicker * 17) % 11) - 5) * 5;
    ctx.lineTo(e.x + 40 * (1 - i / 8) + jag, e.y - 360 * (1 - i / 8));
  }
  ctx.lineTo(e.x, e.y);
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = `rgba(255,214,40,${fade})`;
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.strokeStyle = `rgba(255,255,255,${fade})`;
  ctx.lineWidth = 4;
  ctx.stroke();
}

function goose(ctx: CanvasRenderingContext2D, e: Effect, r: number, facing: number, timeMs: number): void {
  const s = clamp(r, 26, 60) / 26;
  const step = Math.sin(timeMs / 110);
  const honking = timeMs % 2600 < 800;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.fillStyle = 'rgba(30,25,15,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 20 * s, 30 * s, 9 * s, 0, 0, TAU);
  ctx.fill();
  ctx.scale(s * facing, s);
  ctx.rotate(step * 0.07);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#e8871e';
  ctx.lineWidth = 4;
  for (const [x, k] of [[-8, 1], [6, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x, 8);
    ctx.lineTo(x + k * step * 5, 21);
    ctx.lineTo(x + k * step * 5 + 8, 22);
    ctx.stroke();
  }
  ctx.fillStyle = '#fdfdf8';
  ctx.strokeStyle = '#33312c';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); // tail
  ctx.moveTo(-18, -6);
  ctx.lineTo(-36, -16);
  ctx.lineTo(-22, 6);
  ctx.fill();
  ctx.stroke();
  outlined(ctx, -3, 1, 24, 15);
  ctx.beginPath(); // neck
  ctx.moveTo(10, -7);
  ctx.quadraticCurveTo(26, -10, 20, -36);
  ctx.lineTo(29, -39);
  ctx.quadraticCurveTo(38, -8, 18, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d8d8d0';
  outlined(ctx, -6, 0, 13, 8, -0.25);
  ctx.fillStyle = '#fdfdf8';
  outlined(ctx, 26, -40, 10, 8);
  ctx.fillStyle = '#f59a23';
  ctx.beginPath();
  ctx.moveTo(34, -44);
  ctx.lineTo(48, honking ? -44 : -39);
  ctx.lineTo(35, -40);
  ctx.moveTo(35, -38);
  ctx.lineTo(46, honking ? -31 : -38);
  ctx.lineTo(33, -35);
  ctx.fill();
  ctx.stroke();
  // furious eye and brow
  ctx.fillStyle = '#14141a';
  disc(ctx, 28, -41, 2.6);
  ctx.beginPath();
  ctx.moveTo(22, -48);
  ctx.lineTo(33, -43);
  ctx.stroke();
  ctx.restore();
  if (honking) {
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#2a2622';
    ctx.fillStyle = '#fff6b0';
    const x = e.x + facing * 62 * s, y = e.y - 52 * s;
    ctx.strokeText('HONK', x, y);
    ctx.fillText('HONK', x, y);
  }
}

function soup(ctx: CanvasRenderingContext2D, e: Effect, t: number, r: number, timeMs: number): void {
  const size = Math.max(16, r);
  ctx.globalAlpha = clamp((1 - t) * 4, 0, 1);
  ctx.strokeStyle = '#2b2b33';
  ctx.lineWidth = 3;
  ctx.fillStyle = '#5b5e6b';
  outlined(ctx, e.x, e.y, size, size);
  ctx.fillStyle = '#c3b23a';
  outlined(ctx, e.x, e.y, size * 0.8, size * 0.8);
  // ingredients of concern
  ctx.fillStyle = '#e06a3c';
  disc(ctx, e.x - size * 0.3, e.y + size * 0.15, size * 0.14);
  ctx.fillStyle = '#8d4aa0';
  disc(ctx, e.x + size * 0.35, e.y - size * 0.2, size * 0.11);
  ctx.fillStyle = '#fff';
  disc(ctx, e.x + size * 0.1, e.y + size * 0.35, size * 0.14);
  ctx.fillStyle = '#14141a';
  disc(ctx, e.x + size * 0.13, e.y + size * 0.36, size * 0.06);
  for (let i = 0; i < 6; i++) {
    const k = (timeMs / 900 + i / 6) % 1;
    const a = i * 2.2;
    ctx.fillStyle = `rgba(240,235,150,${1 - k})`;
    disc(ctx, e.x + Math.cos(a) * size * 0.5, e.y + Math.sin(a) * size * 0.5, 2 + k * size * 0.12);
    ctx.fillStyle = `rgba(255,255,255,${0.35 * (1 - k)})`;
    disc(ctx, e.x + Math.sin(timeMs / 500 + i) * size * 0.3, e.y - size * (0.3 + k * 1.3), 3 + k * size * 0.25);
  }
  ctx.globalAlpha = 1;
}

function rain(ctx: CanvasRenderingContext2D, e: Effect, t: number, r: number, timeMs: number): void {
  const fade = clamp(Math.min(t * 6, (1 - t) * 4), 0.15, 1);
  ctx.fillStyle = `rgba(60,90,160,${0.16 * fade})`;
  disc(ctx, e.x, e.y, r);
  const drops = Math.round(clamp(r / 3, 12, 140));
  ctx.strokeStyle = `rgba(190,220,255,${0.85 * fade})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < drops; i++) {
    const a = i * 2.399963, d = r * Math.sqrt((i + 0.5) / drops);
    const fall = (timeMs / 420 + i * 0.137) % 1;
    const x = e.x + Math.cos(a) * d - fall * 8, y = e.y + Math.sin(a) * d + fall * 34 - 17;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 3, y + 11);
  }
  ctx.stroke();
  ctx.fillStyle = `rgba(235,240,250,${0.7 * fade})`;
  const w = clamp(r * 0.35, 20, 70);
  const cy = e.y - r * 0.75;
  for (const [dx, dy, k] of [[-0.8, 0.15, 0.6], [0, -0.15, 0.85], [0.8, 0.15, 0.6], [0, 0.3, 0.6]]) {
    disc(ctx, e.x + dx * w + Math.sin(timeMs / 1500) * 6, cy + dy * w, k * w);
  }
}

/** A little puff of dust where a block lands. */
function dust(ctx: CanvasRenderingContext2D, e: Effect, t: number): void {
  const fade = 1 - t;
  for (let i = 0; i < 6; i++) {
    const a = i * 1.1 + 0.4;
    const d = 4 + t * (10 + (i % 3) * 5);
    ctx.fillStyle = `rgba(200,185,150,${0.7 * fade})`;
    disc(ctx, e.x + Math.cos(a) * d, e.y + Math.sin(a) * d * 0.6 - t * 8, 2 + (i % 3) + t * 3);
  }
}

/** Cannonball colour by the firing fort's top upgrade level: iron, then bronze, brass, steel blue and gold. */
const BALL_COLOURS = ['#2a2a32', '#6b4a2b', '#b8892c', '#3f6fa8', '#e0b020'];

/** A cannonball: a dark ball with a streak behind it, and a small burst where it lands. */
function cannonball(ctx: CanvasRenderingContext2D, e: Effect, t: number): void {
  const tx = e.tx ?? e.x, ty = e.ty ?? e.y;
  const at = (k: number) => [e.x + (tx - e.x) * k, e.y + (ty - e.y) * k] as const;
  const flight = CANNONBALL_FLIGHT / CANNONBALL_LIFE; // it lands here, and the burst follows
  const f = Math.min(1, t / flight);
  const [bx, by] = at(f);
  const [sx, sy] = at(Math.max(0, f - 0.4));
  if (t < flight) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,230,160,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.fillStyle = BALL_COLOURS[Math.min(4, e.tier ?? 0)];
    disc(ctx, bx, by, Math.max(2.5, e.radius * 0.8));
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    disc(ctx, bx - 1, by - 1, 1);
  }
  if (t >= flight) {
    const k = (t - flight) / (1 - flight);
    ctx.strokeStyle = `rgba(255,190,80,${1 - k})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047 + 0.3;
      ctx.moveTo(tx + Math.cos(a) * 4, ty + Math.sin(a) * 4);
      ctx.lineTo(tx + Math.cos(a) * (8 + k * 8), ty + Math.sin(a) * (8 + k * 8));
    }
    ctx.stroke();
  }
}

/** Watering: a few drops arc from the can (x, y) down to the seedling (tx, ty), then ripple where they land. */
function drops(ctx: CanvasRenderingContext2D, e: Effect, t: number): void {
  const tx = e.tx ?? e.x, ty = e.ty ?? e.y + 10;
  const fade = 1 - t * t;
  for (let i = 0; i < 5; i++) {
    const k = (t * 2.2 + i / 5) % 1;
    const x = e.x + (tx - e.x) * k + (i - 2) * 3;
    const y = e.y + (ty - e.y) * k - Math.sin(k * Math.PI) * 14 + k * k * 10;
    ctx.fillStyle = `rgba(120,190,255,${0.9 * fade})`;
    disc(ctx, x, y, 2.4 + (i % 2) * 0.8);
    ctx.fillStyle = `rgba(230,245,255,${0.7 * fade})`;
    disc(ctx, x - 0.7, y - 0.7, 0.9);
  }
  ctx.strokeStyle = `rgba(150,205,255,${0.55 * fade})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(tx, ty, 4 + t * 10, 2 + t * 4, 0, 0, Math.PI * 2);
  ctx.stroke();
}

/** A rope ladder slung from a builder (x, y) up to the fort on the titan's back (tx, ty), for the moment a block goes up. */
function rope(ctx: CanvasRenderingContext2D, e: Effect, t: number): void {
  const tx = e.tx ?? e.x, ty = e.ty ?? e.y;
  const len = Math.hypot(tx - e.x, ty - e.y);
  if (len < 1) return;
  const ux = (tx - e.x) / len, uy = (ty - e.y) / len;
  const nx = -uy * 3, ny = ux * 3;
  const alpha = Math.sin(Math.PI * t);
  const reach = Math.min(1, t * 4) * len; // the ladder unrolls first, then hangs
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgba(110,80,40,${0.9 * alpha})`;
  ctx.lineWidth = 1.2;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(e.x + nx * s, e.y + ny * s);
    ctx.lineTo(e.x + ux * reach + nx * s, e.y + uy * reach + ny * s);
    ctx.stroke();
  }
  ctx.strokeStyle = `rgba(150,110,60,${0.9 * alpha})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let d = 6; d < reach; d += 7) {
    ctx.moveTo(e.x + ux * d - nx, e.y + uy * d - ny);
    ctx.lineTo(e.x + ux * d + nx, e.y + uy * d + ny);
  }
  ctx.stroke();
}

export function drawEffect(ctx: CanvasRenderingContext2D, e: Effect, facing: number, timeMs: number): void {
  const t = e.duration > 0 ? clamp(e.age / e.duration, 0, 1) : 1;
  const r = Math.max(0, e.radius);
  if (e.kind === 'meteor') meteor(ctx, e, t, r);
  else if (e.kind === 'lightning') lightning(ctx, e, t, r, timeMs);
  else if (e.kind === 'goose') goose(ctx, e, r, facing, timeMs);
  else if (e.kind === 'soup') soup(ctx, e, t, r, timeMs);
  else if (e.kind === 'dust') dust(ctx, e, t);
  else if (e.kind === 'cannonball') cannonball(ctx, e, t);
  else if (e.kind === 'drops') drops(ctx, e, t);
  else if (e.kind === 'rope') rope(ctx, e, t);
  else rain(ctx, e, t, r, timeMs);
}
