import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { applyCommand, cleanCommand } from '../src/sim/commands';
import { maybeArrival } from '../src/sim/disasters';
import {
  FORT_GROUND_CAP, MAX_FORTS, MAX_PILES, QUARRY_TICKS, READY_BLOCKS, SHELTER_BASE, fortBlocks, inShelter, shelterRadius,
} from '../src/sim/forts';
import { BRUTE_FLEES_TITAN, FORM_CAP, builderGenome } from '../src/sim/forms';
import { addFood } from '../src/sim/food';
import { addBrute, addCreature, addTitan, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import { deserialize, replay, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { paintTerrain } from '../src/sim/terrain';
import { narrate, speciesBlurb } from '../src/flavor/narrator';
import { toolInfo } from '../src/ui/helpers';
import { drawCreature, stampCreature, type Pose } from '../src/render/creature';
import { drawEffect } from '../src/render/effects';
import { drawBlockPile, drawFort, drawShelter } from '../src/render/fort';
import { createRenderer } from '../src/render/renderer';

type Output = (typeof BRAIN_OUTPUTS)[number];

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

function lab(): World {
  const w = createWorld('builders', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const alive = (w: World, c: Creature) => w.creatures.includes(c);
/** A well-fed builder that leaves everything but building to its (inert) brain. */
function builder(w: World, x: number, y: number, out: Partial<Record<Output, number>> = {}): Creature {
  const genome = builderGenome(GENES);
  const c = addCreature(w, { x, y, form: 'builder', genome, brain: still(out) });
  c.energy = maxEnergy(genome);
  c.age = 100;
  return c;
}
const fort = (w: World, x: number, y: number, wood = 0, stone = 0): Fort => {
  const f: Fort = { id: w.nextId++, x, y, wood, stone, carrierId: null };
  w.forts.push(f);
  return f;
};
const forest = (w: World, x: number, y: number, r = 40) => paintTerrain(w.terrain, x, y, r, 'forest');
const rock = (w: World, x: number, y: number, r = 20) => paintTerrain(w.terrain, x, y, r, 'rock');
const events = (w: World, kind: string) => w.events.filter((e) => e.kind === kind);

describe('builders far from any forest or rock', () => {
  it('walk to the distant forest and start work instead of wandering', () => {
    const w = lab();
    w.terrain.cells.fill(TERRAIN.indexOf('desert'));
    forest(w, 800, 600, 80); // some 15 cells from the builder, well beyond its scan
    const b = builder(w, 1400, 600);
    run(w, 1500);
    expect(alive(w, b)).toBe(true);
    expect(Math.hypot(b.x - 800, b.y - 600)).toBeLessThan(200);
    expect(w.forts.length + (b.carrying ? 1 : 0)).toBeGreaterThan(0);
  });
});

describe('builder form', () => {
  it('is tiny, hard-hatted by genome, and has its own species', () => {
    const w = lab();
    const b = builder(w, 500, 500);
    expect(b.genome.size).toBeLessThanOrEqual(0.8);
    expect(b.genome.diet).toBeLessThanOrEqual(0.3);
    expect(b.genome.sexuality).toBe(0);
    expect(w.species.find((s) => s.id === b.speciesId)?.form).toBe('builder');
    expect(FORM_CAP.builder).toBe(30);
  });

  it('pins a mutated builder genome', () => {
    const g = builderGenome({ ...GENES, size: 2.5, diet: 1 });
    expect(g.size).toBeLessThanOrEqual(0.8);
    expect(g.diet).toBeLessThanOrEqual(0.3);
  });

  it('breeds by splitting when fed, children are builders, capped at 30', () => {
    const w = lab();
    fort(w, 800, 800, 4); // builders only start families at home
    const b = builder(w, 800, 800, { breed: 1 });
    b.breedCooldown = 0;
    b.age = 5000;
    run(w, 3);
    const kids = w.creatures.filter((c) => c.form === 'builder');
    expect(kids.length).toBe(2);
    expect(kids[1].speciesId).toBe(b.speciesId);

    const w2 = lab();
    for (let i = 0; i < 30; i++) fort(w2, 200 + i * 60, 800, 4);
    for (let i = 0; i < 30; i++) {
      const c = builder(w2, 200 + i * 60, 800, { breed: 1 });
      c.breedCooldown = 0;
      c.age = 5000;
    }
    run(w2, 5);
    expect(w2.creatures.filter((c) => c.form === 'builder')).toHaveLength(30);
  });
});

describe('gather, carry, build', () => {
  it('fetches wood from a forest tile and delivers it to a fort', () => {
    const w = lab();
    forest(w, 860, 800);
    const f = fort(w, 600, 800);
    const b = builder(w, 700, 800);
    run(w, 600);
    expect(f.wood).toBeGreaterThanOrEqual(1);
    expect(f.stone).toBe(0);
    expect(alive(w, b)).toBe(true);
  });

  it('quarries stone from a rock tile, standing beside it', () => {
    const w = lab();
    rock(w, 860, 800);
    const f = fort(w, 600, 800);
    builder(w, 700, 800);
    run(w, 700);
    expect(f.stone).toBeGreaterThanOrEqual(1);
  });

  it('needs QUARRY_TICKS at the source before it has a block', () => {
    const w = lab();
    forest(w, 800, 800, 200);
    const b = builder(w, 800, 800);
    fort(w, 300, 800);
    run(w, QUARRY_TICKS - 5);
    expect(b.carrying ?? null).toBeNull();
    run(w, 10);
    expect(b.carrying).toBe('wood');
  });

  it('picks blocks up from a pile, which shrinks and then vanishes', () => {
    const w = lab();
    const f = fort(w, 600, 800);
    w.blocks.push({ id: w.nextId++, x: 700, y: 800, kind: 'stone', count: 2 });
    builder(w, 650, 800);
    run(w, 40);
    expect(w.blocks[0]?.count).toBe(1);
    run(w, 400);
    expect(w.blocks).toHaveLength(0);
    expect(f.stone).toBe(2);
  });

  it('prefers stone when the fort has less than half as much stone as wood', () => {
    const w = lab();
    forest(w, 800, 700);
    rock(w, 800, 900);
    fort(w, 400, 800, 4, 1);
    const b = builder(w, 800, 800);
    for (let i = 0; i < 300 && !b.carrying; i++) stepWorld(w);
    expect(b.carrying).toBe('stone');
  });

  it('prefers wood otherwise', () => {
    const w = lab();
    forest(w, 800, 700);
    rock(w, 800, 900);
    fort(w, 400, 800, 4, 2);
    const b = builder(w, 800, 800);
    for (let i = 0; i < 300 && !b.carrying; i++) stepWorld(w);
    expect(b.carrying).toBe('wood');
  });

  it('a lone builder starts a fort on open ground', () => {
    const w = lab();
    forest(w, 900, 800);
    builder(w, 800, 800);
    run(w, 600);
    expect(w.forts).toHaveLength(1);
    expect(fortBlocks(w.forts[0])).toBeGreaterThanOrEqual(1);
    expect(w.forts[0].carrierId).toBeNull();
  });

  it('starts a second fort at least 150 units from the first when the first is full', () => {
    const w = lab();
    fort(w, 800, 800, FORT_GROUND_CAP, 0);
    const b = builder(w, 800, 820);
    b.carrying = 'wood';
    run(w, 3);
    expect(w.forts).toHaveLength(2);
    expect(Math.hypot(w.forts[1].x - w.forts[0].x, w.forts[1].y - w.forts[0].y)).toBeGreaterThanOrEqual(150);
  });

  it('never builds more than MAX_FORTS or past the ground cap, and stops fetching then', () => {
    const w = lab();
    forest(w, 800, 800, 300);
    for (let i = 0; i < MAX_FORTS; i++) fort(w, 300 + i * 300, 300, FORT_GROUND_CAP, 0);
    const b = builder(w, 800, 800);
    b.carrying = 'wood';
    run(w, 200);
    expect(w.forts).toHaveLength(MAX_FORTS);
    expect(w.forts.every((f) => fortBlocks(f) === FORT_GROUND_CAP)).toBe(true);
    b.carrying = null;
    run(w, 200);
    expect(b.carrying ?? null).toBeNull();
  });

  it('announces the first block of the world once, and each fort being ready once', () => {
    const w = lab();
    const f = fort(w, 800, 800, READY_BLOCKS - 2, 0);
    builder(w, 800, 810).carrying = 'wood';
    builder(w, 810, 800).carrying = 'stone';
    builder(w, 790, 800).carrying = 'wood';
    run(w, 60);
    expect(fortBlocks(f)).toBe(READY_BLOCKS + 1);
    expect(events(w, 'build').filter((e) => e.detail === 'first')).toHaveLength(1);
    expect(events(w, 'build').filter((e) => e.detail === 'ready')).toHaveLength(1);
    run(w, 100);
    expect(events(w, 'build').filter((e) => e.detail === 'ready')).toHaveLength(1);
  });

  it('puffs dust where a block is placed', () => {
    const w = lab();
    fort(w, 800, 800);
    builder(w, 800, 810).carrying = 'wood';
    run(w, 5);
    expect(w.effects.some((e) => e.kind === 'dust')).toBe(true);
  });

  it('a hungry builder eats instead of building', () => {
    const w = lab();
    const f = fort(w, 600, 800);
    const b = builder(w, 700, 800);
    b.carrying = 'wood';
    b.energy = maxEnergy(b.genome) * 0.2;
    addFood(w, 'plant', 790, 800, 20, 0);
    run(w, 90);
    expect(f.wood).toBe(0);
    expect(b.energy).toBeGreaterThan(maxEnergy(b.genome) * 0.2);
    expect(w.food.every((p) => p.energy < 20)).toBe(true);
  });
});

describe('shelter', () => {
  it('grows with the number of blocks', () => {
    const w = lab();
    const f = fort(w, 800, 800);
    expect(shelterRadius(f)).toBe(SHELTER_BASE);
    f.wood = 16;
    expect(shelterRadius(f)).toBe(SHELTER_BASE + 16);
  });

  it('covers builders only', () => {
    const w = lab();
    fort(w, 800, 800);
    const inside = builder(w, 810, 800);
    const outside = builder(w, 900, 800);
    const blob = addCreature(w, { x: 805, y: 800, genome: GENES, brain: still() });
    expect(inShelter(w, inside)).toBe(true);
    expect(inShelter(w, outside)).toBe(false);
    expect(inShelter(w, blob)).toBe(false);
  });

  it('cuts damage from every source by 80%', () => {
    const w = lab();
    fort(w, 800, 800);
    const inside = builder(w, 800, 810, { eat: 1 });
    const outside = builder(w, 1200, 810, { eat: 1 });
    for (const b of [inside, outside]) {
      b.energy = maxEnergy(b.genome) * 0.8;
      addFood(w, 'plant', b.x, b.y, 20, 0.8);
    }
    run(w, 1);
    const lost = (c: Creature) => 1 - c.health;
    expect(lost(outside)).toBeGreaterThan(0.1);
    expect(lost(inside)).toBeCloseTo(lost(outside) * 0.2, 5);
  });

  it('keeps a brute from biting a builder inside it, but not one outside', () => {
    const w = lab();
    fort(w, 800, 800);
    const safe = builder(w, 800, 800);
    const brute = addBrute(w, 800 + radiusOf(safe.genome) + radiusOf(builderGenome(GENES)) * 0 + 20, 800);
    brute.energy = 10;
    run(w, 200);
    expect(safe.health).toBe(1);

    const w2 = lab();
    const exposed = builder(w2, 800, 800);
    const brute2 = addBrute(w2, 820, 800);
    brute2.energy = 10;
    run(w2, 200);
    expect(alive(w2, exposed) && exposed.health === 1).toBe(false);
  });
});

describe('god tools', () => {
  it('drops a crew of three builders', () => {
    const w = lab();
    applyCommand(w, { type: 'spawn', x: 500, y: 500, form: 'builder' });
    expect(w.creatures.filter((c) => c.form === 'builder')).toHaveLength(3);
    expect(w.events.some((e) => e.kind === 'god' && e.detail === 'builders')).toBe(true);
    expect(w.commandLog).toHaveLength(1);
  });

  it('respects maxCreatures and the form cap', () => {
    const w = lab();
    w.settings.maxCreatures = 2;
    applyCommand(w, { type: 'spawn', x: 500, y: 500, form: 'builder' });
    expect(w.creatures).toHaveLength(0);
    expect(w.commandLog).toHaveLength(0);

    const w2 = lab();
    for (let i = 0; i < 11; i++) applyCommand(w2, { type: 'spawn', x: 200 + i * 100, y: 500, form: 'builder' });
    expect(w2.creatures.filter((c) => c.form === 'builder')).toHaveLength(30);
    expect(w2.commandLog).toHaveLength(10);
  });

  it('drops a wood pile and a stone pile with the blocks command', () => {
    const w = lab();
    applyCommand(w, { type: 'blocks', x: 700, y: 700 });
    expect(w.blocks.map((b) => [b.kind, b.count]).sort()).toEqual([['stone', 3], ['wood', 5]]);
    expect(w.events.some((e) => e.kind === 'god' && e.detail === 'blocks')).toBe(true);
    expect(w.commandLog).toHaveLength(1);
  });

  it('cleans and clamps the blocks command, and rejects nonsense', () => {
    expect(cleanCommand({ type: 'blocks', x: -50, y: 99999 })).toMatchObject({ type: 'blocks', x: 0 });
    expect(cleanCommand({ type: 'blocks', x: 'a', y: 1 })).toBeNull();
    expect(cleanCommand({ type: 'blocks', x: NaN, y: 1 })).toBeNull();
    expect(cleanCommand({ type: 'spawn', x: 1, y: 1, form: 'builder' })).toMatchObject({ form: 'builder' });
  });

  it('refuses on rock and beyond MAX_PILES', () => {
    const w = lab();
    rock(w, 700, 700, 30);
    applyCommand(w, { type: 'blocks', x: 700, y: 700 });
    expect(w.blocks).toHaveLength(0);
    expect(w.commandLog).toHaveLength(0);
    for (let i = 0; i < MAX_PILES; i++) applyCommand(w, { type: 'blocks', x: 100 + i * 50, y: 300 });
    expect(w.blocks.length).toBeLessThanOrEqual(MAX_PILES);
    const n = w.blocks.length;
    applyCommand(w, { type: 'blocks', x: 1500, y: 1000 });
    expect(w.blocks).toHaveLength(n);
    expect(n).toBe(MAX_PILES);
  });

  it('replays logged commands to the same piles', () => {
    const w = createWorld('replay-blocks', { initialCreatures: 0, randomEvents: false });
    applyCommand(w, { type: 'blocks', x: 400, y: 400 });
    run(w, 20);
    applyCommand(w, { type: 'blocks', x: 900, y: 500 });
    run(w, 10);
    const again = replay('replay-blocks', w.initialSettings, w.commandLog, w.tick);
    expect(again.blocks).toEqual(w.blocks);
    expect(again.blocks).toHaveLength(4);
  });
});

describe('a new world and arrivals', () => {
  it('starts with a crew of five builders in a species of their own', () => {
    const w = createWorld('crew');
    const builders = w.creatures.filter((c) => c.form === 'builder');
    expect(builders).toHaveLength(5);
    expect(new Set(builders.map((b) => b.speciesId)).size).toBe(1);
    expect(w.blocks).toEqual([]);
    expect(w.forts).toEqual([]);
  });

  it('no builders in small worlds', () => {
    const w = createWorld('tiny-crew', { initialCreatures: 10 });
    expect(w.creatures.some((c) => c.form === 'builder')).toBe(false);
  });

  it('a crew of three wanders in when there are none', () => {
    const w = lab();
    addBrute(w, 300, 300);
    for (let i = 0; i < 3; i++) addCreature(w, { x: 400 + i, y: 300, form: 'dart', genome: GENES, brain: still() });
    addTitan(w, 1500, 1200);
    for (w.tick = 900; w.tick < 900 + 300 * 200 && !w.creatures.some((c) => c.form === 'builder'); w.tick += 300) maybeArrival(w);
    expect(w.creatures.filter((c) => c.form === 'builder')).toHaveLength(3);
    expect(w.events.at(-1)).toMatchObject({ kind: 'arrival', detail: 'builders' });
  });
});

describe('saving', () => {
  it('round-trips forts, piles, carrying and dust', () => {
    const w = lab();
    fort(w, 800, 800, 5, 2);
    w.blocks.push({ id: w.nextId++, x: 500, y: 500, kind: 'wood', count: 4 });
    const b = builder(w, 810, 800);
    b.carrying = 'stone';
    b.work = -3;
    w.effects.push({ kind: 'dust', x: 800, y: 800, radius: 12, age: 1, duration: 12 });
    const copy = deserialize(serialize(w));
    expect(copy.forts).toEqual(w.forts);
    expect(copy.blocks).toEqual(w.blocks);
    expect(copy.creatures[0].carrying).toBe('stone');
    expect(copy.creatures[0].work).toBe(-3);
    expect(copy.effects[0].kind).toBe('dust');
  });

  it('loads an old save that has no forts, piles or builders', () => {
    const w = lab();
    addBrute(w, 500, 500);
    const data = JSON.parse(serialize(w));
    delete data.world.forts;
    delete data.world.blocks;
    const copy = deserialize(JSON.stringify(data));
    expect(copy.forts).toEqual([]);
    expect(copy.blocks).toEqual([]);
    stepWorld(copy);
  });

  it('rejects damaged forts and piles', () => {
    const w = lab();
    fort(w, 800, 800, 1, 0);
    const bad = JSON.parse(serialize(w));
    bad.world.forts[0].wood = 'lots';
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
    const bad2 = JSON.parse(serialize(w));
    bad2.world.blocks = [{ id: 1, x: 5, y: 5, kind: 'gold', count: 1 }];
    expect(() => deserialize(JSON.stringify(bad2))).toThrow();
  });
});

describe('stage 1 follow-ups', () => {
  it('editGene cannot change a titan size, and is not logged', () => {
    const w = lab();
    const t = addTitan(w, 800, 800);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 15 });
    const logged = w.commandLog.length;
    applyCommand(w, { type: 'editGene', creatureId: t.id, gene: 'size', value: 1 });
    expect(t.genome.size).toBe(15);
    expect(w.commandLog).toHaveLength(logged);
    applyCommand(w, { type: 'editGene', creatureId: t.id, gene: 'speed', value: 1.2 });
    expect(t.genome.speed).toBe(1.2);
  });

  it('a brute notices and flees a huge titan whose centre is far off but whose edge is near', () => {
    const w = lab();
    const t = addTitan(w, 1000, 800);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 25 });
    const edge = radiusOf(t.genome);
    const brute = addBrute(w, 1000 + edge + 60, 800);
    const gap = () => Math.hypot(brute.x - t.x, brute.y - t.y) - edge;
    expect(gap()).toBeLessThan(BRUTE_FLEES_TITAN);
    const before = gap();
    run(w, 40);
    expect(gap()).toBeGreaterThan(before);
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
  const g = builderGenome(GENES);
  const pose = (over: Partial<Pose> = {}): Pose => ({
    r: 5, heading: 0.7, phase: 1.3, gait: 0.5, mood: 'idle', lod: 2, youth: 0, health: 1, form: 'builder', ...over,
  });

  it.each([0, 1, 2] as const)('draws a builder at lod %i, empty, with wood, with stone, and hammering', (lod) => {
    for (const over of [{}, { carrying: 'wood' as const }, { carrying: 'stone' as const }, { building: true }, { youth: 1 }]) {
      const { ctx, depth } = ctxFake();
      expect(() => drawCreature(ctx, g, pose({ lod, ...over }), {})).not.toThrow();
      expect(depth()).toBe(0);
      const sprites = (_k: string, _e: number, paint: (c: CanvasRenderingContext2D) => void) => { paint(ctxFake().ctx); return {} as HTMLCanvasElement; };
      expect(() => stampCreature(ctxFake().ctx, sprites, g, pose({ lod, ...over }), {})).not.toThrow();
    }
  });

  it('draws piles of every size and kind', () => {
    for (const kind of ['wood', 'stone'] as const) {
      for (const count of [1, 3, 5, 12, 40]) {
        const { ctx, depth } = ctxFake();
        expect(() => drawBlockPile(ctx, { id: 1, x: 10, y: 10, kind, count })).not.toThrow();
        expect(depth()).toBe(0);
      }
    }
  });

  it.each([0, 1, 5, 11, 12, 18, 25, 40])('draws a fort of %i blocks', (blocks) => {
    for (const stoneShare of [0, 0.4, 1]) {
      const stone = Math.round(blocks * stoneShare);
      const f: Fort = { id: 1, x: 100, y: 100, wood: blocks - stone, stone, carrierId: null };
      const { ctx, depth } = ctxFake();
      expect(() => drawFort(ctx, f, 1234)).not.toThrow();
      expect(() => drawShelter(ctx, f, 0.8)).not.toThrow();
      expect(depth()).toBe(0);
    }
  });

  it('draws dust puffs through their whole life', () => {
    for (const age of [0, 5, 13]) {
      expect(() => drawEffect(ctxFake().ctx, { kind: 'dust', x: 10, y: 10, radius: 14, age, duration: 14 }, 1, 0)).not.toThrow();
    }
  });

  it('renders a world with builders, piles and forts', () => {
    const w = lab();
    fort(w, 600, 600, 10, 5);
    w.blocks.push({ id: 7, x: 700, y: 650, kind: 'wood', count: 3 });
    const b = builder(w, 640, 600);
    b.carrying = 'stone';
    w.effects.push({ kind: 'dust', x: 600, y: 600, radius: 14, age: 2, duration: 14 });
    const main = ctxFake().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600,
      getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const zoom of [0.2, 0.6, 3]) {
      r.camera.zoom = zoom;
      r.centerOn(620, 620);
      expect(() => r.render(w, { selectedId: b.id, showVision: true, timeMs: 500 })).not.toThrow();
    }
  });
});

describe('words and buttons', () => {
  const voice = (kind: string, detail: string) => {
    const w = lab();
    const lines = new Set<string>();
    for (let i = 1; i <= 80; i++) {
      const line = narrate({ id: i, tick: 1, kind: kind as never, detail, actor: 'Hob' }, w);
      if (line) lines.add(line);
    }
    return [...lines];
  };

  it('has lines for the first block, a ready fort, builders arriving and the two god tools', () => {
    expect(voice('build', 'first').length).toBeGreaterThanOrEqual(4);
    expect(voice('build', 'ready').length).toBeGreaterThanOrEqual(4);
    expect(voice('arrival', 'builders').length).toBeGreaterThanOrEqual(4);
    expect(voice('god', 'builders').length).toBeGreaterThanOrEqual(4);
    expect(voice('god', 'blocks').length).toBeGreaterThanOrEqual(4);
    expect(voice('build', 'first').some((l) => l.includes('Hob'))).toBe(true);
  });

  it('describes the species', () => {
    const w = lab();
    builder(w, 100, 100);
    const text = speciesBlurb(w.species[0], w);
    expect(text).toMatch(/builder/i);
  });

  it('names the two tools', () => {
    expect(toolInfo({ type: 'builders' })).toMatchObject({ label: 'Builders', icon: '👷' });
    expect(toolInfo({ type: 'blocks' })).toMatchObject({ label: 'Blocks', icon: '🧱' });
  });
});
