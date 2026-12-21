/** Draw-only seasonal touches: a tint over the world, snow on tundra edges, desert heat haze, ice on frozen meat, wilted plants. */
import { CELL } from '../core/config';
import { TERRAIN, type Food, type World } from '../core/types';
import { GIANT_RADIUS } from '../sim/food';
import { SEASON_AMPLITUDE, climateShift, localTemperature, rotRate } from '../sim/season';
import type { visibleRect } from './camera';
import { TAU } from './creature';
import { foodRadius } from './food';
import { noise } from './terrain';

type Rect = ReturnType<typeof visibleRect>;

/** Strongest tints: a blue-white wash at the winter trough, a warm one at the summer peak. */
export const WINTER_TINT_ALPHA = 0.1;
export const SUMMER_TINT_ALPHA = 0.06;
/** Below this zoom the little extras (snow, haze, ice) are not drawn: they would be specks. */
export const SEASON_MIN_ZOOM = 0.2;

const TUNDRA = TERRAIN.indexOf('tundra');
const DESERT = TERRAIN.indexOf('desert');

/** The colour and strength of the overall tint for this shift (global setting plus season); null in mild weather. */
export function seasonTint(shift: number): { rgb: string; alpha: number } | null {
  const k = Math.max(-1, Math.min(1, shift / SEASON_AMPLITUDE));
  const alpha = k < 0 ? -k * WINTER_TINT_ALPHA : k * SUMMER_TINT_ALPHA;
  if (alpha < 0.004) return null;
  return { rgb: k < 0 ? '170,205,255' : '255,165,60', alpha };
}

export function drawSeasonTint(ctx: CanvasRenderingContext2D, w: number, h: number, shift: number): void {
  const tint = seasonTint(shift);
  if (!tint) return;
  ctx.fillStyle = `rgba(${tint.rgb},${tint.alpha.toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
}

/** 0..1: how far into a cold spell (snow starts a little below mild) or a heat spell (haze starts a little above). */
export const snowStrength = (shift: number): number => Math.max(0, Math.min(1, (-0.08 - shift) / 0.2));
export const hazeStrength = (shift: number): number => Math.max(0, Math.min(1, (shift - 0.08) / 0.2));

function cellsIn(world: World, rect: Rect): [number, number, number, number] {
  const { cols, rows } = world.terrain;
  return [
    Math.max(0, Math.floor(rect.x0 / CELL)), Math.min(cols - 1, Math.floor(rect.x1 / CELL)),
    Math.max(0, Math.floor(rect.y0 / CELL)), Math.min(rows - 1, Math.floor(rect.y1 / CELL)),
  ];
}

/** Snow flecks on the edge cells of the tundra, thicker the colder it gets. */
export function drawSnow(ctx: CanvasRenderingContext2D, world: World, rect: Rect, zoom: number, timeMs: number): void {
  const strength = snowStrength(climateShift(world));
  if (strength <= 0 || zoom < SEASON_MIN_ZOOM) return;
  const { cols, cells } = world.terrain;
  const [c0, c1, r0, r1] = cellsIn(world, rect);
  const flecks = Math.max(2, Math.round(10 * strength));
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * cols + c;
      if (cells[i] !== TUNDRA) continue;
      const edge = (c > 0 && cells[i - 1] !== TUNDRA) || (c < cols - 1 && cells[i + 1] !== TUNDRA)
        || (r > 0 && cells[i - cols] !== TUNDRA) || (r < world.terrain.rows - 1 && cells[i + cols] !== TUNDRA);
      if (!edge) continue;
      for (let k = 0; k < flecks; k++) {
        // each fleck drifts slowly down and sideways and wraps within a cell and a half
        const t = timeMs / 4000 + noise(i, 60 + k);
        const x = (c + ((noise(i, 70 + k) + t * 0.3) % 1.3) - 0.15) * CELL;
        const y = (r + ((noise(i, 80 + k) + t) % 1.3) - 0.15) * CELL;
        const rad = 1.6 + noise(i, 90 + k) * 1.8;
        ctx.moveTo(x + rad, y);
        ctx.arc(x, y, rad, 0, TAU);
      }
    }
  }
  ctx.fill();
}

/** A little shimmering heat haze over the desert: faint wavy light lines that sway. */
export function drawHaze(ctx: CanvasRenderingContext2D, world: World, rect: Rect, zoom: number, timeMs: number): void {
  const strength = hazeStrength(climateShift(world));
  if (strength <= 0 || zoom < SEASON_MIN_ZOOM) return;
  const { cols, cells } = world.terrain;
  const [c0, c1, r0, r1] = cellsIn(world, rect);
  ctx.lineCap = 'round';
  // a faint warm shadow under a light line, so the shimmer reads on pale sand
  for (const [style, dy, width] of [[`rgba(190,110,40,${(0.2 * strength).toFixed(3)})`, 2.5, 2.5], [`rgba(255,250,235,${(0.5 * strength).toFixed(3)})`, 0, 2.5]] as const) {
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * cols + c;
      if (cells[i] !== DESERT || noise(i, 100) > 0.55) continue;
      const x = c * CELL + 4, y = r * CELL + 6 + noise(i, 101) * (CELL - 14) + dy;
      const sway = Math.sin(timeMs / 450 + i) * 2.5;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + CELL * 0.25, y - 4 + sway, x + CELL * 0.5, y);
      ctx.quadraticCurveTo(x + CELL * 0.75, y + 4 - sway, x + CELL - 8, y);
    }
  }
  ctx.stroke();
  }
}

/** Frost on meat that is frozen solid (its rot rate is zero): a pale blue glaze and a few crystals. */
export function drawIce(ctx: CanvasRenderingContext2D, f: Food): void {
  const r = f.giant === 'slab' ? GIANT_RADIUS * 0.8 : foodRadius(f) * 1.5;
  ctx.fillStyle = 'rgba(190,230,255,0.5)';
  ctx.strokeStyle = 'rgba(235,248,255,0.95)';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.beginPath();
  ctx.ellipse(f.x, f.y, r, r * 0.8, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = ((f.id * 0.7 + k) / 3) * TAU, d = r * 0.55;
    const x = f.x + Math.cos(a) * d, y = f.y + Math.sin(a) * d * 0.8, s = r * 0.28;
    ctx.moveTo(x - s, y); ctx.lineTo(x + s, y);
    ctx.moveTo(x, y - s); ctx.lineTo(x, y + s);
  }
  ctx.stroke();
}

/** Plants in scorching places go a little yellow. */
export const WILT_TEMP = 0.45;
export function drawWilt(ctx: CanvasRenderingContext2D, f: Food): void {
  ctx.fillStyle = 'rgba(214,176,60,0.6)';
  ctx.beginPath();
  ctx.arc(f.x, f.y, foodRadius(f) * 1.1, 0, TAU);
  ctx.fill();
}

/** Draws ice on frozen meat and yellow on wilted plants among the visible food. Cheap checks first. */
export function drawSeasonalFood(ctx: CanvasRenderingContext2D, world: World, food: Food[], zoom: number): void {
  if (zoom < SEASON_MIN_ZOOM) return;
  const wilts = zoom >= 0.5 && climateShift(world) > -0.05;
  for (const f of food) {
    if (f.kind === 'meat') {
      if (rotRate(localTemperature(world, f.x, f.y)) === 0) drawIce(ctx, f);
    } else if (wilts && !f.giant && localTemperature(world, f.x, f.y) >= WILT_TEMP) drawWilt(ctx, f);
  }
}
