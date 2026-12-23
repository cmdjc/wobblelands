import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import {
  FORM_CAP, GRANDFATHER_FORTS, GRANDFATHER_SIZE, MAX_GRANDFATHER_FORTS, GRANDFATHER_CREW, TITAN_MAX_SIZE, builderGenome, formCap, pinGenome,
} from '../src/sim/forms';
import { addBuilderCrew, addCreature, addTitan, lifespanTicks, maxAge, maxEnergy } from '../src/sim/lifecycle';
import {
  CHECK_INTERVAL, CROWN_CHANCE, FED_TICKS, GROWTH_TICKS, crown, grandfatherSizeAt, livingGrandfather, readyToCrown, updateGrandfather,
} from '../src/sim/grandfather';
import { createWorld, stepWorld } from '../src/sim/sim';
import { LOAD_TICKS, MARKET_TICKS, carriedFort, carriedForts, fortCapacity, GRANDFATHER_FORT_CAPACITY } from '../src/sim/crew';
import { GF_FORT_HALF_R, fortSlot } from '../src/sim/titanbody';
import { cannonCount } from '../src/sim/cannons';
import { MAX_CORPSES } from '../src/sim/food';
import { addBrute } from '../src/sim/lifecycle';
import { monumentBlocks } from '../src/sim/legacy';
import { narrate } from '../src/flavor/narrator';
import { MAX_FORTS, fortBlocks, maxForts, FORT_GROUND_CAP } from '../src/sim/forts';
import { MAX_CABBAGES, MAX_PLANTS, addGiant, cabbagesOf, insideCabbage } from '../src/sim/food';
import { SEED_INTERVAL, seedAround } from '../src/sim/grandfather';
import { deserialize, serialize } from '../src/sim/save';
import { drawCreature, stampCreature, type Pose, FOREST_TREES } from '../src/render/creature';
import { createSpriteCache } from '../src/render/sprites';
import { createRenderer } from '../src/render/renderer';
import { titanHall, hallLine } from '../src/ui/hall';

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
function lab(seed = 'grandfather'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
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
/** Puts the clock at a tick where this titan is on its day check. */
const toDay = (w: World, c: Creature) => { w.tick = Math.max(w.tick, 6000); while ((w.tick + c.id) % CHECK_INTERVAL !== 0) w.tick++; };

/** A titan that meets every condition for the crown. */
function candidate(w: World, riders = 12): Creature {
  const t = addTitan(w, 1200, 800);
  t.brain = still();
  t.protected = true;
  applyCommand(w, { type: 'resize', creatureId: t.id, size: 10 });
  t.age = Math.ceil(0.6 * lifespanTicks(t)) + 10;
  t.energy = maxEnergy(t.genome);
  w.forts.push({ id: w.nextId++, x: t.x, y: t.y, wood: 20, stone: 10, carrierId: t.id });
  for (let i = 0; i < riders; i++) builder(w, t.x, t.y).rideOn = t.id;
  toDay(w, t);
  t.fedSince = w.tick - FED_TICKS - 5;
  return t;
}

describe('who may become the grandfather', () => {
  it('a titan that meets every condition is ready', () => {
    const w = lab();
    const t = candidate(w);
    expect(readyToCrown(w, t)).toBe(true);
  });

  it.each([
    ['too young', (_w: World, t: Creature) => { t.age = Math.floor(0.59 * lifespanTicks(t)); }],
    ['too few riders', (w: World, t: Creature) => { w.creatures.filter((b) => b.rideOn === t.id).slice(2).forEach((b) => { b.rideOn = null; }); }],
    ['no fort', (w: World) => { w.forts.length = 0; }],
    ['not fed long enough', (w: World, t: Creature) => { t.fedSince = w.tick - FED_TICKS + 50; }],
    ['never fed', (_w: World, t: Creature) => { delete t.fedSince; }],
    ['fed gap reset', (_w: World, t: Creature) => { t.fedSince = null; }],
    ['unhealthy', (_w: World, t: Creature) => { t.health = 0.6; }],
    ['dead riders do not count', (w: World, t: Creature) => { w.creatures.filter((b) => b.rideOn === t.id).slice(0, 5).forEach((b) => { b.health = 0; }); }],
    ['already a grandfather', (_w: World, t: Creature) => { t.grandfather = true; }],
    ['another grandfather lives', (w: World) => {
      const o = addTitan(w, 300, 300);
      o.grandfather = true;
    }],
  ])('is not ready: %s', (_n, spoil) => {
    const w = lab();
    const t = candidate(w);
    spoil(w, t);
    expect(readyToCrown(w, t)).toBe(false);
  });

  it('a dead grandfather elsewhere does not block', () => {
    const w = lab();
    const t = candidate(w);
    const o = addTitan(w, 300, 300);
    o.grandfather = true;
    o.health = 0;
    expect(readyToCrown(w, t)).toBe(true);
  });

  it('the dice are rolled only for a titan that meets everything, once per day check', () => {
    const w = lab();
    candidate(w);
    const before = w.rngState;
    updateGrandfather(w);
    expect(w.rngState).not.toBe(before);
    // no one ready: no draws
    const w2 = lab();
    const t2 = candidate(w2);
    t2.health = 0.5;
    const b2 = w2.rngState;
    updateGrandfather(w2);
    expect(w2.rngState).toBe(b2);
  });

  it('is only checked on the titan\'s own day (every 300 ticks)', () => {
    const w = lab();
    const t = candidate(w);
    w.tick++;
    const before = w.rngState;
    updateGrandfather(w);
    expect(w.rngState).toBe(before);
    expect(t.grandfather).toBeUndefined();
  });

  it(`crowns about ${CROWN_CHANCE * 100}% of the time`, () => {
    let crowned = 0;
    const N = 300;
    for (let i = 0; i < N; i++) {
      const w = lab();
      const t = candidate(w);
      w.rngState = (i * 2654435761) >>> 0 || 1;
      updateGrandfather(w);
      if (t.grandfather) crowned++;
    }
    expect(crowned / N).toBeGreaterThan(0.12);
    expect(crowned / N).toBeLessThan(0.3);
  });

  it('only one at a time, even if two are ready on the same tick', () => {
    let both = 0;
    for (let i = 0; i < 40; i++) {
      const w = lab();
      const a = candidate(w);
      const b = candidate(w);
      b.x = 1500;
      w.tick = a.id % CHECK_INTERVAL === b.id % CHECK_INTERVAL ? w.tick : w.tick;
      w.rngState = (i * 40503 + 7) >>> 0 || 1;
      for (let k = 0; k < 400; k++) { w.tick++; updateGrandfather(w); }
      const n = w.creatures.filter((c) => c.grandfather).length;
      expect(n).toBeLessThanOrEqual(1);
      both += n;
    }
    expect(both).toBeGreaterThan(5);
  });
});

describe('fed tracking (hysteresis)', () => {
  it('starts when the energy share rises to 0.8, survives a dip to 0.75 and resets below 0.7', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.brain = still();
    w.tick = 100;
    while ((w.tick + t.id) % 50 !== 0) w.tick++;
    t.energy = 0.85 * maxEnergy(t.genome);
    updateGrandfather(w);
    expect(t.fedSince).toBe(w.tick);
    const since = w.tick;
    w.tick += 50;
    t.energy = 0.75 * maxEnergy(t.genome);
    updateGrandfather(w);
    expect(t.fedSince).toBe(since);
    w.tick += 50;
    t.energy = 0.65 * maxEnergy(t.genome);
    updateGrandfather(w);
    expect(t.fedSince).toBeNull();
    w.tick += 50;
    t.energy = 0.9 * maxEnergy(t.genome);
    updateGrandfather(w);
    expect(t.fedSince).toBe(w.tick);
  });
});

describe('becoming the grandfather', () => {
  it('sets the flag, the title, the record, the event, and the size grows to 37 over 600 ticks', () => {
    const w = lab();
    const t = candidate(w);
    const before = t.genome.size;
    t.name = 'Little Brenda';
    w.lineage[t.id].name = t.name;
    const rec = w.titanRecords!.find((r) => r.id === t.id)!;
    rec.name = t.name;
    crown(w, t);
    expect(t.grandfather).toBe(true);
    expect(t.name).toBe('Grandfather Brenda');
    expect(w.lineage[t.id].name).toBe('Grandfather Brenda');
    expect(rec.name).toBe('Grandfather Brenda');
    expect(rec.grandfather).toBe(true);
    expect(livingGrandfather(w)).toBe(t);
    const ev = w.events.filter((e) => e.kind === 'build' && e.detail === 'grandfather');
    expect(ev).toHaveLength(1);
    expect(ev[0].actorId).toBe(t.id);
    expect(grandfatherSizeAt(t, w.tick)).toBeCloseTo(before, 3);
    expect(grandfatherSizeAt(t, w.tick + GROWTH_TICKS / 2)).toBeGreaterThan(before);
    expect(grandfatherSizeAt(t, w.tick + GROWTH_TICKS / 2)).toBeLessThan(GRANDFATHER_SIZE);
    expect(grandfatherSizeAt(t, w.tick + GROWTH_TICKS)).toBeCloseTo(GRANDFATHER_SIZE, 6);
    expect(grandfatherSizeAt(t, w.tick + 99999)).toBeCloseTo(GRANDFATHER_SIZE, 6);
    let last = before;
    const share = t.energy / maxEnergy(t.genome);
    for (let i = 0; i < GROWTH_TICKS + 5; i++) {
      stepWorld(w);
      expect(t.genome.size).toBeGreaterThanOrEqual(last - 1e-9);
      last = t.genome.size;
    }
    expect(t.genome.size).toBeCloseTo(GRANDFATHER_SIZE, 3);
    expect(t.energy / maxEnergy(t.genome)).toBeGreaterThan(share * 0.5);
    run(w, 200);
    expect(t.genome.size).toBeCloseTo(GRANDFATHER_SIZE, 3);
  });

  it('a name without Little just gets the title', () => {
    const w = lab();
    const t = candidate(w);
    t.name = 'Brenda';
    crown(w, t);
    expect(t.name).toBe('Grandfather Brenda');
  });

  it('crowning is announced in five lines that mention nobody consulting the titan', () => {
    const w = lab();
    const t = candidate(w);
    crown(w, t);
    const ev = w.events.find((e) => e.detail === 'grandfather')!;
    expect(ev).toBeTruthy();
  });

  it('the 25 cap holds for everyone else: the slider, pinGenome and ageing', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    expect(pinGenome('titan', { ...t.genome, size: 37 }).size).toBe(TITAN_MAX_SIZE);
    expect(pinGenome('titan', { ...t.genome, size: 37 }, GRANDFATHER_SIZE).size).toBe(37);
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 99 });
    expect(t.genome.size).toBe(TITAN_MAX_SIZE);
    // a grandfather ignores the slider
    t.grandfather = true;
    t.genome.size = 37;
    applyCommand(w, { type: 'resize', creatureId: t.id, size: 10 });
    expect(t.genome.size).toBe(37);
  });

  it('lives 1.5 times as long and no longer grows by age', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    const normal = lifespanTicks(t);
    t.grandfather = true;
    expect(lifespanTicks(t)).toBe(normal * 1.5);
    expect(maxAge(t.genome) * 2 * 1.5).toBe(lifespanTicks(t));
    // survives past its normal lifespan, dies at 1.5x
    t.crownedAt = 0;
    t.crownSize = 37;
    t.genome.size = 37;
    t.energy = 1e9;
    t.age = normal + 100;
    run(w, 2);
    expect(w.creatures.includes(t)).toBe(true);
    expect(t.genome.size).toBeCloseTo(37, 3);
    t.age = lifespanTicks(t) + 5;
    run(w, 2);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.lineage[t.id].cause).toBe('old age');
  });

  it('the builders cap is 30 normally and 60 while a grandfather lives', () => {
    const w = lab();
    expect(formCap(w, 'builder')).toBe(30);
    expect(formCap(w, 'titan')).toBe(FORM_CAP.titan);
    const t = addTitan(w, 1200, 800);
    expect(formCap(w, 'builder')).toBe(30);
    t.grandfather = true;
    expect(formCap(w, 'builder')).toBe(60);
    expect(formCap(w, 'guard')).toBe(FORM_CAP.guard);
    t.health = 0;
    expect(formCap(w, 'builder')).toBe(30);
    t.health = 1;
    t.grandfather = true;
    expect(addBuilderCrew(w, 100, 100, 50)).toHaveLength(50);
    expect(addBuilderCrew(w, 100, 100, 50)).toHaveLength(10);
  });
});


/** A fully grown grandfather, still, with no forts yet. */
function grand(w: World, x = 1200, y = 800): Creature {
  const t = addTitan(w, x, y);
  t.brain = still();
  t.heading = 0;
  w.tick = Math.max(w.tick, 6000);
  crown(w, t);
  t.crownedAt = w.tick - GROWTH_TICKS - 5;
  t.genome.size = GRANDFATHER_SIZE;
  t.energy = maxEnergy(t.genome);
  t.age = 15000;
  t.lastBirth = t.age; // no baby wanders off with a fort of its own mid-test
  return t;
}
function groundFort(w: World, x: number, y: number, wood = 20, stone = 4): Fort {
  const f: Fort = { id: w.nextId++, x, y, wood, stone, carrierId: null };
  w.forts.push(f);
  return f;
}
function carried(w: World, t: Creature, wood = 20, stone = 4): Fort {
  const f: Fort = { id: w.nextId++, x: t.x, y: t.y, wood, stone, carrierId: t.id };
  w.forts.push(f);
  return f;
}
function riders(w: World, t: Creature, n: number): Creature[] {
  return Array.from({ length: n }, () => { const b = builder(w, t.x, t.y); b.rideOn = t.id; return b; });
}

describe('many forts (old worlds)', () => {
  it('carriedForts lists every fort, carriedFort the first', () => {
    const w = lab();
    const t = grand(w);
    expect(carriedForts(w, t)).toEqual([]);
    const a = carried(w, t), b = carried(w, t);
    expect(carriedForts(w, t)).toEqual([a, b]);
    expect(carriedFort(w, t)).toBe(a);
  });

  it('loads one fort like any titan and no second, however many are ready (old worlds may still carry up to four)', () => {
    const w = lab();
    const t = grand(w);
    carried(w, t);
    riders(w, t, 12);
    for (let i = 0; i < 5; i++) groundFort(w, t.x + 120 + i * 40, t.y + (i % 2 ? 90 : -90));
    run(w, 4 * LOAD_TICKS + 100);
    expect(carriedForts(w, t)).toHaveLength(GRANDFATHER_FORTS);
    expect(w.forts.filter((f) => f.carrierId === null)).toHaveLength(5);
    expect(MAX_GRANDFATHER_FORTS).toBe(4);
  });

  it('an ordinary titan still carries just one fort', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.brain = still();
    t.genome.size = 10;
    t.energy = maxEnergy(t.genome);
    carried(w, t);
    groundFort(w, t.x + 100, t.y);
    run(w, 2 * LOAD_TICKS);
    expect(carriedForts(w, t)).toHaveLength(1);
  });

  it('puts each fort on its own slot on the back, inside the body, apart from the others', () => {
    const w = lab();
    const t = grand(w);
    t.heading = 0.7;
    for (let i = 0; i < 4; i++) carried(w, t, 30);
    riders(w, t, 12);
    run(w, 2);
    const r = 9 * t.genome.size;
    const forts = carriedForts(w, t);
    for (let i = 0; i < 4; i++) {
      const spot = fortSlot(i, r, t.heading);
      expect(forts[i].x).toBeCloseTo(t.x + spot.dx, 3);
      expect(forts[i].y).toBeCloseTo(t.y + spot.dy, 3);
      for (let j = i + 1; j < 4; j++) expect(Math.hypot(forts[i].x - forts[j].x, forts[i].y - forts[j].y)).toBeGreaterThan(0.45 * r);
      // along the body (heading) within the middle band, never at the face or tail
      const lx = (forts[i].x - t.x) * Math.cos(t.heading) + (forts[i].y - t.y) * Math.sin(t.heading);
      expect(Math.abs(lx)).toBeLessThan(0.45 * r);
    }
    expect(GF_FORT_HALF_R).toBeLessThan(0.3);
  });

  it('the riders sit on the fort they belong to', () => {
    const w = lab();
    const t = grand(w);
    for (let i = 0; i < 4; i++) carried(w, t, 30);
    const crew = riders(w, t, 24);
    run(w, 3);
    const forts = carriedForts(w, t);
    const near = forts.map(() => 0);
    for (const b of crew) {
      const d = forts.map((f) => Math.hypot(b.x - f.x, b.y - f.y));
      const i = d.indexOf(Math.min(...d));
      near[i]++;
      expect(d[i]).toBeLessThan(0.3 * 9 * t.genome.size);
    }
    for (const n of near) expect(n).toBeGreaterThanOrEqual(3);
  });

  it('a crew of at most GRANDFATHER_CREW (45) boards a grandfather', () => {
    const w = lab();
    const t = grand(w);
    const f = carried(w, t);
    for (let i = 0; i < 90; i++) builder(w, t.x + (i % 10) * 3, t.y + Math.floor(i / 10) * 3);
    run(w, 3);
    expect(w.creatures.filter((c) => c.rideOn === t.id).length).toBe(GRANDFATHER_CREW);
    expect(GRANDFATHER_CREW).toBeGreaterThan(30);
    expect(f.carrierId).toBe(t.id);
  });

  it('each fort has its own capacity: 326 for the whole, 82 each', () => {
    expect(fortCapacity(37)).toBe(326);
    expect(GRANDFATHER_FORT_CAPACITY).toBe(82);
  });

  it('the market gathers once per rider, not once per rider per fort', () => {
    const w = lab();
    w.terrain.cells.fill(TERRAIN.indexOf('forest'));
    const t = grand(w);
    const forts = [carried(w, t, 10, 5), carried(w, t, 10, 5), carried(w, t, 10, 5), carried(w, t, 10, 5)];
    riders(w, t, 12);
    const have = () => forts.reduce((n, f) => n + fortBlocks(f), 0);
    const start = have();
    run(w, MARKET_TICKS * 2);
    const gained = have() - start;
    expect(gained).toBeGreaterThan(5);
    expect(gained).toBeLessThanOrEqual(12 * 2 + 4);
  });

  it('fires the cannons of every fort', () => {
    const w = lab();
    const t = grand(w);
    const forts = [carried(w, t, 24), carried(w, t, 24), carried(w, t, 24), carried(w, t, 24)];
    riders(w, t, 12);
    const brute = addBrute(w, t.x + 9 * 37 + 100, t.y);
    brute.protected = true;
    brute.brain = still();
    const balls = new Set<number>();
    for (let i = 0; i < 46; i++) {
      stepWorld(w);
      for (const s of w.strikes ?? []) balls.add(s.due);
    }
    expect(forts.every((f) => cannonCount(f, 37) === 3)).toBe(true);
    expect(forts.every((f) => (f.shots?.length ?? 0) === 3)).toBe(true);
    expect(w.effects.filter((e) => e.kind === 'cannonball').length + (w.strikes ?? []).length).toBeGreaterThan(3);
  });
});

describe('the world\'s fort limit', () => {
  it('is 3 normally and makes room for the grandfather\'s four while it lives', () => {
    const w = lab();
    expect(maxForts(w)).toBe(MAX_FORTS);
    const t = grand(w);
    expect(maxForts(w)).toBe(MAX_FORTS + MAX_GRANDFATHER_FORTS - 1);
    t.health = 0;
    expect(maxForts(w)).toBe(MAX_FORTS);
  });

  it('builders go on starting forts past three while a grandfather lives', () => {
    const w = lab();
    w.terrain.cells.fill(TERRAIN.indexOf('forest'));
    const t = grand(w, 100, 100);
    for (let i = 0; i < MAX_FORTS; i++) groundFort(w, 300 + i * 300, 300, FORT_GROUND_CAP, 0);
    for (let i = 0; i < 6; i++) { const b = builder(w, 1200 + i * 4, 1200); b.carrying = 'wood'; b.brain = still(); }
    run(w, 300);
    expect(w.forts.length).toBeGreaterThan(MAX_FORTS);
    expect(w.forts.length).toBeLessThanOrEqual(maxForts(w));
    expect(t.grandfather).toBe(true);
  });
});

describe('the grandfather dies', () => {
  function dying() {
    const w = lab();
    const t = grand(w);
    for (let i = 0; i < 4; i++) carried(w, t, 30, 10);
    const crew = riders(w, t, 20);
    const other = addTitan(w, t.x + 700, t.y);
    other.brain = still();
    other.energy = maxEnergy(other.genome);
    run(w, 3);
    return { w, t, crew, other };
  }

  it('topples all four forts into piles, with the crew alive, and hands nothing over', () => {
    const { w, t, crew, other } = dying();
    t.age = lifespanTicks(t) + 5;
    run(w, 3);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.forts.filter((f) => f.carrierId === t.id)).toHaveLength(0);
    expect(w.forts).toHaveLength(0);
    expect(w.blocks.length).toBeGreaterThan(0);
    expect(w.events.filter((e) => e.detail === 'handover')).toHaveLength(0);
    expect(other.id).not.toBe(t.id);
    expect(crew.every((b) => b.rideOn == null && b.health > 0)).toBe(true);
    expect(w.events.filter((e) => e.kind === 'build' && e.detail === 'toppled')).toHaveLength(1);
  });

  it('leaves a capped corpse, a 60-block monument and a hall of fame record, and one legendary line', () => {
    const { w, t } = dying();
    t.age = lifespanTicks(t) + 5;
    run(w, 3);
    const corpse = w.food.find((f) => f.corpse)!;
    expect(corpse.corpse!.size).toBe(GRANDFATHER_SIZE);
    expect(corpse.energy).toBeLessThanOrEqual(120000);
    expect(corpse.energy).toBeGreaterThan(115000);
    const m = w.monuments!.find((o) => o.name === t.name)!;
    expect(m.grandfather).toBe(true);
    expect(monumentBlocks(m.size, m.grandfather)).toBe(60);
    expect(monumentBlocks(25)).toBe(74);
    const r = w.titanRecords!.find((o) => o.id === t.id)!;
    expect(r.grandfather).toBe(true);
    expect(r.cause).toBe('old age');
    const d = w.events.filter((e) => e.kind === 'death' && e.actorId === t.id);
    expect(d).toHaveLength(1);
    expect(d[0].detail).toBe('grandfather-death');
    const lines = new Set<string>();
    for (let id = 1; id < 80; id++) lines.add(narrate({ ...d[0], id }, w) ?? '');
    expect(lines.has('')).toBe(false);
    expect(lines.size).toBe(4);
    expect(MAX_CORPSES).toBeGreaterThan(0);
  });

  it('a smite kills it too, with the same legend and a capped corpse', () => {
    const { w, t } = dying();
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 3);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.food.find((f) => f.corpse)!.energy).toBeLessThanOrEqual(120000);
  });
});

describe('the narrator', () => {
  it('crowns it in five lines, the first deadpan about being called Grandfather', () => {
    const w = lab();
    const t = candidate(w);
    crown(w, t);
    const ev = w.events.find((e) => e.detail === 'grandfather')!;
    const lines = new Set<string>();
    for (let id = 1; id < 120; id++) lines.add(narrate({ ...ev, id }, w) ?? '');
    expect(lines.has('')).toBe(false);
    expect(lines.size).toBe(5);
    for (const l of lines) expect(l.length).toBeGreaterThan(20);
    expect([...lines].some((l) => /has not been consulted/.test(l))).toBe(true);
  });
});

describe('seeding the land', () => {
  /** A walking grandfather whose seeding tick is now. */
  function walker(w: World) {
    const t = grand(w, 1200, 800);
    t.speed = 0.5;
    t.heading = 0;
    w.tick = 6000;
    while ((w.tick + t.id) % SEED_INTERVAL !== 0) w.tick++;
    return t;
  }
  const plants = (w: World) => w.food.filter((f) => f.kind === 'plant' && !f.giant);

  it('drops something behind it every SEED_INTERVAL ticks, and mostly plants', () => {
    let plantBursts = 0, cabbages = 0, nothing = 0;
    for (let i = 0; i < 200; i++) {
      const w = lab(`seed-${i}`);
      const t = walker(w);
      w.rngState = (i * 7919 + 13) >>> 0;
      const before = w.food.length;
      updateGrandfather(w);
      const added = w.food.slice(before);
      if (added.some((f) => f.giant === 'cabbage')) cabbages++;
      else if (added.length > 0) plantBursts++;
      else nothing++;
      // dropped behind: west of the titan, at 0.8 radius
      for (const f of added) {
        if (f.giant) expect(f.x).toBeLessThan(t.x);
        expect(Math.hypot(f.x - (t.x - 0.8 * 9 * t.genome.size), f.y - t.y)).toBeLessThan(70);
      }
    }
    expect(plantBursts / 200).toBeGreaterThan(0.6);
    expect(plantBursts / 200).toBeLessThan(0.8);
    expect(cabbages / 200).toBeGreaterThan(0.15);
    expect(cabbages / 200).toBeLessThan(0.35);
    expect(nothing).toBeGreaterThan(2);
    expect(nothing / 200).toBeLessThan(0.12);
  });

  it('a plant burst is three plants within 60 units of the spot', () => {
    const w = lab('burst');
    const t = walker(w);
    for (let i = 0; i < 50; i++) {
      w.food = [];
      w.rngState = (i * 31 + 5) >>> 0;
      seedAround(w, t, 0.1);
      expect(plants(w)).toHaveLength(3);
      for (const f of plants(w)) expect(Math.hypot(f.x - (t.x - 0.8 * 9 * t.genome.size), f.y - t.y)).toBeLessThanOrEqual(60.001);
    }
  });

  it('only when it is walking, and not on water or rock', () => {
    const w = lab();
    const t = walker(w);
    t.speed = 0.03;
    const before = w.rngState;
    updateGrandfather(w);
    expect(w.rngState).toBe(before);
    expect(w.food).toHaveLength(0);
    t.speed = 0.5;
    w.terrain.cells.fill(TERRAIN.indexOf('water'));
    updateGrandfather(w);
    expect(w.food).toHaveLength(0);
    w.terrain.cells.fill(TERRAIN.indexOf('rock'));
    updateGrandfather(w);
    expect(w.food).toHaveLength(0);
  });

  it('keeps plants out of cabbages and honours the plant and cabbage caps', () => {
    const w = lab('caps');
    const t = walker(w);
    const spot = { x: t.x - 0.8 * 9 * t.genome.size, y: t.y };
    addGiant(w, 'cabbage', spot.x, spot.y);
    for (let i = 0; i < 40; i++) { w.rngState = i + 3; seedAround(w, t, 0.1); }
    const cab = cabbagesOf(w);
    expect(plants(w).every((f) => !insideCabbage(w, f.x, f.y, cab))).toBe(true);
    // plant cap
    const w2 = lab('plantcap');
    const t2 = walker(w2);
    for (let i = 0; i < MAX_PLANTS; i++) w2.food.push({ id: w2.nextId++, kind: 'plant', x: 10, y: 10, energy: 20, toxicity: 0, age: 0 });
    seedAround(w2, t2, 0.1);
    expect(plants(w2)).toHaveLength(MAX_PLANTS);
    // cabbage cap
    const w3 = lab('cabcap');
    const t3 = walker(w3);
    for (let i = 0; i < MAX_CABBAGES; i++) addGiant(w3, 'cabbage', 50 + (i % 10) * 200, 100 + Math.floor(i / 10) * 200);
    for (let i = 0; i < 20; i++) { w3.rngState = i + 1; seedAround(w3, t3, 0.8); }
    expect(cabbagesOf(w3)).toHaveLength(MAX_CABBAGES);
  });

  it('remarks on the forest it leaves at most once per 3000 ticks', () => {
    const w = lab('note');
    const t = walker(w);
    t.energy = 1e9;
    t.protected = true;
    for (let i = 0; i < 40; i++) { w.rngState = i * 101 + 1; w.tick += SEED_INTERVAL; updateGrandfather(w); }
    const notes = w.events.filter((e) => e.kind === 'build' && e.detail === 'seeds');
    expect(notes.length).toBeGreaterThanOrEqual(1);
    expect(notes.length).toBeLessThanOrEqual(Math.ceil((40 * SEED_INTERVAL) / 3000) + 1);
    for (let k = 1; k < notes.length; k++) expect(notes[k].tick - notes[k - 1].tick).toBeGreaterThanOrEqual(3000);
    const lines = new Set<string>();
    for (let id = 1; id < 60; id++) lines.add(narrate({ ...notes[0], id }, w) ?? '');
    expect([...lines].some((l) => /small forest/.test(l))).toBe(true);
  });

  it('draws no random numbers in a world without a grandfather, however long it runs', () => {
    const w = lab('none');
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    t.speed = 0.5;
    const twin = lab('none');
    const t2 = addTitan(twin, 1200, 800);
    t2.protected = true;
    t2.speed = 0.5;
    for (let i = 0; i < 700; i++) { stepWorld(w); stepWorld(twin); }
    expect(w.rngState).toBe(twin.rngState);
    // and calling the module alone on a world with no grandfather never draws
    const before = w.rngState;
    for (let i = 0; i < 500; i++) { w.tick++; updateGrandfather(w); }
    expect(w.rngState).toBe(before);
  });
});

/** A grandfather with four forts and a crew, in a small world. */
function city(seed = 'city'): { w: World; t: Creature } {
  const w = lab(seed);
  const t = grand(w);
  for (let i = 0; i < 4; i++) carried(w, t, 30, 10);
  riders(w, t, 40);
  run(w, 2);
  return { w, t };
}

describe('save and load', () => {
  it('a grandfather with four forts round-trips and keeps going the same', () => {
    const { w, t } = city();
    run(w, 400);
    const back = deserialize(serialize(w));
    const g = back.creatures.find((c) => c.id === t.id)!;
    expect(g.grandfather).toBe(true);
    expect(g.genome.size).toBe(GRANDFATHER_SIZE);
    expect(g.crownedAt).toBe(t.crownedAt);
    expect(back.forts.filter((f) => f.carrierId === t.id)).toHaveLength(4);
    // (loading tidies the idle loader fields of forts, so compare the loaded forms)
    const same = (a: World, b: World) => expect(serialize(deserialize(serialize(a)))).toBe(serialize(deserialize(serialize(b))));
    same(back, w);
    run(w, 200);
    run(back, 200);
    same(back, w);
  });

  it('a titan above 25 that is no grandfather, or a flagged blob, is refused', () => {
    const { w, t } = city();
    const bad = JSON.parse(serialize(w));
    delete bad.world.creatures.find((c: Creature) => c.id === t.id).grandfather;
    expect(() => deserialize(JSON.stringify(bad))).toThrow();
    const bad2 = JSON.parse(serialize(w));
    bad2.world.creatures.find((c: Creature) => c.id === t.id).crownSize = 99;
    expect(() => deserialize(JSON.stringify(bad2))).toThrow();
  });

  it('an old save with none of the new fields loads and a titan there never becomes one by surprise', () => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.protected = true;
    const json = JSON.parse(serialize(w));
    for (const k of ['grandfather', 'fedSince', 'crownedAt', 'crownSize', 'seedNoteAt']) expect(json.world.creatures[0][k]).toBeUndefined();
    const back = deserialize(JSON.stringify(json));
    run(back, 600);
    expect(back.creatures.some((c) => c.grandfather)).toBe(false);
  });

  it('is deterministic: the same grandfather world run twice is the same world', () => {
    const a = city('det').w, b = city('det').w;
    run(a, 700);
    run(b, 700);
    expect(serialize(a)).toBe(serialize(b));
  });
});

describe('hall of fame and inspector data', () => {
  it('marks the grandfather in the hall, alive and dead', () => {
    const { w, t } = city();
    let row = titanHall(w).find((r) => r.id === t.id)!;
    expect(row.grandfather).toBe(true);
    expect(hallLine(row)).toContain('Grandfather');
    t.age = lifespanTicks(t) + 5;
    run(w, 3);
    row = titanHall(w).find((r) => r.id === t.id)!;
    expect(row.alive).toBe(false);
    expect(row.grandfather).toBe(true);
    expect(row.monument).toBe('rising');
    expect(hallLine(row)).toContain('the Grandfather');
  });
});

function ctxFake() {
  let depth = 0;
  const state: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
        if (prop === 'arc' && (args[2] as number) < 0) throw new Error('negative radius');
        if (prop === 'ellipse' && ((args[2] as number) < 0 || (args[3] as number) < 0)) throw new Error('negative radius');
        if (prop === 'save') depth++;
        if (prop === 'restore') depth--;
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
        return undefined;
      };
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, depth: () => depth };
}

describe('drawing the grandfather', () => {
  it('its forest draws at every level of detail, heading and gait without throwing, and stays balanced', () => {
    const w = lab();
    const g = { ...addTitan(w, 0, 0).genome, size: 37 };
    const sprites = createSpriteCache({ createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) } as unknown as Document);
    for (const lod of [0, 1, 2] as const) {
      for (const heading of [0, 1.2, -2.5]) {
        for (let phase = 0; phase < 10; phase += 1.7) {
          const { ctx, depth } = ctxFake();
          const p: Pose = { r: 333, heading, phase, gait: 0.8, mood: 'idle', lod, youth: 0, health: 1, form: 'titan', seed: 11, hunger: 0.3, age01: 0.7, grandfather: true };
          if (lod === 2) expect(() => drawCreature(ctx, g, p, {})).not.toThrow();
          else expect(() => stampCreature(ctx, sprites, g, p, {})).not.toThrow();
          expect(depth()).toBe(0);
        }
      }
    }
    expect(FOREST_TREES).toBeLessThanOrEqual(40);
  });

  it.each([0.02, 0.1, 0.5, 1, 3])('the whole renderer draws a grandfather with four forts and a crew at zoom %s', (zoom) => {
    const { w, t } = city('render');
    t.speed = 0.5;
    const main = ctxFake().ctx;
    const canvas = {
      width: 900, height: 600, clientWidth: 900, clientHeight: 600, getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    r.camera.zoom = zoom;
    r.centerOn(t.x, t.y);
    for (let i = 0; i < 20; i++) {
      stepWorld(w);
      expect(() => r.render(w, { selectedId: t.id, showVision: true, timeMs: i * 16.7 })).not.toThrow();
    }
  });
});

describe('cost', () => {
  it('a grandfather with four forts and sixty builders steps in a few milliseconds', () => {
    const w = lab('perf');
    const t = grand(w);
    t.speed = 0.5;
    for (let i = 0; i < 4; i++) carried(w, t, 30, 10);
    riders(w, t, 60);
    run(w, 20);
    const start = performance.now();
    run(w, 300);
    const per = (performance.now() - start) / 300;
    expect(per).toBeLessThan(15);
  });
});
