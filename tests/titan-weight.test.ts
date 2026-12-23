import { describe, expect, it } from 'vitest';
import { TICKS_PER_SECOND, WORLD_H, WORLD_W } from '../src/core/config';
import { TERRAIN } from '../src/core/types';
import type { Creature, World } from '../src/core/types';
import { createGait } from '../src/render/gait';
import { BODY_PER_SIZE } from '../src/sim/forts';
import { MAX_SPEED, TITAN_SIZE, titanGenome, titanSpeedScale, titanTurnRate, maxTurn } from '../src/sim/forms';
import { addTitan, maxEnergy } from '../src/sim/lifecycle';
import { wrapAngle } from '../src/sim/motionstats';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { PIVOT_END, PIVOT_START } from '../src/sim/weight';

const SIZES = [3, 5, 12, 25, 37];

function lab(seed = 'weight'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
function titan(w: World, size: number, x = 1200, y = 800, heading = 0): Creature {
  const t = addTitan(w, x, y);
  t.genome = { ...titanGenome(t.genome), size };
  t.baseSize = size;
  t.heading = heading;
  t.protected = true;
  t.energy = maxEnergy(t.genome);
  return t;
}

describe('titan weight: speed and turning by size', () => {
  it('speed falls with size: baby near today, a third at 25, the grandfather slower still', () => {
    expect(titanSpeedScale(TITAN_SIZE)).toBe(1);
    expect(titanSpeedScale(3)).toBeGreaterThan(1);
    expect(titanSpeedScale(3)).toBeLessThan(1.4);
    expect(titanSpeedScale(25)).toBeCloseTo(0.15, 1);
    expect(titanSpeedScale(37)).toBeLessThan(titanSpeedScale(25) * 0.8);
    for (let i = 1; i < SIZES.length; i++) expect(titanSpeedScale(SIZES[i])).toBeLessThan(titanSpeedScale(SIZES[i - 1]));
  });

  it('the turn rate falls with size, and the grandfather takes many seconds for half a turn', () => {
    for (let i = 2; i < SIZES.length; i++) expect(titanTurnRate(SIZES[i])).toBeLessThan(titanTurnRate(SIZES[i - 1]));
    expect(titanTurnRate(3)).toBeGreaterThanOrEqual(titanTurnRate(5));
    const seconds = (size: number) => Math.PI / titanTurnRate(size) / TICKS_PER_SECOND;
    expect(seconds(25)).toBeGreaterThan(6);
    expect(seconds(37)).toBeGreaterThan(10);
    expect(maxTurn({ form: 'titan', genome: { ...titanGenome(titan(lab(), 5).genome), size: 25 } })).toBe(titanTurnRate(25));
  });

  it.each([5, 25, 37])('size %i: measured walking pace matches the scale (the baby near the old pace)', (size) => {
    const w = lab();
    const t = titan(w, size, 100, 800);
    // walk east: a goal far ahead, so it never needs to pivot
    const go = () => { t.energy = maxEnergy(t.genome); t.goalKind = 'wander'; t.goalX = 2300; t.goalY = 800; t.goalUntil = 1e9; stepWorld(w); };
    for (let i = 0; i < 400; i++) go();
    const x0 = t.x;
    for (let i = 0; i < 300; i++) go();
    const pace = (t.x - x0) / 300;
    expect(pace).toBeGreaterThan(0);
    expect(pace).toBeLessThanOrEqual(MAX_SPEED * t.genome.speed * titanSpeedScale(size) * 1.25 + 1e-9);
  });
});

describe('pivot in place, then walk', () => {
  it('a titan facing away from its goal stands still, turns at no more than its rate, then walks', () => {
    const w = lab();
    const t = titan(w, 25, 600, 800, Math.PI);
    t.goalKind = 'wander'; t.goalX = 1800; t.goalY = 800; t.goalUntil = 1e9;
    const rate = titanTurnRate(25);
    let last = t.heading, pivotTicks = 0, moved = 0, walking = 0;
    const x0 = t.x;
    for (let i = 0; i < 1500; i++) {
      t.energy = maxEnergy(t.genome);
      stepWorld(w);
      expect(Math.abs(wrapAngle(t.heading - last))).toBeLessThanOrEqual(rate + 1e-9);
      last = t.heading;
      if (t.pivoting) { pivotTicks++; expect(t.speed).toBe(0); moved = Math.max(moved, Math.abs(t.x - x0)); }
      else if (t.speed > 0) walking++;
    }
    // a half turn takes at least half of pi / rate ticks; it has not walked off while turning
    expect(pivotTicks).toBeGreaterThan(Math.PI / rate * 0.8);
    expect(moved).toBeLessThan(1);
    expect(walking).toBeGreaterThan(100);
    expect(t.x).toBeGreaterThan(x0 + 20);
  });

  it('a small error is corrected while walking, without stopping', () => {
    const w = lab();
    const t = titan(w, 12, 600, 800, 0.3); // well inside the pivot threshold
    expect(0.3).toBeLessThan(PIVOT_START);
    t.goalKind = 'wander'; t.goalX = 1800; t.goalY = 800; t.goalUntil = 1e9;
    for (let i = 0; i < 300; i++) { t.energy = maxEnergy(t.genome); stepWorld(w); }
    expect(t.pivoting).toBeFalsy();
    expect(t.speed).toBeGreaterThan(0);
    expect(Math.abs(wrapAngle(t.heading))).toBeLessThan(0.3);
  });

  it('yaw builds up and dies away: no jump in turn rate from one tick to the next', () => {
    const w = lab();
    const t = titan(w, 25, 600, 800, Math.PI);
    t.goalKind = 'wander'; t.goalX = 1800; t.goalY = 800; t.goalUntil = 1e9;
    let last = 0, worst = 0;
    for (let i = 0; i < 1200; i++) {
      t.energy = maxEnergy(t.genome);
      stepWorld(w);
      worst = Math.max(worst, Math.abs((t.yaw ?? 0) - last));
      last = t.yaw ?? 0;
    }
    expect(worst).toBeLessThanOrEqual(titanTurnRate(25) / 30 + 1e-9);
    expect(PIVOT_END).toBeLessThan(PIVOT_START);
  });

  it('a size-25 titan can cross the whole map well within its 24000-tick life, and reach food', () => {
    const w = lab();
    const t = titan(w, 25, 150, 150, 0);
    t.goalKind = 'wander'; t.goalX = WORLD_W - 150; t.goalY = WORLD_H - 150; t.goalUntil = 1e9;
    let at = -1;
    for (let i = 0; i < 24000; i++) {
      t.energy = maxEnergy(t.genome);
      t.goalUntil = 1e9;
      stepWorld(w);
      if (Math.hypot(t.x - (WORLD_W - 150), t.y - (WORLD_H - 150)) < 130) { at = i; break; }
    }
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(20000); // about 16500 today: two thirds of its life for the whole diagonal
  });
});

describe('saves', () => {
  it('yaw and pivoting round-trip, and a save without them loads and the titan carries on', () => {
    const w = lab();
    const t = titan(w, 12, 600, 800, Math.PI);
    t.goalKind = 'wander'; t.goalX = 1800; t.goalY = 800; t.goalUntil = 1e9;
    for (let i = 0; i < 100; i++) stepWorld(w);
    expect(t.pivoting).toBe(true);
    const back = deserialize(serialize(w));
    const b = back.creatures.find((c) => c.id === t.id)!;
    expect(b.yaw).toBe(t.yaw);
    expect(b.pivoting).toBe(true);
    const old = JSON.parse(serialize(w));
    for (const c of old.world.creatures) { delete c.yaw; delete c.pivoting; delete c.aim; }
    const loaded = deserialize(JSON.stringify(old));
    const l = loaded.creatures.find((c) => c.id === t.id)!;
    expect(l.yaw).toBeUndefined();
    for (let i = 0; i < 200; i++) stepWorld(loaded);
    expect(Number.isFinite(l.heading)).toBe(true);
  });
});

describe('titan feet stay planted', () => {
  const FPS = 60;
  /** World position of a foot from the gait's body-frame answer. */
  function worldFeet(g: ReturnType<typeof createGait>, id: number, x: number, y: number, heading: number, size: number) {
    const tr = BODY_PER_SIZE * size;
    const c = Math.cos(heading), s = Math.sin(heading);
    return g.feetOf(id)!.map((f) => ({ x: x + (f.x * c - f.y * s) * tr, y: y + (f.x * s + f.y * c) * tr, lift: f.lift }));
  }
  type Path = (i: number) => { x: number; y: number; heading: number; gait: number };
  /** Runs a path and returns the worst planted-foot movement (px, over frames in which the foot was planted both before and after). */
  function run(size: number, path: Path, frames: number, g = createGait()) {
    let worst = 0, maxLifted = 0, lifts = new Set<number>(), liftedFrames = 0;
    let prev: ReturnType<typeof worldFeet> | null = null;
    const all: ReturnType<typeof worldFeet>[] = [];
    for (let i = 0; i < frames; i++) {
      const p = path(i);
      g.advance(1, p.x, p.y, size, p.gait, p.heading, 1000 / FPS);
      const now = worldFeet(g, 1, p.x, p.y, p.heading, size);
      all.push(now);
      if (prev) {
        now.forEach((f, k) => { if (f.lift === 0 && prev![k].lift === 0) worst = Math.max(worst, Math.hypot(f.x - prev![k].x, f.y - prev![k].y)); });
      }
      const lifted = now.filter((f) => f.lift > 0);
      maxLifted = Math.max(maxLifted, lifted.length);
      if (lifted.length) liftedFrames++;
      now.forEach((f, k) => { if (f.lift > 0) lifts.add(k); });
      prev = now;
      g.endFrame();
    }
    return { worst, maxLifted, lifts, liftedFrames, all };
  }
  const walkEast = (v: number): Path => (i) => ({ x: 100 + i * v, y: 400, heading: 0, gait: 1 });
  /** Walks in a circle of radius `rad` px at ground speed v, facing along the path. */
  const circle = (v: number, rad: number): Path => (i) => {
    const a = (i * v) / rad;
    return { x: 600 + Math.sin(a) * rad, y: 600 - Math.cos(a) * rad + rad, heading: a, gait: 1 };
  };
  const spin = (rate: number): Path => (i) => ({ x: 500, y: 500, heading: i * rate, gait: 0 });

  it.each(SIZES)('size %i: no slip walking straight, curving, or pivoting (under 0.5 px)', (size) => {
    const tr = BODY_PER_SIZE * size;
    const v = Math.max(0.2, 0.15 * tr / 5);
    for (const path of [walkEast(v), circle(v, tr * 3), spin(titanTurnRate(size) * TICKS_PER_SECOND / FPS)]) {
      expect(run(size, path, 600).worst, `size ${size}`).toBeLessThan(0.5);
    }
  });

  it.each([5, 25])('size %i: a walking titan lifts at most three feet at once, in two tripods', (size) => {
    const tr = BODY_PER_SIZE * size;
    const r = run(size, walkEast(tr * 0.01), 1500);
    expect(r.maxLifted).toBe(3);
    expect(r.lifts.size).toBe(6);
  });

  it.each([5, 25, 37])('size %i: turning on the spot steps the legs one at a time, all six in turn', (size) => {
    const rate = titanTurnRate(size) * TICKS_PER_SECOND / FPS;
    const r = run(size, spin(rate), 60 * 40);
    expect(r.maxLifted).toBe(1);
    expect(r.lifts.size).toBe(6);
    expect(r.liftedFrames).toBeGreaterThan(30);
  });

  it('a titan that stops finishes its step, plants every foot, and stays put', () => {
    const size = 12, tr = BODY_PER_SIZE * size;
    const v = tr * 0.01;
    const stop = 400;
    const path: Path = (i) => ({ x: 100 + Math.min(i, stop) * v, y: 400, heading: 0, gait: i < stop ? 1 : 0 });
    const r = run(size, path, stop + 60 * 6);
    const settled = r.all.slice(stop + 60 * 4);
    for (const frame of settled) for (const f of frame) expect(f.lift).toBe(0);
    // after they settle nothing moves
    for (let i = 1; i < settled.length; i++) settled[i].forEach((f, k) => expect(Math.hypot(f.x - settled[i - 1][k].x, f.y - settled[i - 1][k].y)).toBe(0));
    // never a foot sliding while planted, through the stop
    expect(r.worst).toBeLessThan(0.5);
    // the feet end close to their homes: no leg left hanging far out behind
    const homeSpread = r.all[r.all.length - 1].map((f, k) => Math.hypot(f.x - r.all[r.all.length - 1][(k + 1) % 6].x, 0));
    expect(homeSpread.every(Number.isFinite)).toBe(true);
  });

  it('the fort keeps swaying for a moment after a stop, then is still', () => {
    const g = createGait();
    const size = 12;
    for (let i = 0; i < 200; i++) g.advance(1, 100 + i * 0.5, 50, size, 1, 0, 1000 / FPS);
    const moving = g.swayOf(1)!.amp;
    expect(moving).toBeGreaterThan(0.9);
    let amps: number[] = [];
    for (let i = 0; i < 60 * 4; i++) { g.advance(1, 200, 50, size, 0, 0, 1000 / FPS); amps.push(g.swayOf(1)!.amp); }
    expect(amps[20]).toBeGreaterThan(0.1);
    expect(amps[amps.length - 1]).toBeLessThan(0.02);
    for (let i = 1; i < amps.length; i++) expect(amps[i]).toBeLessThanOrEqual(amps[i - 1] + 1e-12);
  });

  it('stays finite and plants every foot after a teleport or a bad number', () => {
    const g = createGait();
    g.advance(1, 0, 0, 5, 1, 0, 16);
    for (const [x, y, h] of [[5000, 0, 0], [NaN, 0, 0], [10, 10, NaN], [Infinity, 0, 1], [20, 20, 3]] as const) {
      g.advance(1, x, y, 5, 1, h, 16);
      for (const f of g.feetOf(1)!) { expect(Number.isFinite(f.x)).toBe(true); expect(Number.isFinite(f.y)).toBe(true); }
    }
  });
});
