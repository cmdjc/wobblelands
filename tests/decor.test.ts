import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { drawFort } from '../src/render/fort';
import { crewLine } from '../src/ui/inspect';
import { createRenderer } from '../src/render/renderer';
import { fortCapacity } from '../src/sim/crew';
import {
  DAY_TICKS, DECOR_CLEAR, GARDEN_CLEAR, MORALE_PER_LEVEL, decorOf, decorSlots, isNight, moraleOf, nightness,
} from '../src/sim/decor';
import { BODY_PER_SIZE, READY_BLOCKS } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import {
  fortOutline, fortTowers, longCannonSlot, longFortDims, fortHalfWidthAt,
} from '../src/sim/titanbody';

const fort = (id: number, b: number, extra: Partial<Fort> = {}): Fort =>
  ({ id, x: 50, y: 50, wood: Math.ceil(b / 2), stone: Math.floor(b / 2), carrierId: null, ...extra });

function inside(poly: [number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

describe('decorOf', () => {
  it('has none below 12 blocks and starts at 12', () => {
    const d = decorOf(fort(1, 11), 8, 126);
    expect(d).toMatchObject({ banners: 0, gardens: 0, lanterns: 0, campfire: false, level: 0 });
    const e = decorOf(fort(1, READY_BLOCKS), 8, 126);
    expect(e.banners).toBeGreaterThanOrEqual(1);
    expect(e.level).toBe(1);
  });
  it('thresholds: gardens 24, campfire 18 with 4 riders, lanterns 30', () => {
    expect(decorOf(fort(1, 23), 8, 126).gardens).toBe(0);
    expect(decorOf(fort(1, 24), 8, 126).gardens).toBe(1);
    expect(decorOf(fort(1, 36), 8, 126).gardens).toBe(2);
    expect(decorOf(fort(1, 17), 8, 126).campfire).toBe(false);
    expect(decorOf(fort(1, 18), 3, 126).campfire).toBe(false);
    expect(decorOf(fort(1, 18), 4, 126).campfire).toBe(true);
    expect(decorOf(fort(1, 29), 8, 126).lanterns).toBe(0);
    expect(decorOf(fort(1, 30), 8, 126).lanterns).toBeGreaterThan(0);
  });
  it('is capped', () => {
    const d = decorOf(fort(1, 400), 50, 400, 5);
    expect(d.banners).toBeLessThanOrEqual(12);
    expect(d.gardens).toBeLessThanOrEqual(6);
    expect(d.lanterns).toBeLessThanOrEqual(8);
    expect(d.level).toBe(3);
  });
  it('level climbs with blocks, capacity share and crew', () => {
    expect(decorOf(fort(1, 12), 8, 126).level).toBe(1);
    expect(decorOf(fort(1, 30), 8, 126).level).toBe(2);
    expect(decorOf(fort(1, 70), 8, 126).level).toBe(3);
    expect(decorOf(fort(1, 70), 2, 126).level).toBe(2); // too few hands to keep it pretty
    expect(decorOf(fort(1, 30), 8, 40).level).toBe(3);
  });
  it('a farm hand and low wear make more gardens and a greener one', () => {
    const plain = decorOf(fort(1, 40, { wear: 0.5 }), 6, 126);
    const farmed = decorOf(fort(1, 40, { wear: 0.5 }), 6, 126, 1);
    expect(farmed.gardens).toBe(plain.gardens + 1);
    expect(farmed.lush).toBeGreaterThan(plain.lush);
    expect(decorOf(fort(1, 40, { wear: 0 }), 6, 126).lush).toBeGreaterThan(plain.lush);
  });
  it('is deterministic by fort id and varies between ids', () => {
    expect(decorOf(fort(7, 40), 6, 126)).toEqual(decorOf(fort(7, 40), 6, 126));
    const styles = new Set<number>();
    for (let id = 1; id <= 50; id++) styles.add(decorOf(fort(id, 40), 6, 126).style);
    expect(styles.size).toBeGreaterThanOrEqual(3);
    for (const s of styles) { expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThanOrEqual(3); }
  });
});

describe('night', () => {
  it('the last 35% of each 300-tick day is night', () => {
    expect(DAY_TICKS).toBe(300);
    expect(isNight(0)).toBe(false);
    expect(isNight(194)).toBe(false);
    expect(isNight(195)).toBe(true);
    expect(isNight(299)).toBe(true);
    expect(isNight(300)).toBe(false);
    expect(isNight(300 * 5 + 250)).toBe(true);
  });
  it('nightness is 0..1, 0 at noon and 1 deep in the night', () => {
    expect(nightness(100)).toBe(0);
    expect(nightness(250)).toBe(1);
    for (let t = 0; t < 600; t++) { const n = nightness(t); expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(1); }
  });
});

describe('morale', () => {
  it('is 1 + 0.05 per level', () => {
    expect(MORALE_PER_LEVEL).toBe(0.05);
    const fs = [11, 12, 30, 70].map((b) => decorOf(fort(1, b), 8, 126));
    expect(fs.map((d) => d.level)).toEqual([0, 1, 2, 3]);
    expect(fs.map(moraleOf)).toEqual([1, 1.05, 1.1, 1.15]);
  });
});

const SIZES = [3, 5, 12, 25, 37];
describe.each(SIZES)('decorSlots, size %i', (size) => {
  const tr = BODY_PER_SIZE * size;
  const cap = fortCapacity(size);
  const blocks = [12, 18, 24, 30, 48, Math.round(cap / 2), cap].filter((b) => b >= 12 && b <= cap);
  it.each(blocks)('%i blocks: everything stays inside the outline, off the keep, cannons and spine', (b) => {
    const decor = decorOf(fort(3, b), 8, cap, 1);
    const s = decorSlots(b, cap, tr, decor);
    expect(s.banners.length).toBeLessThanOrEqual(decor.banners);
    expect(s.banners.length).toBeGreaterThan(0);
    expect(s.gardens).toHaveLength(Math.min(decor.gardens, s.gardens.length));
    const out = fortOutline(b, cap, tr, 128);
    const d = longFortDims(b, cap, tr);
    const towers = fortTowers(b, cap, tr);
    const keep = towers.find((t) => t.kind === 'keep');
    const big = tr >= 300;
    const cannons = Array.from({ length: big ? 20 : 12 }, (_, i) => longCannonSlot(i, b, cap, tr, big));
    const free = (x: number, y: number, rad: number, label: string, garden = false) => {
      expect(inside(out, x, y), `${label} inside`).toBe(true);
      if (keep) expect(Math.max(Math.abs(x - keep.x), Math.abs(y - keep.y)), `${label} off keep`).toBeGreaterThan(keep.r);
      if (!garden) for (const c of cannons) expect(Math.hypot(x - c.cx, y - c.cy), `${label} off cannon`).toBeGreaterThanOrEqual(DECOR_CLEAR * d.hw - 1e-6);
      void rad;
    };
    for (const p of s.banners) if (p.kind === 'rim') free(p.x, p.y, 0, 'pennant');
    for (const g of s.gardens) {
      free(g.x, g.y, g.r, 'garden', true);
      for (const c of cannons) expect(Math.hypot(g.x - c.cx, g.y - c.cy)).toBeGreaterThanOrEqual(g.r + GARDEN_CLEAR * d.hw - 1e-6);
      expect(Math.abs(g.y), 'garden clear of the spine').toBeGreaterThanOrEqual(0.2 * d.hw - 1e-6);
      for (const t of towers) expect(Math.hypot(g.x - t.x, g.y - t.y)).toBeGreaterThan(t.r);
    }
    if (decor.campfire) {
      expect(s.campfire).not.toBeNull();
      free(s.campfire!.x, s.campfire!.y, 0, 'campfire');
      for (const t of towers) expect(Math.hypot(s.campfire!.x - t.x, s.campfire!.y - t.y)).toBeGreaterThan(t.r);
    }
    expect(s.lanterns.length).toBe(Math.min(decor.lanterns, towers.length));
    for (const l of s.lanterns) {
      const t = towers.find((q) => Math.hypot(q.x - l.x, q.y - l.y) <= q.r + 1e-6);
      expect(t, 'lantern on a tower').toBeDefined();
    }
    // no two things on top of each other
    const all = [...s.gardens.map((g) => [g.x, g.y]), ...(s.campfire ? [[s.campfire.x, s.campfire.y]] : [])];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      expect(Math.hypot(all[i][0] - all[j][0], all[i][1] - all[j][1])).toBeGreaterThan(0.1 * d.hw);
    }
    void fortHalfWidthAt;
  });
  it('is deterministic and cached', () => {
    const decor = decorOf(fort(3, cap), 8, cap);
    expect(decorSlots(cap, cap, tr, decor)).toEqual(decorSlots(cap, cap, tr, decor));
  });
});

// ----- sim effects -----
const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};
function brain(): number[] {
  const hiddenRow = BRAIN_INPUTS.length + HIDDEN + 1;
  const w = new Array<number>(hiddenRow * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length).fill(0);
  BRAIN_OUTPUTS.forEach((name, o) => { w[hiddenRow * HIDDEN + o * (HIDDEN + 1) + HIDDEN] = name === 'turn' ? 0 : name === 'thrust' ? -4 : -16; });
  return w;
}
function lab(): World {
  const w = createWorld('lab-1', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
function crewed(w: World, n: number, blocks: number, x = 800, y = 800) {
  const t = addTitan(w, x, y);
  t.brain = brain();
  t.goalKind = 'rest';
  t.goalUntil = 1e9;
  t.genome.size = 12;
  t.energy = maxEnergy(t.genome);
  const f: Fort = { id: w.nextId++, x, y, wood: blocks, stone: 0, carrierId: t.id };
  w.forts.push(f);
  const riders: Creature[] = [];
  for (let i = 0; i < n; i++) {
    const g = builderGenome(GENES);
    const b = addCreature(w, { x: x + i, y, form: 'builder', genome: g, brain: brain() });
    b.energy = maxEnergy(g);
    b.age = 400;
    b.rideOn = t.id;
    riders.push(b);
  }
  return { t, f, riders };
}

describe('morale in the sim', () => {
  it('the crew mend a titan faster with a decorated fort, by about the bonus', () => {
    const gain = (blocks: number) => {
      const w = lab();
      const { t } = crewed(w, 6, blocks);
      t.health = 0.2;
      for (let i = 0; i < 30; i++) stepWorld(w);
      return t.health - 0.2;
    };
    const bare = gain(11), pretty = gain(70);
    expect(pretty / bare).toBeGreaterThan(1.12);
    expect(pretty / bare).toBeLessThan(1.18);
  });
  it('riders aboard regain health faster; riders of a ground fort or loose builders get no bonus', () => {
    const regen = (blocks: number, carried: boolean) => {
      const w = lab();
      const { t, riders } = crewed(w, 6, blocks);
      if (!carried) w.forts[0].carrierId = null;
      for (const r of riders) r.health = 0.3;
      for (let i = 0; i < 20; i++) stepWorld(w);
      void t;
      return riders[0].health - 0.3;
    };
    const bare = regen(11, true), pretty = regen(70, true);
    expect(pretty / bare).toBeGreaterThan(1.1);
    expect(pretty / bare).toBeLessThan(1.2);
    // the fort stands on the ground: the same builders aboard a titan with no fort get no bonus
    expect(regen(70, false)).toBeCloseTo(bare, 10);
  });
  it('breeding cooldown drops at most 15% faster aboard', () => {
    const left = (blocks: number) => {
      const w = lab();
      const { riders } = crewed(w, 6, blocks);
      for (const r of riders) r.breedCooldown = 1000;
      for (let i = 0; i < 100; i++) stepWorld(w);
      return 1000 - riders[0].breedCooldown;
    };
    const bare = left(11), pretty = left(70);
    expect(bare).toBeGreaterThanOrEqual(99);
    expect(pretty).toBeGreaterThan(bare);
    expect(pretty / bare).toBeLessThanOrEqual(1.16);
  });
});

describe('no random draws', () => {
  it('the decor module does not touch the world RNG', () => {
    const run = (probe: boolean) => {
      const w = lab();
      crewed(w, 6, 40);
      for (let i = 0; i < 60; i++) {
        stepWorld(w);
        if (probe) for (const f of w.forts) { const d = decorOf(f, 6, 126); decorSlots(40, 126, 108, d); isNight(w.tick); }
      }
      return w.rngState;
    };
    expect(run(true)).toBe(run(false));
  });
  it('worlds without forts serialize without any decor field', () => {
    const w = lab();
    for (let i = 0; i < 5; i++) stepWorld(w);
    expect(serialize(w)).not.toMatch(/decor|morale/i);
  });
});

// ----- render -----
function fakeCtx() {
  let depth = 0;
  const target: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => ({ addColorStop() {} });
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(p)}: non-finite`);
        if (p === 'arc' && (args[2] as number) < 0) throw new Error('negative radius');
        if (p === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0)) throw new Error('negative radius');
        if (p === 'save') depth++;
        if (p === 'restore') depth--;
        return undefined;
      };
    },
    set(t, p, v) { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, depth: () => depth };
}

describe('decor rendering', () => {
  const draw = (size: number, b: number, o: { tribe?: number; wear?: number; night?: number; zoom?: number; id?: number }) => {
    const { ctx, depth } = fakeCtx();
    const tr = BODY_PER_SIZE * size, cap = fortCapacity(size);
    const f = fort(o.id ?? 5, b, { wear: o.wear, tribe: o.tribe });
    const decor = decorOf(f, 8, cap, 1);
    drawFort(ctx, f, 1234, {
      scale: 0.5, cap: cap * 0.6, capacity: cap, at: { x: 0, y: 0 }, heading: 0.4, long: true, tr,
      decor, night: o.night ?? 0, zoom: o.zoom ?? 1, ...(o.tribe ? { tribe: o.tribe } : {}),
    });
    expect(depth()).toBe(0);
  };
  it.each([0.02, 0.1, 0.3, 1, 4])('long forts of every size and fullness at zoom %f', (zoom) => {
    for (const size of SIZES) {
      const cap = fortCapacity(size);
      for (const b of [5, 12, 30, Math.round(cap / 2), cap]) {
        for (const wear of [0, 0.5, 0.7, 1]) for (const night of [0, 1]) for (const tribe of [0, 1]) {
          expect(() => draw(size, b, { zoom, wear, night, tribe })).not.toThrow();
        }
      }
    }
  });
  it('the grandfather\'s single long fort draws with decor', () => {
    expect(() => draw(37, 326, { zoom: 1, night: 1 })).not.toThrow();
    expect(() => draw(37, 326, { zoom: 0.3 })).not.toThrow();
  });
  it('ground forts draw banners and nothing throws', () => {
    for (const b of [0, 5, 12, 25, 70]) for (const zoom of [0.02, 0.3, 1, 4]) {
      const { ctx, depth } = fakeCtx();
      const f = fort(9, b);
      expect(() => drawFort(ctx, f, 99, { decor: decorOf(f, 0, 70), zoom, night: 1 })).not.toThrow();
      expect(depth()).toBe(0);
    }
  });
  it('4 big decorated titans draw fast', () => {
    const { ctx } = fakeCtx();
    const tr = BODY_PER_SIZE * 37, cap = fortCapacity(37);
    const f = fort(2, cap);
    const decor = decorOf(f, 20, cap, 2);
    const t0 = performance.now();
    for (let frame = 0; frame < 60; frame++) {
      for (let k = 0; k < 4; k++) {
        drawFort(ctx, f, frame * 16, { scale: 0.5, cap: cap * 0.6, capacity: cap, at: { x: 0, y: 0 }, long: true, tr, decor, night: 1, zoom: 1 });
      }
    }
    const per = (performance.now() - t0) / 60;
    expect(per).toBeLessThan(60); // ms per frame of four, the fake context makes this the JS cost only
  });
  it('the renderer draws a world with a decorated carried fort, by day and by night, and a ground fort', () => {
    const w = lab();
    crewed(w, 6, 70);
    w.forts.push({ id: w.nextId++, x: 300, y: 300, wood: 30, stone: 10, carrierId: null });
    const { ctx } = fakeCtx();
    const off = { width: 0, height: 0, getContext: () => ctx };
    const canvas = { width: 0, height: 0, clientWidth: 800, clientHeight: 600, getContext: () => ctx, ownerDocument: { createElement: () => off } } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const tick of [10, 250]) {
      w.tick = tick;
      for (const zoom of [0.05, 0.3, 1, 3]) {
        r.camera = { x: 800, y: 800, zoom };
        expect(() => r.render(w, { selectedId: null, showVision: false, timeMs: 100 })).not.toThrow();
      }
    }
  });
});

describe('inspector', () => {
  it('a titan with a decorated fort lists its decor; a bare one does not', () => {
    const w = lab();
    const { t } = crewed(w, 6, 70);
    expect(crewLine(w, t)).toMatch(/decor: \d+ banners, \d+ gardens, \d+ lanterns/);
    const w2 = lab();
    const b = crewed(w2, 6, 8);
    expect(crewLine(w2, b.t)).not.toMatch(/decor/);
  });
});
