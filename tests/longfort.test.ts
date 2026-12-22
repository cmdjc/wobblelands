import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { drawCannons, drawFort, drawWalkways } from '../src/render/fort';
import { CANNON_COOLDOWN, cannonCount, fortCannonLayout, updateCannons } from '../src/sim/cannons';
import { fortCapacity, seat } from '../src/sim/crew';
import { BODY_PER_SIZE, fortHalf } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addBrute, addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { createWorld, stepWorld } from '../src/sim/sim';
import { deserialize, serialize } from '../src/sim/save';
import {
  FACE_START, LONG_CX, TAIL_START, TITAN_HALF_LEN, WALKWAY_HEAD_R, WALKWAY_TAIL_R, bodyHalfWidth, carriedHalfPx, carriedScale,
  fortOutline, fortRim, fortSeatPoint, fortSway, fortTowerCount, fortTowers, longCannonSlot, longFortDims, longWalkways, rimAt,
} from '../src/sim/titanbody';

const SIZES = [3, 5, 12, 25];
const blocksFor = (cap: number) => {
  const out: number[] = [];
  for (let b = 0; b <= cap; b += Math.max(1, Math.floor(cap / 40))) out.push(b);
  out.push(cap);
  return out;
};
const setup = (size: number) => ({ tr: BODY_PER_SIZE * size, cap: fortCapacity(size) });

describe('long fort outline', () => {
  it.each(SIZES)('size %i: every outline point is inside the oval, clear of the face and the tail root', (size) => {
    const { tr, cap } = setup(size);
    for (const blocks of blocksFor(cap)) {
      const pts = fortOutline(blocks, cap, tr, 64);
      expect(pts).toHaveLength(64);
      for (const [x, y] of pts) {
        const u = x / (TITAN_HALF_LEN * tr);
        expect(Math.abs(y)).toBeLessThanOrEqual(0.72 * bodyHalfWidth(x / tr) * tr + 1e-9);
        expect(u * u).toBeLessThan(1);
        expect(x).toBeLessThanOrEqual((FACE_START - 0.08) * tr + 1e-9);
        expect(x).toBeGreaterThanOrEqual((TAIL_START + 0.1) * tr - 1e-9);
      }
    }
  });

  it('tapers: the fort is narrower near both ends than in the middle', () => {
    const { tr, cap } = setup(12);
    const d = longFortDims(cap, cap, tr);
    const width = (x: number) => {
      const ys = fortOutline(cap, cap, tr, 400).filter(([px]) => Math.abs(px - x) < d.hl * 0.04).map(([, y]) => Math.abs(y));
      return Math.max(...ys);
    };
    const mid = width(d.cx), front = width(d.cx + d.hl * 0.95), back = width(d.cx - d.hl * 0.95);
    expect(front).toBeLessThan(mid * 0.7);
    expect(back).toBeLessThan(mid * 0.7);
  });

  it('a mid-size fort is about as big as the old square (continuity)', () => {
    for (const size of SIZES) {
      const { tr, cap } = setup(size);
      const old = (2 * carriedHalfPx(12, cap, tr)) ** 2;
      const d = longFortDims(12, cap, tr);
      const area = 4 * d.hl * d.hw;
      expect(area).toBeGreaterThan(old * 0.35);
      expect(area).toBeLessThan(old * 2.5);
    }
  });

  it('grows by lengthening first, then stacks taller', () => {
    const { tr, cap } = setup(14);
    const d0 = longFortDims(5, cap, tr), d1 = longFortDims(0.3 * cap, cap, tr), d2 = longFortDims(0.6 * cap, cap, tr), d3 = longFortDims(cap, cap, tr);
    expect(d1.hw).toBeGreaterThan(d0.hw);
    expect(d2.hl).toBeGreaterThan(d1.hl);
    expect(d1.hw).toBeCloseTo(d2.hw, 5); // width stopped at 30%
    expect(d3.hl).toBeCloseTo(d2.hl, 5); // length stopped at 60%
    expect(d3.hl).toBeGreaterThan(d3.hw * 1.2); // long
  });

  it('is cached: the same key gives the same array', () => {
    const { tr, cap } = setup(12);
    expect(fortOutline(30, cap, tr, 64)).toBe(fortOutline(30, cap, tr, 64));
    expect(fortRim(30, cap, tr)).toBe(fortRim(30, cap, tr));
  });
});

describe('keeps and towers', () => {
  it('more towers as it grows, up to eight, and every tower is inside the outline', () => {
    expect(fortTowerCount(5)).toBe(0);
    expect(fortTowerCount(9)).toBe(1);
    expect(fortTowerCount(18)).toBe(3);
    expect(fortTowerCount(24)).toBe(4);
    expect(fortTowerCount(36)).toBe(6);
    expect(fortTowerCount(48)).toBe(8);
    expect(fortTowerCount(500)).toBe(8);
    for (const size of SIZES) {
      const { tr, cap } = setup(size);
      for (const blocks of [9, 18, 24, 36, 48, cap]) {
        const list = fortTowers(blocks, cap, tr);
        expect(list).toHaveLength(fortTowerCount(blocks));
        expect(list[0].kind).toBe('keep');
        expect(list.filter((t) => t.kind === 'gate').length).toBe(blocks >= 24 ? 1 : 0);
        for (const t of list) {
          expect(Math.abs(t.y) + t.r * 0.5).toBeLessThan(longFortDims(blocks, cap, tr).hw + 1e-9);
          expect(t.x).toBeLessThan((FACE_START) * tr);
          expect(t.x).toBeGreaterThan(TAIL_START * tr);
        }
      }
    }
  });
});

describe('cannon slots', () => {
  it('spread along the whole perimeter: both sides and both ends', () => {
    const { tr, cap } = setup(25);
    const d = longFortDims(cap, cap, tr);
    const slots = Array.from({ length: 12 }, (_, i) => longCannonSlot(i, cap, cap, tr));
    expect(slots.some((s) => s.cy > d.hw * 0.5)).toBe(true);
    expect(slots.some((s) => s.cy < -d.hw * 0.5)).toBe(true);
    expect(slots.some((s) => s.cx > d.cx + d.hl * 0.6)).toBe(true);
    expect(slots.some((s) => s.cx < d.cx - d.hl * 0.6)).toBe(true);
    const first = slots.slice(0, 4);
    expect(Math.max(...first.map((s) => s.cx)) - Math.min(...first.map((s) => s.cx))).toBeGreaterThan(d.hl);
    for (const s of slots) {
      // the muzzle lies just outside the carriage, further from the centre, and the carriage lies inside the outline
      expect(Math.hypot(s.mx - d.cx, s.my)).toBeGreaterThan(Math.hypot(s.cx - d.cx, s.cy) - 1e-9);
      const lim = 0.72 * bodyHalfWidth(s.cx / tr) * tr;
      expect(Math.abs(s.cy)).toBeLessThanOrEqual(lim);
    }
  });

  it('rimAt walks the outline: the points lie on it and the normals point outward', () => {
    const { tr, cap } = setup(12);
    const d = longFortDims(cap, cap, tr);
    const rim = fortRim(cap, cap, tr);
    for (let k = 0; k < 20; k++) {
      const p = rimAt(rim, k / 20);
      expect((Math.abs(p.x - d.cx) / d.hl) ** 3 + (Math.abs(p.y) / d.hw) ** 3).toBeGreaterThan(0.6);
      expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(1, 5);
      expect((p.x - d.cx) * p.nx + p.y * p.ny).toBeGreaterThan(-1e-6 * tr);
    }
  });

  it('the sim and the renderer agree: a shell leaves from the drawn muzzle', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    t.brain = still();
    t.genome.size = 12;
    t.energy = maxEnergy(t.genome);
    t.age = 400;
    t.heading = 0.9;
    const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood: 60, stone: 0, carrierId: t.id };
    w.forts.push(f);
    const b = addBrute(w, 800 + 120, 800);
    b.brain = still();
    b.energy = maxEnergy(b.genome);
    const tr = BODY_PER_SIZE * 12;
    f.shots = Array.from({ length: cannonCount(f, 12) }, () => -1000);
    updateCannons({ world: w, creatures: { query: () => [b] } as never, causes: new Map() } as never);
    const balls = w.effects.filter((e) => e.kind === 'cannonball');
    expect(balls.length).toBeGreaterThan(1);
    balls.forEach((e, i) => {
      const l = fortCannonLayout(f, 12, false, i, t.heading);
      expect(e.x).toBeCloseTo(t.x + l.mx, 6);
      expect(e.y).toBeCloseTo(t.y + l.my, 6);
    });
    // and the drawing uses the same layout
    const calls: number[][] = [];
    const ctx = fakeCtx((name, args) => { if (name === 'translate') calls.push(args as number[]); });
    drawCannons(ctx, f, t.x, t.y, tr, cannonCount(f, 12), 10, t.heading, false);
    const l0 = fortCannonLayout(f, 12, false, 0, t.heading);
    expect(calls.some(([x, y]) => Math.abs(x - l0.cx) < 1e-9 && Math.abs(y - l0.cy) < 1e-9)).toBe(true);
    void CANNON_COOLDOWN;
  });
});

describe('seats and wall points', () => {
  it.each(SIZES)('size %i: seats are inside the outline, deterministic and spread along the length', (size) => {
    const { tr, cap } = setup(size);
    for (const blocks of [25, 40, cap]) {
      const d = longFortDims(blocks, cap, tr);
      const xs: number[] = [];
      for (let id = 1; id < 80; id++) {
        const s = fortSeatPoint(id, blocks, cap, tr);
        expect(fortSeatPoint(id, blocks, cap, tr)).toEqual(s);
        expect((Math.abs(s.x - d.cx) / d.hl) ** 3 + (Math.abs(s.y) / d.hw) ** 3).toBeLessThan(1);
        expect(Math.abs(s.y)).toBeLessThan(0.72 * bodyHalfWidth(s.x / tr) * tr);
        xs.push(s.x);
      }
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(d.hl);
    }
  });

  it('seat() with a fort shape lands inside the fort at any heading; without one it is unchanged', () => {
    const { tr, cap } = setup(12);
    const heading = 1.1;
    const d = longFortDims(40, cap, tr);
    const s = seat(7, tr, heading, { blocks: 40, capacity: cap });
    const lx = s.dx * Math.cos(heading) + s.dy * Math.sin(heading);
    const ly = -s.dx * Math.sin(heading) + s.dy * Math.cos(heading);
    expect((Math.abs(lx - d.cx) / d.hl) ** 3 + (Math.abs(ly) / d.hw) ** 3).toBeLessThan(1);
    expect(seat(7, tr, heading)).toEqual(seat(7, tr, heading, undefined));
  });

  it('a maintenance team stands on the wall of the long fort', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    t.brain = still();
    t.genome.size = 12;
    t.energy = maxEnergy(t.genome);
    t.age = 400;
    const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood: 70, stone: 0, carrierId: t.id, wear: 0.6 };
    w.forts.push(f);
    for (let i = 0; i < 4; i++) {
      const b = addCreature(w, { x: t.x + i, y: t.y, form: 'builder', genome: builderGenome(GENES), brain: still() });
      b.energy = maxEnergy(b.genome);
      b.age = 400;
      b.rideOn = t.id;
    }
    for (let i = 0; i < 400; i++) stepWorld(w);
    const d = longFortDims(fortBlocksOf(f), fortCapacity(12), BODY_PER_SIZE * 12);
    const hammering = w.creatures.filter((c) => c.rideOn === t.id && c.crewId !== undefined);
    expect(hammering.length).toBeGreaterThan(0);
    for (const b of hammering) {
      const dx = b.x - t.x, dy = b.y - t.y;
      const lx = dx * Math.cos(t.heading) + dy * Math.sin(t.heading);
      const ly = -dx * Math.sin(t.heading) + dy * Math.cos(t.heading);
      const e = (Math.abs(lx - d.cx) / d.hl) ** 3 + (Math.abs(ly) / d.hw) ** 3;
      expect(e).toBeLessThan(1.4);
    }
  });
});

describe('walkways of a long fort', () => {
  it.each(SIZES)('size %i: they start at the fort ends and stop short of the face and the tail root', (size) => {
    const { tr, cap } = setup(size);
    for (const blocks of blocksFor(cap)) {
      const w = longWalkways(blocks, cap, tr);
      if (blocks < 20) { expect(w).toBeNull(); continue; }
      const d = longFortDims(blocks, cap, tr);
      expect(w!.from).toBeCloseTo(d.cx + d.hl, 6);
      expect(w!.head).toBeGreaterThanOrEqual(w!.from - 1e-9);
      expect(w!.head).toBeLessThanOrEqual(WALKWAY_HEAD_R * tr + 1e-9);
      expect(w!.tailFrom).toBeCloseTo(-(d.cx - d.hl), 6);
      expect(w!.tail).toBeLessThanOrEqual(-w!.tailFrom! + 1e-9);
      expect(w!.tail).toBeGreaterThanOrEqual(WALKWAY_TAIL_R * tr - 1e-9);
    }
  });
});

describe('sway with the gait', () => {
  it('is bounded, zero at rest and moves at twice the stride frequency', () => {
    const tr = 90;
    let maxDy = 0, maxRot = 0;
    for (let p = 0; p < 40; p += 0.05) {
      for (const speed of [0.2, 0.6, 1, 3]) {
        const s = fortSway(p, speed, tr);
        maxDy = Math.max(maxDy, Math.abs(s.dy));
        maxRot = Math.max(maxRot, Math.abs(s.rot));
      }
    }
    expect(maxDy).toBeLessThanOrEqual(0.02 * tr + 1e-9);
    expect(maxRot).toBeLessThanOrEqual(0.03 + 1e-9);
    expect(maxDy).toBeGreaterThan(0.015 * tr);
    for (let p = 0; p < 10; p += 0.3) expect(fortSway(p, 0, tr)).toEqual({ dy: 0, rot: 0 });
    // the leg cycle repeats every 2*pi/1.1 of phase; the sway repeats twice as often
    const period = (2 * Math.PI) / 1.1 / 2;
    for (const p of [0.4, 1.7, 3.3]) {
      expect(fortSway(p + period, 1, tr).dy).toBeCloseTo(fortSway(p, 1, tr).dy, 6);
      expect(fortSway(p + period, 1, tr).rot).toBeCloseTo(fortSway(p, 1, tr).rot, 6);
    }
    expect(fortSway(0.1, 0.3, tr).dy).not.toBe(fortSway(0.1 + period / 2, 0.3, tr).dy);
  });
});

describe('drawing a long fort', () => {
  it.each(SIZES)('size %i: no throw and balanced at every block count, zoom and with wear and leaves', (size) => {
    const { tr, cap } = setup(size);
    for (const blocks of blocksFor(cap)) {
      for (const [wood, stone, leaf] of [[blocks, 0, 0], [0, blocks, 0], [Math.floor(blocks / 3), Math.floor(blocks / 3), blocks - 2 * Math.floor(blocks / 3)]]) {
        for (const wear of [0, 0.5, 1]) {
          const f: Fort = { id: 4, x: 0, y: 0, wood, stone, leaf, carrierId: 1, wear, shots: [0, 5] };
          const { ctx, depth } = fakeCtxDepth();
          for (const heading of [0, 2.2]) {
            expect(() => {
              drawWalkways(ctx, wood + stone + leaf, cap, tr, true);
              drawFort(ctx, f, 100, { scale: carriedScale(tr), cap: 0.6 * cap, capacity: cap, at: { x: 5, y: 5 }, heading, long: true, tr });
              drawCannons(ctx, f, 5, 5, tr, cannonCount(f, size), 3, heading, false);
            }).not.toThrow();
          }
          expect(depth()).toBe(0);
        }
      }
    }
  });

  it('a small fort still draws as the square it used to (few blocks)', () => {
    const f: Fort = { id: 1, x: 0, y: 0, wood: 3, stone: 0, carrierId: 1 };
    const { ctx } = fakeCtxDepth();
    expect(() => drawFort(ctx, f, 0, { scale: 0.5, cap: 40, capacity: 70, long: true, tr: 45 })).not.toThrow();
    void fortHalf;
  });

  it('computing the outline for four forts a frame is cheap (cached)', () => {
    const { tr, cap } = setup(25);
    const t0 = performance.now();
    for (let frame = 0; frame < 2000; frame++) for (let k = 0; k < 4; k++) {
      fortOutline(100 + k, cap, tr, 64);
      fortRim(100 + k, cap, tr);
      fortTowers(100 + k, cap, tr);
    }
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe('unchanged things', () => {
  it('a world with a long-fort titan saves and loads with no new state', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    w.forts.push({ id: w.nextId++, x: t.x, y: t.y, wood: 50, stone: 10, carrierId: t.id });
    const back = deserialize(serialize(w));
    expect(JSON.parse(JSON.stringify(back.forts))).toEqual(JSON.parse(JSON.stringify(w.forts)));
    expect(LONG_CX).toBeLessThan(0.05);
  });
});

// ---- helpers ----
function fortBlocksOf(f: Fort) { return f.wood + f.stone + (f.leaf ?? 0); }

function fakeCtx(on: (name: string, args: unknown[]) => void = () => {}): CanvasRenderingContext2D {
  return fakeCtxDepth(on).ctx;
}
function fakeCtxDepth(on: (name: string, args: unknown[]) => void = () => {}) {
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
        on(String(prop), args);
        return undefined;
      };
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, depth: () => depth };
}

type Output = (typeof BRAIN_OUTPUTS)[number];
function brain(out: Partial<Record<Output, number>> = {}): number[] {
  const hiddenRow = BRAIN_INPUTS.length + HIDDEN + 1;
  const size = hiddenRow * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length;
  const wts = new Array<number>(size).fill(0);
  BRAIN_OUTPUTS.forEach((name, o) => {
    const rest = name === 'turn' ? 0 : -4;
    wts[hiddenRow * HIDDEN + o * (HIDDEN + 1) + HIDDEN] = out[name] === undefined ? rest : out[name] * 4;
  });
  return wts;
}
const still = () => brain({ thrust: -1 });
const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};
function lab(): World {
  const w = createWorld('longfort', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
void (undefined as unknown as Creature);
