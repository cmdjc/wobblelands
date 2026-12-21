import { describe, expect, it } from 'vitest';
import { WORLD_H, WORLD_W } from '../src/core/config';
import { TERRAIN } from '../src/core/types';
import type { Food, Vine, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import {
  CABBAGE_ENERGY, GIANT_RADIUS, GROW_TICKS, MAX_CABBAGES, MAX_GIANTS,
  addGiant, cabbageCap, cabbageRadius, cabbageSize,
} from '../src/sim/food';
import { VINE_CLEAR, VINE_GAP, VINE_GROW_TICKS, VINE_MAX, VINE_MAX_LENGTH, VINE_MIN_LENGTH, startVines, vineTip } from '../src/sim/vines';
import { guardCount } from '../src/sim/guards';
import { deserialize, replay, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { paintTerrain } from '../src/sim/terrain';
import { narrate } from '../src/flavor/narrator';
import { drawFood, drawVines } from '../src/render/food';

function lab(seed = 'vines'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const cabbages = (w: World) => w.food.filter((f) => f.giant === 'cabbage');
/** A fully grown, fully fed cabbage. */
function mature(w: World, x: number, y: number, age = GROW_TICKS): Food {
  addGiant(w, 'cabbage', x, y);
  const f = w.food[w.food.length - 1];
  f.age = age;
  f.energy = cabbageCap(cabbageSize(age));
  return f;
}
const vine = (angle: number, length: number, over: Partial<Vine> = {}): Vine => ({ angle, length, grown: 0, sprouted: false, ...over });
const done = (angle: number): Vine => vine(angle, 200, { grown: 200, sprouted: true });

describe('cabbage cap', () => {
  it('allows 60 cabbages while slabs stop at their own limit', () => {
    expect(MAX_CABBAGES).toBe(60);
    const w = lab();
    for (let i = 0; i < MAX_CABBAGES; i++) expect(addGiant(w, 'cabbage', 40 + (i % 20) * 110, 60 + Math.floor(i / 20) * 200)).toBe(true);
    expect(addGiant(w, 'cabbage', 100, 1200)).toBe(false);
    expect(cabbages(w)).toHaveLength(MAX_CABBAGES);
    // 60 cabbages leave the slab room untouched
    for (let i = 0; i < MAX_GIANTS; i++) expect(addGiant(w, 'slab', 40 + i * 120, 1400)).toBe(true);
    expect(addGiant(w, 'slab', 40 + 12 * 120, 1400)).toBe(false);
    expect(w.food.filter((f) => f.giant === 'slab')).toHaveLength(MAX_GIANTS);
  });

  it('slabs do not use up the cabbage room', () => {
    const w = lab();
    for (let i = 0; i < MAX_GIANTS; i++) addGiant(w, 'slab', 40 + i * 120, 1400);
    expect(addGiant(w, 'cabbage', 100, 100)).toBe(true);
  });
});

describe('vine growth', () => {
  it('a young or hungry cabbage grows no vine', () => {
    const w = lab();
    const young = mature(w, 600, 800, 0);
    const hungry = mature(w, 1700, 800);
    hungry.energy = 0.5 * cabbageCap(3);
    run(w, 3 * VINE_GAP); // the young one is still under 0.6 of its growth
    expect(young.age).toBeLessThan(0.6 * GROW_TICKS);
    expect(young.vines ?? []).toHaveLength(0);
    expect(hungry.vines ?? []).toHaveLength(0);
  });

  it('a mature fed cabbage grows a vine about every 300 ticks, up to 3', () => {
    const w = lab();
    const f = mature(w, 1200, 800);
    const born: number[] = [];
    for (let i = 0; i < 8 * VINE_GAP; i++) {
      const before = f.vines?.length ?? 0;
      stepWorld(w);
      if ((f.vines?.length ?? 0) > before) born.push(w.tick);
    }
    expect(born).toHaveLength(3);
    expect(born[0]).toBeLessThanOrEqual(VINE_GAP);
    // a turn can pass with no vine when no good direction turns up in five tries; it is always on the 300 beat
    expect(born[1] - born[0]).toBe(VINE_GAP);
    expect((born[2] - born[1]) % VINE_GAP).toBe(0);
    expect(f.vines).toHaveLength(3);
    expect(VINE_MAX).toBe(3);
  });

  it('vine length and angle stay in bounds, deterministic, and spread apart', () => {
    const grow = (seed: string) => {
      const w = lab(seed);
      const f = mature(w, 1200, 800);
      run(w, 3 * VINE_GAP);
      return f.vines!;
    };
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const vines = grow(seed);
      expect(vines).toEqual(grow(seed));
      for (const v of vines) {
        expect(v.length).toBeGreaterThanOrEqual(VINE_MIN_LENGTH);
        expect(v.length).toBeLessThanOrEqual(VINE_MAX_LENGTH);
        expect(Number.isFinite(v.angle)).toBe(true);
      }
      for (let i = 0; i < vines.length; i++) {
        for (let j = i + 1; j < vines.length; j++) {
          let d = Math.abs(vines[i].angle - vines[j].angle) % (Math.PI * 2);
          if (d > Math.PI) d = Math.PI * 2 - d;
          expect(d).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });

  it('vines never point out of the world', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const w = lab(seed);
      const f = mature(w, 60, 60); // in a corner
      startVines(w, f, 3);
      for (const v of f.vines ?? []) {
        const tip = vineTip(f, v);
        expect(tip.x).toBeGreaterThanOrEqual(0);
        expect(tip.x).toBeLessThan(WORLD_W);
        expect(tip.y).toBeGreaterThanOrEqual(0);
        expect(tip.y).toBeLessThan(WORLD_H);
      }
    }
  });
});

describe('sprouting', () => {
  it('a vine creeps for about 150 ticks, then exactly one baby sprouts at its tip', () => {
    expect(VINE_GROW_TICKS).toBe(150);
    const w = lab();
    const f = mature(w, 800, 800);
    f.vines = [vine(0, 300), done(2.2), done(4.4)];
    run(w, 75);
    expect(f.vines[0].grown).toBeGreaterThan(100);
    expect(f.vines[0].grown).toBeLessThan(200);
    expect(f.vines[0].sprouted).toBe(false);
    expect(cabbages(w)).toHaveLength(1);
    run(w, 80);
    expect(f.vines[0].sprouted).toBe(true);
    expect(f.vines[0].grown).toBe(300);
    expect(cabbages(w)).toHaveLength(2);
    const baby = cabbages(w)[1];
    expect(baby.parent).toBe(f.id);
    expect(baby.age).toBeLessThan(10);
    expect(baby.x).toBeCloseTo(800 + cabbageRadius(f) + 300, 0);
    expect(baby.y).toBeCloseTo(800, 0);
    run(w, 300);
    expect(cabbages(w).filter((c) => c.parent === f.id)).toHaveLength(1);
  });

  it('the sprouted baby starts at starting size and energy', () => {
    const w = lab();
    const f = mature(w, 800, 800);
    f.vines = [vine(0, 200, { grown: 199 }), done(2.2), done(4.4)];
    stepWorld(w);
    const baby = cabbages(w)[1];
    expect(baby.energy).toBeCloseTo(CABBAGE_ENERGY, -1);
    expect(cabbageSize(baby.age)).toBeCloseTo(1, 1);
  });

  it('does not sprout into water or rock, but still marks the vine sprouted', () => {
    for (const kind of ['water', 'rock'] as const) {
      const w = lab();
      const f = mature(w, 800, 800);
      f.vines = [vine(0, 300, { grown: 299 }), done(2.2), done(4.4)];
      paintTerrain(w.terrain, 800 + cabbageRadius(f) + 300, 800, 60, kind);
      stepWorld(w);
      expect(f.vines[0].sprouted).toBe(true);
      expect(cabbages(w)).toHaveLength(1);
    }
  });

  it('does not sprout beyond MAX_CABBAGES', () => {
    const w = lab();
    const f = mature(w, 800, 800);
    for (let i = 0; i < MAX_CABBAGES - 1; i++) addGiant(w, 'cabbage', 1400 + (i % 8) * 120, 100 + Math.floor(i / 8) * 190);
    f.vines = [vine(0, 300, { grown: 299 }), done(2.2), done(4.4)];
    stepWorld(w);
    expect(f.vines[0].sprouted).toBe(true);
    expect(cabbages(w)).toHaveLength(MAX_CABBAGES);
  });

  it('does not sprout too near another cabbage', () => {
    const w = lab();
    const f = mature(w, 800, 800);
    const tipX = 800 + cabbageRadius(f) + 300;
    addGiant(w, 'cabbage', tipX + GIANT_RADIUS + VINE_CLEAR - 20, 800);
    f.vines = [vine(0, 300, { grown: 299 }), done(2.2), done(4.4)];
    stepWorld(w);
    expect(f.vines[0].sprouted).toBe(true);
    expect(cabbages(w)).toHaveLength(2);
  });

  it('fertiliser starts vines at once, never past 3', () => {
    const w = lab();
    // The world already has its mothers, so fertilising a full-size cabbage twice does not promote it.
    for (let i = 0; i < 3; i++) { addGiant(w, 'cabbage', 100 + i * 100, 100); w.food[i].mother = true; }
    addGiant(w, 'cabbage', 1000, 800);
    applyCommand(w, { type: 'fertilise', x: 1000, y: 800 });
    const f = w.food[3];
    expect(f.vines).toHaveLength(2);
    applyCommand(w, { type: 'fertilise', x: 1000, y: 800 });
    expect(f.vines!.length).toBeLessThanOrEqual(3);
    expect(f.vines!.length).toBe(3);
  });

  it('first sprout is narrated once per world', () => {
    const w = lab();
    const f = mature(w, 800, 800);
    f.vines = [vine(0, 200, { grown: 199 }), done(2.2), done(4.4)];
    stepWorld(w);
    const ev = w.events.filter((e) => e.kind === 'vine');
    expect(ev).toHaveLength(1);
    expect(narrate(ev[0], w)).toBeTruthy();
    const g = mature(w, 800, 1300);
    g.vines = [vine(0, 200, { grown: 199 }), done(2.2), done(4.4)];
    stepWorld(w);
    expect(w.events.filter((e) => e.kind === 'vine')).toHaveLength(1);
  });

  it('babies have no guards, and the vines go with the parent', () => {
    const w = lab();
    const f = mature(w, 800, 800);
    f.vines = [vine(0, 200, { grown: 199 }), done(2.2), done(4.4)];
    stepWorld(w);
    const baby = cabbages(w)[1];
    expect(guardCount(cabbageSize(baby.age))).toBe(0);
    run(w, 300);
    expect(w.creatures.filter((c) => c.form === 'guard' && c.home === baby.id)).toHaveLength(0);
    // the parent is eaten away: it and its vines are gone, the baby stays
    f.energy = 0;
    stepWorld(w);
    expect(w.food.find((x) => x.id === f.id)).toBeUndefined();
    const left = cabbages(w).find((c) => c.parent === f.id)!;
    expect(left).toBeDefined();
    expect(() => run(w, 5)).not.toThrow();
  });
});

describe('save and replay', () => {
  it('round-trips vines and parents', () => {
    const w = lab();
    const f = mature(w, 800, 800);
    f.vines = [vine(0, 200, { grown: 199 }), vine(2.2, 250, { grown: 10 }), done(4.4)];
    stepWorld(w);
    const copy = deserialize(serialize(w));
    expect(copy.food).toEqual(w.food);
    expect(copy.food.some((x) => x.parent === f.id)).toBe(true);
  });

  it('loads an old save without vines', () => {
    const w = lab();
    mature(w, 800, 800);
    const json = JSON.parse(serialize(w));
    delete json.world.food[0].vines;
    const copy = deserialize(JSON.stringify(json));
    expect(copy.food[0].vines).toBeUndefined();
    run(copy, 5);
  });

  it('rejects broken vines', () => {
    const w = lab();
    const f = mature(w, 800, 800);
    const bad = (vines: unknown) => {
      f.vines = vines as Vine[];
      return () => deserialize(serialize(w));
    };
    expect(bad([done(1), done(2), done(3), done(4)])).toThrow();
    expect(bad([{ angle: 'x', length: 200, grown: 0, sprouted: false }])).toThrow();
    expect(bad([{ angle: 1, length: -5, grown: 0, sprouted: false }])).toThrow();
    expect(bad([{ angle: 1, length: 200, grown: 0 }])).toThrow();
    f.vines = [done(1)];
    f.parent = -2;
    expect(() => deserialize(serialize(w))).toThrow();
  });

  it('replays to an identical world, vines and all', () => {
    const w = createWorld('vine-replay', { initialCreatures: 20 });
    applyCommand(w, { type: 'giant', x: 700, y: 500, giant: 'cabbage' });
    run(w, 60);
    applyCommand(w, { type: 'fertilise', x: 705, y: 505 });
    run(w, 600);
    const again = replay(w.seed, w.initialSettings, w.commandLog, w.tick);
    expect(serialize(again)).toBe(serialize(w));
    expect(w.food.find((f) => f.giant === 'cabbage')?.vines?.length).toBeGreaterThan(0);
  });
});

describe('drawing', () => {
  const fakeCtx = () => {
    const state: Record<string | symbol, unknown> = {};
    return new Proxy(state, {
      get: (t, k) => (k in t ? t[k] : (k === 'createRadialGradient' || k === 'createLinearGradient'
        ? () => ({ addColorStop: () => {} }) : () => undefined)),
      set: (t, k, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
  };
  const sprites = (() => ({ width: 1, height: 1 })) as never;

  it('draws cabbages with 0 to 3 vines in every state at every zoom', () => {
    const w = lab();
    const stages: Partial<Vine>[] = [{ grown: 0 }, { grown: 100 }, { grown: 300, sprouted: true }];
    for (let n = 0; n <= 3; n++) {
      for (const stage of stages) {
        const f = mature(w, 800, 800, GROW_TICKS * (n / 3 + 0.2));
        f.vines = Array.from({ length: n }, (_, i) => vine(i * 2.1, 300, stage));
        if (n) f.vines[0].sprouted = stage.sprouted ?? false;
      }
    }
    addGiant(w, 'cabbage', 100, 100);
    w.food[w.food.length - 1].parent = 9999; // parent already gone
    for (const zoom of [0.05, 0.1, 0.2, 0.5, 1, 3]) {
      expect(() => drawVines(fakeCtx(), w.food, zoom, 1234)).not.toThrow();
      expect(() => drawFood(fakeCtx(), sprites, w.food, zoom, 1234)).not.toThrow();
    }
  });
});

describe('cost', () => {
  it('60 cabbages with 3 vines each cost little more than 60 without', () => {
    const timed = (withVines: boolean) => {
      const w = createWorld('perf', { initialCreatures: 150, randomEvents: false });
      w.food = w.food.filter((f) => !f.giant);
      for (let i = 0; i < MAX_CABBAGES; i++) {
        const f = mature(w, 50 + (i % 12) * 190, 80 + Math.floor(i / 12) * 300);
        if (withVines) f.vines = [done(0.3), done(2.4), done(4.5)];
      }
      run(w, 20);
      const t = performance.now();
      run(w, 150);
      return performance.now() - t;
    };
    timed(false);
    const base = Math.min(timed(false), timed(false));
    const vines = Math.min(timed(true), timed(true));
    console.log(`stepWorld x150 with 60 cabbages: no vines ${base.toFixed(0)} ms, 3 vines each ${vines.toFixed(0)} ms`);
    expect(vines).toBeLessThan(base * 1.25 + 15);
  });
});
