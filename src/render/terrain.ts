/** Paints the whole map once onto an offscreen canvas. Reads terrain cells only. */
import { CELL } from '../core/config';
import { TERRAIN, type Terrain, type TerrainKind } from '../core/types';
import { TAU, disc } from './creature';

export const GROUND: Record<TerrainKind, { fill: string; edge: string }> = {
  grass: { fill: '#8fc457', edge: '#6da23f' },
  forest: { fill: '#4f8f45', edge: '#356b33' },
  desert: { fill: '#ecca7a', edge: '#c59c4e' },
  tundra: { fill: '#dce9ee', edge: '#a3bdc9' },
  swamp: { fill: '#6f7d4b', edge: '#4c5836' },
  water: { fill: '#4ba6d8', edge: '#f0dfa4' },
  rock: { fill: '#8d8691', edge: '#4e4854' },
  patch: { fill: '#43a06c', edge: '#2b7a4d' },
};
const LAYERS: TerrainKind[] = ['desert', 'tundra', 'swamp', 'forest', 'patch', 'water', 'rock'];

/** Stable pseudo-random 0..1 per (cell, slot) so scenery never shimmers between rebuilds. */
export function noise(i: number, k: number): number {
  let h = Math.imul(i + 1, 374761393) ^ Math.imul(k + 7, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function terrainKey(t: Terrain): number {
  let h = 2166136261;
  for (const c of t.cells) h = Math.imul(h ^ c, 16777619);
  return h >>> 0;
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function shape(ctx: CanvasRenderingContext2D, pts: number[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** One cell's worth of scenery, mostly empty so that creatures stay readable. */
function decorate(ctx: CanvasRenderingContext2D, kind: TerrainKind, i: number, x: number, y: number): void {
  const roll = noise(i, 1);
  const px = x + 8 + noise(i, 2) * 24, py = y + 8 + noise(i, 3) * 24;
  const s = 0.75 + noise(i, 4) * 0.6;
  ctx.lineWidth = 2;
  if (kind === 'grass') {
    if (roll < 0.3) {
      ctx.strokeStyle = '#5f9436';
      for (const d of [-4, 0, 4]) line(ctx, px + d * 0.5, py + 4, px + d, py - 4 * s);
    } else if (roll < 0.36) {
      ctx.fillStyle = noise(i, 5) < 0.5 ? '#fff6e0' : '#ffd1e8';
      for (let k = 0; k < 5; k++) disc(ctx, px + Math.cos(k * 1.26) * 3, py + Math.sin(k * 1.26) * 3, 2.4);
      ctx.fillStyle = '#f2b42a';
      disc(ctx, px, py, 2);
    }
  } else if (kind === 'forest') {
    if (roll < 0.34) {
      ctx.fillStyle = 'rgba(20,35,15,0.28)';
      disc(ctx, px + 5, py + 7, 15 * s);
      ctx.fillStyle = noise(i, 5) < 0.5 ? '#2f7038' : '#3b7f34';
      ctx.strokeStyle = '#1f4a26';
      for (const [dx, dy, r] of [[-7, 3, 9], [7, 3, 9], [0, -5, 11]]) {
        ctx.beginPath();
        ctx.arc(px + dx * s, py + dy * s, r * s, 0, TAU);
        ctx.stroke();
      }
      for (const [dx, dy, r] of [[-7, 3, 9], [7, 3, 9], [0, -5, 11]]) disc(ctx, px + dx * s, py + dy * s, r * s);
      ctx.fillStyle = 'rgba(210,245,150,0.3)';
      disc(ctx, px - 3, py - 8 * s, 4 * s);
    } else if (roll < 0.39) {
      // a suspicious mushroom
      ctx.fillStyle = '#f4ead2';
      ctx.fillRect(px - 2, py, 4, 6);
      ctx.fillStyle = '#d8452f';
      ctx.beginPath();
      ctx.arc(px, py + 1, 6, Math.PI, TAU);
      ctx.fill();
      ctx.fillStyle = '#fff';
      disc(ctx, px - 2, py - 2, 1.3);
      disc(ctx, px + 2.5, py - 1, 1);
    }
  } else if (kind === 'desert') {
    if (roll < 0.07) {
      ctx.strokeStyle = '#2f6b3a';
      ctx.lineCap = 'round';
      ctx.lineWidth = 7 * s;
      line(ctx, px, py + 10 * s, px, py - 10 * s);
      ctx.lineWidth = 4 * s;
      line(ctx, px - 8 * s, py - 6 * s, px - 8 * s, py);
      line(ctx, px - 8 * s, py, px, py);
      line(ctx, px + 7 * s, py - 9 * s, px + 7 * s, py - 4 * s);
      line(ctx, px + 7 * s, py - 4 * s, px, py - 4 * s);
    } else if (roll < 0.28) {
      ctx.strokeStyle = '#d3ab59';
      ctx.beginPath();
      ctx.arc(px, py + 10, 14 * s, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    } else if (roll < 0.34) {
      ctx.fillStyle = '#c2a06a';
      disc(ctx, px, py, 3 * s);
      disc(ctx, px + 6, py + 2, 2 * s);
    }
  } else if (kind === 'tundra') {
    if (roll < 0.14) {
      ctx.fillStyle = '#4f8577';
      ctx.strokeStyle = '#2f5650';
      shape(ctx, [px - 9 * s, py + 9 * s, px, py - 4 * s, px + 9 * s, py + 9 * s]);
      shape(ctx, [px - 7 * s, py, px, py - 12 * s, px + 7 * s, py]);
      ctx.fillStyle = '#fff';
      disc(ctx, px, py - 10 * s, 2.5 * s);
    } else if (roll < 0.35) {
      ctx.fillStyle = '#f8fcff';
      ctx.beginPath();
      ctx.ellipse(px, py, 13 * s, 6 * s, 0, 0, TAU);
      ctx.fill();
    } else if (roll < 0.45) {
      ctx.strokeStyle = '#ffffff';
      line(ctx, px - 3, py, px + 3, py);
      line(ctx, px, py - 3, px, py + 3);
    }
  } else if (kind === 'swamp') {
    if (roll < 0.14) {
      ctx.fillStyle = '#525f38';
      ctx.beginPath();
      ctx.ellipse(px, py, 15 * s, 9 * s, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#a7c95c';
      disc(ctx, px - 4, py, 2.5);
      disc(ctx, px + 5, py - 2, 1.6);
    } else if (roll < 0.28) {
      ctx.strokeStyle = '#3f4a24';
      for (const d of [-5, 0, 5]) line(ctx, px + d, py + 8, px + d * 1.3, py - 8 * s);
      ctx.fillStyle = '#7b4a2a';
      disc(ctx, px, py - 8 * s, 2.6);
    } else if (roll < 0.33) {
      ctx.fillStyle = '#9a5ab0';
      disc(ctx, px, py, 3.5);
      ctx.fillStyle = '#d9b3e6';
      disc(ctx, px - 1, py - 1, 1.2);
    }
  } else if (kind === 'water') {
    if (roll < 0.22) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.moveTo(px - 11, py);
      ctx.quadraticCurveTo(px - 5, py - 6, px, py);
      ctx.quadraticCurveTo(px + 5, py + 6, px + 11, py);
      ctx.stroke();
    } else if (roll < 0.25) {
      ctx.fillStyle = '#4f9a48';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, 8 * s, 0.4, TAU - 0.2);
      ctx.fill();
    }
  } else if (kind === 'patch') {
    // a faint darker cabbage-leaf ring: two nested arcs and a vein
    if (roll < 0.55) {
      ctx.strokeStyle = 'rgba(14,56,44,0.5)';
      ctx.lineWidth = 1.8;
      const r = 8 * s;
      ctx.beginPath();
      ctx.arc(px, py, r, Math.PI * 0.15, Math.PI * 1.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, r * 0.55, Math.PI * 1.1, Math.PI * 2.1);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(160,230,190,0.35)';
      line(ctx, px - r * 0.4, py + r * 0.2, px + r * 0.5, py - r * 0.1);
    }
  } else if (kind === 'rock') {
    ctx.fillStyle = '#a49da9';
    ctx.strokeStyle = '#4e4854';
    const r = 13 * s;
    shape(ctx, [px - r, py + r * 0.6, px - r * 0.6, py - r * 0.7, px + r * 0.3, py - r,
      px + r, py - r * 0.1, px + r * 0.7, py + r * 0.7]);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    line(ctx, px - r * 0.45, py - r * 0.55, px + r * 0.2, py - r * 0.75);
  }
}

export function paintMap(ctx: CanvasRenderingContext2D, t: Terrain): void {
  const at = (i: number): TerrainKind => TERRAIN[t.cells[i]] ?? 'grass';
  const n = t.cols * t.rows;
  const cx = (i: number) => (i % t.cols) * CELL;
  const cy = (i: number) => Math.floor(i / t.cols) * CELL;
  const blobAt = (i: number, grow: number) => disc(ctx,
    cx(i) + CELL / 2 + (noise(i, 8) - 0.5) * 9, cy(i) + CELL / 2 + (noise(i, 9) - 0.5) * 9, CELL * 0.72 + grow);

  ctx.fillStyle = GROUND.grass.fill;
  ctx.fillRect(0, 0, t.cols * CELL, t.rows * CELL);
  // soft mottling so plains are not flat
  for (let i = 0; i < n; i++) {
    if (noise(i, 11) > 0.12) continue;
    ctx.fillStyle = noise(i, 12) < 0.5 ? 'rgba(255,255,200,0.09)' : 'rgba(30,80,20,0.07)';
    disc(ctx, cx(i) + noise(i, 13) * CELL, cy(i) + noise(i, 14) * CELL, 20 + noise(i, 15) * 30);
  }
  // Each region: an outline pass, then a slightly smaller fill pass, giving a wobbly cartoon border.
  for (const kind of LAYERS) {
    const cells: number[] = [];
    for (let i = 0; i < n; i++) if (at(i) === kind) cells.push(i);
    ctx.fillStyle = GROUND[kind].edge;
    for (const i of cells) blobAt(i, kind === 'water' ? 6 : 3.5);
    ctx.fillStyle = GROUND[kind].fill;
    for (const i of cells) blobAt(i, 0);
  }
  for (let i = 0; i < n; i++) decorate(ctx, at(i), i, cx(i), cy(i));
}
