import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome } from '../src/core/types';
import { READY_BLOCKS } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { createWorld, stepWorld } from '../src/sim/sim';
import { localTemperature } from '../src/sim/season';
import { deserialize, serialize } from '../src/sim/save';
import {
  CLEAN_LEVEL, DRAIN_ENERGY, GRIME_GROW, GRIME_STEP, PEST_HARM, WET_RAIN, WET_SWAMP, cleanSpot, updateGrime,
} from '../src/sim/grime';
import { CLEAN_START, SCRUB_GRIME, cleanTeamSize, updateCleaners } from '../src/sim/cleaners';
import { crewLine } from '../src/ui/inspect';

type Output = (typeof BRAIN_OUTPUTS)[number];
function brain(out: Partial<Record<Output, number>> = {}): number[] {
  const hiddenRow = BRAIN_INPUTS.length + HIDDEN + 1;
  const size = hiddenRow * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length;
  const w = new Array<number>(size).fill(0);
  BRAIN_OUTPUTS.forEach((name, o) => {
    const rest = name === 'turn' ? 0 : -4;
    w[hiddenRow * HIDDEN + o * (HIDDEN + 1) + HIDDEN] = out[name] === undefined ? rest : out[name] * 4;
  });
  return w;
}
const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};

/** A bare grass world with a still titan carrying a fort and n builders aboard, at the given local temperature. */
function lab(n: number, temperature = 0, seed = 'cleaners') {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  const t = addTitan(w, 2000, 800);
  w.settings.temperature = 0;
  w.settings.temperature = temperature - localTemperature(w, t.x, t.y);
  t.genome.size = 5;
  t.brain = brain({ thrust: -1 });
  t.goalKind = 'rest';
  t.goalUntil = 1e9;
  t.energy = maxEnergy(t.genome);
  const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood: READY_BLOCKS, stone: 0, carrierId: t.id };
  w.forts.push(f);
  const riders: Creature[] = [];
  for (let i = 0; i < n; i++) {
    const genome = builderGenome(GENES);
    const b = addCreature(w, { x: t.x + i, y: t.y, form: 'builder', genome, brain: brain({ thrust: -1 }) });
    b.energy = maxEnergy(genome);
    b.age = 400;
    b.rideOn = t.id;
    riders.push(b);
  }
  return { w, t, f, riders };
}
const cleaners = (riders: Creature[]) => riders.filter((b) => b.job === 'clean');
const run = (w: ReturnType<typeof lab>['w'], ticks: number, each?: () => void) => { for (let i = 0; i < ticks; i++) { each?.(); stepWorld(w); } };

describe('grime', () => {
  it('builds with age, and faster on swamp and in the rain', () => {
    const dry = lab(0), swamp = lab(0), rainy = lab(0);
    swamp.w.terrain.cells.fill(TERRAIN.indexOf('swamp'));
    rainy.w.effects.push({ kind: 'rain', x: rainy.t.x, y: rainy.t.y, radius: 500, age: 0, duration: 1e9 });
    for (const l of [dry, swamp, rainy]) { l.t.grime = 0; l.w.tick = 0; for (let i = 0; i < 100; i++) { l.w.tick += GRIME_STEP; updateGrime(l.w); } }
    expect(dry.t.grime).toBeCloseTo(GRIME_GROW * 1000, 6);
    expect(swamp.t.grime).toBeCloseTo(GRIME_GROW * 1000 * WET_SWAMP, 6);
    expect(rainy.t.grime).toBeCloseTo(GRIME_GROW * 1000 * WET_RAIN, 6);
  });

  it('never leaves 0..1', () => {
    const { w, t } = lab(0);
    t.grime = 0.999; t.pests = 0.999;
    for (let i = 0; i < 50; i++) { w.tick += GRIME_STEP; updateGrime(w); }
    expect(t.grime).toBeLessThanOrEqual(1);
    expect(t.pests).toBeLessThanOrEqual(1);
  });

  it('a magpie over the titan leaves droppings and makes the news once', () => {
    const { w, t } = lab(0);
    t.grime = 0;
    const m = addCreature(w, { x: t.x, y: t.y, form: 'magpie', genome: { ...GENES }, brain: brain({ thrust: -1 }) });
    let seen = 0;
    for (let i = 0; i < 40; i++) { m.x = t.x; m.y = t.y; w.tick += GRIME_STEP; updateGrime(w); }
    seen = w.events.filter((e) => e.detail === 'droppings').length;
    expect(t.grime!).toBeGreaterThan(GRIME_GROW * 400 + 0.01);
    expect(seen).toBe(1);
  });

  it('pests move in on a dirty titan, drain it, and are shed by a clean one', () => {
    const dirty = lab(0), clean = lab(0);
    dirty.t.grime = 0.9; dirty.t.pests = 0.9; clean.t.grime = 0; clean.t.pests = 0.9;
    const e0 = dirty.t.energy, h0 = dirty.t.health;
    dirty.t.health = 0.8; clean.t.health = 0.8;
    for (const l of [dirty, clean]) for (let i = 0; i < 100; i++) { l.t.energy = e0 * 0.5; l.w.tick += GRIME_STEP; updateGrime(l.w); }
    // dirty: lost energy and health to the parasites; clean: shed pests and regenerated
    expect(dirty.t.energy).toBeLessThan(e0 * 0.5);
    expect(dirty.t.health).toBeLessThan(0.8);
    expect(h0).toBe(1);
    expect(clean.t.pests!).toBeLessThan(0.9);
    expect(clean.t.health).toBeGreaterThan(0.8);
    expect(clean.t.energy).toBeGreaterThan(e0 * 0.5);
  });

  it('the drain is small: a full load costs a titan a fraction of a percent of its energy per 100 ticks', () => {
    expect(DRAIN_ENERGY * 100).toBeLessThan(0.005);
    expect(PEST_HARM).toBeGreaterThan(CLEAN_LEVEL);
  });
});

describe('cleaning crews', () => {
  it('form on a dirty titan with a crew, and not on a clean one or a crew too small', () => {
    const a = lab(8), b = lab(8), c = lab(3);
    a.t.grime = CLEAN_START + 0.05;
    b.t.grime = 0.05;
    c.t.grime = 0.8;
    for (const l of [a, b, c]) run(l.w, 5);
    expect(cleaners(a.riders).length).toBe(cleanTeamSize(8));
    expect(cleaners(b.riders).length).toBe(0);
    expect(cleaners(c.riders).length).toBe(0);
    expect(cleanTeamSize(8)).toBe(2);
    expect(cleanTeamSize(20)).toBe(5);
  });

  it('scrub the grime and pests away, then stand down and announce it', () => {
    const { w, t, riders } = lab(8);
    t.grime = 0.5; t.pests = 0.4;
    for (let i = 0; i < 3000 && (i < 50 || cleaners(riders).length > 0); i++) { t.energy = maxEnergy(t.genome); stepWorld(w); }
    expect(t.grime!).toBeLessThan(0.1);
    expect(t.pests!).toBeLessThan(0.05);
    expect(cleaners(riders).length).toBe(0);
    expect(riders.every((b) => b.crewId === undefined && (b.work ?? 0) <= 0)).toBe(true);
    expect(w.events.some((e) => e.detail === 'clean')).toBe(true);
    expect(w.events.some((e) => e.detail === 'clean-done')).toBe(true);
  });

  it('cleaners walk out to the flanks of the titan', () => {
    const { w, t, riders } = lab(8);
    t.grime = 0.9; t.grime = 0.9;
    run(w, 200, () => { t.grime = 0.9; });
    const team = cleaners(riders);
    expect(team.length).toBe(2);
    const spot = cleanSpot(0);
    expect(Math.abs(spot.fv)).toBeGreaterThan(0.5);
    const off = team.map((b) => Math.hypot(b.x - t.x, b.y - t.y));
    expect(Math.min(...off)).toBeGreaterThan(5);
    expect(w.effects.some((e) => e.kind === 'rope')).toBe(true);
    expect(w.effects.some((e) => e.kind === 'drops')).toBe(true);
  });

  it('maintenance comes first: heavy wear calls the cleaners to the wall, and a mending team keeps its riders', () => {
    const { w, t, f, riders } = lab(8);
    t.grime = 0.9;
    run(w, 100, () => { t.grime = 0.9; });
    expect(cleaners(riders).length).toBe(2);
    f.wear = 0.6;
    run(w, 60, () => { t.grime = 0.9; });
    expect(cleaners(riders).length).toBe(0);
    expect(f.wear).toBeGreaterThan(0.3);
    expect(riders.filter((b) => b.job === 'maintain').length).toBeGreaterThanOrEqual(4);
    expect(riders.filter((b) => b.job === 'maintain').every((b) => b.id <= riders[4].id)).toBe(true);
  });

  it('light wear and dirt together: mending and cleaning both get riders', () => {
    const { w, t, f, riders } = lab(9);
    t.grime = 0.9;
    f.wear = 0.1;
    run(w, 30, () => { t.grime = 0.9; f.wear = 0.1; });
    expect(riders.filter((b) => b.job === 'maintain').length).toBeGreaterThanOrEqual(3);
    expect(cleaners(riders).length).toBeGreaterThanOrEqual(2);
  });

  it('do not start at a weather extreme, and rest through one that arrives (keeping the job)', () => {
    const hot = lab(8, 0.6);
    hot.t.grime = 0.9;
    run(hot.w, 100, () => { hot.t.grime = 0.9; });
    expect(cleaners(hot.riders).length).toBe(0);
    const { w, t, riders } = lab(8, 0);
    t.grime = 0.9;
    run(w, 200, () => { t.grime = 0.9; });
    expect(cleaners(riders).length).toBe(2);
    const before = t.grime;
    w.settings.temperature = 0.7 - localTemperature(w, t.x, t.y) + w.settings.temperature;
    run(w, 200, () => { t.energy = maxEnergy(t.genome); t.health = 1; });
    expect(cleaners(riders).length).toBe(2); // waiting it out
    expect(t.grime!).toBeGreaterThan(before! - 0.001); // nothing scrubbed (the grime only grows)
    for (const b of cleaners(riders)) expect(Math.hypot(b.x - t.x, b.y - t.y)).toBeLessThan(40 * 5);
  });

  it('rope in while the titan walks or pivots, and resume when it halts', () => {
    const { w, t, riders } = lab(8);
    t.grime = 0.9;
    run(w, 200, () => { t.grime = 0.9; });
    // the sim sets a titan's speed itself each step, so drive the cleaners' own update with the titan's state set by hand
    const scrubbed = (ticks: number, moving: () => void) => {
      const start = t.grime!;
      for (let i = 0; i < ticks; i++) { moving(); w.tick++; updateCleaners(w); }
      return start - t.grime!;
    };
    const walked = scrubbed(100, () => { t.speed = 0.15; });
    expect(walked).toBeLessThan(SCRUB_GRIME * 10);
    const pivoted = scrubbed(100, () => { t.pivoting = true; t.speed = 0; });
    expect(pivoted).toBeLessThan(SCRUB_GRIME * 10);
    t.pivoting = false;
    const standing = scrubbed(300, () => { t.speed = 0; });
    expect(standing).toBeGreaterThan(SCRUB_GRIME * 100);
    expect(cleaners(riders).length).toBe(2);
  });
});

describe('cleaners survive', () => {
  it('keep the rider ration: nobody starves or is lost over a long scrub', () => {
    const { w, t, riders } = lab(8);
    t.grime = 0.95;
    run(w, 6000, () => { t.grime = Math.max(t.grime ?? 0, 0.9); t.energy = maxEnergy(t.genome); });
    expect(cleaners(riders).length).toBe(2);
    for (const b of riders) {
      expect(w.creatures).toContain(b);
      expect(b.rideOn).toBe(t.id);
      expect(b.health).toBeGreaterThan(0.5);
      expect(b.energy).toBeGreaterThan(1);
    }
  });
});

describe('determinism, save and inspector', () => {
  const play = () => {
    const { w, t, riders } = lab(8, 0, 'det');
    t.grime = 0.6;
    run(w, 800);
    return JSON.stringify([w.creatures.map((c) => [c.id, c.x, c.y, c.energy, c.grime, c.pests, c.job]), w.events.length, riders.length]);
  };
  it('is deterministic', () => { expect(play()).toBe(play()); });

  it('round trips grime and pests, and an old save without them loads as clean', () => {
    const { w, t } = lab(8);
    t.grime = 0.42; t.pests = 0.13;
    const back = deserialize(serialize(w));
    const t2 = back.creatures.find((c) => c.id === t.id)!;
    expect(t2.grime).toBeCloseTo(0.42, 9);
    expect(t2.pests).toBeCloseTo(0.13, 9);
    const old = JSON.parse(serialize(lab(4).w));
    for (const c of old.world.creatures) { delete c.grime; delete c.pests; }
    const loaded = deserialize(JSON.stringify(old));
    const tt = loaded.creatures.find((c) => c.form === 'titan')!;
    expect(tt.grime ?? 0).toBe(0);
    run(loaded, 20);
    expect(loaded.creatures.every((c) => (c.grime ?? 0) >= 0)).toBe(true);
    const bad = JSON.parse(serialize(w));
    bad.world.creatures.find((c: Creature) => c.id === t.id).grime = 7;
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
  });

  it('the inspector tells the grime and the cleaners', () => {
    const { w, t, riders } = lab(8);
    t.grime = 0.6;
    run(w, 20, () => { t.grime = 0.6; });
    expect(crewLine(w, t)).toMatch(/grime 6\d%, 2 cleaners/);
    expect(crewLine(w, cleaners(riders)[0])).toMatch(/cleaner/);
    const spotless = lab(0);
    expect(crewLine(spotless.w, spotless.t)).not.toMatch(/grime/);
  });
});

describe('rendering', () => {
  it('draws grime, pests and cleaners at every detail level without a stray save or a bad number', async () => {
    const { drawCreature, stampCreature } = await import('../src/render/creature');
    const { createSpriteCache } = await import('../src/render/sprites');
    const { BODY_PER_SIZE } = await import('../src/sim/forts');
    const fake = () => {
      let depth = 0;
      const ctx = new Proxy({} as Record<string | symbol, unknown>, {
        get(target, prop) {
          if (prop in target) return target[prop];
          return (...args: unknown[]) => {
            for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
            if (prop === 'save') depth++;
            if (prop === 'restore') depth--;
            if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
            return undefined;
          };
        },
      }) as unknown as CanvasRenderingContext2D;
      return { ctx, depth: () => depth };
    };
    const { t } = lab(0);
    const sprites = createSpriteCache({ createElement: () => ({ width: 0, height: 0, getContext: () => fake().ctx }) } as unknown as Document);
    for (const [grime, pests] of [[0, 0], [0.2, 0], [0.6, 0.5], [1, 1]]) {
      for (const lod of [0, 1, 2] as const) {
        const { ctx, depth } = fake();
        const p = { r: BODY_PER_SIZE * 5, heading: 0.4, phase: 2, gait: 0, mood: 'idle', lod, youth: 0, health: 1, form: 'titan', seed: 4, grime, pests } as const;
        if (lod === 2) drawCreature(ctx, t.genome, p, {}); else stampCreature(ctx, sprites, t.genome, p, {});
        expect(depth()).toBe(0);
      }
    }
    for (const lod of [0, 1, 2] as const) {
      const { ctx, depth } = fake();
      const b = builderGenome(GENES);
      const p = { r: 7, heading: 0, phase: 1.1, gait: 0, mood: 'idle', lod, youth: 0, health: 1, form: 'builder', cleaning: true } as const;
      if (lod === 2) drawCreature(ctx, b, p, {}); else stampCreature(ctx, sprites, b, p, {});
      expect(depth()).toBe(0);
    }
  });

  it('the world renderer draws a dirty titan with cleaners at work, near and far', async () => {
    const { createRenderer } = await import('../src/render/renderer');
    const { w, t } = lab(8);
    t.grime = 0.8; t.pests = 0.6;
    run(w, 120, () => { t.grime = 0.8; });
    const fakeCtx = () => new Proxy({} as Record<string | symbol, unknown>, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return (...args: unknown[]) => {
          for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
          if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
          return undefined;
        };
      },
    }) as unknown as CanvasRenderingContext2D;
    const main = fakeCtx();
    const canvas = {
      width: 900, height: 600, clientWidth: 900, clientHeight: 600, getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx() }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    r.centerOn(t.x, t.y);
    for (const zoom of [0.05, 0.1, 0.13, 1, 3]) {
      r.camera.zoom = zoom;
      for (let i = 0; i < 5; i++) {
        stepWorld(w);
        expect(() => r.render(w, { selectedId: t.id, showVision: false, timeMs: i * 16.7 })).not.toThrow();
      }
    }
  });
});
