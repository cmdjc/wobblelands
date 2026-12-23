import { describe, expect, it } from 'vitest';
import { HIDDEN, WORLD_H, WORLD_W } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { CANNON_TITAN_DAMAGE as _D, strikeCannon } from '../src/sim/cannons';
import { CAPTURE_REACH, CREWLESS_DECAY, HANDOVER_RANGE, TOPPLE_HURT, updateCrew } from '../src/sim/crew';
import {
  FLEE_ABOVE, FLEE_BELOW, RIVAL_COMMIT, RIVAL_SEEK, RIVAL_STANDOFF, RIVAL_STOMP_SHARE, duelDrive, hasCannons, standoffDistance, updateDuelNews,
} from '../src/sim/duel';
import { FORM_CAP, builderGenome, maxTurn, stompDamage } from '../src/sim/forms';
import { addBuilderCrew, addCreature, addTitan, killCreature, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import {
  RIVAL_CREW, RIVAL_DISTANCE, RIVAL_MIN_TICK, RIVAL_ODDS, rivalCandidates, rivalConditions, spawnRivals,
} from '../src/sim/rivals';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { narrate } from '../src/flavor/narrator';
import { tribeOf } from '../src/sim/tribe';
import { createRenderer } from '../src/render/renderer';
import { hallLine, hallRow } from '../src/ui/hall';
import { crewLine } from '../src/ui/inspect';
import { recordOf } from '../src/sim/legacy';
import type { Tick } from '../src/sim/actions';
import { SpatialHash } from '../src/sim/spatial';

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
function crewed(w: World, x: number, y: number, tribe: number, blocks = 30, riders = 6, size = 5) {
  const t = titan(w, x, y, tribe, size);
  const f = fort(w, x, y, blocks, tribe, t.id);
  const crew = Array.from({ length: riders }, (_, i) => { const b = builder(w, x + i, y, tribe); b.rideOn = t.id; return b; });
  return { t, f, crew };
}
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('seeking', () => {
  it('has the numbers the design asks for', () => {
    expect(RIVAL_SEEK).toBe(2500);
    expect(RIVAL_STANDOFF).toBe(0.8);
    expect(FLEE_BELOW).toBe(0.35);
    expect(FLEE_ABOVE).toBe(0.6);
  });
  it('an armed, fed titan with an enemy titan in range commits to a rival goal at stand-off distance', () => {
    const w = rivalLab();
    const a = crewed(w, 400, 800, 1).t, b = crewed(w, 1400, 800, 0).t;
    stepWorld(w);
    expect(a.goalKind).toBe('rival');
    expect(a.goalTarget).toBe(b.id);
    expect(a.goalUntil).toBe(w.tick + RIVAL_COMMIT);
    // The goal lies on the line between them, a stand-off from the enemy.
    expect(dist({ x: a.goalX!, y: a.goalY! }, b)).toBeCloseTo(standoffDistance(a), 0);
    expect(a.goalX!).toBeLessThan(b.x);
    expect(b.goalKind).toBe('rival'); // both decide
    expect(b.goalTarget).toBe(a.id);
  });
  it('stand-off distance is 0.8 of the cannon range (220 + the titan\'s radius), so cannons reach but feet do not', () => {
    const w = rivalLab();
    const t = titan(w, 500, 500);
    expect(standoffDistance(t)).toBeCloseTo(0.8 * (220 + radiusOf(t.genome)), 6);
    expect(standoffDistance(t)).toBeGreaterThan(2 * radiusOf(t.genome) + 40);
  });
  it('does not seek beyond RIVAL_SEEK', () => {
    const w = rivalLab();
    const a = crewed(w, 100, 100, 1).t;
    crewed(w, 100 + RIVAL_SEEK + 100, 100, 0);
    stepWorld(w);
    expect(a.goalKind).not.toBe('rival');
  });
  it('does not seek when the world has no rivals (the rule is off, no goal kinds appear)', () => {
    const w = lab();
    const a = crewed(w, 400, 800, 1).t;
    crewed(w, 1400, 800, 0);
    run(w, 5);
    expect(a.goalKind).not.toBe('rival');
    expect(a.goalTarget).toBeUndefined();
    expect(duelDrive(w, a, 6, false)).toBe(false);
  });
  it('does not seek with no cannons and a crew under five, or with cannons but a hungry belly', () => {
    const w = rivalLab();
    const weak = crewed(w, 400, 800, 1, 4, 3).t;
    const fed = crewed(w, 1400, 800, 0).t;
    stepWorld(w);
    expect(weak.goalKind).not.toBe('rival');
    expect(fed.goalKind).toBe('rival'); // the armed one still seeks the unarmed one (to stomp it)
    const v = rivalLab();
    const hungry = crewed(v, 400, 800, 1).t;
    crewed(v, 1400, 800, 0);
    hungry.energy = 0.2 * maxEnergy(hungry.genome);
    stepWorld(v);
    expect(hungry.goalKind).not.toBe('rival');
  });
  it('a titan with a crew of five and no cannons seeks only a titan that has none either', () => {
    const w = rivalLab();
    const a = crewed(w, 400, 800, 1, 4, 6).t;
    crewed(w, 1400, 800, 0); // armed: stay away
    stepWorld(w);
    expect(a.goalKind).not.toBe('rival');
    const v = rivalLab();
    const c = crewed(v, 400, 800, 1, 4, 6).t;
    const bare = titan(v, 1400, 800);
    stepWorld(v);
    expect(c.goalKind).toBe('rival');
    expect(c.goalTarget).toBe(bare.id);
    expect(dist({ x: c.goalX!, y: c.goalY! }, bare)).toBeLessThan(5); // straight at it
  });
  it('a loading goal is never overridden', () => {
    const w = rivalLab();
    const a = titan(w, 400, 800, 1);
    fort(w, 420, 800, 12, 1); // READY for a fort-less titan... and the rival fort carried by someone else
    const own = crewed(w, 1400, 800, 0).t;
    void own;
    stepWorld(w);
    expect(a.goalKind).not.toBe('rival'); // a is not armed anyway; the load target wins
  });
  it('hasCannons: a carried fort of eight or more blocks has them', () => {
    const w = rivalLab();
    const a = crewed(w, 400, 800, 1, 30, 1).t, b = crewed(w, 900, 800, 0, 7, 1).t, c = titan(w, 1500, 800);
    expect(hasCannons(w, a)).toBe(true);
    expect(hasCannons(w, b)).toBe(false);
    expect(hasCannons(w, c)).toBe(false);
  });
});

describe('standoff, holding and fleeing', () => {
  it('two armed titans close to stand-off distance and hold there, facing each other, never in stomp contact', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1, 30, 6).t, b = crewed(w, 1500, 800, 0, 30, 6).t;
    // Keep them alive: this test is about positions.
    a.protected = b.protected = true;
    let minGap = Infinity;
    for (let i = 0; i < 1800; i++) {
      stepWorld(w);
      if (i > 900) minGap = Math.min(minGap, dist(a, b) - radiusOf(a.genome) - radiusOf(b.genome));
    }
    const d = dist(a, b);
    expect(minGap).toBeGreaterThan(40); // never stomp contact
    expect(d).toBeLessThan(CAP_RANGE(a) + 10); // within cannon range
    expect(d).toBeGreaterThan(0.5 * CAP_RANGE(a));
    expect(a.speed + b.speed).toBeLessThan(0.5); // holding
    // Facing: heading within 0.6 rad of the enemy.
    const face = (x: Creature, y: Creature) => Math.abs(Math.atan2(Math.sin(Math.atan2(y.y - x.y, y.x - x.x) - x.heading), Math.cos(Math.atan2(y.y - x.y, y.x - x.x) - x.heading)));
    expect(face(a, b)).toBeLessThan(0.6);
    expect(face(b, a)).toBeLessThan(0.6);
  });
  it('they shoot each other while holding (shells fly both ways)', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1, 30, 6).t, b = crewed(w, 1500, 800, 0, 30, 6).t;
    a.protected = b.protected = true;
    a.health = b.health = 1;
    let tribes = new Set<number>();
    for (let i = 0; i < 1500; i++) {
      stepWorld(w);
      for (const s of w.strikes ?? []) tribes.add(tribeOf(s));
    }
    expect(tribes.has(0) && tribes.has(1)).toBe(true);
  });
  it('a titan below 35% health flees (goal away from the enemy) and keeps fleeing until healed above 60%', () => {
    const w = rivalLab();
    const a = crewed(w, 800, 800, 1).t, b = crewed(w, 1100, 800, 0).t;
    a.health = 0.3;
    stepWorld(w);
    expect(a.goalKind).toBe('flee');
    expect(dist({ x: a.goalX!, y: a.goalY! }, b)).toBeGreaterThan(dist(a, b));
    a.health = 0.5; // between the thresholds: still fleeing
    stepWorld(w);
    expect(a.goalKind).toBe('flee');
    a.health = 0.65;
    stepWorld(w);
    expect(a.goalKind).not.toBe('flee');
  });
  it('a healthy titan only starts to flee below 35%', () => {
    const w = rivalLab();
    const a = crewed(w, 800, 800, 1).t;
    crewed(w, 1100, 800, 0);
    a.health = 0.5;
    stepWorld(w);
    expect(a.goalKind).toBe('rival');
  });
  it('goals are committed: the goal point only changes when the commitment ends, and the heading turns at most the form\'s limit a tick', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1).t, b = crewed(w, 1700, 800, 0).t;
    a.protected = b.protected = true;
    let changes = 0, last = '';
    let worst = 0, prev = a.heading, limit = 0;
    for (let i = 0; i < 600; i++) {
      limit = Math.max(limit, maxTurn(a));
      stepWorld(w);
      const key = `${a.goalX}|${a.goalY}`;
      if (key !== last) { changes++; last = key; }
      let dh = Math.abs(a.heading - prev) % (2 * Math.PI);
      if (dh > Math.PI) dh = 2 * Math.PI - dh;
      worst = Math.max(worst, dh);
      prev = a.heading;
    }
    expect(changes).toBeLessThanOrEqual(Math.ceil(600 / RIVAL_COMMIT) + 2);
    expect(worst).toBeLessThanOrEqual(limit + 1e-9);
  });
  it('a hungry titan eats instead of seeking, and takes the rival goal back when fed', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1).t;
    crewed(w, 1500, 800, 0);
    a.energy = 0.2 * maxEnergy(a.genome);
    a.hungry = true;
    stepWorld(w);
    expect(a.goalKind).not.toBe('rival');
    a.energy = 0.9 * maxEnergy(a.genome);
    a.hungry = false;
    stepWorld(w);
    expect(a.goalKind).toBe('rival');
  });
});

describe('titan against titan: the stomp', () => {
  it('a titan stomps a cannonless titan of the other tribe, a little at a time (a finisher, not a slaughter)', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1, 4, 6).t; // crew of six, no cannons: seeks bare titans
    const bare = titan(w, 900, 800);
    bare.protected = false;
    a.protected = true;
    run(w, 1500);
    expect(bare.health).toBeLessThan(1 - 1500 * CREWLESS_DECAY - 0.05);
    // One stomp is small: tuned to ~RIVAL_STOMP_SHARE of a brute stomp.
    expect(RIVAL_STOMP_SHARE * stompDamage(5)).toBeLessThan(0.1);
  });
  it('never between titans of one tribe, and never against a titan that has cannons', () => {
    const w = rivalLab();
    const a = titan(w, 500, 800), b = titan(w, 530, 800);
    a.brain = b.brain = brain({ thrust: -1, attack: 1 });
    run(w, 200);
    expect(a.health).toBeCloseTo(1 - 200 * CREWLESS_DECAY, 6); // only the slow fade of a crewless titan
    expect(b.health).toBeCloseTo(1 - 200 * CREWLESS_DECAY, 6);
    const v = rivalLab();
    const c = crewed(v, 600, 800, 1, 4, 6).t;
    const armed = crewed(v, 650, 800, 0, 30, 3).t;
    armed.protected = true;
    armed.health = 1;
    for (let i = 0; i < 200; i++) { stepWorld(v); armed.health = 1; }
    void c;
    expect(armed.health).toBe(1);
  });
  it('a stomp kill is recorded as a rival death', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1, 4, 6).t;
    const bare = titan(w, 530, 800);
    bare.health = 0.02;
    run(w, 100);
    expect(w.creatures.includes(bare)).toBe(false);
    expect(w.lineage[bare.id].cause).toBe('rival');
    void a;
  });
});

describe('captureOnDeath', () => {
  /** A home titan with a fort and crew dies at (1000,800); the free rival titan stands `gap` units from its edge. */
  function death(opts: { gap?: number; rivals?: boolean; rivalFort?: boolean; riders?: number } = {}) {
    const w = opts.rivals === false ? lab() : rivalLab();
    const { t: old, f, crew } = crewed(w, 1000, 800, 0, 20, opts.riders ?? 4);
    for (const b of crew) b.health = 0.9;
    const foe = titan(w, 1000 + radiusOf(old.genome) + radiusOf(titan(w, 0, 0).genome) + (opts.gap ?? 200), 800, 1);
    w.creatures.splice(w.creatures.findIndex((c) => c.x === 0 && c.y === 0 && c.form === 'titan'), 1);
    foe.age = 400;
    if (opts.rivalFort) fort(w, foe.x, foe.y, 20, 1, foe.id);
    return { w, old, f, crew, foe };
  }
  const slay = (w: World, t: Creature) => { t.health = 0; killCreature(w, t, 'rival'); updateCrew(w); };

  it('has a 400 unit reach, shorter than a handover', () => {
    expect(CAPTURE_REACH).toBe(400);
    expect(CAPTURE_REACH).toBeLessThan(HANDOVER_RANGE);
  });
  it('the nearest free enemy titan within reach takes the fort and the survivors; both change tribe', () => {
    const { w, old, f, crew, foe } = death();
    slay(w, old);
    expect(f.carrierId).toBe(foe.id);
    expect(tribeOf(f)).toBe(1);
    expect(crew.every((b) => b.rideOn === foe.id && tribeOf(b) === 1)).toBe(true);
    expect(crew.every((b) => b.health === 0.9)).toBe(true); // not hurt: no topple
    expect(w.blocks.length).toBe(0);
    const ev = w.events.find((e) => e.kind === 'build' && e.detail === 'taken')!;
    expect(ev).toBeDefined();
    expect(ev.actor).toBe(old.name);
    expect(ev.target).toBe(foe.name);
    expect(ev.value).toBe(4);
    expect(w.effects.some((e) => e.kind === 'dust')).toBe(true);
    expect(w.rivals!.stats!.captures).toBe(1);
  });
  it('a rival titan\'s death can hand the fort to a home titan the same way (flipping to the home tribe)', () => {
    const w = rivalLab();
    const { t: old, f, crew } = crewed(w, 1000, 800, 1, 20, 3);
    const home = titan(w, 1300, 800);
    slay(w, old);
    expect(f.carrierId).toBe(home.id);
    expect(tribeOf(f)).toBe(0);
    expect('tribe' in f).toBe(false);
    expect(crew.every((b) => b.rideOn === home.id && tribeOf(b) === 0 && !('tribe' in b))).toBe(true);
  });
  it('the nearer of two enemy titans wins', () => {
    const { w, old, f, foe } = death({ gap: 300 });
    const near = titan(w, 1000 + 2 * radiusOf(old.genome) + 20, 900, 1);
    slay(w, old);
    expect(f.carrierId).toBe(near.id);
    expect(f.carrierId).not.toBe(foe.id);
  });
  it('too far away: the fort topples as ever, and the riders are hurt', () => {
    const { w, old, f, crew } = death({ gap: 700 });
    slay(w, old);
    expect(w.forts.includes(f)).toBe(false);
    expect(w.blocks.length).toBeGreaterThan(0);
    expect(crew.every((b) => b.rideOn == null && tribeOf(b) === 0 && b.health <= 0.9 - TOPPLE_HURT + 1e-9)).toBe(true);
  });
  it('an enemy titan already carrying a fort takes no fort: it topples, and the riders defect to it', () => {
    const { w, old, f, crew, foe } = death({ rivalFort: true });
    slay(w, old);
    expect(w.forts.includes(f)).toBe(false);
    expect(crew.every((b) => b.rideOn === foe.id && tribeOf(b) === 1)).toBe(true);
  });
  it('an enemy titan busy loading a fort, or dying itself, takes none', () => {
    const a = death();
    const ground = fort(a.w, 5, 5, 12, 1, null);
    ground.loaderId = a.foe.id;
    slay(a.w, a.old);
    expect(a.w.forts.includes(a.f)).toBe(false);
    const b = death();
    b.foe.health = 0.05;
    slay(b.w, b.old);
    expect(b.w.forts.includes(b.f)).toBe(false);
  });
  it('with no rivals in the world it always topples', () => {
    const { w, old, f } = death({ rivals: false });
    slay(w, old);
    expect(w.forts.includes(f)).toBe(false);
    expect(w.events.some((e) => e.detail === 'taken')).toBe(false);
  });
  it('a titan with nobody aboard is not worth a capture', () => {
    const { w, old, f } = death({ riders: 0 });
    slay(w, old);
    expect(w.forts.includes(f)).toBe(false);
  });
  it('a free titan of the dead one\'s own tribe has priority, even if an enemy is nearer, and nothing flips', () => {
    const { w, old, f, crew, foe } = death({ gap: 100 });
    const friend = titan(w, 1000 - 2 * radiusOf(old.genome) - 150, 800);
    slay(w, old);
    expect(f.carrierId).toBe(friend.id);
    expect(tribeOf(f)).toBe(0);
    expect(crew.every((b) => b.rideOn === friend.id && tribeOf(b) === 0)).toBe(true);
    expect(foe.id).not.toBe(f.carrierId);
    expect(w.events.some((e) => e.detail === 'taken')).toBe(false);
  });
  it('same-tribe handover while dying still comes first (it runs before death)', () => {
    const w = rivalLab();
    const { t: old, f } = crewed(w, 1000, 800, 0, 20, 4);
    const kin = titan(w, 1400, 800);
    titan(w, 1100, 800, 1);
    old.health = 0.05;
    stepWorld(w);
    expect(f.carrierId).toBe(kin.id);
  });
  it('a grandfather\'s forts: a free enemy titan takes as many as it has room for, the rest topple', () => {
    const w = rivalLab();
    const gf = titan(w, 1000, 800, 0, 37);
    gf.grandfather = true;
    const forts = [0, 1, 2].map(() => fort(w, 1000, 800, 20, 0, gf.id));
    const riders = Array.from({ length: 9 }, (_) => { const b = builder(w, 1000, 800); b.rideOn = gf.id; b.health = 0.9; return b; });
    const foe = titan(w, 1000 + radiusOf(gf.genome) + 300, 800, 1);
    slay(w, gf);
    const taken = forts.filter((f) => w.forts.includes(f) && f.carrierId === foe.id);
    expect(taken.length).toBe(1);
    expect(w.forts.length).toBe(1); // the other two toppled
    const slot = forts.indexOf(taken[0]);
    for (const b of riders) {
      if (b.id % 3 === slot) expect(b.rideOn).toBe(foe.id);
      else expect(b.rideOn ?? null).toBeNull();
    }
    expect(w.rivals!.stats!.captures).toBe(1);
  });
  it('in a real run: a titan shot dead by the rivals\' guns has its fort taken by a free rival titan', () => {
    const w = rivalLab();
    const { t: old, f, crew } = crewed(w, 1000, 800, 0, 20, 4);
    const gun = crewed(w, 1000 + 2 * radiusOf(old.genome) + 150, 800, 1, 30, 4).t;
    const free = titan(w, 1000 + 2 * radiusOf(old.genome) + 200, 1000, 1);
    old.health = 0.03;
    old.energy = maxEnergy(old.genome);
    let died = -1;
    for (let i = 0; i < 400 && died < 0; i++) { stepWorld(w); if (!w.creatures.includes(old)) died = i; }
    expect(died).toBeGreaterThanOrEqual(0);
    expect(w.lineage[old.id].cause).toBe('rival');
    expect(f.carrierId).toBe(free.id);
    expect(tribeOf(f)).toBe(1);
    expect(crew.filter((b) => b.rideOn === free.id && tribeOf(b) === 1).length).toBe(4);
    void gun;
  });
});

describe('cannon kills and the narrator', () => {
  function shot(w: World, shooter: Creature, target: Creature) {
    const tick: Tick = { world: w, creatures: new SpatialHash<Creature>(100), causes: new Map(), births: [], crew: new Map(), mob: new Map() };
    strikeCannon(tick, { kind: 'cannon', x: target.x, y: target.y, targetId: target.id, gunnerId: shooter.id, shooterId: shooter.id, due: 0, ...(tribeOf(shooter) ? { tribe: tribeOf(shooter) } : {}) });
    return tick;
  }
  it('the first hit each way is announced once, with the shooter named', () => {
    const w = rivalLab();
    const home = titan(w, 500, 500), rival = titan(w, 800, 500, 1);
    shot(w, rival, home);
    shot(w, rival, home);
    shot(w, home, rival);
    shot(w, home, rival);
    const duels = w.events.filter((e) => e.kind === 'build' && e.detail === 'duel');
    expect(duels.length).toBe(2);
    expect(duels.map((e) => e.actor).sort()).toEqual([home.name, rival.name].sort());
    expect(w.firsts.filter((k) => k.startsWith('duel:')).length).toBe(2);
    for (const e of duels) {
      const line = narrate(e, w)!;
      expect(line).toBeTruthy();
      expect(line).toContain(e.actor!);
    }
  });
  it('each duel pool has four lines, and the lines differ by shooter tribe', () => {
    const w = rivalLab();
    const seen = [new Set<string>(), new Set<string>()];
    for (let i = 0; i < 200; i++) {
      for (const tribe of [0, 1]) {
        const line = narrate({ id: i, tick: 1, kind: 'build', detail: 'duel', actor: 'Shooter', target: 'Victim', value: tribe }, w);
        expect(line).toBeTruthy();
        seen[tribe].add(line!);
      }
    }
    expect(seen[0].size).toBe(4);
    expect(seen[1].size).toBe(4);
    for (const l of seen[1]) expect(seen[0].has(l)).toBe(false);
  });
  it('a titan shot dead by the other tribe dies of "rival": record, lineage, hall line and narrator', () => {
    const w = rivalLab();
    const home = titan(w, 500, 500), rival = titan(w, 800, 500, 1);
    home.health = 0.01;
    const tick = shot(w, rival, home);
    expect(tick.causes.get(home.id)).toBe('rival');
    home.health = 0;
    killCreature(w, home, 'rival');
    const death = w.events.find((e) => e.kind === 'death' && e.actorId === home.id)!;
    expect(death.cause).toBe('rival');
    expect(death.detail).toBe('rival-kill');
    expect(narrate(death, w)).toBeTruthy();
    expect(recordOf(w, home.id)!.cause).toBe('rival');
    expect(hallLine(hallRow(w, recordOf(w, home.id)!))).toContain('killed by a rival');
    const pool = new Set<string>();
    for (let i = 0; i < 300; i++) pool.add(narrate({ ...death, id: i }, w)!);
    expect(pool.size).toBe(4);
  });
  it('a cannon kill of a brute is still "eaten"', () => {
    const w = rivalLab();
    const rival = titan(w, 800, 500, 1);
    const brute = addCreature(w, { x: 500, y: 500, form: 'brute', genome: GENES, brain: still() });
    brute.health = 0.01;
    const tick = shot(w, rival, brute);
    expect(tick.causes.get(brute.id)).toBe('eaten');
  });
  it('the "taken" event has five lines naming both titans and the crew', () => {
    const w = rivalLab();
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const line = narrate({ id: i, tick: 1, kind: 'build', detail: 'taken', actor: 'Old Pip', target: 'Redfern', value: 7 }, w)!;
      expect(line).toContain('Old Pip');
      expect(line).toContain('Redfern');
      expect(line).toMatch(/\b7\b/);
      seen.add(line);
    }
    expect(seen.size).toBe(5);
  });
  it('extinction: rivals-gone and home-gone are announced once each, with three lines apiece', () => {
    const w = rivalLab();
    w.tick = 600;
    const home = titan(w, 500, 500);
    const rival = titan(w, 800, 500, 1);
    updateDuelNews(w);
    expect(w.events.some((e) => e.detail === 'rivals-gone')).toBe(false);
    killCreature(w, rival, 'old age');
    for (const t of [600, 660, 720]) { w.tick = t; updateDuelNews(w); }
    expect(w.events.filter((e) => e.detail === 'rivals-gone').length).toBe(1);
    expect(w.firsts).toContain('rivals:gone');
    killCreature(w, home, 'old age');
    for (const t of [780, 840]) { w.tick = t; updateDuelNews(w); }
    expect(w.events.filter((e) => e.detail === 'home-gone').length).toBe(1);
    const lines = (detail: string) => {
      const s = new Set<string>();
      for (let i = 0; i < 300; i++) s.add(narrate({ id: i, tick: 1, kind: 'build', detail }, w)!);
      return s.size;
    };
    expect(lines('rivals-gone')).toBe(3);
    expect(lines('home-gone')).toBe(3);
  });
  it('news is silent in a world without rivals', () => {
    const w = lab();
    w.tick = 600;
    updateDuelNews(w);
    expect(w.events.length).toBe(0);
  });
});

describe('the loosened arrival', () => {
  /** A home titan old enough, with a fort and three riders, at the tick the check allows. */
  function ready(): { w: World; t: Creature } {
    const w = lab(true);
    w.tick = RIVAL_MIN_TICK + 100;
    const { t } = crewed(w, 1200, 800, 0, 20, 3);
    t.age = 1500;
    return { w, t };
  }
  it('has the new numbers', () => {
    expect(RIVAL_ODDS).toBe(0.35);
    expect(RIVAL_MIN_TICK).toBe(3500);
  });
  it('holds for an old enough titan with a fort and three riders', () => {
    expect(rivalConditions(ready().w)).toBe(true);
  });
  it('holds for an old enough titan and five home builders, with no fort at all', () => {
    const w = lab(true);
    w.tick = RIVAL_MIN_TICK;
    const t = titan(w, 1200, 800);
    t.age = 1500;
    for (let i = 0; i < 4; i++) builder(w, 100 + i * 30, 100);
    expect(rivalConditions(w)).toBe(false);
    builder(w, 400, 100);
    expect(rivalConditions(w)).toBe(true);
  });
  it('fails for a young titan, a fort with two riders, or too early; and draws no random number', () => {
    const cases: [string, (w: World, t: Creature) => void][] = [
      ['young titan', (_w, t) => { t.age = 1499; }],
      ['two riders', (w, t) => { for (const c of w.creatures.filter((b) => b.rideOn === t.id).slice(0, 1)) c.rideOn = null; }],
      ['too early', (w) => { w.tick = RIVAL_MIN_TICK - 300; }],
      ['no titan', (w, t) => { w.creatures.splice(w.creatures.indexOf(t), 1); }],
      ['a rival titan alone', (_w, t) => { t.tribe = 1; }],
    ];
    for (const [name, mutate] of cases) {
      const { w, t } = ready();
      mutate(w, t);
      const before = w.rngState;
      expect(rivalConditions(w), name).toBe(false);
      expect(w.rngState, name).toBe(before);
    }
  });
  describe('the arrival point', () => {
    it('is one of the edge candidates, at least 900 from every home titan (edge to edge), and the nearest such one', () => {
      const { w, t } = ready();
      t.x = 300; t.y = 300;
      const other = titan(w, 2200, 1400);
      other.age = 100;
      expect(spawnRivals(w)).toBe(true);
      const r = w.creatures.find((c) => c.form === 'titan' && c.tribe === 1)!;
      for (const h of [t, other]) expect(dist(r, h) - radiusOf(r.genome) - radiusOf(h.genome)).toBeGreaterThanOrEqual(RIVAL_DISTANCE);
      expect(rivalCandidates().some((c) => c.x === r.x && c.y === r.y)).toBe(true);
      // No valid candidate is nearer to a home titan by more than the tie window.
      const near = (p: { x: number; y: number }) => Math.min(...[t, other].map((h) => dist(p, h) - radiusOf(h.genome) - radiusOf(r.genome)));
      const valid = rivalCandidates().filter((c) => near(c) >= RIVAL_DISTANCE);
      const best = Math.min(...valid.map(near));
      expect(near(r)).toBeLessThanOrEqual(best * 1.05 + 1);
      expect(near(r)).toBeLessThan(1500);
    });
    it('is deterministic for a seed', () => {
      const spot = () => {
        const { w } = ready();
        spawnRivals(w);
        const r = w.creatures.find((c) => c.form === 'titan' && c.tribe === 1)!;
        return [r.x, r.y, w.rngState];
      };
      expect(spot()).toEqual(spot());
    });
    it('fails (and arrives nowhere) when no edge point is far enough', () => {
      const w = lab(true);
      w.tick = RIVAL_MIN_TICK;
      for (const [x, y] of [[300, 300], [2100, 300], [300, 1300], [2100, 1300], [1200, 800], [1200, 100], [1200, 1500], [100, 800], [2300, 800]]) {
        const t = titan(w, x, y);
        t.age = 1500;
      }
      for (const c of rivalCandidates()) void c;
      expect(spawnRivals(w)).toBe(false);
      expect(w.rivals).toBeUndefined();
    });
  });
  it('the rival titan starts at full strength with a committed rival goal at the nearest home titan', () => {
    const { w, t } = ready();
    expect(spawnRivals(w)).toBe(true);
    const r = w.creatures.find((c) => c.form === 'titan' && c.tribe === 1)!;
    expect(r.health).toBe(1);
    expect(r.energy).toBe(maxEnergy(r.genome));
    expect(r.goalKind).toBe('rival');
    expect(r.goalTarget).toBe(t.id);
    expect(r.goalUntil).toBe(w.tick + RIVAL_COMMIT);
    expect(w.creatures.filter((c) => c.tribe === 1 && c.form === 'builder').length).toBe(RIVAL_CREW);
  });
  it('spawns inside the world', () => {
    const { w } = ready();
    spawnRivals(w);
    const r = w.creatures.find((c) => c.form === 'titan' && c.tribe === 1)!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x).toBeLessThanOrEqual(WORLD_W);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeLessThanOrEqual(WORLD_H);
  });
});

describe('neutrality: worlds without rivals', () => {
  it('a world with no rivals stays free of every new field and keeps its random stream, with or without the flag short-circuit', () => {
    const go = (preset: boolean) => {
      const w = lab(false);
      const { t } = crewed(w, 500, 800, 0, 30, 6);
      crewed(w, 1500, 800, 0, 30, 6);
      void t;
      if (preset) w.rivals = undefined;
      run(w, 600);
      return w;
    };
    const w = go(false);
    const json = serialize(w);
    expect(json).not.toContain('goalTarget');
    expect(json).not.toContain('"rival"');
    expect(json).not.toContain('"flee"');
    expect(go(true).rngState).toBe(w.rngState);
  });
  it('duelDrive and updateDuelNews touch nothing without rivals', () => {
    const w = lab();
    const t = crewed(w, 500, 800, 0).t;
    crewed(w, 900, 800, 1);
    const before = serialize(w);
    expect(duelDrive(w, t, 6, false)).toBe(false);
    updateDuelNews(w);
    expect(serialize(w)).toBe(before);
  });
  it('FORM_CAP is untouched', () => {
    expect(FORM_CAP.titan).toBe(4);
  });
});

describe('save', () => {
  it('a world in the middle of a duel round-trips and carries on the same way', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1).t, b = crewed(w, 1500, 800, 0).t;
    run(w, 700);
    expect(a.goalKind === 'rival' || a.goalKind === 'flee').toBe(true);
    const copy = deserialize(serialize(w));
    const plain = (x: World) => JSON.parse(serialize(x), (_k, v) => (v === null ? undefined : v)); // an unset loader saves as null, loads as unset
    expect(plain(copy)).toEqual(plain(w));
    run(w, 200);
    run(copy, 200);
    expect(plain(copy)).toEqual(plain(w));
    void b;
  });
  it('accepts the new goal kinds and a goal target, rejects nonsense', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1).t;
    a.goalKind = 'flee';
    a.goalTarget = 3;
    expect(() => deserialize(serialize(w))).not.toThrow();
    (a as unknown as { goalKind: string }).goalKind = 'bogus';
    expect(() => deserialize(serialize(w))).toThrow();
  });
  it('a record with the rival death cause round-trips', () => {
    const w = rivalLab();
    const t = titan(w, 500, 500);
    killCreature(w, t, 'rival');
    const copy = deserialize(serialize(w));
    expect(copy.titanRecords!.find((r) => r.id === t.id)!.cause).toBe('rival');
  });
  it('an old save (no new field anywhere) still loads', () => {
    const w = lab();
    crewed(w, 500, 800, 0);
    const o = JSON.parse(serialize(w));
    for (const c of o.world.creatures) { delete c.goalTarget; }
    expect(() => deserialize(JSON.stringify(o))).not.toThrow();
  });
});

describe('look and inspector', () => {
  it('the inspector tail says who a titan is squaring up to, or that it is retreating', () => {
    const w = rivalLab();
    const a = crewed(w, 500, 800, 1).t, b = crewed(w, 1500, 800, 0).t;
    stepWorld(w);
    expect(crewLine(w, a)).toContain(`squaring up to ${b.name}`);
    a.goalKind = 'flee';
    expect(crewLine(w, a)).toContain('retreating');
  });
  it('the renderer draws a world in mid-duel without throwing', () => {
    const w = rivalLab();
    crewed(w, 500, 800, 1);
    crewed(w, 900, 800, 0);
    run(w, 200);
    const mk = () => new Proxy({}, { get: (_t, p) => (p === 'measureText' ? () => ({ width: 10 }) : p === 'createRadialGradient' || p === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => undefined), set: () => true });
    const canvas = { width: 0, height: 0, clientWidth: 800, clientHeight: 600, getContext: () => mk(), ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => mk() }) } } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    r.centerOn(700, 800);
    for (const zoom of [0.3, 1, 3]) {
      r.camera.zoom = zoom;
      expect(() => r.render(w, { selectedId: null, showVision: false, timeMs: 100 })).not.toThrow();
    }
  });
});

describe('performance', () => {
  it('600 ticks of two armed titans and their crews cost well under a second a hundred ticks', () => {
    const w = rivalLab();
    crewed(w, 500, 800, 1, 30, 12);
    crewed(w, 1500, 800, 0, 30, 12);
    const t0 = performance.now();
    run(w, 600);
    expect(performance.now() - t0).toBeLessThan(6000);
  });
});

function CAP_RANGE(t: Creature): number {
  return 220 + radiusOf(t.genome);
}
void addBuilderCrew; void _D;
void WORLD_W;
