import { describe, expect, it } from 'vitest';
import { TERRAIN } from '../src/core/types';
import type { Food, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import { GIANT_RADIUS, GROW_TICKS, MOTHER_MAX_SCALE, addFood, addGiant, cabbageRadius, insideCabbage, updateFood } from '../src/sim/food';
import { replay, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { drawCabbages, drawFood, drawVines } from '../src/render/food';

function lab(settings = {}): World {
  const w = createWorld('ground', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0, ...settings });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const cabbage = (w: World, x: number, y: number, age = 0): Food => {
  addGiant(w, 'cabbage', x, y);
  const f = w.food[w.food.length - 1];
  f.age = age;
  return f;
};
const plantsIn = (w: World, c: Food) => w.food.filter((f) => f.kind === 'plant' && !f.giant && Math.hypot(f.x - c.x, f.y - c.y) < cabbageRadius(c));

describe('insideCabbage', () => {
  it('uses the grown radius, with a small margin', () => {
    const w = lab();
    const c = cabbage(w, 1000, 1000, GROW_TICKS); // size 3 -> radius 156
    expect(insideCabbage(w, 1000 + 150, 1000)).toBe(true);
    expect(insideCabbage(w, 1000 + 158, 1000)).toBe(true); // margin
    expect(insideCabbage(w, 1000 + 170, 1000)).toBe(false);
    c.age = 0;
    expect(insideCabbage(w, 1000 + 60, 1000)).toBe(false);
    expect(insideCabbage(w, 1000 + 50, 1000)).toBe(true);
  });
  it('covers a mother', () => {
    const w = lab();
    const c = cabbage(w, 2000, 1200, GROW_TICKS * 20);
    c.mother = true;
    expect(cabbageRadius(c)).toBe(GIANT_RADIUS * MOTHER_MAX_SCALE);
    expect(insideCabbage(w, 2000 + 600, 1200)).toBe(true);
    expect(insideCabbage(w, 2000 + 640, 1200)).toBe(false);
  });
  it('ignores slabs and plants', () => {
    const w = lab();
    addGiant(w, 'slab', 500, 500);
    addFood(w, 'plant', 900, 900, 20, 0);
    expect(insideCabbage(w, 500, 500)).toBe(false);
    expect(insideCabbage(w, 900, 900)).toBe(false);
  });
});

describe('plants and cabbages', () => {
  it('no plant grows inside a big cabbage', () => {
    const w = lab({ plantGrowth: 6 });
    // Cover the middle of the map so most attempts nearby would land inside it.
    const c = cabbage(w, 1000, 800, GROW_TICKS * 30);
    c.mother = true;
    let inside = 0, total = 0;
    for (let i = 0; i < 2000; i++) {
      c.energy = 1e6;
      stepWorld(w);
      for (const f of w.food) if (f.kind === 'plant' && !f.giant) { total++; if (Math.hypot(f.x - c.x, f.y - c.y) < cabbageRadius(c)) inside++; }
    }
    expect(total).toBeGreaterThan(1000);
    expect(inside).toBe(0);
  });
  it('removes ordinary plants under a cabbage within 60 ticks, leaving others', () => {
    const w = lab();
    const c = cabbage(w, 1000, 1000, GROW_TICKS);
    c.energy = 1e5;
    for (let i = 0; i < 20; i++) addFood(w, 'plant', 1000 + i * 5 - 50, 1000, 20, 0);
    addFood(w, 'plant', 1500, 1000, 20, 0);
    addFood(w, 'meat', 1010, 1010, 50, 0);
    addFood(w, 'plant', 1020, 1000, 20, 0.9);
    addGiant(w, 'slab', 1040, 1040);
    run(w, 60);
    expect(plantsIn(w, c).filter((f) => f.toxicity <= 0.25)).toHaveLength(0);
    expect(w.food.some((f) => f.x === 1500 && f.kind === 'plant')).toBe(true);
    expect(w.food.filter((f) => f.kind === 'meat' && !f.giant)).toHaveLength(1);
    expect(w.food.filter((f) => f.toxicity === 0.9)).toHaveLength(1);
    expect(w.food.filter((f) => f.giant === 'slab')).toHaveLength(1);
  });
  it('fertilise clears plants at once', () => {
    const w = lab();
    const c = cabbage(w, 1000, 1000, 0);
    for (let i = 0; i < 10; i++) addFood(w, 'plant', 1000 + i * 12, 1000, 20, 0);
    applyCommand(w, { type: 'fertilise', x: 1000, y: 1000 });
    expect(plantsIn(w, c)).toHaveLength(0);
    expect(w.food.length).toBe(1);
  });
  it('mother promotion clears plants at once', () => {
    const w = lab();
    const c = cabbage(w, 1000, 1000, GROW_TICKS);
    addFood(w, 'plant', 1100, 1000, 20, 0);
    applyCommand(w, { type: 'fertilise', x: 1000, y: 1000 }); // promotes
    expect(c.mother).toBe(true);
    expect(plantsIn(w, c)).toHaveLength(0);
  });
  it('a new baby clears the plants it sits on', () => {
    const w = lab();
    const c = cabbage(w, 1000, 1000, 0);
    addFood(w, 'plant', 1020, 1000, 20, 0);
    addFood(w, 'plant', 1400, 1000, 20, 0);
    run(w, 2);
    expect(plantsIn(w, c)).toHaveLength(0);
    expect(w.food.filter((f) => f.kind === 'plant' && !f.giant)).toHaveLength(1);
  });
  it('is deterministic', () => {
    const make = () => {
      const w = lab({ plantGrowth: 3 });
      cabbage(w, 1000, 800, GROW_TICKS);
      run(w, 300);
      return serialize(w);
    };
    expect(make()).toBe(make());
    expect(typeof replay).toBe('function');
  });
  it('costs little with 60 cabbages and 1500 plants', () => {
    const w = lab();
    for (let i = 0; i < 60; i++) cabbage(w, 200 + (i % 10) * 400, 300 + Math.floor(i / 10) * 400, GROW_TICKS);
    for (let i = 0; i < 1500; i++) addFood(w, 'plant', (i * 97) % 4000, (i * 61) % 2400, 20, 0);
    for (let i = 0; i < 60; i++) updateFood(w);
    const t = performance.now();
    for (let i = 0; i < 300; i++) updateFood(w);
    const ms = (performance.now() - t) / 300;
    console.log(`updateFood avg ${ms.toFixed(3)} ms/tick`);
    expect(ms).toBeLessThan(1);
  });
});

describe('draw order', () => {
  it('draws cabbages after plants and vines', () => {
    const log: string[] = [];
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (t, p) => (p in t ? t[p] : (...a: unknown[]) => {
        log.push(`${String(p)}:${JSON.stringify(a.slice(0, 1))}`);
        if (p === 'createRadialGradient' || p === 'createLinearGradient') return { addColorStop() {} };
        if (p === 'measureText') return { width: 5 };
        return undefined;
      }),
      set: (t, p, v) => { t[p] = v; if (p === 'fillStyle' || p === 'strokeStyle') log.push(`${String(p)}`); return true; },
    }) as unknown as CanvasRenderingContext2D;
    const w = lab();
    const c = cabbage(w, 300, 300, GROW_TICKS);
    c.vines = [{ angle: 0, length: 200, grown: 100, sprouted: false }];
    addFood(w, 'plant', 310, 300, 20, 0);
    let image = -1;
    const sprites = (() => ({ tag: 'sprite' })) as never;
    const marked = new Proxy(ctx, { get: (t, p) => (p === 'drawImage' ? (...a: unknown[]) => { image = log.length; (t as never as Record<string, (...x: unknown[]) => void>).drawImage(...a); } : (t as never)[p]) });
    drawFood(marked, sprites, w.food, 1);
    const afterFood = log.length;
    drawVines(marked, w.food, 1);
    const afterVines = log.length;
    drawCabbages(marked, w.food, 1);
    expect(image).toBeGreaterThanOrEqual(0);
    expect(image).toBeLessThan(afterFood);
    expect(afterVines).toBeGreaterThan(afterFood);
    expect(log.length).toBeGreaterThan(afterVines);
    // drawFood alone leaves the cabbage out.
    const before = log.length;
    drawFood(marked, sprites, [c], 1);
    expect(log.length).toBe(before);
  });
});
