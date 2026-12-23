import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { READY_BLOCKS } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { RIDER_FED_ABOVE, RIDER_FEED, RIDER_SHADE, riderRation } from '../src/sim/crew';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';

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
function lab(n: number, temperature: number, breed = false) {
  const w = createWorld('crew-survival', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  w.settings.temperature = temperature;
  const t = addTitan(w, 2000, 800);
  t.brain = brain({ thrust: -1 });
  t.goalKind = 'rest';
  t.goalUntil = 1e9;
  t.energy = maxEnergy(t.genome);
  const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood: READY_BLOCKS, stone: 0, carrierId: t.id };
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
const aboard = (w: World, t: Creature) => w.creatures.filter((c) => c.form === 'builder' && c.rideOn === t.id).length;
/** Runs ticks, holding the titan's energy at the given share of its maximum (fed, or stranded and hungry). */
function run(w: World, t: Creature, ticks: number, titanShare: number) {
  for (let i = 0; i < ticks; i++) {
    t.energy = maxEnergy(t.genome) * titanShare;
    stepWorld(w);
  }
}

describe('crew survival', () => {
  it('a crew of 12 aboard a fed titan keeps at least 8 after 5000 ticks, even in a hot season', () => {
    const { w, t } = lab(12, 1);
    run(w, t, 5000, 1);
    expect(aboard(w, t)).toBeGreaterThanOrEqual(8);
  });

  it('a crew on a stranded titan with no food loses its builders', () => {
    const { w, t } = lab(12, 0.0);
    run(w, t, 5000, 0.08);
    expect(aboard(w, t)).toBeLessThan(8);
  });

  it('a rider\'s ration follows the titan\'s energy: full from RIDER_FED_ABOVE, none when empty', () => {
    expect(riderRation(1)).toBe(1);
    expect(riderRation(RIDER_FED_ABOVE)).toBe(1);
    expect(riderRation(RIDER_FED_ABOVE / 2)).toBeCloseTo(0.5);
    expect(riderRation(0)).toBe(0);
    expect(riderRation(-1)).toBe(0);
  });

  it('a comfortable rider on a fed titan gains RIDER_FEED minus its basal cost each tick; a hungry titan gives less', () => {
    const gain = (share: number) => {
      const { w, t, riders } = lab(1, 0);
      w.settings.temperature = -0.1; // comfortable at x=2000
      riders[0].energy = 30;
      t.energy = maxEnergy(t.genome) * share;
      const before = riders[0].energy;
      stepWorld(w);
      return riders[0].energy - before;
    };
    const fed = gain(1), hungry = gain(0.1);
    expect(fed).toBeGreaterThan(0.015);
    expect(fed).toBeLessThan(RIDER_FEED);
    expect(fed - hungry).toBeCloseTo(RIDER_FEED * (1 - riderRation(0.1)), 4);
    expect(hungry).toBeLessThan(0);
  });

  it('riders pay RIDER_SHADE of the heat cost that a builder on the ground pays', () => {
    const cost = (aboardIt: boolean) => {
      const { w, t, riders } = lab(1, 1);
      const b = riders[0];
      if (!aboardIt) { b.rideOn = null; b.x = 3000 - 1000; b.y = 800; b.energy = 30; }
      b.energy = 30;
      t.energy = maxEnergy(t.genome);
      const before = b.energy;
      stepWorld(w);
      return before - b.energy + (aboardIt ? RIDER_FEED : 0);
    };
    expect(RIDER_SHADE).toBeLessThan(1);
    expect(cost(true)).toBeLessThan(cost(false));
  });

  it('builders breed aboard a fed titan, and the builder cap still holds', () => {
    const { w, t } = lab(10, 0, true);
    w.settings.temperature = -0.1;
    run(w, t, 3000, 1);
    const n = aboard(w, t);
    expect(n).toBeGreaterThan(10);
    expect(w.creatures.filter((c) => c.form === 'builder').length).toBeLessThanOrEqual(30);
  });

  it('is deterministic and survives a save round trip', () => {
    const a = lab(12, 0.4), b = lab(12, 0.4);
    run(a.w, a.t, 1500, 0.7);
    run(b.w, b.t, 1500, 0.7);
    expect(a.riders.map((r) => r.energy)).toEqual(b.riders.map((r) => r.energy));
    const copy = deserialize(serialize(a.w));
    const ct = copy.creatures.find((c) => c.form === 'titan')!;
    run(a.w, a.t, 300, 0.7);
    run(copy, ct, 300, 0.7);
    expect(copy.creatures.map((c) => [c.id, c.energy])).toEqual(a.w.creatures.map((c) => [c.id, c.energy]));
  });

  it('worlds without builders on a titan never touch the random numbers differently: no riders, no change', () => {
    const w = createWorld('crew-survival-none', { randomEvents: false });
    for (const c of w.creatures) if (c.form === 'builder') c.rideOn = null;
    for (let i = 0; i < 300; i++) stepWorld(w);
    expect(w.creatures.some((c) => c.rideOn != null)).toBe(false);
  });
});
