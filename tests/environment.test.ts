import { describe, expect, it } from 'vitest';
import { CELL, COLS, ROWS, WORLD_H, WORLD_W } from '../src/core/config';
import { rand } from '../src/core/rng';
import { DEFAULT_SETTINGS, TERRAIN } from '../src/core/types';
import type { Terrain, TerrainKind, World } from '../src/core/types';
import { generateTerrain, isBlocked, paintTerrain, temperatureAt, terrainAt } from '../src/sim/terrain';
import { MAX_PLANTS, PLANT_ENERGY, PLANT_LIFE, addFood, seedPlants, updateFood } from '../src/sim/food';
import { decayScent, depositScent, sampleScent } from '../src/sim/scent';
import { SpatialHash } from '../src/sim/spatial';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

const uniform = (kind: TerrainKind): Terrain => ({
  cols: COLS, rows: ROWS, cells: new Array(COLS * ROWS).fill(TERRAIN.indexOf(kind)),
});

function makeWorld(terrain: Terrain = uniform('grass'), rngState = 1): World {
  return {
    seed: 'test', tick: 0, rngState, nextId: 1,
    settings: { ...DEFAULT_SETTINGS }, initialSettings: { ...DEFAULT_SETTINGS },
    terrain, creatures: [], food: [], blocks: [], forts: [], scent: new Array(COLS * ROWS).fill(0),
    calls: [], effects: [], species: [], lineage: {}, events: [], stats: [],
    records: { oldestId: null, deadliestId: null, parentId: null },
    commandLog: [], firsts: [], visitors: { goose: null, souped: [] },
  };
}

const grow = (w: World, ticks: number) => { for (let i = 0; i < ticks; i++) updateFood(w); };
const plants = (w: World) => w.food.filter((f) => f.kind === 'plant');
const count = (t: Terrain, kind: TerrainKind) => t.cells.filter((c) => TERRAIN[c] === kind).length;

describe('terrain', () => {
  it('is deterministic for equal rngState and differs for another', () => {
    const a = { rngState: 42 }, b = { rngState: 42 };
    expect(generateTerrain(a)).toEqual(generateTerrain(b));
    expect(a.rngState).toBe(b.rngState);
    expect(generateTerrain({ rngState: 43 })).not.toEqual(generateTerrain({ rngState: 42 }));
  });

  it('has every region, some water and a bounded amount of rock on many seeds', () => {
    for (const seed of SEEDS) {
      const t = generateTerrain({ rngState: seed });
      expect(t.cells).toHaveLength(COLS * ROWS);
      for (const kind of ['grass', 'forest', 'desert', 'tundra', 'swamp'] as const) {
        expect(count(t, kind), `${kind} seed ${seed}`).toBeGreaterThan(30);
      }
      expect(count(t, 'water'), `water seed ${seed}`).toBeGreaterThan(10);
      expect(count(t, 'rock'), `rock seed ${seed}`).toBeGreaterThan(10);
      expect(count(t, 'rock'), `rock seed ${seed}`).toBeLessThanOrEqual(COLS * ROWS * 0.12);
    }
  });

  it('forms large coherent regions', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const t = generateTerrain({ rngState: seed });
      let same = 0, total = 0;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS - 1; c++) {
          total++;
          if (t.cells[r * COLS + c] === t.cells[r * COLS + c + 1]) same++;
        }
      }
      expect(same / total).toBeGreaterThan(0.8);
    }
  });

  it('treats rock and out of bounds as blocked', () => {
    const t = uniform('grass');
    t.cells[1] = TERRAIN.indexOf('rock');
    expect(terrainAt(t, CELL * 1.5, 1)).toBe('rock');
    expect(isBlocked(t, CELL * 1.5, 1)).toBe(true);
    expect(isBlocked(t, 1, 1)).toBe(false);
    for (const [x, y] of [[-1, 5], [5, -1], [WORLD_W, 5], [5, WORLD_H]]) {
      expect(terrainAt(t, x, y)).toBe('rock');
      expect(isBlocked(t, x, y)).toBe(true);
    }
    expect(terrainAt(t, WORLD_W - 0.01, WORLD_H - 0.01)).toBe('grass');
  });

  it('runs cold to hot, applies the global shift and clamps', () => {
    const t = uniform('grass');
    const west = temperatureAt(t, 10, 800, 0), east = temperatureAt(t, WORLD_W - 10, 800, 0);
    expect(west).toBeLessThan(-0.5);
    expect(east).toBeGreaterThan(0.5);
    expect(temperatureAt(t, 1200, 800, 0.3)).toBeCloseTo(temperatureAt(t, 1200, 800, 0) + 0.3);
    expect(temperatureAt(t, 10, 800, -5)).toBe(-1);
    expect(temperatureAt(t, 10, 800, 5)).toBe(1);
    expect(temperatureAt(uniform('desert'), 1200, 800, 0))
      .toBeGreaterThan(temperatureAt(uniform('tundra'), 1200, 800, 0));
  });

  it('paints a disc and ignores cells outside the world', () => {
    const t = uniform('grass');
    paintTerrain(t, 400, 400, 100, 'water');
    expect(terrainAt(t, 400, 400)).toBe('water');
    expect(terrainAt(t, 470, 400)).toBe('water');
    expect(terrainAt(t, 600, 400)).toBe('grass');
    expect(terrainAt(t, 490, 490)).toBe('grass');
    paintTerrain(t, 0, 0, 90, 'rock');
    expect(terrainAt(t, 1, 1)).toBe('rock');
    expect(t.cells).toHaveLength(COLS * ROWS);
  });

  it('paints at least the cell under a tiny brush', () => {
    const t = uniform('grass');
    paintTerrain(t, 401, 401, 1, 'swamp');
    expect(count(t, 'swamp')).toBe(1);
    expect(terrainAt(t, 401, 401)).toBe('swamp');
  });
});

describe('food', () => {
  it('addFood assigns ids and keeps position and values sane', () => {
    const w = makeWorld();
    addFood(w, 'meat', -50, WORLD_H + 50, 30, 2);
    expect(w.food[0]).toEqual({ id: 1, kind: 'meat', x: 0, y: WORLD_H - 0.001, energy: 30, toxicity: 1, age: 0 });
    expect(w.nextId).toBe(2);
  });

  it('grows nothing when growth is zero and more when it is higher', () => {
    const none = makeWorld();
    none.settings.plantGrowth = 0;
    grow(none, 100);
    expect(none.food).toHaveLength(0);
    const low = makeWorld(), high = makeWorld();
    low.settings.plantGrowth = 0.5;
    high.settings.plantGrowth = 2;
    grow(low, 100);
    grow(high, 100);
    expect(low.food.length).toBeGreaterThan(0);
    expect(high.food.length).toBeGreaterThan(low.food.length * 2.5);
  });

  it('weights growth by terrain', () => {
    const grown = (kind: TerrainKind) => {
      const w = makeWorld(uniform(kind));
      grow(w, 200);
      return w.food.length;
    };
    expect(grown('forest')).toBeGreaterThan(grown('grass'));
    expect(grown('grass')).toBeGreaterThan(grown('desert') * 2);
    expect(grown('grass')).toBeGreaterThan(grown('tundra') * 2);
    expect(grown('swamp')).toBeGreaterThan(grown('desert') * 2);
    expect(grown('water')).toBe(0);
    expect(grown('rock')).toBe(0);
  });

  it('makes swamp plants mostly toxic and others mostly safe', () => {
    const share = (kind: TerrainKind) => {
      const w = makeWorld(uniform(kind));
      seedPlants(w, 500);
      expect(w.food.every((f) => f.toxicity >= 0 && f.toxicity <= 1)).toBe(true);
      return w.food.filter((f) => f.toxicity > 0).length / w.food.length;
    };
    expect(share('swamp')).toBeGreaterThan(0.5);
    expect(share('grass')).toBeLessThan(0.05);
    expect(share('forest')).toBeLessThan(0.05);
  });

  it('seeds the requested number of plants on growable land only', () => {
    const t = generateTerrain({ rngState: 5 });
    const w = makeWorld(t);
    seedPlants(w, 800);
    expect(plants(w)).toHaveLength(800);
    expect(w.food.every((f) => f.energy === PLANT_ENERGY)).toBe(true);
    expect(w.food.every((f) => !['water', 'rock'].includes(terrainAt(t, f.x, f.y)))).toBe(true);
    expect(new Set(w.food.map((f) => f.id)).size).toBe(800);
  });

  it('seeding barren land terminates', () => {
    const w = makeWorld(uniform('water'));
    seedPlants(w, 100);
    expect(w.food).toHaveLength(0);
  });

  it('caps plants for both seeding and growth', () => {
    const w = makeWorld(uniform('forest'));
    w.settings.plantGrowth = 20;
    seedPlants(w, MAX_PLANTS + 500);
    expect(plants(w)).toHaveLength(MAX_PLANTS);
    addFood(w, 'meat', 100, 100, 50, 0);
    grow(w, 50);
    expect(plants(w)).toHaveLength(MAX_PLANTS);
  });

  it('forms patches', () => {
    const w = makeWorld();
    w.settings.plantGrowth = 5;
    grow(w, 100);
    const crowded = (food: { x: number; y: number }[]) => {
      let near = 0;
      for (const a of food) {
        if (food.some((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < 20)) near++;
      }
      return near / food.length;
    };
    const h = { rngState: 9 };
    const scattered = w.food.map(() => ({ x: randX(h), y: randY(h) }));
    expect(crowded(w.food)).toBeGreaterThan(crowded(scattered) * 1.5);
  });

  it('withers uneaten plants in the end, so empty regions cannot hog the cap', () => {
    const w = makeWorld();
    w.settings.plantGrowth = 0;
    for (let i = 0; i < 100; i++) addFood(w, 'plant', 100 + i * 20, 100, PLANT_ENERGY, 0);
    grow(w, PLANT_LIFE / 2 - 1);
    expect(plants(w)).toHaveLength(100);
    grow(w, PLANT_LIFE / 2 + 1);
    expect(plants(w).length).toBeGreaterThan(20); // not all at once
    expect(plants(w).length).toBeLessThan(80);
    grow(w, PLANT_LIFE);
    expect(plants(w)).toHaveLength(0);
  });

  it('rots meat until it disappears, while plants keep their energy', () => {
    const w = makeWorld();
    w.settings.plantGrowth = 0;
    addFood(w, 'meat', 1200, 100, 40, 0); // mild middle of the map: meat keeps for ever in the cold west
    addFood(w, 'plant', 200, 200, 20, 0);
    grow(w, 100);
    expect(w.food[0].energy).toBeLessThan(40);
    expect(w.food[0].age).toBe(100);
    expect(w.food[1]).toMatchObject({ kind: 'plant', energy: 20 });
    grow(w, 3000);
    expect(w.food.filter((f) => f.kind === 'meat')).toEqual([]);
  });

  it('removes eaten food and plants buried under rock', () => {
    const w = makeWorld();
    w.settings.plantGrowth = 0;
    addFood(w, 'plant', 100, 100, 20, 0);
    addFood(w, 'plant', 400, 400, 20, 0);
    addFood(w, 'plant', 800, 800, 20, 0);
    w.food[0].energy = 0;
    paintTerrain(w.terrain, 400, 400, 60, 'rock');
    updateFood(w);
    expect(w.food.map((f) => f.x)).toEqual([800]);
  });

  it('is deterministic for equal rngState', () => {
    const run = () => {
      const w = makeWorld(generateTerrain({ rngState: 3 }), 77);
      seedPlants(w, 300);
      grow(w, 100);
      return w;
    };
    expect(run()).toEqual(run());
  });
});

const randX = (h: { rngState: number }) => rand(h) * WORLD_W;
const randY = (h: { rngState: number }) => rand(h) * WORLD_H;

describe('scent', () => {
  it('deposits into one cell, clamps at 1 and decays about 1% a tick', () => {
    const w = makeWorld();
    depositScent(w, 100, 100, 0.5);
    expect(sampleScent(w, 100, 100)).toBe(0.5);
    expect(sampleScent(w, 100 + CELL, 100)).toBe(0);
    decayScent(w);
    expect(sampleScent(w, 100, 100)).toBeCloseTo(0.495);
    depositScent(w, 100, 100, 5);
    expect(sampleScent(w, 100, 100)).toBe(1);
  });

  it('fades to exactly zero eventually', () => {
    const w = makeWorld();
    depositScent(w, 100, 100, 1);
    for (let i = 0; i < 1000; i++) decayScent(w);
    expect(sampleScent(w, 100, 100)).toBe(0);
  });

  it('ignores out of bounds', () => {
    const w = makeWorld();
    depositScent(w, -1, 10, 1);
    depositScent(w, WORLD_W, 10, 1);
    depositScent(w, 10, WORLD_H, 1);
    expect(w.scent.every((v) => v === 0)).toBe(true);
    expect(w.scent).toHaveLength(COLS * ROWS);
    expect(sampleScent(w, -1, 10)).toBe(0);
    expect(sampleScent(w, 10, WORLD_H)).toBe(0);
  });
});

describe('SpatialHash', () => {
  it('returns exactly the items within the radius', () => {
    const h = { rngState: 11 };
    const items = Array.from({ length: 2000 }, (_, id) => ({ id, x: rand(h) * 1000 - 100, y: rand(h) * 1000 - 100 }));
    const hash = new SpatialHash<(typeof items)[number]>(50);
    for (const item of items) hash.insert(item);
    for (let q = 0; q < 200; q++) {
      const x = rand(h) * 1000 - 100, y = rand(h) * 1000 - 100, r = rand(h) * 180;
      const expected = items.filter((i) => Math.hypot(i.x - x, i.y - y) <= r).map((i) => i.id);
      expect(hash.query(x, y, r).map((i) => i.id).sort((a, b) => a - b)).toEqual(expected);
    }
  });

  it('includes the boundary and keeps insertion order within a bucket', () => {
    const hash = new SpatialHash<{ x: number; y: number }>(100);
    const a = { x: 30, y: 10 }, b = { x: 10, y: 10 };
    hash.insert(a);
    hash.insert(b);
    expect(hash.query(10, 10, 20)).toEqual([a, b]);
    expect(hash.query(500, 500, 10)).toEqual([]);
  });
});
