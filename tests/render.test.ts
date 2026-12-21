import { describe, expect, it } from 'vitest';
import { CELL, COLS, ROWS, WORLD_H, WORLD_W } from '../src/core/config';
import { DEFAULT_SETTINGS, type Creature, type Effect, type Food, type Genome, type Mood, type World } from '../src/core/types';
import {
  MAX_ZOOM, clampCamera, minZoom, panBy, screenToWorld, visibleRect, worldToScreen, zoomAtPoint,
} from '../src/render/camera';
import { bodyRadius, pickCreature } from '../src/render/pick';
import { drawPortrait } from '../src/render/portrait';
import { GROUND_GAP, createRenderer } from '../src/render/renderer';

const view = { w: 800, h: 600 };

describe('camera', () => {
  it('round-trips between screen and world', () => {
    const cam = { x: 700, y: 500, zoom: 1.7 };
    const w = screenToWorld(cam, view, 123, 456);
    const s = worldToScreen(cam, view, w.x, w.y);
    expect(s.x).toBeCloseTo(123);
    expect(s.y).toBeCloseTo(456);
  });

  it('puts the camera position at the canvas centre', () => {
    expect(screenToWorld({ x: 700, y: 500, zoom: 2 }, view, 400, 300)).toEqual({ x: 700, y: 500 });
  });

  it('cannot zoom out past the whole world or in past the maximum', () => {
    expect(minZoom(view)).toBeCloseTo(800 / WORLD_W);
    expect(clampCamera({ x: 0, y: 0, zoom: 0.0001 }, view).zoom).toBeCloseTo(minZoom(view));
    expect(clampCamera({ x: 0, y: 0, zoom: 999 }, view).zoom).toBe(MAX_ZOOM);
  });

  it('keeps the view inside the world', () => {
    const a = clampCamera({ x: -5000, y: -5000, zoom: 1 }, view);
    expect([a.x, a.y]).toEqual([400, 300]);
    const b = clampCamera({ x: 1e9, y: 1e9, zoom: 1 }, view);
    expect([b.x, b.y]).toEqual([WORLD_W - 400, WORLD_H - 300]);
  });

  it('centres an axis on which the whole world already fits', () => {
    const c = clampCamera({ x: 0, y: 0, zoom: minZoom(view) }, view);
    expect(c.x).toBeCloseTo(WORLD_W / 2);
    expect(c.y).toBeCloseTo(WORLD_H / 2);
  });

  it('recovers from non-finite values and a zero-sized canvas', () => {
    const c = clampCamera({ x: NaN, y: Infinity, zoom: NaN }, { w: 0, h: 0 });
    expect([c.x, c.y, c.zoom].every(Number.isFinite)).toBe(true);
    expect(c.zoom).toBeGreaterThan(0);
  });

  it('keeps the world point under the cursor when zooming', () => {
    const cam = { x: 1200, y: 800, zoom: 1 };
    const before = screenToWorld(cam, view, 600, 150);
    const after = screenToWorld(zoomAtPoint(cam, view, 600, 150, 1.5), view, 600, 150);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('drags the world along with the pointer when panning', () => {
    const c = panBy({ x: 1200, y: 800, zoom: 2 }, view, 100, -50);
    expect([c.x, c.y]).toEqual([1150, 825]);
  });

  it('reports the visible world rectangle', () => {
    expect(visibleRect({ x: 1200, y: 800, zoom: 2 }, view)).toEqual({ x0: 1000, y0: 650, x1: 1400, y1: 950 });
  });
});

const genome = (over: Partial<Genome> = {}): Genome => ({
  size: 1, speed: 1, sense: 1, fov: 0.6, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.4, sexuality: 0, choosiness: 0.5, hue: 100, pattern: 0.2, ...over,
});

const creature = (id: number, over: Partial<Creature> = {}): Creature => ({
  id, name: `C${id}`, speciesId: 1, form: 'blob', x: 100, y: 100, heading: 0, speed: 1, energy: 50, health: 1,
  age: 1000, born: 0, generation: 0, parents: [], children: 0, kills: 0, meals: 0,
  genome: genome(), brain: [], hidden: [], inputs: [], outputs: [],
  breedCooldown: 0, attackCooldown: 0, mood: 'idle', protected: false, ...over,
});

describe('picking', () => {
  it('has a body radius of 9 world units per unit of size', () => {
    expect(bodyRadius(genome({ size: 2 }))).toBe(18);
  });
  it('returns the creature under the point, or null', () => {
    const a = creature(1);
    expect(pickCreature([a], 105, 100)).toBe(a);
    expect(pickCreature([a], 130, 100)).toBeNull();
    expect(pickCreature([], 0, 0)).toBeNull();
  });
  it('allows some slop around small bodies', () => {
    const a = creature(1);
    expect(pickCreature([a], 113, 100, 5)).toBe(a);
  });
  it('prefers the creature whose centre is nearer', () => {
    const a = creature(1, { x: 100 });
    const b = creature(2, { x: 110 });
    expect(pickCreature([a, b], 108, 100)).toBe(b);
    expect(pickCreature([a, b], 101, 100)).toBe(a);
  });
});

/** Records calls and rejects arguments a real 2D context would choke on or silently drop. */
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
        const radii = name === 'arc' ? [args[2]] : name === 'ellipse' ? [args[2], args[3]] : [];
        for (const r of radii) if ((r as number) < 0) throw new Error(`${name}: negative radius`);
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

function fakeCanvas() {
  const main = fakeContext();
  const off: ReturnType<typeof fakeContext>[] = [];
  const canvas = {
    width: 0, height: 0, clientWidth: 800, clientHeight: 600,
    getContext: () => main.ctx,
    ownerDocument: {
      createElement: () => {
        const c = fakeContext();
        off.push(c);
        return { width: 0, height: 0, getContext: () => c.ctx };
      },
    },
  };
  return { canvas: canvas as unknown as HTMLCanvasElement, main, off };
}

function world(over: Partial<World> = {}): World {
  return {
    seed: 's', tick: 10, rngState: 1, nextId: 100,
    settings: { ...DEFAULT_SETTINGS }, initialSettings: { ...DEFAULT_SETTINGS },
    terrain: { cols: COLS, rows: ROWS, cells: Array.from({ length: COLS * ROWS }, (_, i) => Math.floor(i / CELL) % 7) },
    creatures: [], food: [], blocks: [], forts: [], scent: new Array(COLS * ROWS).fill(0), calls: [], effects: [], species: [],
    lineage: {}, events: [], stats: [], records: { oldestId: null, deadliestId: null, parentId: null },
    commandLog: [], firsts: [], visitors: { goose: null, souped: [] }, ...over,
  };
}

function busyWorld(): World {
  const moods: Mood[] = ['idle', 'eating', 'attacking', 'hurt', 'love', 'calling', 'sharing'];
  const creatures = moods.map((mood, i) => creature(i + 1, {
    mood, x: 1000 + i * 40, y: 800, age: i * 100, protected: i === 3,
    genome: genome({ diet: i / 6, size: 0.5 + i / 3, pattern: i / 6, thermal: i / 3 - 1,
      toxinResist: i / 6, sense: 0.5 + i / 4, sexuality: i / 6, fov: i === 0 ? 1 : 0.4, speed: 0.5 + i / 3 }),
  }));
  const food: Food[] = [
    { id: 20, kind: 'plant', x: 1000, y: 780, energy: 20, toxicity: 0, age: 0 },
    { id: 21, kind: 'plant', x: 1020, y: 780, energy: 20, toxicity: 0.9, age: 0 },
    { id: 22, kind: 'meat', x: 1040, y: 780, energy: 40, toxicity: 0, age: 5 },
    { id: 23, kind: 'meat', x: 1060, y: 780, energy: 0, toxicity: 0.5, age: 500 },
  ];
  const kinds: Effect['kind'][] = ['meteor', 'lightning', 'goose', 'soup', 'rain'];
  const effects = kinds.flatMap((kind, i) => [0, 5, 30, 40].map((age): Effect => (
    { kind, x: 1000 + i * 50, y: 850, radius: age === 40 ? 0 : 60, age, duration: age === 40 ? 0 : 30 })));
  const scent = new Array(COLS * ROWS).fill(0);
  scent[20 * COLS + 25] = 1;
  return world({
    creatures, food, effects, scent,
    calls: [{ x: 1000, y: 800, from: 1, age: 0 }, { x: 1000, y: 800, from: 1, age: 999 }],
    records: { oldestId: 1, deadliestId: 2, parentId: 1 },
  });
}

describe('renderer', () => {
  const frame = { selectedId: null, showVision: false, timeMs: 1234 };

  it('draws an empty world', () => {
    const { canvas, main } = fakeCanvas();
    const r = createRenderer(canvas);
    r.render(world(), frame);
    expect(main.calls.drawImage).toBeGreaterThan(0);
    expect(main.depth()).toBe(0);
  });

  it.each([0.01, 1, 4])('draws every kind of thing at zoom %s', (zoom) => {
    const { canvas, main } = fakeCanvas();
    const r = createRenderer(canvas);
    r.camera.zoom = zoom;
    r.centerOn(1100, 820);
    const w = busyWorld();
    for (const timeMs of [0, 500, 99999]) r.render(w, { selectedId: 2, showVision: true, timeMs });
    expect(main.calls.fill).toBeGreaterThan(0);
    expect(main.depth()).toBe(0);
  });

  it('ignores a selection that no longer exists', () => {
    const { canvas } = fakeCanvas();
    createRenderer(canvas).render(world(), { selectedId: 42, showVision: true, timeMs: 0 });
  });

  it('does not mutate the world', () => {
    const { canvas } = fakeCanvas();
    const w = busyWorld();
    const before = JSON.stringify(w);
    createRenderer(canvas).render(w, { selectedId: 1, showVision: true, timeMs: 7 });
    expect(JSON.stringify(w)).toBe(before);
  });

  it('rebuilds terrain only when cells change', () => {
    const { canvas, off } = fakeCanvas();
    const r = createRenderer(canvas);
    const w = world();
    const work = () => off.reduce((n, c) => n + (c.calls.fill ?? 0), 0);
    r.render(w, frame);
    const first = work();
    expect(first).toBeGreaterThan(0);
    r.render(w, frame);
    expect(work()).toBe(first);
    // slow change from the sim (patch spreading): repainted at most once in GROUND_GAP frames
    w.terrain.cells[0] = 5;
    for (let i = 0; i < GROUND_GAP - 2; i++) r.render(w, frame);
    expect(work()).toBe(first);
    for (let i = 0; i < 3; i++) r.render(w, frame);
    const second = work();
    expect(second).toBeGreaterThan(first);
    // a god command repaints at once
    w.terrain.cells[1] = 5;
    w.commandLog.push({ tick: 1, command: { type: 'meteor', x: 1, y: 1, radius: 1 } } as never);
    r.render(w, frame);
    expect(work()).toBeGreaterThan(second);
  });

  it('skips off-screen creatures', () => {
    const paint = (x: number) => {
      const { canvas, main } = fakeCanvas();
      const r = createRenderer(canvas);
      r.camera.zoom = 4;
      r.centerOn(200, 200);
      r.render(world({ creatures: [creature(1, { x, y: 200 })] }), frame);
      return main.calls.arc ?? 0;
    };
    expect(paint(200)).toBeGreaterThan(paint(2000));
  });

  it('stamps small creatures and plants from cached sprites', () => {
    const { canvas, main, off } = fakeCanvas();
    const r = createRenderer(canvas);
    const w = world({
      creatures: Array.from({ length: 100 }, (_, i) => creature(i + 1, { x: 20 * i + 100, y: 800 })),
      food: Array.from({ length: 100 }, (_, i): Food => ({ id: 500 + i, kind: 'plant', x: 20 * i + 100, y: 700, energy: 20, toxicity: 0, age: 0 })),
    });
    r.render(w, frame);
    expect(main.calls.drawImage).toBeGreaterThanOrEqual(201); // ground + one per thing
    const made = off.length;
    expect(made).toBeLessThan(8);
    r.render(w, frame);
    expect(off.length).toBe(made);
  });

  it('picks, pans and zooms through the camera', () => {
    const { canvas } = fakeCanvas();
    const r = createRenderer(canvas);
    r.camera.zoom = 2;
    r.centerOn(1000, 800);
    expect(r.screenToWorld(400, 300)).toEqual({ x: 1000, y: 800 });
    r.pan(20, 0);
    expect(r.camera.x).toBe(990);
    r.zoomAt(400, 300, 100);
    expect(r.camera.zoom).toBe(MAX_ZOOM);
    const w = world({ creatures: [creature(1, { x: 500, y: 500 })] });
    expect(r.creatureAt(w, 500, 500)?.id).toBe(1);
    expect(r.creatureAt(w, 900, 900)).toBeNull();
  });

  it('sizes the backing store to the canvas', () => {
    const { canvas } = fakeCanvas();
    createRenderer(canvas).resize();
    expect([canvas.width, canvas.height]).toEqual([800, 600]);
  });
});

describe('portrait', () => {
  it.each([0, 1])('draws a diet-%s portrait and restores the context', (diet) => {
    const { ctx, calls, depth } = fakeContext();
    drawPortrait(ctx, genome({ diet }), 50, 50, 100);
    expect(calls.fill).toBeGreaterThan(0);
    expect(depth()).toBe(0);
  });
});
