import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Food, Genome, World } from '../src/core/types';
import { applyCommand, cleanCommand } from '../src/sim/commands';
import {
  CABBAGE_BITE, CABBAGE_ENERGY, CABBAGE_MAX_SCALE, CABBAGE_REGROW, GIANT_RADIUS, GROW_TICKS,
  addGiant, cabbageCap, cabbageRadius, cabbageSize, updateFood,
} from '../src/sim/food';
import { addCreature } from '../src/sim/lifecycle';
import { deserialize, replay, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { narrate } from '../src/flavor/narrator';
import { toolInfo } from '../src/ui/helpers';
import { drawFood } from '../src/render/food';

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
function lab(): World {
  const w = createWorld('cabbage', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const eater = (w: World, x: number, y: number, size = 1) =>
  addCreature(w, { x, y, genome: { ...GENES, size }, brain: brain({ thrust: -1, eat: 1 }) });
const cabbageAt = (w: World, x: number, y: number, age = 0): Food => {
  addGiant(w, 'cabbage', x, y);
  const f = w.food[w.food.length - 1];
  f.age = age;
  return f;
};

describe('cabbage size', () => {
  it('starts at today\'s size, ends at three times as wide, and rises steadily', () => {
    expect(GROW_TICKS).toBe(6 * 300);
    expect(CABBAGE_MAX_SCALE).toBe(3);
    expect(cabbageSize(0)).toBe(1);
    expect(cabbageSize(undefined)).toBe(1);
    expect(cabbageSize(GROW_TICKS)).toBe(3);
    expect(cabbageSize(GROW_TICKS * 10)).toBe(3);
    expect(cabbageSize(GROW_TICKS / 2)).toBeGreaterThan(1);
    expect(cabbageSize(GROW_TICKS / 2)).toBeLessThan(3);
    let last = 0;
    for (let a = 0; a <= GROW_TICKS * 1.2; a += 20) {
      const s = cabbageSize(a);
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
    }
  });

  it('radius and energy cap follow the size; slabs never change', () => {
    const w = lab();
    const young = cabbageAt(w, 100, 100, 0);
    const old = cabbageAt(w, 300, 100, GROW_TICKS);
    expect(cabbageRadius(young)).toBe(GIANT_RADIUS);
    expect(cabbageRadius(old)).toBe(GIANT_RADIUS * 3);
    expect(cabbageCap(1)).toBe(CABBAGE_ENERGY);
    expect(cabbageCap(3)).toBe(CABBAGE_ENERGY * 9);
    addGiant(w, 'slab', 500, 100);
    const slab = w.food[2];
    slab.age = GROW_TICKS;
    expect(cabbageRadius(slab)).toBe(GIANT_RADIUS);
  });
});

describe('growing and eating', () => {
  it('a cabbage ages every tick, even while it is being eaten', () => {
    const w = lab();
    const f = cabbageAt(w, 1000, 800);
    eater(w, 1000, 800);
    run(w, 50);
    expect(f.age).toBe(50);
    expect(f.energy).toBeLessThan(CABBAGE_ENERGY);
  });

  it('a young cabbage behaves exactly as before: regrowth and bite', () => {
    const w = lab();
    const f = cabbageAt(w, 1000, 800);
    f.energy = 100;
    updateFood(w);
    expect(f.energy).toBeCloseTo(100 + CABBAGE_REGROW, 2);
    const w2 = lab();
    const g = cabbageAt(w2, 1000, 800);
    const c = eater(w2, 1000, 800);
    c.energy = 10;
    stepWorld(w2);
    expect(g.energy).toBeCloseTo(CABBAGE_ENERGY - CABBAGE_BITE * c.genome.size + CABBAGE_REGROW, 1);
  });

  it('a big cabbage regrows more slowly and up to a bigger cap', () => {
    const w = lab();
    const f = cabbageAt(w, 1000, 800, GROW_TICKS);
    f.energy = 100;
    // keep the age fixed so we compare one step
    updateFood(w);
    expect(f.energy - 100).toBeCloseTo(CABBAGE_REGROW / 3, 6);
    f.energy = CABBAGE_ENERGY * 9 - 0.1;
    updateFood(w);
    expect(f.energy).toBeCloseTo(CABBAGE_ENERGY * 9, 6);
    updateFood(w);
    expect(f.energy).toBeCloseTo(CABBAGE_ENERGY * 9, 6);
  });

  it('a full cabbage creeps up with its cap as it grows, never beyond it', () => {
    const w = lab();
    const f = cabbageAt(w, 1000, 800, 0);
    for (let i = 0; i < 200; i++) updateFood(w);
    expect(f.energy).toBeGreaterThan(CABBAGE_ENERGY);
    expect(f.energy).toBeLessThanOrEqual(cabbageCap(cabbageSize(f.age)));
  });

  it('bites scale with the size of the cabbage', () => {
    const bite = (age: number) => {
      const w = lab();
      const f = cabbageAt(w, 1000, 800, age);
      f.energy = cabbageCap(cabbageSize(age));
      const c = eater(w, f.x, f.y);
      c.energy = 10;
      const before = f.energy;
      stepWorld(w);
      return before - f.energy;
    };
    // net of the little it regrows in the same tick
    expect(bite(0)).toBeCloseTo(CABBAGE_BITE - CABBAGE_REGROW, 1);
    expect(bite(GROW_TICKS)).toBeCloseTo(CABBAGE_BITE * 3, 0);
  });

  it('reach is measured from the grown edge', () => {
    const w = lab();
    const f = cabbageAt(w, 1000, 800, GROW_TICKS);
    const R = cabbageRadius(f);
    const near = eater(w, 1000 + R + 2, 800);
    near.x = 1000 + R + 2;
    near.energy = 10;
    const far = eater(w, 1000, 800 + R + 60);
    far.energy = 10;
    run(w, 3);
    expect(near.energy).toBeGreaterThan(10);
    expect(far.energy).toBeLessThan(10);
    // the same spot is out of reach of a young cabbage
    const w2 = lab();
    cabbageAt(w2, 1000, 800, 0);
    const c = eater(w2, 1000 + R + 2, 800);
    c.energy = 10;
    run(w2, 3);
    expect(c.energy).toBeLessThan(10);
  });

  it('a creature whose centre is beyond sight still finds a huge cabbage whose edge is in view', () => {
    const w = lab();
    const f = cabbageAt(w, 1000, 800, GROW_TICKS);
    const R = cabbageRadius(f);
    // vision is 120; the centre is 200 away, the edge about 44 away
    const c = addCreature(w, { x: 1000 + 200, y: 800, genome: { ...GENES }, brain: brain({ thrust: -1, eat: 1 }) });
    c.energy = 10;
    expect(R).toBeGreaterThan(150);
    c.heading = Math.PI;
    stepWorld(w);
    expect(c.inputs[5]).toBeGreaterThan(0);
  });
});

describe('fertiliser', () => {
  it('cleans the command', () => {
    expect(cleanCommand({ type: 'fertilise', x: 5, y: 6 })).toEqual({ type: 'fertilise', x: 5, y: 6 });
    expect(cleanCommand({ type: 'fertilise', x: -50, y: 1e9 })).toEqual({ type: 'fertilise', x: 0, y: expect.any(Number) });
    expect(cleanCommand({ type: 'fertilise', x: NaN, y: 1 })).toBeNull();
    expect(cleanCommand({ type: 'fertilise', x: 1 })).toBeNull();
  });

  it('jumps a cabbage to full size and full energy, and is logged and announced', () => {
    const w = lab();
    const f = cabbageAt(w, 1000, 800);
    f.energy = 50;
    applyCommand(w, { type: 'fertilise', x: 1010, y: 810 });
    expect(f.age).toBe(GROW_TICKS);
    expect(f.energy).toBe(cabbageCap(3));
    expect(w.commandLog).toHaveLength(1);
    expect(w.events.filter((e) => e.kind === 'god').map((e) => e.detail)).toEqual(['fertilise']);
    expect(narrate(w.events[w.events.length - 1], w) ?? 'x').toBeTruthy();
  });

  it('picks the cabbage whose grown circle holds the click, nearest first; refuses when none', () => {
    const w = lab();
    const a = cabbageAt(w, 1000, 800);
    const b = cabbageAt(w, 1200, 800);
    applyCommand(w, { type: 'fertilise', x: 1150, y: 800 });
    expect([a.age, b.age]).toEqual([0, GROW_TICKS]);
    expect(w.commandLog).toHaveLength(1);
    applyCommand(w, { type: 'fertilise', x: 100, y: 100 });
    expect(w.commandLog).toHaveLength(1);
  });

  it('ignores slabs', () => {
    const w = lab();
    addGiant(w, 'slab', 1000, 800);
    applyCommand(w, { type: 'fertilise', x: 1000, y: 800 });
    expect(w.commandLog).toHaveLength(0);
    expect(w.food[0].age).toBe(0);
  });

  it('replays to an identical world', () => {
    const w = createWorld('fert', { initialCreatures: 20 });
    applyCommand(w, { type: 'giant', x: 700, y: 500, giant: 'cabbage' });
    run(w, 80);
    applyCommand(w, { type: 'fertilise', x: 705, y: 505 });
    run(w, 120);
    const again = replay(w.seed, w.initialSettings, w.commandLog, w.tick);
    expect(serialize(again)).toBe(serialize(w));
    expect(w.food.find((f) => f.giant === 'cabbage')?.age).toBeGreaterThanOrEqual(GROW_TICKS);
  });
});

describe('saving', () => {
  it('keeps the age of a cabbage', () => {
    const w = lab();
    cabbageAt(w, 1000, 800, 777);
    const copy = deserialize(serialize(w));
    expect(copy.food[0].age).toBe(777);
    expect(cabbageSize(copy.food[0].age)).toBe(cabbageSize(777));
  });

  it('loads an old save whose cabbage has no age field, at starting size', () => {
    const w = lab();
    cabbageAt(w, 1000, 800);
    const json = JSON.parse(serialize(w));
    delete json.world.food[0].age;
    const copy = deserialize(JSON.stringify(json));
    expect(cabbageSize(copy.food[0].age)).toBe(1);
  });
});

describe('drawing and picking', () => {
  const fakeCtx = () => {
    const state: Record<string | symbol, unknown> = {};
    return new Proxy(state, {
      get: (t, k) => (k in t ? t[k] : (k === 'createRadialGradient' || k === 'createLinearGradient'
        ? () => ({ addColorStop: () => {} }) : () => undefined)),
      set: (t, k, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
  };
  const sprites = (() => ({ width: 1, height: 1 })) as never;

  it('draws cabbages of every age and appetite at every zoom without throwing', () => {
    const w = lab();
    for (const age of [0, GROW_TICKS / 4, GROW_TICKS / 2, GROW_TICKS, GROW_TICKS * 2]) {
      for (const left of [1, 0.5, 0.05]) {
        const f = cabbageAt(w, 1000, 800, age);
        f.energy = cabbageCap(cabbageSize(age)) * left;
      }
    }
    for (const zoom of [0.1, 0.3, 0.5, 1, 3]) {
      expect(() => drawFood(fakeCtx(), sprites, w.food, zoom, 1234)).not.toThrow();
    }
  });
});

describe('tool text', () => {
  it('has a Fertiliser tool and the cabbage hint says it grows', () => {
    expect(toolInfo({ type: 'fertiliser' }).label).toBe('Fertiliser');
    expect(toolInfo({ type: 'cabbage' }).hint.toLowerCase()).toContain('grow');
  });
});
