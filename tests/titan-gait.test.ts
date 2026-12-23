import { describe, expect, it } from 'vitest';
import { TICKS_PER_SECOND } from '../src/core/config';
import { createGait, MAX_STEP_PX } from '../src/render/gait';
import { createStepFx } from '../src/render/steps';
import { BODY_PER_SIZE } from '../src/sim/forts';
import { MAX_SPEED, titanSpeedScale } from '../src/sim/forms';
import { legFoot, stepIndex, strideRadii } from '../src/sim/titanbody';

const SIZES = [3, 5, 12, 25, 37];
/** Titan speed in px per tick at full throttle for a typical genome speed, scaled. */
const cruise = (size: number, k = 1) => MAX_SPEED * 0.8 * titanSpeedScale(size) * k;
const FPS = 60;

/** Walks a titan east at `v` px/tick for `secs` seconds of wall time at 1x; returns frames of body x and drawn phase. */
function walk(size: number, v: number, secs = 6) {
  const g = createGait();
  const gait = Math.min(1, v);
  const perFrame = (v * TICKS_PER_SECOND) / FPS;
  const frames: { x: number; phase: number }[] = [];
  for (let i = 0; i <= secs * FPS; i++) {
    const x = 100 + i * perFrame;
    frames.push({ x, phase: g.advance(1, x, 50, size, gait) });
    g.endFrame();
  }
  return { frames, gait, perFrame };
}

/** Median of |foot world speed| / body speed over frames where the foot is planted (lift 0, in the stance half). */
function slip(size: number, v: number): number {
  const { frames, gait, perFrame } = walk(size, v);
  const tr = BODY_PER_SIZE * size;
  const out: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    for (let leg = 0; leg < 6; leg++) {
      const a = legFoot(leg, size, frames[i - 1].phase, gait), b = legFoot(leg, size, frames[i].phase, gait);
      if (a.lift > 0 || b.lift > 0) continue;
      const world = (b.x - a.x) * tr + perFrame; // foot moves with the body plus its own sweep (heading 0)
      out.push(Math.abs(world) / perFrame);
    }
  }
  out.sort((p, q) => p - q);
  return out[Math.floor(out.length / 2)];
}

describe('titan gait follows the ground', () => {
  it.each(SIZES)('size %i: planted feet slip under 10%% at cruising and half speed', (size) => {
    for (const v of [cruise(size), cruise(size) / 2]) {
      expect(slip(size, v), `size ${size} v ${v}`).toBeLessThan(0.1);
    }
  });

  it('phase advance is proportional to distance and independent of frame rate', () => {
    const a = createGait(), b = createGait();
    const p0 = a.advance(1, 0, 0, 5, 1);
    b.advance(1, 0, 0, 5, 1);
    // 10 px in one frame vs 10 frames of 1 px
    const one = a.advance(1, 10, 0, 5, 1) - p0;
    let last = p0;
    for (let i = 1; i <= 10; i++) last = b.advance(1, i, 0, 5, 1);
    expect(last - p0).toBeCloseTo(one, 9);
    const c = createGait();
    c.advance(1, 0, 0, 5, 1);
    expect(c.advance(1, 20, 0, 5, 1) - p0).toBeCloseTo(2 * one, 9);
  });

  it('zero speed gives zero phase advance, however long it stands', () => {
    const g = createGait();
    const p = g.advance(2, 40, 40, 12, 0);
    for (let i = 0; i < 100; i++) expect(g.advance(2, 40, 40, 12, 0)).toBe(p);
  });

  it('stride length grows with the titan, so big titans step slower per distance', () => {
    const per = (size: number) => strideRadii(size, 1) * BODY_PER_SIZE * size;
    for (let i = 1; i < SIZES.length; i++) expect(per(SIZES[i])).toBeGreaterThan(per(SIZES[i - 1]));
    const cycles = (size: number) => { const g = createGait(); const p = g.advance(1, 0, 0, size, 1); let q = p; for (let i = 1; i <= 10; i++) q = g.advance(1, i * 10, 0, size, 1); return q - p; };
    expect(cycles(25)).toBeLessThan(cycles(5));
    expect(cycles(5)).toBeLessThan(cycles(3));
  });

  it('keeps per-titan state: two titans do not share a phase', () => {
    const g = createGait();
    g.advance(1, 0, 0, 5, 1); g.advance(2, 0, 0, 5, 1);
    const p1 = g.advance(1, 30, 0, 5, 1);
    const p2 = g.advance(2, 0, 0, 5, 1);
    expect(p1).not.toBe(p2);
  });

  it('dust fires once per landing while walking', () => {
    const size = 12, v = cruise(size);
    const { frames, gait } = walk(size, v, 30);
    const fx = createStepFx(() => true);
    let landings = 0, puffGroups = 0;
    for (let i = 0; i < frames.length; i++) {
      if (i > 0 && stepIndex(frames[i].phase) !== stepIndex(frames[i - 1].phase)) landings++;
      const before = fx.puffs.filter((p) => p.age === 0).length;
      fx.step({ id: 1, x: frames[i].x, y: 50, heading: 0, size, phase: frames[i].phase, gait, centre: 0.2 }, 1);
      fx.endFrame();
      if (fx.puffs.some((p) => p.age === 1) && before === 0) puffGroups++;
    }
    expect(landings).toBeGreaterThan(5);
    expect(puffGroups).toBe(landings);
    // each landing is half a cycle of distance
    const half = 2 * strideRadii(size, Math.min(1, v)) * BODY_PER_SIZE * size;
    const dist = frames[frames.length - 1].x - frames[0].x;
    expect(Math.abs(landings - dist / half)).toBeLessThanOrEqual(1);
  });

  it('is finite for zero, negative, huge and non-finite movement, and teleports do not spin the legs', () => {
    const g = createGait();
    const p = g.advance(1, 0, 0, 5, 1);
    for (const x of [0, -5, 1e9, NaN, Infinity, 3]) expect(Number.isFinite(g.advance(1, x, 0, 5, 1))).toBe(true);
    const h = createGait();
    const q = h.advance(1, 0, 0, 5, 1);
    expect(Math.abs(h.advance(1, 5000, 0, 5, 1) - q)).toBeLessThanOrEqual(MAX_STEP_PX * 2 * Math.PI);
    expect(Number.isFinite(p)).toBe(true);
  });

  it('forgets titans that are not noted in a frame', () => {
    const g = createGait();
    g.advance(1, 0, 0, 5, 1); g.endFrame();
    g.endFrame();
    expect(g.phaseOf(1)).toBeUndefined();
  });
});
