import { describe, expect, it } from 'vitest';
import type { Fort } from '../src/core/types';
import { drawCannons, drawFort, drawLoadBar } from '../src/render/fort';
import { cannonLayout, cannonSpot } from '../src/sim/cannons';
import { fortCapacity } from '../src/sim/crew';
import { BODY_PER_SIZE, fortHalf } from '../src/sim/forts';
import { carriedHalfPx } from '../src/sim/titanbody';

function ctxFake() {
  const state: Record<string | symbol, unknown> = {};
  let depth = 0;
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
        if (prop === 'arc' && (args[2] as number) < 0) throw new Error('negative radius');
        if (prop === 'save') depth++;
        if (prop === 'restore') depth--;
        return undefined;
      };
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, depth: () => depth };
}

const fort = (b: number, shots?: number[]): Fort =>
  ({ id: 1, x: 50, y: 50, wood: Math.ceil(b / 2), stone: Math.floor(b / 2), carrierId: null, shots });

describe('top-down forts', () => {
  it.each([0, 5, 12, 25, 40, 70])('draws a %i-block fort, ground, carried, loading', (b) => {
    for (const look of [{}, { scale: 0.4, cap: 70, at: { x: 0, y: 5 } }, { scale: 3, cap: 40 },
      { scale: 0.5, cap: 35, capacity: 70, heading: 1.2, at: { x: 0, y: 0 } }]) {
      for (const n of [0, 1, 12]) {
        const { ctx, depth } = ctxFake();
        const f = fort(b, [100, 95, 0]);
        expect(() => drawFort(ctx, f, 777, look)).not.toThrow();
        expect(() => drawCannons(ctx, f, 100, 100, 45, n, 101, 0.8)).not.toThrow();
        expect(() => drawLoadBar(ctx, 0, 0, 0.5)).not.toThrow();
        expect(depth()).toBe(0);
      }
    }
  });

  it('grows with blocks', () => {
    expect(fortHalf(0, 40)).toBeLessThan(fortHalf(5, 40));
    expect(fortHalf(5, 40)).toBeLessThan(fortHalf(20, 40));
    expect(fortHalf(20, 40)).toBeLessThan(fortHalf(40, 40));
    expect(fortHalf(400, 40)).toBe(fortHalf(40, 40));
  });

  it.each([1, 5, 14])('every cannon of a size-%i titan sits inside the fort outline, muzzle included', (size) => {
    const tr = BODY_PER_SIZE * size;
    for (const blocks of [8, 40, fortCapacity(size)]) {
      // the fort sits in the middle of the back (the old half-radius offset toward the camera is gone)
      const half = carriedHalfPx(blocks, fortCapacity(size), tr);
      const oy = 0;
      for (let i = 0; i < 12; i++) {
        const l = cannonLayout(i, tr, half);
        for (const [x, y] of [[l.cx, l.cy], [l.mx, l.my]]) {
          expect(Math.abs(x)).toBeLessThanOrEqual(half);
          expect(Math.abs(y - oy)).toBeLessThanOrEqual(half);
        }
        // points outward: the muzzle is farther from the fort centre than the carriage
        expect(Math.hypot(l.mx, l.my - oy)).toBeGreaterThan(Math.hypot(l.cx, l.cy - oy));
        const spot = cannonSpot(i, tr, half);
        expect([spot.dx, spot.dy]).toEqual([l.mx, l.my]);
      }
    }
  });
});
