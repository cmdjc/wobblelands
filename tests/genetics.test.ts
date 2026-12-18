import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, type GeneName, type Genome } from '../src/core/types';
import { crossoverBrain, mutateBrain, randomBrain, think } from '../src/sim/brain';
import type { World } from '../src/core/types';
import { speciesName } from '../src/flavor/names';
import { SPECIES_THRESHOLD, assignSpecies, updateSpecies } from '../src/sim/species';
import { GENE_RANGES, crossover, genomeDistance, mutateGenome, randomGenome } from '../src/sim/genome';

const names = Object.keys(GENE_RANGES) as GeneName[];
const rng = (rngState = 1) => ({ rngState });
const inRange = (g: Genome) =>
  names.every((n) => Number.isFinite(g[n]) && g[n] >= GENE_RANGES[n][0] && g[n] <= GENE_RANGES[n][1]);
const base = (over: Partial<Genome> = {}): Genome => ({
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0.1, thermal: 0, lifespan: 1,
  brood: 0.5, sexuality: 0.1, choosiness: 0.5, hue: 120, pattern: 0.5, ...over,
});

describe('randomGenome', () => {
  it('makes clueless herbivorous asexual ancestors in a narrow hue band', () => {
    const h = rng(7);
    const all = Array.from({ length: 500 }, () => randomGenome(h));
    for (const g of all) {
      expect(inRange(g)).toBe(true);
      expect(g.diet).toBeLessThan(0.2);
      expect(g.sexuality).toBeLessThan(0.3);
      expect(g.choosiness).toBeGreaterThanOrEqual(0.3);
      expect(g.choosiness).toBeLessThanOrEqual(0.7);
    }
    const hues = all.map((g) => g.hue);
    expect(Math.max(...hues) - Math.min(...hues)).toBeLessThanOrEqual(60);
    expect(new Set(hues).size).toBeGreaterThan(400);
  });
});

describe('mutateGenome', () => {
  it('stays in range over 2000 generations, even at a high rate', () => {
    for (const rate of [1, 10]) {
      const h = rng(3);
      let g = base();
      for (let i = 0; i < 2000; i++) {
        g = mutateGenome(g, h, rate);
        expect(inRange(g)).toBe(true);
      }
    }
  });
  it('gives the same result from the same rng state and does not touch the input', () => {
    const parent = base();
    expect(mutateGenome(parent, rng(5), 1)).toEqual(mutateGenome(parent, rng(5), 1));
    expect(mutateGenome(parent, rng(5), 1)).not.toEqual(parent);
    expect(parent).toEqual(base());
  });
  it('leaves genes unchanged at rate 0', () => {
    const h = rng(9);
    for (let i = 0; i < 100; i++) expect(mutateGenome(base(), h, 0)).toEqual(base());
  });
  it('wraps hue instead of clamping it', () => {
    const h = rng(11);
    const hues = Array.from({ length: 200 }, () => mutateGenome(base({ hue: 359 }), h, 1).hue);
    expect(hues.some((v) => v < 30)).toBe(true);
    expect(hues.some((v) => v > 330)).toBe(true);
  });
  it('can drift from asexual to sexual', () => {
    const h = rng(13);
    let g = base();
    let max = g.sexuality;
    for (let i = 0; i < 2000; i++) {
      g = mutateGenome(g, h, 1);
      max = Math.max(max, g.sexuality);
    }
    expect(max).toBeGreaterThan(0.5);
  });
});

describe('crossover', () => {
  it('takes each gene from one of the two parents', () => {
    const a = base();
    const b = base({
      size: 2, speed: 2, sense: 1.5, fov: 0.9, diet: 0.9, toxinResist: 0.8, thermal: 0.7,
      lifespan: 1.8, brood: 0.7, sexuality: 0.9, choosiness: 0.1, hue: 300, pattern: 0.9,
    });
    const child = crossover(a, b, rng(17));
    for (const n of names) expect([a[n], b[n]]).toContain(child[n]);
    expect(names.some((n) => child[n] === a[n])).toBe(true);
    expect(names.some((n) => child[n] === b[n])).toBe(true);
  });
});

describe('genomeDistance', () => {
  it('is 0 for identical genomes and symmetric', () => {
    const h = rng(19);
    const a = randomGenome(h);
    const b = mutateGenome(a, h, 5);
    expect(genomeDistance(a, a)).toBe(0);
    expect(genomeDistance(a, b)).toBeGreaterThan(0);
    expect(genomeDistance(a, b)).toBeCloseTo(genomeDistance(b, a), 12);
  });
  it('is about 1 for opposite genomes', () => {
    const lo = base();
    const hi = base();
    for (const n of names) [lo[n], hi[n]] = GENE_RANGES[n];
    lo.hue = 0;
    hi.hue = 180;
    expect(genomeDistance(lo, hi)).toBeCloseTo(1, 6);
  });
  it('weighs diet, size, hue and thermal more than other genes', () => {
    const full = (n: GeneName) => {
      const [lo, hi] = GENE_RANGES[n];
      return genomeDistance(base({ [n]: lo }), base({ [n]: n === 'hue' ? 180 : hi }));
    };
    const major: GeneName[] = ['diet', 'size', 'hue', 'thermal'];
    const minor = names.filter((n) => !major.includes(n));
    expect(Math.min(...major.map(full))).toBeGreaterThan(Math.max(...minor.map(full)));
  });
  it('treats hue as a circle', () => {
    expect(genomeDistance(base({ hue: 355 }), base({ hue: 5 })))
      .toBeCloseTo(genomeDistance(base({ hue: 100 }), base({ hue: 110 })), 12);
  });
});

const IN = BRAIN_INPUTS.length;
const OUT = BRAIN_OUTPUTS.length;
const HROW = IN + HIDDEN + 1;
const SIZE = HROW * HIDDEN + (HIDDEN + 1) * OUT;
const zeros = (n: number) => new Array<number>(n).fill(0);

describe('brain', () => {
  it('has one weight per connection, all finite', () => {
    const w = randomBrain(rng(21));
    expect(w).toHaveLength(SIZE);
    expect(w.every(Number.isFinite)).toBe(true);
    expect(new Set(w).size).toBeGreaterThan(SIZE / 2);
  });

  it('lays weights out as input, recurrent, bias per hidden neuron, then hidden, bias per output', () => {
    const w = zeros(SIZE);
    w[2] = 0.5;                                 // input 2 -> hidden 0
    w[HROW + IN + 3] = 0.7;                     // hidden 3 (previous) -> hidden 1
    w[2 * HROW + IN + HIDDEN] = -0.3;           // bias -> hidden 2
    w[HROW * HIDDEN + 1] = 1.5;                 // hidden 1 -> output 0
    w[HROW * HIDDEN + (HIDDEN + 1) + HIDDEN] = 0.4; // bias -> output 1
    const inputs = zeros(IN);
    inputs[2] = 1;
    const hidden = zeros(HIDDEN);
    hidden[3] = 1;
    const r = think(w, inputs, hidden);
    expect(r.hidden).toHaveLength(HIDDEN);
    expect(r.outputs).toHaveLength(OUT);
    expect(r.hidden[0]).toBeCloseTo(Math.tanh(0.5), 12);
    expect(r.hidden[1]).toBeCloseTo(Math.tanh(0.7), 12);
    expect(r.hidden[2]).toBeCloseTo(Math.tanh(-0.3), 12);
    expect(r.outputs[0]).toBeCloseTo(Math.tanh(1.5 * Math.tanh(0.7)), 12);
    expect(r.outputs[1]).toBeCloseTo(Math.tanh(0.4), 12);
  });

  it('thinks purely, within -1..1, and remembers', () => {
    const h = rng(23);
    const w = randomBrain(h);
    const inputs = Array.from({ length: IN }, (_, i) => (i % 3) - 1);
    const hidden = zeros(HIDDEN);
    const before = { w: [...w], inputs: [...inputs], hidden: [...hidden], rng: h.rngState };
    const first = think(w, inputs, hidden);
    expect(think(w, inputs, hidden)).toEqual(first);
    expect({ w, inputs, hidden, rng: h.rngState }).toEqual(before);
    expect(first.outputs.every((v) => v >= -1 && v <= 1)).toBe(true);
    expect(think(w, inputs, first.hidden).outputs).not.toEqual(first.outputs);
  });

  it('mutates a few weights, deterministically, and none at rate 0', () => {
    const w = randomBrain(rng(25));
    const copy = [...w];
    expect(mutateBrain(w, rng(1), 0)).toEqual(w);
    const m = mutateBrain(w, rng(1), 1);
    expect(mutateBrain(w, rng(1), 1)).toEqual(m);
    expect(w).toEqual(copy);
    const changed = m.filter((v, i) => v !== w[i]).length;
    expect(changed).toBeGreaterThan(SIZE * 0.03);
    expect(changed).toBeLessThan(SIZE * 0.16);
  });

  it('keeps weights bounded over many generations', () => {
    const h = rng(27);
    let w = randomBrain(h);
    for (let i = 0; i < 2000; i++) w = mutateBrain(w, h, 5);
    expect(w.every((v) => Math.abs(v) <= 5)).toBe(true);
  });

  it('crosses over whole neurons from both parents', () => {
    const a = zeros(SIZE).fill(1);
    const b = zeros(SIZE).fill(2);
    const child = crossoverBrain(a, b, rng(29));
    expect(child).toHaveLength(SIZE);
    expect(child).toContain(1);
    expect(child).toContain(2);
    for (let n = 0; n < HIDDEN; n++) expect(new Set(child.slice(n * HROW, (n + 1) * HROW)).size).toBe(1);
    for (let o = 0; o < OUT; o++) {
      const start = HROW * HIDDEN + o * (HIDDEN + 1);
      expect(new Set(child.slice(start, start + HIDDEN + 1)).size).toBe(1);
    }
  });
});

const world = () =>
  ({ seed: 'test', tick: 0, nextId: 1, species: [], creatures: [], events: [] }) as unknown as World;
const born = (w: World, g: Genome, parent: number | null) => {
  const speciesId = assignSpecies(w, g, parent);
  w.creatures.push({ speciesId } as World['creatures'][number]);
  return speciesId;
};
const herbivore = base();
const carnivore = base({ diet: 1, size: 2, hue: 300 });
const kinds = (w: World) => w.events.map((e) => e.kind);

describe('species', () => {
  it('founds a first species silently, with the founder genome and a generated name', () => {
    const w = world();
    w.tick = 42;
    const id = born(w, herbivore, null);
    expect(w.species).toEqual([{
      id, ...speciesName('test', id), parentId: null, bornTick: 42, extinctTick: null,
      founder: herbivore, count: 1, peakCount: 1, totalBorn: 1,
    }]);
    expect(w.species[0].founder).not.toBe(herbivore);
    expect(w.nextId).toBeGreaterThan(id);
    expect(w.events).toEqual([]);
  });

  it('keeps the parent species while close to its founder', () => {
    const w = world();
    const id = born(w, herbivore, null);
    expect(born(w, base({ size: 1.1 }), id)).toBe(id);
    expect(w.species).toHaveLength(1);
    expect(w.species[0]).toMatchObject({ count: 2, peakCount: 2, totalBorn: 2 });
  });

  it('founds a child species and announces it when a newborn has drifted', () => {
    const w = world();
    const parent = born(w, herbivore, null);
    expect(genomeDistance(herbivore, carnivore)).toBeGreaterThan(SPECIES_THRESHOLD);
    const child = born(w, carnivore, parent);
    expect(child).not.toBe(parent);
    expect(w.species[1]).toMatchObject({ id: child, parentId: parent, count: 1 });
    expect(w.events).toMatchObject([{ kind: 'speciation', speciesId: child, species: w.species[1].name }]);
  });

  it('joins the closest living species within the threshold', () => {
    const w = world();
    const other = born(w, carnivore, null);
    const low = born(w, base({ diet: 0.1 }), null);
    const high = born(w, base({ diet: 0.9 }), null);
    expect(new Set([other, low, high]).size).toBe(3);
    expect(born(w, base({ diet: 0.55 }), other)).toBe(high);
    expect(born(w, base({ diet: 0.45 }), other)).toBe(low);
    expect(w.species).toHaveLength(3);
  });

  it('marks extinction once, and never joins an extinct species', () => {
    const w = world();
    const first = born(w, herbivore, null);
    const other = born(w, carnivore, null);
    w.creatures = w.creatures.filter((c) => c.speciesId !== first);
    w.tick = 500;
    updateSpecies(w);
    w.tick = 600;
    updateSpecies(w);
    expect(w.species[0]).toMatchObject({ count: 0, peakCount: 1, extinctTick: 500 });
    expect(w.species[1]).toMatchObject({ count: 1, extinctTick: null });
    expect(w.events.filter((e) => e.kind === 'extinction'))
      .toMatchObject([{ speciesId: first, species: w.species[0].name, tick: 500 }]);
    expect(born(w, herbivore, other)).not.toBe(first);
  });

  it('recounts members and keeps the peak', () => {
    const w = world();
    const id = born(w, herbivore, null);
    for (let i = 0; i < 4; i++) born(w, herbivore, id);
    w.creatures.length = 2;
    updateSpecies(w);
    expect(w.species[0]).toMatchObject({ count: 2, peakCount: 5, totalBorn: 5 });
    expect(kinds(w)).toEqual([]);
  });

  it('revives a species when its own child turns up after it was written off', () => {
    const w = world();
    const id = born(w, herbivore, null);
    w.creatures = [];
    updateSpecies(w);
    expect(born(w, herbivore, id)).toBe(id);
    expect(w.species[0]).toMatchObject({ extinctTick: null, count: 1 });
  });
});
