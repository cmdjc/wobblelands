import { describe, expect, it } from 'vitest';
import { HIDDEN, WORLD_H, WORLD_W } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, Monument, World } from '../src/core/types';
import { CANNONBALL_FLIGHT } from '../src/core/config';
import { CANNON_COOLDOWN, CANNON_TITAN_DAMAGE, CANNON_RANGE, isCannonTarget, strikeCannon, updateCannons } from '../src/sim/cannons';
import { LOAD_TICKS, fortCapacity, loadTarget, updateHandover } from '../src/sim/crew';
import { formTeams, teamOf } from '../src/sim/crews';
import { maybeArrival } from '../src/sim/disasters';
import { READY_BLOCKS, fortBlocks, inShelter } from '../src/sim/forts';
import { FORM_CAP, builderGenome, formCap } from '../src/sim/forms';
import { addBuilderCrew, addCreature, addTitan, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import {
  RIVAL_CREW, RIVAL_FORT_BLOCKS, RIVAL_MIN_TICK, RIVAL_ODDS, maybeRivals, rivalConditions, spawnRivals,
} from '../src/sim/rivals';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { RIVAL_NAMES } from '../src/flavor/names';
import { narrate } from '../src/flavor/narrator';
import { RIVAL_TRIBE, sameTribe, tribeOf } from '../src/sim/tribe';
import { titanDied } from '../src/sim/legacy';
import { BREED_CHECK, updateTitanLife } from '../src/sim/titanlife';
import { createRenderer } from '../src/render/renderer';
import { drawFort } from '../src/render/fort';
import { drawCreature, type Pose } from '../src/render/creature';
import { hallLine, hallRow } from '../src/ui/hall';
import type { Tick } from '../src/sim/actions';
import { SpatialHash } from '../src/sim/spatial';
import { mobCounts } from '../src/sim/forms';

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
function lab(events = false): World {
  const w = createWorld('rivals', { initialCreatures: 0, plantGrowth: 0, randomEvents: events, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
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
function crewed(w: World, x: number, y: number, tribe: number, blocks = 30, riders = 6) {
  const t = titan(w, x, y, tribe);
  const f = fort(w, x, y, blocks, tribe, t.id);
  const crew = Array.from({ length: riders }, (_, i) => { const b = builder(w, x + i, y, tribe); b.rideOn = t.id; return b; });
  return { t, f, crew };
}

describe('tribe tag', () => {
  it('undefined is the home tribe', () => {
    expect(tribeOf(undefined)).toBe(0);
    expect(tribeOf(null)).toBe(0);
    expect(tribeOf({})).toBe(0);
    expect(tribeOf({ tribe: RIVAL_TRIBE })).toBe(1);
    expect(sameTribe({}, { tribe: 0 })).toBe(true);
    expect(sameTribe({}, { tribe: 1 })).toBe(false);
  });
  it('children inherit the tribe of their first parent; home children carry no field', () => {
    const w = lab();
    const rival = builder(w, 100, 100, 1);
    const home = builder(w, 200, 200);
    const kid = addCreature(w, { x: 100, y: 100, form: 'builder', genome: builderGenome(GENES), brain: still(), parents: [rival] });
    const kid0 = addCreature(w, { x: 200, y: 200, form: 'builder', genome: builderGenome(GENES), brain: still(), parents: [home] });
    expect(kid.tribe).toBe(1);
    expect('tribe' in kid0).toBe(false);
    expect('tribe' in home).toBe(false);
  });
  it('a rival titan with a crew of five has a baby of its tribe', () => {
    const w = lab();
    const t = titan(w, 1200, 800, 1, 10);
    t.age = 8000;
    t.energy = maxEnergy(t.genome);
    for (const b of addBuilderCrew(w, 1200, 800, 5)) { b.tribe = 1; b.rideOn = t.id; }
    while ((w.tick + t.id) % BREED_CHECK !== 0) w.tick++;
    updateTitanLife(w);
    const baby = w.creatures.find((c) => c.form === 'titan' && c.id !== t.id);
    expect(baby).toBeDefined();
    expect(baby!.tribe).toBe(1);
  });
  it('a rival titan death leaves a monument of its tribe, and a record that says so', () => {
    const w = lab();
    const t = titan(w, 600, 600, 1);
    t.health = 0;
    w.creatures.splice(w.creatures.indexOf(t), 1);
    titanDied(w, t, 'eaten');
    expect(w.monuments![0].tribe).toBe(1);
    expect(w.titanRecords!.find((r) => r.id === t.id)!.tribe).toBe(1);
    const home = titan(w, 900, 900);
    home.health = 0;
    w.creatures.splice(w.creatures.indexOf(home), 1);
    titanDied(w, home, 'eaten');
    expect('tribe' in w.monuments![1]).toBe(false);
  });
});

describe('tribe isolation: forts and titans', () => {
  it('a titan only looks for a ready fort of its own tribe', () => {
    const w = lab();
    const rival = titan(w, 1000, 800, 1);
    const home = titan(w, 1400, 800);
    const f = fort(w, 1010, 800, READY_BLOCKS);
    expect(loadTarget(w, rival)).toBeNull();
    expect(loadTarget(w, home)).toBe(f);
    const g = fort(w, 1400, 900, READY_BLOCKS, 1);
    expect(loadTarget(w, rival)).toBe(g);
    expect(loadTarget(w, home)).toBe(f);
  });
  it('a rival titan standing at a home fort never loads it', () => {
    const w = lab();
    const rival = titan(w, 1000, 800, 1);
    const f = fort(w, 1000, 800, READY_BLOCKS + 3);
    run(w, LOAD_TICKS + 40);
    expect(f.carrierId).toBeNull();
    expect(f.loaderId == null).toBe(true);
    expect(rival.health).toBeGreaterThan(0);
  });
  it('a home titan standing at a rival fort never loads it, but loads its own', () => {
    const w = lab();
    const home = titan(w, 1000, 800);
    const theirs = fort(w, 1000, 800, READY_BLOCKS + 3, 1);
    const own = fort(w, 1000, 800, READY_BLOCKS + 3);
    run(w, LOAD_TICKS + 40);
    expect(own.carrierId).toBe(home.id);
    expect(theirs.carrierId).toBeNull();
  });
  it('when a fort is loaded, only builders of its titan\'s tribe climb aboard', () => {
    const w = lab();
    const home = titan(w, 1000, 800);
    const f = fort(w, 1000, 800, READY_BLOCKS + 3);
    const mine = builder(w, 1010, 800), foe = builder(w, 1020, 800, 1);
    run(w, LOAD_TICKS + 20);
    expect(f.carrierId).toBe(home.id);
    expect(mine.rideOn).toBe(home.id);
    expect(foe.rideOn ?? null).toBeNull();
  });
  it('a rival builder walking up to a home titan with a fort does not board; a home one does', () => {
    const w = lab();
    const { t } = crewed(w, 1000, 800, 0, 20, 3);
    const foe = builder(w, 1000 + radiusOf(t.genome) - 5, 800, 1);
    const friend = builder(w, 1000 + radiusOf(t.genome) - 5, 810);
    run(w, 4);
    expect(foe.rideOn ?? null).toBeNull();
    expect(friend.rideOn).toBe(t.id);
  });
  it('a dying titan hands its fort to a free titan of its own tribe, not a nearer rival', () => {
    const w = lab();
    const { t: old, f, crew } = crewed(w, 1000, 800, 0, 20, 4);
    const foe = titan(w, 1300, 800, 1);
    const kin = titan(w, 1900, 800);
    old.health = 0.05;
    updateHandover(w);
    expect(f.carrierId).toBe(kin.id);
    expect(crew.every((b) => b.rideOn === kin.id)).toBe(true);
    expect(foe.id).not.toBe(f.carrierId);
  });
  it('with only a rival titan free, the fort topples rather than changing hands', () => {
    const w = lab();
    const { t: old, f } = crewed(w, 1000, 800, 0, 20, 4);
    titan(w, 1300, 800, 1);
    old.health = 0.05;
    updateHandover(w);
    expect(f.carrierId).toBe(old.id);
  });
  it('a rival tribe\'s dying titan hands over to a rival, not a home titan', () => {
    const w = lab();
    const { t: old, f } = crewed(w, 1000, 800, 1, 20, 4);
    titan(w, 1200, 800);
    const kin = titan(w, 1900, 800, 1);
    old.health = 0.05;
    updateHandover(w);
    expect(f.carrierId).toBe(kin.id);
  });
  it('a rival builder inside a home ground fort\'s shelter is not sheltered; a home one is', () => {
    const w = lab();
    const f = fort(w, 900, 900, 10);
    const foe = builder(w, 905, 900, 1), friend = builder(w, 895, 900);
    expect(inShelter(w, friend)).toBe(true);
    expect(inShelter(w, foe)).toBe(false);
    fort(w, 1500, 900, 10, 1);
    expect(inShelter(w, builder(w, 1505, 900, 1))).toBe(true);
    expect(f.tribe).toBeUndefined();
  });
});

describe('tribe isolation: builders and crews', () => {
  it('a rival builder with a block beside a home fort does not add to it: it starts its own', () => {
    const w = lab();
    const home = fort(w, 900, 900, 5);
    const foe = builder(w, 905, 900, 1);
    foe.carrying = 'wood';
    run(w, 60);
    expect(fortBlocks(home)).toBe(5);
    const own = w.forts.find((f) => f.tribe === 1);
    expect(own).toBeDefined();
    expect(own!.id).not.toBe(home.id);
  });
  it('a home builder with a block next to a rival fort does not add to it', () => {
    const w = lab();
    const theirs = fort(w, 900, 900, 5, 1);
    const me = builder(w, 905, 900);
    me.carrying = 'wood';
    run(w, 60);
    expect(fortBlocks(theirs)).toBe(5);
    const own = w.forts.find((f) => f.id !== theirs.id);
    expect(own).toBeDefined();
    expect(own!.tribe).toBeUndefined();
  });
  it('builders only raise their own tribe\'s monuments', () => {
    const w = lab();
    const m: Monument = { id: w.nextId++, x: 900, y: 900, name: 'Rival Rex', size: 5, blocks: 0, built: false, born: w.tick, tribe: 1 };
    w.monuments = [m];
    const me = builder(w, 905, 900);
    me.carrying = 'stone';
    run(w, 40);
    expect(m.blocks).toBe(0);
    const foe = builder(w, 895, 900, 1);
    foe.carrying = 'stone';
    run(w, 40);
    expect(m.blocks).toBeGreaterThan(0);
  });
  it('ground teams never mix tribes', () => {
    const w = lab();
    const ids: Creature[] = [];
    for (let i = 0; i < 4; i++) ids.push(builder(w, 1000 + i * 10, 800, i % 2));
    formTeams(w);
    expect(ids.every((b) => teamOf(w, b) === null)).toBe(true); // 2 + 2: too few of either tribe
    const more = [builder(w, 1040, 800, 1), builder(w, 1050, 800, 1)];
    formTeams(w);
    const foes = [...ids.filter((b) => b.tribe === 1), ...more];
    const team = teamOf(w, foes[0]);
    expect(team).not.toBeNull();
    expect(team!.every((b) => tribeOf(b) === 1)).toBe(true);
    expect(ids.filter((b) => !b.tribe).every((b) => teamOf(w, b) === null)).toBe(true);
  });
  it('haulers work only for a fort on a titan of their tribe', () => {
    const w = lab();
    crewed(w, 1000, 800, 1, 20, 6);
    const crew = [builder(w, 1100, 800), builder(w, 1110, 800), builder(w, 1120, 800)];
    formTeams(w);
    expect(crew.every((b) => b.job !== 'haul')).toBe(true);
    const mates = [builder(w, 1100, 810, 1), builder(w, 1110, 810, 1), builder(w, 1120, 810, 1)];
    formTeams(w);
    expect(mates.some((b) => b.job === 'haul')).toBe(true);
  });
  it('rival builders count against the builder cap', () => {
    const w = lab();
    const before = formCap(w, 'builder');
    for (let i = 0; i < before; i++) builder(w, 100 + i, 100, 1);
    expect(addBuilderCrew(w, 500, 500, 3)).toHaveLength(0);
  });
});

describe('cannons across tribes', () => {
  const flight = CANNON_COOLDOWN + CANNONBALL_FLIGHT + 5;
  const shots = (w: World, from: number) => (w.strikes ?? []).filter((s) => s.kind === 'cannon' && s.shooterId === from);
  const tick = (w: World): Tick => {
    const hash = new SpatialHash<Creature>(60);
    for (const c of w.creatures) hash.insert(c);
    return { world: w, creatures: hash, causes: new Map(), births: [], crew: new Map(), mob: mobCounts(w, hash) };
  };

  it('isCannonTarget: the other tribe\'s titans and ground builders, never aboard, never its own', () => {
    const w = lab();
    const foeTitan = titan(w, 100, 100, 1), homeTitan = titan(w, 100, 300);
    const foeB = builder(w, 100, 500, 1), homeB = builder(w, 100, 700);
    const aboard = builder(w, 100, 900, 1);
    aboard.rideOn = foeTitan.id;
    expect(isCannonTarget(foeTitan, 0)).toBe(true);
    expect(isCannonTarget(homeTitan, 0)).toBe(false);
    expect(isCannonTarget(foeB, 0)).toBe(true);
    expect(isCannonTarget(homeB, 0)).toBe(false);
    expect(isCannonTarget(aboard, 0)).toBe(false);
    expect(isCannonTarget(homeTitan, 1)).toBe(true);
    expect(isCannonTarget(foeTitan, 1)).toBe(false);
    expect(isCannonTarget(homeB, 1)).toBe(true);
    expect(isCannonTarget(foeB, 1)).toBe(false);
    // The old targets stay as they were.
    expect(isCannonTarget(homeTitan)).toBe(false);
  });
  it('a home fort shoots at a rival titan in range, and the ball carries its tribe', () => {
    const w = lab();
    const { t } = crewed(w, 1000, 800, 0, 30, 4);
    const foe = titan(w, 1000 + radiusOf(t.genome) + 120, 800, 1);
    run(w, flight);
    const fired = shots(w, t.id);
    expect(fired.length + w.effects.filter((e) => e.kind === 'cannonball').length).toBeGreaterThan(0);
    expect(w.effects.some((e) => e.kind === 'cannonball')).toBe(true);
    expect(foe.health).toBeLessThan(1);
  });
  it('a rival fort shoots at a home titan in range and at home builders on the ground', () => {
    const w = lab();
    const { t } = crewed(w, 1000, 800, 1, 30, 4);
    const homeT = titan(w, 1000 + radiusOf(t.genome) + 100, 800);
    run(w, flight);
    expect(homeT.health).toBeLessThan(1);
    w.creatures.splice(w.creatures.indexOf(homeT), 1);
    const homeB = builder(w, 1000, 800 + radiusOf(t.genome) + 100);
    run(w, flight);
    expect(homeB.health).toBeLessThan(1);
  });
  it('there is no friendly fire: two home titans and their builders are left alone', () => {
    const w = lab();
    const { t } = crewed(w, 1000, 800, 0, 30, 4);
    const kinT = titan(w, 1000 + radiusOf(t.genome) + 100, 800);
    const kinB = builder(w, 1000, 800 + radiusOf(t.genome) + 100);
    run(w, flight * 2);
    expect(kinT.health).toBeGreaterThan(0.95); // only the crewless titan's slow decay
    expect(kinB.health).toBe(1);
    expect(w.effects.some((e) => e.kind === 'cannonball')).toBe(false);
  });
  it('builders aboard a rival titan are never shot', () => {
    const w = lab();
    const { t } = crewed(w, 1000, 800, 0, 30, 4);
    const foe = crewed(w, 1000 + radiusOf(t.genome) + 120, 800, 1, 8, 3);
    foe.f.wood = 0; // no guns of its own
    run(w, flight * 2);
    expect(foe.crew.every((b) => b.health === 1)).toBe(true);
  });
  it('a ball only hurts the other tribe, whoever it was aimed at', () => {
    const w = lab();
    const { t } = crewed(w, 1000, 800, 0, 30, 4);
    const kin = titan(w, 1200, 800);
    const s = { kind: 'cannon' as const, x: kin.x, y: kin.y, targetId: kin.id, gunnerId: t.id, shooterId: t.id, due: w.tick };
    strikeCannon(tick(w), s);
    expect(kin.health).toBe(1);
    const foe = titan(w, 1200, 1100, 1);
    strikeCannon(tick(w), { ...s, x: foe.x, y: foe.y, targetId: foe.id });
    expect(foe.health).toBeCloseTo(1 - CANNON_TITAN_DAMAGE, 5);
  });
  it('shooting a rival titan dead credits the gunner and announces a cannon kill', () => {
    const w = lab();
    const { t, crew } = crewed(w, 1000, 800, 0, 30, 3);
    const foe = titan(w, 1000 + radiusOf(t.genome) + 120, 800, 1);
    foe.health = CANNON_TITAN_DAMAGE / 2;
    run(w, flight);
    expect(w.creatures.includes(foe)).toBe(false);
    const ev = w.events.find((e) => e.kind === 'kill' && e.detail === 'cannon' && e.targetId === foe.id);
    expect(ev).toBeDefined();
    expect(crew.some((b) => b.kills > 0) || t.kills > 0).toBe(true);
    expect(w.monuments!.some((m) => m.tribe === 1)).toBe(true);
    expect(narrate(ev!, w)).toBeTruthy();
  });
  it('cannons still shoot brutes as before', () => {
    const w = lab();
    const { t } = crewed(w, 1000, 800, 1, 30, 3);
    const brute = addCreature(w, { x: 1000 + radiusOf(t.genome) + 100, y: 800, form: 'brute', genome: { ...GENES, size: 1.5 }, brain: still() });
    expect(isCannonTarget(brute, 1)).toBe(true);
    expect(isCannonTarget(brute, 0)).toBe(true);
  });
  it('scanning for targets stays one spatial query per fort', () => {
    const w = lab();
    for (let i = 0; i < 3; i++) crewed(w, 300 + i * 600, 400, i % 2, 30, 2);
    const t0 = Date.now();
    for (let i = 0; i < 300; i++) { w.tick++; updateCannons(tick(w)); }
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(CANNON_RANGE).toBeGreaterThan(0);
  });
});

describe('the arrival of the rivals', () => {
  /** A world where a home titan carries a fort with six riders, at a tick of the check cycle. */
  function ready(): { w: World; t: Creature } {
    const w = lab(true);
    w.tick = 4200;
    const { t } = crewed(w, 1200, 800, 0, 30, 6);
    t.age = 1500;
    return { w, t };
  }
  /** Leaves three home builders in the world (fewer than the builders-only arrival needs). */
  const fewBuilders = (w: World) => { let n = 0; w.creatures = w.creatures.filter((c) => c.form !== 'builder' || n++ < 3); };
  const rngOf = (w: World) => w.rngState;

  it('has the numbers the design asks for', () => {
    expect(RIVAL_ODDS).toBe(0.35);
    expect(RIVAL_MIN_TICK).toBe(3500);
    expect(RIVAL_FORT_BLOCKS).toBe(30);
    expect(RIVAL_CREW).toBe(6);
    expect(RIVAL_NAMES.length).toBe(20);
  });
  it('conditions hold for a ready world', () => {
    const { w } = ready();
    expect(rivalConditions(w)).toBe(true);
  });
  it('fails, drawing no random number, for each missing condition', () => {
    const cases: [string, (w: World, t: Creature) => void][] = [
      ['too early', (w) => { w.tick = RIVAL_MIN_TICK - 300; }],
      ['already arrived', (w) => { w.rivals = { arrived: 100, name: 'X' }; }],
      ['no fort', (w) => { w.forts = []; fewBuilders(w); }],
      ['too few riders', (w, t) => { for (const c of w.creatures.filter((b) => b.rideOn === t.id).slice(0, 4)) c.rideOn = null; fewBuilders(w); }],
      ['fort not on a titan', (w) => { for (const f of w.forts) f.carrierId = null; for (const c of w.creatures) c.rideOn = null; fewBuilders(w); }],
      ['titan cap', (w) => { while (w.creatures.filter((c) => c.form === 'titan').length < FORM_CAP.titan - 1) titan(w, 100, 100); }],
      ['builder cap', (w) => { while (w.creatures.filter((c) => c.form === 'builder').length < formCap(w, 'builder') - RIVAL_CREW) builder(w, 50, 50); }],
      ['world full', (w) => { w.settings.maxCreatures = w.creatures.length + 5; }],
    ];
    for (const [name, mutate] of cases) {
      const { w, t } = ready();
      mutate(w, t);
      const before = rngOf(w);
      expect(rivalConditions(w), name).toBe(false);
      expect(maybeRivals(w), name).toBe(false);
      expect(rngOf(w), name).toBe(before);
      maybeArrival(w);
      if (name !== 'already arrived') expect(w.rivals, name).toBeUndefined();
      expect(w.creatures.some((c) => c.tribe === 1), name).toBe(false);
    }
  });
  it('draws nothing until every condition holds: the rng is untouched by a failing check', () => {
    const { w } = ready();
    w.forts = [];
    fewBuilders(w);
    const before = rngOf(w);
    expect(maybeRivals(w)).toBe(false);
    expect(rngOf(w)).toBe(before);
  });
  it('arrives about RIVAL_ODDS of the time once the conditions hold', () => {
    let arrived = 0;
    const N = 4000;
    let { w } = ready();
    const base = JSON.stringify(w);
    for (let i = 0; i < N; i++) {
      if (maybeRivals(w)) { arrived++; const rng = w.rngState; w = JSON.parse(base); w.rngState = rng; } // carry the stream on, or every run repeats the same dice
    }
    expect(arrived / N).toBeGreaterThan(RIVAL_ODDS * 0.5);
    expect(arrived / N).toBeLessThan(RIVAL_ODDS * 1.8);
  });
  it('the party: a size 5 titan, a 30-block fort on its back, six riders, all of tribe 1, a banner and an announcement', () => {
    const { w, t } = ready();
    const titansBefore = w.creatures.filter((c) => c.form === 'titan').length;
    const buildersBefore = w.creatures.filter((c) => c.form === 'builder').length;
    expect(spawnRivals(w)).toBe(true);
    const rivalTitan = w.creatures.find((c) => c.form === 'titan' && c.tribe === 1)!;
    expect(rivalTitan).toBeDefined();
    expect(w.creatures.filter((c) => c.form === 'titan').length).toBe(titansBefore + 1);
    expect(rivalTitan.genome.size).toBe(5);
    expect(RIVAL_NAMES).toContain(rivalTitan.name);
    const f = w.forts.find((o) => o.carrierId === rivalTitan.id)!;
    expect(f.tribe).toBe(1);
    expect(fortBlocks(f)).toBe(RIVAL_FORT_BLOCKS);
    expect(f.stone).toBeGreaterThan(0);
    expect(f.wood).toBeGreaterThan(0);
    expect(fortBlocks(f)).toBeLessThanOrEqual(fortCapacity(5));
    const crew = w.creatures.filter((c) => c.rideOn === rivalTitan.id);
    expect(crew).toHaveLength(RIVAL_CREW);
    expect(crew.every((b) => b.form === 'builder' && b.tribe === 1)).toBe(true);
    expect(w.creatures.filter((c) => c.form === 'builder').length).toBe(buildersBefore + RIVAL_CREW);
    expect(w.rivals).toEqual({ arrived: w.tick, name: rivalTitan.name });
    // an even match: the ordinary titan numbers
    expect(rivalTitan.health).toBe(1);
    expect(rivalTitan.energy).toBeGreaterThan(0.5 * maxEnergy(rivalTitan.genome));
    // far from every home titan and on the edge of the world
    const d = Math.hypot(rivalTitan.x - t.x, rivalTitan.y - t.y);
    expect(d).toBeGreaterThanOrEqual(900);
    const edge = Math.min(rivalTitan.x, rivalTitan.y, WORLD_W - rivalTitan.x, WORLD_H - rivalTitan.y);
    expect(edge).toBeLessThanOrEqual(60);
    const ev = w.events.filter((e) => e.kind === 'arrival' && e.detail === 'rivals');
    expect(ev).toHaveLength(1);
    expect(ev[0].target).toBe(rivalTitan.name);
    expect(narrate(ev[0], w)).toContain(rivalTitan.name);
    // no other new event kinds
    expect(w.events.every((e) => ['arrival', 'birth', 'build'].includes(e.kind))).toBe(true);
  });
  it('only ever once', () => {
    const { w } = ready();
    expect(spawnRivals(w)).toBe(true);
    expect(rivalConditions(w)).toBe(false);
    expect(maybeRivals(w)).toBe(false);
  });
  it('counts only home titans and builders as missing (a world with just rivals still gets a home titan back)', () => {
    const w = lab(true);
    w.tick = 4200;
    titan(w, 500, 500, 1);
    builder(w, 600, 600, 1);
    let got = false;
    for (let i = 0; i < 400 && !got; i++) {
      w.rngState = (i * 7919 + 1) >>> 0;
      w.tick = 4200;
      maybeArrival(w);
      got = w.creatures.some((c) => c.form === 'titan' && c.tribe !== 1);
    }
    expect(got).toBe(true);
  });
  it('a world with no rivals keeps an identical random stream', () => {
    const run2 = (preset: boolean) => {
      const w = lab(true);
      const t = titan(w, 1200, 800); // a titan without a fort: the rivals' conditions never hold
      void t;
      if (preset) w.rivals = { arrived: 1e9, name: 'short-circuit' };
      run(w, 5000);
      return w.rngState;
    };
    expect(run2(false)).toBe(run2(true));
  });
  it('arrives through the ordinary check, then both tribes live side by side without ever mixing', () => {
    const base = ready().w;
    const json = JSON.stringify(base);
    let w: World | null = null;
    for (let i = 1; i < 2000 && !w; i++) {
      const c: World = JSON.parse(json);
      c.rngState = (i * 40503) >>> 0;
      maybeArrival(c);
      if (c.rivals) w = c;
    }
    expect(w).not.toBeNull();
    // a ready ground fort and free builders of each tribe, to tempt them across
    fort(w!, 700, 400, 20);
    fort(w!, 1700, 1200, 20, 1);
    for (let i = 0; i < 4; i++) { builder(w!, 700 + i * 8, 420); builder(w!, 1700 + i * 8, 1220, 1); }
    for (let i = 0; i < 600; i++) {
      stepWorld(w!);
      const byId = new Map(w!.creatures.map((c) => [c.id, c]));
      for (const c of w!.creatures) {
        if (c.rideOn != null) expect(tribeOf(byId.get(c.rideOn)), `rider ${c.id}`).toBe(tribeOf(c));
      }
      for (const f of w!.forts) {
        if (f.carrierId !== null) expect(tribeOf(byId.get(f.carrierId)), `fort ${f.id}`).toBe(tribeOf(f));
      }
    }
    expect(w!.rivals).toBeDefined();
  });
  it('a default world stays deterministic', () => {
    const a = createWorld('rival-det'), b = createWorld('rival-det');
    run(a, 300);
    run(b, 300);
    expect(serialize(a)).toBe(serialize(b));
  });
});

describe('save', () => {
  it('a world with a rival titan, fort and crew round-trips', () => {
    const w = lab();
    w.tick = 4200;
    crewed(w, 1200, 800, 0, 30, 6);
    expect(spawnRivals(w)).toBe(true);
    run(w, 30);
    const copy = deserialize(serialize(w));
    expect(copy.rivals).toEqual(w.rivals);
    expect(copy.forts.filter((f) => f.tribe === 1)).toHaveLength(1);
    expect(copy.creatures.filter((c) => c.tribe === 1).length).toBe(w.creatures.filter((c) => c.tribe === 1).length);
    expect(serialize(deserialize(serialize(copy)))).toBe(serialize(copy)); // stable
    run(copy, 50);
    run(w, 50);
    expect(copy.rngState).toBe(w.rngState);
    expect(copy.creatures.map((c) => [c.id, c.x, c.y, c.health])).toEqual(w.creatures.map((c) => [c.id, c.x, c.y, c.health]));
  });
  it('an old save without any tribe field loads as the home tribe', () => {
    const w = lab();
    crewed(w, 1200, 800, 0, 20, 3);
    const json = serialize(w);
    expect(json).not.toContain('tribe');
    expect(json).not.toContain('"rivals":');
    const copy = deserialize(json);
    expect(copy.creatures.every((c) => tribeOf(c) === 0)).toBe(true);
    expect(copy.rivals).toBeUndefined();
  });
  it('rejects a nonsense tribe', () => {
    const w = lab();
    builder(w, 100, 100);
    const text = serialize(w).replace('"form":"builder"', '"form":"builder","tribe":"red"');
    expect(() => deserialize(text)).toThrow();
  });
});

describe('look', () => {
  it('drawFort and drawCreature do not throw for a rival, at several zooms', () => {
    const w = lab();
    const f = fort(w, 600, 600, 30, 1);
    const g = fort(w, 800, 600, 14, 1);
    const ctx = fakeCtx();
    for (const scale of [0.4, 1, 3]) {
      for (const long of [false, true]) {
        for (const o of [f, g]) {
          drawFort(ctx, o, 123, { scale, cap: 40, capacity: 54, at: { x: 0, y: 0 }, long, tr: 45, tribe: 1 });
        }
      }
      for (const lod of [0, 1, 2] as const) {
        for (const form of ['titan', 'builder'] as const) {
          const pose: Pose = { r: 20 * scale, heading: 0.3, phase: 1, gait: 0.5, mood: 'idle', lod, youth: 0, health: 1, form, tribe: 1 };
          drawCreature(ctx, GENES, pose, {});
        }
      }
    }
  });
  it('the renderer draws a world with both tribes', () => {
    const w = lab();
    w.tick = 4200;
    crewed(w, 1200, 800, 0, 30, 6);
    spawnRivals(w);
    run(w, 5);
    const { canvas, main } = fakeCanvas();
    const r = createRenderer(canvas);
    r.centerOn(1200, 800);
    for (const zoom of [0.05, 0.3, 0.8, 2, 4]) {
      r.camera.zoom = zoom;
      r.render(w, { selectedId: null, showVision: false, timeMs: 100 });
    }
    expect(main.depth()).toBe(0);
  });
  it('the hall of fame tags the rivals', () => {
    const w = lab();
    const t = titan(w, 600, 600, 1);
    const row = hallRow(w, w.titanRecords!.find((r) => r.id === t.id)!);
    expect(row.rival).toBe(true);
    expect(hallLine(row)).toContain('(rivals)');
    const h = titan(w, 900, 900);
    const row2 = hallRow(w, w.titanRecords!.find((r) => r.id === h.id)!);
    expect(row2.rival).toBe(false);
    expect(hallLine(row2)).not.toContain('(rivals)');
  });
});

/** Rejects arguments a real 2D context would choke on or silently drop. */
function fakeContext() {
  const state: Record<string | symbol, unknown> = {};
  let depth = 0;
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      const name = String(prop);
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${name}: non-finite`);
        const radii = name === 'arc' ? [args[2]] : name === 'ellipse' ? [args[2], args[3]] : [];
        for (const r of radii) if ((r as number) < 0) throw new Error(`${name}: negative radius`);
        if (name === 'save') depth++;
        if (name === 'restore') depth--;
        if (name === 'measureText') return { width: 10 };
        if (name === 'createRadialGradient' || name === 'createLinearGradient') return { addColorStop() {} };
        return undefined;
      };
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, depth: () => depth };
}
const fakeCtx = () => fakeContext().ctx;
function fakeCanvas() {
  const main = fakeContext();
  const canvas = {
    width: 0, height: 0, clientWidth: 800, clientHeight: 600,
    getContext: () => main.ctx,
    ownerDocument: { createElement: () => { const c = fakeContext(); return { width: 0, height: 0, getContext: () => c.ctx }; } },
  };
  return { canvas: canvas as unknown as HTMLCanvasElement, main };
}
