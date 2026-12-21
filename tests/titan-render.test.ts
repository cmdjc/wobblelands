import { describe, expect, it } from 'vitest';
import { TERRAIN } from '../src/core/types';
import type { Fort, Genome } from '../src/core/types';
import { drawCreature, stampCreature, type Pose } from '../src/render/creature';
import { drawCannons, drawFort, drawWalkways } from '../src/render/fort';
import { createRenderer } from '../src/render/renderer';
import { createSpriteCache } from '../src/render/sprites';
import { fortCapacity } from '../src/sim/crew';
import { addTitan, radiusOf } from '../src/sim/lifecycle';
import { createWorld, stepWorld } from '../src/sim/sim';
import { FOOTPRINT_FULL, carriedScale } from '../src/sim/titanbody';
import { BODY_PER_SIZE } from '../src/sim/forts';

function ctxFake() {
  const state: Record<string | symbol, unknown> = {};
  let depth = 0;
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
        if (prop === 'arc' && (args[2] as number) < 0) throw new Error('negative radius');
        if (prop === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0)) throw new Error('negative radius');
        if (prop === 'save') depth++;
        if (prop === 'restore') depth--;
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
        return undefined;
      };
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, depth: () => depth };
}

const titanGenome = (size: number): Genome => {
  const w = createWorld('tr', { initialCreatures: 0, plantGrowth: 0, randomEvents: false });
  return { ...addTitan(w, 100, 100).genome, size };
};
const pose = (size: number, lod: 0 | 1 | 2, heading: number, phase: number): Pose => ({
  r: BODY_PER_SIZE * size, heading, phase, gait: 0.8, mood: 'idle', lod, youth: 0, health: 1, form: 'titan', seed: 3, hunger: 0.7,
});

describe('titan drawing', () => {
  it.each([3, 5, 12, 25])('size %i draws at every detail level, heading and gait phase', (size) => {
    const g = titanGenome(size);
    const sprites = createSpriteCache({ createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) } as unknown as Document);
    for (const lod of [0, 1, 2] as const) {
      for (const heading of [0, 1.2, Math.PI / 2, -2.5]) {
        for (let phase = 0; phase < 14; phase += 1.3) {
          const { ctx, depth } = ctxFake();
          const p = pose(size, lod, heading, phase);
          if (lod === 2) expect(() => drawCreature(ctx, g, p, {})).not.toThrow();
          else expect(() => stampCreature(ctx, sprites, g, p, {})).not.toThrow();
          expect(depth()).toBe(0);
        }
      }
    }
  });
});

describe('carried fort drawing', () => {
  it.each([3, 5, 14, 25])('size %i: fort, walkways and 0/1/12 cannons draw cleanly', (size) => {
    const tr = BODY_PER_SIZE * size;
    const cap = fortCapacity(size);
    for (const blocks of [0, 8, 12, 25, 40, cap]) {
      const f: Fort = { id: 1, x: 0, y: 0, wood: Math.ceil(blocks / 2), stone: Math.floor(blocks / 2), carrierId: 5, shots: [100, 99, 0] };
      for (const heading of [0, 1, -2]) {
        for (const n of [0, 1, 12]) {
          const { ctx, depth } = ctxFake();
          expect(() => {
            ctx.save();
            ctx.rotate(heading);
            drawWalkways(ctx, blocks, cap, tr);
            ctx.restore();
            drawFort(ctx, f, 500, { scale: carriedScale(tr), cap: cap * FOOTPRINT_FULL, capacity: cap, at: { x: 5, y: 5 }, heading });
            drawCannons(ctx, f, 5, 5, tr, n, 101, heading);
          }).not.toThrow();
          expect(depth()).toBe(0);
        }
      }
    }
  });
});

describe('renderer with walking titans', () => {
  it('lets big titans walk for many frames, makes dust, never throws', () => {
    const w = createWorld('walk', { initialCreatures: 0, plantGrowth: 0, randomEvents: false });
    w.terrain.cells.fill(TERRAIN.indexOf('grass'));
    const t = addTitan(w, 800, 800);
    t.genome.size = 20;
    const t2 = addTitan(w, 900, 800);
    t2.genome.size = 3;
    t.speed = 0.6;
    t2.speed = 0.6;
    const main = ctxFake().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600, getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    r.camera.zoom = 1;
    r.centerOn(850, 800);
    for (let i = 0; i < 90; i++) {
      t.speed = 0.6;
      expect(() => r.render(w, { selectedId: null, showVision: false, timeMs: i * 16.7 })).not.toThrow();
    }
    stepWorld(w);
    expect(radiusOf(t.genome)).toBe(BODY_PER_SIZE * 20); // the sim radius is unchanged
  });
});
