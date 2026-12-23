import { CREWLESS_DECAY } from '../src/sim/crew';
import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Genome, World } from '../src/core/types';
import { applyCommand, cleanCommand } from '../src/sim/commands';
import { maybeArrival, startSlab } from '../src/sim/disasters';
import { PACK_SIZE } from '../src/sim/forms';
import {
  CABBAGE_ENERGY, GIANT_RADIUS, cabbageCap, cabbageSize, MAX_GIANTS, SLAB_ENERGY, addFood, addGiant, updateFood,
} from '../src/sim/food';
import { addBrute, addCreature, addDartPack, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';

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

/** A flat, empty, quiet world with no growth and no random events. */
function lab(): World {
  const w = createWorld('forms', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const alive = (w: World, c: Creature) => w.creatures.includes(c);
const blob = (w: World, x: number, y: number, over: Partial<Genome> = {}, out: Partial<Record<Output, number>> = {}) =>
  addCreature(w, { x, y, genome: { ...GENES, ...over }, brain: still(out) });

describe('brutes and darts in a new world', () => {
  it('starts with one brute, two packs of three darts, five builders, three magpies and a titan beside the ancestors', () => {
    const w = createWorld('hello');
    const count = (form: string) => w.creatures.filter((c) => c.form === form).length;
    expect([count('blob'), count('brute'), count('dart')]).toEqual([150, 1, 6]);
    expect(count('titan')).toBe(1);
    expect(count('builder')).toBe(5);
    expect(count('magpie')).toBe(3);
    const forms = w.species.map((s) => s.form ?? 'blob').sort();
    expect(forms).toEqual(['blob', 'brute', 'builder', 'dart', 'magpie', 'titan']);
  });

  it('gives small worlds only ancestors', () => {
    const w = createWorld('tiny', { initialCreatures: 10 });
    expect(w.creatures.every((c) => c.form === 'blob')).toBe(true);
  });

  it('keeps brutes big and darts tiny', () => {
    const w = lab();
    const brute = addBrute(w, 500, 500);
    const [dart] = addDartPack(w, 800, 500);
    expect(brute.genome.size).toBeGreaterThanOrEqual(2);
    expect(dart.genome.size).toBeLessThanOrEqual(0.6);
    expect(brute.speciesId).not.toBe(dart.speciesId);
  });
});

describe('brute', () => {
  it('hunts and eats a smaller creature that is standing still', () => {
    const w = lab();
    const brute = addBrute(w, 1000, 800);
    const prey = blob(w, 1060, 800);
    run(w, 600);
    expect(alive(w, brute)).toBe(true);
    expect(alive(w, prey)).toBe(false);
    expect(brute.kills).toBe(1);
  });

  it('does not attack something as big as itself', () => {
    const w = lab();
    const brute = addBrute(w, 1000, 800);
    const other = blob(w, 1030, 800, { size: 2.4 });
    run(w, 300);
    expect(alive(w, other) && other.health).toBe(1);
    expect(brute.kills).toBe(0);
  });

  it('shrugs off a gang of fierce ordinary creatures', () => {
    const w = lab();
    const brute = addBrute(w, 1000, 800);
    // Bigger than the brute is impossible, so give them every other edge: size, diet and a hunger to attack.
    for (let i = 0; i < 5; i++) {
      blob(w, 1030 + i * 4, 800 + (i - 2) * 6, { size: 2.2, diet: 1, speed: 0.5 }, { attack: 1 });
    }
    brute.energy = maxEnergy(brute.genome);
    run(w, 200);
    expect(alive(w, brute)).toBe(true);
    expect(brute.health).toBeGreaterThan(0.7);
  });
});

describe('darts', () => {
  const fight = (seed: string, darts: number) => {
    const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
    w.terrain.cells.fill(TERRAIN.indexOf('grass'));
    w.food = [];
    const brute = addBrute(w, 1200, 800);
    const pack = addDartPack(w, 1290, 800);
    while (pack.length > darts) w.creatures.splice(w.creatures.indexOf(pack.pop()!), 1);
    for (let t = 0; t < 900 && alive(w, brute); t++) stepWorld(w);
    // The seasons can wear a brute down in the hot east; only a dart kill counts.
    return !alive(w, brute) && w.lineage[brute.id]?.cause !== 'exposure';
  };

  it('three together bring a brute down most of the time', () => {
    expect(PACK_SIZE).toBe(3);
    const wins = Array.from({ length: 12 }, (_, i) => fight(`pack${i}`, 3)).filter(Boolean).length;
    expect(wins).toBeGreaterThanOrEqual(7);
  });

  it('one or two together never can', () => {
    for (let i = 0; i < 6; i++) {
      expect(fight(`one${i}`, 1)).toBe(false);
      expect(fight(`two${i}`, 2)).toBe(false);
    }
  });

  it('are eaten by a hungry ordinary creature, without it needing to want to attack', () => {
    const w = lab();
    const hunter = blob(w, 1000, 800, {}, { attack: -1 });
    hunter.energy = maxEnergy(hunter.genome) * 0.3;
    const [dart] = addDartPack(w, 1004, 800);
    dart.health = 0.5; // a wounded dart cannot outrun the bite that is already on its way
    // keep the pack away from the other two so the lone dart cannot run
    for (const o of w.creatures.filter((c) => c.form === 'dart' && c !== dart)) w.creatures.splice(w.creatures.indexOf(o), 1);
    run(w, 40);
    expect(alive(w, dart)).toBe(false);
  });

  it('are left alone by a well-fed ordinary creature that does not want to fight', () => {
    const w = lab();
    const full = blob(w, 1000, 800, {}, { attack: -1 });
    full.energy = maxEnergy(full.genome);
    const [dart] = addDartPack(w, 1004, 800);
    for (const o of w.creatures.filter((c) => c.form === 'dart' && c !== dart)) w.creatures.splice(w.creatures.indexOf(o), 1);
    full.x = dart.x; full.y = dart.y;
    run(w, 20);
    expect(alive(w, dart)).toBe(true);
  });
});

describe('forms and saves', () => {
  it('survive a save and load, and children keep the form', () => {
    const w = createWorld('save');
    run(w, 50);
    const copy = deserialize(serialize(w));
    expect(copy.creatures.map((c) => c.form)).toEqual(w.creatures.map((c) => c.form));
    expect(copy.species.map((s) => s.form)).toEqual(w.species.map((s) => s.form));
  });

  it('load as blobs from a save that predates them', () => {
    const w = createWorld('old', { initialCreatures: 10 });
    const data = JSON.parse(serialize(w));
    for (const c of data.world.creatures) delete c.form;
    const copy = deserialize(JSON.stringify(data));
    expect(copy.creatures.every((c) => c.form === 'blob')).toBe(true);
  });

  it('refuse an unknown form', () => {
    const w = createWorld('bad', { initialCreatures: 10 });
    const data = JSON.parse(serialize(w));
    data.world.creatures[0].form = 'dragon';
    expect(() => deserialize(JSON.stringify(data))).toThrow(/form/);
  });
});

describe('god tools for forms', () => {
  it('drops a brute or a pack of darts', () => {
    const w = lab();
    applyCommand(w, { type: 'spawn', x: 600, y: 600, form: 'brute' });
    applyCommand(w, { type: 'spawn', x: 900, y: 600, form: 'dart' });
    expect(w.creatures.map((c) => c.form)).toEqual(['brute', 'dart', 'dart', 'dart']);
    expect(w.events.filter((e) => e.kind === 'god').map((e) => e.detail)).toEqual(['brute', 'darts']);
    expect(w.commandLog).toHaveLength(2);
  });

  it('refuses a pack that would not fit and an unknown form', () => {
    const w = lab();
    w.settings.maxCreatures = 2;
    applyCommand(w, { type: 'spawn', x: 900, y: 600, form: 'dart' });
    expect(w.creatures).toHaveLength(0);
    expect(cleanCommand({ type: 'spawn', x: 1, y: 1, form: 'dragon' })).toBeNull();
    expect(cleanCommand({ type: 'spawn', x: 1, y: 1, form: 'blob' })).toEqual({ type: 'spawn', x: 1, y: 1 });
  });
});

describe('giant food', () => {
  it('a slab feeds several creatures at once, from its edge, and rots away in about two days', () => {
    const w = lab();
    expect(addGiant(w, 'slab', 1000, 800)).toBe(true);
    const eaters = [0, 1, 2].map((i) => blob(w, 1000 + GIANT_RADIUS + 8, 800 + i * 6, { diet: 1 }, { eat: 1 }));
    for (const e of eaters) e.energy = 10;
    run(w, 20);
    expect(eaters.every((e) => e.energy > 10)).toBe(true);
    const lone = lab();
    addGiant(lone, 'slab', 1000, 800);
    for (let i = 0; i < 700; i++) updateFood(lone);
    expect(lone.food).toHaveLength(0);
    const half = lab();
    addGiant(half, 'slab', 1000, 800);
    for (let i = 0; i < 300; i++) updateFood(half);
    expect(half.food[0].energy).toBeCloseTo(SLAB_ENERGY / 2, 0);
  });

  it('a cabbage regrows after it is nibbled, and does not wither', () => {
    const w = lab();
    addGiant(w, 'cabbage', 1000, 800);
    const cabbage = w.food[0];
    cabbage.energy = 100;
    for (let i = 0; i < 400; i++) updateFood(w);
    expect(w.food[0].energy).toBeGreaterThan(100);
    expect(w.food[0].energy).toBeLessThanOrEqual(cabbageCap(cabbageSize(w.food[0].age)));
    for (let i = 0; i < 5000; i++) updateFood(w);
    expect(w.food).toHaveLength(1);
    // it keeps growing, so its cap (and its table) is larger than the starting 1000
    expect(w.food[0].energy).toBeGreaterThan(CABBAGE_ENERGY);
    expect(w.food[0].energy).toBeLessThanOrEqual(cabbageCap(cabbageSize(w.food[0].age)));
  });

  it('a cabbage is eaten a bite at a time', () => {
    const w = lab();
    addGiant(w, 'cabbage', 1000, 800);
    const eater = blob(w, 1000, 800, {}, { eat: 1 });
    eater.energy = 10;
    run(w, 5);
    expect(w.food[0].energy).toBeGreaterThan(CABBAGE_ENERGY - 60);
    expect(eater.energy).toBeGreaterThan(10);
  });

  it('there is a limit to how many exist', () => {
    const w = lab();
    for (let i = 0; i < MAX_GIANTS; i++) expect(addGiant(w, 'slab', 100 + i * 50, 100)).toBe(true);
    expect(addGiant(w, 'slab', 100, 300)).toBe(false);
    expect(w.food).toHaveLength(MAX_GIANTS);
  });

  it('god command places them, announces them and replays', () => {
    const w = lab();
    applyCommand(w, { type: 'giant', x: 500, y: 500, giant: 'slab' });
    applyCommand(w, { type: 'giant', x: 700, y: 500, giant: 'cabbage' });
    expect(w.food.map((f) => [f.kind, f.giant])).toEqual([['meat', 'slab'], ['plant', 'cabbage']]);
    expect(w.events.filter((e) => e.kind === 'god').map((e) => e.detail)).toEqual(['slab', 'cabbage']);
    expect(w.commandLog).toHaveLength(2);
    expect(cleanCommand({ type: 'giant', x: 1, y: 1, giant: 'tree' })).toBeNull();
    const copy = deserialize(serialize(w));
    expect(copy.food.map((f) => f.giant)).toEqual(['slab', 'cabbage']);
  });

  it('a slab falls from the sky as a random event, and not onto rock', () => {
    const w = lab();
    startSlab(w, 500, 500);
    expect(w.food[0].giant).toBe('slab');
    expect(w.events.at(-1)).toMatchObject({ kind: 'arrival', detail: 'slab' });
    const rock = lab();
    rock.terrain.cells.fill(TERRAIN.indexOf('rock'));
    startSlab(rock, 500, 500);
    expect(rock.food).toHaveLength(0);
  });

  it('ordinary food is untouched', () => {
    const w = lab();
    addFood(w, 'meat', 10, 10, 30, 0);
    expect(w.food[0].giant).toBeUndefined();
    expect('giant' in w.food[0]).toBe(false);
  });
});

describe('titan', () => {
  const titans = (w: World) => w.creatures.filter((c) => c.form === 'titan');

  it('is vastly bigger than any other creature and has its own species', () => {
    const w = lab();
    const titan = addTitan(w, 1000, 800);
    const brute = addBrute(w, 1400, 800);
    expect(titan.genome.size).toBeGreaterThan(brute.genome.size * 2);
    expect(titan.speciesId).not.toBe(brute.speciesId);
    expect(w.species.find((s) => s.id === titan.speciesId)?.form).toBe('titan');
  });

  it('takes no damage from creatures that attack it', () => {
    const w = lab();
    const titan = addTitan(w, 1000, 800);
    for (let i = 0; i < 5; i++) {
      blob(w, 1000 + 50 + i * 3, 800 + (i - 2) * 6, { size: 2.4, diet: 1 }, { attack: 1 });
    }
    run(w, 200);
    // nothing bites it; all it loses is the slow fading of a titan with no crew
    expect(titan.health).toBeCloseTo(1 - 200 * CREWLESS_DECAY, 6);
  });

  it('stomps a brute that cannot get away', () => {
    const w = lab();
    addTitan(w, 1000, 800);
    const brute = addBrute(w, 1060, 800);
    brute.genome.speed = 0.05;
    run(w, 400);
    expect(alive(w, brute)).toBe(false);
    expect(w.events.some((e) => e.kind === 'kill' && e.detail === 'stomped')).toBe(true);
  });

  it('is run from by a brute that has room to run', () => {
    const w = lab();
    const titan = addTitan(w, 1000, 800);
    const brute = addBrute(w, 1100, 800);
    const gap = () => Math.hypot(brute.x - titan.x, brute.y - titan.y);
    const before = gap();
    run(w, 60);
    expect(gap()).toBeGreaterThan(before);
  });

  it('walks to a giant cabbage and eats it', () => {
    const w = lab();
    const titan = addTitan(w, 1000, 800);
    titan.energy = 150;
    addGiant(w, 'cabbage', 1120, 800);
    run(w, 300); // it may first have to pivot to face it
    expect(titan.energy).toBeGreaterThan(150);
    // nibbled, or eaten to the last leaf
    expect(w.food.every((f) => f.energy < CABBAGE_ENERGY)).toBe(true);
  });

  it('does not breed, however well fed', () => {
    const w = lab();
    const titan = addTitan(w, 1000, 800);
    titan.age = 5000;
    for (let i = 0; i < 600; i++) { titan.energy = maxEnergy(titan.genome); titan.breedCooldown = 0; stepWorld(w); }
    expect(titans(w)).toHaveLength(1);
  });

  it('can be dropped by the god tool, four at most', () => {
    const w = lab();
    for (let i = 0; i < 5; i++) applyCommand(w, { type: 'spawn', x: 400 + i * 300, y: 600, form: 'titan' });
    expect(titans(w)).toHaveLength(4);
    expect(w.events.filter((e) => e.kind === 'god' && e.detail === 'titan')).toHaveLength(4);
    expect(w.commandLog).toHaveLength(4);
  });

  it('wanders in by itself once the brute and darts are present and no titan is', () => {
    const w = lab();
    addBrute(w, 300, 300);
    addDartPack(w, 400, 300);
    for (w.tick = 900; w.tick < 900 + 300 * 120 && titans(w).length === 0; w.tick += 300) maybeArrival(w);
    expect(titans(w)).toHaveLength(1);
    expect(w.events.at(-1)).toMatchObject({ kind: 'arrival', detail: 'titan' });
  });

  it('keeps its size through a save and load', () => {
    const w = lab();
    addTitan(w, 1000, 800);
    const copy = deserialize(serialize(w));
    expect(copy.creatures[0].genome.size).toBeGreaterThan(2.5);
    expect(copy.species[0].founder.size).toBeGreaterThan(2.5);
  });

  it('lives a long time among ordinary creatures without starving', () => {
    const w = createWorld('titan-life', { randomEvents: false });
    const titan = addTitan(w, 1200, 800);
    run(w, 3000);
    expect(alive(w, titan)).toBe(true);
  });
});

describe('titan and the weather', () => {
  it('does not suffer from exposure in the coldest land', () => {
    const w = lab();
    w.terrain.cells.fill(TERRAIN.indexOf('tundra'));
    w.settings.temperature = -1;
    const titan = addTitan(w, 1000, 800);
    titan.energy = maxEnergy(titan.genome);
    run(w, 1500);
    expect(titan.health).toBeCloseTo(1 - 1500 * CREWLESS_DECAY, 6); // the cold does nothing; only the lack of crew
  });
});
