import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { builderGenome, hunterGenome, mobNeeded, TITAN_MOVE_COST, moveCostFactor } from '../src/sim/forms';
import { maybeArrival } from '../src/sim/disasters';
import { addCreature, addHunters, addTitan, lifespanTicks, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import {
  HUNTER_AGE, HUNTER_MAX, HUNTER_MIN, HUNTER_SURPLUS, HUNTER_ODDS, HUNTER_TTL, PACK_GATHER, PACK_INTERVAL, PACK_COOLDOWN, PACK_MIN, PACK_SHARE, PACK_TTL, formPack, packNeeded, updatePacks,
} from '../src/sim/packs';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { narrate } from '../src/flavor/narrator';
import { drawCreature, type Pose } from '../src/render/creature';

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
  size: 1, speed: 1, sense: 1, fov: 0.5, diet: 0.9, toxinResist: 0, thermal: 0,
  lifespan: 1, brood: 0.5, sexuality: 0, choosiness: 0.5, hue: 120, pattern: 0.5,
};
function lab(seed = 'packs'): World {
  const w = createWorld(seed, { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
/** A resting titan with a full tank. */
function titan(w: World, x = 1200, y = 800, size?: number): Creature {
  const t = addTitan(w, x, y);
  t.brain = brain({ thrust: -1 });
  if (size) t.genome.size = size;
  t.energy = maxEnergy(t.genome);
  t.goalKind = 'rest'; t.goalUntil = 1e9;
  return t;
}
/** n carnivores at this distance from the titan's centre, spread round it, at this share of their energy. */
function carnivores(w: World, t: Creature, n: number, gap = 200, share = 0.3, genes: Partial<Genome> = {}): Creature[] {
  return Array.from({ length: n }, (_, i) => {
    const genome = { ...GENES, ...genes };
    const a = (i / n) * Math.PI * 2;
    const c = addCreature(w, { x: t.x + Math.cos(a) * gap, y: t.y + Math.sin(a) * gap, genome, brain: brain({ thrust: -1 }) });
    c.energy = maxEnergy(genome) * share;
    c.age = 400;
    return c;
  });
}
/** Moves the clock so the next step is a tick at which this titan is checked for a pack. */
const toForm = (w: World, t: Creature) => { while ((w.tick + 1 + t.id) % PACK_INTERVAL !== 0) w.tick++; };
const inPack = (w: World) => w.creatures.filter((c) => c.pack !== undefined);

describe('titan walking cost', () => {
  it('only titans get the cheaper movement term', () => {
    expect(TITAN_MOVE_COST).toBeLessThan(1);
    expect(moveCostFactor('titan')).toBe(TITAN_MOVE_COST);
    for (const f of ['blob', 'brute', 'dart', 'builder', 'magpie', 'guard'] as const) expect(moveCostFactor(f)).toBe(1);
  });

  it('a size-5 titan walks 1300 units at cruising throttle on at most 35% of its energy', () => {
    const w = lab();
    const t = addTitan(w, 200, 800);
    t.energy = maxEnergy(t.genome);
    t.protected = true;
    t.health = 1;
    t.heading = 0;
    t.goalKind = 'wander'; t.goalX = 1700; t.goalY = 800; t.goalUntil = 1e9;
    const start = t.energy;
    let walked = 0;
    for (let i = 0; i < 4000 && walked < 1300; i++) { const x = t.x, y = t.y; stepWorld(w); walked += Math.hypot(t.x - x, t.y - y); }
    expect(walked).toBeGreaterThanOrEqual(1300);
    expect((start - t.energy) / maxEnergy(t.genome)).toBeLessThan(0.35);
  });
});

describe('a hungry titan and a ready fort', () => {
  const setup = (share: number) => {
    const w = lab();
    const t = addTitan(w, 1200, 800);
    t.brain = brain({ thrust: -1 });
    t.energy = maxEnergy(t.genome) * share;
    t.hungry = true;
    t.heading = 0;
    const fort: Fort = { id: w.nextId++, x: 1900, y: 800, wood: 30, stone: 0, carrierId: null };
    w.forts.push(fort);
    w.food.push({ id: w.nextId++, kind: 'plant', x: 1100, y: 800, energy: 400, toxicity: 0, age: 0 });
    return { w, t, fort };
  };

  it('walks to the fort when it still has a fifth of its energy', () => {
    const { w, t, fort } = setup(0.25);
    run(w, 150);
    expect(Math.hypot(t.x - fort.x, t.y - fort.y)).toBeLessThan(700 - 40);
  });

  it('and loads it from a quarter of its energy', () => {
    const { w, t, fort } = setup(0.25);
    fort.x = t.x + 60; fort.y = t.y;
    run(w, 250);
    expect(fort.carrierId).toBe(t.id);
  });

  it('feeds first when it is nearly empty', () => {
    const { w, t, fort } = setup(0.1);
    run(w, 150);
    expect(Math.hypot(t.x - fort.x, t.y - fort.y)).toBeGreaterThan(700);
  });
});

describe('forming a pack', () => {
  it('needs PACK_MIN hungry carnivores near a titan, and more for a bigger titan', () => {
    expect(packNeeded(3)).toBe(PACK_MIN);
    expect(packNeeded(5)).toBe(Math.ceil(PACK_SHARE * mobNeeded(5)));
    expect(packNeeded(10)).toBe(Math.ceil(PACK_SHARE * mobNeeded(10)));
    const w = lab();
    const t = titan(w, 1200, 800, 3);
    carnivores(w, t, PACK_MIN - 1);
    toForm(w, t);
    stepWorld(w);
    expect(inPack(w)).toHaveLength(0);
    const w2 = lab();
    const t2 = titan(w2, 1200, 800, 3);
    carnivores(w2, t2, PACK_MIN);
    toForm(w2, t2);
    stepWorld(w2);
    expect(inPack(w2)).toHaveLength(PACK_MIN);
    for (const c of inPack(w2)) { expect(c.packTarget).toBe(t2.id); expect(c.packUntil).toBe(w2.tick + PACK_TTL); }
  });

  it('a size-5 titan draws a pack only from seven carnivores', () => {
    for (const [n, formed] of [[6, false], [7, true]] as const) {
      const w = lab();
      const t = titan(w);
      carnivores(w, t, n);
      toForm(w, t);
      stepWorld(w);
      expect(inPack(w).length > 0).toBe(formed);
    }
  });

  it('only forms on the titan\'s own staggered tick, once per PACK_INTERVAL', () => {
    const w = lab();
    const t = titan(w, 1200, 800, 3);
    carnivores(w, t, 6);
    toForm(w, t);
    w.tick++; // now the next step is off the beat
    stepWorld(w);
    expect(inPack(w)).toHaveLength(0);
  });

  it('the leader is the biggest member, ties by lowest id', () => {
    const w = lab();
    const t = titan(w, 1200, 800, 3);
    const group = carnivores(w, t, 6);
    group[3].genome.size = 1.5;
    toForm(w, t);
    stepWorld(w);
    expect(inPack(w).every((c) => c.pack === group[3].id)).toBe(true);
    const w2 = lab();
    const t2 = titan(w2, 1200, 800, 3);
    const g2 = carnivores(w2, t2, 6);
    toForm(w2, t2);
    stepWorld(w2);
    expect(inPack(w2).every((c) => c.pack === g2[0].id)).toBe(true);
  });

  it('sated carnivores and plant eaters do not join', () => {
    const w = lab();
    const t = titan(w, 1200, 800, 3);
    carnivores(w, t, 4);
    carnivores(w, t, 5, 200, 0.8); // sated
    carnivores(w, t, 5, 200, 0.3, { diet: 0.3 }); // herbivores
    toForm(w, t);
    stepWorld(w);
    expect(inPack(w)).toHaveLength(0);
  });

  it('a titan out of range draws no pack', () => {
    const w = lab();
    const t = titan(w, 1200, 800, 3);
    carnivores(w, t, 8, radiusOf(t.genome) + PACK_GATHER + 80);
    toForm(w, t);
    stepWorld(w);
    expect(inPack(w)).toHaveLength(0);
    const w2 = lab();
    const t2 = titan(w2, 1200, 800, 3);
    carnivores(w2, t2, 8, radiusOf(t2.genome) + PACK_GATHER - 40);
    toForm(w2, t2);
    stepWorld(w2);
    expect(inPack(w2)).toHaveLength(8);
  });

  it('members already in a pack are not taken by another titan', () => {
    const w = lab();
    const a = titan(w, 600, 800, 3);
    const b = titan(w, 1800, 800, 3);
    const group = carnivores(w, a, 6);
    formPack(w, group, b, PACK_TTL, false);
    toForm(w, a);
    stepWorld(w);
    expect(inPack(w).every((c) => c.packTarget === b.id)).toBe(true);
  });

  it('the same titan does not draw another pack for a while', () => {
    const w = lab();
    const t = titan(w, 1200, 800, 3);
    const first = carnivores(w, t, 6);
    toForm(w, t);
    stepWorld(w);
    expect(inPack(w)).toHaveLength(6);
    for (const c of first) { delete c.pack; delete c.packTarget; delete c.packUntil; }
    const next = carnivores(w, t, 6);
    w.tick += PACK_INTERVAL * 5;
    toForm(w, t);
    stepWorld(w);
    expect(next.some((c) => c.pack !== undefined)).toBe(false);
    w.tick += PACK_COOLDOWN;
    toForm(w, t);
    stepWorld(w);
    expect(next.every((c) => c.pack !== undefined)).toBe(true);
  });

  it('announces a new pack once', () => {
    const w = lab();
    const t = titan(w, 1200, 800, 3);
    carnivores(w, t, 6);
    toForm(w, t);
    stepWorld(w);
    run(w, 3 * PACK_INTERVAL);
    expect(w.events.filter((e) => e.kind === 'pack')).toHaveLength(1);
  });

  it('is deterministic', () => {
    const go = () => {
      const w = lab('det');
      const t = titan(w);
      t.protected = true;
      carnivores(w, t, 12);
      run(w, 400);
      return serialize(w);
    };
    expect(go()).toBe(go());
  });
});

describe('hunting', () => {
  it('members walk up to the titan and stay committed to it', () => {
    const w = lab();
    const t = titan(w);
    t.protected = true;
    const group = carnivores(w, t, 10);
    toForm(w, t);
    stepWorld(w);
    const before = group.map((c) => Math.hypot(c.x - t.x, c.y - t.y));
    run(w, 100);
    group.forEach((c, i) => { if (c.pack !== undefined) expect(Math.hypot(c.x - t.x, c.y - t.y)).toBeLessThan(before[i] - 40); });
    expect(group.filter((c) => c.packTarget === t.id).length).toBeGreaterThanOrEqual(3);
  });

  it('twelve hungry carnivores kill a lone size-5 titan, and the death is a mobbing', () => {
    const w = lab();
    const t = titan(w);
    carnivores(w, t, 12, 200, 0.2);
    run(w, 1500);
    expect(w.creatures.includes(t)).toBe(false);
    expect(w.lineage[t.id].cause).toBe('mobbed');
  });

  it('a pack of carnivores too small for the titan leaves it alone', () => {
    const w = lab();
    const t = titan(w);
    carnivores(w, t, 6, 200, 0.2);
    run(w, 600);
    expect(t.health).toBeGreaterThan(0.9);
    expect(inPack(w)).toHaveLength(0);
  });

  it('a crewed titan with a fort full of cannons shoots pack members', () => {
    const w = lab();
    const t = titan(w);
    t.protected = true;
    const fort: Fort = { id: w.nextId++, x: t.x, y: t.y, wood: 40, stone: 0, carrierId: t.id };
    w.forts.push(fort);
    for (let i = 0; i < 3; i++) {
      const b = addCreature(w, { x: t.x, y: t.y, form: 'builder', genome: builderGenome(GENES), brain: brain({ thrust: -1 }) });
      b.rideOn = t.id;
      b.energy = maxEnergy(b.genome);
    }
    const group = carnivores(w, t, 20, 200, 0.2);
    run(w, 1200);
    const shot = w.events.filter((e) => e.kind === 'kill' && e.detail === 'cannon').length;
    expect(shot).toBeGreaterThan(0);
    expect(group.some((c) => !w.creatures.includes(c))).toBe(true);
  });
});

describe('disbanding', () => {
  const formed = () => {
    const w = lab();
    const t = titan(w);
    t.protected = true;
    const group = carnivores(w, t, 10);
    formPack(w, group, t, PACK_TTL, false);
    return { w, t, group };
  };

  it('when the titan dies', () => {
    const { w, t, group } = formed();
    w.creatures.splice(w.creatures.indexOf(t), 1);
    updatePacks(w);
    expect(group.some((c) => c.pack !== undefined)).toBe(false);
  });

  it('when the time runs out', () => {
    const { w, group } = formed();
    w.tick = group[0].packUntil!;
    updatePacks(w);
    expect(group.some((c) => c.pack !== undefined || c.packTarget !== undefined || c.packUntil !== undefined)).toBe(false);
  });

  it('when fewer than three members remain', () => {
    const { w, group } = formed();
    for (const c of group.slice(2)) w.creatures.splice(w.creatures.indexOf(c), 1);
    updatePacks(w);
    expect(group.slice(0, 2).some((c) => c.pack !== undefined)).toBe(false);
  });

  it('a member that has eaten its fill leaves, the rest hunt on', () => {
    const { w, group } = formed();
    group[0].energy = maxEnergy(group[0].genome) * 0.9;
    updatePacks(w);
    expect(group[0].pack).toBeUndefined();
    expect(group.slice(1).every((c) => c.pack !== undefined)).toBe(true);
  });
});

describe('titan hunters', () => {
  const arrivalWorld = (age = HUNTER_AGE) => {
    const w = lab('hunters');
    const t = titan(w, 1200, 800);
    t.age = age;
    t.protected = true;
    w.tick = 1200;
    return { w, t };
  };
  const tries = (w: World, n: number, keep: Creature[]) => {
    let arrivals = 0;
    for (let i = 0; i < n; i++) {
      w.creatures = [...keep];
      w.events = [];
      w.rngState = (Math.imul(i + 1, 2654435761) >>> 0) || 1;
      maybeArrival(w);
      if (w.creatures.some((c) => c.hunter)) arrivals++;
    }
    return arrivals;
  };

  it('arrive about HUNTER_ODDS of the time when a titan is old enough', () => {
    const { w, t } = arrivalWorld();
    const n = 3000;
    const arrivals = tries(w, n, [t]);
    expect(arrivals / n).toBeGreaterThan(HUNTER_ODDS * 0.5);
    expect(arrivals / n).toBeLessThan(HUNTER_ODDS * 1.6);
  });

  it('never arrive for a titan that is too young, or off the arrival beat, or while a pack hunts', () => {
    const young = arrivalWorld(HUNTER_AGE - 1);
    expect(tries(young.w, 1500, [young.t])).toBe(0);
    const off = arrivalWorld();
    off.w.tick = 1201;
    expect(tries(off.w, 1500, [off.t])).toBe(0);
    const busy = arrivalWorld();
    const [bait] = carnivores(busy.w, busy.t, 1);
    bait.pack = bait.id; bait.packTarget = busy.t.id; bait.packUntil = 1e9;
    expect(tries(busy.w, 1500, [busy.t, bait])).toBe(0);
  });

  const party = () => {
    const { w, t } = arrivalWorld();
    for (let i = 0; i < 400 && !w.creatures.some((c) => c.hunter); i++) {
      w.creatures = [t];
      w.rngState = i + 1;
      maybeArrival(w);
    }
    return { w, t, hunters: w.creatures.filter((c) => c.hunter) };
  };

  it('come as a flagged, boosted pack already hunting the titan', () => {
    const { w, t, hunters } = party();
    expect(hunters.length).toBeGreaterThanOrEqual(HUNTER_MIN);
    for (const h of hunters) {
      expect(h.form).toBe('blob');
      expect(h.genome).toMatchObject({ size: 1.4, speed: 1.3, diet: 1, toxinResist: 0.8, sense: 2 });
      expect(h.packTarget).toBe(t.id);
      expect(h.pack).toBe(hunters[0].id);
      expect(h.packUntil).toBe(w.tick + HUNTER_TTL);
      expect(Math.hypot(h.x - t.x, h.y - t.y)).toBeGreaterThan(500);
    }
    expect(w.events.some((e) => e.kind === 'arrival' && e.detail === 'hunters')).toBe(true);
  });

  it('keep going when full, never breed and die of old age well within a normal life', () => {
    const { w, hunters } = party();
    expect(lifespanTicks(hunters[0])).toBeLessThanOrEqual(3000);
    hunters[0].energy = maxEnergy(hunters[0].genome);
    updatePacks(w);
    expect(hunters[0].pack).toBeDefined();
    const hunt = hunterGenome(GENES);
    expect(hunt.diet).toBe(1);
    const before = w.creatures.length;
    for (const h of hunters) { h.age = 500; h.breedCooldown = 0; h.energy = maxEnergy(h.genome); h.packUntil = 0; }
    run(w, 200);
    expect(w.creatures.filter((c) => c.hunter).length).toBeLessThanOrEqual(hunters.length);
    expect(w.creatures.length).toBeLessThanOrEqual(before);
  });

  it('size up with the titan and respect the creature cap', () => {
    const w = lab();
    w.settings.maxCreatures = 12;
    const big = titan(w, 1200, 800, 12);
    expect(addHunters(w, 100, 100, 30)).toHaveLength(11);
    expect(w.creatures.length).toBeLessThanOrEqual(12);
    void big;
    const w2 = lab();
    const t2 = titan(w2, 1200, 800, 12);
    t2.age = HUNTER_AGE;
    w2.tick = 1200;
    for (let i = 0; i < 400 && !w2.creatures.some((c) => c.hunter); i++) { w2.creatures = [t2]; w2.rngState = i + 1; maybeArrival(w2); }
    expect(w2.creatures.filter((c) => c.hunter).length).toBeGreaterThanOrEqual(Math.min(HUNTER_MAX, Math.ceil(HUNTER_SURPLUS * mobNeeded(12))));
  });

  it('do not arrive when the world is full', () => {
    const { w, t } = arrivalWorld();
    w.settings.maxCreatures = 5;
    expect(tries(w, 1500, [t])).toBe(0);
  });
});

describe('narration, saves and drawing', () => {
  it('has lines for hunters and for packs', () => {
    const w = lab();
    const seen = new Set<string>();
    for (let i = 1; i <= 80; i++) {
      const line = narrate({ id: i, tick: 1, kind: 'arrival', detail: 'hunters', target: 'Gerald the Vast' }, w);
      expect(line).toBeTruthy();
      expect(line).not.toMatch(/\{|undefined/);
      seen.add(line!);
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    const lines = new Set<string>();
    for (let i = 1; i <= 80; i++) {
      const line = narrate({ id: i, tick: 1, kind: 'pack', detail: 'formed', actor: 'Ned', target: 'Gerald the Vast' }, w);
      expect(line).toBeTruthy();
      expect(line).not.toMatch(/\{|undefined/);
      lines.add(line!);
    }
    expect(lines.size).toBeGreaterThanOrEqual(3);
  });

  it('saves and loads pack fields and the hunter flag', () => {
    const w = lab();
    const t = titan(w);
    const group = addHunters(w, 300, 300, 4);
    formPack(w, group, t, PACK_TTL, true);
    const back = deserialize(serialize(w));
    const h = back.creatures.find((c) => c.id === group[1].id)!;
    expect(h.hunter).toBe(true);
    expect(h.pack).toBe(group[0].id);
    expect(h.packTarget).toBe(t.id);
    expect(h.packUntil).toBe(group[1].packUntil);
    expect(back.events.some((e) => e.kind === 'pack')).toBe(true);
    expect(serialize(back)).toBe(serialize(w));
  });

  it('loads an old save without any pack fields', () => {
    const w = lab();
    titan(w);
    carnivores(w, w.creatures[0], 3);
    const back = deserialize(serialize(w));
    for (const c of back.creatures) { expect(c.pack).toBeUndefined(); expect(c.hunter).toBeUndefined(); }
    expect(() => run(back, 120)).not.toThrow();
  });

  it('draws a hunter without throwing', () => {
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? {} : () => ({ addColorStop() {} })), set: () => true }) as unknown as CanvasRenderingContext2D;
    const g = hunterGenome(GENES);
    for (const lod of [0, 1, 2] as const) {
      const p: Pose = { r: 20, heading: 0.3, phase: 1, gait: 0.5, mood: 'attacking', lod, youth: 0, health: 1, form: 'blob', seed: 4, hunger: 0.2, age01: 0.2 };
      expect(() => drawCreature(ctx, g, p, {})).not.toThrow();
    }
  });
});

describe('performance', () => {
  it('pack bookkeeping stays cheap with many creatures and several titans', () => {
    const w = lab();
    for (let i = 0; i < 4; i++) titan(w, 300 + i * 500, 800, 5).protected = true;
    for (let i = 0; i < 600; i++) {
      const c = addCreature(w, { x: 20 + (i * 37) % 2300, y: 20 + (i * 91) % 1500, genome: GENES, brain: brain({ thrust: -1 }) });
      c.energy = maxEnergy(c.genome) * 0.3;
    }
    const start = performance.now();
    for (let i = 0; i < 240; i++) { w.tick++; updatePacks(w); }
    expect(performance.now() - start).toBeLessThan(500);
  });
});
