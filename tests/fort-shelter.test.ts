import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { drawFort } from '../src/render/fort';
import { createRenderer } from '../src/render/renderer';
import { DECOR_MIN_ZOOM } from '../src/render/decor';
import { crewLine } from '../src/ui/inspect';
import { fortCapacity } from '../src/sim/crew';
import { coverSlots } from '../src/sim/decor';
import { BODY_PER_SIZE, READY_BLOCKS, fortBlocks } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { narrate } from '../src/flavor/narrator';
import { deserialize, serialize } from '../src/sim/save';
import {
  EXTREME, SHELTER_FULL, SHELTERED_COST, coverShare, coverWanted, farmPausedAt, shelterCost, shelterFactor, shelteredShare,
} from '../src/sim/shelter';
import { RIDER_SHADE } from '../src/sim/crew';
import { createWorld, stepWorld } from '../src/sim/sim';
import { localTemperature } from '../src/sim/season';

type Output = (typeof BRAIN_OUTPUTS)[number];
function brain(out: Partial<Record<Output, number>> = {}): number[] {
  const hiddenRow = BRAIN_INPUTS.length + HIDDEN + 1;
  const size = hiddenRow * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length;
  const w = new Array<number>(size).fill(0);
  BRAIN_OUTPUTS.forEach((name, o) => {
    const rest = name === 'turn' ? 0 : -4;
    w[hiddenRow * HIDDEN + o * (HIDDEN + 1) + HIDDEN] = out[name] === undefined ? rest : out[name] * 4;
  });
  return w;
}
const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};

/** A bare grass world whose local temperature at the titan is `temperature` (-1 freezing .. 1 scorching), with a titan with a fort of `blocks` and n builders aboard. */
function lab(n: number, temperature: number, blocks = 24, extra: Partial<Fort> = {}) {
  const w = createWorld('fort-shelter', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  const t = addTitan(w, 2000, 800);
  w.settings.temperature = 0;
  w.settings.temperature = temperature - localTemperature(w, t.x, t.y);
  t.brain = brain({ thrust: -1 });
  t.goalKind = 'rest';
  t.goalUntil = 1e9;
  t.energy = maxEnergy(t.genome);
  const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood: blocks, stone: 0, carrierId: t.id, ...extra };
  w.forts.push(f);
  const riders: Creature[] = [];
  for (let i = 0; i < n; i++) {
    const genome = builderGenome(GENES);
    const b = addCreature(w, { x: t.x + i, y: t.y, form: 'builder', genome, brain: brain({ thrust: -1 }) });
    b.energy = maxEnergy(genome);
    b.age = 400;
    b.rideOn = t.id;
    riders.push(b);
  }
  return { w, t, f, riders };
}
const aboard = (w: World, t: Creature) => w.creatures.filter((c) => c.form === 'builder' && c.rideOn === t.id).length;
function run(w: World, t: Creature, ticks: number) {
  for (let i = 0; i < ticks; i++) { t.energy = maxEnergy(t.genome); stepWorld(w); }
}

describe('shelter rules', () => {
  it('follows the temperature with a gap, awning when hot and roof when cold', () => {
    expect(coverWanted(0.3, undefined)).toBe('awning');
    expect(coverWanted(-0.3, undefined)).toBe('roof');
    expect(coverWanted(0.2, undefined)).toBeUndefined();
    expect(coverWanted(0.2, 'awning')).toBe('awning'); // holds until it is mild
    expect(coverWanted(0.05, 'awning')).toBeUndefined();
    expect(coverWanted(-0.2, 'roof')).toBe('roof');
    expect(coverWanted(-0.05, 'roof')).toBeUndefined();
    expect(coverWanted(-0.2, 'awning')).toBeUndefined();
  });
  it('costs a few blocks, more for bigger forts, and cover grows with size up to half the deck', () => {
    expect(shelterCost(12)).toBe(2);
    expect(shelterCost(36)).toBe(4);
    expect(shelterCost(400)).toBe(4);
    expect(coverShare(12)).toBeCloseTo(0.25);
    expect(coverShare(SHELTER_FULL)).toBeCloseTo(0.5);
    expect(coverShare(500)).toBeCloseTo(0.5);
    expect(coverShare(24)).toBeGreaterThan(coverShare(18));
  });
  it('protection: a fully sheltered rider pays ~10% (stacked on RIDER_SHADE), partial in between, none without cover', () => {
    const f = (b: number, cover?: Fort['cover']): Fort => ({ id: 1, x: 0, y: 0, wood: b, stone: 0, carrierId: 1, ...(cover ? { cover } : {}) });
    expect(shelterFactor(f(40))).toBe(1);
    expect(shelterFactor(f(40, 'awning'))).toBeCloseTo(SHELTERED_COST);
    expect(shelterFactor(f(40, 'roof'))).toBeCloseTo(0.1);
    expect(shelteredShare(40)).toBe(1);
    const mid = shelterFactor(f(12, 'roof'));
    expect(mid).toBeGreaterThan(0.1);
    expect(mid).toBeLessThan(1);
    expect(shelterFactor(f(24, 'roof'))).toBeLessThan(mid);
    expect(RIDER_SHADE * shelterFactor(f(40, 'roof'))).toBeCloseTo(0.05);
  });
});

describe('shelter in the world', () => {
  it('a fort of 12 builds an awning in heat and spends blocks; 11 does not', () => {
    const a = lab(6, 0.5, READY_BLOCKS);
    stepWorld(a.w);
    expect(a.f.cover).toBe('awning');
    expect(fortBlocks(a.f)).toBe(READY_BLOCKS - shelterCost(READY_BLOCKS));
    const b = lab(6, 0.5, READY_BLOCKS - 1);
    run(b.w, b.t, 5);
    expect(b.f.cover).toBeUndefined();
    expect(fortBlocks(b.f)).toBe(READY_BLOCKS - 1);
  });
  it('builds roofs in cold, nothing in mild weather, and needs a builder aboard', () => {
    const c = lab(6, -0.5, 30);
    stepWorld(c.w);
    expect(c.f.cover).toBe('roof');
    expect(fortBlocks(c.f)).toBe(30 - shelterCost(30));
    const m = lab(6, 0, 30);
    run(m.w, m.t, 5);
    expect(m.f.cover).toBeUndefined();
    const e = lab(0, 0.5, 30);
    run(e.w, e.t, 5);
    expect(e.f.cover).toBeUndefined();
    expect(fortBlocks(e.f)).toBe(30);
  });
  it('follows the season: up in summer, down by autumn, roofs in winter, down in spring', () => {
    const { w, t, f } = lab(6, 0, 40);
    const at = (tick: number) => { w.tick = tick; t.energy = maxEnergy(t.genome); stepWorld(w); return f.cover; };
    expect(at(0)).toBeUndefined(); // spring: mild
    expect(at(600)).toBe('awning'); // summer peak
    expect(at(1199)).toBeUndefined(); // autumn, back to mild
    expect(at(1800)).toBe('roof'); // winter trough
    expect(at(2399)).toBeUndefined(); // spring again
  });
  it('a fort set down on the ground has no cover', () => {
    const { w, t, f } = lab(6, 0.5, 30);
    stepWorld(w);
    expect(f.cover).toBe('awning');
    f.carrierId = null;
    stepWorld(w);
    expect(f.cover).toBeUndefined();
    void t;
  });
  it('at an extreme with light wear (0.1) maintenance is paused and riders stand; in mild weather it runs', () => {
    const jobs = (temp: number) => {
      const { w, t, riders } = lab(8, temp, 30, { wear: 0.1 });
      run(w, t, 30);
      return riders.filter((r) => r.job === 'maintain').length;
    };
    expect(jobs(0)).toBeGreaterThan(0);
    expect(jobs(0.6)).toBe(0);
    expect(jobs(-0.7)).toBe(0);
  });
  it('at an extreme with heavy wear (0.5) the team hammers and the wear falls', () => {
    for (const temp of [0.8, -0.7]) {
      const { w, t, f, riders } = lab(8, temp, 30, { wear: 0.5 });
      run(w, t, 200);
      expect(f.cover).toBeDefined();
      expect(f.wear ?? 0).toBeLessThan(0.5);
      expect(w.crewStats?.hammers ?? 0).toBeGreaterThan(0);
      void riders;
    }
  });
  it('a size-25 fort under sustained fire in extreme heat with cover up stays below 0.8 wear for 4000 ticks', () => {
    const { w, t, f } = lab(40, 0.8, 120);
    t.genome.size = 25;
    const bait = addCreature(w, { x: t.x + 120, y: t.y, form: 'brute', genome: { ...GENES, size: 1, diet: 1 }, brain: brain({ thrust: -1 }) });
    bait.protected = true;
    let peak = 0;
    for (let i = 0; i < 4000; i++) {
      t.energy = maxEnergy(t.genome);
      bait.x = t.x + 120; bait.y = t.y; bait.health = 1; bait.energy = 1; bait.mood = 'attacking';
      stepWorld(w);
      peak = Math.max(peak, f.wear ?? 0);
    }
    expect(f.cover).toBeDefined();
    expect(peak).toBeLessThan(0.8);
    expect(aboard(w, t)).toBeGreaterThan(30);
  });
  it('farming pauses at an extreme and haul is untouched', () => {
    const { w, t } = lab(0, 0.6);
    expect(farmPausedAt(w, 2000, 800)).toBe(true);
    w.settings.temperature += -0.6;
    void t;
    expect(farmPausedAt(w, 2000, 800)).toBe(false);
    expect(EXTREME).toBeGreaterThan(0.25);
  });
  it('a fully sheltered rider pays exactly a tenth of the weather share (through actions.ts)', () => {
    const drain = (cover: boolean) => {
      const { w, t, f, riders } = lab(1, 0.8, 40);
      if (cover) f.cover = 'awning';
      riders[0].energy = 30;
      t.energy = maxEnergy(t.genome);
      const temp = localTemperature(w, riders[0].x, riders[0].y);
      const before = riders[0].energy;
      stepWorld(w);
      return { spent: before - riders[0].energy, temp, thermal: riders[0].genome.thermal, metabolism: w.settings.metabolism };
    };
    const bare = drain(false), full = drain(true);
    // stress = (|temp - thermal| - 0.35) x 1.3 above 0.4; energy = stress x 0.04 x RIDER_SHADE x shelter x metabolism
    const stress = (Math.abs(bare.temp - bare.thermal) - 0.35) * 1.3;
    const weather = stress * 0.04 * RIDER_SHADE * bare.metabolism;
    expect(weather).toBeGreaterThan(0.005);
    expect(bare.spent - full.spent).toBeCloseTo(weather * (1 - SHELTERED_COST), 3);
  });
  it('is deterministic and survives a save round trip; old saves without cover load', () => {
    const a = lab(8, 0.5, 30), b = lab(8, 0.5, 30);
    run(a.w, a.t, 400);
    run(b.w, b.t, 400);
    expect(a.riders.map((r) => r.energy)).toEqual(b.riders.map((r) => r.energy));
    expect(a.f.cover).toBe('awning');
    const copy = deserialize(serialize(a.w));
    expect(copy.forts[0].cover).toBe('awning');
    const ct = copy.creatures.find((c) => c.form === 'titan')!;
    run(a.w, a.t, 100);
    run(copy, ct, 100);
    expect(copy.creatures.map((c) => [c.id, c.energy])).toEqual(a.w.creatures.map((c) => [c.id, c.energy]));
    const old = JSON.parse(serialize(a.w));
    delete old.world.forts[0].cover;
    expect(deserialize(JSON.stringify(old)).forts[0].cover).toBeUndefined();
  });
  it('narrator has lines for the first awning and roof', () => {
    const { w } = lab(6, 0.5, 30);
    let said = 0;
    for (const kind of ['awning', 'roof']) {
      for (let id = 0; id < 40; id++) {
        const line = narrate({ id, tick: 1, kind: 'build', detail: kind, actor: 'The crew', target: 'Moss' } as never, w);
        if (line) { said++; expect(line).toContain('Moss'); break; }
      }
    }
    expect(said).toBe(2);
  });
  it('the inspector says what is up', () => {
    const { w, t, f } = lab(6, 0.5, 30);
    stepWorld(w);
    expect(f.cover).toBe('awning');
    expect(crewLine(w, t)).toContain('awnings up');
  });
});

describe('crew survival under weather', () => {
  /** Riders left after `ticks` on a titan held at `share` of its energy; without shelter the fort never gets cover. */
  const survivors = (temp: number, shelter: boolean, share: number, ticks = 4000) => {
    const { w, t } = lab(12, temp, 24);
    for (let i = 0; i < ticks; i++) {
      t.energy = maxEnergy(t.genome) * share;
      stepWorld(w);
      if (!shelter) { delete w.forts[0].cover; w.forts[0].wood = 24; }
    }
    return aboard(w, t);
  };
  it.each([[0.8, 'heat'], [-0.6, 'cold']])('at %f (%s), on a marginally fed titan a sheltered crew survives and an unsheltered one is lost', (temp) => {
    const with_ = survivors(temp, true, 0.15), without = survivors(temp, false, 0.15);
    expect(with_).toBeGreaterThanOrEqual(10);
    expect(without).toBeLessThanOrEqual(with_ - 6);
  });
  it('on a fed titan shelter still leaves the crew with more energy', () => {
    const energy = (shelter: boolean) => {
      const { w, t, riders } = lab(12, 0.8, 24);
      for (const r of riders) r.energy = 20;
      for (let i = 0; i < 300; i++) { t.energy = maxEnergy(t.genome); stepWorld(w); if (!shelter) { delete w.forts[0].cover; w.forts[0].wood = 24; } }
      return riders.reduce((n, r) => n + r.energy, 0);
    };
    expect(energy(true)).toBeGreaterThan(energy(false));
  });
});

describe('shelter drawing', () => {
  function fakeCtx() {
    let depth = 0;
    const ctx = new Proxy({} as Record<string, unknown>, {
      get(t, p) {
        if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => ({ addColorStop() {} });
        if (p in t) return t[p as string];
        return (...args: unknown[]) => {
          for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(p)}: non-finite`);
          if (p === 'arc' && (args[2] as number) < 0) throw new Error('negative radius');
          if (p === 'save') depth++;
          if (p === 'restore') depth--;
          calls.push(String(p));
          return undefined;
        };
      },
      set(t, p, v) { t[p as string] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const calls: string[] = [];
    return { ctx, depth: () => depth, calls };
  }
  it('places slots on the deck and draws awnings and huts at every size and zoom, nothing below the minimum zoom', () => {
    for (const size of [2, 5, 12, 37]) {
      const cap = fortCapacity(size), tr = BODY_PER_SIZE * size;
      for (const b of [12, 20, Math.round(cap / 2), cap]) {
        const f: Fort = { id: 7, x: 0, y: 0, wood: b, stone: 0, carrierId: 1 };
        const slots = coverSlots(b, cap, tr, f.id, coverShare(b));
        expect(slots.length).toBeGreaterThanOrEqual(1);
        for (const cover of ['awning', 'roof'] as const) for (const zoom of [0.02, 0.11, 0.2, 1, 4]) for (const night of [0, 1]) {
          const { ctx, depth, calls } = fakeCtx();
          expect(() => drawFort(ctx, f, 500, { scale: 0.5, cap: cap * 0.6, capacity: cap, at: { x: 0, y: 0 }, long: true, tr, zoom, night, cover })).not.toThrow();
          expect(depth()).toBe(0);
          if (zoom < DECOR_MIN_ZOOM) { const none = fakeCtx(); drawFort(none.ctx, f, 500, { scale: 0.5, cap: cap * 0.6, capacity: cap, at: { x: 0, y: 0 }, long: true, tr, zoom, night }); expect(calls.length).toBe(none.calls.length); }
        }
      }
    }
  });
  it('the renderer draws a world with cover up', () => {
    const { w, t } = lab(6, 0.5, 40);
    run(w, t, 3);
    expect(w.forts[0].cover).toBe('awning');
    const { ctx } = fakeCtx();
    const off = { width: 0, height: 0, getContext: () => ctx };
    const canvas = { width: 0, height: 0, clientWidth: 800, clientHeight: 600, getContext: () => ctx, ownerDocument: { createElement: () => off } } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const zoom of [0.05, 0.3, 1, 3]) {
      r.camera = { x: t.x, y: t.y, zoom };
      expect(() => r.render(w, { selectedId: null, showVision: false, timeMs: 100 })).not.toThrow();
    }
  });
});
