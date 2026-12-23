import { describe, expect, it } from 'vitest';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, World } from '../src/core/types';
import { HIDDEN } from '../src/core/config';
import { builderGenome } from '../src/sim/forms';
import { GRANDFATHER_CREW, GRANDFATHER_FORTS, GRANDFATHER_SIZE, MAX_GRANDFATHER_FORTS } from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { createWorld, stepWorld } from '../src/sim/sim';
import { crown, GROWTH_TICKS } from '../src/sim/grandfather';
import { LOAD_TICKS, MARKET_TICKS, carriedForts, fortCapacity, fortCapacityOf, isMultiFort, seat } from '../src/sim/crew';
import { cannonCount, fortCannonLayout } from '../src/sim/cannons';
import { fortBlocks } from '../src/sim/forts';
import { FACE_START, TAIL_START, bodyHalfWidth, fortHalfWidthAt, fortOutline, fortSeatPoint, longFortDims } from '../src/sim/titanbody';
import { deserialize, serialize } from '../src/sim/save';
import { createRenderer } from '../src/render/renderer';
import { grandfatherLine } from '../src/ui/inspect';

function brain(): number[] {
  const hiddenRow = BRAIN_INPUTS.length + HIDDEN + 1;
  const w = new Array<number>(hiddenRow * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length).fill(0);
  BRAIN_OUTPUTS.forEach((name, o) => { w[hiddenRow * HIDDEN + o * (HIDDEN + 1) + HIDDEN] = name === 'thrust' ? -4 : name === 'turn' ? 0 : -4; });
  return w;
}
const GENES = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};
function lab(seed = 'gflong'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
function builder(w: World, x: number, y: number): Creature {
  const c = addCreature(w, { x, y, form: 'builder', genome: builderGenome(GENES), brain: brain() });
  c.energy = maxEnergy(c.genome);
  c.age = 400;
  return c;
}
function grand(w: World): Creature {
  const t = addTitan(w, 1200, 800);
  t.brain = brain();
  t.heading = 0;
  w.tick = Math.max(w.tick, 6000);
  crown(w, t);
  t.crownedAt = w.tick - GROWTH_TICKS - 5;
  t.genome.size = GRANDFATHER_SIZE;
  t.energy = maxEnergy(t.genome);
  t.age = 15000;
  t.lastBirth = t.age;
  return t;
}
const groundFort = (w: World, x: number, y: number, wood = 20, stone = 4): Fort => {
  const f: Fort = { id: w.nextId++, x, y, wood, stone, carrierId: null };
  w.forts.push(f);
  return f;
};
const carried = (w: World, t: Creature, wood = 20, stone = 4): Fort => {
  const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood, stone, carrierId: t.id };
  w.forts.push(f);
  return f;
};
const riders = (w: World, t: Creature, n: number): Creature[] =>
  Array.from({ length: n }, () => { const b = builder(w, t.x, t.y); b.rideOn = t.id; return b; });

const TR = 9 * GRANDFATHER_SIZE;

describe('the grandfather carries one long fort', () => {
  it('has GRANDFATHER_FORTS = 1, with four tolerated only for old worlds', () => {
    expect(GRANDFATHER_FORTS).toBe(1);
    expect(MAX_GRANDFATHER_FORTS).toBe(4);
  });

  it('loads exactly one fort and never a second', () => {
    const w = lab();
    const t = grand(w);
    riders(w, t, 12);
    for (let i = 0; i < 4; i++) groundFort(w, t.x + 120 + i * 40, t.y + (i % 2 ? 90 : -90));
    run(w, 3 * LOAD_TICKS);
    expect(carriedForts(w, t)).toHaveLength(1);
    run(w, 4 * LOAD_TICKS);
    expect(carriedForts(w, t)).toHaveLength(1);
    expect(w.forts.filter((f) => f.carrierId === null)).toHaveLength(3);
  });

  it('has capacity 326, and one fort can grow well past the old 82', () => {
    const w = lab();
    w.terrain.cells.fill(TERRAIN.indexOf('forest'));
    const t = grand(w);
    const f = carried(w, t, 90, 10);
    expect(fortCapacity(37)).toBe(326);
    expect(fortCapacityOf(t, 1)).toBe(326);
    expect(isMultiFort(w, t)).toBe(false);
    riders(w, t, 20);
    run(w, MARKET_TICKS * 2);
    expect(fortBlocks(f)).toBeGreaterThan(100);
  });

  it('a legacy world of several forts keeps 82 each', () => {
    const w = lab();
    const t = grand(w);
    carried(w, t); carried(w, t);
    expect(isMultiFort(w, t)).toBe(true);
    expect(fortCapacityOf(t, 2)).toBe(82);
  });

  it('its outline scales with the body, inside the oval and clear of face and tail', () => {
    const big = longFortDims(326, 326, TR), mid = longFortDims(200, fortCapacity(25), 9 * 25);
    expect(big.hl).toBeGreaterThan(mid.hl * 1.3);
    expect(big.hl).toBeGreaterThan(0.4 * TR);
    for (const blocks of [12, 100, 326]) {
      const d = longFortDims(blocks, 326, TR);
      for (const [x, y] of fortOutline(blocks, 326, TR, 96)) {
        expect(x).toBeLessThan(FACE_START * TR);
        expect(x).toBeGreaterThan(TAIL_START * TR);
        expect(Math.abs(y)).toBeLessThanOrEqual(bodyHalfWidth(x / TR) * TR + 1e-6);
        expect(Math.abs(y)).toBeLessThanOrEqual(fortHalfWidthAt(d, x, TR) + 1e-6);
      }
    }
  });

  it('seats 45 riders inside the outline, deterministically, and apart', () => {
    const blocks = 326;
    const d = longFortDims(blocks, 326, TR);
    const ids = Array.from({ length: GRANDFATHER_CREW }, (_, i) => 700 + i * 3 + (i % 5));
    const pts = ids.map((id) => fortSeatPoint(id, blocks, 326, TR));
    expect(ids.map((id) => fortSeatPoint(id, blocks, 326, TR))).toEqual(pts);
    for (const p of pts) {
      expect(Math.abs(p.y)).toBeLessThan(fortHalfWidthAt(d, p.x, TR));
      expect(p.x).toBeGreaterThan(d.cx - d.hl);
      expect(p.x).toBeLessThan(d.cx + d.hl);
    }
    let min = Infinity;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
    expect(min).toBeGreaterThan(5);
    // and seat() maps them the same way
    expect(seat(ids[0], TR, 0, { blocks, capacity: 326 }).dx).toBeCloseTo(pts[0].x, 6);
  });

  it('spreads its cannon slots along the whole wall', () => {
    const w = lab();
    const t = grand(w);
    const f = carried(w, t, 200, 60);
    const n = cannonCount(f, 37);
    expect(n).toBeGreaterThan(12);
    const slots = Array.from({ length: Math.min(n, 20) }, (_, i) => fortCannonLayout(f, 37, true, i, 0, true));
    const xs = slots.map((s) => s.cx);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1.2 * longFortDims(fortBlocks(f), 326, TR).hl);
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
      expect(Math.hypot(slots[i].cx - slots[j].cx, slots[i].cy - slots[j].cy)).toBeGreaterThan(20);
    }
  });

  it('the inspector line says blocks / capacity and crew, no n/4', () => {
    const w = lab();
    const t = grand(w);
    carried(w, t, 40, 10);
    riders(w, t, 7);
    const line = grandfatherLine(w, t);
    expect(line).toContain('fort: 50 blocks / 326');
    expect(line).toContain('crew 7');
    expect(line).not.toContain('/4');
  });
});

describe('old saves with several forts on the grandfather', () => {
  function legacy(): { w: World; t: Creature } {
    const w = lab('legacy-gf');
    const t = grand(w);
    for (let i = 0; i < 3; i++) carried(w, t, 30, 10);
    riders(w, t, 30);
    return { w, t };
  }
  it('round trips, runs 300 ticks without throwing and keeps all three', () => {
    const { w, t } = legacy();
    const back = deserialize(serialize(w));
    expect(() => run(back, 300)).not.toThrow();
    expect(carriedForts(back, back.creatures.find((c) => c.id === t.id)!)).toHaveLength(3);
    expect(isMultiFort(back, back.creatures.find((c) => c.id === t.id)!)).toBe(true);
  });
});

describe('drawing', () => {
  function fakeCtx() {
    const state: Record<string | symbol, unknown> = {};
    return new Proxy(state, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return (...args: unknown[]) => {
          for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
          if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
          return undefined;
        };
      },
    }) as unknown as CanvasRenderingContext2D;
  }
  it.each([0.02, 0.1, 0.5, 1, 3])('the renderer draws a single-fort grandfather and a legacy one at zoom %s', (zoom) => {
    for (const forts of [1, 3]) {
      const w = lab(`render${forts}`);
      const t = grand(w);
      for (let i = 0; i < forts; i++) carried(w, t, 60, 20);
      riders(w, t, 45);
      run(w, 2);
      t.speed = 0.5;
      const main = fakeCtx();
      const canvas = {
        width: 900, height: 600, clientWidth: 900, clientHeight: 600, getContext: () => main,
        ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx() }) },
      } as unknown as HTMLCanvasElement;
      const r = createRenderer(canvas);
      r.camera.zoom = zoom;
      r.centerOn(t.x, t.y);
      for (let i = 0; i < 10; i++) {
        stepWorld(w);
        expect(() => r.render(w, { selectedId: t.id, showVision: true, timeMs: i * 16.7 })).not.toThrow();
      }
    }
  });
});
