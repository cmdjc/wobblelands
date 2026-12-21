import { describe, expect, it } from 'vitest';
import { CELL, COLS, HIDDEN, MAX_STATS, ROWS, STAT_INTERVAL } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Genome, TerrainKind, World } from '../src/core/types';
import { addFood, PLANT_ENERGY } from '../src/sim/food';
import { depositScent } from '../src/sim/scent';
import {
  addCreature, killCreature, maxAge, maxEnergy, pruneLineage, SAFETY_TICKS,
} from '../src/sim/lifecycle';
import { createWorld, stepWorld } from '../src/sim/sim';

type Output = (typeof BRAIN_OUTPUTS)[number];
type Input = (typeof BRAIN_INPUTS)[number];

/** A brain that ignores its senses: listed outputs are pushed to the given sign, the rest are off. */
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

/** A flat, empty, quiet world: no growth, no random events, no safety net. */
function lab(terrain: TerrainKind = 'grass'): World {
  const w = createWorld('lab', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf(terrain));
  w.food = [];
  return w;
}

/** The middle column has a temperature of about 0. */
const X = 1200, Y = 800;

function put(
  w: World, over: Partial<Creature> & { genes?: Partial<Genome> } = {},
): Creature {
  const { genes, ...rest } = over;
  const c = addCreature(w, { x: X, y: Y, genome: { ...GENES, ...genes }, brain: rest.brain ?? still() });
  return Object.assign(c, { heading: 0, breedCooldown: 0, energy: 50 }, rest);
}
const run = (w: World, ticks: number) => { for (let i = 0; i < ticks; i++) stepWorld(w); };
const input = (c: Creature, name: Input) => c.inputs[BRAIN_INPUTS.indexOf(name)];
const events = (w: World, kind: string) => w.events.filter((e) => e.kind === kind);
const alive = (w: World, c: Creature) => w.creatures.some((o) => o.id === c.id);
const meat = (w: World) => w.food.filter((f) => f.kind === 'meat');

function assertFinite(value: unknown, path = 'world'): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path} is ${value}`);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertFinite(v, `${path}.${k}`);
  }
}

describe('createWorld', () => {
  it('builds a populated world of one ancestral species', () => {
    const w = createWorld('hello');
    expect(w.tick).toBe(0);
    // 150 ancestors, plus the boxy brute, the two dart packs the crew of five builders, the titan and the three magpies that every full-size world starts with.
    expect(w.creatures).toHaveLength(166);
    expect(w.species).toHaveLength(6);
    expect(w.species[0]).toMatchObject({ count: 150, totalBorn: 150, peakCount: 150, parentId: null });
    const blobs = w.creatures.filter((c) => c.form === 'blob');
    expect(blobs.every((c) => c.speciesId === w.species[0].id && c.parents.length === 0)).toBe(true);
    expect(Object.keys(w.lineage)).toHaveLength(166);
    expect(w.scent).toHaveLength(COLS * ROWS);
    expect(w.scent.every((v) => v === 0)).toBe(true);
    expect(w.food.length).toBeGreaterThan(1000);
    expect(w.events).toEqual([]);
    expect(new Set(w.creatures.map((c) => c.id)).size).toBe(166);
  });

  it('merges settings and never starts above the cap', () => {
    const w = createWorld('cap', { initialCreatures: 500, maxCreatures: 40 });
    expect(w.creatures).toHaveLength(40);
    expect(w.settings.maxCreatures).toBe(40);
    expect(w.settings.mutationRate).toBe(1);
    expect(w.initialSettings).toEqual(w.settings);
    expect(w.initialSettings).not.toBe(w.settings);
  });

  it('is plain JSON', () => {
    const w = createWorld('json');
    run(w, 50);
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
  });
});

describe('ancestors', () => {
  it('are clueless but mostly move, eat, hold a course and keep the peace', () => {
    const w = createWorld('manners', { initialCreatures: 300 });
    stepWorld(w);
    const share = (name: Output, test: (v: number) => boolean) =>
      w.creatures.filter((c) => test(c.outputs[BRAIN_OUTPUTS.indexOf(name)])).length / w.creatures.length;
    expect(share('thrust', (v) => v > -0.5)).toBeGreaterThan(0.8);
    expect(share('eat', (v) => v > -0.5)).toBeGreaterThan(0.8);
    expect(share('turn', (v) => Math.abs(v) < 0.5)).toBeGreaterThan(0.6);
    expect(share('attack', (v) => v > 0.5)).toBeLessThan(0.15);
    // Still individuals, not copies.
    expect(new Set(w.creatures.map((c) => c.outputs[0])).size).toBeGreaterThan(250);
  });
});

describe('determinism', () => {
  it('gives identical worlds after 500 ticks from one seed, different ones from another', () => {
    const a = createWorld('same'), b = createWorld('same'), c = createWorld('other');
    run(a, 500); run(b, 500); run(c, 500);
    expect(a).toEqual(b);
    expect(a.rngState).not.toBe(c.rngState);
  }, 60000);

  it('continues identically from a JSON copy', () => {
    const a = createWorld('copy');
    run(a, 200);
    const b = JSON.parse(JSON.stringify(a)) as World;
    run(a, 200); run(b, 200);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  }, 60000);
});

describe('senses', () => {
  it('sees food ahead with its angle, but not behind or out of range', () => {
    const w = lab();
    const c = put(w);
    addFood(w, 'plant', X + 60, Y + 30, 20, 0.5);
    stepWorld(w);
    expect(input(c, 'bias')).toBe(1);
    expect(input(c, 'plant near')).toBeGreaterThan(0);
    expect(input(c, 'plant angle')).toBeCloseTo(Math.atan2(30, 60) / Math.PI, 2);
    expect(input(c, 'plant toxic')).toBe(0.5);
    expect(input(c, 'meat near')).toBe(0);

    w.food = [];
    addFood(w, 'plant', X - 60, Y, 20, 0);
    addFood(w, 'meat', X + 130, Y, 20, 0);
    stepWorld(w);
    expect(input(c, 'plant near')).toBe(0);
    expect(input(c, 'meat near')).toBe(0);
  });

  it('describes the nearest visible creature', () => {
    const w = lab();
    const c = put(w);
    const o = put(w, { x: X + 50, y: Y - 20, genes: { size: 1.5, diet: 0.9 } });
    stepWorld(w);
    expect(input(c, 'other near')).toBeGreaterThan(0);
    expect(input(c, 'other angle')).toBeLessThan(0);
    expect(input(c, 'other bigger')).toBeCloseTo(0.5);
    expect(input(c, 'other fierce')).toBe(0.9);
    expect(input(c, 'other kin')).toBe(c.speciesId === o.speciesId ? 1 : 0);
  });

  it('notices walls, scent on each side and calls', () => {
    const w = lab();
    const c = put(w);
    w.terrain.cells[Math.floor(Y / CELL) * COLS + Math.floor((X + 45) / CELL)] = TERRAIN.indexOf('rock');
    depositScent(w, X + 30, Y + 30, 0.8); // to the right: +y is clockwise on screen
    w.calls.push({ x: X, y: Y - 100, from: 999999, age: 0 });
    stepWorld(w);
    expect(input(c, 'wall ahead')).toBeGreaterThan(0);
    expect(input(c, 'scent right')).toBeGreaterThan(0.5);
    expect(input(c, 'scent left')).toBe(0);
    expect(input(c, 'call near')).toBeGreaterThan(0);
    expect(input(c, 'call angle')).toBeCloseTo(-0.5);
  });
});

describe('eating', () => {
  it('eats a plant in reach and announces the first meal once', () => {
    const w = lab();
    const c = put(w, { brain: still({ eat: 1 }), energy: 20 });
    addFood(w, 'plant', X + 8, Y, PLANT_ENERGY, 0);
    addFood(w, 'plant', X - 8, Y, PLANT_ENERGY, 0);
    run(w, 3);
    expect(c.meals).toBe(2);
    expect(c.energy).toBeGreaterThan(50);
    expect(w.food).toHaveLength(0);
    expect(events(w, 'first-meal')).toEqual([expect.objectContaining({ actorId: c.id, actor: c.name })]);
  });

  it('leaves food alone when not trying to eat', () => {
    const w = lab();
    const c = put(w);
    addFood(w, 'plant', X + 8, Y, PLANT_ENERGY, 0);
    run(w, 5);
    expect(c.meals).toBe(0);
    expect(w.food).toHaveLength(1);
  });

  it('suits plants to herbivores and meat to carnivores', () => {
    const gain = (diet: number, kind: 'plant' | 'meat') => {
      const w = lab();
      const c = put(w, { brain: still({ eat: 1 }), genes: { diet }, energy: 20 });
      addFood(w, kind, X + 8, Y, 20, 0);
      run(w, 5);
      return c.energy - 20;
    };
    expect(gain(0, 'plant')).toBeGreaterThan(gain(1, 'plant') * 3);
    expect(gain(1, 'meat')).toBeGreaterThan(gain(0, 'meat') * 3);
  });

  it('is hurt by toxic plants unless it resists them', () => {
    const health = (toxinResist: number) => {
      const w = lab();
      const c = put(w, { brain: still({ eat: 1 }), genes: { toxinResist } });
      addFood(w, 'plant', X + 8, Y, PLANT_ENERGY, 1);
      stepWorld(w);
      return c.health;
    };
    expect(health(0)).toBeLessThan(0.8);
    expect(health(1)).toBeGreaterThan(0.99);
  });

  it('dies poisoned and leaves a corpse', () => {
    const w = lab();
    const c = put(w, { brain: still({ eat: 1 }), health: 0.1, age: 77 });
    addFood(w, 'plant', X + 8, Y, PLANT_ENERGY, 1);
    stepWorld(w);
    expect(alive(w, c)).toBe(false);
    expect(w.lineage[c.id]).toMatchObject({ cause: 'poisoned', died: w.tick });
    expect(events(w, 'death')[0]).toMatchObject({ actorId: c.id, actor: c.name, cause: 'poisoned', value: 78 });
    expect(meat(w)).toHaveLength(1);
  });
});

describe('fighting', () => {
  const hunter = (w: World) => put(w, { brain: still({ attack: 1 }), genes: { diet: 1, size: 2 } });
  const prey = (w: World, over: Partial<Creature> = {}) =>
    put(w, { x: X + 20, genes: { size: 0.7, hue: 300 }, ...over });

  it('kills, leaves a corpse and records it', () => {
    const w = lab();
    const a = hunter(w);
    const b = prey(w);
    for (let i = 0; i < 400 && alive(w, b); i++) stepWorld(w);
    expect(alive(w, b)).toBe(false);
    expect(a.kills).toBe(1);
    expect(a.health).toBeLessThan(1); // the victim bit back
    expect(meat(w)).toHaveLength(1);
    expect(w.lineage[b.id].cause).toBe('eaten');
    expect(events(w, 'kill')[0]).toMatchObject({ actorId: a.id, actor: a.name, targetId: b.id, target: b.name });
    expect(events(w, 'first-kill')).toHaveLength(1);
    expect(w.records.deadliestId).toBe(a.id);
  });

  it('does more damage when kin gang up', () => {
    const damage = (helpers: number) => {
      const w = lab();
      const a = hunter(w);
      for (let i = 0; i < helpers; i++) {
        const h = put(w, { x: X + 20, y: Y + 15, genes: { diet: 1, size: 2 } });
        h.speciesId = a.speciesId;
      }
      const b = prey(w);
      b.speciesId = -1;
      stepWorld(w);
      return 1 - b.health;
    };
    expect(damage(1)).toBeGreaterThan(damage(0));
  });

  it('cannot attack out of reach', () => {
    const w = lab();
    hunter(w);
    const b = prey(w, { x: X + 100 });
    run(w, 60);
    expect(b.health).toBe(1);
  });
});

describe('breeding', () => {
  const splitter = (w: World, over: Parameters<typeof put>[1] = {}) =>
    put(w, { brain: still({ breed: 1 }), age: 1000, energy: 90, ...over });

  it('splits asexually, paying for the child', () => {
    const w = lab();
    const p = splitter(w);
    stepWorld(w);
    expect(w.creatures).toHaveLength(2);
    const child = w.creatures[1];
    expect(child.parents).toEqual([p.id]);
    expect(child.generation).toBe(p.generation + 1);
    expect(child.speciesId).toBe(p.speciesId);
    expect(child.energy).toBeGreaterThan(30);
    expect(p.energy + child.energy).toBeLessThan(90);
    expect(p.children).toBe(1);
    expect(p.breedCooldown).toBeGreaterThan(0);
    expect(Math.hypot(child.x - p.x, child.y - p.y)).toBeLessThan(60);
    expect(w.lineage[child.id].parents).toEqual([p.id]);
    // The narrator reads the actor as the parent.
    expect(events(w, 'birth')).toEqual([
      expect.objectContaining({ actorId: p.id, actor: p.name, targetId: child.id, value: 1 }),
    ]);
    expect(w.records.parentId).toBe(p.id);
    expect(w.species[0].count).toBe(2);
    expect(w.species[0].totalBorn).toBe(2);
  });

  it('does not breed when hungry', () => {
    const w = lab();
    splitter(w, { energy: 30 });
    stepWorld(w);
    expect(w.creatures).toHaveLength(1);
  });

  it('needs a mate when sexual', () => {
    const w = lab();
    splitter(w, { genes: { sexuality: 0.9 } });
    run(w, 5);
    expect(w.creatures).toHaveLength(1);
  });

  it('crosses two willing mates', () => {
    const w = lab();
    const a = splitter(w, { genes: { sexuality: 0.9 } });
    const b = splitter(w, { x: X + 30, genes: { sexuality: 0.9 } });
    stepWorld(w);
    expect(w.creatures).toHaveLength(3);
    expect(w.creatures[2].parents).toEqual([a.id, b.id]);
    expect([a.children, b.children]).toEqual([1, 1]);
    expect(a.energy).toBeLessThan(90);
    expect(b.energy).toBeLessThan(90);
    expect(events(w, 'first-sex')[0]).toMatchObject({ actorId: a.id, targetId: b.id, target: b.name });
  });

  it('refuses a mate that is too different for its choosiness', () => {
    const w = lab();
    const picky = { sexuality: 0.9, choosiness: 1 };
    splitter(w, { genes: picky });
    splitter(w, { x: X + 30, genes: { ...picky, hue: 300, diet: 0.9 } });
    run(w, 3);
    expect(w.creatures).toHaveLength(2);
  });

  it('respects maxCreatures', () => {
    const w = lab();
    w.settings.maxCreatures = 4;
    splitter(w);
    splitter(w, { x: X + 200 });
    splitter(w, { x: X - 200 });
    stepWorld(w);
    expect(w.creatures).toHaveLength(4);
  });
});

describe('death', () => {
  it('starves without energy', () => {
    const w = lab();
    const c = put(w, { energy: 0.01 });
    stepWorld(w);
    expect(alive(w, c)).toBe(false);
    expect(w.lineage[c.id].cause).toBe('starved');
    expect(meat(w)[0].energy).toBeGreaterThan(0);
  });

  it('dies of old age at its lifespan', () => {
    const w = lab();
    const c = put(w);
    expect(maxAge(c.genome)).toBeGreaterThan(3000);
    c.age = maxAge(c.genome) - 1;
    stepWorld(w);
    expect(w.lineage[c.id].cause).toBe('old age');
  });

  it('suffers from a climate it is not built for', () => {
    const w = lab('tundra');
    const c = put(w, { x: 20, genes: { thermal: 1 } });
    const fine = put(w, { x: 100, genes: { thermal: -1 } });
    run(w, 100);
    expect(c.health).toBeLessThan(fine.health);
    expect(c.energy).toBeLessThan(fine.energy);
    c.health = 0.0001;
    stepWorld(w);
    expect(w.lineage[c.id].cause).toBe('exposure');
  });

  it('never takes a protected creature', () => {
    const w = lab();
    const c = put(w, { protected: true, energy: 0, health: 0.01, age: 999999 });
    put(w, { brain: still({ attack: 1 }), x: X + 20, genes: { diet: 1, size: 2.5 } });
    run(w, 200);
    expect(alive(w, c)).toBe(true);
    expect(c.health).toBeGreaterThan(0);
    expect(c.energy).toBeGreaterThan(0);
  });

  it('killCreature removes at once with the given cause', () => {
    const w = lab();
    const c = put(w);
    killCreature(w, c, 'smitten');
    killCreature(w, c, 'smitten');
    expect(w.creatures).toHaveLength(0);
    expect(w.lineage[c.id].cause).toBe('smitten');
    expect(events(w, 'death')).toHaveLength(1);
    expect(meat(w)).toHaveLength(1);
  });
});

describe('movement and social acts', () => {
  it('is blocked by rock and the world edge', () => {
    const w = lab();
    const wall = Math.floor((X + 100) / CELL);
    for (let r = 0; r < ROWS; r++) w.terrain.cells[r * COLS + wall] = TERRAIN.indexOf('rock');
    const c = put(w, { brain: brain({ thrust: 1 }) });
    const d = put(w, { x: 20, heading: Math.PI, brain: brain({ thrust: 1 }) });
    run(w, 300);
    expect(c.x).toBeLessThan(wall * CELL);
    expect(c.x).toBeGreaterThan(X + 50);
    expect(d.x).toBeGreaterThanOrEqual(0);
  });

  it('does not stay jammed head-on against a wall', () => {
    const w = lab();
    const wall = Math.floor((X + 100) / CELL);
    for (let r = 0; r < ROWS; r++) w.terrain.cells[r * COLS + wall] = TERRAIN.indexOf('rock');
    const c = put(w, { brain: brain({ thrust: 1 }) });
    run(w, 300);
    expect(Math.abs(c.y - Y)).toBeGreaterThan(20);
    expect(c.x).toBeLessThan(wall * CELL);
  });

  it('is slower in water and pays more', () => {
    const go = (terrain: TerrainKind) => {
      const w = lab(terrain);
      const c = put(w, { brain: brain({ thrust: 1 }) });
      run(w, 20);
      return { dist: c.x - X, spent: 50 - c.energy };
    };
    expect(go('water').dist).toBeLessThan(go('grass').dist * 0.7);
    expect(go('water').spent).toBeGreaterThan(go('grass').spent);
  });

  it('shares energy with a hungrier neighbour', () => {
    const w = lab();
    const giver = put(w, { brain: still({ share: 1 }), energy: 80 });
    const taker = put(w, { x: X + 18, energy: 20 });
    run(w, 5);
    expect(taker.energy).toBeGreaterThan(25);
    expect(giver.energy).toBeLessThan(75);
    expect(giver.mood).toBe('sharing');
  });

  it('calls and leaves scent', () => {
    const w = lab();
    const c = put(w, { brain: still({ call: 1, scent: 1 }) });
    run(w, 100);
    expect(w.calls.length).toBeGreaterThan(0);
    expect(w.calls.length).toBeLessThan(3);
    expect(w.calls[0].from).toBe(c.id);
    expect(w.scent.some((v) => v > 0.5)).toBe(true);
  });
});

describe('bookkeeping', () => {
  it('keeps stepping an empty world and reports the extinction once', () => {
    const w = lab();
    w.settings.plantGrowth = 1;
    put(w, { energy: 0.01 });
    run(w, 400);
    expect(w.creatures).toHaveLength(0);
    expect(w.food.filter((f) => f.kind === 'plant').length).toBeGreaterThan(100);
    expect(events(w, 'extinction')).toHaveLength(1);
    expect(events(w, 'population').map((e) => e.value)).toEqual([0]);
    expect(w.records).toEqual({ oldestId: null, deadliestId: null, parentId: null });
    expect(w.stats.at(-1)?.population).toBe(0);
    assertFinite(w);
  });

  it('samples stats on the interval and caps them', () => {
    const w = lab();
    put(w, { protected: true });
    run(w, STAT_INTERVAL * 2);
    expect(w.stats).toHaveLength(2);
    expect(w.stats[0]).toMatchObject({ tick: STAT_INTERVAL, population: 1, plants: 0 });
    expect(w.stats[0].avg.diet).toBeCloseTo(0.1);
    expect(w.stats[0].species[w.species[0].id]).toBe(1);
    w.stats = new Array(MAX_STATS).fill(w.stats[0]);
    run(w, STAT_INTERVAL);
    expect(w.stats).toHaveLength(MAX_STATS);
  });

  it('announces age records once per milestone', () => {
    const w = lab();
    const c = put(w, { protected: true, age: 2999 });
    run(w, 10);
    expect(events(w, 'record')).toEqual([expect.objectContaining({ detail: 'oldest', actorId: c.id })]);
  });

  it('announces a parent record with the child count', () => {
    const w = lab();
    const c = put(w, { brain: still({ breed: 1 }), age: 1000, energy: 90, children: 4 });
    stepWorld(w);
    expect(events(w, 'record')).toEqual([
      expect.objectContaining({ detail: 'parent', actorId: c.id, value: 5 }),
    ]);
  });

  it('prunes lineage to the living, five generations of ancestors and 500 recent dead', () => {
    const w = lab();
    const c = put(w);
    const entry = (id: number, parents: number[], died: number) =>
      ({ id, name: 'x', speciesId: 1, parents, born: 0, died, cause: 'starved' as const });
    for (let g = 1; g <= 8; g++) w.lineage[10000 + g] = entry(10000 + g, g < 8 ? [10001 + g] : [], 1);
    w.lineage[c.id].parents = [10001];
    for (let i = 0; i < 700; i++) w.lineage[20000 + i] = entry(20000 + i, [], 100 + i);
    pruneLineage(w);
    expect(w.lineage[c.id]).toBeDefined();
    expect([1, 2, 3, 4, 5].every((g) => w.lineage[10000 + g])).toBe(true);
    expect(w.lineage[10006]).toBeUndefined();
    expect(w.lineage[20699]).toBeDefined();
    expect(w.lineage[20199]).toBeUndefined();
    expect(Object.keys(w.lineage)).toHaveLength(1 + 5 + 500);
  });
});

describe('early safety net', () => {
  it('tops up a young world with fresh ancestors, but not an old one', () => {
    const young = createWorld('net', { randomEvents: false });
    young.creatures.length = 0;
    run(young, 60);
    expect(young.creatures.length).toBeGreaterThan(0);
    expect(young.creatures.every((c) => c.speciesId === young.species[0].id)).toBe(true);
    expect(young.species[0].extinctTick).toBeNull();

    const old = createWorld('net', { randomEvents: false });
    old.creatures.length = 0;
    old.tick = SAFETY_TICKS;
    run(old, 300);
    expect(old.creatures).toHaveLength(0);
  });

  it('gives energy within bounds to newcomers', () => {
    const w = createWorld('energy');
    for (const c of w.creatures) {
      expect(c.energy).toBeGreaterThan(0);
      expect(c.energy).toBeLessThanOrEqual(maxEnergy(c.genome));
    }
  });
});

describe('long run', () => {
  it('stays finite and consistent over 2000 ticks', () => {
    const w = createWorld('long');
    run(w, 2000);
    assertFinite(w);
    expect(w.creatures.length).toBeGreaterThan(0);
    expect(w.creatures.length).toBeLessThanOrEqual(w.settings.maxCreatures);
    run(w, 10); // tick 2010, a species recount
    for (const s of w.species) expect(s.count).toBe(w.creatures.filter((c) => c.speciesId === s.id).length);
    for (const c of w.creatures) expect(w.lineage[c.id]).toBeDefined();
  }, 120000);
});
