import { describe, expect, it } from 'vitest';
import { creatureName, speciesName } from '../src/flavor/names';
import { narrate, obituary, speciesBlurb } from '../src/flavor/narrator';
import type { Ancestor, Command, DeathCause, EventKind, Genome, SimEvent, Species, World } from '../src/core/types';

const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('creatureName', () => {
  it('is deterministic and depends on the seed', () => {
    expect(ids(50).map((i) => creatureName('a', i))).toEqual(ids(50).map((i) => creatureName('a', i)));
    expect(ids(50).map((i) => creatureName('a', i))).not.toEqual(ids(50).map((i) => creatureName('b', i)));
  });
  it('rarely repeats and has a large pool', () => {
    expect(new Set(ids(500).map((i) => creatureName('s', i))).size).toBeGreaterThan(400);
    expect(new Set(ids(10000).map((i) => creatureName('s', i))).size).toBeGreaterThan(2000);
  });
  it('gives an epithet only occasionally', () => {
    const share = ids(2000).filter((i) => / the /.test(creatureName('s', i))).length / 2000;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.45);
  });
});

describe('speciesName', () => {
  it('is a deterministic common name plus two-word mock Latin, mostly unique', () => {
    expect(speciesName('s', 7)).toEqual(speciesName('s', 7));
    const all = ids(200).map((i) => speciesName('s', i));
    for (const n of all) {
      expect(n.name).toMatch(/^[A-Z][\w' -]+$/);
      expect(n.latin).toMatch(/^[A-Z][a-z]+ [a-z]+$/);
    }
    expect(new Set(all.map((n) => n.name)).size).toBeGreaterThan(180);
    expect(new Set(all.map((n) => n.latin)).size).toBeGreaterThan(180);
  });
});

// ---- narrator, obituaries, encyclopedia ----

const world = (over: Partial<World> = {}): World =>
  ({ seed: 's', tick: 9000, species: [], lineage: {}, creatures: [], ...over }) as unknown as World;

const KINDS: EventKind[] = [
  'birth', 'death', 'kill', 'first-meal', 'first-kill', 'first-sex', 'speciation', 'extinction',
  'share', 'record', 'population', 'disaster', 'goose', 'soup', 'rain', 'god',
];
const CAUSES: DeathCause[] = ['starved', 'old age', 'eaten', 'poisoned', 'exposure', 'smitten', 'meteor', 'goose'];
const GODS: Command['type'][] = [
  'food', 'spawn', 'smite', 'meteor', 'paint', 'setting', 'clone', 'pair', 'protect', 'editGene', 'mutate',
];
const RECORDS = ['oldest', 'deadliest', 'parent'];

const event = (kind: EventKind, id: number, over: Partial<SimEvent> = {}): SimEvent => ({ id, tick: 1, kind, ...over });

/** Every distinct non-null line a given event shape produces over many ids. */
const lines = (kind: EventKind, over: Partial<SimEvent> = {}, w = world()) =>
  ids(600).map((i) => narrate(event(kind, i, over), w)).filter((l): l is string => l !== null);

const clean = (text: string) => {
  expect(text).not.toMatch(/undefined|null|NaN|\[object|[{}]|  /);
  expect(text).toMatch(/^[A-Z0-9"]/);
  expect(text).toMatch(/[.!?]"?$/);
  expect(text).not.toMatch(/\b1 (days|children|creatures)\b/);
};

const variants: [string, EventKind, Partial<SimEvent>][] = [
  ...KINDS.filter((k) => !['death', 'record', 'god'].includes(k)).map((k): [string, EventKind, Partial<SimEvent>] => [k, k, {}]),
  ...CAUSES.map((cause): [string, EventKind, Partial<SimEvent>] => [`death by ${cause}`, 'death', { cause }]),
  ['death, cause missing', 'death', {}],
  ...RECORDS.map((detail): [string, EventKind, Partial<SimEvent>] => [`record ${detail}`, 'record', { detail }]),
  ['record, detail missing', 'record', {}],
  ...GODS.map((detail): [string, EventKind, Partial<SimEvent>] => [`god ${detail}`, 'god', { detail }]),
  ['god, detail missing', 'god', {}],
];

const full: Partial<SimEvent> = {
  actor: 'Gary the Damp', actorId: 1, target: 'Brenda II', targetId: 2,
  speciesId: 3, species: 'Lesser Wobbler', value: 1,
};

describe('narrate', () => {
  it.each(variants)('%s: at least 6 clean variants, with and without optional fields', (_n, kind, over) => {
    for (const shape of [over, { ...full, ...over }]) {
      const got = lines(kind, shape);
      got.forEach(clean);
      expect(new Set(got).size).toBeGreaterThanOrEqual(6);
    }
  });
  it('is deterministic', () => {
    expect(lines('kill', full)).toEqual(lines('kill', full));
  });
  it('never skips the notable events', () => {
    const notable: EventKind[] = ['speciation', 'extinction', 'disaster', 'goose', 'soup', 'rain', 'record',
      'first-meal', 'first-kill', 'first-sex', 'god', 'population'];
    for (const k of notable) expect(lines(k)).toHaveLength(600);
    for (const cause of ['smitten', 'goose'] as const) expect(lines('death', { cause })).toHaveLength(600);
  });
  it('stays quiet about most births and many routine deaths and kills', () => {
    expect(lines('birth').length).toBeLessThan(100);
    expect(lines('death', { cause: 'starved' }).length).toBeLessThan(200);
    expect(lines('kill').length).toBeLessThan(250);
    expect(lines('share').length).toBeLessThan(250);
  });
  it('mentions names, species and ages when it has them', () => {
    expect(lines('kill', full).some((l) => l.includes('Gary the Damp') && l.includes('Brenda II'))).toBe(true);
    expect(lines('extinction', full).every((l) => l.includes('Lesser Wobbler'))).toBe(true);
    expect(lines('death', { cause: 'starved', actor: 'Keith', value: 1200 }).some((l) => l.includes('4 days'))).toBe(true);
    expect(lines('population', { value: 500 }).every((l) => l.includes('500'))).toBe(true);
  });
  it('looks up a species name and a parent species from the world', () => {
    const w = world({ species: [sp({ id: 1, name: 'Old Snuffler' }), sp({ id: 3, name: 'New Blorp', parentId: 1 })] });
    const got = lines('speciation', { speciesId: 3 }, w);
    expect(got.every((l) => l.includes('New Blorp'))).toBe(true);
    expect(got.some((l) => l.includes('Old Snuffler'))).toBe(true);
  });
});

const genome = (over: Partial<Genome> = {}): Genome => ({
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0, toxinResist: 0, thermal: 0, lifespan: 1, brood: 0.5,
  sexuality: 0, choosiness: 0.5, hue: 100, pattern: 0.5, ...over,
});
function sp(over: Partial<Species> = {}): Species {
  return {
    id: 3, name: 'Lesser Wobbler', latin: 'Blobus dampus', parentId: null, bornTick: 0, extinctTick: null,
    founder: genome(), count: 12, peakCount: 40, totalBorn: 90, ...over,
  };
}
const ancestor = (over: Partial<Ancestor> = {}): Ancestor => ({
  id: 5, name: 'Doreen', speciesId: 3, parents: [], born: 0, died: 900, cause: 'starved', ...over,
});
const sentences = (t: string) => t.split(/(?<=[.!?]"?)\s+/).length;

describe('obituary', () => {
  it.each([...CAUSES, null])('%s: 1-3 clean sentences even with everything else missing', (cause) => {
    for (const id of ids(40)) {
      const text = obituary(ancestor({ id, cause, parents: [98, 99], speciesId: 77 }), world());
      clean(text);
      expect(text).toContain('Doreen');
      expect(sentences(text)).toBeLessThanOrEqual(3);
    }
  });
  it('reports cause, lifespan, parents and species', () => {
    const w = world({ species: [sp()], lineage: { 1: ancestor({ id: 1, name: 'Nigel' }) } });
    const text = obituary(ancestor({ parents: [1], cause: 'goose' }), w);
    expect(text).toContain('3 days');
    expect(text).toContain('Lesser Wobbler');
    expect(text).toContain('Nigel');
    expect(text).toMatch(/goose/i);
    expect(obituary(ancestor({ parents: [1], cause: 'goose' }), w)).toBe(text);
  });
  it('does not bury the living', () => {
    for (const id of ids(20)) expect(obituary(ancestor({ id, died: null, cause: null }), world())).toMatch(/alive|living/);
  });
});

describe('speciesBlurb', () => {
  const blurb = (over: Partial<Species> = {}, g: Partial<Genome> = {}) =>
    speciesBlurb(sp({ ...over, founder: genome(g) }), world());
  it('describes diet, size, habitat and reproduction from the founder genome', () => {
    expect(blurb({}, { diet: 0 })).toMatch(/herbivore/);
    expect(blurb({}, { diet: 0.5 })).toMatch(/omnivore/);
    expect(blurb({}, { diet: 1 })).toMatch(/carnivore/);
    expect(blurb({}, { size: 0.6 })).toMatch(/small/i);
    expect(blurb({}, { size: 2.2 })).toMatch(/large/i);
    expect(blurb({}, { thermal: -0.9 })).toMatch(/cold/);
    expect(blurb({}, { thermal: 0.9 })).toMatch(/heat|warm/);
    expect(blurb({}, { toxinResist: 0.9 })).toMatch(/swamp/);
    expect(blurb({}, { sexuality: 0.1 })).toMatch(/splitting/);
    expect(blurb({}, { sexuality: 0.9 })).toMatch(/mate/);
  });
  it('reports fate and survives a missing parent', () => {
    expect(blurb({ extinctTick: 3000 })).toMatch(/extinct/i);
    expect(blurb({ count: 1 })).toMatch(/\b1 (living )?member\b/);
    for (const id of ids(30)) clean(blurb({ id, parentId: 999 }));
  });
});
