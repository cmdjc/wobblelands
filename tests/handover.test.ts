import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { fortBlocks } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, lifespanTicks, maxEnergy } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { shelterCost } from '../src/sim/shelter';
import { createWorld, stepWorld } from '../src/sim/sim';
import { narrate } from '../src/flavor/narrator';
import { fortCapacity } from '../src/sim/crew';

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
const handovers = (w: World) => w.events.filter((e) => e.kind === 'build' && e.detail === 'handover');
const toppled = (w: World) => w.events.filter((e) => e.kind === 'build' && e.detail === 'toppled');
function freeTitan(w: World, x: number, y: number, size = 6) {
  const t = addTitan(w, x, y);
  t.brain = still();
  t.genome.size = size;
  t.baseSize = size;
  t.energy = maxEnergy(t.genome);
  return t;
}

describe('a dying titan hands its fort over', () => {
  it('does nothing while the carrier is healthy', () => {
    const w = lab();
    const { t, f } = crewed(w, 20, 10);
    const other = freeTitan(w, 1500, 800);
    run(w, 5);
    expect(f.carrierId).toBe(t.id);
    expect(handovers(w)).toHaveLength(0);
    expect(other.id).not.toBe(t.id);
  });

  it.each([
    ['low health', (t: Creature) => { t.health = 0.05; }],
    ['old age', (t: Creature) => { t.age = Math.floor(lifespanTicks(t) * 0.99); }],
    ['starvation', (t: Creature) => { t.energy = maxEnergy(t.genome) * 0.02; }],
  ])('moves the fort and every rider to the nearest free titan on %s', (_n, hurt) => {
    const w = lab();
    const { t, f, crew } = crewed(w, 20, 10);
    const far = freeTitan(w, 2200, 800);
    const near = freeTitan(w, 1700, 800);
    hurt(t);
    run(w, 1);
    expect(f.carrierId).toBe(near.id);
    expect(far.id).not.toBe(near.id);
    expect(f.loadStart ?? null).toBeNull();
    expect(f.loaderId ?? null).toBeNull();
    for (const b of crew) {
      expect(b.rideOn).toBe(near.id);
      expect(Math.hypot(b.x - near.x, b.y - near.y)).toBeLessThan(120);
    }
    expect(Math.hypot(f.x - near.x, f.y - near.y)).toBeLessThan(5);
    // the old titan then dies and nothing topples
    t.health = 0;
    run(w, 3);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.forts).toContain(f);
    expect(f.carrierId).toBe(near.id);
    expect(piles(w)).toBe(0);
    expect(toppled(w)).toHaveLength(0);
    expect(crew.every((b) => b.rideOn === near.id && b.health > 0.9)).toBe(true);
  });

  it('is announced once, naming both titans and the crew', () => {
    const w = lab();
    const { t } = crewed(w, 20, 10, 4);
    const near = freeTitan(w, 1700, 800);
    t.health = 0.05;
    run(w, 10);
    const ev = handovers(w);
    expect(ev).toHaveLength(1);
    expect(ev[0].actor).toBe(t.name);
    expect(ev[0].target).toBe(near.name);
    expect(ev[0].value).toBe(4);
    const line = narrate(ev[0], w);
    expect(line).toBeTruthy();
    expect(line).toContain(t.name);
  });

  it('falls back to toppling when there is no free titan', () => {
    const w = lab();
    const { t } = crewed(w, 20, 10);
    t.health = 0.05;
    run(w, 2);
    t.health = 0;
    run(w, 3);
    expect(handovers(w)).toHaveLength(0);
    expect(toppled(w)).toHaveLength(1);
    expect(piles(w)).toBe(30);
  });

  it('does not pick a titan out of range, one with a fort, or a starving one', () => {
    const w = lab();
    const { t } = crewed(w, 20, 10);
    freeTitan(w, 1200 + 1500 + 400, 800); // out of range (edge distance > 1500)
    const busy = freeTitan(w, 1500, 800);
    w.forts.push({ id: w.nextId++, x: busy.x, y: busy.y, wood: 5, stone: 0, carrierId: busy.id });
    const hungry = freeTitan(w, 1400, 900);
    hungry.energy = maxEnergy(hungry.genome) * 0.1;
    const dying = freeTitan(w, 1300, 900);
    dying.health = 0.05;
    t.health = 0.05;
    run(w, 1);
    expect(handovers(w)).toHaveLength(0);
    expect(t.health).toBeGreaterThan(0);
  });

  it('keeps every block even when the new titan can carry fewer', () => {
    const w = lab();
    const { t, f } = crewed(w, 60, 30, 3, 25);
    const small = freeTitan(w, 1500, 800, 3);
    expect(fortCapacity(3)).toBeLessThan(90);
    t.health = 0.05;
    run(w, 1);
    expect(f.carrierId).toBe(small.id);
    expect(fortBlocks(f)).toBe(90);
    run(w, 600);
    // Nothing is lost to the handover itself; the crew may spend surplus above capacity on cannon upgrades (3n blocks a level).
    const spent = (['range', 'rate', 'armor'] as const).reduce((s, k) => s + [0, 3, 9, 18, 30][f.upgrades?.[k] ?? 0], 0);
    expect(fortBlocks(f) + spent).toBeGreaterThanOrEqual(90 - shelterCost(90)); // the crew may also spend a few on an awning or roof
    expect(fortBlocks(f)).toBeGreaterThanOrEqual(fortCapacity(3));
  });

  it('is deterministic', () => {
    const go = () => {
      const w = lab();
      const { t } = crewed(w, 20, 10);
      freeTitan(w, 1500, 800);
      t.health = 0.05;
      run(w, 20);
      return serialize(w);
    };
    expect(go()).toBe(go());
  });

  it('survives a save round trip with the fort aboard the new titan', () => {
    const w = lab();
    const { t, f } = crewed(w, 20, 10);
    const near = freeTitan(w, 1500, 800);
    t.health = 0.05;
    run(w, 2);
    const back = deserialize(serialize(w));
    expect(back.forts.find((o) => o.id === f.id)?.carrierId).toBe(near.id);
  });
});
