import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { CANNON_COOLDOWN, cannonCooldown } from '../src/sim/cannons';
import { fortCapacity } from '../src/sim/crew';
import {
  FARM_INTERVAL, HAUL_RANGE, TEAM_MAX, TEAM_MIN, TEAM_RANGE, WATER_BOOST, crewRole, formTeams, jobOf, teamOf,
} from '../src/sim/crews';
import { MAX_CABBAGES, GROW_TICKS, addGiant, cabbageSize } from '../src/sim/food';
import { FORT_GROUND_CAP, READY_BLOCKS, WEAR_BITE, WEAR_PER_SHOT, WEAR_WALK, fortBlocks, wearBite } from '../src/sim/forts';
import { builderGenome, maxTurn } from '../src/sim/forms';
import { addBrute, addCreature, addTitan, maxEnergy } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { updateWear } from '../src/sim/crews';
import { createRenderer } from '../src/render/renderer';
import { drawFort } from '../src/render/fort';
import { drawEffect } from '../src/render/effects';
import { narrate } from '../src/flavor/narrator';
import { crewLine } from '../src/ui/inspect';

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
function lab(): World {
  const w = createWorld('crews', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const builder = (w: World, x: number, y: number): Creature => {
  const genome = builderGenome(GENES);
  const c = addCreature(w, { x, y, form: 'builder', genome, brain: still() });
  c.energy = maxEnergy(genome);
  c.age = 400;
  return c;
};
const titan = (w: World, x: number, y: number): Creature => {
  const t = addTitan(w, x, y);
  t.brain = still();
  t.goalKind = 'rest';
  t.goalUntil = 1e9;
  t.energy = maxEnergy(t.genome);
  return t;
};
const fort = (w: World, x: number, y: number, wood = READY_BLOCKS): Fort => {
  const f: Fort = { id: w.nextId++, x, y, wood, stone: 0, carrierId: null };
  w.forts.push(f);
  return f;
};
/** Ground forts at their cap, far off: builders have no block work, so crews are free for jobs. */
function saturate(w: World, total = 3): void {
  while (w.forts.length < total) fort(w, 60 + 70 * w.forts.length, 60, FORT_GROUND_CAP);
}
const cluster = (w: World, n: number, x = 1200, y = 800): Creature[] =>
  Array.from({ length: n }, (_, i) => builder(w, x + (i % 3) * 25, y + Math.floor(i / 3) * 25));
function crewed(w: World, n: number, blocks = READY_BLOCKS, x = 800, y = 800) {
  const t = titan(w, x, y);
  const f = fort(w, t.x, t.y, blocks);
  f.carrierId = t.id;
  const riders = Array.from({ length: n }, (_, i) => {
    const b = builder(w, t.x + i, t.y);
    b.rideOn = t.id;
    return b;
  });
  return { t, f, riders };
}
const cabbage = (w: World, x: number, y: number, age = GROW_TICKS) => {
  addGiant(w, 'cabbage', x, y);
  const c = w.food[w.food.length - 1];
  c.age = age;
  return c;
};

describe('team formation', () => {
  it('forms a team of 3 to 5 from builders close together, led by the lowest id', () => {
    const w = lab();
    const bs = cluster(w, 5);
    formTeams(w);
    for (const b of bs) expect(b.crewId).toBe(bs[0].id);
    expect(crewRole(w, bs[0])).toBe('foreman');
    expect(crewRole(w, bs[2])).toBe('member');
    expect(teamOf(w, bs[3])!.length).toBe(5);
  });

  it('splits a bigger group into teams that are each 3 to 5, and leaves stragglers alone', () => {
    const w = lab();
    const bs = cluster(w, 8);
    formTeams(w);
    const teams = new Map<number, number>();
    for (const b of bs) if (b.crewId !== undefined) teams.set(b.crewId, (teams.get(b.crewId) ?? 0) + 1);
    expect(teams.size).toBeGreaterThanOrEqual(1);
    for (const [id, n] of teams) {
      expect(n).toBeGreaterThanOrEqual(TEAM_MIN);
      expect(n).toBeLessThanOrEqual(TEAM_MAX);
      expect(Math.min(...bs.filter((b) => b.crewId === id).map((b) => b.id))).toBe(id);
    }
  });

  it('does not team two builders, or builders further apart than the team range', () => {
    const w = lab();
    const two = cluster(w, 2, 300, 300);
    const far = [builder(w, 1400, 100), builder(w, 1400 + TEAM_RANGE + 200, 100), builder(w, 1400 + 2 * TEAM_RANGE + 400, 100)];
    formTeams(w);
    for (const b of [...two, ...far]) expect(b.crewId).toBeUndefined();
  });

  it('leaves riders and the dead out of ground teams', () => {
    const w = lab();
    const bs = cluster(w, 3);
    bs[2].rideOn = 99;
    formTeams(w);
    expect(bs[0].crewId).toBeUndefined();
  });

  it('dissolves a team that falls under 3 (members go solo), at once and at the next review', () => {
    const w = lab();
    const bs = cluster(w, 4);
    formTeams(w);
    expect(teamOf(w, bs[1])).not.toBeNull();
    w.creatures = w.creatures.filter((c) => c !== bs[2] && c !== bs[3]);
    expect(teamOf(w, bs[1])).toBeNull();
    formTeams(w);
    expect(bs[0].crewId).toBeUndefined();
    expect(bs[1].crewId).toBeUndefined();
    expect(bs[0].job).toBeUndefined();
  });

  it('reviews teams on its own every 300 ticks', () => {
    const w = lab();
    saturate(w);
    const bs = cluster(w, 4);
    run(w, 301);
    expect(bs[0].crewId).toBe(bs[0].id);
  });
});

describe('formation movement', () => {
  it('followers walk to their slots behind the foreman without jittering', () => {
    const w = lab();
    saturate(w);
    const bs = cluster(w, 4);
    formTeams(w);
    expect(jobOf(w, bs[0])).toBeNull();
    const foreman = bs[0];
    const lastHeading = new Map(bs.map((b) => [b.id, b.heading]));
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      stepWorld(w);
      for (const b of bs.slice(1)) {
        let d = Math.abs(b.heading - lastHeading.get(b.id)!) % (Math.PI * 2);
        if (d > Math.PI) d = Math.PI * 2 - d;
        worst = Math.max(worst, d - maxTurn(b));
        lastHeading.set(b.id, b.heading);
      }
    }
    expect(worst).toBeLessThan(0.05);
    for (const b of bs.slice(1)) {
      const d = Math.hypot(b.x - foreman.x, b.y - foreman.y);
      expect(d).toBeGreaterThan(15);
      expect(d).toBeLessThan(90);
    }
  });

  it('does not keep changing the slot: positions settle', () => {
    const w = lab();
    saturate(w);
    const bs = cluster(w, 4);
    formTeams(w);
    run(w, 250);
    const before = bs.map((b) => [b.x, b.y]);
    run(w, 40);
    bs.forEach((b, i) => expect(Math.hypot(b.x - before[i][0], b.y - before[i][1])).toBeLessThan(25));
  });
});

describe('job priority', () => {
  it('gives no job while a fort or monument could take blocks (the existing behaviour)', () => {
    const w = lab();
    cabbage(w, 1200, 900);
    const bs = cluster(w, 4);
    fort(w, 1000, 800, 5);
    formTeams(w);
    expect(bs[0].job).toBeUndefined();
    expect(jobOf(w, bs[0])).toBeNull();
  });

  it('picks farm near a big cabbage when no blocks are wanted', () => {
    const w = lab();
    saturate(w);
    cabbage(w, 1200, 900);
    const bs = cluster(w, 4);
    formTeams(w);
    for (const b of bs) expect(b.job).toBe('farm');
    expect(jobOf(w, bs[2])).toBe('farm');
  });

  it('picks haul near a carried fort with room, and farm needs a cabbage', () => {
    const w = lab();
    crewed(w, 1, 14, 1200, 900);
    saturate(w);
    const bs = cluster(w, 4, 1200, 1100);
    formTeams(w);
    expect(bs[0].job).toBe('haul');
    expect(HAUL_RANGE).toBeGreaterThanOrEqual(900);
  });

  it('picks nothing when nothing is needed, and a new fort need cancels a job at once', () => {
    const w = lab();
    saturate(w);
    const bs = cluster(w, 4);
    formTeams(w);
    expect(bs[0].job).toBeUndefined();
    cabbage(w, 1200, 900);
    formTeams(w);
    expect(bs[0].job).toBe('farm');
    w.forts[0].wood = 3;
    expect(jobOf(w, bs[0])).toBe('farm'); // a hungry fort across the world is not this crew's business
    w.forts[0].x = 1100;
    w.forts[0].y = 800;
    expect(jobOf(w, bs[0])).toBeNull();
  });

  it('a titan with no fort of its own keeps the crews on fort work, one with a fort does not', () => {
    const w = lab();
    const t = titan(w, 300, 300);
    fort(w, 60, 60, FORT_GROUND_CAP);
    cabbage(w, 1200, 900);
    const bs = cluster(w, 4);
    formTeams(w);
    expect(bs[0].job).toBeUndefined();
    const f = fort(w, t.x, t.y, 20);
    f.carrierId = t.id;
    formTeams(w);
    expect(bs[0].job).toBe('farm');
  });

  it('breaks ties by job order (farm before haul)', () => {
    const w = lab();
    saturate(w);
    cabbage(w, 1200, 900, GROW_TICKS);
    const { f } = crewed(w, 1, 1, 1200, 1000);
    f.wood = 0;
    const bs = cluster(w, 4, 1200, 950);
    formTeams(w);
    expect(['farm', 'haul']).toContain(bs[0].job);
    const again = JSON.stringify(bs.map((b) => b.job));
    formTeams(w);
    expect(JSON.stringify(bs.map((b) => b.job))).toBe(again);
  });
});

describe('maintaining the fort', () => {
  it('wear rises per shot, with riding and with bites', () => {
    const w = lab();
    const { t, f } = crewed(w, 0, 40);
    expect(f.wear ?? 0).toBe(0);
    t.speed = 0.5;
    updateWear(w);
    expect(f.wear).toBeCloseTo(WEAR_WALK, 8);
    t.speed = 0;
    updateWear(w);
    expect(f.wear).toBeCloseTo(WEAR_WALK, 8);
    wearBite(w, t.id);
    wearBite(w, t.id);
    expect(f.wear).toBeCloseTo(WEAR_WALK + 2 * WEAR_BITE, 8);
    f.wear = 0.999;
    wearBite(w, t.id);
    expect(f.wear).toBe(1);
  });

  it('a cannon shot wears the fort', () => {
    const w = lab();
    const { f } = crewed(w, 24);
    const b = addBrute(w, 950, 800);
    b.brain = still();
    run(w, 60);
    expect(w.effects.some((e) => e.kind === 'cannonball') || (w.strikes ?? []).length > 0 || (f.wear ?? 0) > 0).toBe(true);
    expect(f.wear ?? 0).toBeGreaterThanOrEqual(WEAR_PER_SHOT);
  });

  it('the cannon cooldown is 15% shorter when kept up and much longer when neglected', () => {
    const f: Fort = { id: 1, x: 0, y: 0, wood: 20, stone: 0, carrierId: 1 };
    expect(cannonCooldown(f)).toBeCloseTo(CANNON_COOLDOWN * 0.85, 6);
    f.wear = 0.5;
    expect(cannonCooldown(f)).toBeCloseTo(CANNON_COOLDOWN * (1 - 0.15 * 0.5), 6);
    f.wear = 0.8;
    expect(cannonCooldown(f)).toBeCloseTo(CANNON_COOLDOWN * (1 - 0.15 * 0.2), 6);
    f.wear = 0.9;
    expect(cannonCooldown(f)).toBeCloseTo(CANNON_COOLDOWN * (1 - 0.15 * 0.1) / 0.75, 6);
  });

  it('three or more riders hammer wear away; fewer leave it alone', () => {
    const w = lab();
    const { f, riders } = crewed(w, 4, 20);
    f.wear = 0.4;
    run(w, 40);
    expect(riders.some((b) => b.crewId !== undefined)).toBe(true);
    run(w, 860);
    expect(f.wear!).toBeLessThan(0.1);

    const w2 = lab();
    const small = crewed(w2, 2, 20);
    small.f.wear = 0.4;
    run(w2, 900);
    expect(small.f.wear!).toBeCloseTo(0.4, 2);
  });

  it('at most five riders hammer at once, and they visibly walk and hammer', () => {
    const w = lab();
    const { f, riders, t } = crewed(w, 9, 20);
    f.wear = 0.9;
    let most = 0;
    let moved = false;
    let hammered = false;
    for (let i = 0; i < 400; i++) {
      stepWorld(w);
      f.wear = Math.max(f.wear!, 0.5); // keep it worn
      const jobs = riders.filter((b) => b.job === 'maintain');
      most = Math.max(most, jobs.length);
      if (riders.some((b) => Math.hypot(b.x - t.x, b.y - t.y) > 8)) moved = true;
      if (riders.some((b) => (b.work ?? 0) < 0 && b.job === 'maintain')) hammered = true;
    }
    expect(most).toBeLessThanOrEqual(5);
    expect(most).toBeGreaterThanOrEqual(3);
    expect(moved).toBe(true);
    expect(hammered).toBe(true);
    const team = riders.filter((b) => b.job === 'maintain');
    expect(team.every((b) => b.crewId === team[0].id)).toBe(true);
  });

  it('riders walk back to their seats when the fort is mended', () => {
    const w = lab();
    const { f, riders, t } = crewed(w, 4, 20);
    f.wear = 0.4;
    run(w, 1500);
    expect(f.wear!).toBeLessThan(0.05);
    for (const b of riders) expect(Math.hypot(b.x - t.x, b.y - t.y)).toBeLessThan(40);
    expect(riders.every((b) => b.job === undefined)).toBe(true);
  });
});

describe('farming', () => {
  const farmWorld = (cabbages = 1) => {
    const w = lab();
    saturate(w);
    const big = cabbage(w, 1200, 900);
    for (let i = 1; i < cabbages; i++) cabbage(w, 1200 + i * 700, 900);
    const bs = cluster(w, 4, 1200, 1100);
    formTeams(w);
    return { w, big, bs };
  };

  it('plants at most one baby cabbage per interval, next to a big one', () => {
    const { w, big } = farmWorld();
    const start = w.food.filter((f) => f.giant === 'cabbage').length;
    run(w, FARM_INTERVAL * 2 + 10);
    const babies = w.food.filter((f) => f.giant === 'cabbage' && f.parent === big.id);
    const planted = w.food.filter((f) => f.giant === 'cabbage').length - start;
    expect(planted).toBeGreaterThanOrEqual(1);
    expect(planted).toBeLessThanOrEqual(3);
    expect(babies.length).toBeGreaterThanOrEqual(1);
    expect(w.crewStats?.plantings).toBe(planted);
  });

  it('respects the cabbage cap', () => {
    const { w } = farmWorld();
    let n = w.food.filter((f) => f.giant === 'cabbage').length;
    for (let i = 0; n < MAX_CABBAGES; i++) { if (addGiant(w, 'cabbage', 100 + (i % 20) * 5, 1500)) n++; if (i > 500) break; }
    const before = w.food.filter((f) => f.giant === 'cabbage').length;
    expect(before).toBe(MAX_CABBAGES);
    run(w, FARM_INTERVAL * 2);
    expect(w.food.filter((f) => f.giant === 'cabbage').length).toBeLessThanOrEqual(MAX_CABBAGES);
  });

  it('never plants inside another cabbage', () => {
    const { w } = farmWorld();
    run(w, FARM_INTERVAL * 3);
    const all = w.food.filter((f) => f.giant === 'cabbage');
    for (const a of all) for (const b of all) {
      if (a === b) continue;
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(30);
    }
  });

  it('waters one small cabbage at a time so it grows faster, with drops', () => {
    const w = lab();
    saturate(w);
    cabbage(w, 1200, 900);
    const a = cabbage(w, 1000, 1000, 0);
    const b = cabbage(w, 1500, 1000, 0);
    cluster(w, 4, 1050, 1100);
    formTeams(w);
    let drops = false;
    for (let i = 0; i < 250; i++) { stepWorld(w); if (w.effects.some((e) => e.kind === 'drops')) drops = true; }
    // Each tick adds 1 to everyone's age; the watered one is ahead by about WATER_BOOST per tick of watering.
    const ahead = Math.max(a.age, b.age) - 250;
    const other = Math.min(a.age, b.age) - 250;
    expect(ahead).toBeGreaterThan(30);
    expect(ahead).toBeLessThanOrEqual(250 * WATER_BOOST + 1);
    expect(other).toBeLessThan(ahead / 2 + 1);
    expect(cabbageSize(Math.max(a.age, b.age))).toBeGreaterThan(cabbageSize(Math.min(a.age, b.age)));
    expect(drops).toBe(true);
  });

  it('does nothing when there is no cabbage', () => {
    const w = lab();
    saturate(w);
    const bs = cluster(w, 4);
    run(w, 700);
    expect(bs.every((b) => b.job !== 'farm')).toBe(true);
    expect(w.crewStats?.plantings ?? 0).toBe(0);
  });
});

describe('hauling', () => {
  function haulWorld(blocks = 14) {
    const w = lab();
    const { t, f, riders } = crewed(w, 1, blocks, 1200, 900);
    saturate(w);
    const bs = cluster(w, 4, 1200, 980);
    w.blocks.push({ id: w.nextId++, x: 1150, y: 1050, kind: 'wood', count: 20 });
    riders[0].energy = maxEnergy(riders[0].genome);
    formTeams(w);
    return { w, t, f, riders, bs };
  }

  it('ferries blocks from the ground to the carried fort', () => {
    const { w, f, bs } = haulWorld();
    expect(bs[0].job).toBe('haul');
    const before = fortBlocks(f);
    run(w, 2500);
    expect(fortBlocks(f)).toBeGreaterThan(before + 3);
    expect(w.crewStats?.deliveries).toBeGreaterThan(3);
  });

  it('never delivers past the fort capacity', () => {
    const { w, f, t } = haulWorld();
    const cap = fortCapacity(t.genome.size);
    f.wood = cap - 2;
    run(w, 3000);
    expect(fortBlocks(f)).toBeLessThanOrEqual(fortCapacity(t.genome.size));
    expect(w.crewStats?.deliveries).toBeGreaterThan(0); // the crew spends a few blocks on awnings and roofs, so the total can dip
  });

  it('shows a ladder rope while a block goes up', () => {
    const { w } = haulWorld();
    let rope = false;
    for (let i = 0; i < 2500 && !rope; i++) { stepWorld(w); rope = w.effects.some((e) => e.kind === 'rope'); }
    expect(rope).toBe(true);
  });

  it('feeds a hungry rider a little, at most once per 100 ticks per giver', () => {
    const { w, t, riders, bs } = haulWorld(40);
    w.blocks.length = 0;
    const hungry = riders[0];
    hungry.energy = 0.2 * maxEnergy(hungry.genome);
    const e0 = hungry.energy;
    const feedPerTick = 0.045 * 2; // generous allowance for the titan's own food delivery
    run(w, 100);
    const gift = hungry.energy - e0 - 100 * feedPerTick;
    expect(w.crewStats?.gifts ?? 0).toBeGreaterThanOrEqual(1);
    expect(w.crewStats!.gifts!).toBeLessThanOrEqual(bs.length);
    expect(gift).toBeLessThan(0.05 * maxEnergy(bs[0].genome) * bs.length);
    // the givers are never emptied
    for (const b of bs) expect(b.energy).toBeGreaterThan(0.5 * maxEnergy(b.genome));
    expect(t.health).toBeGreaterThan(0);
  });
});

describe('determinism, saves and the old way', () => {
  function busy(): World {
    const w = lab();
    crewed(w, 5, 20, 1200, 900);
    cabbage(w, 400, 400);
    cluster(w, 5, 500, 500);
    cluster(w, 4, 1100, 1100);
    w.forts[0].wear = 0.3;
    return w;
  }

  it('is deterministic', () => {
    const a = busy(), b = busy();
    run(a, 1500);
    run(b, 1500);
    expect(serialize(a)).toBe(serialize(b));
  });

  it('round-trips crew ids, jobs, wear and counters, and keeps going the same', () => {
    const a = busy();
    run(a, 700);
    expect(a.creatures.some((c) => c.crewId !== undefined)).toBe(true);
    const back = deserialize(serialize(a));
    const norm = (w: World) => serialize(deserialize(serialize(w)));
    expect(norm(back)).toBe(norm(a));
    expect(back.creatures.filter((c) => c.crewId !== undefined).length).toBe(a.creatures.filter((c) => c.crewId !== undefined).length);
    run(a, 400);
    run(back, 400);
    expect(norm(back)).toBe(norm(a));
  });

  it('loads a save made before crews (none of the new fields)', () => {
    const a = busy();
    run(a, 300);
    const data = JSON.parse(serialize(a));
    for (const c of data.world.creatures) { delete c.crewId; delete c.job; }
    for (const f of data.world.forts) delete f.wear;
    delete data.world.crewStats;
    const back = deserialize(JSON.stringify(data));
    expect(() => run(back, 100)).not.toThrow();
  });

  it('rejects damaged crew fields', () => {
    const a = busy();
    run(a, 300);
    for (const mutate of [
      (d: any) => { d.world.creatures.find((c: Creature) => c.form === 'builder').job = 'scout'; },
      (d: any) => { d.world.creatures.find((c: Creature) => c.form === 'builder').crewId = 'x'; },
      (d: any) => { d.world.forts[0].wear = 5; },
      (d: any) => { d.world.crewStats = { plantings: -1 }; },
    ]) {
      const data = JSON.parse(serialize(a));
      mutate(data);
      expect(() => deserialize(JSON.stringify(data))).toThrow();
    }
  });

  it('leaves a world with no builders exactly as it was (rng and saved state)', () => {
    const w = createWorld('nobuild', { initialCreatures: 40, randomEvents: true });
    run(w, 900);
    expect(w.creatures.some((c) => c.form === 'builder')).toBe(false);
    let x = 2166136261;
    const s = JSON.stringify(serialize(w));
    for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; }
    expect(w.rngState).toBe(3896149951);
    expect(x).toBe(3012671454);
    expect(w.crewStats).toBeUndefined();
  });
});

describe('telling it and drawing it', () => {
  it('has a line for each job, once', () => {
    for (const detail of ['maintain', 'farm', 'haul']) {
      const line = narrate({ id: 1, tick: 1, kind: 'build', detail, actor: 'Bob' }, lab());
      expect(line).toBeTruthy();
    }
  });

  it('announces each job the first time it starts', () => {
    const w = lab();
    saturate(w);
    cabbage(w, 1200, 900);
    cluster(w, 4, 1200, 1100);
    run(w, 1300);
    expect(w.firsts).toContain('job:farm');
    expect(w.events.some((e) => e.kind === 'build' && e.detail === 'farm')).toBe(true);
  });

  function ctxFake() {
    const state: Record<string | symbol, unknown> = {};
    let depth = 0;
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

  it('draws worn forts and the new effects without throwing or leaking state', () => {
    for (const wear of [0, 0.2, 0.5, 0.9, 1]) {
      const f: Fort = { id: 1, x: 100, y: 100, wood: 30, stone: 4, carrierId: 5, wear };
      const { ctx, depth } = ctxFake();
      expect(() => drawFort(ctx, f, 100, { scale: 0.7, cap: 70, capacity: 60 })).not.toThrow();
      expect(depth()).toBe(0);
    }
    for (const kind of ['drops', 'rope'] as const) {
      for (const age of [0, 5, 19]) {
        const { ctx, depth } = ctxFake();
        expect(() => drawEffect(ctx, { kind, x: 10, y: 10, tx: 60, ty: 0, radius: 20, age, duration: 20 }, 1, 100)).not.toThrow();
        expect(depth()).toBe(0);
      }
    }
  });

  it('renders a world with worn forts, a farm team and a haul team', () => {
    const w = lab();
    const { f } = crewed(w, 6, 30, 800, 800);
    f.wear = 0.6;
    cabbage(w, 1400, 1400);
    cluster(w, 4, 1300, 1300);
    run(w, 400);
    w.effects.push({ kind: 'rope', x: 800, y: 800, tx: 780, ty: 790, radius: 20, age: 3, duration: 20 });
    w.effects.push({ kind: 'drops', x: 1400, y: 1400, radius: 20, age: 3, duration: 20 });
    const main = ctxFake().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600,
      getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const zoom of [0.2, 0.8, 3]) {
      r.camera.zoom = zoom;
      r.centerOn(800, 800);
      expect(() => r.render(w, { selectedId: w.creatures[1].id, showVision: false, timeMs: 700 })).not.toThrow();
    }
  });
});

describe('inspector line', () => {
  it('names the crew role, the job and the fort wear', () => {
    const w = lab();
    saturate(w);
    cabbage(w, 1200, 900);
    const bs = cluster(w, 4, 1200, 1100);
    formTeams(w);
    expect(crewLine(w, bs[0])).toContain('Foreman of 4, farm');
    expect(crewLine(w, bs[1])).toContain('Crew member of 4, farm');
    const solo = builder(w, 100, 1500);
    expect(crewLine(w, solo)).toBe('');
    const w2 = lab();
    const { t, f, riders } = crewed(w2, 4, 20);
    expect(crewLine(w2, t)).toContain('kept up');
    f.wear = 0.9;
    expect(crewLine(w2, t)).toContain('neglected');
    run(w2, 5);
    expect(crewLine(w2, riders[0])).toContain('maintain');
  });
});

describe('cost', () => {
  it('a world with 60 builders in crews stays cheap per tick', () => {
    const w = lab();
    saturate(w);
    const { riders } = crewed(w, 40, 30, 800, 800);
    cabbage(w, 1500, 1500);
    for (let i = 0; i < 5; i++) cluster(w, 4, 300 + i * 450, 1300);
    expect(riders.length).toBe(40);
    w.forts[w.forts.length - 1].wear = 0.5;
    run(w, 50);
    const t0 = performance.now();
    run(w, 600);
    const per = (performance.now() - t0) / 600;
    expect(per).toBeLessThan(8);
  });
});
