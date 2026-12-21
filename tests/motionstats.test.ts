import { describe, expect, it } from 'vitest';
import { analyse, circling, headingDeltas, jitter, median, meanTurn, stopGo, wrapAngle, type Sample } from '../src/sim/motionstats';

const walk = (n: number, turn: (i: number) => number, speed = (_: number) => 1): Sample[] => {
  const out: Sample[] = [];
  let x = 0, y = 0, h = 0;
  for (let i = 0; i < n; i++) {
    h += turn(i);
    const v = speed(i);
    x += Math.cos(h) * v;
    y += Math.sin(h) * v;
    out.push({ x, y, heading: h, speed: v });
  }
  return out;
};

describe('motion metrics', () => {
  it('wraps angles to the shortest turn', () => {
    expect(wrapAngle(Math.PI * 2 + 0.1)).toBeCloseTo(0.1);
    expect(wrapAngle(-Math.PI * 2 - 0.1)).toBeCloseTo(-0.1);
    expect(headingDeltas([{ x: 0, y: 0, heading: 3.1, speed: 1 }, { x: 0, y: 0, heading: -3.1, speed: 1 }])[0]).toBeCloseTo(0.083, 2);
  });

  it('a straight walk has no jitter, stop-go or circling', () => {
    const m = analyse(walk(400, () => 0));
    expect(m).toEqual({ jitter: 0, stopGo: 0, circling: 0, meanTurn: 0 });
  });

  it('alternating left and right turns are all jitter', () => {
    expect(jitter(walk(200, (i) => (i % 2 ? 0.1 : -0.1)))).toBeGreaterThan(0.95);
  });

  it('a steady arc is not jitter, and small wobbles are ignored', () => {
    expect(jitter(walk(200, () => 0.05))).toBe(0);
    expect(jitter(walk(200, (i) => (i % 2 ? 0.01 : -0.01)))).toBe(0);
  });

  it('a flip after a long gap is not a twitch', () => {
    expect(jitter(walk(40, (i) => (i === 5 ? 0.3 : i === 20 ? -0.3 : 0)))).toBe(0);
  });

  it('counts stop-go transitions per 100 ticks', () => {
    // 10 ticks moving, 10 still: 1 transition per 10 ticks.
    const s = walk(101, () => 0, (i) => (Math.floor(i / 10) % 2 ? 0 : 1));
    expect(stopGo(s)).toBeCloseTo(10, 0);
    expect(stopGo(walk(200, () => 0, () => 1))).toBe(0);
  });

  it('spinning on the spot scores high; a gentle arc scores low', () => {
    const spin = walk(500, () => 0.3, () => 0);
    expect(circling(spin)).toBeGreaterThan(20);
    const arc = walk(500, () => 0.01);
    expect(circling(arc)).toBeLessThan(1.1);
  });

  it('a tight circle at speed scores far above a straight run', () => {
    expect(circling(walk(500, () => 0.3))).toBeGreaterThan(5);
    expect(circling(walk(500, () => 0))).toBe(0);
  });

  it('mean turn and median behave', () => {
    expect(meanTurn(walk(50, () => -0.04))).toBeCloseTo(0.04);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 10])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});
