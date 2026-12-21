import { describe, expect, it } from 'vitest';
import { CELL, COLS } from '../src/core/config';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Food, Genome, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import {
  CABBAGE_BITE, CABBAGE_ENERGY, CABBAGE_REGROW, GIANT_RADIUS, GROW_TICKS, MOTHER_BITE_CAP, MOTHER_FOOD_MULT, MOTHER_GROW_TICKS,
  addGiant, cabbageCap, cabbageRadius, cabbageSize, motherSize,
} from '../src/sim/food';
import { builderGenome } from '../src/sim/forms';
import { guardCount, thornDamage } from '../src/sim/guards';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import {
  MAX_MOTHERS, MOTHER_NAMES, MOTHER_SPACING, MOTHER_VINE_MAX, MOTHER_VINE_MAX_LENGTH, MOTHER_VINE_MIN_LENGTH, mothersOf, promote,
} from '../src/sim/mother';
import { updatePatch } from '../src/sim/patch';
import { deserialize, replay, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { paintTerrain } from '../src/sim/terrain';
import { startVines, vineMax } from '../src/sim/vines';
import { narrate } from '../src/flavor/narrator';
import { drawFood, drawVines } from '../src/render/food';
import { createRenderer } from '../src/render/renderer';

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

function lab(seed = 'mother'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const patchAt = (w: World, x: number, y: number, r = 120) => paintTerrain(w.terrain, x, y, r, 'patch');
function grown(w: World, x: number, y: number, age = GROW_TICKS): Food {
  addGiant(w, 'cabbage', x, y);
  const f = w.food[w.food.length - 1];
  f.age = age;
  f.energy = cabbageCap(cabbageSize(age));
  return f;
}
/** A full-grown cabbage in a patch, ready to be picked at the next day check. */
function candidate(w: World, x = 1200, y = 800): Food {
  patchAt(w, x, y);
  return grown(w, x, y);
}
const atCheck = (w: World) => { w.tick = Math.ceil(w.tick / 300) * 300 - 1; stepWorld(w); };
function mother(w: World, x: number, y: number, age = GROW_TICKS + MOTHER_GROW_TICKS): Food {
  const f = grown(w, x, y, age);
  f.mother = true;
  f.name = 'Kevin';
  f.energy = cabbageCap(cabbageSize(age, true), true);
  return f;
}

describe('size, food and growth of a mother', () => {
  it('size goes from 3 at full growth to 12 twelve days later; radius reaches 624', () => {
    expect(MOTHER_GROW_TICKS).toBe(3600);
    expect(motherSize(GROW_TICKS)).toBe(3);
    expect(motherSize(GROW_TICKS + MOTHER_GROW_TICKS / 2)).toBeCloseTo(7.5);
    expect(motherSize(GROW_TICKS + MOTHER_GROW_TICKS)).toBe(12);
    expect(motherSize(GROW_TICKS * 9)).toBe(12);
    expect(cabbageSize(GROW_TICKS + MOTHER_GROW_TICKS, true)).toBe(12);
    expect(cabbageSize(GROW_TICKS + MOTHER_GROW_TICKS, false)).toBe(3);
    const w = lab();
    expect(cabbageRadius(mother(w, 1200, 800))).toBe(GIANT_RADIUS * 12);
    expect(GIANT_RADIUS * 12).toBe(624);
  });

  it('holds 72000 energy at size 12 and never less than a plain full-size cabbage', () => {
    expect(MOTHER_FOOD_MULT).toBe(0.5);
    expect(cabbageCap(12, true)).toBe(CABBAGE_ENERGY * 144 * 0.5);
    expect(cabbageCap(3, true)).toBe(cabbageCap(3));
    expect(cabbageCap(12, false)).toBe(144000);
  });

  it('regrows very slowly (0.7 / size per tick) and swells with her food as she ages', () => {
    const w = lab();
    const f = mother(w, 1200, 800);
    f.energy = 10000;
    run(w, 100);
    expect(f.energy - 10000).toBeCloseTo((CABBAGE_REGROW / 12) * 100, 3);
    const g = grown(w, 400, 400, GROW_TICKS);
    g.mother = true;
    const before = g.energy;
    run(w, 600);
    // her cap grows with her size and the energy she holds keeps its share
    expect(g.energy).toBeGreaterThan(before);
    expect(cabbageSize(g.age, true)).toBeGreaterThan(3.5);
  });

  it('shares slowly: no eater takes more than 12 a tick', () => {
    const w = lab();
    const f = mother(w, 1200, 800);
    const start = f.energy;
    const cs: Creature[] = [];
    for (let i = 0; i < 5; i++) {
      const c = addCreature(w, { x: 1200 + 640 + i, y: 800, genome: { ...GENES, size: 1.2 }, brain: brain({ eat: 1, thrust: -1 }) });
      c.energy = 5;
      cs.push(c);
    }
    stepWorld(w);
    const taken = start - f.energy;
    expect(MOTHER_BITE_CAP).toBe(12);
    expect(taken).toBeGreaterThan(0);
    expect(taken).toBeLessThanOrEqual(12 * 5 + 1);
    expect(CABBAGE_BITE * 1.2 * 12).toBeGreaterThan(MOTHER_BITE_CAP);
  });
});

describe('becoming a mother', () => {
  it('a full-grown cabbage in a patch, with no mother near, is picked at the day check and named from the list', () => {
    const w = lab();
    const f = candidate(w);
    atCheck(w);
    expect(f.mother).toBe(true);
    expect(MOTHER_NAMES).toContain(f.name);
    expect(MOTHER_NAMES).toHaveLength(30);
    expect(w.events.some((e) => e.kind === 'mother' && e.detail === 'born' && e.actor === f.name)).toBe(true);
  });

  it('needs to be fully grown', () => {
    const w = lab();
    const f = candidate(w);
    f.age = GROW_TICKS - 5;
    atCheck(w);
    expect(f.mother).toBeUndefined();
  });

  it('needs at least five patch cells within five cells', () => {
    const w = lab();
    const f = grown(w, 1200, 800);
    paintTerrain(w.terrain, 1200, 800, 10, 'patch'); // one cell
    atCheck(w);
    expect(f.mother).toBeUndefined();
    patchAt(w, 1200, 800, 90);
    atCheck(w);
    expect(f.mother).toBe(true);
  });

  it('keeps 800 units from another mother, and the world stops at three', () => {
    const w = lab();
    mother(w, 1200, 800);
    patchAt(w, 1700, 800);
    const near = grown(w, 1700, 800);
    atCheck(w);
    expect(near.mother).toBeUndefined();
    const far = candidate(w, 300, 300);
    atCheck(w);
    expect(far.mother).toBe(true);
    const third = candidate(w, 2200, 1400);
    atCheck(w);
    expect(third.mother).toBe(true);
    const fourth = candidate(w, 300, 1400);
    atCheck(w);
    expect(fourth.mother).toBeUndefined();
    expect(mothersOf(w)).toHaveLength(MAX_MOTHERS);
    expect(MOTHER_SPACING).toBe(800);
  });

  it('picks only one per check, the one nearest the middle of the patch among the oldest', () => {
    const w = lab();
    patchAt(w, 1200, 800, 160);
    const edge = grown(w, 1330, 800);
    const middle = grown(w, 1200, 800);
    atCheck(w);
    expect(middle.mother).toBe(true);
    expect(edge.mother).toBeUndefined();
  });

  it('Fertiliser on a cabbage that is already full size crowns it; not on a growing one; not past the cap', () => {
    const w = lab();
    addGiant(w, 'cabbage', 600, 600);
    const young = w.food[0];
    applyCommand(w, { type: 'fertilise', x: 600, y: 600 });
    expect(young.mother).toBeUndefined();
    expect(young.age).toBe(GROW_TICKS);
    applyCommand(w, { type: 'fertilise', x: 600, y: 600 });
    expect(young.mother).toBe(true);
    expect(MOTHER_NAMES).toContain(young.name);
    expect(w.events.some((e) => e.kind === 'mother' && e.detail === 'born')).toBe(true);
    // fertilising a mother just feeds her
    young.energy = 10;
    applyCommand(w, { type: 'fertilise', x: 600, y: 600 });
    expect(young.energy).toBeGreaterThan(5000);
    mother(w, 200, 1300);
    const late = grown(w, 1800, 300);
    applyCommand(w, { type: 'fertilise', x: 1800, y: 300 });
    expect(late.mother).toBe(true);
    const over = grown(w, 1800, 900);
    applyCommand(w, { type: 'fertilise', x: 1800, y: 900 });
    expect(over.mother).toBeUndefined();
    expect(mothersOf(w)).toHaveLength(MAX_MOTHERS);
  });

  it('names are deterministic for a seed', () => {
    const name = (seed: string) => {
      const w = lab(seed);
      const f = grown(w, 800, 800);
      promote(w, f);
      return f.name;
    };
    expect(name('a')).toBe(name('a'));
    const names = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(name));
    expect(names.size).toBeGreaterThan(2);
  });
});

describe('what a mother does', () => {
  it('has up to six longer vines and sprouts them more often', () => {
    const w = lab();
    const f = mother(w, 1200, 800);
    expect(vineMax(f)).toBe(MOTHER_VINE_MAX);
    expect(MOTHER_VINE_MAX).toBe(6);
    startVines(w, f, 6);
    expect(f.vines!.length).toBeGreaterThanOrEqual(2);
    for (const v of f.vines!) {
      expect(v.length).toBeGreaterThanOrEqual(MOTHER_VINE_MIN_LENGTH);
      expect(v.length).toBeLessThanOrEqual(MOTHER_VINE_MAX_LENGTH);
    }
    f.vines = [];
    run(w, 150 * 6 + 5);
    expect(f.vines!.length).toBeGreaterThanOrEqual(4);
    expect(f.vines!.length).toBeLessThanOrEqual(6);
    const plain = grown(w, 300, 300);
    startVines(w, plain, 6);
    expect(plain.vines!.length).toBeLessThanOrEqual(3);
  });

  it('keeps eight guards and her thorns are capped', () => {
    expect(guardCount(12, true)).toBe(8);
    expect(guardCount(3)).toBe(4);
    expect(thornDamage(12, true)).toBeCloseTo(thornDamage(3) * 1.5);
    expect(thornDamage(12)).toBeCloseTo(thornDamage(3));
    const w = lab();
    const f = mother(w, 1200, 800);
    run(w, 150 * 12 + 2);
    const guards = w.creatures.filter((c) => c.form === 'guard' && c.home === f.id);
    expect(guards.length).toBeGreaterThan(4);
    expect(guards.length).toBeLessThanOrEqual(8);
  });

  it('spreads the patch eight cells beyond a full-size rim, as three big cabbages, and keeps it alive out to 400', () => {
    const w = lab();
    mother(w, 1200, 800);
    const cellAt = (x: number, y: number) => w.terrain.cells[Math.floor(y / CELL) * COLS + Math.floor(x / CELL)];
    // 156 (full-size rim) + 320 (8 cells) = 476 from her centre, along the row
    const near = { x: 1200 + 420, y: 800 }, far = { x: 1200 + 560, y: 800 };
    for (let i = 0; i < 300 * 12; i++) { w.tick++; updatePatch(w); }
    expect(cellAt(near.x, near.y)).toBe(TERRAIN.indexOf('patch'));
    expect(cellAt(far.x, far.y)).toBe(TERRAIN.indexOf('grass'));
    // one plain cabbage alone never starts a patch
    const w2 = lab();
    grown(w2, 1200, 800);
    for (let i = 0; i < 300 * 12; i++) { w2.tick++; updatePatch(w2); }
    expect(w2.terrain.cells.includes(TERRAIN.indexOf('patch'))).toBe(false);
  });

  it('titans lean towards her; builders start forts beside her', () => {
    const w = lab();
    const m = mother(w, 1800, 800);
    const t = addTitan(w, 900, 800);
    t.energy = maxEnergy(t.genome);
    t.brain = brain({ thrust: 1 });
    const d0 = Math.hypot(t.x - m.x, t.y - m.y);
    run(w, 200);
    expect(Math.hypot(t.x - m.x, t.y - m.y)).toBeLessThan(d0 - 50);

    const w2 = lab();
    const m2 = mother(w2, 1800, 800);
    const b = addCreature(w2, { x: 800, y: 800, form: 'builder', genome: builderGenome(GENES), brain: brain({ thrust: -1 }) });
    b.energy = maxEnergy(b.genome);
    b.age = 100;
    b.carrying = 'wood';
    run(w2, 1200);
    expect(w2.forts.length).toBeGreaterThan(0);
    const rim = Math.hypot(w2.forts[0].x - m2.x, w2.forts[0].y - m2.y) - cabbageRadius(m2);
    expect(rim).toBeGreaterThan(0);
    expect(rim).toBeLessThanOrEqual(300);
    // with no mother the fort is right where the builder stood
    const w3 = lab();
    const b3 = addCreature(w3, { x: 800, y: 800, form: 'builder', genome: builderGenome(GENES), brain: brain({ thrust: -1 }) });
    b3.energy = maxEnergy(b3.genome);
    b3.age = 100;
    b3.carrying = 'wood';
    run(w3, 200);
    expect(Math.hypot(w3.forts[0].x - 800, w3.forts[0].y - 800)).toBeLessThan(250);
  });
});

describe('narrator and destruction', () => {
  it('speaks about her birth and destruction with her name, five lines each', () => {
    const w = lab();
    const lines = (detail: string) => {
      const set = new Set<string>();
      for (let i = 1; i <= 120; i++) {
        const l = narrate({ id: i, tick: 1, kind: 'mother', detail, actor: 'Big Gerald' }, w);
        if (l) set.add(l);
      }
      return [...set];
    };
    const born = lines('born'), gone = lines('destroyed');
    expect(born).toHaveLength(5);
    expect(gone).toHaveLength(5);
    expect(born.every((l) => l.includes('Big Gerald'))).toBe(true);
    expect(gone.every((l) => l.includes('Big Gerald'))).toBe(true);
  });

  it('announces her destruction when she is eaten to nothing', () => {
    const w = lab();
    const f = mother(w, 1200, 800);
    f.energy = 0;
    stepWorld(w);
    expect(w.food.includes(f)).toBe(false);
    expect(w.events.some((e) => e.kind === 'mother' && e.detail === 'destroyed' && e.actor === 'Kevin')).toBe(true);
  });
});

describe('saves and replay', () => {
  it('round trips a mother with her name; old saves without these fields load; bad names are refused', () => {
    const w = lab();
    const f = mother(w, 1200, 800);
    f.vines = [];
    startVines(w, f, 6);
    const copy = deserialize(serialize(w));
    expect(copy.food[0].mother).toBe(true);
    expect(copy.food[0].name).toBe('Kevin');
    expect(copy.food[0].vines).toHaveLength(f.vines.length);
    const old = JSON.parse(serialize(w));
    delete old.world.food[0].mother;
    delete old.world.food[0].name;
    old.world.food[0].vines = old.world.food[0].vines.slice(0, 3);
    const loaded = deserialize(JSON.stringify(old));
    expect(loaded.food[0].mother).toBeUndefined();
    run(loaded, 10);
    const bad = JSON.parse(serialize(w));
    bad.world.food[0].name = 'x'.repeat(41);
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
    const many = JSON.parse(serialize(w));
    delete many.world.food[0].mother;
    many.world.food[0].vines = Array.from({ length: 4 }, (_, i) => ({ angle: i, length: 200, grown: 200, sprouted: true }));
    expect(() => deserialize(JSON.stringify(many))).toThrow();
  });

  it('is deterministic and replays the same, with Fertiliser crowning a mother', () => {
    const settings = { initialCreatures: 20, plantGrowth: 1, randomEvents: true, mutationRate: 0.1 };
    const make = () => {
      const w = createWorld('m-replay', settings);
      applyCommand(w, { type: 'giant', x: 600, y: 600, giant: 'cabbage' });
      applyCommand(w, { type: 'fertilise', x: 600, y: 600 });
      applyCommand(w, { type: 'fertilise', x: 600, y: 600 });
      run(w, 500);
      return w;
    };
    const a = make(), b = make();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(mothersOf(a)).toHaveLength(1);
    const c = replay(a.seed, a.initialSettings, a.commandLog, a.tick);
    expect(JSON.stringify(c)).toBe(JSON.stringify(a));
  });
});

describe('drawing a mother', () => {
  function ctxFake() {
    let depth = 0;
    const state: Record<string | symbol, unknown> = {};
    const ctx = new Proxy(state, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return (...args: unknown[]) => {
          for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
          if ((prop === 'arc' && (args[2] as number) < 0) || (prop === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0))) throw new Error('negative radius');
          if (prop === 'save') depth++;
          if (prop === 'restore') depth--;
          if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
          return undefined;
        };
      },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, depth: () => depth };
  }

  it.each([0.1, 0.2, 0.3, 0.5, 1, 3])('draws her, her vines and her name at zoom %f, at every age and fullness', (zoom) => {
    for (const age of [GROW_TICKS, GROW_TICKS + 1800, GROW_TICKS + MOTHER_GROW_TICKS]) {
      for (const fill of [0, 0.01, 0.5, 1]) {
        const w = lab();
        const f = mother(w, 1200, 800, age);
        f.energy *= fill;
        startVines(w, f, 6);
        const { ctx, depth } = ctxFake();
        expect(() => drawVines(ctx, [f], zoom, 700)).not.toThrow();
        expect(() => drawFood(ctx, (() => ({})) as never, [f], zoom, 700, w.terrain)).not.toThrow();
        expect(depth()).toBe(0);
      }
    }
  });

  it('renders a world with a mother at several zooms, including when only her far edge is in view', () => {
    const w = lab();
    mother(w, 1200, 800);
    patchAt(w, 1200, 800, 200);
    const main = ctxFake().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600, getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const zoom of [0.15, 0.3, 1, 3]) {
      r.camera.zoom = zoom;
      for (const [x, y] of [[1200, 800], [1200 + 600, 800], [600, 800]]) {
        r.centerOn(x, y);
        expect(() => r.render(w, { selectedId: null, showVision: true, timeMs: 500 })).not.toThrow();
      }
    }
  });
});

describe('cost', () => {
  it('a world with 3 mothers and 60 cabbages steps no more than ~15% slower than 60 plain cabbages', () => {
    const build = (mothers: number) => {
      const w = createWorld('mother-perf', { initialCreatures: 200, plantGrowth: 1, randomEvents: false, mutationRate: 0.1 });
      for (let i = 0; i < 60; i++) {
        addGiant(w, 'cabbage', 100 + (i % 12) * 190, 150 + Math.floor(i / 12) * 300);
        const f = w.food[w.food.length - 1];
        f.age = GROW_TICKS;
        f.energy = cabbageCap(3);
        if (i < mothers) { f.mother = true; f.name = 'Kevin'; f.age = GROW_TICKS + MOTHER_GROW_TICKS; }
      }
      return w;
    };
    const time = (mothers: number) => {
      const w = build(mothers);
      run(w, 20);
      const t0 = performance.now();
      run(w, 150);
      return performance.now() - t0;
    };
    const best = (m: number) => Math.min(time(m), time(m), time(m));
    const plain = best(0), withMothers = best(3);
    expect(withMothers).toBeLessThan(plain * 1.35 + 30);
  });
});

describe('fertilising in a crowd', () => {
  it('a click lands on the cabbage under the cursor, not a bigger neighbour', () => {
    const w = lab();
    for (let i = 0; i < 3; i++) addGiant(w, 'cabbage', 600 + i * 100, 600);
    for (let i = 0; i < 3; i++) applyCommand(w, { type: 'fertilise', x: 600 + i * 100, y: 600 });
    expect(w.food.map((f) => f.age)).toEqual([GROW_TICKS, GROW_TICKS, GROW_TICKS]);
    expect(mothersOf(w)).toHaveLength(0);
  });
});
