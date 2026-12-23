import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Form, Genome, World } from '../src/core/types';
import { randomBrain } from '../src/sim/brain';
import { BUILDER_HUNGRY, PILE_REACH } from '../src/sim/builders';
import { GROW_TICKS, addGiant, cabbageCap, cabbageSize } from '../src/sim/food';
import {
  WANDER_THROTTLE, bruteGenome, builderGenome, dartGenome, guardGenome, magpieGenome, maxTurn, steer, titanGenome,
} from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { HUNGER_LEAVE, hungryNow } from '../src/sim/motion';
import { jitter, wrapAngle } from '../src/sim/motionstats';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { TITAN_HUNGRY } from '../src/sim/crew';

const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};

function lab(seed = 'motion'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };

const FORMS: Record<Form, (g: Genome) => Genome> = {
  blob: (g) => g, brute: bruteGenome, dart: dartGenome, titan: titanGenome, builder: builderGenome, magpie: magpieGenome, guard: guardGenome,
};

/** One immortal creature of the form with a brain that is rebuilt at random every tick: wildly noisy outputs. */
function noisy(w: World, form: Form, x: number, y: number): Creature {
  const c = addCreature(w, { x, y, form, genome: FORMS[form](GENES), brain: randomBrain({ rngState: 1 }) });
  c.protected = true;
  c.energy = maxEnergy(c.genome);
  return c;
}

/** A brain that always outputs this turn and stands still. */
function biased(turn: number): number[] {
  const hiddenRow = BRAIN_INPUTS.length + HIDDEN + 1;
  const w = new Array<number>(hiddenRow * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length).fill(0);
  BRAIN_OUTPUTS.forEach((name, o) => { w[hiddenRow * HIDDEN + o * (HIDDEN + 1) + HIDDEN] = name === 'turn' ? Math.atanh(turn) : -4; });
  return w;
}

describe('turn limits', () => {
  it('heavier titans turn more slowly, and every form has a limit', () => {
    const t = (size: number) => maxTurn({ form: 'titan', genome: { ...GENES, size } });
    expect(t(5)).toBeCloseTo(0.06);
    expect(t(3)).toBeCloseTo(0.06);
    expect(t(12)).toBeLessThan(t(5));
    expect(t(25)).toBeLessThan(t(12));
    expect(t(25)).toBeGreaterThanOrEqual(0.012);
    expect(maxTurn({ form: 'brute', genome: GENES })).toBe(0.15);
    expect(maxTurn({ form: 'blob', genome: GENES })).toBe(0.25);
  });

  it('no form ever turns more than its limit in one tick, whatever its brain says', () => {
    const w = lab();
    const cs = (Object.keys(FORMS) as Form[]).map((f, i) => noisy(w, f, 300 + i * 250, 400 + (i % 3) * 300));
    const last = cs.map((c) => c.heading);
    let rawTurns = 0;
    for (let t = 0; t < 500; t++) {
      for (const c of cs) c.brain = randomBrain({ rngState: t * 977 + c.id });
      stepWorld(w);
      cs.forEach((c, i) => {
        expect(Math.abs(wrapAngle(c.heading - last[i]))).toBeLessThanOrEqual(maxTurn(c) + 1e-9);
        last[i] = c.heading;
      });
      if (cs[0].outputs[0] !== 0) rawTurns++;
    }
    expect(rawTurns).toBeGreaterThan(400); // the brain really was producing turns
  });

  it('titans of every size turn within their own limit while wandering', () => {
    for (const size of [3, 5, 12, 25]) {
      const w = lab(`titan-${size}`);
      const t = addTitan(w, 1200, 800);
      t.genome.size = size;
      t.protected = true;
      t.energy = maxEnergy(t.genome);
      let last = t.heading;
      for (let i = 0; i < 1500; i++) {
        stepWorld(w);
        expect(Math.abs(wrapAngle(t.heading - last))).toBeLessThanOrEqual(maxTurn(t) + 1e-9);
        last = t.heading;
      }
    }
  });
});

describe('momentum', () => {
  it('turns far less twitchily than the raw outputs ask', () => {
    const w = lab();
    const c = noisy(w, 'blob', 1200, 800);
    const raw: { x: number; y: number; heading: number; speed: number }[] = [];
    const real: typeof raw = [];
    let h = c.heading;
    for (let t = 0; t < 600; t++) {
      c.brain = randomBrain({ rngState: t * 31 + 7 });
      stepWorld(w);
      h += c.outputs[0] * 0.25; // what the old code did with the brain's turn output
      raw.push({ x: 0, y: 0, heading: h, speed: 1 });
      real.push({ x: 0, y: 0, heading: c.heading, speed: 1 });
    }
    const before = jitter(raw), after = jitter(real);
    expect(before).toBeGreaterThan(0.2);
    expect(after).toBeLessThan(before * 0.7); // white noise is the worst case: real brains are steadier
  });

  it('a tiny turn output is ignored (dead zone), a real one is not', () => {
    const w = lab();
    const c = addCreature(w, { x: 1200, y: 800, form: 'blob', genome: GENES, brain: biased(0.03) });
    c.protected = true;
    const h = c.heading;
    run(w, 30);
    expect(c.heading).toBeCloseTo(h, 9);
    c.brain = biased(0.5);
    run(w, 30);
    expect(Math.abs(wrapAngle(c.heading - h))).toBeGreaterThan(0.1);
  });
});

describe('hunger hysteresis', () => {
  it('enters below the threshold and leaves only above half', () => {
    const w = lab();
    const c = noisy(w, 'builder', 800, 800);
    const max = maxEnergy(c.genome);
    c.energy = max * 0.4;
    expect(hungryNow(c, BUILDER_HUNGRY)).toBe(false);
    c.energy = max * 0.34;
    expect(hungryNow(c, BUILDER_HUNGRY)).toBe(true);
    c.energy = max * 0.4; // above the entry line, below the exit line: still hungry
    expect(hungryNow(c, BUILDER_HUNGRY)).toBe(true);
    c.energy = max * (HUNGER_LEAVE + 0.01);
    expect(hungryNow(c, BUILDER_HUNGRY)).toBe(false);
    c.energy = max * 0.4; // and not hungry again until it falls below 35%
    expect(hungryNow(c, BUILDER_HUNGRY)).toBe(false);
  });

  it('a builder hovering around 35% does not flip between eating and working every tick', () => {
    const w = lab();
    w.food.push({ id: w.nextId++, kind: 'plant', x: 1300, y: 800, energy: 500, toxicity: 0, age: 0 });
    const c = noisy(w, 'builder', 800, 800);
    const max = maxEnergy(c.genome);
    let flips = 0, last = false;
    for (let t = 0; t < 200; t++) {
      c.energy = max * (t % 2 ? 0.36 : 0.34);
      stepWorld(w);
      const h = !!c.hungry;
      if (t > 0 && h !== last) flips++;
      last = h;
    }
    expect(flips).toBeLessThanOrEqual(1);
  });
});

describe('titan goals', () => {
  it('picks a far destination, commits to it and cruises steadily', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.energy = maxEnergy(t.genome);
    stepWorld(w);
    expect(t.goalKind).toBe('wander');
    const goal = [t.goalX, t.goalY, t.goalUntil];
    expect(t.goalUntil! - w.tick).toBeGreaterThanOrEqual(599);
    expect(t.goalUntil! - w.tick).toBeLessThanOrEqual(1500);
    expect(Math.hypot(t.goalX! - 1200, t.goalY! - 800)).toBeGreaterThan(300);
    const rngBefore = w.rngState;
    for (let i = 0; i < 100; i++) {
      stepWorld(w);
      expect([t.goalX, t.goalY, t.goalUntil]).toEqual(goal);
    }
    expect(w.rngState).not.toBe(rngBefore); // the world draws randoms for births and the like, but never heading noise
    expect(t.outputs[1]).toBeCloseTo(WANDER_THROTTLE * 2 - 1, 6);
  });

  it('rests for 200 to 400 ticks on arrival and then picks another place', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.energy = maxEnergy(t.genome);
    Object.assign(t, { goalKind: 'wander', goalX: 1300, goalY: 800, goalUntil: 1e9 });
    let restFrom = -1, restTo = -1, second: number | undefined;
    for (let i = 0; i < 1200; i++) {
      stepWorld(w);
      if (t.goalKind === 'rest' && restFrom < 0) { restFrom = w.tick; restTo = t.goalUntil!; }
      if (restFrom > 0 && t.goalKind === 'wander') { second = w.tick; break; }
    }
    expect(restFrom).toBeGreaterThan(0);
    expect(restTo - restFrom).toBeGreaterThanOrEqual(200);
    expect(restTo - restFrom).toBeLessThanOrEqual(400);
    expect(second).toBeDefined();
    expect(second!).toBeGreaterThanOrEqual(restTo);
    expect(t.speed).toBeGreaterThanOrEqual(0);
  });

  it('keeps its destination through a brute scare, but re-thinks when hunger crosses', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.energy = maxEnergy(t.genome);
    stepWorld(w);
    const goal = [t.goalX, t.goalY];
    const brute = addCreature(w, { x: 1330, y: 800, form: 'brute', genome: bruteGenome(GENES), brain: randomBrain({ rngState: 3 }) });
    brute.protected = true;
    run(w, 5);
    expect([t.goalX, t.goalY]).toEqual(goal);
    brute.protected = false; brute.health = 0;
    run(w, 5);
    t.energy = maxEnergy(t.genome) * (TITAN_HUNGRY - 0.05);
    stepWorld(w);
    expect(t.hungry).toBe(true);
  });

  it('walks to a visible cabbage and stops at it instead of circling', () => {
    const w = lab();
    addGiant(w, 'cabbage', 1500, 800);
    const f = w.food[0];
    f.age = GROW_TICKS / 2;
    f.energy = cabbageCap(cabbageSize(f.age));
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.energy = maxEnergy(t.genome) * 0.5;
    let turned = 0, last = t.heading;
    for (let i = 0; i < 900; i++) {
      stepWorld(w);
      turned += Math.abs(wrapAngle(t.heading - last));
      last = t.heading;
    }
    expect(t.meals).toBeGreaterThan(0);
    expect(turned).toBeLessThan(9); // two pivots on the spot (about 3 rad each) are not circling
  });
});

describe('close targets', () => {
  it('a builder facing away from a pile just behind it still reaches it quickly', () => {
    const w = lab();
    const b = addCreature(w, { x: 1000, y: 800, form: 'builder', genome: builderGenome(GENES), brain: randomBrain({ rngState: 5 }) });
    b.energy = maxEnergy(b.genome);
    b.heading = 0;
    w.blocks.push({ id: w.nextId++, x: 985, y: 800, kind: 'wood', count: 1 });
    w.forts.push({ id: w.nextId++, x: 1200, y: 800, wood: 0, stone: 0, leaf: 0, carrierId: null });
    let at = -1;
    for (let i = 0; i < 120 && at < 0; i++) {
      stepWorld(w);
      if (b.carrying) at = i;
    }
    expect(at).toBeGreaterThanOrEqual(0);
    expect(PILE_REACH).toBeGreaterThan(0);
  });

  it('steer slows a creature that faces away from a target inside its turning circle', () => {
    const w = lab();
    const c = noisy(w, 'blob', 1000, 800);
    c.heading = 0;
    steer(c, 995, 800);
    expect(c.outputs[1]).toBe(-0.2);
    steer(c, 1500, 800);
    expect(c.outputs[1]).toBe(1);
    steer(c, 995, 800, true);
    expect(c.outputs[1]).toBe(1);
  });
});

describe('saves and determinism', () => {
  it('new fields survive a save, and a save without them loads and keeps running', () => {
    const w = lab('motion-save');
    const t = addTitan(w, 1000, 800);
    t.energy = maxEnergy(t.genome) * 0.2;
    run(w, 40);
    expect(t.goalKind).toBeDefined();
    const back = deserialize(serialize(w));
    const bt = back.creatures.find((c) => c.form === 'titan')!;
    expect(bt.goalKind).toBe(t.goalKind);
    expect(bt.turnCmd).toBe(t.turnCmd);
    const old = JSON.parse(serialize(w));
    for (const c of old.world.creatures) for (const k of ['turnCmd', 'thrustCmd', 'hungry', 'goalX', 'goalY', 'goalKind', 'goalUntil']) delete c[k];
    const loaded = deserialize(JSON.stringify(old));
    run(loaded, 200);
    expect(loaded.creatures.length).toBeGreaterThan(0);
  });

  it('is deterministic: the same seed gives the same world', () => {
    const a = createWorld('motion-det', { randomEvents: false });
    const b = createWorld('motion-det', { randomEvents: false });
    run(a, 600);
    run(b, 600);
    const key = (w: World) => JSON.stringify(w.creatures.map((c) => [c.id, c.x, c.y, c.heading, c.turnCmd, c.thrustCmd, c.goalX, c.goalUntil]));
    expect(key(a)).toBe(key(b));
  });
});
