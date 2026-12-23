import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { updateCrew } from '../src/sim/crew';
import { builderGenome } from '../src/sim/forms';
import { GRANDFATHER_CREW } from '../src/sim/forms';
import { addCreature, addTitan, killCreature, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import { RIVAL_CREW, spawnRivals } from '../src/sim/rivals';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { narrate } from '../src/flavor/narrator';
import { tribeOf } from '../src/sim/tribe';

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
function lab(events = false): World {
  const w = createWorld('duel', { initialCreatures: 0, plantGrowth: 0, randomEvents: events, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
/** A lab world where the rivals have arrived (the flag only: nobody is added). */
function rivalLab(): World {
  const w = lab();
  w.rivals = { arrived: 0, name: 'Redfern' };
  return w;
}
const builder = (w: World, x: number, y: number, tribe = 0): Creature => {
  const c = addCreature(w, { x, y, form: 'builder', genome: builderGenome(GENES), brain: still(), ...(tribe ? { tribe } : {}) });
  c.energy = maxEnergy(c.genome);
  c.age = 400;
  return c;
};
const titan = (w: World, x: number, y: number, tribe = 0, size = 5): Creature => {
  const t = addTitan(w, x, y, tribe ? { tribe } : {});
  t.brain = still();
  t.genome.size = size;
  t.baseSize = size;
  t.energy = maxEnergy(t.genome);
  t.age = 400;
  return t;
};
const fort = (w: World, x: number, y: number, blocks: number, tribe = 0, carrierId: number | null = null): Fort => {
  const f: Fort = { id: w.nextId++, x, y, wood: blocks, stone: 0, carrierId, ...(tribe ? { tribe } : {}) };
  w.forts.push(f);
  return f;
};
/** A titan carrying a fort with riders, of one tribe. */
function crewed(w: World, x: number, y: number, tribe: number, blocks = 30, riders = 6, size = 5) {
  const t = titan(w, x, y, tribe, size);
  const f = fort(w, x, y, blocks, tribe, t.id);
  const crew = Array.from({ length: riders }, (_, i) => { const b = builder(w, x + i, y, tribe); b.rideOn = t.id; return b; });
  return { t, f, crew };
}


const slay = (w: World, t: Creature) => { t.health = 0; killCreature(w, t, 'rival'); updateCrew(w); };
const home = (b: Creature[]) => b.filter((x) => tribeOf(x) === 0);

/** A dead-to-be home titan with a fort and `riders` riders at (1000,800); an enemy titan `gap` from its edge, optionally with its own fort. */
function scene(opts: { gap?: number; enemyFort?: boolean; riders?: number } = {}) {
  const w = rivalLab();
  const { t: old, f, crew } = crewed(w, 1000, 800, 0, 20, opts.riders ?? 4);
  const probe = titan(w, 0, 0);
  const foe = titan(w, 1000 + radiusOf(old.genome) + radiusOf(probe.genome) + (opts.gap ?? 200), 800, 1);
  w.creatures.splice(w.creatures.indexOf(probe), 1);
  const ef = opts.enemyFort ? fort(w, foe.x, foe.y, 20, 1, foe.id) : null;
  const eRiders = ef ? [builder(w, foe.x, foe.y, 1), builder(w, foe.x, foe.y, 1)] : [];
  for (const b of eRiders) b.rideOn = foe.id;
  for (const b of crew) { b.crewId = 3; b.carrying = 'wood' as never; }
  return { w, old, f, crew, foe, ef, eRiders };
}

describe('rival balance', () => {
  it('RIVAL_CREW is 6 and the rival party has 6 builders', () => {
    expect(RIVAL_CREW).toBe(6);
    const w = createWorld('bal', { initialCreatures: 0, plantGrowth: 0, randomEvents: false });
    w.terrain.cells.fill(TERRAIN.indexOf('grass'));
    titan(w, 2000, 1500);
    expect(spawnRivals(w)).toBe(true);
    expect(w.creatures.filter((c) => c.form === 'builder' && tribeOf(c) === 1)).toHaveLength(6);
  });
});

describe('defection', () => {
  it('survivors of a dead fort-carrier defect to a nearby enemy titan that has its own fort; the fort topples', () => {
    const { w, old, f, crew, foe, ef, eRiders } = scene({ enemyFort: true });
    slay(w, old);
    expect(w.forts.includes(f)).toBe(false);
    expect(w.blocks.length).toBeGreaterThan(0);
    expect(ef!.carrierId).toBe(foe.id);
    expect(tribeOf(ef!)).toBe(1);
    for (const b of crew) {
      expect(b.rideOn).toBe(foe.id);
      expect(tribeOf(b)).toBe(1);
      expect(b.crewId).toBeUndefined();
      expect(b.carrying).toBeNull();
    }
    expect(eRiders.every((b) => b.rideOn === foe.id)).toBe(true);
    expect(w.forts.filter((x) => x.carrierId === foe.id)).toHaveLength(1);
    const ev = w.events.find((e) => e.detail === 'defected')!;
    expect(ev.value).toBe(4);
    expect(ev.target).toBe(foe.name);
    const line = narrate(ev, w)!;
    expect(line).toContain(foe.name);
  });
  it('respects crewCap', () => {
    const { w, old, crew, foe } = scene({ enemyFort: true, riders: 4 });
    foe.grandfather = true;
    for (let i = 0; i < GRANDFATHER_CREW - 4; i++) { const b = builder(w, foe.x, foe.y, 1); b.rideOn = foe.id; } // 2 own riders + these: 2 seats left
    slay(w, old);
    expect(w.creatures.filter((c) => c.form === 'builder' && c.rideOn === foe.id)).toHaveLength(GRANDFATHER_CREW);
    expect(crew.filter((b) => b.rideOn === foe.id && tribeOf(b) === 1)).toHaveLength(2);
    expect(crew.filter((b) => b.rideOn == null && tribeOf(b) === 0)).toHaveLength(2);
  });
  it('ignores same-tribe titans and out-of-reach enemies', () => {
    const a = scene({ enemyFort: true, gap: 800 });
    slay(a.w, a.old);
    expect(a.crew.every((b) => b.rideOn == null && tribeOf(b) === 0)).toBe(true);
    expect(a.w.events.some((e) => e.detail === 'defected')).toBe(false);
    const b = scene({ enemyFort: false, gap: 800 });
    const kin = titan(b.w, 1000 + 2 * radiusOf(b.old.genome) + 100, 800, 0);
    fort(b.w, kin.x, kin.y, 20, 0, kin.id);
    slay(b.w, b.old);
    expect(b.crew.every((x) => x.rideOn == null)).toBe(true);
    expect(home(b.crew)).toHaveLength(4);
    expect(b.w.events.some((e) => e.detail === 'defected')).toBe(false);
  });
  it('a free enemy titan is preferred and takes the fort and riders', () => {
    const { w, old, f, crew, foe } = scene({ enemyFort: true, gap: 300 });
    const free = titan(w, 1000 + 2 * radiusOf(old.genome) + 150, 900, 1);
    slay(w, old);
    expect(f.carrierId).toBe(free.id);
    expect(tribeOf(f)).toBe(1);
    expect(crew.every((b) => b.rideOn === free.id && tribeOf(b) === 1)).toBe(true);
    expect(foe.id).not.toBe(free.id);
  });
  it('is deterministic and survives a save round trip', () => {
    const run1 = () => { const s = scene({ enemyFort: true }); slay(s.w, s.old); for (let i = 0; i < 30; i++) stepWorld(s.w); return s.w; };
    const a = run1(), b = run1();
    expect(serialize(a)).toBe(serialize(b));
    const back = deserialize(serialize(a));
    expect(serialize(deserialize(serialize(back)))).toBe(serialize(back)); // stable after one trip
    const ride = (w: World) => w.creatures.filter((c) => c.form === 'builder').map((c) => [c.id, c.rideOn, tribeOf(c)]);
    expect(ride(back)).toEqual(ride(a));
    expect(back.forts.map((f) => [f.id, f.carrierId, tribeOf(f)])).toEqual(a.forts.map((f) => [f.id, f.carrierId, tribeOf(f)]));
  });
});
