import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome } from '../src/core/types';
import { READY_BLOCKS } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { mendTeamSize, MEND_MAX } from '../src/sim/crews';
import { createWorld, stepWorld } from '../src/sim/sim';
import { localTemperature } from '../src/sim/season';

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
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};

/** A bare grass world, hot (a scorching season over the whole map), with a titan carrying a fort and n builders aboard. */
function lab(n: number, temperature: number, breed = false, size = 5, blocks = READY_BLOCKS) {
  const w = createWorld('crew-survival', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  const t = addTitan(w, 2000, 800);
  // `temperature` is the local temperature at the titan (hot extremes pause mending and raise awnings; these tests are about upkeep)
  w.settings.temperature = 0;
  w.settings.temperature = temperature - localTemperature(w, t.x, t.y); t.genome.size = size;
  t.brain = brain({ thrust: -1 });
  t.goalKind = 'rest';
  t.goalUntil = 1e9;
  t.energy = maxEnergy(t.genome);
  const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood: blocks, stone: 0, carrierId: t.id };
  w.forts.push(f);
  const riders: Creature[] = [];
  for (let i = 0; i < n; i++) {
    const genome = builderGenome(GENES);
    const b = addCreature(w, { x: t.x + i, y: t.y, form: 'builder', genome, brain: brain({ thrust: -1, breed: breed ? 1 : undefined }) });
    b.energy = maxEnergy(genome);
    b.age = 400;
    b.rideOn = t.id;
    riders.push(b);
  }
  return { w, t, riders };
}

/** Sustained fire: a protected brute 120 units off keeps the fort's cannons shooting. Returns peak and final wear. */
function underFire(n: number, size: number, blocks: number, ticks = 4000) {
  const { w, t } = lab(n, 0, false, size, blocks);
  w.forts[0].wear = 0;
  const bait = addCreature(w, { x: t.x + 120, y: t.y, form: 'brute', genome: { ...GENES, size: 1, diet: 1 }, brain: brain({ thrust: -1 }) });
  bait.protected = true;
  let peak = 0;
  const [x0, y0] = [t.x, t.y];
  for (let i = 0; i < ticks; i++) {
    t.energy = maxEnergy(t.genome);
    t.x = x0; t.y = y0; // stay where the climate is mild: extremes pause mending (see fort-shelter.test.ts)
    bait.x = t.x + 120; bait.y = t.y; bait.health = 1; bait.energy = 1; bait.mood = 'attacking';
    stepWorld(w);
    peak = Math.max(peak, w.forts[0].wear ?? 0);
  }
  return { w, peak, final: w.forts[0].wear ?? 0 };
}

describe('fort upkeep', () => {
  for (const [size, blocks, n] of [[5, 12, 8], [12, 40, 20], [25, 120, 40]] as const) {
    it(`a full crew keeps a size ${size} fort under fire from neglect`, () => {
      const r = underFire(n, size, blocks);
      expect(r.peak).toBeLessThan(0.8);
      expect(r.final).toBeLessThan(0.5);
      expect(r.w.crewStats?.hammers ?? 0).toBeGreaterThan(0);
    });
  }
  it('team size grows with the crew, never above the crew', () => {
    expect(mendTeamSize(3)).toBe(3);
    expect(mendTeamSize(8)).toBe(MEND_MAX);
    expect(mendTeamSize(40)).toBeGreaterThan(MEND_MAX);
  });
  it('two riders form no team', () => {
    const { w } = lab(2, 0, false, 5, 12);
    w.forts[0].wear = 0.5;
    for (let i = 0; i < 50; i++) stepWorld(w);
    expect(w.creatures.filter((c) => c.job === 'maintain').length).toBe(0);
    expect(w.crewStats?.hammers ?? 0).toBe(0);
  });
  it('a size 25 fort at wear 0.6 at rest is mended below 0.05 within 800 ticks', () => {
    const { w, t } = lab(40, 0, false, 25, 120);
    w.forts[0].wear = 0.6;
    for (let i = 0; i < 800; i++) { t.energy = maxEnergy(t.genome); stepWorld(w); }
    expect(w.forts[0].wear ?? 1).toBeLessThan(0.05);
  });
  it('is deterministic', () => {
    expect(underFire(20, 12, 40, 1500).final).toBe(underFire(20, 12, 40, 1500).final);
  });
});
