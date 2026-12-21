import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BLOCKS, BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { MARKET_TICKS } from '../src/sim/crew';
import { QUARRY_TICKS, addBlocks, fortBlocks, scarcest } from '../src/sim/forts';
import { builderGenome, magpieGenome } from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { paintTerrain } from '../src/sim/terrain';
import { drawCreature, type Pose } from '../src/render/creature';
import { drawBlockPile, drawFort, drawShelter } from '../src/render/fort';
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
const still = () => brain({ thrust: -1 });
const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};
function lab(): World {
  const w = createWorld('leaf', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const builder = (w: World, x: number, y: number): Creature => {
  const genome = builderGenome(GENES);
  const c = addCreature(w, { x, y, form: 'builder', genome, brain: still() });
  c.energy = maxEnergy(genome);
  c.age = 100;
  return c;
};
const fort = (w: World, x: number, y: number, wood = 0, stone = 0, leaf?: number): Fort => {
  const f: Fort = { id: w.nextId++, x, y, wood, stone, carrierId: null };
  if (leaf !== undefined) f.leaf = leaf;
  w.forts.push(f);
  return f;
};
const patch = (w: World, x: number, y: number, r = 60) => paintTerrain(w.terrain, x, y, r, 'patch');

describe('leaf blocks', () => {
  it('is a third block kind and fortBlocks sums all three', () => {
    expect(BLOCKS).toEqual(['wood', 'stone', 'leaf']);
    expect(fortBlocks({ id: 1, x: 0, y: 0, wood: 2, stone: 3, leaf: 4, carrierId: null })).toBe(9);
    expect(fortBlocks({ id: 1, x: 0, y: 0, wood: 2, stone: 3, carrierId: null })).toBe(5);
  });

  it('a builder on patch ground gathers leaf and delivers it to a fort', () => {
    const w = lab();
    patch(w, 600, 600);
    const f = fort(w, 700, 600);
    builder(w, 600, 600);
    run(w, QUARRY_TICKS * 3 + 200);
    expect(f.leaf ?? 0).toBeGreaterThan(0);
    expect(f.wood + f.stone).toBe(0);
    expect(fortBlocks(f)).toBe(f.leaf);
  });

  it('still gathers wood and stone as before (stone first when it is under half the wood)', () => {
    const w = lab();
    paintTerrain(w.terrain, 600, 600, 60, 'forest');
    paintTerrain(w.terrain, 520, 600, 20, 'rock');
    const f = fort(w, 700, 600, 6, 0);
    builder(w, 600, 600);
    run(w, QUARRY_TICKS * 2 + 200);
    expect(f.stone).toBeGreaterThan(0);
    expect(f.leaf ?? 0).toBe(0);
  });

  it('with wood and leaf nearby it takes the kind the fort has fewest of', () => {
    const w = lab();
    paintTerrain(w.terrain, 600, 600, 60, 'forest');
    patch(w, 520, 600, 40);
    const f = fort(w, 700, 600, 3, 0, 0);
    builder(w, 600, 600);
    run(w, QUARRY_TICKS * 6);
    expect(f.leaf ?? 0).toBeGreaterThan(0);
    expect(f.wood).toBeGreaterThanOrEqual(3);
    const g: Fort = { id: 9, x: 0, y: 0, wood: 2, stone: 2, leaf: 2, carrierId: null };
    expect(scarcest(g, ['wood', 'stone', 'leaf'])).toBe('wood');
    g.wood = 5; g.stone = 4;
    expect(scarcest(g, ['wood', 'stone', 'leaf'])).toBe('leaf');
    expect(scarcest(g, ['wood', 'stone'])).toBe('stone');
    expect(scarcest(g, [])).toBeNull();
  });

  it('the moving market makes leaf on patch ground', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    t.brain = still();
    t.energy = maxEnergy(t.genome);
    const f = fort(w, t.x, t.y, 12, 0);
    f.carrierId = t.id;
    for (let i = 0; i < 2; i++) { const b = builder(w, t.x + i, t.y); b.rideOn = t.id; b.age = 400; }
    patch(w, t.x, t.y, 100);
    run(w, MARKET_TICKS * 5);
    expect(f.leaf ?? 0).toBeGreaterThanOrEqual(2);
    expect(radiusOf(t.genome)).toBeGreaterThan(0);
  });

  it('magpies steal leaf from piles and from forts', () => {
    const w = lab();
    const m = addCreature(w, { x: 500, y: 500, form: 'magpie', genome: magpieGenome(GENES), brain: still() });
    m.energy = maxEnergy(m.genome);
    m.age = 100;
    w.blocks.push({ id: w.nextId++, x: 510, y: 500, kind: 'leaf', count: 1 });
    run(w, 3);
    expect(m.carrying).toBe('leaf');
    const w2 = lab();
    const m2 = addCreature(w2, { x: 500, y: 500, form: 'magpie', genome: magpieGenome(GENES), brain: still() });
    m2.energy = maxEnergy(m2.genome);
    m2.age = 100;
    const f = fort(w2, 520, 500, 1, 1, 6);
    run(w2, 30);
    expect(m2.carrying).toBe('leaf');
    expect(f.leaf).toBe(5);
    addBlocks(f, 'leaf', -1);
    expect(f.leaf).toBe(4);
  });

  it('saves and loads leaf; an old fort without leaf loads as none; old pile kinds stay valid', () => {
    const w = lab();
    fort(w, 600, 600, 4, 2, 7);
    fort(w, 900, 600, 3, 1);
    w.blocks.push({ id: w.nextId++, x: 100, y: 100, kind: 'leaf', count: 2 }, { id: w.nextId++, x: 120, y: 100, kind: 'stone', count: 1 });
    const copy = deserialize(serialize(w));
    expect(copy.forts[0].leaf).toBe(7);
    expect(fortBlocks(copy.forts[0])).toBe(13);
    const old = JSON.parse(serialize(w));
    delete old.world.forts[0].leaf;
    const loaded = deserialize(JSON.stringify(old));
    expect(loaded.forts[0].leaf ?? 0).toBe(0);
    expect(fortBlocks(loaded.forts[0])).toBe(6);
    expect(loaded.blocks.map((b) => b.kind)).toEqual(['leaf', 'stone']);
    const bad = JSON.parse(serialize(w));
    bad.world.blocks[0].kind = 'glass';
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
  });
});

describe('drawing leaf', () => {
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

  it('draws leaf piles of every size', () => {
    for (const count of [1, 3, 12, 40]) {
      const { ctx, depth } = ctxFake();
      expect(() => drawBlockPile(ctx, { id: 1, x: 10, y: 10, kind: 'leaf', count })).not.toThrow();
      expect(depth()).toBe(0);
    }
  });

  it.each([0, 1, 4, 5, 12, 25, 40])('draws a fort of %i blocks with all three kinds', (blocks) => {
    const leaf = Math.floor(blocks / 3), stone = Math.floor(blocks / 3);
    for (const f of [
      { id: 1, x: 1, y: 1, wood: blocks - leaf - stone, stone, leaf, carrierId: null },
      { id: 2, x: 1, y: 1, wood: 0, stone: 0, leaf: blocks, carrierId: null },
      { id: 3, x: 1, y: 1, wood: blocks, stone: 0, carrierId: null },
    ] as Fort[]) {
      const { ctx, depth } = ctxFake();
      expect(() => drawFort(ctx, f, 99)).not.toThrow();
      expect(() => drawShelter(ctx, f, 0.5)).not.toThrow();
      expect(depth()).toBe(0);
    }
  });

  it('draws a builder carrying a leaf, and a world with leaf forts and piles', () => {
    const g = builderGenome(GENES);
    const pose: Pose = { r: 5, heading: 0.7, phase: 1.3, gait: 0.5, mood: 'idle', lod: 2, youth: 0, health: 1, form: 'builder', carrying: 'leaf' };
    for (const lod of [0, 1, 2] as const) expect(() => drawCreature(ctxFake().ctx, g, { ...pose, lod }, {})).not.toThrow();
    const w = lab();
    fort(w, 600, 600, 8, 3, 6);
    w.blocks.push({ id: 7, x: 700, y: 650, kind: 'leaf', count: 3 });
    const main = ctxFake().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600, getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const zoom of [0.2, 0.6, 3]) {
      r.camera.zoom = zoom;
      r.centerOn(620, 620);
      expect(() => r.render(w, { selectedId: null, showVision: true, timeMs: 500 })).not.toThrow();
    }
  });
});
