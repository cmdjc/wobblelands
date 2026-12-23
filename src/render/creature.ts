/**
 * The one and only creature drawing code, shared by the world view and portraits.
 * Everything is drawn in units of the body radius around the current origin.
 */
import { clamp } from '../core/rng';
import type { Block, Form, Genome, Mood } from '../core/types';
import { cleanSpot } from '../sim/grime';
import { GF_FORT_HALF_R, GF_SLOTS, LEG_COUNT, TITAN_HALF_LEN, TITAN_HALF_WID, bodyHalfWidth, legFoot, legScale, type Foot } from '../sim/titanbody';
import type { SpriteCache } from './sprites';

export const TAU = Math.PI * 2;

export interface Pose {
  r: number;          // body radius in current canvas units
  heading: number;    // radians
  phase: number;      // animation clock, radians
  gait: number;       // 0 standing .. 1 running
  feet?: Foot[];      // titans: each foot's place in the body frame (radii), planted in the world; absent: from the phase
  mood: Mood;
  lod: 0 | 1 | 2;     // dot, simple, everything
  youth: number;      // 1 newborn .. 0 adult
  health: number;     // 0..1
  form?: Form;        // body plan; blob when absent
  seed?: number;      // makes each titan's moss and scars its own; portraits use 0
  age01?: number;     // titans: age as a share of the natural lifespan; old ones are mossier and scarred. Absent: fully weathered
  grandfather?: boolean; // the grandfather titan: grey hide, a forest on its back
  hunger?: number;    // 0 full .. 1 starving; a hungry titan droops
  carrying?: Block | null; // a builder's or magpie's load
  building?: boolean;      // a builder hammering a block into place
  tending?: boolean;       // a builder on a farm crew, carrying a watering can
  cleaning?: boolean;      // a builder on the cleaning crew, scrubbing a titan's side with a brush and bucket
  grime?: number;          // titans: how dirty the hide is, 0..1 (drawn up close only)
  pests?: number;          // titans: parasite load, 0..1
  tribe?: number;          // 1: the rival tribe, drawn crimson (builders with an armband); absent or 0: the home tribe
}

/** The rival tribe's body hue, deep crimson, and the colours of its armbands and banners. */
export const RIVAL_HUE = 352;
export const RIVAL_BANNER = '#c8201e';
export const RIVAL_BANNER_TRIM = '#fff4d6';
export interface Hats { crown?: boolean; patch?: boolean; party?: boolean; halo?: boolean }

/** Sprite half-edge in body radii: room for spikes and ears. */
const SPRITE_REACH = 1.8;
const SPRITE_R = 18;   // body radius in sprite pixels

/**
 * Small creatures (lod 0 and 1) stamped from a cache, keyed by the few genes visible at that size.
 * Facing right in the sprite; the caller's origin is the creature.
 */
export function stampCreature(ctx: CanvasRenderingContext2D, sprites: SpriteCache, g: Genome, p: Pose, hats: Hats): void {
  const hue = p.tribe ? RIVAL_HUE : (Math.round(g.hue / 10) % 36) * 10;
  const diet = Math.round(g.diet * 5) / 5;
  const sense = g.sense > 1.25 ? 1.6 : 0.9;
  const youth = p.youth > 0.5 ? 1 : 0;
  const patch = !!hats.patch && p.lod === 1;
  const edge = Math.ceil(SPRITE_R * SPRITE_REACH * 2);
  const sprite = sprites(`c${p.lod}|${p.form ?? 'blob'}|${hue}|${diet}|${sense}|${youth}|${patch}|${p.carrying ?? ''}|${p.grandfather ? 'g' : ''}|${p.tribe ? 't' : ''}`, edge, (s) => {
    drawCreature(s, { ...g, hue, diet, sense }, { ...p, r: SPRITE_R, heading: 0, phase: 1, youth, health: 1 }, { patch }, false);
  });
  const half = (edge / 2) * (p.r / SPRITE_R);
  // squash and stretch while on the move
  const squash = 1 + 0.07 * Math.sin(p.phase) * p.gait;
  ctx.save();
  ctx.rotate(p.heading);
  ctx.scale(squash, 2 - squash);
  ctx.drawImage(sprite, -half, -half, half * 2, half * 2);
  ctx.restore();
  if (hats.crown || hats.party || hats.halo || (hats.patch && p.lod === 0)) {
    ctx.save();
    ctx.scale(p.r, p.r);
    ctx.lineJoin = 'round';
    if (p.lod === 0) marker(ctx, hats);
    else headgear(ctx, p, hats);
    ctx.restore();
  }
}

/** A tiny flag so record holders can be found when zoomed right out. */
function marker(ctx: CanvasRenderingContext2D, hats: Hats): void {
  if (!(hats.crown || hats.party || hats.patch)) return;
  ctx.strokeStyle = '#2a2622';
  ctx.lineWidth = 0.2;
  ctx.fillStyle = hats.crown ? '#ffcf2e' : hats.party ? '#3fb8ff' : '#1b1b1f';
  poly(ctx, [-0.8, -0.8, 0.8, -0.8, 0, -2.1]);
}

export function colours(g: Genome, health = 1) {
  const h = Math.round(g.hue);
  const sat = Math.round(45 + 30 * clamp(health, 0, 1));
  const light = Math.round(60 - 14 * g.diet);
  return {
    body: `hsl(${h}, ${sat}%, ${light}%)`,
    dark: `hsl(${h}, ${sat}%, ${Math.round(light * 0.65)}%)`,
    pale: `hsl(${h}, ${sat}%, ${Math.round(light + 20)}%)`,
    line: `hsl(${h}, 45%, 17%)`,
  };
}

export function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  disc(ctx, x, y, r);
  ctx.stroke();
}

function poly(ctx: CanvasRenderingContext2D, pts: number[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** A smooth, slightly jiggly closed blob. */
function blob(ctx: CanvasRenderingContext2D, rx: number, ry: number, phase: number, wobble: number, bumps = 0): void {
  const n = bumps ? 14 : 10;
  const at = (i: number): [number, number] => {
    const a = (i / n) * TAU;
    const k = 1 + wobble * Math.sin(phase + i * 2.4);
    return [Math.cos(a) * rx * k, Math.sin(a) * ry * k];
  };
  ctx.beginPath();
  if (bumps) {
    // fluffy outline for the cold-adapted
    ctx.moveTo(...at(0));
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * TAU;
      ctx.quadraticCurveTo(Math.cos(a) * rx * (1 + bumps), Math.sin(a) * ry * (1 + bumps), ...at(i + 1));
    }
  } else {
    const mid = (i: number): [number, number] => {
      const [ax, ay] = at(i), [bx, by] = at(i + 1);
      return [(ax + bx) / 2, (ay + by) / 2];
    };
    ctx.moveTo(...mid(n - 1));
    for (let i = 0; i < n; i++) ctx.quadraticCurveTo(...at(i), ...mid(i));
  }
  ctx.closePath();
}

function legs(ctx: CanvasRenderingContext2D, g: Genome, p: Pose, line: string, foot: string): void {
  const pairs = g.speed > 1.6 ? 3 : 2;
  const len = 1.05 + g.speed * 0.17;
  ctx.lineWidth = 0.2;
  ctx.strokeStyle = line;
  ctx.fillStyle = foot;
  for (let i = 0; i < pairs; i++) {
    for (const side of [-1, 1]) {
      const along = pairs === 2 ? 0.5 - i : 0.6 - i * 0.6;
      const swing = Math.sin(p.phase + i * Math.PI + (side > 0 ? Math.PI : 0)) * 0.4 * p.gait;
      const fx = along + swing, fy = side * len;
      ctx.beginPath();
      ctx.moveTo(along * 0.8, side * 0.6);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      ctx.lineWidth = 0.1;
      ring(ctx, fx + 0.06, fy, 0.22);
      ctx.lineWidth = 0.2;
    }
  }
}

function tail(ctx: CanvasRenderingContext2D, g: Genome, p: Pose, c: ReturnType<typeof colours>): void {
  const wag = Math.sin(p.phase * 0.8) * (0.2 + 0.2 * p.gait);
  ctx.fillStyle = c.dark;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.13;
  if (g.diet > 0.5) {
    ctx.beginPath();
    ctx.moveTo(-0.8, -0.3);
    ctx.quadraticCurveTo(-1.5, -0.25 + wag, -2.05, wag * 1.8);
    ctx.quadraticCurveTo(-1.5, 0.3 + wag, -0.8, 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = c.pale;
    ring(ctx, -1.18, wag * 0.6, 0.36);
  }
}

function markings(ctx: CanvasRenderingContext2D, g: Genome, c: ReturnType<typeof colours>): void {
  ctx.save();
  blob(ctx, 1.12, 0.95, 0, 0);
  ctx.clip();
  const style = Math.min(3, Math.floor(g.pattern * 4));
  if (style === 0) {
    ctx.fillStyle = c.pale;
    disc(ctx, -0.25, 0, 0.55);
  } else if (style === 1) {
    ctx.fillStyle = c.dark;
    disc(ctx, -0.55, -0.4, 0.27);
    disc(ctx, -0.2, 0.45, 0.22);
    disc(ctx, -0.75, 0.25, 0.17);
    disc(ctx, 0.1, -0.2, 0.15);
  } else if (style === 2) {
    ctx.strokeStyle = c.dark;
    ctx.lineWidth = 0.22;
    for (const x of [-0.75, -0.3, 0.15]) {
      ctx.beginPath();
      ctx.moveTo(x, -1.2);
      ctx.quadraticCurveTo(x + 0.45, 0, x, 1.2);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = c.pale;
    disc(ctx, -1.15, 0, 0.95);
    ctx.fillStyle = c.dark;
    disc(ctx, -1.25, 0, 0.55);
  }
  ctx.restore();
}

function eyes(ctx: CanvasRenderingContext2D, g: Genome, p: Pose, c: ReturnType<typeof colours>, patch: boolean): void {
  // Prey look sideways, hunters look forward.
  const spread = 1.15 - 0.7 * g.diet;
  const er = (0.4 - 0.09 * g.diet) * (0.85 + 0.15 * g.sense) * (1 + 0.25 * p.youth);
  for (const side of [-1, 1]) {
    const x = Math.cos(spread) * 0.72, y = side * Math.sin(spread) * 0.66;
    if (patch && side === 1) {
      ctx.strokeStyle = '#1b1b1f';
      ctx.lineWidth = 0.12;
      ctx.beginPath();
      ctx.moveTo(x + 0.45, y - 0.5);
      ctx.lineTo(x - 0.6, y + 0.4);
      ctx.stroke();
      ctx.fillStyle = '#1b1b1f';
      disc(ctx, x, y, er * 1.05);
      continue;
    }
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.1;
    ring(ctx, x, y, er);
    if (p.mood === 'hurt' && p.lod === 2) {
      const d = er * 0.55;
      ctx.beginPath();
      ctx.moveTo(x - d, y - d);
      ctx.lineTo(x + d, y + d);
      ctx.moveTo(x + d, y - d);
      ctx.lineTo(x - d, y + d);
      ctx.stroke();
    } else {
      // googly: each pupil rattles around on its own
      const j = p.phase * 0.9 + side * 2 + g.hue;
      ctx.fillStyle = '#14141a';
      disc(ctx, x + er * (0.3 + 0.12 * Math.sin(j)), y + er * 0.3 * Math.cos(j * 1.3), er * (0.48 + 0.1 * p.youth));
    }
    if (p.lod === 2 && (p.mood === 'attacking' || g.diet > 0.65)) {
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 0.17;
      ctx.beginPath();
      ctx.moveTo(x + er * 0.2, y + side * er * 1.25);
      ctx.lineTo(x + er * 1.25, y - side * er * 0.2);
      ctx.stroke();
    }
  }
}

function mouth(ctx: CanvasRenderingContext2D, g: Genome, p: Pose, line: string): void {
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.08;
  const front = 1.02 + 0.14 * g.diet;
  if (p.mood === 'eating' || p.mood === 'attacking') {
    const open = 0.12 + 0.2 * Math.abs(Math.sin(p.phase * 1.4));
    ctx.fillStyle = '#5a1620';
    ctx.beginPath();
    ctx.ellipse(front - 0.12, 0, 0.22, open + 0.08, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    if (p.mood === 'eating') {
      ctx.fillStyle = g.diet > 0.5 ? '#c4554a' : '#8fd05a';
      for (let i = 0; i < 3; i++) {
        const t = (p.phase * 0.25 + i / 3) % 1;
        disc(ctx, front + 0.15 + t * 0.6, (i - 1) * (0.2 + t * 0.5), 0.11 * (1 - t));
      }
    }
  }
  ctx.fillStyle = '#fff';
  if (g.diet > 0.5) {
    for (const y of [-0.3, 0.3]) poly(ctx, [front - 0.2, y - 0.14, front + 0.32, y * 0.7, front - 0.2, y + 0.14]);
  } else if (g.diet < 0.25) {
    for (const y of [-0.19, 0.01]) poly(ctx, [front - 0.08, y, front + 0.2, y, front + 0.2, y + 0.18, front - 0.08, y + 0.18]);
  }
}

/** Two angry square eyes and a frown: this one eats smaller things. */
function brute(ctx: CanvasRenderingContext2D, g: Genome, p: Pose): void {
  const c = colours(g, p.health);
  ctx.fillStyle = c.body;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.18;
  const half = 1.02, round = 0.18;
  ctx.beginPath();
  ctx.roundRect(-half, -half, half * 2, half * 2, round);
  ctx.fill();
  ctx.stroke();
  // plating: a lighter inner square and four rivets
  ctx.strokeStyle = c.dark;
  ctx.lineWidth = 0.1;
  ctx.beginPath();
  ctx.roundRect(-0.72, -0.72, 1.44, 1.44, 0.1);
  ctx.stroke();
  ctx.fillStyle = c.pale;
  for (const [x, y] of [[-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85], [0.85, 0.85]]) disc(ctx, x, y, 0.07);
  if (p.lod < 2) return;
  const eat = p.mood === 'eating' || p.mood === 'attacking';
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.09;
    ctx.beginPath();
    ctx.rect(0.28, side * 0.46 - 0.18, 0.36, 0.36);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#14141a';
    ctx.fillRect(0.46, side * 0.46 - 0.1, 0.16, 0.2);
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.14;
    ctx.beginPath();
    ctx.moveTo(0.18, side * 0.46 - side * 0.34);
    ctx.lineTo(0.72, side * 0.46 - side * 0.12);
    ctx.stroke();
  }
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  if (eat) ctx.rect(0.28, -0.18, 0.5, 0.36);
  else {
    ctx.moveTo(0.3, 0.05);
    ctx.lineTo(0.72, 0.05);
  }
  ctx.stroke();
}

/** A pointy little triangle, nose to the right, with one wide eye. */
function dart(ctx: CanvasRenderingContext2D, g: Genome, p: Pose): void {
  const c = colours(g, p.health);
  ctx.fillStyle = c.body;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.2;
  poly(ctx, [1.45, 0, -0.95, 1.05, -0.95, -1.05]);
  ctx.fillStyle = c.pale;
  poly(ctx, [0.55, 0, -0.3, 0.38, -0.3, -0.38]);
  if (p.lod < 2) return;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.1;
  ring(ctx, 0.3, 0, 0.32);
  ctx.fillStyle = '#14141a';
  disc(ctx, 0.4 + 0.06 * Math.sin(p.phase), 0, 0.16);
}

const PLANK = '#c98f52';
const CUBE = '#a9a5b0';

/** A plank or a stone cube, centred at (x, y), a unit-ish in size. */
function load(ctx: CanvasRenderingContext2D, kind: Block, x: number, y: number): void {
  ctx.strokeStyle = '#3a2a1c';
  ctx.lineWidth = 0.13;
  if (kind === 'leaf') {
    ctx.fillStyle = '#7cc05a';
    ctx.beginPath();
    ctx.ellipse(x, y, 0.7, 0.45, -0.2, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#4f8f3a';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(x - 0.5, y + 0.1);
    ctx.lineTo(x + 0.5, y - 0.12);
    ctx.stroke();
  } else if (kind === 'wood') {
    ctx.fillStyle = PLANK;
    ctx.beginPath();
    ctx.rect(x - 0.7, y - 0.28, 1.4, 0.56);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#a8733b';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(x - 0.5, y);
    ctx.lineTo(x + 0.5, y);
    ctx.stroke();
  } else {
    ctx.fillStyle = CUBE;
    ctx.beginPath();
    ctx.rect(x - 0.42, y - 0.42, 0.84, 0.84);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c3c0c9';
    ctx.fillRect(x - 0.3, y - 0.32, 0.6, 0.2);
  }
}

/** A tiny round builder in a yellow hard hat, nose to the right. */
/** A rival builder's armband: a cream band round the middle with a crimson stripe, seen from above. */
function armband(ctx: CanvasRenderingContext2D, lod: 0 | 1 | 2): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 1.0, 0, TAU);
  ctx.clip();
  ctx.fillStyle = RIVAL_BANNER_TRIM;
  ctx.fillRect(-0.66, -1.1, 0.56, 2.2);
  ctx.fillStyle = RIVAL_BANNER;
  ctx.fillRect(-0.5, -1.1, 0.24, 2.2);
  ctx.restore();
  if (lod > 0) {
    ctx.strokeStyle = '#3a0e0c';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(-0.66, -0.75);
    ctx.lineTo(-0.66, 0.75);
    ctx.moveTo(-0.1, -0.99);
    ctx.lineTo(-0.1, 0.99);
    ctx.stroke();
  }
}

function builder(ctx: CanvasRenderingContext2D, g: Genome, p: Pose): void {
  const c = colours(g, p.health);
  const full = p.lod === 2;
  if (full) {
    // stubby feet that patter when it walks
    ctx.fillStyle = c.dark;
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.1;
    for (const side of [-1, 1]) ring(ctx, 0.15 + Math.sin(p.phase * 1.3 + (side > 0 ? 0 : Math.PI)) * 0.3 * p.gait, side * 0.62, 0.28);
  }
  ctx.fillStyle = c.body;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.16;
  ring(ctx, 0, 0, 1.0);
  if (full) {
    ctx.fillStyle = c.pale;
    disc(ctx, -0.3, 0.2, 0.45);
    // eyes under the brim
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 0.08;
      ring(ctx, 0.62, side * 0.32, 0.2);
      ctx.fillStyle = '#14141a';
      disc(ctx, 0.68, side * 0.32, 0.1);
    }
  }
  if (p.tribe) armband(ctx, p.lod);
  // the hard hat: a dome, a brim at the front and a ridge
  ctx.fillStyle = p.tribe ? RIVAL_BANNER : '#ffd21f';
  ctx.strokeStyle = p.tribe ? '#4a0a08' : '#6b4e00';
  ctx.lineWidth = 0.14;
  ctx.beginPath();
  ctx.ellipse(0.28, 0, 0.18, 0.78, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ring(ctx, -0.1, 0, 0.72);
  if (p.lod > 0) {
    ctx.strokeStyle = p.tribe ? '#8c1512' : '#e0a800';
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.moveTo(-0.7, 0);
    ctx.lineTo(0.5, 0);
    ctx.stroke();
  }
  // what it carries rides above its head whichever way it faces
  ctx.save();
  ctx.rotate(-p.heading);
  if (p.carrying) load(ctx, p.carrying, 0.05, -1.55);
  if (full && p.building) {
    const swing = Math.sin(p.phase * 2.6) * 0.8;
    ctx.save();
    ctx.translate(1.0, -1.1);
    ctx.rotate(-0.6 + swing);
    ctx.strokeStyle = '#6b4a22';
    ctx.lineWidth = 0.16;
    ctx.beginPath();
    ctx.moveTo(0, 0.5);
    ctx.lineTo(0, -0.3);
    ctx.stroke();
    ctx.fillStyle = '#8b8794';
    ctx.strokeStyle = '#3a2a1c';
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.rect(-0.3, -0.5, 0.6, 0.32);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (full && p.tending) {
    // a little blue watering can with a spout, tipping now and then
    const tip = Math.max(0, Math.sin(p.phase * 0.7)) * 0.5;
    ctx.save();
    ctx.translate(1.0, -1.15);
    ctx.rotate(-0.2 + tip);
    ctx.fillStyle = '#4f8fd6';
    ctx.strokeStyle = '#1d3d66';
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.rect(-0.32, -0.25, 0.64, 0.5);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0.32, -0.05);
    ctx.lineTo(0.75, -0.32);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-0.05, -0.25, 0.25, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  } else if (full && p.cleaning) {
    // a brush on a short handle scrubbing back and forth, a little bucket beside it, suds and a sparkle
    const scrub = Math.sin(p.phase * 2.2);
    ctx.save();
    ctx.translate(1.0 + scrub * 0.35, -1.1);
    ctx.rotate(-0.5);
    ctx.strokeStyle = '#6b4a22';
    ctx.lineWidth = 0.14;
    ctx.beginPath();
    ctx.moveTo(0, 0.5);
    ctx.lineTo(0, -0.3);
    ctx.stroke();
    ctx.fillStyle = '#d9b44a';
    ctx.strokeStyle = '#3a2a1c';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.rect(-0.28, -0.55, 0.56, 0.26);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#8fb4d8';
    ctx.strokeStyle = '#27405c';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.rect(-1.45, -1.25, 0.6, 0.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (let k = 0; k < 3; k++) disc(ctx, 0.5 + k * 0.45 + scrub * 0.2, -1.9 - Math.abs(Math.sin(p.phase * 0.9 + k)) * 0.5, 0.17 - k * 0.03);
    const tw = Math.sin(p.phase * 1.7);
    if (tw > 0.2) {
      ctx.strokeStyle = '#fff6b0';
      ctx.lineWidth = 0.1;
      const sx = 1.9, sy = -0.7, sr = 0.25 + tw * 0.25;
      ctx.beginPath();
      ctx.moveTo(sx - sr, sy);
      ctx.lineTo(sx + sr, sy);
      ctx.moveTo(sx, sy - sr);
      ctx.lineTo(sx, sy + sr);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Repeatable noise in 0..1, so a titan's moss and scars never change from frame to frame. */
function noise(seed: number, i: number): number {
  const v = Math.sin(seed * 127.1 + i * 311.7 + 1.3) * 43758.5453;
  return v - Math.floor(v);
}

/** A point on the titan's back (inside its oval, off the very edge), clear of the face. */
function onBack(seed: number, i: number, xMin = -0.95, xMax = 0.45): [number, number] {
  const x = xMin + noise(seed, i * 2) * (xMax - xMin);
  const room = bodyHalfWidth(x) * 0.8;
  return [x, (noise(seed, i * 2 + 1) * 2 - 1) * room];
}

const GREENS = ['#5f9a3a', '#78b04a', '#4c8a45'];
const PETALS = ['#ff7fb0', '#ffe14a', '#ffffff', '#ff9a4a'];

/** Six chunky legs in three pairs, an alternating tripod gait: a lifted foot looks a little larger and further out. */
function titanLegs(ctx: CanvasRenderingContext2D, p: Pose, c: ReturnType<typeof colours>, size: number): void {
  const k = legScale(size);
  const thick = Math.pow(k, 0.6);
  ctx.lineCap = 'round';
  // planted feet first, so a lifted foot is drawn over its neighbours
  const order = [...Array(LEG_COUNT).keys()].map((leg) => ({ leg, f: legFoot(leg, size, p.phase, p.gait) }));
  if (p.feet) for (const o of order) o.f = p.feet[o.leg] ?? o.f;
  order.sort((a, b) => a.f.lift - b.f.lift);
  for (const { leg, f } of order) {
    const side = leg % 2 === 0 ? -1 : 1;
    const grow = 1 + 0.18 * f.lift;
    for (const [colour, w] of [[c.line, 0.3 * thick], [c.dark, 0.2 * thick]] as const) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = w * (1 + 0.08 * f.lift);
      ctx.beginPath();
      ctx.moveTo(f.hx, f.hy);
      ctx.lineTo(f.x, f.y);
      ctx.stroke();
    }
    // a broad foot with three toes pointing forward
    const fr = 0.15 * thick * grow;
    ctx.fillStyle = c.dark;
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.09;
    ring(ctx, f.x, f.y + side * 0.03 * f.lift, fr);
    ctx.fillStyle = c.pale;
    for (const t of [-1, 0, 1]) ring(ctx, f.x + fr * 0.95, f.y + side * 0.03 * f.lift + t * fr * 0.55, fr * 0.3);
  }
}

function titanTail(ctx: CanvasRenderingContext2D, p: Pose, c: ReturnType<typeof colours>): void {
  const sway = 0.22 + 0.22 * p.gait;
  const root = -TITAN_HALF_LEN + 0.05;
  const pts: [number, number][] = [[root, 0]];
  let x = root, y = 0, a = Math.PI;
  for (let k = 0; k < 5; k++) {
    a += Math.sin(p.phase * 0.8 - k * 0.8) * sway * 0.5;
    x += Math.cos(a) * 0.3;
    y += Math.sin(a) * 0.3;
    pts.push([x, y]);
  }
  ctx.lineCap = 'round';
  for (const [colour, extra] of [[c.line, 0.12], [c.dark, 0]] as const) {
    for (let k = 1; k < pts.length; k++) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = 0.4 * (1 - k * 0.14) + extra;
      ctx.beginPath();
      ctx.moveTo(...pts[k - 1]);
      ctx.lineTo(...pts[k]);
      ctx.stroke();
    }
  }
  const [tx, ty] = pts[pts.length - 1];
  ctx.fillStyle = '#6aa83e';
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.08;
  ring(ctx, tx, ty, 0.2);
}

function titanTree(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, sway: number, line = 0.05): void {
  ctx.fillStyle = '#7a5230';
  ctx.strokeStyle = '#3a2a1a';
  ctx.lineWidth = line;
  ctx.beginPath();
  ctx.rect(x - 0.05 * s, y - 0.05 * s, 0.1 * s, 0.3 * s);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#3f8a3c';
  for (const [dx, dy, r] of [[0, 0, 0.25], [-0.17, 0.08, 0.17], [0.17, 0.08, 0.17]]) {
    ring(ctx, x + dx * s + sway * 0.05, y + dy * s, r * s);
  }
  ctx.fillStyle = '#5bb04c';
  disc(ctx, x - 0.06 * s + sway * 0.05, y - 0.07 * s, 0.1 * s);
}

function titanMoss(ctx: CanvasRenderingContext2D, p: Pose, seed: number): void {
  const sway = Math.sin(p.phase * 0.6);
  const age = clamp(p.age01 ?? 1, 0, 1);
  // patches of moss: a few on the young, a good coat on the old
  for (let i = 0; i < 3 + Math.round(4 * age); i++) {
    const [x, y] = onBack(seed, i);
    ctx.fillStyle = GREENS[i % GREENS.length];
    const r = 0.17 + noise(seed, 40 + i) * 0.17;
    disc(ctx, x, y, r);
    disc(ctx, x + r * 0.7, y + r * 0.3, r * 0.6);
    disc(ctx, x - r * 0.6, y - r * 0.4, r * 0.55);
  }
  // grass tufts
  ctx.lineWidth = 0.05;
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const [x, y] = onBack(seed, 20 + i);
    ctx.strokeStyle = GREENS[(i + 1) % GREENS.length];
    for (const lean of [-0.12, 0, 0.12]) {
      ctx.beginPath();
      ctx.moveTo(x + lean * 0.4, y);
      ctx.lineTo(x + lean + sway * 0.03, y - 0.17);
      ctx.stroke();
    }
  }
  // flowers
  for (let i = 0; i < 4; i++) {
    const [x, y] = onBack(seed, 60 + i, -0.8, 0.3);
    ctx.fillStyle = PETALS[Math.floor(noise(seed, 90 + i) * PETALS.length)];
    for (let k = 0; k < 5; k++) disc(ctx, x + Math.cos((k / 5) * TAU) * 0.065, y + Math.sin((k / 5) * TAU) * 0.065, 0.045);
    ctx.fillStyle = '#ffb41f';
    disc(ctx, x, y, 0.035);
  }
  // a couple of tiny trees, once it is old enough to have earned them
  for (let i = 0; i < (age >= 0.3 ? 2 : age >= 0.1 ? 1 : 0); i++) {
    const [x, y] = onBack(seed, 100 + i, -0.75 + i * 0.5, -0.3 + i * 0.5);
    titanTree(ctx, x, y * 0.8, 0.5 + noise(seed, 120 + i) * 0.25, sway);
  }
}

/** Mud, moss and barnacles, bird droppings and ticks on a titan's hide: more and darker as the grime and pests rise, never drawn on a clean one. */
function titanGrime(ctx: CanvasRenderingContext2D, p: Pose, seed: number): void {
  const grime = clamp(p.grime ?? 0, 0, 1), pests = clamp(p.pests ?? 0, 0, 1);
  if (grime < 0.03 && pests < 0.05) return;
  // the first ten patches sit where cleaners work (the flanks), the rest anywhere on the back
  const count = Math.ceil(grime * 14);
  for (let i = 0; i < count; i++) {
    const [x, y] = i < 10
      ? (() => { const s = cleanSpot(i); return [s.fu * TITAN_HALF_LEN + (noise(seed, 300 + i) - 0.5) * 0.12, s.fv * TITAN_HALF_WID + (noise(seed, 320 + i) - 0.5) * 0.08] as [number, number]; })()
      : onBack(seed, 340 + i);
    const strength = clamp(grime * 14 - i, 0, 1) * (0.55 + 0.45 * grime);
    const r = 0.14 + noise(seed, 360 + i) * 0.14 + grime * 0.1;
    ctx.globalAlpha = strength * 0.85;
    ctx.fillStyle = i % 3 === 0 ? '#6a4c2c' : i % 3 === 1 ? '#4f6a2e' : '#7a6a48';
    disc(ctx, x, y, r);
    disc(ctx, x + r * 0.8, y + r * 0.25, r * 0.6);
    disc(ctx, x - r * 0.6, y - r * 0.5, r * 0.5);
    if (i % 2 === 0) {
      // barnacles: little pale cones in the mud
      ctx.fillStyle = '#d8d2c0';
      for (let k = 0; k < 3; k++) disc(ctx, x + (k - 1) * r * 0.5, y + (k % 2 ? 0.3 : -0.3) * r, r * 0.16);
    }
  }
  // droppings: white splats with a dark middle, a few for a dirty titan
  const splats = Math.round(grime * 5);
  for (let i = 0; i < splats; i++) {
    const [x, y] = onBack(seed, 400 + i, -0.8, 0.3);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#f4f2ea';
    disc(ctx, x, y, 0.07);
    disc(ctx, x + 0.06, y + 0.03, 0.04);
    ctx.fillStyle = '#4a4a44';
    disc(ctx, x, y, 0.025);
  }
  // ticks: tiny dark specks
  const ticks = Math.round(pests * 16);
  ctx.fillStyle = '#2a1f1a';
  for (let i = 0; i < ticks; i++) {
    const [x, y] = onBack(seed, 440 + i, -0.9, 0.4);
    disc(ctx, x, y, 0.03);
  }
  ctx.globalAlpha = 1;
}

/** The grandfather's grey, weathered hide, in place of an ordinary titan's colours. */
function greyHide(hue: number): ReturnType<typeof colours> {
  return {
    body: `hsl(${hue}, 14%, 56%)`, dark: `hsl(${hue}, 16%, 38%)`, pale: `hsl(${hue}, 12%, 74%)`, line: `hsl(${hue}, 28%, 16%)`,
  };
}

/** Most trees drawn on a grandfather's back. */
export const FOREST_TREES = 30;

/**
 * A whole forest on the grandfather's back: a thick coat of moss, bushes, up to FOREST_TREES trees, flowering patches, a few
 * tiny cabbages and vines hanging over its flanks. Everything is placed by the titan's seed, so it never shimmers. The forts
 * are drawn over it afterwards.
 */
function titanForest(ctx: CanvasRenderingContext2D, p: Pose, seed: number): void {
  const sway = Math.sin(p.phase * 0.6);
  const [x0, x1] = [-1.0, 0.5];
  // a thick coat of moss
  for (let i = 0; i < 16; i++) {
    const [x, y] = onBack(seed, 200 + i, x0, x1);
    ctx.fillStyle = GREENS[i % GREENS.length];
    const r = 0.14 + noise(seed, 240 + i) * 0.18;
    disc(ctx, x, y, r);
    disc(ctx, x + r * 0.7, y + r * 0.3, r * 0.6);
  }
  // bushes: three darker discs and a lit one
  for (let i = 0; i < 16; i++) {
    const [x, y] = onBack(seed, 300 + i, x0, x1);
    const r = 0.08 + noise(seed, 340 + i) * 0.06;
    ctx.fillStyle = '#3d7a3a';
    for (const [dx, dy] of [[-0.6, 0.2], [0.6, 0.2], [0, -0.3]]) disc(ctx, x + dx * r, y + dy * r, r);
    ctx.fillStyle = '#6fb653';
    disc(ctx, x - 0.2 * r, y - 0.5 * r, r * 0.45);
  }
  // flowering patches
  for (let i = 0; i < 12; i++) {
    const [x, y] = onBack(seed, 360 + i, x0, x1);
    ctx.fillStyle = PETALS[Math.floor(noise(seed, 380 + i) * PETALS.length)];
    for (let k = 0; k < 5; k++) disc(ctx, x + Math.cos((k / 5) * TAU) * 0.07, y + Math.sin((k / 5) * TAU) * 0.07, 0.045);
    ctx.fillStyle = '#ffb41f';
    disc(ctx, x, y, 0.035);
  }
  // a few tiny cabbages, pale green with a darker heart
  for (let i = 0; i < 3; i++) {
    const [x, y] = onBack(seed, 500 + i, -0.9, 0.35);
    ctx.fillStyle = '#9ad06a';
    ctx.strokeStyle = '#3b6b2c';
    ctx.lineWidth = 0.03;
    ring(ctx, x, y, 0.13);
    ctx.fillStyle = '#c8ea9a';
    ring(ctx, x - 0.02, y - 0.02, 0.08);
    ctx.fillStyle = '#6aa24a';
    disc(ctx, x, y, 0.035);
  }
  // trees, furthest first: spread over the back, but not where a fort will stand
  const trees: [number, number, number][] = [];
  for (let i = 0; i < 120 && trees.length < FOREST_TREES; i++) {
    const [x, y] = onBack(seed, 400 + i, x0, x1);
    if (GF_SLOTS.some(([sx, sy]) => Math.abs(x - sx) < GF_FORT_HALF_R * 0.95 && Math.abs(y - sy) < GF_FORT_HALF_R * 0.95)) continue;
    trees.push([x, y * 0.95, 0.3 + noise(seed, 560 + i) * 0.45]);
  }
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, s] of trees) titanTree(ctx, x, y, s, sway, 0.028);
  // vines hanging over the flanks
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2f6a35';
  ctx.lineWidth = 0.045;
  for (let i = 0; i < 12; i++) {
    const x = -0.9 + noise(seed, 520 + i) * 1.4;
    const side = i % 2 ? 1 : -1;
    const y = side * bodyHalfWidth(x) * 0.95;
    const len = 0.18 + noise(seed, 540 + i) * 0.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + sway * 0.04, y + side * len * 0.5, x - 0.03 + sway * 0.06, y + side * len);
    ctx.stroke();
    ctx.fillStyle = '#5bb04c';
    disc(ctx, x - 0.03 + sway * 0.06, y + side * len, 0.03);
  }
}

/** Wrinkles, a few old scars and warts. */
function titanSkin(ctx: CanvasRenderingContext2D, c: ReturnType<typeof colours>, seed: number, age = 1): void {
  ctx.lineCap = 'round';
  ctx.strokeStyle = c.dark;
  ctx.lineWidth = 0.05;
  for (let i = 0; i < Math.round(1 + 4 * age); i++) {
    const [x, y] = onBack(seed, 140 + i, -1, 0.3);
    ctx.beginPath();
    ctx.moveTo(x - 0.2, y);
    ctx.quadraticCurveTo(x, y + (i % 2 ? 0.09 : -0.09), x + 0.2, y);
    ctx.stroke();
  }
  // scars: a pale slash with little stitches
  for (let i = 0; i < Math.round(3.4 * age); i++) {
    const [x, y] = onBack(seed, 160 + i, -0.7, 0.2);
    const a = noise(seed, 170 + i) * Math.PI;
    const dx = Math.cos(a) * 0.2, dy = Math.sin(a) * 0.2;
    ctx.strokeStyle = c.pale;
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(x - dx, y - dy);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.03;
    for (const t of [-0.5, 0, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(x + dx * t - dy * 0.35, y + dy * t + dx * 0.35);
      ctx.lineTo(x + dx * t + dy * 0.35, y + dy * t - dx * 0.35);
      ctx.stroke();
    }
  }
  // warts
  ctx.fillStyle = c.pale;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.035;
  for (let i = 0; i < 5; i++) {
    const [x, y] = onBack(seed, 180 + i, -1, 0.4);
    ring(ctx, x, y, 0.045 + noise(seed, 190 + i) * 0.03);
  }
}

function titanFace(ctx: CanvasRenderingContext2D, p: Pose, c: ReturnType<typeof colours>, hunger: number): void {
  // blinks for a moment every few seconds
  const blink = (p.phase * 0.2) % TAU < 0.22;
  const droop = clamp((hunger - 0.4) / 0.6, 0, 1);
  for (const side of [-1, 1]) {
    const x = 0.76, y = side * 0.22, r = 0.15;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.09;
    ring(ctx, x, y, r);
    ctx.fillStyle = '#14141a';
    disc(ctx, x + 0.1 + 0.03 * Math.sin(p.phase * 0.3), y + side * -0.02, r * 0.52);
    ctx.fillStyle = '#fff';
    disc(ctx, x + 0.15, y - 0.07, r * 0.17);
    if (blink || droop > 0) {
      // the lid, in body colour, closes from the top
      const cover = blink ? 1 : droop * 0.65;
      ctx.fillStyle = c.body;
      ctx.beginPath();
      ctx.rect(x - r - 0.04, y - r - 0.02, r * 2 + 0.08, (r * 2 + 0.04) * cover);
      ctx.save();
      ctx.clip();
      ring(ctx, x, y, r + 0.03);
      ctx.restore();
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      const lidY = y - r - 0.02 + (r * 2 + 0.04) * cover;
      ctx.moveTo(x - r, lidY);
      ctx.lineTo(x + r, lidY);
      ctx.stroke();
    }
  }
  // the old third eye, small and sleepy
  ctx.fillStyle = '#fff';
  ctx.lineWidth = 0.06;
  ring(ctx, 0.64, 0, 0.07);
  ctx.fillStyle = '#14141a';
  disc(ctx, 0.66, 0, 0.035);
  // mouth
  ctx.strokeStyle = c.line;
  ctx.fillStyle = '#5a1f2a';
  ctx.lineWidth = 0.07;
  if (p.mood === 'eating') {
    const open = 0.5 + 0.5 * Math.sin(p.phase * 3);
    ctx.beginPath();
    ctx.ellipse(1.03, 0, 0.07 + 0.05 * open, 0.08 + 0.12 * open, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
  } else {
    const bend = hunger > 0.6 ? -0.1 : 0.12;
    ctx.beginPath();
    ctx.moveTo(0.99, -0.14);
    ctx.quadraticCurveTo(1.05 + bend * 0.5, 0, 0.99, 0.14);
    ctx.stroke();
  }
}

/** A huge, calm, mossy giant: an oval body, six chunky legs, a swinging tail and an expressive face. Detailed only up close. */
function titanDetailed(ctx: CanvasRenderingContext2D, g: Genome, p: Pose): void {
  const calm: Genome = { ...g, diet: 0.05, thermal: 0, sense: 1, toxinResist: 0, size: 1 };
  const c = p.grandfather ? greyHide(Math.round(calm.hue)) : colours(calm, p.health);
  const seed = p.seed ?? 0;
  const hunger = clamp(p.hunger ?? 0, 0, 1);
  titanLegs(ctx, p, c, g.size);
  titanTail(ctx, p, c);
  ctx.fillStyle = c.body;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.14;
  blob(ctx, TITAN_HALF_LEN, TITAN_HALF_WID, 0, 0.02);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  blob(ctx, TITAN_HALF_LEN, TITAN_HALF_WID, 0, 0.02);
  ctx.clip();
  markings(ctx, calm, c);
  titanSkin(ctx, c, seed, clamp(p.age01 ?? 1, 0, 1));
  titanGrime(ctx, p, seed);
  ctx.restore();
  titanMoss(ctx, p, seed);
  if (p.grandfather) titanForest(ctx, p, seed);
  titanFace(ctx, p, c, hunger);
}

/** A small blue-black magpie, beak to the right: white belly patch, long tail, orange beak, and its loot in its beak. */
function magpie(ctx: CanvasRenderingContext2D, g: Genome, p: Pose): void {
  const full = p.lod === 2;
  const h = Math.round(g.hue);
  const ink = `hsl(${h}, 38%, ${Math.round(14 + 10 * clamp(p.health, 0, 1))}%)`;
  const sheen = `hsl(${h}, 55%, 38%)`;
  ctx.strokeStyle = '#080a14';
  ctx.lineWidth = 0.12;
  // the long tail, with a flick when it moves
  ctx.fillStyle = sheen;
  const flick = full ? Math.sin(p.phase * 1.4) * 0.12 * (0.3 + p.gait) : 0;
  poly(ctx, [-0.7, -0.35, -2.5, -0.2 + flick, -2.7, 0.05 + flick, -2.45, 0.28 + flick, -0.7, 0.35]);
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.ellipse(0, 0, 1.12, 0.92, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  // the beak
  ctx.fillStyle = '#ff9a1f';
  ctx.strokeStyle = '#7a3a00';
  poly(ctx, [0.95, -0.28, 1.95, 0.02, 0.95, 0.3]);
  ctx.strokeStyle = '#080a14';
  if (p.lod > 0) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.ellipse(-0.1, 0, 0.55, 0.6, 0, 0, TAU);
    ctx.fill();
  }
  if (full) {
    // a wing laid along each side, and the glint in the eye
    ctx.fillStyle = sheen;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(-0.35, side * 0.7, 0.6, 0.22, side * 0.15, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ring(ctx, 0.62, side * 0.38, 0.2);
      ctx.fillStyle = '#05060c';
      disc(ctx, 0.68, side * 0.38, 0.11);
      ctx.fillStyle = '#fff';
      disc(ctx, 0.72, side * 0.34, 0.04);
      ctx.fillStyle = sheen;
    }
  }
  if (p.carrying) {
    ctx.save();
    ctx.translate(1.75, 0);
    ctx.scale(0.55, 0.55);
    load(ctx, p.carrying, 0, 0);
    ctx.restore();
  }
}

/** A cabbage guard, spear to the right: a round shell with a pale ridge, a green helmet over a dark face, a little spear. */
function guard(ctx: CanvasRenderingContext2D, g: Genome, p: Pose): void {
  const full = p.lod === 2;
  const h = Math.round(g.hue);
  const lit = 18 + 14 * clamp(p.health, 0, 1);
  const shell = `hsl(${h}, 50%, ${lit + 12}%)`;
  const helm = `hsl(${h}, 70%, ${lit + 30}%)`;
  const edge = `hsl(${h}, 55%, 10%)`;
  const rim = '#eaf7bf'; // a pale outline so it shows against dark leaves
  // a thrust of the spear when it bites
  const jab = full && p.mood === 'attacking' ? 0.35 * (0.5 + 0.5 * Math.sin(p.phase * 3)) : 0;
  if (full) {
    // six little legs
    ctx.strokeStyle = edge;
    ctx.lineWidth = 0.1;
    for (let i = 0; i < 3; i++) {
      const x = -0.5 + i * 0.5;
      const kick = Math.sin(p.phase * 1.8 + i * 2.1) * 0.15 * (0.3 + p.gait);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x, side * 0.6);
        ctx.lineTo(x + kick, side * 1.05);
        ctx.stroke();
      }
    }
  }
  // the spear: a thin shaft and a pale point
  ctx.strokeStyle = '#5b4a2a';
  ctx.lineWidth = 0.1;
  ctx.beginPath();
  ctx.moveTo(0.4, 0);
  ctx.lineTo(1.75 + jab, 0);
  ctx.stroke();
  ctx.fillStyle = '#e8eef2';
  ctx.strokeStyle = edge;
  ctx.lineWidth = 0.06;
  poly(ctx, [1.7 + jab, -0.16, 2.35 + jab, 0, 1.7 + jab, 0.16]);
  // the body: a round shell
  ctx.fillStyle = shell;
  ctx.strokeStyle = rim;
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  ctx.ellipse(-0.25, 0, 1.05, 0.9, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  if (p.lod > 0) {
    // a pale ridge along the back, and the plates either side of it
    ctx.strokeStyle = '#cfe8a6';
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(-1.2, 0);
    ctx.lineTo(0.2, 0);
    ctx.stroke();
    if (full) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 0.07;
      for (const x of [-0.85, -0.4, 0.05]) {
        ctx.beginPath();
        ctx.moveTo(x, -0.78 + Math.abs(x) * 0.2);
        ctx.lineTo(x, 0.78 - Math.abs(x) * 0.2);
        ctx.stroke();
      }
    }
  }
  // the helmet, with a dark face under it
  ctx.fillStyle = '#1c2a1a';
  ctx.strokeStyle = rim;
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.arc(0.5, 0, 0.55, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = helm;
  ctx.strokeStyle = edge;
  ctx.beginPath();
  ctx.arc(0.42, 0, 0.55, -Math.PI * 0.62, Math.PI * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (full) {
    ctx.fillStyle = '#fff';
    for (const side of [-1, 1]) {
      disc(ctx, 0.86, side * 0.2, 0.12);
    }
    ctx.fillStyle = '#05060c';
    for (const side of [-1, 1]) {
      disc(ctx, 0.9, side * 0.2, 0.06);
    }
  }
}

/** A huge, calm blob with too many eyes. It is the ordinary body, drawn again with a second and third pair. */
function titan(ctx: CanvasRenderingContext2D, g: Genome, p: Pose): void {
  if (p.lod === 2) return titanDetailed(ctx, g, p);
  // the simple version: the oval, six feet and two eyes
  const calm: Genome = { ...g, diet: 0.05, thermal: 0, sense: 1, toxinResist: 0, size: 1 };
  const c = p.grandfather ? greyHide(Math.round(calm.hue)) : colours(calm, p.health);
  ctx.lineWidth = 0.12;
  for (let leg = 0; leg < LEG_COUNT; leg++) {
    const f = legFoot(leg, g.size, 0, 0);
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.4;
    ctx.beginPath();
    ctx.moveTo(f.hx, f.hy);
    ctx.lineTo(f.x, f.y);
    ctx.stroke();
    ctx.fillStyle = c.dark;
    ctx.lineWidth = 0.1;
    ring(ctx, f.x, f.y, 0.22);
  }
  ctx.fillStyle = c.body;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.14;
  ctx.beginPath();
  ctx.ellipse(0, 0, TITAN_HALF_LEN, TITAN_HALF_WID, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  if (p.grandfather) {
    // a green wood on the back, seen from afar
    const seed = p.seed ?? 0;
    for (let i = 0; i < 14; i++) {
      const [x, y] = onBack(seed, 600 + i, -1.0, 0.45);
      ctx.fillStyle = i % 3 === 0 ? '#5bb04c' : '#3f8a3c';
      disc(ctx, x, y, 0.2 + noise(seed, 620 + i) * 0.1);
    }
  }
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#fff';
    ctx.lineWidth = 0.08;
    ring(ctx, 0.76, side * 0.22, 0.15);
    ctx.fillStyle = '#14141a';
    disc(ctx, 0.81, side * 0.22, 0.07);
  }
}

function body(ctx: CanvasRenderingContext2D, g: Genome, p: Pose, patch: boolean): void {
  if (p.form === 'brute') return brute(ctx, g, p);
  if (p.form === 'dart') return dart(ctx, g, p);
  if (p.form === 'titan') return titan(ctx, g, p);
  if (p.form === 'builder') return builder(ctx, g, p);
  if (p.form === 'magpie') return magpie(ctx, g, p);
  if (p.form === 'guard') return guard(ctx, g, p);
  const c = colours(g, p.health);
  const full = p.lod === 2;
  if (full) {
    legs(ctx, g, p, c.line, c.dark);
    tail(ctx, g, p, c);
  }
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 0.13;
  if (g.diet > 0.6) {
    ctx.fillStyle = '#f4ead2';
    for (const [x, y] of [[-0.55, -0.72], [0.05, -0.85], [-0.55, 0.72], [0.05, 0.85], [-1.02, 0]]) {
      const len = Math.hypot(x, y), ux = x / len, uy = y / len;
      const tip = 0.3 + 0.35 * g.diet;
      poly(ctx, [x - uy * 0.22, y + ux * 0.22, x + ux * tip - 0.15, y + uy * tip, x + uy * 0.22, y - ux * 0.22]);
    }
  }
  if (full && g.thermal > 0.35) {
    // big radiator ears
    for (const side of [-1, 1]) {
      ctx.fillStyle = c.dark;
      poly(ctx, [0.35, side * 0.6, -0.25 - 0.3 * g.thermal, side * (1.25 + 0.4 * g.thermal), -0.35, side * 0.65]);
    }
  }
  ctx.fillStyle = c.body;
  ctx.lineWidth = 0.15;
  blob(ctx, 1.08 + 0.14 * g.diet, 0.98 - 0.08 * g.diet, p.phase * 0.7, 0.035, full && g.thermal < -0.35 ? 0.2 : 0);
  ctx.fill();
  ctx.stroke();
  if (full) {
    markings(ctx, g, c);
    if (g.toxinResist > 0.45) {
      ctx.fillStyle = '#9ad13c';
      ctx.lineWidth = 0.05;
      ring(ctx, -0.5, -0.45, 0.14);
      ring(ctx, -0.05, 0.6, 0.11);
      if (g.toxinResist > 0.7) ring(ctx, -0.65, 0.3, 0.17);
    }
    // shine
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.ellipse(-0.15, -0.5, 0.42, 0.18, -0.25, 0, TAU);
    ctx.fill();
    mouth(ctx, g, p, c.line);
    if (g.sense > 1.3) {
      for (const side of [-1, 1]) {
        const bob = Math.sin(p.phase * 0.6 + side) * 0.15;
        const x = 1.2 + 0.25 * g.sense, y = side * (0.75 + bob);
        ctx.strokeStyle = c.line;
        ctx.lineWidth = 0.09;
        ctx.beginPath();
        ctx.moveTo(0.8, side * 0.4);
        ctx.quadraticCurveTo(1.4, side * 0.35, x, y);
        ctx.stroke();
        ctx.fillStyle = c.pale;
        ring(ctx, x, y, 0.14);
      }
    }
  }
  eyes(ctx, g, p, c, patch);
  if (full && g.sexuality > 0.5) {
    // a bow: this lineage goes courting
    ctx.fillStyle = '#ff5fa2';
    ctx.strokeStyle = '#7c1646';
    ctx.lineWidth = 0.08;
    poly(ctx, [-0.05, 0, -0.35, -0.38, 0.15, -0.32]);
    poly(ctx, [-0.05, 0, -0.35, 0.38, 0.15, 0.32]);
    ring(ctx, -0.04, 0, 0.13);
  }
}

export function heart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y + s);
  ctx.quadraticCurveTo(x - s * 1.5, y - s * 0.1, x - s * 0.55, y - s * 0.75);
  ctx.quadraticCurveTo(x, y - s * 0.9, x, y - s * 0.2);
  ctx.quadraticCurveTo(x, y - s * 0.9, x + s * 0.55, y - s * 0.75);
  ctx.quadraticCurveTo(x + s * 1.5, y - s * 0.1, x, y + s);
  ctx.fill();
}

function bubble(ctx: CanvasRenderingContext2D, p: Pose): void {
  const bob = Math.sin(p.phase * 0.5) * 0.12;
  if (p.mood === 'hurt') {
    ctx.fillStyle = '#ffe14a';
    for (let i = 0; i < 3; i++) {
      const a = p.phase * 0.6 + (i * TAU) / 3;
      disc(ctx, Math.cos(a) * 0.9, -1.35 + Math.sin(a) * 0.3, 0.17);
    }
    return;
  }
  if (p.mood === 'idle') {
    if (p.gait > 0.06 || p.building || p.tending) return;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.14;
    for (let i = 0; i < 2; i++) {
      const x = 0.7 + i * 0.6, y = -1.3 - i * 0.6 + bob, s = 0.18 + i * 0.08;
      ctx.beginPath();
      ctx.moveTo(x - s, y - s);
      ctx.lineTo(x + s, y - s);
      ctx.lineTo(x - s, y + s);
      ctx.lineTo(x + s, y + s);
      ctx.stroke();
    }
    return;
  }
  if (p.mood === 'eating') return; // the chewing says it all
  const x = 1.15, y = -1.95 + bob;
  ctx.fillStyle = '#fffdf4';
  ctx.strokeStyle = '#2a2622';
  ctx.lineWidth = 0.1;
  poly(ctx, [0.55, -1.0, 0.75, -1.65, 1.15, -1.5]);
  ctx.beginPath();
  ctx.ellipse(x, y, 0.82, 0.7, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  if (p.mood === 'love') {
    ctx.fillStyle = '#ff4571';
    heart(ctx, x, y, 0.42);
  } else if (p.mood === 'attacking') {
    ctx.fillStyle = '#e0301e';
    poly(ctx, [x - 0.17, y - 0.5, x + 0.17, y - 0.5, x + 0.07, y + 0.13, x - 0.07, y + 0.13]);
    disc(ctx, x, y + 0.38, 0.13);
  } else if (p.mood === 'calling') {
    ctx.fillStyle = '#2a2622';
    disc(ctx, x - 0.18, y + 0.22, 0.18);
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.moveTo(x - 0.04, y + 0.22);
    ctx.lineTo(x - 0.04, y - 0.4);
    ctx.quadraticCurveTo(x + 0.35, y - 0.3, x + 0.38, y);
    ctx.stroke();
  } else {
    // sharing: a gifted berry
    ctx.fillStyle = '#e8473f';
    disc(ctx, x, y + 0.08, 0.32);
    ctx.fillStyle = '#4fa33a';
    ctx.beginPath();
    ctx.ellipse(x + 0.17, y - 0.3, 0.22, 0.11, -0.5, 0, TAU);
    ctx.fill();
  }
}

function headgear(ctx: CanvasRenderingContext2D, p: Pose, hats: Hats): void {
  ctx.strokeStyle = '#3a2a10';
  ctx.lineWidth = 0.11;
  const hx = Math.cos(p.heading) * 0.2, hy = Math.sin(p.heading) * 0.2;
  if (hats.halo) {
    ctx.strokeStyle = '#ffe566';
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.ellipse(hx, hy - 1.45, 0.75, 0.26, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = '#3a2a10';
    ctx.lineWidth = 0.11;
  }
  if (hats.party) {
    const x = hats.crown ? hx - 0.6 : hx, y = hy - 0.4;
    ctx.fillStyle = '#3fb8ff';
    poly(ctx, [x - 0.52, y, x + 0.52, y, x + 0.05, y - 1.25]);
    ctx.fillStyle = '#ff5fa2';
    poly(ctx, [x - 0.33, y - 0.45, x + 0.35, y - 0.45, x + 0.23, y - 0.77, x - 0.2, y - 0.77]);
    ctx.fillStyle = '#ffe14a';
    ring(ctx, x + 0.05, y - 1.3, 0.2);
  }
  if (hats.crown) {
    const x = hats.party ? hx + 0.45 : hx, y = hy - 0.45;
    ctx.fillStyle = '#ffcf2e';
    poly(ctx, [x - 0.65, y, x - 0.72, y - 0.8, x - 0.32, y - 0.4, x, y - 0.95, x + 0.32, y - 0.4, x + 0.72, y - 0.8, x + 0.65, y]);
    ctx.fillStyle = '#e0301e';
    disc(ctx, x, y - 0.22, 0.12);
  }
}

/** An angry spark over a builder in a fight: a red burst with a dark rim, drawn at the origin (the creature) in world units. */
export function drawFightMark(ctx: CanvasRenderingContext2D, r: number, timeMs: number, zoom = 1): void {
  const size = Math.max(r * 0.9, 5 / clamp(zoom, 0.05, 8));
  const pulse = 1 + 0.2 * Math.sin(timeMs / 60);
  ctx.save();
  ctx.translate(0, -r - size * 0.9);
  ctx.rotate(timeMs / 400);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const rad = (i % 2 ? 0.45 : 1) * size * pulse, a = (i / 16) * TAU;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fillStyle = '#ffcf2e';
  ctx.strokeStyle = '#8c1512';
  ctx.lineWidth = Math.max(size * 0.18, 0.8 / clamp(zoom, 0.05, 8));
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d8231f';
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.32, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Draws one creature centred at the current origin. */
export function drawCreature(ctx: CanvasRenderingContext2D, g: Genome, p: Pose, hats: Hats = {}, shadow = true): void {
  if (p.tribe && g.hue !== RIVAL_HUE) g = { ...g, hue: RIVAL_HUE };
  ctx.save();
  ctx.scale(p.r, p.r);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (p.lod === 0) {
    const c = colours(g, p.health);
    ctx.fillStyle = c.body;
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 0.24;
    if (p.form === 'brute') {
      ctx.beginPath();
      ctx.rect(-1, -1, 2, 2);
      ctx.fill();
      ctx.stroke();
    } else if (p.form === 'dart') {
      poly(ctx, [Math.cos(p.heading) * 1.45, Math.sin(p.heading) * 1.45,
        Math.cos(p.heading + 2.4) * 1.3, Math.sin(p.heading + 2.4) * 1.3,
        Math.cos(p.heading - 2.4) * 1.3, Math.sin(p.heading - 2.4) * 1.3]);
    } else if (p.form === 'magpie') {
      ctx.fillStyle = `hsl(${Math.round(g.hue)}, 38%, 20%)`;
      ring(ctx, 0, 0, 1.08);
      ctx.fillStyle = '#ff9a1f';
      disc(ctx, Math.cos(p.heading) * 0.9, Math.sin(p.heading) * 0.9, 0.35);
    } else if (p.form === 'guard') {
      ctx.fillStyle = `hsl(${Math.round(g.hue)}, 50%, 38%)`;
      ctx.strokeStyle = '#eaf7bf';
      ring(ctx, 0, 0, 1.08);
      ctx.fillStyle = `hsl(${Math.round(g.hue)}, 70%, 62%)`;
      disc(ctx, Math.cos(p.heading) * 0.55, Math.sin(p.heading) * 0.55, 0.5);
    } else if (p.form === 'titan') {
      ctx.save();
      ctx.rotate(p.heading);
      ctx.beginPath();
      ctx.ellipse(0, 0, TITAN_HALF_LEN, TITAN_HALF_WID, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (p.form === 'builder') {
      ring(ctx, 0, 0, 1.08);
      ctx.fillStyle = p.tribe ? RIVAL_BANNER : '#ffd21f';
      ring(ctx, 0, -0.1, 0.7);
    } else {
      ring(ctx, 0, 0, 1.08);
      ctx.fillStyle = '#fff';
      disc(ctx, Math.cos(p.heading) * 0.55, Math.sin(p.heading) * 0.55, 0.36);
    }
    marker(ctx, hats);
  } else {
    if (shadow && p.form === 'titan' && p.lod === 2) {
      // a soft, wide pool of shade
      ctx.fillStyle = 'rgba(30,25,15,0.1)';
      for (const k of [1.3, 1.17, 1.05]) {
        ctx.beginPath();
        ctx.ellipse(0.12, 0.3, TITAN_HALF_LEN * k, TITAN_HALF_WID * k * 1.15, p.heading, 0, TAU);
        ctx.fill();
      }
    } else if (shadow) {
      ctx.fillStyle = 'rgba(30,25,15,0.22)';
      ctx.beginPath();
      ctx.ellipse(0.12, 0.35, 1.15, 0.95, 0, 0, TAU);
      ctx.fill();
    }
    ctx.save();
    ctx.rotate(p.heading);
    body(ctx, g, p, !!hats.patch);
    ctx.restore();
    headgear(ctx, p, hats);
    if (p.lod === 2) bubble(ctx, p);
  }
  ctx.restore();
}
