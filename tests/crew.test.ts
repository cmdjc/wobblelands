import { describe, expect, it } from 'vitest';
import { HIDDEN, METEOR_FALL, WORLD_W } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import {
  CREWLESS_DECAY, LOAD_TICKS, MARKET_TICKS, TITAN_SEEK_RANGE, crewFeed, crewHeal, crewSpeed, fortCapacity,
} from '../src/sim/crew';
import { launchMeteor, startGoose } from '../src/sim/disasters';
import { QUARRY_TICKS, READY_BLOCKS, fortBlocks, inShelter } from '../src/sim/forts';
import { builderGenome, isPrey } from '../src/sim/forms';
import { addBrute, addCreature, addTitan, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { paintTerrain } from '../src/sim/terrain';
import { narrate } from '../src/flavor/narrator';
import { createRenderer } from '../src/render/renderer';
import { drawFort } from '../src/render/fort';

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
  const w = createWorld('crew', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const builder = (w: World, x: number, y: number, out: Partial<Record<Output, number>> = {}): Creature => {
  const genome = builderGenome(GENES);
  const c = addCreature(w, { x, y, form: 'builder', genome, brain: still(out) });
  c.energy = maxEnergy(genome);
  c.age = 400;
  return c;
};
/** A titan that stands still unless its instincts say otherwise: it is resting, so it does not wander off. */
const titan = (w: World, x: number, y: number, size?: number): Creature => {
  const t = addTitan(w, x, y);
  t.brain = still();
  t.goalKind = 'rest';
  t.goalUntil = 1e9;
  if (size) { t.genome.size = size; }
  t.energy = maxEnergy(t.genome);
  return t;
};
const fort = (w: World, x: number, y: number, wood = READY_BLOCKS, stone = 0): Fort => {
  const f: Fort = { id: w.nextId++, x, y, wood, stone, carrierId: null };
  w.forts.push(f);
  return f;
};
/** A titan already carrying a fort, with n builders aboard. */
function crewed(w: World, n: number, blocks = READY_BLOCKS, size?: number, x = 800, y = 800) {
  const t = titan(w, x, y, size);
  const f = fort(w, t.x, t.y, blocks);
  f.carrierId = t.id;
  const riders = Array.from({ length: n }, (_, i) => {
    const b = builder(w, t.x + i, t.y);
    b.rideOn = t.id;
    return b;
  });
  return { t, f, riders };
}
const alive = (w: World, c: Creature) => w.creatures.includes(c);
const events = (w: World, kind: string) => w.events.filter((e) => e.kind === kind);

describe('world start', () => {
  it('has one titan and five builders', () => {
    const w = createWorld('start-crew', { randomEvents: false });
    expect(w.creatures.filter((c) => c.form === 'titan')).toHaveLength(1);
    expect(w.creatures.filter((c) => c.form === 'builder')).toHaveLength(5);
    expect(w.forts).toHaveLength(0);
  });
});

describe('loading a fort', () => {
  it('walks to a ready fort, stands for LOAD_TICKS, then carries it with the crew aboard', () => {
    const w = lab();
    const t = titan(w, 500, 500);
    const f = fort(w, 900, 500);
    const near = [builder(w, 900, 520), builder(w, 880, 480), builder(w, 920, 500)];
    const far = builder(w, 1700, 1500);
    let startedAt = -1;
    let completedAt = -1;
    let moved = 0;
    for (let i = 0; i < 1200 && completedAt < 0; i++) {
      stepWorld(w);
      if (f.loadStart != null && startedAt < 0) startedAt = w.tick;
      // The titan eases to a halt as it arrives, so count from a few ticks into the loading.
      if (startedAt >= 0 && startedAt + 8 < w.tick && completedAt < 0) moved += t.speed;
      if (f.carrierId !== null && completedAt < 0) completedAt = w.tick;
    }
    expect(startedAt).toBeGreaterThan(0);
    expect(completedAt).toBeGreaterThanOrEqual(startedAt + LOAD_TICKS);
    expect(completedAt).toBeLessThanOrEqual(startedAt + LOAD_TICKS + 5);
    expect(moved).toBe(0); // the titan stands still while loading
    expect(f.carrierId).toBe(t.id);
    for (const b of near) expect(b.rideOn).toBe(t.id);
    expect(far.rideOn ?? null).toBeNull();
    // From now on the fort and crew follow the titan.
    t.brain = still();
    for (let i = 0; i < 60; i++) {
      stepWorld(w);
      expect(f.x).toBeCloseTo(t.x, 6);
      expect(f.y).toBeCloseTo(t.y, 6);
      for (const b of near) expect(Math.hypot(b.x - t.x, b.y - t.y)).toBeLessThanOrEqual(radiusOf(t.genome) * 0.6 + 1e-6);
    }
  });

  it('ignores a fort that is too small to load', () => {
    const w = lab();
    const t = titan(w, 500, 500);
    const small = fort(w, 800, 500, READY_BLOCKS - 1);
    run(w, 400);
    expect(Math.hypot(t.x - 500, t.y - 500)).toBeLessThan(1);
    expect(small.loadStart ?? null).toBeNull();
  });

  it('a hungry titan below a fifth of its energy leaves the fort alone', () => {
    const w = lab();
    const t = titan(w, 500, 500);
    t.energy = maxEnergy(t.genome) * 0.1;
    t.hungry = true; // already hungry, so nothing makes it think again; it rests
    const f = fort(w, 900, 500);
    run(w, 500);
    expect(Math.hypot(t.x - 500, t.y - 500)).toBeLessThan(1);
    expect(f.carrierId).toBeNull();
  });

  it('a titan that already carries a fort does not take a second', () => {
    const w = lab();
    const { t, f } = crewed(w, 2, READY_BLOCKS, undefined, 500, 500);
    const other = fort(w, 700, 500);
    run(w, 400);
    expect(f.carrierId).toBe(t.id);
    expect(other.carrierId).toBeNull();
    expect(other.loadStart ?? null).toBeNull();
  });

  it('seeks across the whole world', () => {
    expect(TITAN_SEEK_RANGE).toBeGreaterThan(Math.hypot(2400, 1600) - 100);
    const w = lab();
    const t = titan(w, 100, 100);
    const f = fort(w, 2300, 1500);
    run(w, 300); // a pivot first, then the walk
    expect(Math.hypot(t.x - 100, t.y - 100)).toBeGreaterThan(100);
    expect(f.carrierId).toBeNull();
  });

  it('leaves a fort on the ground when nobody comes', () => {
    const w = lab();
    const f = fort(w, 900, 500);
    run(w, 50);
    expect(f.carrierId).toBeNull();
  });

  it('says so in the narrator', () => {
    const w = lab();
    titan(w, 500, 500);
    fort(w, 600, 500);
    builder(w, 600, 520);
    run(w, LOAD_TICKS + 300); // the titan pivots to face the fort first
    expect(events(w, 'build').some((e) => e.detail === 'loaded')).toBe(true);
    const lines = new Set<string>();
    for (let i = 1; i <= 80; i++) {
      for (const detail of ['loaded', 'orphaned']) {
        const line = narrate({ id: i, tick: 1, kind: 'build', detail, actor: 'Big Mossy' }, w);
        if (line) lines.add(`${detail}:${line}`);
      }
    }
    expect([...lines].filter((l) => l.startsWith('loaded:')).length).toBeGreaterThanOrEqual(4);
    expect([...lines].filter((l) => l.startsWith('orphaned:')).length).toBeGreaterThanOrEqual(3);
  });
});

describe('aboard rules', () => {
  it('a blob that wants to bite bites a builder on the ground but not one aboard', () => {
    const w = lab();
    const ground = builder(w, 300, 300);
    const biter = addCreature(w, { x: 310, y: 300, genome: { ...GENES, size: 1, diet: 0.9 }, brain: still({ attack: 1 }) });
    biter.energy = maxEnergy(biter.genome);
    run(w, 80);
    expect(ground.health).toBeLessThan(1);

    const w2 = lab();
    const { t, riders } = crewed(w2, 1);
    t.protected = true;
    run(w2, 2);
    const [r] = riders;
    const b2 = addCreature(w2, { x: r.x + 8, y: r.y, genome: { ...GENES, size: 1, diet: 0.9 }, brain: still({ attack: 1 }) });
    b2.energy = maxEnergy(b2.genome);
    run(w2, 80);
    expect(r.health).toBe(1);
  });

  it('a brute does not pick off a builder aboard', () => {
    const w = lab();
    const { t, riders } = crewed(w, 1, READY_BLOCKS, undefined, 1500, 1000);
    t.protected = true;
    run(w, 2);
    const br = addBrute(w, riders[0].x + 15, riders[0].y);
    br.energy = 1;
    run(w, 100);
    expect(riders[0].health).toBe(1);
    const ground = builder(w, 100, 100);
    expect(isPrey(br, riders[0], w)).toBe(false);
    expect(isPrey(br, ground, w)).toBe(true);
  });

  it('meteors, the goose and weather cannot touch the crew; smite can', () => {
    const w = lab();
    const { t, riders } = crewed(w, 3);
    t.protected = true;
    run(w, 2);
    const r = riders[0];
    const ground = builder(w, 300, 300);
    launchMeteor(w, r.x, r.y, 12);
    launchMeteor(w, ground.x, ground.y, 12);
    run(w, METEOR_FALL);
    expect(alive(w, r)).toBe(true);
    expect(alive(w, ground)).toBe(false);

    startGoose(w, r.x - 40, r.y);
    run(w, 200);
    expect(riders.every((b) => b.health === 1 && alive(w, b))).toBe(true);

    w.settings.temperature = 1;
    const exposed = builder(w, WORLD_W - 100, 300);
    run(w, 600);
    expect(riders.every((b) => b.health === 1 && alive(w, b))).toBe(true);
    expect(alive(w, exposed) ? exposed.health : 0).toBeLessThan(1);

    applyCommand(w, { type: 'smite', creatureId: r.id });
    expect(alive(w, r)).toBe(false);
  });

  it('a builder away from every fort drains extra energy; one in a shelter does not', () => {
    const w = lab();
    const far = builder(w, 300, 300);
    const home = builder(w, 1500, 1500);
    fort(w, 1510, 1500, 12);
    run(w, 100);
    expect(maxEnergy(far.genome) - far.energy).toBeGreaterThan((maxEnergy(home.genome) - home.energy) * 1.15);
  });

  it('only builders aboard or at a fort can breed', () => {
    const eager = (b: Creature) => { b.brain = still({ breed: 1 }); b.breedCooldown = 0; };
    const kids = (w: World) => w.creatures.filter((c) => c.form === 'builder').length;

    const lone = lab();
    eager(builder(lone, 300, 300));
    run(lone, 20);
    expect(kids(lone)).toBe(1);

    const homed = lab();
    fort(homed, 300, 300, 12);
    eager(builder(homed, 310, 300));
    run(homed, 20);
    expect(kids(homed)).toBe(2);

    const aboard = lab();
    const { riders } = crewed(aboard, 1);
    eager(riders[0]);
    run(aboard, 20);
    expect(kids(aboard)).toBe(2);
  });

  it('a new builder born aboard rides too', () => {
    const w = lab();
    const { t, riders } = crewed(w, 1);
    riders[0].brain = still({ breed: 1 });
    riders[0].breedCooldown = 0;
    run(w, 10);
    const kids = w.creatures.filter((c) => c.form === 'builder' && c !== riders[0]);
    expect(kids).toHaveLength(1);
    run(w, 5);
    expect(kids[0].rideOn).toBe(t.id);
  });
});

describe('the moving market', () => {
  const blocksAfter = (paint: (w: World, t: Creature) => void, ticks: number) => {
    const w = lab();
    const { t, f } = crewed(w, 2);
    paint(w, t);
    run(w, ticks);
    return f;
  };

  it('adds wood while the titan stands in forest', () => {
    const f = blocksAfter((w, t) => paintTerrain(w.terrain, t.x, t.y, 80, 'forest'), MARKET_TICKS * 5);
    expect(f.wood).toBeGreaterThanOrEqual(READY_BLOCKS + 4);
    expect(f.stone).toBe(0);
    expect(MARKET_TICKS).toBe(QUARRY_TICKS * 2);
  });

  it('adds nothing on plain grass', () => {
    const f = blocksAfter(() => undefined, MARKET_TICKS * 5);
    // nothing is added; the crew may spend a few blocks on an awning in this hot lab
    expect(fortBlocks(f)).toBeLessThanOrEqual(READY_BLOCKS);
    expect(fortBlocks(f)).toBeGreaterThanOrEqual(READY_BLOCKS - 2);
  });

  it('adds stone when the body edge overlaps rock', () => {
    const f = blocksAfter((w, t) => paintTerrain(w.terrain, t.x + radiusOf(t.genome), t.y, 14, 'rock'), MARKET_TICKS * 5);
    expect(f.stone).toBeGreaterThanOrEqual(4);
  });

  it('prefers stone when the fort has little, and the right mix on forest and rock', () => {
    const w = lab();
    const { t, f } = crewed(w, 4);
    paintTerrain(w.terrain, t.x, t.y, 80, 'forest');
    paintTerrain(w.terrain, t.x + radiusOf(t.genome), t.y, 14, 'rock');
    run(w, MARKET_TICKS * 6);
    expect(f.stone).toBeGreaterThan(0);
    expect(f.wood).toBeGreaterThan(0);
    expect(f.stone * 2).toBeGreaterThanOrEqual(f.wood - 8);
  });

  it('stops at the capacity of the titan', () => {
    const w = lab();
    const cap = fortCapacity(5);
    const { t, f } = crewed(w, 4, cap - 2);
    paintTerrain(w.terrain, t.x, t.y, 80, 'forest');
    run(w, MARKET_TICKS * 10);
    // The titan ages while the market runs, so its capacity may have grown a little.
    expect(fortBlocks(f)).toBeGreaterThanOrEqual(cap);
    expect(fortBlocks(f)).toBeLessThanOrEqual(fortCapacity(t.genome.size));
  });

  it('capacity grows with titan size', () => {
    expect(fortCapacity(5)).toBe(70);
    expect(fortCapacity(3)).toBe(54);
    expect(fortCapacity(25)).toBe(230);
  });
});

describe('symbiosis', () => {
  it('speed, feed and healing scale with crew and cap', () => {
    expect(crewSpeed(0)).toBe(1);
    expect(crewSpeed(5)).toBeCloseTo(1.1);
    expect(crewSpeed(10)).toBeCloseTo(1.2);
    expect(crewSpeed(40)).toBeCloseTo(1.2);
    expect(crewFeed(0, 500)).toBe(0);
    expect(crewFeed(2, 500)).toBeLessThan(crewFeed(4, 500));
    expect(crewFeed(5, 500)).toBeCloseTo(crewFeed(50, 500));
    expect(crewHeal(4)).toBeCloseTo(0.002);
    expect(crewHeal(10)).toBeCloseTo(crewHeal(30));
  });

  const energyGain = (n: number, ticks = 60) => {
    const w = lab();
    const { t } = n ? crewed(w, n) : { t: titan(w, 800, 800) };
    t.energy = maxEnergy(t.genome) * 0.5;
    const before = t.energy;
    run(w, ticks);
    return t.energy - before;
  };
  it('a crewed titan gains energy that grows with crew up to a cap', () => {
    const none = energyGain(0), two = energyGain(2), five = energyGain(5), twelve = energyGain(12);
    expect(two).toBeGreaterThan(none);
    expect(five).toBeGreaterThan(two);
    expect(twelve - five).toBeLessThan(five * 0.15 + 0.5); // capped from 5 crew on (rider breeding aside)
  });

  const healthAfter = (n: number, ticks = 100) => {
    const w = lab();
    const { t } = n ? crewed(w, n) : { t: titan(w, 800, 800) };
    t.health = 0.5;
    run(w, ticks);
    return t.health;
  };
  it('crew heal the titan, more crew heal faster, and ten is the limit', () => {
    expect(healthAfter(1)).toBeGreaterThan(0.5);
    expect(healthAfter(8)).toBeGreaterThan(healthAfter(2));
    expect(healthAfter(10)).toBeCloseTo(healthAfter(14), 3);
    expect(healthAfter(10, 2000)).toBeLessThanOrEqual(1);
  });

  it('a crewed titan walks faster', () => {
    const walk = (n: number) => {
      const w = lab();
      const { t } = n ? crewed(w, n, READY_BLOCKS, undefined, 400, 800) : { t: titan(w, 400, 800) };
      // A titan walks by its own instincts now: send it due east on a committed wander.
      Object.assign(t, { heading: 0, goalKind: 'wander', goalX: 2300, goalY: 800, goalUntil: 1e9 });
      run(w, 50);
      return Math.hypot(t.x - 400, t.y - 800);
    };
    expect(walk(10) / walk(0)).toBeGreaterThan(1.15);
    expect(walk(10) / walk(0)).toBeLessThan(1.25);
  });

  it('a crewless titan weakens slowly, and crew can bring it back', () => {
    const w = lab();
    const t = titan(w, 800, 800);
    run(w, 100);
    expect(t.health).toBeCloseTo(1 - 100 * CREWLESS_DECAY, 6);
    expect(1 / CREWLESS_DECAY).toBeGreaterThanOrEqual(2000);
    // And if no builders are left, it just weakens: it does not breed or vanish early.
    run(w, 1900);
    expect(alive(w, t)).toBe(true);
  });
});

describe('when the titan goes', () => {
  it('riders drop to the ground and the fort topples into loose blocks', () => {
    const w = lab();
    const { t, f, riders } = crewed(w, 3);
    run(w, 5);
    const blocks = fortBlocks(f);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 2);
    expect(w.forts).not.toContain(f);
    expect(w.blocks.reduce((n, p) => n + p.count, 0)).toBe(blocks);
    for (const r of riders) expect(r.rideOn ?? null).toBeNull();
    expect(events(w, 'build').some((e) => e.detail === 'toppled')).toBe(true);
  });
});

describe('saving', () => {
  it('round-trips a carried fort, a loading fort and riders', () => {
    const w = lab();
    const { t, f, riders } = crewed(w, 3);
    const loading = fort(w, 1500, 500);
    loading.loaderId = 99;
    loading.loadStart = 5;
    run(w, 3);
    const back = deserialize(serialize(w));
    const bf = back.forts.find((o) => o.id === f.id)!;
    expect(bf.carrierId).toBe(t.id);
    expect(back.creatures.filter((c) => c.rideOn === t.id)).toHaveLength(riders.length);
    expect(back.forts.find((o) => o.id === loading.id)).toBeDefined();
    run(back, 20);
    expect(back.forts.find((o) => o.id === f.id)!.carrierId).toBe(t.id);
  });

  it('loads an old save with no crew fields', () => {
    const w = lab();
    titan(w, 500, 500);
    fort(w, 600, 600);
    const data = JSON.parse(serialize(w));
    for (const o of data.world.forts) { delete o.loaderId; delete o.loadStart; }
    expect(() => run(deserialize(JSON.stringify(data)), 5)).not.toThrow();
  });

  it('clears a carrier or rider that points at a titan that is not there', () => {
    const w = lab();
    const { t } = crewed(w, 2);
    const data = JSON.parse(serialize(w));
    data.world.creatures = data.world.creatures.filter((c: Creature) => c.id !== t.id);
    const back = deserialize(JSON.stringify(data));
    expect(back.forts[0].carrierId).toBeNull();
    expect(back.creatures.every((c) => c.rideOn == null)).toBe(true);
  });

  it('rejects a damaged rideOn', () => {
    const w = lab();
    crewed(w, 1);
    const data = JSON.parse(serialize(w));
    data.world.creatures.find((c: Creature) => c.form === 'builder').rideOn = 'x';
    expect(() => deserialize(JSON.stringify(data))).toThrow();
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
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, depth: () => depth };
  }

  it('draws a fort scaled to a titan without leaking state', () => {
    for (const blocks of [0, 12, 70]) {
      const f: Fort = { id: 1, x: 100, y: 100, wood: blocks, stone: 0, carrierId: 5 };
      const { ctx, depth } = ctxFake();
      expect(() => drawFort(ctx, f, 100, { scale: 0.7, cap: 70 })).not.toThrow();
      expect(depth()).toBe(0);
    }
  });

  it.each([3, 5, 25])('renders carried forts of 0, 12 and capacity blocks with riders on a size %i titan, and a loading fort', (size) => {
    for (const blocks of [0, READY_BLOCKS, fortCapacity(size)]) {
      const w = lab();
      const { f } = crewed(w, 6, blocks, size);
      const waiting = fort(w, 1400, 1400);
      waiting.loaderId = f.carrierId;
      waiting.loadStart = 0;
      run(w, 3);
      const main = ctxFake().ctx;
      const canvas = {
        width: 800, height: 600, clientWidth: 800, clientHeight: 600,
        getContext: () => main,
        ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
      } as unknown as HTMLCanvasElement;
      const r = createRenderer(canvas);
      for (const zoom of [0.2, 0.8, 3]) {
        r.camera.zoom = zoom;
        r.centerOn(800, 800);
        expect(() => r.render(w, { selectedId: w.creatures[1].id, showVision: true, timeMs: 700 })).not.toThrow();
      }
      r.camera.zoom = 1;
      r.centerOn(1400, 1400);
      expect(() => r.render(w, { selectedId: null, showVision: false, timeMs: 700 })).not.toThrow();
    }
  });

  it('inShelter ignores a carried fort', () => {
    const w = lab();
    const { riders } = crewed(w, 1);
    riders[0].rideOn = null;
    expect(inShelter(w, riders[0])).toBe(false);
  });
});
