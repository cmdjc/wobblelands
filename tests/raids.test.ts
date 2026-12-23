import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { drawCaptureBar, drawFort } from '../src/render/fort';
import { drawCreature, drawFightMark } from '../src/render/creature';
import type { Pose } from '../src/render/creature';
import { createRenderer } from '../src/render/renderer';
import { narrate } from '../src/flavor/narrator';
import { fortBlocks, inShelter } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import {
  BUILDER_FIGHT_DAMAGE, CAPTURE_RADIUS, CAPTURE_TICKS, DEFEND_RANGE, FIGHT_COST, FIGHT_RANGE, FLEE_HEALTH,
  RAID_COOLDOWN, RAID_MIN_BLOCKS, RAID_RANGE, RAID_TAKE, raidSlot,
} from '../src/sim/raids';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { tribeOf } from '../src/sim/tribe';
import { crewLine } from '../src/ui/inspect';
import { CELL } from '../src/core/config';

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
/** A bare world with both tribes in it (the rivals flag set) and no random events. */
function lab(rivals = true): World {
  const w = createWorld('raids', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  if (rivals) w.rivals = { arrived: 0, name: 'Redbeard' };
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const builder = (w: World, x: number, y: number, tribe = 0): Creature => {
  const c = addCreature(w, { x, y, form: 'builder', genome: builderGenome(GENES), brain: still(), ...(tribe ? { tribe } : {}) });
  c.energy = maxEnergy(c.genome);
  c.age = 400;
  return c;
};
const fort = (w: World, x: number, y: number, blocks: number, tribe = 0, carrierId: number | null = null): Fort => {
  const f: Fort = { id: w.nextId++, x, y, wood: blocks, stone: 0, carrierId, ...(tribe ? { tribe } : {}) };
  w.forts.push(f);
  return f;
};
/** Sets the clock so the next tick is the first of a window in which this builder may start a raid. */
function inSlot(w: World, c: Creature): void {
  for (let k = 1; ; k++) if ((k + c.id) % 10 < 3) { w.tick = 100 * k - 1; return; }
}
const alive = (w: World, c: Creature) => w.creatures.includes(c);
const farRival = (w: World) => builder(w, 1500, 1100, 1);

describe('numbers', () => {
  it('has the numbers the design asks for', () => {
    expect(RAID_RANGE).toBe(700);
    expect(RAID_TAKE).toBe(1);
    expect(RAID_COOLDOWN).toBe(20);
    expect(RAID_MIN_BLOCKS).toBe(6);
    expect(DEFEND_RANGE).toBe(300);
    expect(FIGHT_RANGE).toBe(24);
    expect(BUILDER_FIGHT_DAMAGE).toBe(0.01);
    expect(FIGHT_COST).toBe(0.0004);
    expect(FLEE_HEALTH).toBe(0.25);
    expect(CAPTURE_RADIUS).toBe(200);
    expect(CAPTURE_TICKS).toBe(150);
  });
});

describe('raid selection', () => {
  it('takes three builders in ten, by (window + id) % 10, and is deterministic', () => {
    const w = lab();
    const bs = Array.from({ length: 10 }, (_, i) => builder(w, 100 + i, 100));
    for (const t of [100, 450, 7000]) {
      w.tick = t;
      expect(bs.filter((b) => raidSlot(w, b)).length).toBe(3);
      expect(bs.map((b) => raidSlot(w, b))).toEqual(bs.map((b) => raidSlot(w, b)));
    }
    w.tick = 100;
    const a = bs.map((b) => raidSlot(w, b));
    w.tick = 199;
    expect(bs.map((b) => raidSlot(w, b))).toEqual(a); // a whole window
    w.tick = 200;
    expect(bs.map((b) => raidSlot(w, b))).not.toEqual(a); // then the next lot
  });
});

describe('raid start', () => {
  function scene(blocks = 10, d = 400) {
    const w = lab();
    const h = builder(w, 500, 500);
    const f = fort(w, 500 + d, 500, blocks, 1);
    farRival(w);
    inSlot(w, h);
    return { w, h, f };
  }
  it('a free builder of the other tribe sets out for an enemy ground fort in range', () => {
    const { w, h, f } = scene();
    run(w, 3);
    expect(h.raidId).toBe(f.id);
    run(w, 40);
    expect(Math.hypot(h.x - f.x, h.y - f.y)).toBeLessThan(400); // walking there
    expect(w.rivals!.stats?.raids).toBe(1);
  });
  it('not when it is not its turn in the rotation', () => {
    const { w, h } = scene();
    w.tick = 100 * 3 + 2; // find a window it is not in
    for (let k = 1; ; k++) if ((k + h.id) % 10 >= 3) { w.tick = 100 * k - 1; break; }
    run(w, 3);
    expect(h.raidId).toBeUndefined();
  });
  it('not beyond RAID_RANGE, and not for a fort of fewer than six blocks', () => {
    const far = scene(10, RAID_RANGE + 50);
    run(far.w, 3);
    expect(far.h.raidId).toBeUndefined();
    const small = scene(RAID_MIN_BLOCKS - 1);
    run(small.w, 3);
    expect(small.h.raidId).toBeUndefined();
    const edge = scene(RAID_MIN_BLOCKS);
    run(edge.w, 3);
    expect(edge.h.raidId).toBeDefined();
  });
  it('never a fort a titan carries, or one being loaded', () => {
    const { w, h, f } = scene();
    const t = addTitan(w, 1200, 800, { tribe: 1 });
    f.carrierId = t.id;
    run(w, 3);
    expect(h.raidId).toBeUndefined();
    f.carrierId = null;
    f.loaderId = t.id;
    run(w, 3);
    expect(h.raidId).toBeUndefined();
  });
  it('never an own tribe fort', () => {
    const w = lab();
    const h = builder(w, 500, 500);
    fort(w, 800, 500, 10, 0);
    farRival(w);
    inSlot(w, h);
    run(w, 3);
    expect(h.raidId).toBeUndefined();
  });
  it('not while hungry-ish (under 40% energy), aboard, or carrying', () => {
    const tired = scene();
    tired.h.energy = 0.39 * maxEnergy(tired.h.genome);
    run(tired.w, 3);
    expect(tired.h.raidId).toBeUndefined();
    const loaded = scene();
    loaded.h.carrying = 'wood';
    run(loaded.w, 3);
    expect(loaded.h.raidId).toBeUndefined();
    const aboard = scene();
    const t = addTitan(aboard.w, 500, 500);
    aboard.h.rideOn = t.id;
    run(aboard.w, 3);
    expect(aboard.h.raidId).toBeUndefined();
  });
  it('not when one tribe has no builders left', () => {
    const { w, h } = scene();
    w.creatures = w.creatures.filter((c) => c === h);
    run(w, 3);
    expect(h.raidId).toBeUndefined();
    expect(w.rivals!.stats).toBeUndefined();
  });
  it('not when its own fort needs blocks nearby and a source is nearer than the enemy fort', () => {
    const w = lab();
    const h = builder(w, 500, 500);
    fort(w, 560, 500, 10, 0); // home fort with room
    fort(w, 1000, 500, 10, 1);
    farRival(w);
    const col = Math.floor(540 / CELL), row = Math.floor(500 / CELL);
    w.terrain.cells[row * w.terrain.cols + col] = TERRAIN.indexOf('forest');
    inSlot(w, h);
    run(w, 3);
    expect(h.raidId).toBeUndefined();
  });
  it('but does when the enemy fort is nearer than any source', () => {
    const w = lab();
    const h = builder(w, 500, 500);
    fort(w, 560, 500, 10, 0);
    const e = fort(w, 600, 500, 10, 1);
    farRival(w);
    const col = Math.floor(740 / CELL), row = Math.floor(500 / CELL);
    w.terrain.cells[row * w.terrain.cols + col] = TERRAIN.indexOf('forest');
    inSlot(w, h);
    run(w, 3);
    expect(h.raidId).toBe(e.id);
  });
});

describe('raid odds and the pile fallback', () => {
  it('no raid into a crowd: the fort needs fewer defenders than friends along', () => {
    const w = lab();
    const h = builder(w, 500, 500);
    const f = fort(w, 900, 500, 10, 1);
    for (let i = 0; i < 3; i++) builder(w, 900 + i * 10, 560, 1);
    inSlot(w, h);
    run(w, 3);
    expect(h.raidId).toBeUndefined(); // 3 defenders, 1 friend
    expect(w.rivals!.stats).toBeUndefined();
    for (let i = 0; i < 2; i++) builder(w, 520 + i * 10, 540); // now three friends within 300
    inSlot(w, h);
    run(w, 3);
    expect(h.raidId).toBe(f.id);
  });
  it('a builder with a block, no fort with room and no room for another sets it down in a pile at its own fort', () => {
    const w = lab();
    const b = builder(w, 520, 500);
    const home = fort(w, 500, 500, 40, 0); // full
    fort(w, 1500, 500, 10, 1);
    fort(w, 1500, 900, 10, 1); // three forts: the world is full
    builder(w, 1500, 1000, 1);
    b.carrying = 'stone';
    run(w, 40);
    expect(b.carrying).toBeFalsy();
    expect(w.blocks.some((p) => p.kind === 'stone' && Math.hypot(p.x - home.x, p.y - home.y) < 60)).toBe(true);
  });
  it('a builder that is running can still be hit while in reach, and cannot hit back', () => {
    const w = lab();
    const a = builder(w, 500, 500), b = builder(w, 510, 500, 1);
    a.health = 0.2;
    b.health = 0.9;
    a.fleeUntil = w.tick + 50;
    run(w, 2);
    expect(a.health).toBeLessThan(0.2);
    expect(b.health).toBeGreaterThan(0.89);
  });
});

describe('taking blocks', () => {
  it('a raider at the fort takes one block per cooldown, from the fort, then carries it off', () => {
    const w = lab();
    const h = builder(w, 520, 500);
    const f = fort(w, 500, 500, 10, 1);
    farRival(w);
    inSlot(w, h);
    run(w, RAID_COOLDOWN - 4);
    expect(fortBlocks(f)).toBe(10);
    expect(h.carrying).toBeFalsy();
    run(w, 8);
    expect(fortBlocks(f)).toBe(10 - RAID_TAKE);
    expect(h.carrying).toBe('wood');
    expect(h.raidId).toBeUndefined();
    expect(w.rivals!.stats).toMatchObject({ raids: 1, stolen: 1 });
  });
  it('takes the kind the fort has most of', () => {
    const w = lab();
    const h = builder(w, 520, 500);
    const f = fort(w, 500, 500, 2, 1);
    f.stone = 8;
    farRival(w);
    inSlot(w, h);
    run(w, RAID_COOLDOWN + 4);
    expect(h.carrying).toBe('stone');
    expect(f.stone).toBe(7);
  });
  it('a raider stops when the fort falls under six blocks', () => {
    const w = lab();
    const h = builder(w, 520, 500);
    const f = fort(w, 500, 500, 6, 1);
    farRival(w);
    inSlot(w, h);
    run(w, 3);
    f.wood = 5;
    run(w, 3);
    expect(h.raidId).toBeUndefined();
  });
  it('carries the stolen block to its own nearest ground fort and sets it down', () => {
    const w = lab();
    const h = builder(w, 520, 500);
    const f = fort(w, 500, 500, 10, 1);
    const home = fort(w, 300, 500, 8, 0);
    farRival(w);
    inSlot(w, h);
    run(w, 200);
    expect(home.wood).toBe(9);
    expect(f.wood).toBe(9);
    expect(h.carrying).toBeFalsy();
  });
  it('or to a monument being raised', () => {
    const w = lab();
    const h = builder(w, 520, 500);
    fort(w, 500, 500, 10, 1);
    (w.monuments ??= []).push({ id: w.nextId++, x: 300, y: 560, name: 'Old Pip', size: 4, blocks: 0, built: false, born: 0 });
    farRival(w);
    inSlot(w, h);
    run(w, 250);
    expect(w.monuments![0].blocks).toBe(1);
  });
  it('and starts a fort of its own tribe when there is none', () => {
    const w = lab();
    const h = builder(w, 520, 500);
    fort(w, 500, 500, 10, 1);
    farRival(w);
    inSlot(w, h);
    run(w, 100);
    const mine = w.forts.filter((f) => tribeOf(f) === 0);
    expect(mine.length).toBe(1);
    expect(fortBlocks(mine[0])).toBe(1);
  });
  it('announces the first theft once and later ones at most every 3000 ticks', () => {
    const w = lab();
    const h = builder(w, 520, 500);
    fort(w, 500, 500, 90, 1);
    farRival(w);
    const steals = () => w.events.filter((e) => e.kind === 'steal' && e.detail === 'rivals');
    inSlot(w, h);
    const feed = (n: number) => { for (let i = 0; i < n; i++) { for (const c of w.creatures) { c.energy = maxEnergy(c.genome); c.age = 400; } stepWorld(w); } };
    feed(2500);
    expect(w.rivals!.stats!.stolen).toBeGreaterThan(3);
    expect(steals().length).toBe(1);
    expect(steals()[0].target).toBe('yellow');
    feed(1500);
    expect(steals().length).toBeGreaterThanOrEqual(2);
    const ticks = steals().map((e) => e.tick);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i] - ticks[i - 1]).toBeGreaterThanOrEqual(3000);
  });
});

describe('defence and fights', () => {
  it('a builder near a raided fort walks to the raider; one out of range carries on', () => {
    const w = lab();
    const f = fort(w, 500, 500, 10, 0);
    const raider = builder(w, 520, 500, 1);
    const near = builder(w, 500, 500 + DEFEND_RANGE - 20);
    const far = builder(w, 500, 500 + DEFEND_RANGE + 200);
    builder(w, 1500, 1100, 0);
    void f;
    const d0 = Math.hypot(near.x - raider.x, near.y - raider.y);
    run(w, 30);
    expect(Math.hypot(near.x - raider.x, near.y - raider.y)).toBeLessThan(d0 - 10);
    expect(far.y).toBeGreaterThan(500 + DEFEND_RANGE + 190);
  });
  it('builders in contact hurt each other the same, and it costs them energy', () => {
    const w = lab();
    const a = builder(w, 500, 500), b = builder(w, 510, 500, 1);
    a.health = b.health = 0.9; // under full, so health does not regrow
    const ea = a.energy;
    run(w, 10);
    expect(a.health).toBeCloseTo(b.health, 10);
    expect(a.health).toBeLessThan(0.9 - 9 * BUILDER_FIGHT_DAMAGE + 0.02);
    expect(a.energy).toBeLessThan(ea - 9 * FIGHT_COST * 0.5);
    expect(a.fightAt).toBe(w.tick);
  });
  it('builders apart (beyond 24) do not fight', () => {
    const w = lab();
    const a = builder(w, 500, 500), b = builder(w, 500 + FIGHT_RANGE + 8, 500, 1);
    run(w, 10);
    expect(a.health).toBe(1);
    expect(b.health).toBe(1);
  });
  it('the same tribe never fights', () => {
    const w = lab();
    const a = builder(w, 500, 500), b = builder(w, 505, 500);
    builder(w, 1500, 1100, 1);
    run(w, 10);
    expect(a.health).toBe(1);
    expect(b.health).toBe(1);
  });
  it('one on one lasts about a hundred ticks before somebody breaks off', () => {
    const w = lab();
    const a = builder(w, 500, 500), b = builder(w, 510, 500, 1);
    let at = 0;
    for (let i = 1; i <= 300 && !at; i++) {
      stepWorld(w);
      if (a.fleeUntil !== undefined || b.fleeUntil !== undefined) at = i;
    }
    expect(at).toBeGreaterThan(60);
    expect(at).toBeLessThan(130);
  });
  it('a builder under a quarter of its health runs away and is left alone', () => {
    const w = lab();
    const a = builder(w, 500, 500), b = builder(w, 510, 500, 1);
    a.health = FLEE_HEALTH - 0.05;
    run(w, 3);
    expect(a.fleeUntil).toBeGreaterThan(w.tick);
    run(w, 40);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(FIGHT_RANGE);
    const h = a.health;
    run(w, 10);
    expect(a.health).toBeGreaterThanOrEqual(h); // nobody hits a runner
    expect(alive(w, a)).toBe(true);
  });
  it('two beat one: the lone builder breaks off first, the pair stays healthier', () => {
    const w = lab();
    const lone = builder(w, 500, 500);
    const p1 = builder(w, 512, 500, 1), p2 = builder(w, 512, 512, 1);
    let at = 0;
    for (let i = 1; i <= 200 && !at; i++) { stepWorld(w); if (lone.fleeUntil !== undefined) at = i; }
    expect(at).toBeGreaterThan(20);
    expect(at).toBeLessThan(60);
    expect(Math.min(p1.health, p2.health)).toBeGreaterThan(0.45);
  });
  it('a builder who loses its last health dies of "fought", with a name in the record and a death line', () => {
    const w = lab();
    const a = builder(w, 500, 500), b = builder(w, 510, 500, 1);
    a.health = 0.008;
    b.health = 0.9;
    run(w, 3);
    expect(alive(w, a)).toBe(false);
    expect(w.lineage[a.id].cause).toBe('fought');
    expect(w.events.some((e) => e.kind === 'death' && e.cause === 'fought')).toBe(true);
    expect(w.rivals!.stats?.kills).toBe(1);
    expect(w.rivals!.stats?.fights).toBeGreaterThanOrEqual(1);
  });
  it('has epitaphs and death lines for it', () => {
    const w = lab();
    const lines = new Set<string>();
    for (let i = 1; i <= 200; i++) {
      const l = narrate({ id: i, tick: 1, kind: 'death', actor: 'Pip', cause: 'fought', value: 900 }, w);
      if (l) lines.add(l);
    }
    expect(lines.size).toBeGreaterThanOrEqual(3);
    for (const l of lines) expect(l).toContain('Pip');
  });
  it('the save knows the cause', () => {
    const w = lab();
    const a = builder(w, 500, 500);
    a.health = 0;
    w.lineage[a.id] = { ...w.lineage[a.id], cause: 'fought', died: 5 };
    expect(() => deserialize(serialize(w))).not.toThrow();
  });
});

describe('capture', () => {
  /** Runs with every builder too tired to raid or defend (but not hungry): they stand where they are put. */
  const run = (w: World, n: number) => {
    for (let i = 0; i < n; i++) {
      for (const c of w.creatures) if (c.form === 'builder') { c.energy = 0.38 * maxEnergy(c.genome); c.hungry = false; }
      stepWorld(w);
    }
  };
  /** A rival fort with `att` home builders and `def` rival builders within 200 of it. */
  function siege(att: number, def: number, blocks = 12) {
    const w = lab();
    const f = fort(w, 1000, 1000, blocks, 1);
    const at = Array.from({ length: att }, (_, i) => builder(w, 1000 + 60 + i * 10, 1000 + 80));
    const de = Array.from({ length: def }, (_, i) => builder(w, 1000 - 60 - i * 10, 1000 - 80, 1));
    if (def === 0) builder(w, 1500, 1100, 1);
    // keep the raid rules out of the way: everybody stays put
    return { w, f, at, de };
  }
  it('three attackers against nobody take the fort after 150 ticks, blocks kept', () => {
    const { w, f } = siege(3, 0);
    run(w, CAPTURE_TICKS - 30);
    expect(tribeOf(f)).toBe(1);
    expect(f.capture).toBeDefined();
    expect(f.capture!.tribe).toBe(0);
    run(w, 60 + 10);
    expect(tribeOf(f)).toBe(0);
    expect(f.tribe).toBeUndefined();
    expect(fortBlocks(f)).toBe(12);
    expect(f.capture).toBeUndefined();
    expect(w.rivals!.stats?.captures).toBe(1);
  });
  it('the capture clock starts at the first count and is cheap: checked every ten ticks', () => {
    const { w, f } = siege(3, 0);
    run(w, 15);
    expect(f.capture?.since).toBeLessThanOrEqual(w.tick);
    expect((f.capture!.since + f.id) % 10).toBe(0);
  });
  it('two attackers are not enough even against nobody', () => {
    const { w, f } = siege(2, 0);
    run(w, 400);
    expect(tribeOf(f)).toBe(1);
    expect(f.capture).toBeUndefined();
  });
  it('needs twice the defenders: 6 against 3 is a capture, 5 against 3 is not', () => {
    const six = siege(6, 3);
    for (const b of [...six.at, ...six.de]) b.brain = still();
    run(six.w, CAPTURE_TICKS + 40);
    // fights break out in contact; keep them apart by distance: they are 160 apart, so none
    expect(tribeOf(six.f)).toBe(0);
    const five = siege(5, 3);
    run(five.w, CAPTURE_TICKS + 40);
    expect(tribeOf(five.f)).toBe(1);
  });
  it('the timer resets when the condition fails', () => {
    const { w, f, at } = siege(3, 0);
    run(w, 100);
    expect(f.capture).toBeDefined();
    const gone = at[0];
    gone.x = 1500; // one attacker leaves: two are not enough
    run(w, 20);
    expect(f.capture).toBeUndefined();
    gone.x = 1060;
    run(w, 100);
    expect(tribeOf(f)).toBe(1); // 100 more is not 150
    run(w, 70);
    expect(tribeOf(f)).toBe(0);
  });
  it('attackers fleeing, or aboard a titan, do not count', () => {
    const { w, f, at } = siege(3, 0);
    at[0].fleeUntil = 1e9;
    run(w, 300);
    expect(tribeOf(f)).toBe(1);
    expect(f.capture).toBeUndefined();
    delete at[0].fleeUntil;
    const t = addTitan(w, 1050, 1000);
    at[1].rideOn = t.id;
    run(w, 300);
    expect(tribeOf(f)).toBe(1);
  });
  it('a flipped fort keeps its blocks, flies the new banner, and shelters the new tribe only', () => {
    const { w, f, at, de } = siege(3, 0);
    void de;
    const old = w.creatures.find((c) => tribeOf(c) === 1)!;
    old.x = 1010;
    old.y = 1010;
    expect(inShelter(w, old)).toBe(true);
    expect(inShelter(w, at[0])).toBe(false);
    old.x = 1000;
    old.y = 1040;
    at[0].x = 1000;
    at[0].y = 960;
    run(w, 200);
    expect(tribeOf(f)).toBe(0);
    expect(inShelter(w, old)).toBe(false);
    expect(inShelter(w, at[0])).toBe(true);
  });
  it('a captured fort can be taken back', () => {
    const { w, f } = siege(3, 0);
    const home = w.creatures.filter((c) => tribeOf(c) === 0);
    run(w, 200);
    expect(tribeOf(f)).toBe(0);
    for (const b of home) { b.x = 1500; b.y = 1100; }
    for (let i = 0; i < 4; i++) builder(w, 1000 + i * 10, 1090, 1);
    w.creatures.filter((c) => c.fightAt === undefined);
    run(w, 400);
    expect(tribeOf(f)).toBe(1);
    expect(w.rivals!.stats?.captures).toBe(2);
  });
  it('forts on a titan, being loaded or carried are never taken', () => {
    const { w, f } = siege(4, 0);
    const t = addTitan(w, 1000, 1000, { tribe: 1 });
    f.carrierId = t.id;
    run(w, 400);
    expect(tribeOf(f)).toBe(1);
    expect(f.capture).toBeUndefined();
    f.carrierId = null;
    f.loaderId = t.id;
    f.loadStart = w.tick;
    run(w, 100);
    expect(tribeOf(f)).toBe(1);
  });
  it('a tribe never captures its own fort', () => {
    const w = lab();
    const f = fort(w, 1000, 1000, 12, 0);
    for (let i = 0; i < 5; i++) builder(w, 1000 + i * 10, 1060);
    builder(w, 1500, 1100, 1);
    run(w, 400);
    expect(tribeOf(f)).toBe(0);
    expect(f.capture).toBeUndefined();
  });
  it('announces the first capture and repeats the line for later ones', () => {
    const { w } = siege(3, 0);
    run(w, 200);
    const ev = w.events.filter((e) => e.kind === 'build' && e.detail === 'capture');
    expect(ev.length).toBe(1);
    expect(ev[0].target).toBe('yellow');
    const line = narrate({ ...ev[0], id: 1 }, w);
    expect(line).toContain('yellow');
    const lines = new Set<string>();
    for (let i = 1; i <= 200; i++) { const l = narrate({ ...ev[0], id: i }, w); if (l) lines.add(l); }
    expect(lines.size).toBeGreaterThanOrEqual(4);
  });
  it('a world with a capture under way round-trips', () => {
    const { w, f } = siege(3, 0);
    run(w, 60);
    expect(f.capture).toBeDefined();
    const loaded = deserialize(serialize(w)); // loading tidies a few idle fields, so compare from there
    const copy = deserialize(serialize(loaded));
    expect(serialize(copy)).toBe(serialize(loaded));
    expect(loaded.forts.find((x) => x.id === f.id)!.capture).toEqual(f.capture);
    run(loaded, 100);
    run(copy, 100);
    expect(serialize(copy)).toBe(serialize(loaded));
    expect(tribeOf(loaded.forts.find((x) => x.id === f.id))).toBe(0);
  });
});

describe('source competition', () => {
  it('a builder skips a forest where four enemies already work, for another within 600', () => {
    const w = lab();
    const at = (x: number, y: number, kind: string) => { w.terrain.cells[Math.floor(y / CELL) * w.terrain.cols + Math.floor(x / CELL)] = TERRAIN.indexOf(kind as never); };
    at(700, 500, 'forest');   // the crowded one, nearer
    at(500, 900, 'forest');   // a free one, farther
    const h = builder(w, 500, 500);
    fort(w, 450, 450, 8, 0); // the home fort wants blocks, so no raid
    for (let i = 0; i < 4; i++) builder(w, 700 + i * 10, 520, 1);
    // the rival builders are busy at the forest: let them stay (the sim makes them want something else, so pin them)
    const rivals = w.creatures.filter((c) => c.tribe === 1);
    const pin = () => { rivals.forEach((r, i) => { r.x = 700 + i * 10; r.y = 520; r.energy = maxEnergy(r.genome); }); };
    for (let i = 0; i < 120; i++) { pin(); stepWorld(w); }
    expect(Math.hypot(h.x - 500, h.y - 900)).toBeLessThan(Math.hypot(h.x - 700, h.y - 500));
  });
  it('without the crowd it goes to the nearer forest', () => {
    const w = lab();
    const at = (x: number, y: number, kind: string) => { w.terrain.cells[Math.floor(y / CELL) * w.terrain.cols + Math.floor(x / CELL)] = TERRAIN.indexOf(kind as never); };
    at(700, 500, 'forest');
    at(500, 900, 'forest');
    const h = builder(w, 500, 500);
    fort(w, 450, 450, 8, 0);
    builder(w, 1500, 1100, 1);
    run(w, 120);
    expect(Math.hypot(h.x - 700, h.y - 500)).toBeLessThan(Math.hypot(h.x - 500, h.y - 900));
  });
});

describe('worlds without rivals', () => {
  const scene = (rivals: boolean) => {
    const w = lab(false);
    for (let i = 0; i < 6; i++) builder(w, 500 + i * 20, 500);
    fort(w, 700, 700, 20);
    fort(w, 1300, 700, 5);
    w.blocks.push({ id: w.nextId++, x: 900, y: 900, kind: 'wood', count: 3 });
    if (rivals) w.rivals = { arrived: 1e9, name: 'Nobody' }; // flagged (the rivals never arrived), but no rival builder lives
    return w;
  };
  it('are untouched: identical state and random stream, with or without the flag, and no new fields', () => {
    const a = scene(false), b = scene(true);
    run(a, 600);
    run(b, 600);
    delete b.rivals;
    expect(serialize(b)).toBe(serialize(a));
    expect(a.rngState).toBe(b.rngState);
    expect(a.rivals).toBeUndefined();
    expect(a.forts.every((f) => f.capture === undefined)).toBe(true);
    expect(a.creatures.every((c) => c.raidId === undefined && c.fleeUntil === undefined && c.fightAt === undefined)).toBe(true);
  });
  it('a default world is identical with an empty rival flag over a long run', () => {
    const a = createWorld('quiet'), b = createWorld('quiet');
    b.rivals = { arrived: 1e9, name: 'Nobody' };
    run(a, 400);
    run(b, 400);
    delete b.rivals;
    expect(serialize(b)).toBe(serialize(a));
  });
});

describe('save', () => {
  it('rejects bad new fields', () => {
    const w = lab();
    const h = builder(w, 100, 100);
    h.raidId = 3;
    h.fleeUntil = 10;
    h.fightAt = 4;
    fort(w, 300, 300, 8, 1).capture = { tribe: 0, since: 12 };
    w.rivals!.stats = { raids: 1, stolen: 2, fights: 3, kills: 4, captures: 5 };
    w.rivals!.raidNews = 77;
    const text = serialize(w);
    expect(() => deserialize(text)).not.toThrow();
    expect(() => deserialize(text.replace('"since":12', '"since":-1'))).toThrow();
    expect(() => deserialize(text.replace('"captures":5', '"captures":"x"'))).toThrow();
    expect(() => deserialize(text.replace('"fleeUntil":10', '"fleeUntil":"soon"'))).toThrow();
  });
  it('an old save (a rival world from stage 1) still loads and runs', () => {
    const w = lab();
    builder(w, 100, 100);
    builder(w, 140, 100, 1);
    const copy = deserialize(serialize(w));
    run(copy, 50);
    expect(copy.rivals!.stats).toBeUndefined();
  });
  it('a run that replays from a save is the same', () => {
    const w = lab();
    for (let i = 0; i < 5; i++) { builder(w, 600 + i * 12, 600); builder(w, 900 + i * 12, 600, 1); }
    fort(w, 620, 640, 12, 0);
    fort(w, 920, 640, 12, 1);
    run(w, 300);
    const copy = deserialize(serialize(w));
    run(w, 300);
    run(copy, 300);
    expect(serialize(copy)).toBe(serialize(w));
  });
});

describe('look', () => {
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
  it('draws a capture bar and a fight mark at several zooms, balanced, only finite numbers', () => {
    const f = fort(lab(), 600, 600, 20, 1);
    const { ctx, depth } = fakeContext();
    for (const zoom of [0.05, 0.1, 0.4, 1, 3, 8]) {
      for (const progress of [-0.2, 0, 0.5, 1, 1.7]) for (const tribe of [0, 1]) drawCaptureBar(ctx, f.x, f.y - 50, progress, tribe, zoom);
      drawFightMark(ctx, 6, 123, zoom);
      drawFort(ctx, f, 123, { scale: zoom, cap: 40, tribe: 1 });
      const pose: Pose = { r: 20 * zoom, heading: 0.3, phase: 1, gait: 0.5, mood: 'hurt', lod: 2, youth: 0, health: 0.4, form: 'builder', tribe: 0 };
      drawCreature(ctx, GENES, pose, {});
    }
    expect(depth()).toBe(0);
  });
  it('the capture bar fills with progress, in the attackers colour', () => {
    const bar = (progress: number, tribe: number) => {
      const fills: { style: unknown; w: number }[] = [];
      let style: unknown = '';
      const ctx = new Proxy({}, {
        get: (t: Record<string, unknown>, k: string) => (k in t ? t[k] : (...a: unknown[]) => { if (k === 'fillRect') fills.push({ style, w: a[2] as number }); }),
        set: (t: Record<string, unknown>, k: string, v: unknown) => { t[k] = v; if (k === 'fillStyle') style = v; return true; },
      }) as unknown as CanvasRenderingContext2D;
      drawCaptureBar(ctx, 0, 0, progress, tribe, 1);
      return fills;
    };
    const half = bar(0.5, 1), full = bar(1, 1), none = bar(0, 1);
    expect(full[full.length - 1].w).toBeGreaterThan(half[half.length - 1].w);
    expect(none[none.length - 1].w).toBe(0);
    expect(half[half.length - 1].style).not.toBe(bar(0.5, 0)[bar(0.5, 0).length - 1].style);
  });
  it('the renderer draws a world with a capture and a fight', () => {
    const w = lab();
    const f = fort(w, 1200, 800, 20, 1);
    f.capture = { tribe: 0, since: w.tick };
    const a = builder(w, 1180, 800), b = builder(w, 1190, 800, 1);
    a.fightAt = b.fightAt = w.tick;
    run(w, 3);
    const main = fakeContext();
    const canvas = {
      width: 0, height: 0, clientWidth: 800, clientHeight: 600, getContext: () => main.ctx,
      ownerDocument: { createElement: () => { const c = fakeContext(); return { width: 0, height: 0, getContext: () => c.ctx }; } },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    r.centerOn(1200, 800);
    for (const zoom of [0.05, 0.3, 0.8, 2, 4]) {
      r.camera.zoom = zoom;
      expect(() => r.render(w, { selectedId: a.id, showVision: false, timeMs: 100 })).not.toThrow();
    }
    expect(main.depth()).toBe(0);
  });
});

describe('inspector', () => {
  it('says what a raiding, fighting or running builder is up to', () => {
    const w = lab();
    const b = builder(w, 500, 500);
    expect(crewLine(w, b)).toBe('');
    b.raidId = 7;
    expect(crewLine(w, b)).toContain('raiding');
    b.fightAt = w.tick;
    expect(crewLine(w, b)).toContain('fighting');
    b.fleeUntil = w.tick + 10;
    expect(crewLine(w, b)).toContain('running away');
    expect(crewLine(w, b)).not.toContain('fighting');
  });
});

describe('cost', () => {
  it('a crowded two-tribe world steps fast (all scans are bounded by the builders and forts)', () => {
    const w = lab();
    for (let i = 0; i < 40; i++) { builder(w, 600 + (i % 8) * 20, 600 + Math.floor(i / 8) * 20); builder(w, 1200 + (i % 8) * 20, 600 + Math.floor(i / 8) * 20, 1); }
    fort(w, 700, 700, 20);
    fort(w, 1300, 700, 20, 1);
    run(w, 20);
    const t0 = performance.now();
    run(w, 200);
    expect((performance.now() - t0) / 200).toBeLessThan(25);
  });
});
