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
