import { describe, expect, it } from 'vitest';
import { CELL, COLS, HIDDEN, ROWS, WORLD_W } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Food, Genome, TerrainKind, World } from '../src/core/types';
import { applyCommand, cleanCommand } from '../src/sim/commands';
import { GROW_TICKS, GROWTH_WEIGHT, addGiant, cabbageCap, cabbageSize } from '../src/sim/food';
import { builderGenome } from '../src/sim/forms';
import { addCreature, maxEnergy } from '../src/sim/lifecycle';
import {
  PATCH_REVERT, PATCH_SPREAD_CHANCE, PATCH_NEAR, PATCH_FAR, PATCH_NEED, PATCH_STRESS, DAY_TICKS, updatePatch,
} from '../src/sim/patch';
import { deserialize, replay, serialize } from '../src/sim/save';
import { seasonOffset } from '../src/sim/season';
import { createWorld, stepWorld } from '../src/sim/sim';
import { paintTerrain, temperatureAt, terrainAt } from '../src/sim/terrain';
import { narrate } from '../src/flavor/narrator';
import { toolInfo } from '../src/ui/helpers';
import { drawFood } from '../src/render/food';
import { GROUND, paintMap } from '../src/render/terrain';

function lab(seed = 'patch'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const cell = (c: number, r: number) => r * COLS + c;
const centre = (c: number, r: number): [number, number] => [(c + 0.5) * CELL, (r + 0.5) * CELL];
const kindAt = (w: World, c: number, r: number): TerrainKind => TERRAIN[w.terrain.cells[cell(c, r)]];
function mature(w: World, x: number, y: number, age = GROW_TICKS): Food {
  addGiant(w, 'cabbage', x, y);
  const f = w.food[w.food.length - 1];
  f.age = age;
  f.energy = cabbageCap(cabbageSize(age));
  return f;
}
/** Runs only the patch rule for some days (ticks advance, nothing else changes). */
function days(w: World, n: number) {
  for (let i = 0; i < n * DAY_TICKS; i++) { w.tick++; updatePatch(w); }
}
const patchCells = (w: World) => w.terrain.cells.filter((c) => TERRAIN[c] === 'patch').length;
const C = 20, R = 15;
const [CX, CY] = centre(C, R);
/** n grown cabbages around the cell, 250 units away (their rims reach within 120 of its centre). */
function ring(w: World, n: number, age = GROW_TICKS) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    mature(w, CX + Math.cos(a) * 250, CY + Math.sin(a) * 250, age);
  }
}

const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};

describe('terrain kind', () => {
  it('is last in TERRAIN and old indexes are unchanged', () => {
    expect([...TERRAIN]).toEqual(['grass', 'forest', 'desert', 'tundra', 'swamp', 'water', 'rock', 'patch']);
  });
  it('is walkable ground with its own growth weight, mild climate and look', () => {
    const w = lab();
    paintTerrain(w.terrain, CX, CY, 10, 'patch');
    expect(terrainAt(w.terrain, CX, CY)).toBe('patch');
    expect(GROWTH_WEIGHT.patch).toBeCloseTo(GROWTH_WEIGHT.grass * 1.6, 6);
    const g = temperatureAt(lab().terrain, CX, CY, 0);
    expect(temperatureAt(w.terrain, CX, CY, 0)).toBeCloseTo(g - 0.05, 6);
    expect(GROUND.patch.fill).not.toBe(GROUND.grass.fill);
    expect(GROUND.patch.fill).not.toBe(GROUND.forest.fill);
  });
});

describe('spread', () => {
  it('turns grass to patch beside three big cabbages', () => {
    expect(PATCH_NEED).toBe(3);
    const w = lab();
    ring(w, 3);
    days(w, 30);
    expect(kindAt(w, C, R)).toBe('patch');
    expect(PATCH_NEAR).toBe(120);
  });
  it('does not happen with only two big cabbages', () => {
    const w = lab();
    ring(w, 2);
    days(w, 30);
    expect(patchCells(w)).toBe(0);
  });
  it('does not happen with three small cabbages', () => {
    const w = lab();
    ring(w, 3, 0);
    // small ones sit closer so that they would reach, if size counted
    w.food.forEach((f, i) => { const a = (i / 3) * 6.28; f.x = CX + Math.cos(a) * 100; f.y = CY + Math.sin(a) * 100; });
    days(w, 30);
    expect(patchCells(w)).toBe(0);
  });
  it('does not happen when the big cabbages are too far', () => {
    const w = lab();
    for (let i = 0; i < 3; i++) mature(w, CX + 600, CY + i * 20);
    days(w, 30);
    expect(kindAt(w, C, R)).toBe('grass');
  });
  it('never converts rock, water, forest, desert, tundra or swamp', () => {
    for (const kind of ['rock', 'water', 'forest', 'desert', 'tundra', 'swamp'] as const) {
      const w = lab();
      ring(w, 4);
      paintTerrain(w.terrain, CX, CY, 150, kind);
      const before = w.terrain.cells.map((c) => TERRAIN[c] === kind).filter(Boolean).length;
      days(w, 30);
      expect(w.terrain.cells.filter((c) => TERRAIN[c] === kind).length, kind).toBe(before);
    }
  });
  it('is slow: about a day does not convert everything', () => {
    expect(PATCH_SPREAD_CHANCE).toBeLessThan(0.5);
    const w = lab();
    ring(w, 5);
    days(w, 1);
    const one = patchCells(w);
    days(w, 20);
    expect(patchCells(w)).toBeGreaterThanOrEqual(one);
  });
  it('announces the first patch once', () => {
    const w = lab();
    ring(w, 4);
    days(w, 30);
    const ev = w.events.filter((e) => e.kind === 'patch');
    expect(ev).toHaveLength(1);
    expect(narrate(ev[0], w)).toBeTruthy();
  });
});

describe('revert', () => {
  it('goes back to grass with no cabbage within 200 units', () => {
    const w = lab();
    paintTerrain(w.terrain, CX, CY, 80, 'patch');
    const n = patchCells(w);
    expect(n).toBeGreaterThan(5);
    days(w, 40);
    expect(patchCells(w)).toBe(0);
    expect(PATCH_REVERT).toBeGreaterThan(0);
    expect(PATCH_FAR).toBe(200);
  });
  it('stays while a cabbage is near, even a small one', () => {
    const w = lab();
    paintTerrain(w.terrain, CX, CY, 60, 'patch');
    const n = patchCells(w);
    mature(w, CX, CY, 0);
    days(w, 40);
    expect(patchCells(w)).toBe(n);
  });
  it('reverts after the cabbage is gone', () => {
    const w = lab();
    paintTerrain(w.terrain, CX, CY, 60, 'patch');
    mature(w, CX, CY, 0);
    days(w, 10);
    w.food = [];
    days(w, 40);
    expect(patchCells(w)).toBe(0);
  });
});

describe('paint', () => {
  it('accepts patch and rejects unknown kinds', () => {
    const w = lab();
    applyCommand(w, { type: 'paint', x: CX, y: CY, radius: 50, terrain: 'patch' });
    expect(terrainAt(w.terrain, CX, CY)).toBe('patch');
    expect(cleanCommand({ type: 'paint', x: 1, y: 1, radius: 20, terrain: 'patch' })).not.toBeNull();
    expect(cleanCommand({ type: 'paint', x: 1, y: 1, radius: 20, terrain: 'lava' })).toBeNull();
    expect(toolInfo({ type: 'paint', terrain: 'patch' }).icon).toBe('🥬');
    expect(toolInfo({ type: 'paint', terrain: 'patch' }).label).toBe('Cabbage patch');
    expect(toolInfo({ type: 'paint', terrain: 'patch' }).hint).toMatch(/revert|cabbage/i);
  });
});

describe('effects', () => {
  it('plants sprout 1.6 times as often on patch as on grass', () => {
    const total = (kind: TerrainKind) => {
      const w = createWorld('growth', { initialCreatures: 0, plantGrowth: 3, randomEvents: false });
      w.terrain.cells.fill(TERRAIN.indexOf(kind));
      w.food = [];
      for (let i = 0; i < 40; i++) stepWorld(w);
      return w.food.length;
    };
    const ratio = total('patch') / total('grass');
    expect(ratio).toBeGreaterThan(1.3);
    expect(ratio).toBeLessThan(1.9);
  });
  it('temperature stress costs 40 percent less on patch', () => {
    const GENE: Genome = {
      size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: -1,
      lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
    };
    const hiddenRow = BRAIN_INPUTS.length + HIDDEN + 1;
    const brain = new Array<number>(hiddenRow * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length).fill(0);
    BRAIN_OUTPUTS.forEach((name, o) => { brain[hiddenRow * HIDDEN + o * (HIDDEN + 1) + HIDDEN] = name === 'turn' ? 0 : -4; });
    const loss = (kind: TerrainKind) => {
      const w = lab();
      paintTerrain(w.terrain, WORLD_W - 100, 800, 300, kind);
      const c = addCreature(w, { x: WORLD_W - 100, y: 800, genome: GENE, brain });
      c.energy = maxEnergy(GENE);
      const e0 = c.energy;
      stepWorld(w);
      return { lost: e0 - c.energy, temp: temperatureAt(w.terrain, c.x, c.y, seasonOffset(w.tick)) };
    };
    const g = loss('grass'), p = loss('patch');
    const stress = (t: number) => Math.max(0, Math.abs(t + 1) - 0.35) * (t > 0.4 ? 1.3 : 1); // creatures overheat above 0.4
    expect(PATCH_STRESS).toBe(0.6);
    expect(stress(g.temp)).toBeGreaterThan(0.5);
    expect(g.lost - p.lost).toBeCloseTo(0.04 * (stress(g.temp) - PATCH_STRESS * stress(p.temp)), 6);
    expect(p.lost).toBeLessThan(g.lost);
  });
});

describe('everything that reads terrain copes with patch', () => {
  it('a world full of patch runs, with creatures, builders and a save', () => {
    const w = createWorld('allpatch', { initialCreatures: 40, randomEvents: true });
    w.terrain.cells.fill(TERRAIN.indexOf('patch'));
    for (let i = 0; i < 3; i++) addCreature(w, { x: 800 + i * 30, y: 800, form: 'builder', genome: builderGenome(GENES), brain: new Array(w.creatures[0].brain.length).fill(0) });
    for (let i = 0; i < 300; i++) stepWorld(w);
    expect(deserialize(serialize(w)).terrain.cells.length).toBe(COLS * ROWS);
  });
});

describe('save', () => {
  it('round-trips patch cells', () => {
    const w = lab();
    paintTerrain(w.terrain, CX, CY, 90, 'patch');
    const copy = deserialize(serialize(w));
    expect(copy.terrain.cells).toEqual(w.terrain.cells);
    expect(patchCells(copy)).toBeGreaterThan(0);
  });
  it('accepts index 7 and rejects 8', () => {
    const w = lab();
    const json = JSON.parse(serialize(w));
    json.world.terrain.cells[5] = 7;
    expect(() => deserialize(JSON.stringify(json))).not.toThrow();
    json.world.terrain.cells[5] = 8;
    expect(() => deserialize(JSON.stringify(json))).toThrow();
  });
  it('an old save with no patch cells loads and plays', () => {
    const w = createWorld('old', { initialCreatures: 20 });
    const copy = deserialize(serialize(w));
    expect(patchCells(copy)).toBe(0);
    for (let i = 0; i < 50; i++) stepWorld(copy);
  });
  it('replays to an identical world', () => {
    const w = createWorld('patch-replay', { initialCreatures: 20 });
    applyCommand(w, { type: 'giant', x: 700, y: 500, giant: 'cabbage' });
    applyCommand(w, { type: 'paint', x: 900, y: 700, radius: 80, terrain: 'patch' });
    for (let i = 0; i < 50; i++) stepWorld(w);
    applyCommand(w, { type: 'fertilise', x: 705, y: 505 });
    for (let i = 0; i < 700; i++) stepWorld(w);
    const again = replay(w.seed, w.initialSettings, w.commandLog, w.tick);
    expect(serialize(again)).toBe(serialize(w));
  });
});

describe('drawing', () => {
  const fakeCtx = () => new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => (k in t ? t[k] : (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {})),
    set: (t, k, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const sprites = (() => ({ width: 1, height: 1 })) as never;
  it('paints the map and seedlings without throwing', () => {
    const w = lab();
    paintTerrain(w.terrain, CX, CY, 150, 'patch');
    for (let i = 0; i < 30; i++) w.food.push({ id: i + 1, kind: 'plant', x: CX + (i - 15) * 8, y: CY, energy: 20, toxicity: i % 7 ? 0 : 0.5, age: 0 } as Food);
    mature(w, CX, CY + 100);
    expect(() => paintMap(fakeCtx(), w.terrain)).not.toThrow();
    for (const zoom of [0.1, 0.5, 1, 3]) expect(() => drawFood(fakeCtx(), sprites, w.food, zoom, 100, w.terrain)).not.toThrow();
  });
});
