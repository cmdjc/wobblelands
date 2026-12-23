import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TERRAIN } from '../src/core/types';
import type { Creature, World } from '../src/core/types';

const log: string[] = [];
vi.mock('../src/render/creature', async (orig) => {
  const m = await orig<typeof import('../src/render/creature')>();
  const mark = (pose: { form: string; seed: number }) => log.push(`${pose.form === 'titan' ? 'titan' : 'body'}:${pose.seed}`);
  return {
    ...m,
    drawCreature: (ctx: CanvasRenderingContext2D, g: never, pose: { form: string; seed: number }, h: never) => { mark(pose); return m.drawCreature(ctx, g, pose as never, h); },
    stampCreature: (...a: unknown[]) => { mark(a[3] as never); return (m.stampCreature as (...x: unknown[]) => void)(...a); },
  };
});
vi.mock('../src/render/fort', async (orig) => {
  const m = await orig<typeof import('../src/render/fort')>();
  return {
    ...m,
    drawFort: (...a: Parameters<typeof m.drawFort>) => { if (a[3]?.long !== undefined) log.push(`fort:${a[1].id}`); return m.drawFort(...a); },
    drawCannons: (...a: Parameters<typeof m.drawCannons>) => { log.push(`cannons:${a[1].id}`); return m.drawCannons(...a); },
  };
});
vi.mock('../src/render/effects', async (orig) => {
  const m = await orig<typeof import('../src/render/effects')>();
  return { ...m, drawEffect: (...a: Parameters<typeof m.drawEffect>) => { log.push(`effect:${a[1].kind}`); return m.drawEffect(...a); } };
});

import { createRenderer } from '../src/render/renderer';
import { isUnderTitan } from '../src/render/titanlayer';
import { bodyRadius } from '../src/render/pick';
import { addBuilderCrew, addCreature, addDartPack, addMagpies, addTitan } from '../src/sim/lifecycle';
import { createWorld } from '../src/sim/sim';
import { TITAN_HALF_LEN, TITAN_HALF_WID } from '../src/sim/titanbody';

function fakeCanvas() {
  const mk = () => new Proxy({} as Record<string | symbol, unknown>, {
    get(t, p) {
      if (p in t) return t[p];
      return (...a: unknown[]) => {
        if (p === 'strokeText') log.push(`label:${a[0]}`);
        if (p === 'createRadialGradient' || p === 'createLinearGradient') return { addColorStop() {} };
        return undefined;
      };
    },
    set(t, p, v) { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const main = mk();
  return {
    width: 0, height: 0, clientWidth: 800, clientHeight: 600, getContext: () => main,
    ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => mk() }) },
  } as unknown as HTMLCanvasElement;
}

function lab(): World {
  const w = createWorld('layer', { initialCreatures: 0, plantGrowth: 0, randomEvents: false });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const idx = (re: RegExp) => log.findIndex((l) => re.test(l));
const last = (re: RegExp) => log.map((l, i) => (re.test(l) ? i : -1)).filter((i) => i >= 0).pop() ?? -1;
const first = (re: RegExp) => idx(re);

function scene() {
  const w = lab();
  const t = addTitan(w, 1100, 800);
  t.genome.size = 12;
  t.heading = 0;
  const blobs = [addCreature(w, { x: 1110, y: 800, genome: t.genome, brain: t.brain })];
  blobs[0].genome = { ...blobs[0].genome, size: 1 };
  const darts = addDartPack(w, 1090, 820);
  const mags = addMagpies(w, 1120, 780, 2);
  const crew = addBuilderCrew(w, 1100, 800, 3);
  for (const b of crew) b.rideOn = t.id;
  w.forts.push({ id: 900, x: 1100, y: 800, wood: 10, stone: 10, leaf: 0, carrierId: t.id } as never);
  w.effects.push({ kind: 'dust', x: 1100, y: 800, radius: 30, age: 1, duration: 10 } as never);
  return { w, t, blobs, darts, mags, crew };
}
const render = (w: World, selectedId: number | null) => {
  log.length = 0;
  const r = createRenderer(fakeCanvas());
  r.camera.zoom = 4; r.centerOn(1100, 800);
  r.render(w, { selectedId, showVision: false, timeMs: 100 });
};

beforeEach(() => { log.length = 0; });

describe('isUnderTitan', () => {
  const mk = (x: number, y: number, size: number, heading: number): Creature => {
    const w = lab();
    const t = addTitan(w, x, y);
    t.genome = { ...t.genome, size };
    t.heading = heading;
    return t;
  };
  const probe = (x: number, y: number): Creature => ({ x, y } as Creature);
  it.each([3, 12, 25])('size %i: inside, outside and edge along the length at several headings', (size) => {
    const R = bodyRadius({ size } as never);
    for (const h of [0, Math.PI / 2, 1, -2.2, Math.PI]) {
      const t = mk(500, 500, size, h);
      const at = (lx: number, ly: number) => probe(500 + lx * Math.cos(h) - ly * Math.sin(h), 500 + lx * Math.sin(h) + ly * Math.cos(h));
      expect(isUnderTitan(at(0, 0), [t])).toBe(true);
      expect(isUnderTitan(at(R * TITAN_HALF_LEN * 0.97, 0), [t])).toBe(true);
      expect(isUnderTitan(at(R * TITAN_HALF_LEN * 1.05, 0), [t])).toBe(false);
      expect(isUnderTitan(at(0, R * TITAN_HALF_WID * 0.97), [t])).toBe(true);
      expect(isUnderTitan(at(0, R * TITAN_HALF_WID * 1.05), [t])).toBe(false);
      // a corner of the bounding box is outside the oval
      expect(isUnderTitan(at(R * TITAN_HALF_LEN * 0.9, R * TITAN_HALF_WID * 0.9), [t])).toBe(false);
    }
  });
  it('is false with no titans, and for the titan itself', () => {
    const t = mk(500, 500, 10, 0);
    expect(isUnderTitan(probe(500, 500), [])).toBe(false);
    expect(isUnderTitan(t, [t])).toBe(false);
  });
  it('true if any of several titans covers it', () => {
    const a = mk(0, 0, 5, 0), b = mk(800, 800, 5, 0);
    expect(isUnderTitan(probe(805, 800), [a, b])).toBe(true);
  });
});

describe('titan draw layer', () => {
  it('draws every non-titan body before the titan body', () => {
    const { w, t } = scene();
    render(w, null);
    const ti = first(new RegExp(`^titan:${t.id}$`));
    expect(ti).toBeGreaterThan(-1);
    const bodies = log.map((l, i) => [l, i] as const).filter(([l]) => /^body:/.test(l));
    expect(bodies.length).toBeGreaterThan(3);
    // riders are bodies too; the plain ones (not riders) are all before the titan
    const riderIds = new Set(w.creatures.filter((c) => c.rideOn != null).map((c) => c.id));
    for (const [l, i] of bodies) if (!riderIds.has(Number(l.split(':')[1]))) expect(i).toBeLessThan(ti);
  });
  it('draws a titan before its fort, cannons and riders', () => {
    const { w, t, crew } = scene();
    render(w, null);
    const ti = first(new RegExp(`^titan:${t.id}$`));
    expect(first(/^fort:/)).toBeGreaterThan(ti);
    expect(first(/^cannons:/)).toBeGreaterThan(ti);
    for (const b of crew) expect(first(new RegExp(`^body:${b.id}$`))).toBeGreaterThan(last(/^fort:/));
  });
  it('draws effects after every titan', () => {
    const { w } = scene();
    render(w, null);
    expect(first(/^effect:/)).toBeGreaterThan(last(/^titan:/));
  });
  it('draws the selection ring and name after the titan, even for a creature under it', () => {
    const { w, t, blobs } = scene();
    render(w, blobs[0].id);
    const lab = first(new RegExp(`^label:${blobs[0].name}$`));
    expect(lab).toBeGreaterThan(last(/^titan:/));
    expect(lab).toBeGreaterThan(first(new RegExp(`^body:${blobs[0].id}$`)));
    expect(isUnderTitan(blobs[0], [t])).toBe(true);
  });
  it('draws no name label for a creature that is not selected', () => {
    const { w } = scene();
    render(w, null);
    expect(first(/^label:/)).toBe(-1);
  });
  it('puts a smaller titan before a bigger one, and is deterministic', () => {
    const w = lab();
    const big = addTitan(w, 1100, 800); big.genome.size = 20;
    const small = addTitan(w, 1105, 800); small.genome.size = 8;
    const small2 = addTitan(w, 1095, 800); small2.genome.size = 8;
    render(w, null);
    const order = log.filter((l) => /^titan:/.test(l)).slice(0, 3);
    expect(order).toEqual([`titan:${small.id}`, `titan:${small2.id}`, `titan:${big.id}`]);
    const again = (() => { render(w, null); return log.filter((l) => /^titan:/.test(l)).slice(0, 3); })();
    expect(again).toEqual(order);
  });
  it('does not throw with no titans or with two overlapping ones', () => {
    const w = lab();
    addDartPack(w, 1100, 800);
    expect(() => render(w, null)).not.toThrow();
    addTitan(w, 1100, 800); addTitan(w, 1102, 801);
    expect(() => render(w, w.creatures[0].id)).not.toThrow();
  });
});
