import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Genome, World } from '../src/core/types';
import { TITAN_BITE_SCALE } from '../src/sim/actions';
import { CREWLESS_DECAY } from '../src/sim/crew';
import { TITAN_SIZE, mobNeeded } from '../src/sim/forms';
import { addBrute, addCreature, addTitan, maxEnergy, radiusOf } from '../src/sim/lifecycle';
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
const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.9, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};
function lab(): World {
  const w = createWorld('mob', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
/** Health lost to bites: a titan with no crew also slowly fades by itself. */
const bitten = (t: Creature, ticks: number) => 1 - t.health - CREWLESS_DECAY * ticks;
const titan = (w: World, size?: number): Creature => {
  const t = addTitan(w, 1000, 800);
  t.brain = brain({ thrust: -1 });
  if (size) t.genome.size = size;
  t.energy = maxEnergy(t.genome);
  return t;
};
/** n biters pressed against the titan's edge, itching to bite. */
function mob(w: World, t: Creature, n: number, genes: Partial<Genome> = {}, energyShare = 1): Creature[] {
  return Array.from({ length: n }, (_, i) => {
    const genome = { ...GENES, ...genes };
    const a = (i / n) * Math.PI * 2;
    const reach = radiusOf(t.genome) + radiusOf(genome) + 2;
    const c = addCreature(w, { x: t.x + Math.cos(a) * reach, y: t.y + Math.sin(a) * reach, genome, brain: brain({ thrust: -1, attack: 1 }) });
    c.energy = maxEnergy(genome) * energyShare;
    c.age = 400;
    return c;
  });
}

describe('mobbing a titan', () => {
  it('needs mobNeeded biters to do any damage', () => {
    const w = lab();
    const t = titan(w);
    const need = mobNeeded(t.genome.size);
    expect(need).toBe(10);
    mob(w, t, need - 1);
    run(w, 100);
    expect(bitten(t, 100)).toBeLessThan(0.001);
  });

  it('is hurt once enough biters are on it', () => {
    const w = lab();
    const t = titan(w);
    mob(w, t, mobNeeded(t.genome.size));
    run(w, 100);
    expect(bitten(t, 100)).toBeGreaterThan(0.01);
  });

  it('a bigger titan needs a bigger mob and takes less per bite', () => {
    const w = lab();
    const small = titan(w);
    const big = titan(w, 15);
    big.x = 1800;
    big.y = 800;
    expect(mobNeeded(15)).toBeGreaterThan(mobNeeded(small.genome.size));
    mob(w, big, mobNeeded(15) - 1);
    mob(w, small, mobNeeded(5));
    run(w, 100);
    expect(bitten(big, 100)).toBeLessThan(0.001);
    expect(bitten(small, 100)).toBeGreaterThan(0.01);
    // the same mob on the bigger titan hurts it less than on the smaller one
    const w2 = lab();
    const a = titan(w2);
    const b = titan(w2, 15);
    b.x = 1800;
    mob(w2, a, mobNeeded(15));
    mob(w2, b, mobNeeded(15));
    run(w2, 100);
    expect(bitten(b, 100)).toBeLessThan(bitten(a, 100));
    expect(TITAN_BITE_SCALE).toBeLessThan(1);
    expect(TITAN_SIZE).toBe(5);
  });

  it('a mob kill is recorded as mobbed, with a narrator line', () => {
    const w = lab();
    const t = titan(w);
    t.health = 0.05;
    mob(w, t, mobNeeded(5) + 2);
    run(w, 200);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.lineage[t.id].cause).toBe('mobbed');
    const lines = new Set<string>();
    for (let i = 1; i <= 120; i++) {
      const line = narrate({ id: i, tick: 1, kind: 'death', cause: 'mobbed', actor: 'Big Mossy' }, w);
      if (line) lines.add(line);
    }
    expect(lines.size).toBeGreaterThanOrEqual(4);
  });

  it('peaceful grazers do not go for a titan', () => {
    const w = lab();
    const t = titan(w);
    mob(w, t, 14, { diet: 0.1 });
    run(w, 100);
    expect(bitten(t, 100)).toBeLessThan(0.001);
  });

  it('hungry grazers do', () => {
    const w = lab();
    const t = titan(w);
    mob(w, t, 14, { diet: 0.1 }, 0.2);
    run(w, 60);
    expect(bitten(t, 60)).toBeGreaterThan(0.005);
  });

  it('a titan without a fort still leaves a giant corpse', () => {
    const w = lab();
    const t = titan(w);
    t.health = 0.02;
    mob(w, t, 12);
    run(w, 200);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.food.some((f) => f.kind === 'meat' && Math.hypot(f.x - t.x, f.y - t.y) < 5)).toBe(true);
  });

  it('brutes beside the titan count towards the mob', () => {
    const w = lab();
    const t = titan(w);
    mob(w, t, 8);
    const brutes = [0, 1].map((i) => {
      const b = addBrute(w, t.x + radiusOf(t.genome) + 25, t.y + i * 6);
      b.brain = brain({ thrust: -1 });
      return b;
    });
    run(w, 1);
    expect(brutes.length).toBe(2);
    run(w, 60);
    // eight biters plus two brutes in reach is a mob of ten
    expect(bitten(t, 61)).toBeGreaterThan(0.003);
  });
});
