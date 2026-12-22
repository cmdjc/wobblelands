import { describe, expect, it } from 'vitest';
import { HIDDEN, METEOR_FALL } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import { TOPPLE_HURT } from '../src/sim/crew';
import { launchMeteor } from '../src/sim/disasters';
import { MAX_PILES, fortBlocks } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, lifespanTicks, maxEnergy } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { narrate } from '../src/flavor/narrator';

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
const still = () => brain({ thrust: -1 });
const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};
function lab(): World {
  const w = createWorld('topple', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
function builder(w: World, x: number, y: number): Creature {
  const c = addCreature(w, { x, y, form: 'builder', genome: builderGenome(GENES), brain: still() });
  c.energy = maxEnergy(c.genome);
  c.age = 400;
  return c;
}
function crewed(w: World, wood: number, stone = 0, riders = 4, size = 5) {
  const t = addTitan(w, 1200, 800);
  t.brain = still();
  t.genome.size = size;
  t.energy = maxEnergy(t.genome);
  const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood, stone, carrierId: t.id };
  w.forts.push(f);
  const crew = Array.from({ length: riders }, (_, i) => { const b = builder(w, t.x + i, t.y); b.rideOn = t.id; return b; });
  run(w, 2); // settle: everyone is seated
  return { t, f, crew };
}
const piles = (w: World) => w.blocks.reduce((n, p) => n + p.count, 0);
const toppled = (w: World) => w.events.filter((e) => e.kind === 'build' && e.detail === 'toppled');

describe('a titan carrying a fort dies', () => {
  const ways: [string, (w: World, t: Creature) => void][] = [
    ['is smitten', (w, t) => { applyCommand(w, { type: 'smite', creatureId: t.id }); }],
    ['is hit by a meteor', (w, t) => { launchMeteor(w, t.x, t.y, 60); run(w, METEOR_FALL); }],
    ['dies of old age', (_w, t) => { t.age = lifespanTicks(t); }],
    ['is killed by its health running out', (_w, t) => { t.health = 0; }],
  ];
  it.each(ways)('the fort is destroyed when it %s', (_name, kill) => {
    const w = lab();
    const { t, f } = crewed(w, 20, 10);
    kill(w, t);
    run(w, 3);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.forts.includes(f)).toBe(false);
    expect(w.forts).toHaveLength(0);
    expect(piles(w)).toBe(30);
    // and the titan still leaves its corpse
    expect(w.food.some((o) => o.kind === 'meat' && Math.hypot(o.x - t.x, o.y - t.y) < 5)).toBe(true);
  });

  it('scatters the blocks in piles of at most five on a ring around the spot', () => {
    const w = lab();
    const { t } = crewed(w, 12, 7);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 2);
    expect(w.blocks.every((p) => p.count >= 1 && p.count <= 5)).toBe(true);
    expect(w.blocks.filter((p) => p.kind === 'wood').reduce((n, p) => n + p.count, 0)).toBe(12);
    expect(w.blocks.filter((p) => p.kind === 'stone').reduce((n, p) => n + p.count, 0)).toBe(7);
    expect(w.blocks).toHaveLength(3 + 2);
    for (const p of w.blocks) {
      const d = Math.hypot(p.x - t.x, p.y - t.y);
      expect(d).toBeGreaterThanOrEqual(39);
      expect(d).toBeLessThanOrEqual(121);
    }
  });

  it('respects the pile cap, even when the world is already full of piles', () => {
    const w = lab();
    for (let i = 0; i < MAX_PILES - 3; i++) w.blocks.push({ id: w.nextId++, x: 100 + i * 20, y: 100, kind: i % 2 ? 'stone' : 'wood', count: 2 });
    const before = piles(w);
    const { t } = crewed(w, 60, 30);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 2);
    expect(w.blocks.length).toBeLessThanOrEqual(MAX_PILES);
    expect(piles(w)).toBe(before + 90);
  });

  it('with the world already at the cap, blocks join the nearest pile of the same kind', () => {
    const w = lab();
    for (let i = 0; i < MAX_PILES; i++) w.blocks.push({ id: w.nextId++, x: 1200 + (i - 10) * 15, y: 900, kind: i % 2 ? 'stone' : 'wood', count: 1 });
    const { t } = crewed(w, 10, 0);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 2);
    expect(w.blocks).toHaveLength(MAX_PILES);
    expect(piles(w)).toBe(MAX_PILES + 10);
  });

  it('puts riders on the ground, hurt but alive', () => {
    const w = lab();
    const { t, crew } = crewed(w, 20);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 1);
    for (const b of crew) {
      expect(w.creatures.includes(b)).toBe(true);
      expect(b.rideOn ?? null).toBeNull();
      expect(b.health).toBeLessThan(1 - TOPPLE_HURT + 0.05);
      expect(b.health).toBeGreaterThan(0);
      expect(Math.hypot(b.x - t.x, b.y - t.y)).toBeGreaterThan(5);
    }
  });

  it('never kills a rider by the fall', () => {
    const w = lab();
    const { t, crew } = crewed(w, 20);
    for (const b of crew) b.health = 0.1;
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 1);
    for (const b of crew) { expect(w.creatures.includes(b)).toBe(true); expect(b.health).toBeGreaterThanOrEqual(0.05 - 1e-9); }
  });

  it('is announced once, with funny lines', () => {
    const w = lab();
    const { t } = crewed(w, 20);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 30);
    expect(toppled(w)).toHaveLength(1);
    const lines = new Set<string>();
    for (let i = 1; i <= 120; i++) {
      const line = narrate({ id: i, tick: 1, kind: 'build', detail: 'toppled', actor: 'Big Mossy' }, w);
      if (line) lines.add(line);
    }
    expect(lines.size).toBeGreaterThanOrEqual(4);
    expect(w.effects.filter((e) => e.kind === 'dust').length).toBeGreaterThanOrEqual(4);
  });

  it('forgets the once-keys of a fort that no longer exists', () => {
    const w = lab();
    const { t, f } = crewed(w, 20);
    const other = w.nextId++;
    w.firsts.push(`build:ready:${f.id}`, `build:loaded:${f.id}:0`, `build:loaded:${f.id}:3`, `build:ready:${other}`, 'build:first');
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 3);
    expect(w.firsts.filter((k) => k.includes(`:${f.id}`))).toEqual([]);
    expect(w.firsts).toContain(`build:ready:${other}`);
    expect(w.firsts).toContain('build:first');
  });

  it('a titan with no fort behaves as before: a corpse and nothing else', () => {
    const w = lab();
    const t = addTitan(w, 600, 600);
    t.brain = still();
    const b = builder(w, 640, 600);
    run(w, 2);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 3);
    expect(w.blocks).toHaveLength(0);
    expect(toppled(w)).toHaveLength(0);
    expect(b.health).toBeGreaterThan(0.99);
    expect(w.food.some((o) => o.kind === 'meat')).toBe(true);
  });

  it('the dead titan of a ground fort being loaded does not topple anything', () => {
    const w = lab();
    const f: Fort = { id: w.nextId++, x: 500, y: 500, wood: 20, stone: 0, carrierId: null };
    w.forts.push(f);
    const t = addTitan(w, 520, 500);
    t.brain = still();
    run(w, 5);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 3);
    expect(w.forts).toContain(f);
    expect(f.loaderId ?? null).toBeNull();
    expect(toppled(w)).toHaveLength(0);
  });

  it('builders pick the scattered blocks up and raise a new fort', () => {
    const w = lab();
    const { t, crew } = crewed(w, 24, 6);
    for (const b of crew) b.energy = maxEnergy(b.genome);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 1);
    w.monuments = []; // the memorial site would take the blocks first (tests/legacy.test.ts); this is about forts
    run(w, 1199);
    expect(w.forts.length).toBeGreaterThanOrEqual(1);
    const total = w.forts.reduce((n, f) => n + fortBlocks(f), 0);
    expect(total).toBeGreaterThanOrEqual(6);
    expect(total + piles(w) + crew.filter((b) => b.carrying).length).toBe(30);
    expect(w.blocks.length).toBeLessThanOrEqual(MAX_PILES);
  });

  it('is saved and loaded cleanly afterwards', () => {
    const w = lab();
    const { t } = crewed(w, 20);
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 20);
    const back = deserialize(serialize(w));
    expect(back.blocks).toHaveLength(w.blocks.length);
    expect(() => run(back, 20)).not.toThrow();
  });
});
