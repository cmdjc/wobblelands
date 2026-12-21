import { describe, expect, it } from 'vitest';
import { TERRAIN } from '../src/core/types';
import type { Creature, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import { FORM_CAP, TITAN_MAX_SIZE, TITAN_MIN_SIZE, titanSizeAt } from '../src/sim/forms';
import { addBuilderCrew, addTitan, lifespanTicks, maxAge, maxEnergy } from '../src/sim/lifecycle';
import { BREED_CHECK, BREED_COST, BREED_GAP, updateTitanLife } from '../src/sim/titanlife';
import { TITAN_NAMES, titanName } from '../src/flavor/names';
import { narrate } from '../src/flavor/narrator';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { drawCreature, type Pose } from '../src/render/creature';

function lab(seed = 'titan-life'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const titans = (w: World) => w.creatures.filter((c) => c.form === 'titan');
/** Moves the clock to the next tick at which this titan is checked. */
const toCheck = (w: World, c: Creature) => { while ((w.tick + c.id) % BREED_CHECK !== 0) w.tick++; };

/** A titan that meets every breeding condition. */
function ready(w: World, x = 1200, y = 800): Creature {
  const t = addTitan(w, x, y);
  applyCommand(w, { type: 'resize', creatureId: t.id, size: 10 });
  t.age = 8000;
  t.energy = maxEnergy(t.genome);
  const crew = addBuilderCrew(w, x, y, 5);
  for (const b of crew) b.rideOn = t.id;
  toCheck(w, t);
  return t;
}

describe('growing with age', () => {
  it('titanSizeAt: base at birth, +25% at half life, +50% at full, no more after, capped at 25', () => {
    expect(titanSizeAt(8, 0, 24000)).toBe(8);
    expect(titanSizeAt(8, 12000, 24000)).toBeCloseTo(10);
    expect(titanSizeAt(8, 24000, 24000)).toBeCloseTo(12);
    expect(titanSizeAt(8, 60000, 24000)).toBeCloseTo(12);
    expect(titanSizeAt(20, 24000, 24000)).toBe(TITAN_MAX_SIZE);
  });

  it('a living titan grows through pinGenome as it ages, in steps of 50 ticks', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    const start = t.genome.size;
    t.baseSize = start;
    t.age = 12000 - 3;
    for (let i = 0; i < 100; i++) stepWorld(w);
    expect(t.genome.size).toBeGreaterThan(start * 1.2);
    expect(t.genome.size).toBeLessThan(start * 1.35);
    t.age = 40000;
    for (let i = 0; i < 100; i++) stepWorld(w);
    expect(t.genome.size).toBeCloseTo(start * 1.5, 1);
  });

  it('keeps its energy share when it grows', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.energy = maxEnergy(t.genome) * 0.5;
    t.age = 12000;
    toCheck(w, t);
    updateTitanLife(w);
    expect(t.energy / maxEnergy(t.genome)).toBeCloseTo(0.5, 2);
  });

  it('resize still shows the chosen size and growth continues from it', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.age = 12000;
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 10 });
    expect(t.genome.size).toBe(10);
    for (let i = 0; i < 60; i++) stepWorld(w);
    expect(t.genome.size).toBeGreaterThan(9.9);
    expect(t.genome.size).toBeLessThan(10.6);
    t.age = 24000;
    for (let i = 0; i < 60; i++) stepWorld(w);
    expect(t.genome.size).toBeCloseTo(10 * 1.5 / 1.25, 0);
  });

  it('an old save titan with no baseSize does not jump', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.age = 12000;
    t.genome.size = 7;
    delete t.baseSize;
    toCheck(w, t);
    updateTitanLife(w);
    expect(t.genome.size).toBeCloseTo(7, 1);
  });
});

describe('lifespan', () => {
  it('titans live twice as long as the genome says; others are untouched', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    expect(lifespanTicks(t)).toBe(maxAge(t.genome) * 2);
    expect(lifespanTicks(t)).toBeGreaterThanOrEqual(23000);
    const [b] = addBuilderCrew(w, 100, 100, 1);
    expect(lifespanTicks(b)).toBe(maxAge(b.genome));
  });

  it('a titan survives its old genome lifespan and dies of old age at about 24000', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.energy = 1e9;
    t.age = maxAge(t.genome) + 10;
    stepWorld(w);
    expect(w.creatures.includes(t)).toBe(true);
    t.age = lifespanTicks(t) + 5;
    stepWorld(w);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.lineage[t.id].cause).toBe('old age');
  });
});

describe('titan names', () => {
  it('has forty distinct names', () => {
    expect(new Set(TITAN_NAMES).size).toBe(40);
  });
  it('are deterministic and come from the list', () => {
    expect(titanName('s', 3)).toBe(titanName('s', 3));
    for (let i = 0; i < 60; i++) expect(TITAN_NAMES).toContain(titanName('x', i));
  });
  it('starting, arriving and god-spawned titans use them', () => {
    const w = lab();
    const t = addTitan(w, 100, 100);
    expect(TITAN_NAMES).toContain(t.name);
    expect(w.lineage[t.id].name).toBe(t.name);
    const w2 = createWorld('titan-names', { initialCreatures: 60, randomEvents: false });
    expect(TITAN_NAMES).toContain(titans(w2)[0].name);
    const w3 = lab('spawned');
    applyCommand(w3, { type: 'spawn', form: 'titan', x: 500, y: 500 });
    expect(TITAN_NAMES).toContain(titans(w3)[0].name);
  });
});

describe('breeding', () => {
  it('cap is four', () => expect(FORM_CAP.titan).toBe(4));

  it('a ready titan has a baby: size 3, beside it, parent linked, named after it, and pays', () => {
    const w = lab();
    const t = ready(w);
    updateTitanLife(w);
    const all = titans(w);
    expect(all).toHaveLength(2);
    const baby = all.find((c) => c !== t)!;
    expect(baby.genome.size).toBe(TITAN_MIN_SIZE);
    expect(baby.form).toBe('titan');
    expect(baby.parents).toEqual([t.id]);
    expect(baby.age).toBe(0);
    expect(baby.name).toBe(`Little ${t.name}`);
    expect(w.lineage[baby.id].parents).toEqual([t.id]);
    expect(Math.hypot(baby.x - t.x, baby.y - t.y)).toBeGreaterThan(t.genome.size * 9);
    expect(t.children).toBe(1);
    expect(t.energy / maxEnergy(t.genome)).toBeCloseTo(1 - BREED_COST, 3);
    const ev = w.events.find((e) => e.kind === 'birth' && e.targetId === baby.id)!;
    expect(ev.detail).toBe('titan');
  });

  it('a child of a Little does not stack the prefix', () => {
    const w = lab();
    const t = ready(w);
    t.name = 'Little Dorothy';
    updateTitanLife(w);
    expect(titans(w).find((c) => c !== t)!.name).toBe('Little Dorothy');
  });

  const blocked: [string, (w: World, t: Creature) => void][] = [
    ['too young', (_w, t) => { t.age = 2000; }],
    ['too small', (w, t) => { applyCommand(w, { type: 'resize', creatureId: t.id, size: 5 }); t.baseSize = 5; }],
    ['hungry', (_w, t) => { t.energy = maxEnergy(t.genome) * 0.7; }],
    ['hurt', (_w, t) => { t.health = 0.7; }],
    ['crewless', (w, t) => { for (const b of w.creatures) if (b.rideOn === t.id) b.rideOn = null; }],
    ['four crew', (w, t) => { w.creatures.find((b) => b.rideOn === t.id)!.rideOn = null; }],
    ['too soon after a birth', (_w, t) => { t.lastBirth = t.age - BREED_GAP + 100; }],
    ['at the cap', (w) => { while (titans(w).length < FORM_CAP.titan) addTitan(w, 300, 300); }],
    ['off the checking tick', (w) => { w.tick++; }],
  ];
  it.each(blocked)('is blocked when %s', (_n, spoil) => {
    const w = lab();
    const t = ready(w);
    spoil(w, t);
    const n = titans(w).length;
    updateTitanLife(w);
    expect(titans(w)).toHaveLength(n);
  });

  it('is rate limited: a second check right after does nothing', () => {
    const w = lab();
    const t = ready(w);
    updateTitanLife(w);
    t.energy = maxEnergy(t.genome);
    w.tick += BREED_CHECK;
    updateTitanLife(w);
    expect(titans(w)).toHaveLength(2);
    t.age += BREED_GAP;
    t.energy = maxEnergy(t.genome);
    w.tick += BREED_CHECK;
    updateTitanLife(w);
    expect(titans(w)).toHaveLength(3);
  });

  it('never goes past four titans over a long run', () => {
    const w = lab();
    for (let i = 0; i < 3; i++) {
      const t = ready(w, 300 + i * 600, 300 + i * 300);
      t.protected = true;
    }
    for (let k = 0; k < 40; k++) {
      for (const t of titans(w)) { t.energy = maxEnergy(t.genome); t.health = 1; t.age = Math.max(t.age, 8000); }
      w.tick += BREED_CHECK;
      updateTitanLife(w);
      expect(titans(w).length).toBeLessThanOrEqual(4);
    }
  });
});

describe('birth narration', () => {
  it('has titan lines that name the parent and baby', () => {
    const w = lab();
    const lines = new Set<string>();
    for (let i = 1; i < 400; i++) {
      const l = narrate({ id: i, tick: 1, kind: 'birth', actor: 'Gregory', target: 'Little Gregory', detail: 'titan', value: 1 }, w);
      if (l) lines.add(l);
    }
    expect(lines.size).toBeGreaterThanOrEqual(4);
    for (const l of lines) expect(l).not.toMatch(/\{|undefined/);
    expect([...lines].some((l) => l.includes('Gregory'))).toBe(true);
  });
});

describe('saves', () => {
  it('round trips baseSize and lastBirth and loads a save without them', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.baseSize = 6;
    t.lastBirth = 500;
    const back = deserialize(serialize(w)).creatures[0];
    expect([back.baseSize, back.lastBirth]).toEqual([6, 500]);
    const old = JSON.parse(serialize(w));
    delete old.world.creatures[0].baseSize;
    delete old.world.creatures[0].lastBirth;
    expect(() => deserialize(JSON.stringify(old))).not.toThrow();
    const bad = JSON.parse(serialize(w));
    bad.world.creatures[0].baseSize = 99;
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
  });
});

describe('art and determinism', () => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? {} : () => ({ addColorStop() {} })), set: () => true }) as unknown as CanvasRenderingContext2D;
  it('draws aged titans and babies without throwing', () => {
    const w = lab();
    const g = addTitan(w, 1, 1).genome;
    for (const [size, age01, youth] of [[3, 0, 1], [3, 0, 0.5], [12, 0.5, 0], [25, 1, 0]]) {
      const p: Pose = { r: 40, heading: 0.3, phase: 1, gait: 0.5, mood: 'idle', lod: 2, youth, health: 1, form: 'titan', seed: 4, hunger: 0.2, age01 };
      expect(() => drawCreature(ctx, { ...g, size }, p, {})).not.toThrow();
    }
  });

  it('replays identically with breeding on', () => {
    const run = () => {
      const w = lab('replay');
      const t = ready(w);
      t.protected = true;
      for (let i = 0; i < 400; i++) stepWorld(w);
      return serialize(w);
    };
    expect(run()).toBe(run());
  });

  it('titan processing is cheap with the maximum titans', () => {
    const w = lab();
    for (let i = 0; i < 4; i++) addTitan(w, 100 + i * 200, 100);
    const t0 = performance.now();
    for (let i = 0; i < 2000; i++) { w.tick++; updateTitanLife(w); }
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
