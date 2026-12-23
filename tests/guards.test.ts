import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Food, Form, Genome, World } from '../src/core/types';
import { applyCommand, cleanCommand } from '../src/sim/commands';
import {
  GUARD_BITE, GUARD_HATCH, GUARD_LEASH, GUARD_MIN_SIZE, GUARD_ORPHAN, GUARD_STRAY, THORN_DAMAGE,
  guardBite, guardCount, isThorned, thornDamage,
} from '../src/sim/guards';
import { FORM_CAP, builderGenome, guardGenome, magpieGenome, pinGenome, bruteGenome, dartGenome } from '../src/sim/forms';
import { GIANT_RADIUS, GROW_TICKS, addGiant, cabbageCap, cabbageRadius, cabbageSize } from '../src/sim/food';
import { addBrute, addCreature, addGuards, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { deserialize, replay, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { narrate, speciesBlurb } from '../src/flavor/narrator';
import { toolInfo } from '../src/ui/helpers';
import { drawCreature, stampCreature, type Pose } from '../src/render/creature';
import { drawFood } from '../src/render/food';
import { createRenderer } from '../src/render/renderer';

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
const still = (out: Partial<Record<Output, number>> = {}) => brain({ thrust: -1, ...out });

const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};

function lab(): World {
  const w = createWorld('guards', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
/** A cabbage of a given size, full of energy. */
function cabbage(w: World, x: number, y: number, size = 3): Food {
  addGiant(w, 'cabbage', x, y);
  const f = w.food[w.food.length - 1];
  f.age = Math.round(((size - 1) / 2) * GROW_TICKS);
  f.energy = cabbageCap(cabbageSize(f.age));
  return f;
}
const guardsOf = (w: World, f?: Food) => w.creatures.filter((c) => c.form === 'guard' && (!f || c.home === f.id));
const blob = (w: World, x: number, y: number, out: Partial<Record<Output, number>> = {}, size = 1) => {
  const c = addCreature(w, { x, y, genome: { ...GENES, size }, brain: still(out) });
  c.energy = maxEnergy(c.genome) * 0.5;
  c.age = 100;
  return c;
};
const guardAt = (w: World, x: number, y: number, home?: Food) => {
  const [g] = addGuards(w, x, y, 1, home?.id);
  g.energy = maxEnergy(g.genome);
  g.age = 100;
  return g;
};

describe('how many guards a cabbage keeps', () => {
  it('has none below size 1.5, one at 1.5 and four at size 3', () => {
    expect(GUARD_MIN_SIZE).toBe(1.5);
    expect(guardCount(1)).toBe(0);
    expect(guardCount(1.49)).toBe(0);
    expect(guardCount(1.5)).toBe(1);
    expect(guardCount(2)).toBe(2);
    expect(guardCount(2.5)).toBe(3);
    expect(guardCount(3)).toBe(4);
    expect(guardCount(12)).toBe(4);
  });

  it('scales the bite and the thorns with the size of the cabbage', () => {
    expect(guardBite(1)).toBeCloseTo(GUARD_BITE);
    expect(guardBite(1.5)).toBeCloseTo(GUARD_BITE);
    expect(guardBite(2.25)).toBeCloseTo(GUARD_BITE * 1.5);
    expect(guardBite(3)).toBeCloseTo(GUARD_BITE * 2);
    expect(guardBite(10)).toBeCloseTo(GUARD_BITE * 2);
    expect(thornDamage(1)).toBe(0);
    expect(thornDamage(2)).toBeCloseTo(THORN_DAMAGE / 2);
    expect(thornDamage(3)).toBeCloseTo(THORN_DAMAGE);
  });
});

describe('the guard form', () => {
  it('is tiny, quick, never sexual, pinned, and in a species of its own', () => {
    const w = lab();
    const c = cabbage(w, 500, 500);
    const g = guardAt(w, 500, 500, c);
    expect(g.genome.size).toBeLessThanOrEqual(0.5);
    expect(g.genome.speed).toBe(1.4);
    expect(g.genome.diet).toBe(0.5);
    expect(g.genome.toxinResist).toBe(0.5);
    expect(g.genome.sexuality).toBe(0);
    expect(FORM_CAP.guard).toBe(24);
    expect(w.species.find((s) => s.id === g.speciesId)?.form).toBe('guard');
    const m = addCreature(w, { x: 100, y: 100, form: 'magpie', genome: magpieGenome(GENES), brain: still() });
    expect(m.speciesId).not.toBe(g.speciesId);
    const pinned = pinGenome('guard', { ...GENES, size: 3, diet: 1, sexuality: 1 });
    expect(pinned.size).toBeLessThanOrEqual(0.5);
    expect(guardGenome(GENES).size).toBeCloseTo(0.5);
  });

  it('does not breed', () => {
    const w = lab();
    const c = cabbage(w, 500, 500);
    const g = guardAt(w, 500, 500, c);
    g.breedCooldown = 0;
    g.age = 5000;
    g.outputs[BRAIN_OUTPUTS.indexOf('breed')] = 1;
    run(w, 30);
    expect(guardsOf(w).length).toBeLessThanOrEqual(2); // at most hatchings from the cabbage, never its own children
    expect(w.creatures.filter((o) => o.parents.length > 0)).toHaveLength(0);
  });
});

describe('hatching', () => {
  it('leaves a baby cabbage (below size 1.5) undefended', () => {
    const w = lab();
    cabbage(w, 500, 500, 1);
    cabbage(w, 900, 500, 1.2);
    run(w, GUARD_HATCH + 10);
    expect(guardsOf(w)).toHaveLength(0);
  });

  it('hatches a size-3 cabbage up to four guards, one every 150 ticks, then stops', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    const counts: number[] = [];
    for (let i = 0; i < 5; i++) {
      run(w, GUARD_HATCH);
      counts.push(guardsOf(w, f).length);
    }
    expect(counts).toEqual([1, 2, 3, 4, 4]);
    run(w, GUARD_HATCH * 3);
    expect(guardsOf(w, f)).toHaveLength(4);
  });

  it('puts a new guard at the cabbage rim, owned by it, and says so once', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    run(w, GUARD_HATCH * 2);
    const gs = guardsOf(w, f);
    expect(gs.length).toBeGreaterThan(0);
    for (const g of gs) expect(dist(g, f)).toBeLessThanOrEqual(cabbageRadius(f) + 5);
    expect(w.events.filter((e) => e.kind === 'guard' && e.detail === 'hatched')).toHaveLength(1);
  });

  it('keeps fewer guards on a smaller cabbage', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 1.6);
    const age = f.age;
    for (let i = 0; i < GUARD_HATCH * 5; i++) { f.age = age; stepWorld(w); }
    expect(guardsOf(w, f)).toHaveLength(1);
  });

  it('waits while the cabbage is eaten below 30% of its cap', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    f.energy = cabbageCap(3) * 0.2;
    run(w, GUARD_HATCH * 2);
    expect(guardsOf(w, f)).toHaveLength(0);
  });

  it('respects the world cap for guards', () => {
    const w = lab();
    for (let i = 0; i < 8; i++) cabbage(w, 700 + (i % 4) * 330, 300 + Math.floor(i / 4) * 900, 3); // mild country: guards left in the far hot east overheat
    run(w, GUARD_HATCH * 6);
    expect(guardsOf(w).length).toBe(FORM_CAP.guard);
  });
});

describe('guarding', () => {
  it('bites a blob in its cabbage zone, harder on a bigger cabbage', () => {
    const lose = (size: number) => {
      const w = lab();
      const f = cabbage(w, 1000, 800, size);
      const r = cabbageRadius(f);
      const b = blob(w, 1000 + r + 10, 800);
      const g = guardAt(w, 1000 + r + 2, 800, f);
      run(w, 1);
      expect(g.mood).toBe('attacking');
      return 1 - b.health;
    };
    const small = lose(1.5), big = lose(3);
    expect(small).toBeCloseTo(GUARD_BITE, 2);
    expect(big).toBeCloseTo(GUARD_BITE * 2, 2);
    expect(big).toBeGreaterThan(small);
  });

  it('chases a blob in its zone until it is dead, credited as guarded', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 2);
    const r = cabbageRadius(f);
    const b = blob(w, 1000 + r + 8, 800);
    b.health = 0.15;
    const gs = [guardAt(w, 1000 - r, 800, f), guardAt(w, 1000, 800 + r, f)];
    run(w, 300);
    expect(w.creatures.includes(b)).toBe(false);
    expect(w.lineage[b.id].cause).toBe('eaten');
    const kill = w.events.find((e) => e.kind === 'kill' && e.detail === 'guarded');
    expect(kill).toBeDefined();
    expect(gs.map((g) => g.id)).toContain(kill!.actorId);
  });

  it('ignores blobs outside the cabbage zone', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    const r = cabbageRadius(f);
    const far = blob(w, 1000 + r + 60, 800);
    guardAt(w, 1000 + r, 800, f);
    run(w, 60);
    expect(far.health).toBe(1);
  });

  it('ignores titans, builders, magpies, brutes, darts and other guards', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    const r = cabbageRadius(f);
    const g = guardAt(w, 1000 + r - 20, 800, f);
    const mk = (form: Form, genome: Genome, dy: number) =>
      addCreature(w, { x: 1000 + r - 30, y: 800 + dy, form, genome, brain: still() });
    const others = [
      addTitan(w, 1000 + r - 60, 800 + 100),
      mk('builder', builderGenome(GENES), 10),
      mk('magpie', magpieGenome(GENES), -10),
      mk('brute', bruteGenome(GENES), 40),
      mk('dart', dartGenome(GENES), -40),
      mk('guard', guardGenome(GENES), 25),
    ];
    for (const o of others) o.protected = true;
    for (let i = 0; i < 80; i++) {
      stepWorld(w);
      expect(g.attackCooldown).toBe(0);
    }
    // (The titan now stands pivoting where it was put, so it stomps the brute: that is not the guard's doing.)
    for (const o of others) if (o.form !== 'brute') expect(o.mood, o.form).not.toBe('hurt');
  });

  it('never strays beyond its leash while chasing', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 2);
    const r = cabbageRadius(f);
    // A fast blob running straight out of the zone.
    const runner = blob(w, 1000 + r + 15, 800, { thrust: 1 });
    runner.genome.speed = 2.5;
    const g = guardAt(w, 1000 + r, 800, f);
    let far = 0;
    for (let i = 0; i < 250; i++) {
      stepWorld(w);
      far = Math.max(far, dist(g, f));
    }
    expect(dist(runner, f)).toBeGreaterThan(r + 200);
    expect(far).toBeLessThanOrEqual(r + GUARD_LEASH + 6);
  });

  it('lives on its cabbage and dies a minute after the cabbage is gone', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    const g = guardAt(w, 1000 + cabbageRadius(f), 800, f);
    g.energy = 3;
    run(w, 400);
    expect(w.creatures.includes(g)).toBe(true);
    expect(g.energy).toBeGreaterThan(3); // the cabbage feeds it
    f.energy = 0;
    run(w, 1);
    expect(w.food.includes(f)).toBe(false);
    run(w, GUARD_ORPHAN - 5);
    expect(w.creatures.includes(g)).toBe(true);
    run(w, 12);
    expect(w.creatures.includes(g)).toBe(false);
    expect(w.lineage[g.id].died).not.toBeNull();
  });

  it('takes a guard dropped with no cabbage a couple of minutes to wander off', () => {
    const w = lab();
    const [g] = addGuards(w, 500, 500, 1);
    g.energy = maxEnergy(g.genome);
    expect(g.home).toBeUndefined();
    run(w, GUARD_STRAY - 20);
    expect(w.creatures.includes(g)).toBe(true);
    run(w, 40);
    expect(w.creatures.includes(g)).toBe(false);
  });
});

describe('titans are friends', () => {
  it('graze a defended cabbage with nothing biting back', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    const r = cabbageRadius(f);
    guardAt(w, 1000 - 40, 800, f);
    guardAt(w, 1000 + 40, 800, f);
    const t = addTitan(w, 1000 + r + 20, 800);
    t.energy = 50;
    const before = f.energy;
    for (let i = 0; i < 150; i++) {
      stepWorld(w);
      expect(t.mood).not.toBe('hurt');
    }
    expect(t.meals).toBeGreaterThan(0);
    expect(f.energy).toBeLessThan(before);
    expect(guardsOf(w).every((g) => g.kills === 0)).toBe(true);
  });
});

describe('thorns', () => {
  it('prick a blob that eats a big cabbage, in proportion to the size', () => {
    const prick = (size: number) => {
      const w = lab();
      const f = cabbage(w, 1000, 800, size);
      const b = blob(w, 1000 + cabbageRadius(f) + 5, 800, { eat: 1 });
      run(w, 1);
      expect(b.meals).toBeGreaterThan(0);
      return 1 - b.health;
    };
    expect(prick(1)).toBeLessThan(0.0001);
    expect(prick(3)).toBeCloseTo(THORN_DAMAGE, 3);
    expect(prick(2)).toBeCloseTo(THORN_DAMAGE / 2, 3);
  });

  it('spare titans, guards, builders and magpies', () => {
    const w = lab();
    const f = (form: Form) => ({ form, genome: GENES, health: 1 }) as Creature;
    expect(isThorned(f('blob'))).toBe(true);
    for (const form of ['titan', 'guard', 'builder', 'magpie'] as const) expect(isThorned(f(form))).toBe(false);
    const c = cabbage(w, 1000, 800, 3);
    const t = addTitan(w, 1000 + cabbageRadius(c) + 20, 800);
    t.energy = 40;
    run(w, 30);
    expect(t.meals).toBeGreaterThan(0);
    expect(t.mood).not.toBe('hurt');
  });

  it('can kill, and the death is recorded as pricked', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    // Blobs in this state would back away; a dart with a healthy appetite does not.
    const b = addCreature(w, { x: 1000 + cabbageRadius(f) + 5, y: 800, form: 'dart', genome: dartGenome(GENES), brain: still({ eat: 1 }) });
    b.energy = 5;
    b.health = 0.005;
    run(w, 3);
    expect(w.creatures.includes(b)).toBe(false);
    expect(w.lineage[b.id].cause).toBe('pricked');
    expect(w.events.some((e) => e.kind === 'death' && e.cause === 'pricked')).toBe(true);
  });

  it('are absent from baby cabbages', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 1);
    const b = blob(w, 1000 + cabbageRadius(f) + 5, 800, { eat: 1 });
    run(w, 20);
    expect(b.meals).toBeGreaterThan(0);
    expect(b.health).toBeGreaterThan(0.999);
  });
});

describe('weak blobs back away', () => {
  it('stop eating a big cabbage when badly hurt, while healthy ones carry on', () => {
    const outcome = (health: number) => {
      const w = lab();
      const f = cabbage(w, 1000, 800, 3);
      const b = blob(w, 1000 + cabbageRadius(f) + 5, 800, { eat: 1 });
      b.health = health;
      b.energy = 20;
      run(w, 25);
      return { b, f, w };
    };
    const weak = outcome(0.3);
    expect(weak.b.meals).toBe(0);
    expect(weak.b.health).toBeGreaterThanOrEqual(0.3);
    expect(dist(weak.b, weak.f) - cabbageRadius(weak.f)).toBeGreaterThan(5);
    expect(outcome(0.9).b.meals).toBeGreaterThan(0);
  });
});

describe('god tool', () => {
  it('cleans a guard spawn command', () => {
    expect(cleanCommand({ type: 'spawn', x: 10, y: 20, form: 'guard' })).toEqual({ type: 'spawn', x: 10, y: 20, form: 'guard' });
  });

  it('drops two guards homed on the nearest cabbage within 200, and announces it', () => {
    const w = lab();
    const near = cabbage(w, 1000, 800, 1);
    cabbage(w, 1100, 800, 1);
    applyCommand(w, { type: 'spawn', x: 1060, y: 800, form: 'guard' });
    const gs = guardsOf(w);
    expect(gs).toHaveLength(2);
    expect(gs.every((g) => g.home === w.food[1].id)).toBe(true);
    expect(near.id).not.toBe(w.food[1].id);
    expect(w.events.some((e) => e.kind === 'god' && e.detail === 'guards')).toBe(true);
    expect(w.commandLog).toHaveLength(1);
  });

  it('drops homeless guards when no cabbage is within 200', () => {
    const w = lab();
    cabbage(w, 1000, 800, 1);
    applyCommand(w, { type: 'spawn', x: 1500, y: 800, form: 'guard' });
    expect(guardsOf(w).every((g) => g.home === undefined)).toBe(true);
  });

  it('refuses at the guard cap and at the creature cap', () => {
    const w = lab();
    for (let i = 0; i < 12; i++) applyCommand(w, { type: 'spawn', x: 300 + i * 50, y: 300, form: 'guard' });
    expect(guardsOf(w)).toHaveLength(24);
    applyCommand(w, { type: 'spawn', x: 100, y: 100, form: 'guard' });
    expect(guardsOf(w)).toHaveLength(24);
    expect(w.commandLog).toHaveLength(12);
    const w2 = lab();
    w2.settings.maxCreatures = 1;
    applyCommand(w2, { type: 'spawn', x: 100, y: 100, form: 'guard' });
    expect(guardsOf(w2)).toHaveLength(0);
  });
});

describe('saving and replaying', () => {
  it('keeps the home of a guard', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    const g = guardAt(w, 1000, 800, f);
    const copy = deserialize(serialize(w));
    expect(copy.creatures.find((c) => c.id === g.id)?.home).toBe(f.id);
    expect(copy.creatures.find((c) => c.id === g.id)?.form).toBe('guard');
  });

  it('rejects a home that is not an id', () => {
    const w = lab();
    guardAt(w, 100, 100, cabbage(w, 1000, 800, 3));
    const bad = JSON.parse(serialize(w));
    bad.world.creatures[0].home = 'cabbage';
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
  });

  it('loads an old save with no guards and still steps', () => {
    const w = lab();
    addBrute(w, 500, 500);
    const copy = deserialize(serialize(w));
    stepWorld(copy);
    expect(copy.creatures).toHaveLength(1);
  });

  it('loads the new death cause and event kind', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    const b = addCreature(w, { x: 1000 + cabbageRadius(f) + 5, y: 800, form: 'dart', genome: dartGenome(GENES), brain: still({ eat: 1 }) });
    b.energy = 5;
    b.health = 0.005;
    run(w, 5);
    expect(w.events.some((e) => e.cause === 'pricked')).toBe(true);
    expect(() => deserialize(serialize(w))).not.toThrow();
  });

  it('replays to an identical world', () => {
    const w = createWorld('guard-replay', { initialCreatures: 60 });
    applyCommand(w, { type: 'giant', x: 700, y: 500, giant: 'cabbage' });
    applyCommand(w, { type: 'fertilise', x: 705, y: 505 });
    run(w, 300);
    applyCommand(w, { type: 'spawn', x: 720, y: 520, form: 'guard' });
    run(w, 400);
    expect(w.creatures.some((c) => c.form === 'guard')).toBe(true);
    const again = replay(w.seed, w.initialSettings, w.commandLog, w.tick);
    expect(serialize(again)).toBe(serialize(w));
  });
});

describe('drawing', () => {
  function ctxFake() {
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
          return undefined;
        };
      },
      set: (t, k, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, depth: () => depth };
  }
  const g = guardGenome(GENES);
  const pose = (over: Partial<Pose> = {}): Pose => ({
    r: 4, heading: 0.7, phase: 1.3, gait: 0.5, mood: 'idle', lod: 2, youth: 0, health: 1, form: 'guard', ...over,
  });

  it.each([0, 1, 2] as const)('draws a guard at lod %i, resting, biting and hurt', (lod) => {
    for (const over of [{}, { mood: 'attacking' as const }, { health: 0.1 }, { youth: 1 }]) {
      const { ctx, depth } = ctxFake();
      expect(() => drawCreature(ctx, g, pose({ lod, ...over }), {})).not.toThrow();
      expect(depth()).toBe(0);
      const keys: string[] = [];
      const sprites = (k: string, _e: number, paint: (c: CanvasRenderingContext2D) => void) => { keys.push(k); paint(ctxFake().ctx); return {} as HTMLCanvasElement; };
      expect(() => stampCreature(ctxFake().ctx, sprites, g, pose({ lod, ...over }), {})).not.toThrow();
      if (lod > 0) expect(keys[0]).toContain('|guard|');
    }
  });

  it('draws cabbages of every size, with thorns, at every zoom', () => {
    const w = lab();
    for (const size of [1, 1.4, 1.61, 2, 2.6, 3, 12]) {
      const f = cabbage(w, 1000, 800, Math.min(size, 3));
      if (size > 3) f.age = GROW_TICKS * 3;
    }
    const sprites = (() => ({ width: 1, height: 1 })) as never;
    for (const zoom of [0.1, 0.3, 0.5, 1, 3, 8]) {
      const { ctx, depth } = ctxFake();
      expect(() => drawFood(ctx, sprites, w.food, zoom, 1234)).not.toThrow();
      expect(depth()).toBe(0);
    }
  });

  it('renders a world with a guarded cabbage at several zooms', () => {
    const w = lab();
    const f = cabbage(w, 1000, 800, 3);
    const r = cabbageRadius(f);
    for (let i = 0; i < 4; i++) guardAt(w, 1000 + Math.cos(i) * r, 800 + Math.sin(i) * r, f);
    blob(w, 1000 + r + 10, 800);
    cabbage(w, 1800, 800, 1);
    const main = ctxFake().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600,
      getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const rd = createRenderer(canvas);
    for (const zoom of [0.2, 0.6, 3, 8]) {
      rd.camera.zoom = zoom;
      rd.centerOn(1000, 800);
      expect(() => rd.render(w, { selectedId: guardsOf(w)[0].id, showVision: true, timeMs: 500 })).not.toThrow();
    }
  });
});

describe('words and buttons', () => {
  const voice = (kind: string, detail: string, extra: object = {}) => {
    const w = lab();
    const lines = new Set<string>();
    for (let i = 1; i <= 160; i++) {
      const line = narrate({ id: i, tick: 1, kind: kind as never, detail, actor: 'Pip', target: 'Bud', ...extra }, w);
      if (line) lines.add(line);
    }
    return [...lines];
  };

  it('has lines for the tool, hatching, guarded kills and thorn deaths', () => {
    expect(voice('god', 'guards').length).toBeGreaterThanOrEqual(4);
    expect(voice('guard', 'hatched').length).toBeGreaterThanOrEqual(4);
    expect(voice('kill', 'guarded').length).toBeGreaterThanOrEqual(4);
    expect(voice('death', '', { cause: 'pricked' }).length).toBeGreaterThanOrEqual(4);
  });

  it('describes the species and the tool', () => {
    const w = lab();
    const g = guardAt(w, 100, 100);
    const blurb = speciesBlurb(w.species.find((s) => s.id === g.speciesId)!, w);
    expect(blurb.toLowerCase()).toContain('guard');
    expect(toolInfo({ type: 'guards' }).label).toBe('Guards');
    expect(toolInfo({ type: 'guards' }).icon).toBeTruthy();
    expect(GIANT_RADIUS).toBe(52);
  });
});
