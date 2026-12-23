import { CREWLESS_DECAY } from '../src/sim/crew';
import { describe, expect, it } from 'vitest';
import { TERRAIN } from '../src/core/types';
import type { Creature, World } from '../src/core/types';
import { applyCommand, cleanCommand } from '../src/sim/commands';
import {
  TITAN_MAX_SIZE, TITAN_MIN_SIZE, TITAN_SIZE, TITAN_STOMP, mobNeeded, pinGenome, stompDamage, titanSpeedScale, titanUpkeep,
} from '../src/sim/forms';
import { addBrute, addTitan, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { visionRange } from '../src/sim/senses';
import { drawCreature, stampCreature, type Pose } from '../src/render/creature';

function lab(): World {
  const w = createWorld('titan-size', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const alive = (w: World, c: Creature) => w.creatures.includes(c);
import { narrate } from '../src/flavor/narrator';

const titanOf = (w: World) => w.creatures.find((c) => c.form === 'titan')!;

describe('titan size range', () => {
  it('exports the range around the default', () => {
    expect([TITAN_MIN_SIZE, TITAN_SIZE, TITAN_MAX_SIZE]).toEqual([3, 5, 25]);
  });

  it('pinGenome clamps titans to the range instead of forcing the default', () => {
    const g = addTitan(lab(), 500, 500).genome;
    expect(pinGenome('titan', { ...g, size: 12 }).size).toBe(12);
    expect(pinGenome('titan', { ...g, size: 99 }).size).toBe(25);
    expect(pinGenome('titan', { ...g, size: 0.5 }).size).toBe(3);
  });

  it('a clone keeps the size', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 17 });
    applyCommand(w, { type: 'clone', creatureId: t.id });
    expect(w.creatures.filter((c) => c.form === 'titan').map((c) => c.genome.size)).toEqual([17, 17]);
  });

  it('survives a save at size 20 and rejects a saved size of 30', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 20 });
    expect(deserialize(serialize(w)).creatures[0].genome.size).toBe(20);
    const bad = JSON.parse(serialize(w));
    bad.world.creatures[0].genome.size = 30;
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
  });
});

describe('resize command', () => {
  it('resizes a living titan, clamping size and energy', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    t.energy = maxEnergy(t.genome);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 12 });
    expect(t.genome.size).toBe(12);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 400 });
    expect(t.genome.size).toBe(25);
    t.energy = maxEnergy(t.genome);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: -4 });
    expect(t.genome.size).toBe(3);
    expect(t.energy).toBe(maxEnergy(t.genome));
    expect(w.commandLog.filter((e) => e.command.type === 'resize')).toHaveLength(3);
  });

  it('ignores non-titans and dead ids without logging', () => {
    const w = lab();
    const brute = addBrute(w, 500, 500);
    const before = brute.genome.size;
    applyCommand(w, { type: 'resize', creatureId: brute.id, size: 10 });
    applyCommand(w, { type: 'resize', creatureId: 9999, size: 10 });
    expect(brute.genome.size).toBe(before);
    expect(w.commandLog).toHaveLength(0);
  });

  it('is cleaned: ids must be integers, size finite and clamped', () => {
    expect(cleanCommand({ type: 'resize', creatureId: 3, size: 10 })).toEqual({ type: 'resize', creatureId: 3, size: 10 });
    expect(cleanCommand({ type: 'resize', creatureId: 3, size: 999 })).toEqual({ type: 'resize', creatureId: 3, size: 25 });
    expect(cleanCommand({ type: 'resize', creatureId: 3, size: 0 })).toEqual({ type: 'resize', creatureId: 3, size: 3 });
    expect(cleanCommand({ type: 'resize', creatureId: 3.5, size: 10 })).toBeNull();
    expect(cleanCommand({ type: 'resize', creatureId: 3, size: NaN })).toBeNull();
    expect(cleanCommand({ type: 'resize', creatureId: 3 })).toBeNull();
  });

  it('has narrator lines', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 9 });
    const event = w.events.find((e) => e.kind === 'god' && e.detail === 'resize')!;
    expect(event).toBeDefined();
    const lines = new Set<string>();
    for (let id = 1; id < 80; id++) {
      const line = narrate({ ...event, id }, w);
      if (line) lines.add(line);
    }
    expect(lines.size).toBeGreaterThanOrEqual(4);
    expect([...lines].every((l) => !l.includes('unknown'))).toBe(true);
  });
});

describe('size effects', () => {
  it('speed falls steeply with size: a third at 25, slower still for the grandfather, a baby near the default', () => {
    expect(titanSpeedScale(TITAN_SIZE)).toBe(1);
    expect(titanSpeedScale(25)).toBeGreaterThan(0.13);
    expect(titanSpeedScale(25)).toBeLessThan(0.17);
    expect(titanSpeedScale(37)).toBeLessThan(titanSpeedScale(25));
    expect(titanSpeedScale(3)).toBeGreaterThan(1);
    expect(titanSpeedScale(3)).toBeLessThan(1.4);
  });

  it('big titans walk slower in the sim', () => {
    const go = (size: number) => {
      const w = lab();
      const t = addTitan(w, 200, 800);
      applyCommand(w, { type: 'resize', creatureId: t.id, size });
      t.heading = 0;
      t.energy = maxEnergy(t.genome);
      run(w, 50);
      return t.x;
    };
    expect(go(20) - 200).toBeLessThan((go(5) - 200) * 0.8);
  });

  it('upkeep share shrinks with size but the absolute cost grows', () => {
    expect(titanUpkeep(TITAN_SIZE)).toBeCloseTo(0.3);
    expect(titanUpkeep(25)).toBeLessThan(titanUpkeep(5));
    const absolute = (s: number) => titanUpkeep(s) * s * s;
    expect(absolute(25)).toBeGreaterThan(absolute(12));
    expect(absolute(12)).toBeGreaterThan(absolute(5));
  });

  it('mobNeeded grows with size, minimum 3', () => {
    expect([3, 5, 12, 25].map(mobNeeded)).toEqual([6, 10, 24, 50]);
    expect(mobNeeded(0.5)).toBe(3);
  });

  it('stompDamage scales with size between 0.6x and 3x', () => {
    expect(stompDamage(TITAN_SIZE)).toBeCloseTo(TITAN_STOMP);
    expect(stompDamage(3)).toBeCloseTo(TITAN_STOMP * 0.6);
    expect(stompDamage(25)).toBeCloseTo(TITAN_STOMP * 3);
    expect(stompDamage(12)).toBeCloseTo(TITAN_STOMP * 2.4);
  });

  it('vision includes the body radius', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    const small = visionRange(t);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 25 });
    expect(radiusOf(t.genome)).toBe(225);
    expect(visionRange(t)).toBeGreaterThanOrEqual(225 + 120 * t.genome.sense);
    expect(visionRange(t)).toBeGreaterThan(small);
  });

  it('a size-25 titan stomps a brute touching its edge', () => {
    const w = lab();
    const t = addTitan(w, 1000, 800);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 25 });
    const brute = addBrute(w, 1000 + 225 + radiusOf(addBruteGenome(w)) + 2, 800);
    brute.genome.speed = 0.05;
    run(w, 400);
    expect(alive(w, brute)).toBe(false);
    expect(titanOf(w).health).toBeCloseTo(1 - 400 * CREWLESS_DECAY, 6);
  });
});

function addBruteGenome(w: World) {
  const b = addBrute(w, 10, 10);
  w.creatures = w.creatures.filter((c) => c !== b);
  return b.genome;
}

describe('big titan art', () => {
  function ctxFake() {
    const state: Record<string | symbol, unknown> = {};
    return new Proxy(state, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return (...args: unknown[]) => {
          for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
          if (prop === 'arc' && (args[2] as number) < 0) throw new Error('negative radius');
          if (prop === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0)) throw new Error('negative radius');
          if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
          return undefined;
        };
      },
    }) as unknown as CanvasRenderingContext2D;
  }
  const moods = ['idle', 'eating', 'attacking', 'hurt'] as const;

  it.each([3, 5, 12, 25])('draws a size-%i titan at every level of detail', (size) => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    const g = { ...t.genome, size };
    const sprites = (_k: string, _e: number, paint: (c: CanvasRenderingContext2D) => void) => {
      paint(ctxFake());
      return {} as HTMLCanvasElement;
    };
    for (const lod of [0, 1, 2] as const) {
      for (const mood of moods) {
        for (const hunger of [0, 0.5, 1]) {
          const pose: Pose = {
            r: 9 * size, heading: 1, phase: 12.3 + hunger * 40, gait: 0.5, mood, lod, youth: 0, health: 1,
            form: 'titan', seed: 7, hunger,
          };
          expect(() => drawCreature(ctxFake(), g, pose, {})).not.toThrow();
          expect(() => stampCreature(ctxFake(), sprites, g, pose, {})).not.toThrow();
        }
      }
    }
    expect(() => drawCreature(ctxFake(), g, { r: 40, heading: 0, phase: 0, gait: 0, mood: 'idle', lod: 2, youth: 0, health: 1, form: 'titan' })).not.toThrow();
  });
});
