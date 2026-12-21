import { describe, expect, it } from 'vitest';
import { MAX_PUFFS, PUFF_LIFE, SHAKE_LIFE, createStepFx, puffsPerStep, shakeAmplitude, type Stepper } from '../src/render/steps';

const titan = (over: Partial<Stepper> = {}): Stepper =>
  ({ id: 1, x: 100, y: 100, heading: 0, size: 12, phase: 0, gait: 0.5, centre: 0.2, ...over });

/** Runs a titan through frames of increasing phase; returns the effect. */
function walk(fx: ReturnType<typeof createStepFx>, frames: number, over: Partial<Stepper> = {}, zoom = 1, dp = 0.2) {
  for (let i = 0; i < frames; i++) {
    fx.step(titan({ phase: 0.1 + i * dp, ...over }), zoom);
    fx.endFrame();
  }
}

describe('shake amplitude', () => {
  it('is zero for small titans and at most 2.5 px for the biggest', () => {
    expect(shakeAmplitude(5, 0)).toBe(0);
    expect(shakeAmplitude(7.9, 0)).toBe(0);
    expect(shakeAmplitude(25, 0)).toBeCloseTo(2.5);
    expect(shakeAmplitude(40, 0)).toBeLessThanOrEqual(2.5);
  });
  it('grows with size and falls with distance from the centre', () => {
    expect(shakeAmplitude(10, 0)).toBeLessThan(shakeAmplitude(20, 0));
    expect(shakeAmplitude(20, 1)).toBeLessThan(shakeAmplitude(20, 0));
    expect(shakeAmplitude(20, 1)).toBeGreaterThan(0);
  });
});

describe('step effects', () => {
  it('makes dust and a shake each time a tripod plants, and the dust fades', () => {
    const fx = createStepFx(() => false);
    walk(fx, 40);
    expect(fx.puffs.length).toBeGreaterThan(0);
    expect(fx.puffs.every((p) => p.age < PUFF_LIFE)).toBe(true);
    walk(createStepFx(() => false), 1); // no throw
  });
  it('makes 3 to 5 puffs per step', () => {
    for (const size of [3, 8, 12, 25]) {
      expect(puffsPerStep(size)).toBeGreaterThanOrEqual(3);
      expect(puffsPerStep(size)).toBeLessThanOrEqual(5);
    }
    const fx = createStepFx(() => false);
    fx.step(titan({ phase: 0.1 }), 1);
    fx.step(titan({ phase: 3.0 }), 1); // crosses one boundary
    expect(fx.puffs.length).toBe(puffsPerStep(12));
  });
  it('no dust when zoomed far out, off screen, standing still or only starting', () => {
    const out = createStepFx(() => false);
    walk(out, 40, {}, 0.1);
    expect(out.puffs.length).toBe(0);
    const off = createStepFx(() => false);
    walk(off, 40, { centre: null });
    expect(off.puffs.length).toBe(0);
    const still = createStepFx(() => false);
    walk(still, 40, { gait: 0 });
    expect(still.puffs.length).toBe(0);
  });
  it('caps the particles', () => {
    const fx = createStepFx(() => false);
    for (let id = 1; id <= 60; id++) {
      fx.step(titan({ id, phase: 0.1 }), 1);
      fx.step(titan({ id, phase: 3 }), 1);
    }
    expect(fx.puffs.length).toBeLessThanOrEqual(MAX_PUFFS);
  });
  it('shakes only for big titans on screen, then settles within a few frames', () => {
    const fx = createStepFx(() => false);
    fx.step(titan({ size: 25, centre: 0, phase: 0.1 }), 1);
    fx.step(titan({ size: 25, centre: 0, phase: 3 }), 1);
    const m = Math.hypot(fx.shake().x, fx.shake().y);
    expect(m).toBeGreaterThan(0);
    expect(m).toBeLessThanOrEqual(2.5 + 1e-9);
    for (let i = 0; i < SHAKE_LIFE; i++) fx.endFrame();
    expect(fx.shake()).toEqual({ x: 0, y: 0 });
    const small = createStepFx(() => false);
    small.step(titan({ size: 5, phase: 0.1 }), 1);
    small.step(titan({ size: 5, phase: 3 }), 1);
    expect(small.shake()).toEqual({ x: 0, y: 0 });
  });
  it('honours reduced motion: dust but no shake', () => {
    const fx = createStepFx(() => true);
    fx.step(titan({ size: 25, centre: 0, phase: 0.1 }), 1);
    fx.step(titan({ size: 25, centre: 0, phase: 3 }), 1);
    expect(fx.shake()).toEqual({ x: 0, y: 0 });
  });
  it('forgets titans that disappear', () => {
    const fx = createStepFx(() => false);
    fx.step(titan({ id: 7, phase: 0.1 }), 1);
    fx.endFrame();
    fx.endFrame(); // 7 not noted this frame: forgotten
    fx.step(titan({ id: 7, phase: 3 }), 1); // looks like a first sighting, so no step
    expect(fx.puffs.length).toBe(0);
  });
});
