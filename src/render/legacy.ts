/** A titan's afterlife on the map: its carcass and the monument builders raise to it, in the same chunky cartoon style as forts and slabs. */
import { clamp } from '../core/rng';
import type { Food, Monument } from '../core/types';
import { CORPSE_BOOST_TICKS, TITAN_CORPSE_PER_SIZE, corpseRadius } from '../sim/food';
import { monumentBlocks } from '../sim/legacy';
import { TITAN_HALF_LEN, TITAN_HALF_WID } from '../sim/titanbody';
import { TAU } from './creature';

const INK = '#3a2a1c';
/** Names are shown from this zoom in (like a mother cabbage's). */
export const MONUMENT_NAME_ZOOM = 0.3;
/** A monument's wall is drawn this wide, in world units, per point of titan size, plus a base. */
export const monumentRadius = (size: number) => Math.max(34, 7 * size + 14);

function bone(ctx: CanvasRenderingContext2D, lw: number): void {
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw * 1.9;
  ctx.stroke();
  ctx.strokeStyle = '#f3ead2';
  ctx.lineWidth = lw;
  ctx.stroke();
}

/**
 * A fallen titan seen from above: a hide-grey hulk with a ribcage showing through, six splayed legs, a head, moss that spreads with
 * age, a curl of steam while it is fresh and flies when it is not. Shrinks as it is eaten.
 */
export function drawCarcass(ctx: CanvasRenderingContext2D, f: Food, timeMs: number, fine: boolean): void {
  if (!f.corpse) return;
  const size = f.corpse.size;
  const left = clamp(f.energy / (TITAN_CORPSE_PER_SIZE * size), 0, 1);
  const r = corpseRadius(size) * (0.55 + 0.45 * left);
  const rx = r * TITAN_HALF_LEN * 0.82, ry = r * TITAN_HALF_WID * 0.82;
  const fresh = f.age < 260;
  const old = f.age > 900;
  const lw = Math.max(1.4, r * 0.035);
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.fillStyle = 'rgba(30,25,15,0.22)';
  ctx.beginPath();
  ctx.ellipse(r * 0.1, r * 0.2, rx * 1.1, ry * 1.15, 0, 0, TAU);
  ctx.fill();
  ctx.rotate((f.id * 0.9) % TAU);
  if (fine && fresh) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = Math.max(1.5, r * 0.04);
    for (let i = 0; i < 4; i++) {
      const x0 = rx * (-0.5 + i * 0.33), sway = Math.sin(timeMs * 0.003 + i * 2) * r * 0.12;
      ctx.beginPath();
      ctx.moveTo(x0, -ry * 0.4);
      ctx.bezierCurveTo(x0 + sway, -ry * 0.9, x0 - sway, -ry * 1.1, x0 + sway * 0.4, -ry * 1.5);
      ctx.stroke();
    }
  }
  // six legs flung out stiffly
  ctx.strokeStyle = INK;
  for (let k = 0; k < 6; k++) {
    const side = k < 3 ? -1 : 1, i = k % 3;
    const ax = rx * (-0.5 + i * 0.5), ay = ry * 0.7 * side;
    const spread = 0.35 + 0.15 * ((f.id + k) % 3);
    ctx.lineWidth = r * 0.16;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + Math.sin(spread * (i - 1)) * r * 0.2, ay + side * r * 0.36);
    ctx.stroke();
    ctx.strokeStyle = old ? '#7d7466' : '#8b8478';
    ctx.lineWidth = r * 0.1;
    ctx.stroke();
    ctx.strokeStyle = INK;
  }
  // head, lolling to one side
  ctx.fillStyle = old ? '#7d7466' : '#8b8478';
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse(rx * 1.02, ry * 0.25, r * 0.28, r * 0.2, 0.4, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(rx * 1.1, ry * 0.12, Math.max(1, r * 0.03), 0, TAU);
  ctx.arc(rx * 1.1, ry * 0.4, Math.max(1, r * 0.03), 0, TAU);
  ctx.fill();
  // the hulk
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
  ctx.fillStyle = old ? '#9a8f7b' : '#a79e8c';
  ctx.fill();
  ctx.stroke();
  if (fine) {
    // ribs: pale arcs showing through the flank, a spine down the middle
    for (let i = 0; i < 6; i++) {
      const x = rx * (-0.6 + i * 0.22);
      const h = ry * (0.92 - Math.abs(i - 2.5) * 0.08);
      ctx.beginPath();
      ctx.moveTo(x, -h);
      ctx.quadraticCurveTo(x + rx * 0.1, 0, x, h);
      bone(ctx, lw);
    }
    ctx.beginPath();
    ctx.moveTo(-rx * 0.75, 0);
    ctx.lineTo(rx * 0.75, 0);
    bone(ctx, lw * 1.2);
    // moss, spreading over the hide as the days pass
    const moss = clamp(f.age / CORPSE_BOOST_TICKS, 0, 1) * 9 + 1;
    ctx.fillStyle = '#6aa04c';
    ctx.strokeStyle = '#3f6e2c';
    ctx.lineWidth = lw * 0.6;
    for (let i = 0; i < moss; i++) {
      const a = i * 2.399 + f.id, d = 0.25 + 0.6 * ((i * 0.37 + f.id * 0.11) % 1);
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * rx * d, Math.sin(a) * ry * d, r * 0.1, r * 0.06, a, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
  }
  if (!fresh) {
    ctx.fillStyle = '#2a2622';
    const flies = fine ? 9 : 4;
    for (let i = 0; i < flies; i++) {
      const a = timeMs * 0.004 * (1 + (i % 3) * 0.3) + i * 1.3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rx * 0.9, Math.sin(a * 1.3) * ry * 1.2, Math.max(1.2, r * 0.03), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

const STONE = ['#a9a5b0', '#c3c0c9', '#8b8794'];

/**
 * A stone titan raised in stages: survey stakes, a low wall, the base of the statue, its body and legs, and finally the head with a
 * plaque and a flag. The stage follows the block count; a built monument is always finished. Seen from above. Wide names show at zoom.
 */
export function drawMonument(ctx: CanvasRenderingContext2D, m: Monument, timeMs: number, zoom: number): void {
  const need = monumentBlocks(m.size, m.grandfather);
  const k = m.built ? 1 : clamp(m.blocks / need, 0, 1);
  const R = monumentRadius(m.size);
  const lw = Math.max(1, R * 0.03);
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.fillStyle = 'rgba(30,25,15,0.2)';
  ctx.beginPath();
  ctx.ellipse(R * 0.06, R * 0.12, R * 1.0, R * 0.7, 0, 0, TAU);
  ctx.fill();
  const wx = R, wy = R * 0.72;
  // survey stakes round the plot: always
  ctx.setLineDash([R * 0.08, R * 0.08]);
  ctx.strokeStyle = '#d8c58a';
  ctx.beginPath();
  ctx.ellipse(0, 0, wx, wy, 0, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = INK;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * wx, Math.sin(a) * wy, Math.max(1.6, R * 0.04), 0, TAU);
    ctx.fillStyle = '#e9d9a6';
    ctx.fill();
    ctx.stroke();
  }
  // the low wall: grows round the ring from 15%
  if (k > 0.15) {
    const span = clamp((k - 0.15) / 0.3, 0, 1) * TAU;
    ctx.lineWidth = R * 0.12;
    ctx.beginPath();
    ctx.ellipse(0, 0, wx * 0.96, wy * 0.96, 0, 0, span);
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = R * 0.08;
    ctx.strokeStyle = STONE[0];
    ctx.stroke();
    ctx.lineWidth = lw;
  }
  // the plinth
  if (k > 0.4) {
    const g = clamp((k - 0.4) / 0.2, 0, 1);
    ctx.beginPath();
    ctx.ellipse(0, 0, wx * 0.62 * g, wy * 0.6 * g, 0, 0, TAU);
    ctx.fillStyle = STONE[2];
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  // the titan: legs, body, head, in stone
  const body = clamp((k - 0.55) / 0.3, 0, 1);
  if (body > 0) {
    const bl = R * 0.55 * body, bw = bl * (TITAN_HALF_WID / TITAN_HALF_LEN);
    ctx.fillStyle = STONE[0];
    ctx.strokeStyle = INK;
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1, j = i % 3;
      const ax = bl * (-0.5 + j * 0.5);
      ctx.beginPath();
      ctx.ellipse(ax, side * (bw + R * 0.06 * body), R * 0.07 * body, R * 0.1 * body, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, bl, bw, 0, 0, TAU);
    ctx.fillStyle = STONE[1];
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-bl * 0.2, -bw * 0.25, bl * 0.5, bw * 0.3, 0, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fill();
    if (k > 0.85) {
      const head = clamp((k - 0.85) / 0.1, 0, 1);
      ctx.beginPath();
      ctx.ellipse(bl * 1.05, 0, R * 0.14 * head, R * 0.11 * head, 0, 0, TAU);
      ctx.fillStyle = STONE[1];
      ctx.fill();
      ctx.stroke();
    }
  }
  if (m.built) {
    // plaque in front, flag at the corner
    ctx.fillStyle = '#d9b97a';
    ctx.beginPath();
    ctx.rect(-R * 0.16, wy * 0.74, R * 0.32, R * 0.12);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.translate(wx * 0.62, -wy * 0.7);
    const len = R * 0.42, wave = Math.sin(timeMs / 220) * len * 0.12;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.5, wave, len, len * 0.1 + wave * 0.6);
    ctx.quadraticCurveTo(len * 0.6, len * 0.42 - wave, 0, len * 0.34);
    ctx.closePath();
    ctx.fillStyle = '#ffd21f';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1.4, len * 0.1), 0, TAU);
    ctx.fillStyle = '#5a4632';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  if (zoom >= MONUMENT_NAME_ZOOM) {
    const fs = clamp(12 / zoom, 14, 40);
    const label = m.built ? m.name : `${m.name} (${Math.min(m.blocks, need)}/${need})`;
    ctx.font = `bold ${fs}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const w = ctx.measureText(label).width + fs * 0.8;
    const y = wy + fs * 1.5;
    ctx.fillStyle = 'rgba(30,38,24,0.78)';
    ctx.beginPath();
    ctx.rect(-w / 2, y - fs * 0.95, w, fs * 1.4);
    ctx.fill();
    ctx.fillStyle = '#f4e9b0';
    ctx.fillText(label, 0, y);
  }
  ctx.restore();
}
