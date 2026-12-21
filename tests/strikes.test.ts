import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { builderGenome } from '../src/sim/forms';
import { addBrute, addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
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
const still = (out: Partial<Record<Output, number>> = {}) => brain({ thrust: -1, ...out });
const GENES: Genome = {
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.1, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};
function lab(): World {
  const w = createWorld('cannons', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const fresh = (c: Creature) => { c.energy = maxEnergy(c.genome); c.age = 400; return c; };
const builder = (w: World, x: number, y: number): Creature =>
  fresh(addCreature(w, { x, y, form: 'builder', genome: builderGenome(GENES), brain: still() }));
function crewed(w: World, blocks: number, size = 5, riders = 2) {
  const t = addTitan(w, 800, 800);
  t.brain = still();
  t.genome.size = size;
  fresh(t);
  const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood: blocks, stone: 0, carrierId: t.id };
  w.forts.push(f);
  const crew = Array.from({ length: riders }, (_, i) => { const b = builder(w, t.x + i, t.y); b.rideOn = t.id; return b; });
  return { t, f, crew };
}

import { applyCommand } from '../src/sim/commands';
import { launchMeteor } from '../src/sim/disasters';
import { addFood } from '../src/sim/food';
import { replay } from '../src/sim/save';
import { drawEffect } from '../src/render/effects';
import { CANNONBALL_LIFE, METEOR_FALL, METEOR_LIFE } from '../src/core/config';
import { CANNON_DAMAGE, CANNON_HIT_RADIUS } from '../src/sim/cannons';
import type { Effect } from '../src/core/types';

const X = 1200, Y = 900;
const brute = (w: World, x: number, y: number): Creature => {
  const b = addBrute(w, x, y);
  b.brain = still();
  b.energy = maxEnergy(b.genome);
  return b;
};
const alive = (w: World, c: Creature) => w.creatures.some((o) => o.id === c.id);
const grazer = (w: World, x: number, y: number) => addCreature(w, { x, y, genome: { ...GENES }, brain: still() });

describe('meteors land when they land', () => {
  it('a creature in the circle is alive after launch and dead at the strike tick, not before', () => {
    const w = lab();
    const c = grazer(w, X, Y);
    addFood(w, 'plant', X + 5, Y, 20, 0);
    launchMeteor(w, X, Y, 100);
    expect(w.strikes).toHaveLength(1);
    expect(w.effects.find((e) => e.kind === 'meteor')?.duration).toBe(METEOR_LIFE);
    run(w, METEOR_FALL - 1);
    expect(alive(w, c)).toBe(true);
    expect(w.food.filter((f) => f.kind === 'plant')).toHaveLength(1);
    expect(w.effects.find((e) => e.kind === 'meteor')?.age).toBe(METEOR_FALL - 1);
    stepWorld(w);
    expect(alive(w, c)).toBe(false);
    expect(w.food.filter((f) => f.kind === 'plant')).toHaveLength(0);
    expect(w.lineage[c.id].cause).toBe('meteor');
    // the blast graphic starts at the same tick
    expect(w.effects.find((e) => e.kind === 'meteor')?.age).toBe(METEOR_FALL);
    expect(w.strikes).toHaveLength(0);
  });

  it('a creature that leaves the circle before the strike survives', () => {
    const w = lab();
    const c = grazer(w, X, Y);
    launchMeteor(w, X, Y, 100);
    run(w, 10);
    c.x = X + 400;
    run(w, METEOR_FALL);
    expect(alive(w, c)).toBe(true);
  });

  it('protected creatures and aboard riders survive', () => {
    const w = lab();
    const { t, crew } = crewed(w, 3, 5, 2);
    t.protected = true;
    const p = grazer(w, t.x + 30, t.y);
    p.protected = true;
    const plain = grazer(w, t.x - 30, t.y);
    launchMeteor(w, t.x, t.y, 120);
    run(w, METEOR_FALL);
    expect(alive(w, p)).toBe(true);
    for (const r of crew) expect(alive(w, r)).toBe(true);
    expect(alive(w, plain)).toBe(false);
  });

  it('the god command lands late too, and a replay from seed and commands matches exactly', () => {
    const settings = { initialCreatures: 30, randomEvents: false };
    const w = createWorld('strike-replay', settings);
    run(w, 5);
    const victim = w.creatures[0];
    applyCommand(w, { type: 'meteor', x: victim.x, y: victim.y, radius: 150 });
    run(w, METEOR_FALL - 1);
    expect(w.lineage[victim.id].died).toBeNull();
    run(w, 1);
    expect(w.lineage[victim.id].cause).toBe('meteor');
    run(w, 30);
    const again = replay('strike-replay', w.initialSettings, w.commandLog, w.tick);
    expect(JSON.stringify(again)).toBe(JSON.stringify(w));
  });

  it('survives a save with meteors in flight', () => {
    const w = lab();
    const c = grazer(w, X, Y);
    launchMeteor(w, X, Y, 100);
    run(w, 10);
    const back = deserialize(serialize(w));
    expect(back.strikes).toEqual(w.strikes);
    run(back, METEOR_FALL);
    expect(back.creatures.some((o) => o.id === c.id)).toBe(false);
  });

  it('an old save without strikes loads', () => {
    const w = lab();
    const json = JSON.parse(serialize(w));
    delete json.world.strikes;
    expect(deserialize(JSON.stringify(json)).strikes).toEqual([]);
  });
});

describe('cannonballs land when they land', () => {
  const setup = () => {
    const w = lab();
    const { crew } = crewed(w, 8);
    const b = brute(w, 950, 800);
    b.protected = true; // a sponge that still loses health
    b.health = 1;
    return { w, b, crew };
  };
  const untilLaunch = (w: World) => { let n = 0; while (!w.strikes?.length && n++ < 200) stepWorld(w); };

  it('does not hurt on the launch tick; the damage lands at the arrival tick', () => {
    const { w, b } = setup();
    untilLaunch(w);
    const due = w.strikes![0].due;
    expect(w.strikes![0].kind).toBe('cannon');
    expect(b.health).toBe(1);
    while (w.tick < due - 1) stepWorld(w);
    expect(b.health).toBe(1);
    stepWorld(w);
    expect(b.health).toBeCloseTo(1 - CANNON_DAMAGE, 5);
    expect(w.effects.find((e) => e.kind === 'cannonball')!.age).toBeLessThan(CANNONBALL_LIFE);
  });

  it('misses a target that has moved beyond the hit radius', () => {
    const { w, b } = setup();
    untilLaunch(w);
    b.x += CANNON_HIT_RADIUS + 30;
    while (w.strikes!.length) stepWorld(w);
    expect(b.health).toBe(1);
  });

  it('hits a target that moved only a little', () => {
    const { w, b } = setup();
    untilLaunch(w);
    b.x += CANNON_HIT_RADIUS - 15;
    while (w.strikes!.length) stepWorld(w);
    expect(b.health).toBeLessThan(1);
  });

  it('kill credit and narration come at impact', () => {
    const w = lab();
    const { crew } = crewed(w, 8);
    const b = brute(w, 950, 800);
    b.health = 0.05;
    untilLaunchOf(w);
    expect(alive(w, b)).toBe(true);
    expect(w.events.some((e) => e.kind === 'kill')).toBe(false);
    run(w, 14);
    expect(alive(w, b)).toBe(false);
    const kill = w.events.find((e) => e.kind === 'kill' && e.detail === 'cannon')!;
    expect(crew.map((c) => c.name)).toContain(kill.actor);
    expect(crew.reduce((n, c) => n + c.kills, 0)).toBe(1);
  });

  it('survives a save with a ball in flight', () => {
    const { w, b } = setup();
    untilLaunch(w);
    const back = deserialize(serialize(w));
    expect(back.strikes).toEqual(w.strikes);
    run(back, 15);
    expect(back.creatures.find((c) => c.id === b.id)!.health).toBeLessThan(1);
  });
});
function untilLaunchOf(w: World) { let n = 0; while (!w.strikes?.length && n++ < 200) stepWorld(w); }

describe('drawing projectiles', () => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? {} : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
  it('draws the whole fall and flight without throwing', () => {
    for (let age = 0; age <= METEOR_LIFE; age++) {
      const e: Effect = { kind: 'meteor', x: 500, y: 500, radius: 100, age, duration: METEOR_LIFE };
      expect(() => drawEffect(ctx, e, 1, 0)).not.toThrow();
    }
    for (let age = 0; age <= CANNONBALL_LIFE; age++) {
      const e: Effect = { kind: 'cannonball', x: 500, y: 500, tx: 600, ty: 560, radius: 5, age, duration: CANNONBALL_LIFE };
      expect(() => drawEffect(ctx, e, 1, 0)).not.toThrow();
    }
  });
});
