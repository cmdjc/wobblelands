import { CELL, COLS, ROWS, WORLD_H, WORLD_W } from '../core/config';
import { clamp, rand, randInt, type RngHolder } from '../core/rng';
import { TERRAIN, type Terrain, type TerrainKind } from '../core/types';

const SITE_COLS = 6;
const SITE_ROWS = 4;
/** How far (world units) value noise bends region edges, and the noise lattice spacing. */
const WARP = 110;
const NOISE_STEP = 160;
const LAKES = 4;
const RIDGES = 5;
const RIDGE_MIN = 10;
const RIDGE_EXTRA = 9;
/** Every RIDGE_GAP-th step of a ridge is left open (2 cells wide). */
const RIDGE_GAP = 7;

/** Climate: west-to-east gradient amplitude plus a per-region offset. */
const GRADIENT = 0.8;
const TEMP_OFFSET: Record<TerrainKind, number> = {
  grass: 0, forest: -0.05, desert: 0.2, tundra: -0.2, swamp: 0.1, water: -0.05, rock: 0, patch: -0.05,
};

/** Biome choices per site column, cold (west) to hot (east). */
const BANDS: readonly (readonly TerrainKind[])[] = [
  ['tundra', 'tundra', 'tundra', 'forest'],
  ['tundra', 'forest', 'forest', 'grass'],
  ['forest', 'grass', 'grass', 'swamp'],
  ['grass', 'grass', 'swamp', 'forest'],
  ['grass', 'swamp', 'desert', 'desert'],
  ['desert', 'desert', 'desert', 'grass'],
];
/** Placed first, one per column, so every region always exists. */
const GUARANTEED: readonly TerrainKind[] = ['tundra', 'forest', 'grass', 'swamp', 'grass', 'desert'];

function makeNoise(h: RngHolder): (x: number, y: number) => number {
  const cols = Math.ceil(WORLD_W / NOISE_STEP) + 2;
  const rows = Math.ceil(WORLD_H / NOISE_STEP) + 2;
  const grid = Array.from({ length: cols * rows }, () => rand(h) * 2 - 1);
  return (x, y) => {
    const gx = x / NOISE_STEP, gy = y / NOISE_STEP;
    const ix = Math.floor(gx), iy = Math.floor(gy);
    const fx = gx - ix, fy = gy - iy;
    const i = iy * cols + ix;
    const top = grid[i] + (grid[i + 1] - grid[i]) * fx;
    const bottom = grid[i + cols] + (grid[i + cols + 1] - grid[i + cols]) * fx;
    return top + (bottom - top) * fy;
  };
}

export function generateTerrain(h: RngHolder): Terrain {
  const sw = WORLD_W / SITE_COLS, sh = WORLD_H / SITE_ROWS;
  const sites: { x: number; y: number; kind: number }[] = [];
  for (let c = 0; c < SITE_COLS; c++) {
    const fixedRow = randInt(h, SITE_ROWS);
    for (let r = 0; r < SITE_ROWS; r++) {
      const kind = r === fixedRow ? GUARANTEED[c] : BANDS[c][randInt(h, BANDS[c].length)];
      sites.push({
        x: (c + 0.2 + rand(h) * 0.6) * sw,
        y: (r + 0.2 + rand(h) * 0.6) * sh,
        kind: TERRAIN.indexOf(kind),
      });
    }
  }

  const warpX = makeNoise(h), warpY = makeNoise(h);
  const cells = new Array<number>(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = (c + 0.5) * CELL, y = (r + 0.5) * CELL;
      const px = x + warpX(x, y) * WARP, py = y + warpY(x, y) * WARP;
      let best = Infinity;
      for (const s of sites) {
        const d = (s.x - px) ** 2 + (s.y - py) ** 2;
        if (d < best) { best = d; cells[r * COLS + c] = s.kind; }
      }
    }
  }
  const t: Terrain = { cols: COLS, rows: ROWS, cells };

  // Lakes: a few overlapping discs each, away from the world edge.
  for (let i = 0; i < LAKES; i++) {
    const x = (0.12 + rand(h) * 0.76) * WORLD_W, y = (0.12 + rand(h) * 0.76) * WORLD_H;
    for (let j = 0; j < 3; j++) {
      paintTerrain(t, x + (rand(h) - 0.5) * 160, y + (rand(h) - 0.5) * 160, 50 + rand(h) * 60, 'water');
    }
  }

  // Ridges: one-cell-wide wandering lines with regular gaps.
  const rock = TERRAIN.indexOf('rock');
  for (let i = 0; i < RIDGES; i++) {
    let x = (0.1 + rand(h) * 0.8) * COLS, y = (0.1 + rand(h) * 0.8) * ROWS;
    let angle = rand(h) * Math.PI * 2;
    const length = RIDGE_MIN + randInt(h, RIDGE_EXTRA);
    for (let s = 0; s < length; s++) {
      const c = Math.floor(x), r = Math.floor(y);
      if (c < 0 || r < 0 || c >= COLS || r >= ROWS) break;
      if (s % RIDGE_GAP < RIDGE_GAP - 2) cells[r * COLS + c] = rock;
      angle += (rand(h) - 0.5) * 0.6;
      x += Math.cos(angle);
      y += Math.sin(angle);
    }
  }
  return t;
}

/** Out of bounds reads as rock. */
export function terrainAt(t: Terrain, x: number, y: number): TerrainKind {
  if (!(x >= 0 && y >= 0)) return 'rock';
  const c = Math.floor(x / CELL), r = Math.floor(y / CELL);
  return c < t.cols && r < t.rows ? TERRAIN[t.cells[r * t.cols + c]] : 'rock';
}

/** True for rock and for anything outside the world. */
export function isBlocked(t: Terrain, x: number, y: number): boolean {
  return terrainAt(t, x, y) === 'rock';
}

/** -1 freezing .. 1 scorching, including the global shift, clamped. */
export function temperatureAt(t: Terrain, x: number, y: number, shift: number): number {
  const gradient = ((x / WORLD_W) * 2 - 1) * GRADIENT;
  return clamp(gradient + TEMP_OFFSET[terrainAt(t, x, y)] + shift, -1, 1);
}

/** Sets cells whose centre is within radius, and always the cell under (x, y). */
/** If base is given (the world's original biomes), painted cells become the new original there too. */
export function paintTerrain(t: Terrain, x: number, y: number, radius: number, kind: TerrainKind, base?: number[]): void {
  const value = TERRAIN.indexOf(kind);
  const c0 = Math.max(0, Math.floor((x - radius) / CELL));
  const c1 = Math.min(t.cols - 1, Math.floor((x + radius) / CELL));
  const r0 = Math.max(0, Math.floor((y - radius) / CELL));
  const r1 = Math.min(t.rows - 1, Math.floor((y + radius) / CELL));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const inside = ((c + 0.5) * CELL - x) ** 2 + ((r + 0.5) * CELL - y) ** 2 <= radius * radius;
      const under = c === Math.floor(x / CELL) && r === Math.floor(y / CELL);
      if (inside || under) {
        t.cells[r * t.cols + c] = value;
        if (base) base[r * t.cols + c] = value;
      }
    }
  }
}
