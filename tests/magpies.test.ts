import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { applyCommand, cleanCommand } from '../src/sim/commands';
import { maybeArrival } from '../src/sim/disasters';
import { MAX_PILES } from '../src/sim/forts';
import { FORM_CAP, magpieGenome, pinGenome, builderGenome } from '../src/sim/forms';
import { MAGPIE_NEST_SAFE, MAGPIE_HUNGRY, MIN_FORT_BLOCKS } from '../src/sim/magpies';
import { addFood } from '../src/sim/food';
import { addBrute, addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { paintTerrain } from '../src/sim/terrain';
import { updateCannons } from '../src/sim/cannons';
import { SpatialHash } from '../src/sim/spatial';
import { narrate, speciesBlurb } from '../src/flavor/narrator';
import { toolInfo } from '../src/ui/helpers';
import { drawCreature, stampCreature, type Pose } from '../src/render/creature';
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
  const w = createWorld('magpies', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const alive = (w: World, c: Creature) => w.creatures.includes(c);
function magpie(w: World, x: number, y: number, out: Partial<Record<Output, number>> = {}): Creature {
  const genome = magpieGenome(GENES);
  const c = addCreature(w, { x, y, form: 'magpie', genome, brain: still(out) });
  c.energy = maxEnergy(genome);
  c.age = 100;
  return c;
}
const fort = (w: World, x: number, y: number, wood = 0, stone = 0): Fort => {
  const f: Fort = { id: w.nextId++, x, y, wood, stone, carrierId: null };
  w.forts.push(f);
  return f;
};
const pile = (w: World, x: number, y: number, kind: 'wood' | 'stone' = 'wood', count = 3) => {
  const p = { id: w.nextId++, x, y, kind, count };
  w.blocks.push(p);
  return p;
};
/** Steps until pred holds, at most n ticks. */
const until = (w: World, n: number, pred: () => boolean) => { for (let i = 0; i < n && !pred(); i++) stepWorld(w); };
const total = (w: World) => w.blocks.reduce((n, p) => n + p.count, 0);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('magpie form', () => {
  it('is small, mostly a plant eater and in a species of its own', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    expect(m.genome.size).toBeLessThanOrEqual(0.6);
    expect(m.genome.diet).toBeLessThanOrEqual(0.3);
    expect(m.genome.sexuality).toBe(0);
    expect(m.genome.speed).toBe(2);
    expect(w.species.find((s) => s.id === m.speciesId)?.form).toBe('magpie');
    expect(FORM_CAP.magpie).toBe(12);
    const b = addCreature(w, { x: 100, y: 100, form: 'builder', genome: builderGenome(GENES), brain: still() });
    expect(b.speciesId).not.toBe(m.speciesId);
  });

  it('pins a mutated genome', () => {
    const g = pinGenome('magpie', { ...GENES, size: 3, diet: 1 });
    expect(g.size).toBe(0.6);
    expect(g.diet).toBe(0.3);
  });

  it('breeds by splitting when fed, children are magpies with the parent nest, capped at 12', () => {
    const w = lab();
    const m = magpie(w, 500, 500, { breed: 1 });
    m.breedCooldown = 0;
    m.age = 5000;
    m.nest = { x: 600, y: 600 };
    run(w, 5);
    const kids = w.creatures.filter((c) => c.id !== m.id);
    expect(kids.length).toBeGreaterThan(0);
    expect(kids.every((k) => k.form === 'magpie' && k.speciesId === m.speciesId)).toBe(true);
    expect(kids[0].nest).toEqual({ x: 600, y: 600 });

    const w2 = lab();
    for (let i = 0; i < 12; i++) magpie(w2, 100 + i * 100, 500);
    const extra = magpie(w2, 700, 900, { breed: 1 });
    extra.breedCooldown = 0;
    extra.age = 5000;
    for (const c of w2.creatures) c.age = 5000;
    run(w2, 5);
    expect(w2.creatures.filter((c) => c.form === 'magpie')).toHaveLength(13);
  });
});

describe('stealing', () => {
  it('takes a block from a pile, carries it to its nest and drops a pile there', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    pile(w, 560, 500, 'wood', 3);
    run(w, 400);
    expect(m.nest).toBeDefined();
    expect(dist(m.nest!, { x: 500, y: 500 })).toBeLessThanOrEqual(300);
    expect(m.carrying ?? null).toBeNull();
    const here = w.blocks.filter((p) => dist(p, m.nest!) < 25);
    expect(here.length).toBeGreaterThan(0);
    expect(total(w)).toBe(3);
    expect(w.effects.some((e) => e.kind === 'dust') || w.events.some((e) => e.kind === 'steal')).toBe(true);
  });

  it('carries the block while flying to the nest', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    pile(w, 510, 500, 'stone', 1);
    run(w, 3);
    expect(m.carrying).toBe('stone');
    expect(w.blocks).toHaveLength(0);
  });

  it('merges drops into a pile of the same kind near the nest', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    m.nest = { x: 700, y: 700 };
    m.carrying = 'wood';
    pile(w, 710, 700, 'wood', 2);
    run(w, 200);
    expect(m.carrying ?? null).toBeNull();
    expect(w.blocks).toHaveLength(1);
    expect(w.blocks[0].count).toBe(3);
  });

  it('adds to the nearest same-kind pile when the world is full of piles', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    m.nest = { x: 700, y: 700 };
    m.carrying = 'wood';
    for (let i = 0; i < MAX_PILES; i++) pile(w, 100 + (i % 5) * 20, 1000 + Math.floor(i / 5) * 60, 'wood', 1);
    run(w, 200);
    expect(w.blocks).toHaveLength(MAX_PILES);
    expect(total(w)).toBe(MAX_PILES + 1);
  });

  it('does not steal from piles near a nest', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    m.nest = { x: 600, y: 500 };
    pile(w, 600 + MAGPIE_NEST_SAFE - 5, 500, 'wood', 3);
    run(w, 100);
    expect(m.carrying ?? null).toBeNull();
    expect(total(w)).toBe(3);
  });

  it('steals from a ground fort, one block at a time, and leaves an empty site', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    const f = fort(w, 520, 500, MIN_FORT_BLOCKS, 0);
    until(w, 30, () => !!m.carrying);
    expect(m.carrying).toBe('wood');
    expect(f.wood).toBe(MIN_FORT_BLOCKS - 1);
    run(w, 1500);
    expect(w.forts).toContain(f);
    expect(f.wood + f.stone).toBeLessThanOrEqual(MIN_FORT_BLOCKS - 1);
  });

  it('takes whichever block the fort has more of', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    const f = fort(w, 520, 500, 1, 6);
    until(w, 30, () => !!m.carrying);
    expect(m.carrying).toBe('stone');
    expect(f.stone).toBe(5);
  });

  it('leaves forts with too few blocks, carried forts and loading forts alone', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    const small = fort(w, 520, 500, MIN_FORT_BLOCKS - 1, 0);
    const carried = fort(w, 480, 500, 10, 10);
    const titan = addTitan(w, 500, 560);
    titan.brain = still();
    const loading = fort(w, 500, 540, 10, 10);
    loading.loaderId = titan.id;
    loading.loadStart = w.tick;
    carried.carrierId = addTitan(w, 1500, 1200).id;
    run(w, 100);
    expect(m.carrying ?? null).toBeNull();
    expect(small.wood).toBe(MIN_FORT_BLOCKS - 1);
    expect(carried.wood + carried.stone).toBe(20);
    expect(loading.wood + loading.stone).toBe(20);
  });

  it('is not stopped by builders sheltering in the fort', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    const f = fort(w, 520, 500, 8, 0);
    addCreature(w, { x: 520, y: 505, form: 'builder', genome: builderGenome(GENES), brain: still() });
    until(w, 30, () => !!m.carrying);
    expect(m.carrying).toBe('wood');
    expect(f.wood).toBe(7);
  });

  it('rests between thefts', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    m.nest = { x: 520, y: 500 };
    m.carrying = 'wood';
    pile(w, 400, 500, 'wood', 5);
    run(w, 60);
    expect(m.carrying ?? null).toBeNull();
    expect(total(w)).toBe(6);
  });

  it('picks the nest deterministically, off rock and water, and the same on a replay', () => {
    const a = lab(), b = lab();
    for (const w of [a, b]) {
      paintTerrain(w.terrain, 500, 500, 60, 'rock');
      magpie(w, 500, 500).carrying = 'wood';
      run(w, 5);
    }
    const na = a.creatures[0].nest!, nb = b.creatures[0].nest!;
    expect(na).toEqual(nb);
    expect(dist(na, { x: 500, y: 500 })).toBeLessThanOrEqual(300);
    expect(['rock', 'water']).not.toContain(TERRAIN[a.terrain.cells[Math.floor(na.y / 40) * a.terrain.cols + Math.floor(na.x / 40)]]);
  });

  it('announces the first theft once and then rate-limits per magpie', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    m.nest = { x: 560, y: 500 };
    m.carrying = 'wood';
    run(w, 60);
    expect(w.events.filter((e) => e.kind === 'steal')).toHaveLength(1);
    expect(w.events.find((e) => e.kind === 'steal')?.detail).toBe('first');
    // five more thefts a few hundred ticks apart: no more than one event per 1500 ticks
    for (let i = 0; i < 4; i++) {
      m.carrying = 'wood';
      m.work = 0;
      run(w, 300);
    }
    expect(w.events.filter((e) => e.kind === 'steal').length).toBeLessThanOrEqual(2);
  });
});

describe('seeking', () => {
  it('a magpie far from a fort walks to it and steals', () => {
    const w = lab();
    const m = magpie(w, 200, 200);
    const f = fort(w, 1500, 1100, 10, 0);
    until(w, 1500, () => !!m.carrying);
    expect(m.carrying).toBe('wood');
    expect(f.wood).toBe(9);
  });

  it('a magpie far from a pile walks to it', () => {
    const w = lab();
    const m = magpie(w, 200, 200);
    pile(w, 1500, 1100, 'stone', 2);
    until(w, 1500, () => !!m.carrying);
    expect(m.carrying).toBe('stone');
  });

  it('does not seek while hungry, resting, fleeing or carrying', () => {
    const w = lab();
    fort(w, 1500, 1100, 10, 0);
    const hungry = magpie(w, 200, 200);
    hungry.energy = 1;
    const resting = magpie(w, 200, 600);
    resting.work = 5000;
    const startR = dist(resting, w.forts[0]);
    run(w, 100);
    expect(dist(resting, w.forts[0])).toBeGreaterThanOrEqual(startR - 1);
    expect(dist(hungry, w.forts[0])).toBeGreaterThan(1200);

    const w2 = lab();
    fort(w2, 1500, 400, 10, 0);
    const scared = magpie(w2, 600, 400);
    addBrute(w2, 640, 400).brain = still();
    const d0 = dist(scared, w2.forts[0]);
    run(w2, 10);
    expect(dist(scared, w2.forts[0])).toBeGreaterThan(d0);
  });

  it('ignores carried and loading forts and piles near a nest, anywhere on the map', () => {
    const w = lab();
    const m = magpie(w, 200, 200);
    m.nest = { x: 1500, y: 1100 };
    const carried = fort(w, 1500, 300, 10, 10);
    carried.carrierId = addTitan(w, 1500, 300).id;
    const t = addTitan(w, 300, 1100);
    const loading = fort(w, 300, 1100, 10, 10);
    loading.loaderId = t.id;
    loading.loadStart = w.tick;
    pile(w, 1500, 1100, 'wood', 3);
    const d = dist(m, { x: 1500, y: 1100 });
    run(w, 60);
    expect(m.carrying ?? null).toBeNull();
    expect(Math.abs(dist(m, { x: 1500, y: 1100 }) - d)).toBeLessThan(400);
  });
});

describe('hunger and fear', () => {
  it('a hungry magpie eats the nearest plant instead of stealing', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    m.energy = MAGPIE_HUNGRY * maxEnergy(m.genome) * 0.5;
    addFood(w, 'plant', 540, 500, 50, 0);
    addFood(w, 'meat', 510, 500, 50, 0);
    pile(w, 505, 500, 'wood', 3);
    until(w, 80, () => !w.food.some((f) => f.kind === 'plant'));
    expect(m.carrying ?? null).toBeNull();
    expect(w.food.some((f) => f.kind === 'plant')).toBe(false);
    expect(w.food.some((f) => f.kind === 'meat')).toBe(true);
  });

  it('flees a carnivore blob', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    const wolf = addCreature(w, { x: 540, y: 500, genome: { ...GENES, diet: 0.9 }, brain: still() });
    wolf.energy = maxEnergy(wolf.genome);
    pile(w, 580, 500, 'wood', 3);
    const before = dist(m, wolf);
    run(w, 5);
    expect(dist(m, wolf)).toBeGreaterThan(before);
    expect(m.carrying ?? null).toBeNull();
  });

  it('flees a brute', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    const brute = addBrute(w, 550, 500);
    brute.brain = still();
    const before = dist(m, brute);
    run(w, 10);
    expect(dist(m, brute)).toBeGreaterThan(before);
  });

  it('ignores a herbivore blob and goes about its stealing', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    addCreature(w, { x: 540, y: 500, genome: { ...GENES, diet: 0.1 }, brain: still() });
    pile(w, 460, 500, 'wood', 3);
    until(w, 30, () => !!m.carrying);
    expect(m.carrying).toBe('wood');
  });

  it('never attacks', () => {
    const w = lab();
    const m = magpie(w, 500, 500, { attack: 1 });
    const other = addCreature(w, { x: 505, y: 500, genome: GENES, brain: still() });
    run(w, 20);
    expect(other.health).toBe(1);
    expect(m.kills).toBe(0);
  });
});

describe('builders and magpies', () => {
  it('builders fetch the pile a magpie dropped and take it back to a fort', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    m.nest = { x: 620, y: 500 };
    const f = fort(w, 520, 500, 8, 0);
    const b = addCreature(w, { x: 660, y: 520, form: 'builder', genome: builderGenome(GENES), brain: still() });
    b.energy = maxEnergy(b.genome);
    let low = 8, returned = false;
    for (let i = 0; i < 3000 && !returned; i++) {
      stepWorld(w);
      const n = f.wood + f.stone;
      if (n < low) low = n;
      else if (n > low && w.events.some((e) => e.kind === 'steal')) returned = true;
    }
    expect(low).toBeLessThan(8);
    expect(returned).toBe(true);
    expect(alive(w, b)).toBe(true);
  });
});

describe('god tools, arrivals and starts', () => {
  it('drops two magpies', () => {
    const w = lab();
    applyCommand(w, { type: 'spawn', x: 500, y: 500, form: 'magpie' });
    expect(w.creatures.filter((c) => c.form === 'magpie')).toHaveLength(2);
    expect(w.events.some((e) => e.kind === 'god' && e.detail === 'magpies')).toBe(true);
    expect(w.commandLog).toHaveLength(1);
  });

  it('respects maxCreatures and the form cap', () => {
    const w = lab();
    w.settings.maxCreatures = 1;
    applyCommand(w, { type: 'spawn', x: 500, y: 500, form: 'magpie' });
    expect(w.creatures).toHaveLength(0);
    expect(w.commandLog).toHaveLength(0);

    const w2 = lab();
    for (let i = 0; i < 8; i++) applyCommand(w2, { type: 'spawn', x: 200 + i * 100, y: 500, form: 'magpie' });
    expect(w2.creatures.filter((c) => c.form === 'magpie')).toHaveLength(12);
    expect(w2.commandLog).toHaveLength(6);
  });

  it('keeps the magpie form through cleanCommand', () => {
    expect(cleanCommand({ type: 'spawn', x: 5, y: 5, form: 'magpie' })).toEqual({ type: 'spawn', x: 5, y: 5, form: 'magpie' });
  });

  it('a new world starts with three magpies in their own species; small worlds with none', () => {
    const w = createWorld('crew');
    const ms = w.creatures.filter((c) => c.form === 'magpie');
    expect(ms).toHaveLength(3);
    expect(new Set(ms.map((c) => c.speciesId)).size).toBe(1);
    const t = createWorld('tiny', { initialCreatures: 10 });
    expect(t.creatures.some((c) => c.form === 'magpie')).toBe(false);
  });

  it('a flock of two wanders in when there are none', () => {
    const w = lab();
    addBrute(w, 300, 300);
    for (let i = 0; i < 3; i++) addCreature(w, { x: 400 + i, y: 300, form: 'dart', genome: GENES, brain: still() });
    addTitan(w, 1500, 1200);
    addCreature(w, { x: 900, y: 900, form: 'builder', genome: builderGenome(GENES), brain: still() });
    for (w.tick = 900; w.tick < 900 + 300 * 400 && !w.creatures.some((c) => c.form === 'magpie'); w.tick += 300) maybeArrival(w);
    expect(w.creatures.filter((c) => c.form === 'magpie')).toHaveLength(2);
    expect(w.events.at(-1)).toMatchObject({ kind: 'arrival', detail: 'magpies' });
  });
});

describe('cannons and brutes', () => {
  it('a carried fort does not shoot a magpie', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    const f = fort(w, 800, 800, 20, 20);
    f.carrierId = t.id;
    const m = magpie(w, 840, 800);
    m.energy = 1;
    const hash = new SpatialHash<Creature>(80);
    for (const c of w.creatures) hash.insert(c);
    const tick = { world: w, creatures: hash, causes: new Map(), births: [], crew: new Map(), mob: new Map() };
    w.tick = 1000;
    updateCannons(tick as never);
    expect(m.health).toBe(1);
    expect(w.effects.filter((e) => e.kind === 'cannonball')).toHaveLength(0);
  });
});

describe('saving', () => {
  it('round-trips carrying, nest and the steal event', () => {
    const w = lab();
    const m = magpie(w, 500, 500);
    m.carrying = 'stone';
    m.nest = { x: 700, y: 650 };
    m.work = 120;
    m.stoleAt = 90;
    w.events.push({ id: w.nextId++, tick: 5, kind: 'steal', detail: 'first', actor: m.name, actorId: m.id });
    const copy = deserialize(serialize(w));
    expect(copy.creatures[0].carrying).toBe('stone');
    expect(copy.creatures[0].nest).toEqual({ x: 700, y: 650 });
    expect(copy.creatures[0].stoleAt).toBe(90);
    expect(copy.events.at(-1)?.kind).toBe('steal');
    expect(copy.creatures[0].form).toBe('magpie');
  });

  it('rejects a damaged nest', () => {
    const w = lab();
    magpie(w, 500, 500).nest = { x: 1, y: 1 };
    const bad = JSON.parse(serialize(w));
    bad.world.creatures[0].nest = { x: 'here', y: 1 };
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
  });

  it('loads an old save with no magpies and still steps', () => {
    const w = lab();
    addBrute(w, 500, 500);
    const copy = deserialize(serialize(w));
    stepWorld(copy);
    expect(copy.creatures).toHaveLength(1);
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
  const g = magpieGenome(GENES);
  const pose = (over: Partial<Pose> = {}): Pose => ({
    r: 5, heading: 0.7, phase: 1.3, gait: 0.5, mood: 'idle', lod: 2, youth: 0, health: 1, form: 'magpie', ...over,
  });

  it.each([0, 1, 2] as const)('draws a magpie at lod %i, empty and carrying', (lod) => {
    for (const over of [{}, { carrying: 'wood' as const }, { carrying: 'stone' as const }, { youth: 1 }, { health: 0.1 }]) {
      const { ctx, depth } = ctxFake();
      expect(() => drawCreature(ctx, g, pose({ lod, ...over }), {})).not.toThrow();
      expect(depth()).toBe(0);
      const keys: string[] = [];
      const sprites = (k: string, _e: number, paint: (c: CanvasRenderingContext2D) => void) => { keys.push(k); paint(ctxFake().ctx); return {} as HTMLCanvasElement; };
      expect(() => stampCreature(ctxFake().ctx, sprites, g, pose({ lod, ...over }), {})).not.toThrow();
      if (lod > 0) expect(keys[0]).toContain(`|magpie|`);
    }
  });

  it('keys the sprite by what the magpie carries', () => {
    const keys: string[] = [];
    const sprites = (k: string, _e: number, paint: (c: CanvasRenderingContext2D) => void) => { keys.push(k); paint(ctxFake().ctx); return {} as HTMLCanvasElement; };
    for (const carrying of [null, 'wood', 'stone'] as const) stampCreature(ctxFake().ctx, sprites, g, pose({ lod: 1, carrying }), {});
    expect(new Set(keys).size).toBe(3);
  });

  it('renders a world with magpies, carrying and not, at several zooms', () => {
    const w = lab();
    fort(w, 600, 600, 10, 5);
    const a = magpie(w, 640, 600);
    a.carrying = 'wood';
    magpie(w, 660, 620);
    const main = ctxFake().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600,
      getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const zoom of [0.2, 0.6, 3, 8]) {
      r.camera.zoom = zoom;
      r.centerOn(630, 610);
      expect(() => r.render(w, { selectedId: a.id, showVision: true, timeMs: 500 })).not.toThrow();
    }
  });
});

describe('words and buttons', () => {
  const voice = (kind: string, detail: string) => {
    const w = lab();
    const lines = new Set<string>();
    for (let i = 1; i <= 120; i++) {
      const line = narrate({ id: i, tick: 1, kind: kind as never, detail, actor: 'Pip' }, w);
      if (line) lines.add(line);
    }
    return [...lines];
  };

  it('has lines for thefts, arrivals and the god tool', () => {
    expect(voice('steal', 'first').length).toBeGreaterThanOrEqual(4);
    expect(voice('steal', 'again').length).toBeGreaterThanOrEqual(4);
    expect(voice('arrival', 'magpies').length).toBeGreaterThanOrEqual(4);
    expect(voice('god', 'magpies').length).toBeGreaterThanOrEqual(4);
    expect(voice('steal', 'first').some((l) => l.includes('Pip'))).toBe(true);
  });

  it('describes the species', () => {
    const w = lab();
    magpie(w, 100, 100);
    expect(speciesBlurb(w.species[0], w)).toMatch(/magpie/i);
  });

  it('names the tool', () => {
    expect(toolInfo({ type: 'magpies' })).toMatchObject({ label: 'Magpies', icon: '🐦' });
  });
});
