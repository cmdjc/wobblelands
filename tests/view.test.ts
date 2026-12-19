import { describe, expect, it } from 'vitest';
import { busiestSpot } from '../src/app/view';
import { WORLD_H, WORLD_W } from '../src/core/config';

describe('busiestSpot', () => {
  it('lands in the biggest crowd, not the average position', () => {
    const crowd = [{ x: 2000, y: 1300 }, { x: 2040, y: 1320 }, { x: 2020, y: 1340 }];
    const spot = busiestSpot([{ x: 100, y: 100 }, ...crowd]);
    expect(spot.x).toBeCloseTo(2020);
    expect(spot.y).toBeCloseTo(1320);
  });
  it('falls back to the middle of an empty world', () => {
    expect(busiestSpot([])).toEqual({ x: WORLD_W / 2, y: WORLD_H / 2 });
  });
});
