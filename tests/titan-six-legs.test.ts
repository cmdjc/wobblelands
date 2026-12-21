import { describe, expect, it } from 'vitest';
import { cannonLayout, cannonSpot } from '../src/sim/cannons';
import { fortCapacity, seat } from '../src/sim/crew';
import { BODY_PER_SIZE } from '../src/sim/forts';
import {
  FACE_START, LEG_COUNT, TAIL_START, TITAN_ASPECT, TITAN_HALF_LEN, TITAN_HALF_WID, bodyHalfWidth, carriedHalfPx, carriedScale,
  legFoot, plantingTripod, stepCrossed, stepIndex, tripodOf, walkways,
} from '../src/sim/titanbody';

const SIZES = [3, 5, 14, 25];
const blocksFor = (size: number) => [0, 12, 40, fortCapacity(size)];

describe('the oval body', () => {
  it('is about 1.5x longer than wide and within 15% of the sim radius', () => {
    expect(TITAN_HALF_LEN / TITAN_HALF_WID).toBeCloseTo(TITAN_ASPECT);
    expect(TITAN_HALF_LEN).toBeLessThanOrEqual(1.15);
    expect(bodyHalfWidth(0)).toBeCloseTo(TITAN_HALF_WID);
    expect(bodyHalfWidth(TITAN_HALF_LEN)).toBe(0);
  });
});

describe('carried fort geometry', () => {
  it.each(SIZES)('size %i: fort and walkways stay clear of the face and the tail root', (size) => {
    const tr = BODY_PER_SIZE * size;
    for (const blocks of blocksFor(size)) {
      const half = carriedHalfPx(blocks, fortCapacity(size), tr);
      // never wider than 45% of the length, nor 85% of the width
      expect(half * 2).toBeLessThanOrEqual(0.45 * 2 * TITAN_HALF_LEN * tr + 1e-9);
      expect(half * 2).toBeLessThanOrEqual(0.85 * 2 * TITAN_HALF_WID * tr + 1e-9);
      expect(half).toBeLessThan(FACE_START * tr);
      expect(-half).toBeGreaterThan(TAIL_START * tr);
      // the whole square lies inside the oval
      for (const [x, y] of [[half, half], [-half, half], [half, -half], [-half, -half]]) {
        expect((x / (TITAN_HALF_LEN * tr)) ** 2 + (y / (TITAN_HALF_WID * tr)) ** 2).toBeLessThan(1);
      }
      const w = walkways(blocks, fortCapacity(size), tr);
      if (blocks < 20) expect(w).toBeNull();
      else {
        expect(w!.head).toBeLessThan(FACE_START * tr);
        expect(w!.tail).toBeGreaterThan(TAIL_START * tr);
        expect(w!.head).toBeGreaterThan(w!.from);
        expect(w!.tail).toBeLessThan(-w!.from);
        // between the eyes, which are at least 0.08 radii off the spine
        expect(w!.half).toBeLessThanOrEqual(0.08 * tr);
      }
    }
  });

  it('walkways grow with the block count; the footprint stops growing at half capacity', () => {
    const size = 14, tr = BODY_PER_SIZE * size, cap = fortCapacity(size);
    expect(walkways(25, cap, tr)!.head).toBeLessThan(walkways(cap, cap, tr)!.head);
    expect(carriedHalfPx(cap / 2, cap, tr)).toBeCloseTo(carriedHalfPx(cap, cap, tr));
    expect(carriedHalfPx(5, cap, tr)).toBeLessThan(carriedHalfPx(cap / 2, cap, tr));
    expect(carriedScale(tr)).toBeGreaterThan(0);
  });
});

describe('riders sit in the middle band of the back', () => {
  const headings = [0, Math.PI / 2, Math.PI, -1, 2.4, 5];
  it.each(SIZES)('size %i: for several headings and ids', (size) => {
    const r = BODY_PER_SIZE * size;
    for (const heading of headings) {
      for (let id = 1; id < 60; id++) {
        const s = seat(id, r, heading);
        // back into the body frame
        const lx = s.dx * Math.cos(heading) + s.dy * Math.sin(heading);
        const ly = -s.dx * Math.sin(heading) + s.dy * Math.cos(heading);
        expect(Math.abs(lx)).toBeLessThanOrEqual(0.45 * TITAN_HALF_LEN * r + 1e-9);
        expect(Math.abs(ly)).toBeLessThanOrEqual(0.6 * TITAN_HALF_WID * r + 1e-9);
        expect(lx).toBeLessThan(FACE_START * r);
        expect(lx).toBeGreaterThan(TAIL_START * r);
        // deterministic
        expect(seat(id, r, heading)).toEqual(s);
      }
    }
  });
  it('a titan facing east and one facing north seat riders on their own middle bands', () => {
    const east = seat(7, 90, 0), north = seat(7, 90, -Math.PI / 2);
    expect(Math.abs(east.dx)).toBeGreaterThan(0.001);
    expect(north.dx).toBeCloseTo(east.dy, 6);
    expect(north.dy).toBeCloseTo(-east.dx, 6);
  });
});

describe('cannons on the rotated fort', () => {
  it.each(SIZES)('size %i: muzzles stay inside the fort outline at any heading', (size) => {
    const tr = BODY_PER_SIZE * size;
    for (const blocks of blocksFor(size)) {
      const half = carriedHalfPx(blocks, fortCapacity(size), tr);
      for (const heading of [0, 0.7, Math.PI / 2, 3, -2]) {
        for (let i = 0; i < 12; i++) {
          const l = cannonLayout(i, tr, half, heading);
          const spot = cannonSpot(i, tr, half, heading);
          expect([spot.dx, spot.dy]).toEqual([l.mx, l.my]);
          for (const [x, y] of [[l.cx, l.cy], [l.mx, l.my]]) {
            const lx = x * Math.cos(heading) + y * Math.sin(heading);
            const ly = -x * Math.sin(heading) + y * Math.cos(heading);
            expect(Math.abs(lx)).toBeLessThanOrEqual(half + 1e-9);
            expect(Math.abs(ly)).toBeLessThanOrEqual(half + 1e-9);
          }
        }
      }
    }
  });
});

describe('six legs, alternating tripod gait', () => {
  it('has three left and three right, in two tripods of three', () => {
    expect(LEG_COUNT).toBe(6);
    const a = [0, 1, 2, 3, 4, 5].filter((l) => tripodOf(l) === 0);
    expect(a).toEqual([0, 3, 4]); // L1, R2, L3
  });
  it('lifts one tripod while the other is planted', () => {
    for (let phase = 0; phase < 20; phase += 0.37) {
      const lifts = [0, 1, 2, 3, 4, 5].map((l) => legFoot(l, 10, phase, 1).lift);
      const a = [0, 3, 4].map((l) => lifts[l]), b = [1, 2, 5].map((l) => lifts[l]);
      expect(a[0]).toBeCloseTo(a[1]); expect(a[1]).toBeCloseTo(a[2]);
      expect(b[0]).toBeCloseTo(b[1]);
      expect(Math.min(a[0], b[0])).toBe(0); // one of them is always on the ground
    }
  });
  it('stands still when the gait is zero', () => {
    for (const l of [0, 1, 2, 3, 4, 5]) expect(legFoot(l, 10, 3, 0).lift).toBe(0);
  });
  it('legs grow with size, clamped', () => {
    const reach = (size: number) => Math.abs(legFoot(1, size, 0, 0).y) - Math.abs(legFoot(1, size, 0, 0).hy);
    expect(reach(25)).toBeGreaterThan(reach(5));
    expect(reach(5)).toBeGreaterThan(reach(1));
    expect(reach(100)).toBeCloseTo(reach(20)); // sqrt(size/5) caps at 2
  });
  it('feet stay in finite places for all legs and sizes', () => {
    for (const size of SIZES) for (let l = 0; l < 6; l++) {
      const f = legFoot(l, size, 12.3, 0.7);
      expect([f.x, f.y, f.hx, f.hy].every(Number.isFinite)).toBe(true);
    }
  });
});

describe('step detection', () => {
  it('detects a boundary crossing and alternates the planting tripod', () => {
    const i0 = stepIndex(0.1);
    expect(stepCrossed(0.1, 0.2)).toBe(false);
    let p = 0.1, crossings = 0, last = i0;
    const planted: number[] = [];
    for (; p < 30; p += 0.2) {
      if (stepCrossed(p, p + 0.2)) { crossings++; planted.push(plantingTripod(stepIndex(p + 0.2))); }
      last = stepIndex(p);
    }
    expect(last).toBeGreaterThan(i0);
    expect(crossings).toBe(stepIndex(30.1) - i0);
    for (let k = 1; k < planted.length; k++) expect(planted[k]).not.toBe(planted[k - 1]);
  });
});
