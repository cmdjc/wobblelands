import { afterEach, describe, expect, it, vi } from 'vitest';
import { HIDDEN, WORLD_W } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN, type Genome, type TerrainKind, type World } from '../src/core/types';
import { addCreature, maxEnergy } from '../src/sim/lifecycle';
import { topbar } from '../src/ui/topbar';
import {
  COLD_LIMIT, HOT_LIMIT, HOT_START, OVERHEAT_MULT, ROT_MAX, SEASON_AMPLITUDE, YEAR_TICKS,
  localTemperature, plantHeatFactor, rotRate, seasonName, seasonOffset, temperatureLabel, yearProgress,
} from '../src/sim/season';
import { GROWTH_WEIGHT, MEAT_ROT_FLAT, MEAT_ROT_RATE, SLAB_ROT, addFood, addGiant, updateFood } from '../src/sim/food';
import { createWorld, stepWorld } from '../src/sim/sim';
import { temperatureAt } from '../src/sim/terrain';
import { narrate } from '../src/flavor/narrator';
import { seasonReadout } from '../src/ui/helpers';
import { CELL, COLS, ROWS } from '../src/core/config';
import { applyCommand } from '../src/sim/commands';
import {
  CLIMATE_PERIOD, DESERT_SPREAD, DRY_TEMP, EVAPORATE, EVAP_TEMP, FLOOR, FROST_SPREAD, FROST_TEMP, THAW, THAW_TEMP, updateClimate,
} from '../src/sim/climate';
import { deserialize, replay, serialize } from '../src/sim/save';
import { paintTerrain } from '../src/sim/terrain';
import { visibleRect } from '../src/render/camera';
import { createRenderer } from '../src/render/renderer';
import { SUMMER_TINT_ALPHA, WINTER_TINT_ALPHA, drawHaze, drawSeasonalFood, drawSnow, seasonTint } from '../src/render/season';

function lab(kind: TerrainKind = 'grass', seed = 'seasons'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf(kind));
  w.food = [];
  return w;
}
const Q = YEAR_TICKS / 4;

describe('the season clock', () => {
  it('is a sine of the year: zero at the start, warm peak at a quarter, cold trough at three quarters', () => {
    expect(seasonOffset(0)).toBeCloseTo(0);
    expect(seasonOffset(Q)).toBeCloseTo(SEASON_AMPLITUDE);
    expect(seasonOffset(2 * Q)).toBeCloseTo(0);
    expect(seasonOffset(3 * Q)).toBeCloseTo(-SEASON_AMPLITUDE);
    expect(seasonOffset(YEAR_TICKS)).toBeCloseTo(0);
    expect(seasonOffset(YEAR_TICKS + Q)).toBeCloseTo(SEASON_AMPLITUDE);
  });
  it('names the seasons around their peaks and starts in spring', () => {
    expect(seasonName(0)).toBe('spring');
    expect(seasonName(Q)).toBe('summer');
    expect(seasonName(2 * Q)).toBe('autumn');
    expect(seasonName(3 * Q)).toBe('winter');
    expect(seasonName(YEAR_TICKS - 1)).toBe('spring');
    expect(seasonName(YEAR_TICKS + Q)).toBe('summer');
  });
  it('reports progress through the year from 0 to 1', () => {
    expect(yearProgress(0)).toBe(0);
    expect(yearProgress(Q)).toBeCloseTo(0.25);
    expect(yearProgress(YEAR_TICKS + Q)).toBeCloseTo(0.25);
    expect(yearProgress(YEAR_TICKS - 1)).toBeLessThan(1);
  });
  it('local temperature is the regional climate plus the shift plus the season', () => {
    const w = lab();
    w.settings.temperature = 0.1;
    w.tick = Q;
    expect(localTemperature(w, 1200, 800)).toBeCloseTo(temperatureAt(w.terrain, 1200, 800, 0.1 + SEASON_AMPLITUDE));
    w.tick = 3 * Q;
    expect(localTemperature(w, 1200, 800)).toBeCloseTo(temperatureAt(w.terrain, 1200, 800, 0.1 - SEASON_AMPLITUDE));
  });
  it('labels the temperature and the readout', () => {
    expect(temperatureLabel(-0.8)).toBe('freezing');
    expect(temperatureLabel(0)).toBe('mild');
    expect(temperatureLabel(0.8)).toBe('scorching');
    const r = seasonReadout(Q, 0.3);
    expect(r.name).toBe('summer');
    expect(r.icon).toBe('☀️');
    expect(r.label).toBe(temperatureLabel(0.3));
    expect(r.progress).toBeCloseTo(0.25);
  });
});

describe('rot, wilting and overheating', () => {
  it('rot is zero when freezing, today\'s rate when mild, rising to four times when hot', () => {
    expect(rotRate(-1)).toBe(0);
    expect(rotRate(COLD_LIMIT)).toBe(0);
    expect(rotRate(COLD_LIMIT + 0.01)).toBe(1);
    expect(rotRate(0)).toBe(1);
    expect(rotRate(HOT_START)).toBe(1);
    expect(rotRate((HOT_START + HOT_LIMIT) / 2)).toBeCloseTo((1 + ROT_MAX) / 2);
    expect(rotRate(HOT_LIMIT)).toBe(ROT_MAX);
    expect(rotRate(1)).toBe(ROT_MAX);
  });
  it('plants are unharmed to 0.3, wilt to 40% at 0.6 and a little slower in deep cold', () => {
    expect(plantHeatFactor(0)).toBe(1);
    expect(plantHeatFactor(0.3)).toBe(1);
    expect(plantHeatFactor(0.45)).toBeCloseTo(0.7);
    expect(plantHeatFactor(0.6)).toBeCloseTo(0.4);
    expect(plantHeatFactor(1)).toBeCloseTo(0.4);
    expect(plantHeatFactor(-0.3)).toBe(1);
    expect(plantHeatFactor(-1)).toBeCloseTo(0.5);
  });
  it('at the mild baseline meat rots exactly by the old rule', () => {
    const w = lab('grass');
    w.tick = 0;
    addFood(w, 'meat', WORLD_W / 2, 800, 100, 0);
    addGiant(w, 'slab', WORLD_W / 2, 400);
    const slab = w.food.find((f) => f.giant === 'slab')!;
    const meat = w.food.find((f) => !f.giant)!;
    const [e0, s0] = [meat.energy, slab.energy];
    updateFood(w);
    expect(meat.energy).toBeCloseTo(e0 - (e0 * MEAT_ROT_RATE + MEAT_ROT_FLAT), 10);
    expect(slab.energy).toBeCloseTo(s0 - SLAB_ROT, 10);
  });
  it('meat and slabs do not lose a crumb when it is freezing, however long', () => {
    const w = lab('tundra');
    w.settings.temperature = -0.6;
    addFood(w, 'meat', 100, 800, 100, 0);
    addGiant(w, 'slab', 100, 400);
    const before = w.food.map((f) => f.energy);
    for (let i = 0; i < 3000; i++) updateFood(w);
    expect(w.food.map((f) => f.energy)).toEqual(before);
  });
  it('meat rots about four times as fast when scorching, and faster than when mild', () => {
    const rot = (shift: number) => {
      const w = lab('desert');
      w.settings.temperature = shift;
      addFood(w, 'meat', WORLD_W - 50, 800, 100, 0);
      for (let i = 0; i < 50; i++) updateFood(w);
      return 100 - w.food[0].energy;
    };
    const mild = (() => {
      const w = lab('grass');
      addFood(w, 'meat', WORLD_W / 2, 800, 100, 0);
      for (let i = 0; i < 50; i++) updateFood(w);
      return 100 - w.food[0].energy;
    })();
    const hot = rot(0.5);
    expect(hot).toBeGreaterThan(mild * 3.5);
    expect(hot).toBeLessThan(mild * 4.2);
  });
  it('hot weather thins plant growth', () => {
    const grown = (shift: number) => {
      const w = lab('forest');
      w.settings.plantGrowth = 1;
      w.settings.temperature = shift;
      w.rngState = 77;
      for (let i = 0; i < 400; i++) updateFood(w);
      return w.food.length;
    };
    // the whole map, east to west, is 0.6 warmer: the hot east wilts
    expect(grown(0.6)).toBeLessThan(grown(0) * 0.9);
    expect(GROWTH_WEIGHT.forest).toBe(1);
  });
});

describe('creatures overheat', () => {
  const GENE: Genome = {
    size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: -1,
    lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
  };
  const hiddenRow = BRAIN_INPUTS.length + HIDDEN + 1;
  const brain = new Array<number>(hiddenRow * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length).fill(0);
  BRAIN_OUTPUTS.forEach((name, o) => { brain[hiddenRow * HIDDEN + o * (HIDDEN + 1) + HIDDEN] = name === 'turn' ? 0 : -4; });
  it('pays 30 percent more temperature stress above 0.4, using the local season temperature', () => {
    const lose = (shift: number) => {
      const w = lab();
      w.settings.temperature = shift;
      const c = addCreature(w, { x: WORLD_W - 100, y: 800, genome: GENE, brain });
      c.energy = maxEnergy(GENE);
      const e0 = c.energy;
      stepWorld(w);
      return { lost: e0 - c.energy, temp: localTemperature(w, c.x, c.y) };
    };
    const hot = lose(0), cooler = lose(-0.4);
    expect(hot.temp).toBeGreaterThan(0.4);
    expect(cooler.temp).toBeLessThan(0.4);
    const stress = (t: number) => Math.max(0, Math.abs(t + 1) - 0.35);
    expect(OVERHEAT_MULT).toBe(1.3);
    expect(hot.lost - cooler.lost).toBeCloseTo(0.04 * (OVERHEAT_MULT * stress(hot.temp) - stress(cooler.temp)), 6);
  });
});

describe('the narrator and the clock', () => {
  it('announces each season once as it begins, and nothing else on a quiet world', () => {
    const w = lab();
    for (let i = 0; i < YEAR_TICKS + 700; i++) stepWorld(w);
    const events = w.events.filter((e) => e.kind === 'season');
    expect(events.map((e) => [e.tick, e.detail])).toEqual([
      [300, 'summer'], [900, 'autumn'], [1500, 'winter'], [2100, 'spring'], [2700, 'summer'],
    ]);
    for (const e of events) expect(narrate(e, w) ?? 'quiet').toBeTruthy();
  });
  it('has lines for every season, frost and drought, all different from each other', () => {
    const w = lab();
    const lines = new Set<string>();
    for (const detail of ['winter', 'spring', 'summer', 'autumn', 'frost', 'drought']) {
      for (let id = 1; id < 40; id++) {
        const line = narrate({ id, tick: 1, kind: 'season', detail }, w);
        expect(line).toBeTruthy();
        lines.add(line!);
      }
    }
    expect(lines.size).toBeGreaterThanOrEqual(20);
  });
});

/** The smallest stand-in for the DOM that the top bar needs. */
class FakeEl {
  children: unknown[] = [];
  textContent = '';
  className = '';
  title = '';
  style: Record<string, string> = {};
  classList = { toggle: () => undefined };
  append(...c: unknown[]) { this.children.push(...c); }
  addEventListener() {}
  find(pred: (e: FakeEl) => boolean): FakeEl | null {
    if (pred(this)) return this;
    for (const c of this.children) if (c instanceof FakeEl) { const f = c.find(pred); if (f) return f; }
    return null;
  }
}

describe('the season readout in the top bar', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('renders the season, a temperature word and a year bar, and updates as the world ages', () => {
    vi.stubGlobal('document', { createElement: () => new FakeEl() });
    const w = lab();
    const c = { world: () => w, speed: () => 1 };
    const bar = topbar(c as never, () => undefined, () => undefined);
    const root = bar.el as unknown as FakeEl;
    bar.update();
    const chip = root.find((e) => e.className === 'stat season')!;
    expect(chip).not.toBeNull();
    const all = () => { const out: string[] = []; const walk = (e: FakeEl) => { if (e.textContent) out.push(e.textContent); e.children.forEach((k) => k instanceof FakeEl && walk(k)); }; walk(chip); return out; };
    expect(all()).toEqual(expect.arrayContaining(['🌸', 'spring · mild']));
    const fill = chip.find((e) => e.style.width !== undefined)!;
    expect(fill.style.width).toBe('0.0%');
    w.tick = Q + 40; // early summer, warm
    bar.update();
    expect(all()).toEqual(expect.arrayContaining(['☀️']));
    expect(all().some((t) => t.startsWith('summer · '))).toBe(true);
    expect(fill.style.width).not.toBe('0.0%');
    w.tick = 3 * Q + 10; // winter
    bar.update();
    expect(all()).toEqual(expect.arrayContaining(['❄️']));
    expect(all().some((t) => t.startsWith('winter · '))).toBe(true);
  });
});

// ---- terrain creep -------------------------------------------------------------------------------------------------

const idx = (c: number, r: number) => r * COLS + c;
const kindAt = (w: World, c: number, r: number): TerrainKind => TERRAIN[w.terrain.cells[idx(c, r)]];
const setCells = (w: World, kind: TerrainKind, c0: number, c1: number, r0 = 0, r1 = ROWS - 1) => {
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) w.terrain.cells[idx(c, r)] = TERRAIN.indexOf(kind);
};
const count = (w: World, kind: TerrainKind) => w.terrain.cells.filter((c) => TERRAIN[c] === kind).length;
/** Runs only the climate rule for some days, with the season held by the global shift. */
function climateDays(w: World, n: number) {
  for (let i = 0; i < n * 300; i++) { w.tick++; updateClimate(w, w.settings.temperature); }
}
/** A world where the whole map's season is held at this shift. */
function held(shift: number, kind: TerrainKind = 'grass'): World {
  const w = lab(kind);
  w.settings.temperature = shift;
  return w;
}

describe('frost creeps in from the tundra', () => {
  it('spreads over grass and forest beside tundra in the cold, and only from existing tundra', () => {
    const w = held(-0.5);
    setCells(w, 'forest', 20, 59);
    setCells(w, 'tundra', 10, 11);
    climateDays(w, 20);
    expect(count(w, 'tundra')).toBeGreaterThan(2 * ROWS);
    // never a lone cell far from the front
    expect(kindAt(w, 55, 20)).toBe('forest');
    const front = Math.max(...Array.from({ length: COLS }, (_, c) => (kindAt(w, c, 20) === 'tundra' ? c : -1)));
    expect(front).toBeGreaterThan(11);
    expect(front).toBeLessThan(40);
  });
  it('does nothing in mild weather, and a world without tundra never frosts', () => {
    const mild = held(0);
    setCells(mild, 'tundra', 10, 11);
    climateDays(mild, 6);
    expect(count(mild, 'tundra')).toBe(2 * ROWS);
    const none = held(-0.9);
    climateDays(none, 6);
    expect(count(none, 'tundra')).toBe(0);
  });
  it('thaws back to the original biome when it warms, and old tundra stays', () => {
    const w = held(-0.5);
    setCells(w, 'forest', 20, 59);
    setCells(w, 'tundra', 10, 11);
    const before = [...w.terrain.cells];
    climateDays(w, 6);
    expect(count(w, 'tundra')).toBeGreaterThan(2 * ROWS);
    w.settings.temperature = 0.2;
    climateDays(w, 30);
    expect(w.terrain.cells).toEqual(before);
  });
  it('never converts rock, water or patch, and keeps a floor of every biome', () => {
    const w = held(-0.6);
    setCells(w, 'tundra', 0, 0);
    setCells(w, 'rock', 1, 1);
    setCells(w, 'water', 2, 2);
    setCells(w, 'patch', 3, 3);
    climateDays(w, 10);
    expect(kindAt(w, 1, 5)).toBe('rock');
    expect(kindAt(w, 2, 5)).toBe('water');
    expect(kindAt(w, 3, 5)).toBe('patch');
    // the grass beyond the barrier is out of reach too
    expect(kindAt(w, 4, 5)).toBe('grass');
    // a tiny grass area beside tundra is left with at least FLOOR cells
    const f = held(-0.6);
    const keep = TERRAIN.indexOf('grass');
    f.terrain.cells.fill(TERRAIN.indexOf('tundra'));
    for (let c = 0; c < FLOOR + 2; c++) f.terrain.cells[idx(c, 10)] = keep;
    climateDays(f, 20);
    expect(count(f, 'grass')).toBeGreaterThanOrEqual(FLOOR);
  });
  it('announces the first frost once', () => {
    const w = held(-0.5);
    setCells(w, 'tundra', 10, 11);
    climateDays(w, 6);
    expect(w.events.filter((e) => e.kind === 'season' && e.detail === 'frost')).toHaveLength(1);
  });
});

describe('desert creeps out in the heat', () => {
  it('dries grass and swamp beside desert, quickly, and retreats when it cools', () => {
    const w = held(0.4);
    setCells(w, 'grass', 30, 59);
    setCells(w, 'swamp', 30, 59, 0, 5);
    setCells(w, 'desert', 28, 29);
    const before = [...w.terrain.cells];
    climateDays(w, 4);
    expect(count(w, 'desert')).toBeGreaterThan(2 * ROWS + 20);
    expect(kindAt(w, 55, 3)).toBe('swamp');
    expect(kindAt(w, 45, 20)).toBe('grass');
    w.settings.temperature = -0.2;
    climateDays(w, 30);
    expect(w.terrain.cells).toEqual(before);
  });
  it('is quicker than frost, and does not start in mild weather', () => {
    expect(DESERT_SPREAD).toBeGreaterThan(FROST_SPREAD);
    const w = held(0.05);
    setCells(w, 'desert', 28, 29);
    climateDays(w, 6);
    expect(count(w, 'desert')).toBe(2 * ROWS);
    expect(DRY_TEMP).toBeGreaterThan(0.1);
  });
  it('leaves forest, rock, water and patch alone', () => {
    const w = held(0.5);
    setCells(w, 'desert', 0, 0);
    setCells(w, 'forest', 1, 1);
    climateDays(w, 8);
    expect(kindAt(w, 1, 5)).toBe('forest');
    expect(kindAt(w, 2, 5)).toBe('grass'); // out of reach behind the forest
  });
});

describe('lakes evaporate from the edge', () => {
  const lake = (shift: number) => {
    const w = held(shift);
    setCells(w, 'water', 40, 49, 10, 19);
    return w;
  };
  it('dries only edge cells to swamp, slowly, in long heat', () => {
    const w = lake(0.8);
    climateDays(w, 3);
    const dry = 100 - count(w, 'water');
    expect(dry).toBeGreaterThan(0);
    expect(dry).toBeLessThan(45);
    expect(kindAt(w, 45, 15)).toBe('water');
    expect(EVAPORATE).toBeLessThan(0.1);
    expect(w.events.some((e) => e.kind === 'season' && e.detail === 'drought')).toBe(true);
  });
  it('does not dry in mild weather and is not refilled by cold', () => {
    const w = lake(0);
    climateDays(w, 12);
    expect(count(w, 'water')).toBe(100);
    const hot = lake(0.8);
    climateDays(hot, 12);
    const left = count(hot, 'water');
    hot.settings.temperature = -0.8;
    climateDays(hot, 20);
    expect(count(hot, 'water')).toBe(left);
    expect(EVAP_TEMP).toBeGreaterThan(0.2);
  });
  it('turns dried swamp that was lake into grass, and keeps a floor of water', () => {
    const w = lake(0.8);
    climateDays(w, 100);
    expect(count(w, 'grass')).toBeGreaterThan(ROWS * COLS - 100);
    expect(count(w, 'water')).toBeGreaterThanOrEqual(FLOOR);
  });
});

describe('what the god paints is the new original', () => {
  it('a painted tundra does not thaw back into the old grass, painted grass does not refreeze to tundra', () => {
    const w = held(-0.5);
    setCells(w, 'forest', 20, 59);
    setCells(w, 'tundra', 10, 11);
    climateDays(w, 6); // base terrain now exists
    expect(w.baseTerrain).toBeDefined();
    applyCommand(w, { type: 'paint', x: 15 * CELL, y: 20.5 * CELL, radius: 3 * CELL, terrain: 'tundra' });
    expect(w.baseTerrain![idx(15, 20)]).toBe(TERRAIN.indexOf('tundra'));
    w.settings.temperature = 0.2;
    climateDays(w, 30);
    expect(kindAt(w, 15, 20)).toBe('tundra');
    expect(paintTerrain).toBeTypeOf('function');
  });
  it('only creates the base once something has changed', () => {
    const w = held(0);
    climateDays(w, 5);
    expect(w.baseTerrain).toBeUndefined();
    expect(CLIMATE_PERIOD).toBeLessThanOrEqual(300);
    expect(THAW).toBeGreaterThan(0);
    expect(FROST_TEMP).toBeLessThan(THAW_TEMP);
  });
});

describe('save and replay', () => {
  it('round-trips the base terrain, and an old save without it loads and still runs', () => {
    const w = held(-0.5);
    setCells(w, 'tundra', 10, 11);
    climateDays(w, 6);
    const back = deserialize(serialize(w));
    expect(back.baseTerrain).toEqual(w.baseTerrain);
    const old = JSON.parse(serialize(lab()));
    delete old.world.baseTerrain;
    const loaded = deserialize(JSON.stringify(old));
    expect(loaded.baseTerrain).toBeUndefined();
    for (let i = 0; i < 100; i++) stepWorld(loaded);
  });
  it('rejects a base terrain of the wrong size or with unknown biomes', () => {
    const data = JSON.parse(serialize(lab()));
    data.world.baseTerrain = [0, 1];
    expect(() => deserialize(JSON.stringify(data))).toThrow(/baseTerrain/);
    data.world.baseTerrain = new Array(COLS * ROWS).fill(99);
    expect(() => deserialize(JSON.stringify(data))).toThrow(/baseTerrain/);
  });
  it('replays to the same world, climate and all', () => {
    const w = createWorld('replay-seasons', { initialCreatures: 20 });
    for (let i = 0; i < 1500; i++) stepWorld(w);
    const again = replay(w.seed, w.initialSettings, w.commandLog, w.tick);
    expect(again.terrain.cells).toEqual(w.terrain.cells);
    expect(again.baseTerrain).toEqual(w.baseTerrain);
    expect(JSON.stringify(again)).toBe(JSON.stringify(w));
  });
});

// ---- looks ---------------------------------------------------------------------------------------------------------

/** Counts calls and rejects non-finite numbers and negative radii. */
function fakeContext() {
  const calls: Record<string, number> = {};
  const state: Record<string | symbol, unknown> = {};
  let depth = 0;
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      const name = String(prop);
      return (...args: unknown[]) => {
        calls[name] = (calls[name] ?? 0) + 1;
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${name}: non-finite`);
        if (name === 'arc' && (args[2] as number) < 0) throw new Error('negative radius');
        if (name === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0)) throw new Error('negative radius');
        if (name === 'save') depth++;
        if (name === 'restore') depth--;
        if (name === 'measureText') return { width: 10 };
        if (name === 'createRadialGradient' || name === 'createLinearGradient') return { addColorStop() {} };
        return undefined;
      };
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, depth: () => depth };
}
const wideRect = visibleRect({ x: 1200, y: 800, zoom: 0.33 }, { w: 800, h: 560 });

describe('how the seasons look', () => {
  it('tints blue-white in deep winter (at most 10 percent), warm at the summer peak (at most 6), and not at all when mild', () => {
    const winter = seasonTint(seasonOffset(3 * Q))!, summer = seasonTint(seasonOffset(Q))!;
    expect(winter.alpha).toBeCloseTo(WINTER_TINT_ALPHA);
    expect(summer.alpha).toBeCloseTo(SUMMER_TINT_ALPHA);
    expect(WINTER_TINT_ALPHA).toBeLessThanOrEqual(0.1);
    expect(SUMMER_TINT_ALPHA).toBeLessThanOrEqual(0.06);
    const [wr, , wb] = winter.rgb.split(',').map(Number), [sr, , sb] = summer.rgb.split(',').map(Number);
    expect(wb).toBeGreaterThan(wr);
    expect(sr).toBeGreaterThan(sb);
    expect(seasonTint(0)).toBeNull();
  });
  const tundraWorld = (tick: number) => {
    const w = lab('grass');
    setCells(w, 'tundra', 5, 9, 5, 9);
    setCells(w, 'desert', 20, 24, 5, 9);
    w.tick = tick;
    return w;
  };
  it('snow falls on the tundra edge only in winter; haze shimmers on desert only in summer', () => {
    const snow = (tick: number) => { const f = fakeContext(); drawSnow(f.ctx, tundraWorld(tick), wideRect, 0.5, 100); return f.calls.arc ?? 0; };
    const haze = (tick: number) => { const f = fakeContext(); drawHaze(f.ctx, tundraWorld(tick), wideRect, 0.5, 100); return f.calls.quadraticCurveTo ?? 0; };
    expect(snow(3 * Q)).toBeGreaterThan(5);
    expect(snow(Q)).toBe(0);
    expect(snow(0)).toBe(0);
    expect(haze(Q)).toBeGreaterThan(2);
    expect(haze(3 * Q)).toBe(0);
    // too far out: nothing
    const f = fakeContext();
    drawSnow(f.ctx, tundraWorld(3 * Q), wideRect, 0.1, 0);
    expect(f.calls.arc ?? 0).toBe(0);
  });
  it('frozen meat gets an icy glaze; warm meat and plants do not, and heat-wilted plants go yellow', () => {
    const w = lab('tundra');
    w.tick = 3 * Q;
    addFood(w, 'meat', 100, 800, 50, 0);
    const frozen = fakeContext();
    drawSeasonalFood(frozen.ctx, w, w.food, 1);
    expect(frozen.calls.ellipse).toBe(1);
    const warm = lab('grass');
    addFood(warm, 'meat', 1200, 800, 50, 0);
    const none = fakeContext();
    drawSeasonalFood(none.ctx, warm, warm.food, 1);
    expect(none.calls.ellipse ?? 0).toBe(0);
    const dry = lab('desert');
    dry.settings.temperature = 0.3;
    addFood(dry, 'plant', WORLD_W - 60, 800, 20, 0);
    const yellow = fakeContext();
    drawSeasonalFood(yellow.ctx, dry, dry.food, 1);
    expect(yellow.calls.fill).toBe(1);
  });
  it.each([0.01, 0.25, 1, 4])('draws a busy world in every season at zoom %s without a hitch', (zoom) => {
    const w = createWorld('looks', { initialCreatures: 30 });
    for (let i = 0; i < 40; i++) stepWorld(w);
    addFood(w, 'meat', 100, 800, 50, 0);
    addGiant(w, 'slab', 150, 700);
    const main = fakeContext();
    const off: ReturnType<typeof fakeContext>[] = [];
    const canvas = {
      width: 0, height: 0, clientWidth: 800, clientHeight: 600, getContext: () => main.ctx,
      ownerDocument: { createElement: () => { const c = fakeContext(); off.push(c); return { width: 0, height: 0, getContext: () => c.ctx }; } },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    r.camera.zoom = zoom;
    r.centerOn(700, 700);
    for (const tick of [0, Q, 2 * Q, 3 * Q]) {
      w.tick = tick;
      r.render(w, { selectedId: null, showVision: false, timeMs: tick });
    }
    expect(main.depth()).toBe(0);
    expect(main.calls.fillRect).toBeGreaterThan(0);
  });
});

describe('speed', () => {
  it('climate and season rules add little to a step', () => {
    const w = createWorld('timing', { initialCreatures: 150 });
    for (let i = 0; i < 300; i++) stepWorld(w);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) updateClimate(w);
    const climate = (performance.now() - t0) / 20;
    expect(climate).toBeLessThan(1); // ms for a tick of creep; a whole step costs several
  });
});
