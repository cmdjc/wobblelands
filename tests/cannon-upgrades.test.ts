import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import { CANNON_RANGE, CANNON_TITAN_DAMAGE, cannonCooldown, strikeCannon } from '../src/sim/cannons';
import { updateCrew } from '../src/sim/crew';
import { READY_BLOCKS, fortBlocks } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, killCreature, maxEnergy } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { tribeOf } from '../src/sim/tribe';
import {
  UPGRADE_INTERVAL, armorFactor, buyUpgrade, canUpgrade, halveUpgrades, levelOf, rangeFactor, reloadFactor, titanArmor,
  updateUpgrades, upgradeCost, upgradeGate, wantedTrack,
} from '../src/sim/upgrades';
import { narrate } from '../src/flavor/narrator';
import { createRenderer } from '../src/render/renderer';
import { drawCannons } from '../src/render/fort';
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
function lab(rivals = false): World {
  const w = createWorld('upgrades', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  if (rivals) w.rivals = { arrived: 0, name: 'Redfern' };
  return w;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
function crewed(w: World, x: number, y: number, blocks: number, tribe = 0, riders = 4, size = 5) {
  const t = addTitan(w, x, y, tribe ? { tribe } : {});
  t.brain = still();
  t.genome.size = size;
  t.baseSize = size;
  t.energy = maxEnergy(t.genome);
  t.age = 400;
  const f: Fort = { id: w.nextId++, x, y, wood: blocks, stone: 0, carrierId: t.id, ...(tribe ? { tribe } : {}) };
  w.forts.push(f);
  const crew = Array.from({ length: riders }, (_, i) => {
    const b = addCreature(w, { x: x + i, y, form: 'builder', genome: builderGenome(GENES), brain: still(), ...(tribe ? { tribe } : {}) });
    b.energy = maxEnergy(b.genome); b.age = 400; b.rideOn = t.id;
    return b;
  });
  return { t, f, crew };
}
const lvl = (f: Fort, r: number, s: number, a: number) => { f.upgrades = { range: r, rate: s, armor: a }; };

describe('levels', () => {
  it('range +15%, reload -12%, armor -12% per level', () => {
    const f: Fort = { id: 1, x: 0, y: 0, wood: 40, stone: 0, carrierId: null };
    expect(rangeFactor(f)).toBe(1);
    const base = cannonCooldown(f);
    for (let n = 0; n <= 4; n++) {
      lvl(f, n, n, n);
      expect(CANNON_RANGE * rangeFactor(f)).toBeCloseTo(220 * (1 + 0.15 * n));
      expect(cannonCooldown(f)).toBeCloseTo(base * (1 - 0.12 * n));
      expect(CANNON_TITAN_DAMAGE * armorFactor(f)).toBeCloseTo(0.04 * (1 - 0.12 * n));
    }
    expect(CANNON_RANGE * rangeFactor(f)).toBeCloseTo(352);
    expect(reloadFactor(f)).toBeCloseTo(0.52);
  });
  it('an absent upgrades field means level 0', () => {
    expect(levelOf({ id: 1, x: 0, y: 0, wood: 1, stone: 0, carrierId: null }, 'armor')).toBe(0);
  });
  it('armor cuts the damage a cannonball does to the carrying titan, and only that', () => {
    const w = lab(true);
    const a = crewed(w, 1000, 800, 30, 0);
    const b = crewed(w, 1100, 800, 30, 1);
    lvl(a.f, 0, 0, 4);
    a.t.health = 1;
    strikeCannon({ world: w, creatures: undefined, causes: new Map() } as never, { kind: 'cannon', x: a.t.x, y: a.t.y, targetId: a.t.id, shooterId: b.t.id, gunnerId: b.t.id, tribe: 1, due: 0 });
    expect(1 - a.t.health).toBeCloseTo(0.04 * 0.52);
    expect(titanArmor(w, b.t.id)).toBe(1);
  });
});

describe('cost and gates', () => {
  it('level n costs 3n blocks and the gates are 12, 12, 24, 30', () => {
    expect([1, 2, 3, 4].map(upgradeCost)).toEqual([3, 6, 9, 12]);
    expect([1, 2, 3, 4].map(upgradeGate)).toEqual([12, 12, 24, 30].map((n, i) => (i === 0 ? READY_BLOCKS : n)));
    // a maxed track is 30 blocks
    expect([1, 2, 3, 4].reduce((s, n) => s + upgradeCost(n), 0)).toBe(30);
  });
  it('buying takes blocks from the fort and keeps it at READY_BLOCKS', () => {
    const f: Fort = { id: 1, x: 0, y: 0, wood: 10, stone: 5, carrierId: 1 };
    expect(canUpgrade(f, 'range')).toBe(true);
    expect(buyUpgrade(f, 'range')).toBe(1);
    expect(fortBlocks(f)).toBe(12);
    expect(canUpgrade(f, 'rate')).toBe(false); // 12 - 3 would drop below READY_BLOCKS
    expect(buyUpgrade(f, 'rate')).toBe(0);
    expect(fortBlocks(f)).toBe(12);
  });
  it('size gates hold levels 3 and 4 back', () => {
    const f: Fort = { id: 1, x: 0, y: 0, wood: 23 + 9, stone: 0, carrierId: 1 };
    lvl(f, 2, 0, 0);
    f.wood = 23;
    expect(canUpgrade(f, 'range')).toBe(false); // gate 24
    f.wood = 24;
    expect(canUpgrade(f, 'range')).toBe(true);
    lvl(f, 3, 0, 0);
    f.wood = 29;
    expect(canUpgrade(f, 'range')).toBe(false); // gate 30
    f.wood = 30;
    expect(canUpgrade(f, 'range')).toBe(true);
    lvl(f, 4, 0, 0);
    expect(canUpgrade(f, 'range')).toBe(false); // no level 5
  });
});

describe('builders buy from need', () => {
  const atCheck = (w: World, f: Fort) => { while ((w.tick + f.id) % UPGRADE_INTERVAL !== 0) w.tick++; };
  it('a crewed fort with spare blocks buys one level per check, a short one does not', () => {
    const w = lab();
    const rich = crewed(w, 800, 800, 80); // size 5 holds 70: ten spare
    const poor = crewed(w, 2000, 800, 70); // exactly full: nothing spare
    atCheck(w, rich.f);
    updateUpgrades(w);
    expect(Object.values(rich.f.upgrades ?? {}).reduce((s, n) => s + n, 0)).toBe(1);
    expect(fortBlocks(rich.f)).toBe(77);
    atCheck(w, poor.f);
    updateUpgrades(w);
    expect(poor.f.upgrades).toBeUndefined();
    expect(fortBlocks(poor.f)).toBe(70);
  });
  it('nothing happens with nobody aboard', () => {
    const w = lab();
    const { f, crew } = crewed(w, 800, 800, 30);
    for (const b of crew) b.rideOn = null;
    atCheck(w, f);
    updateUpgrades(w);
    expect(f.upgrades).toBeUndefined();
  });
  it('armor first after the titan was hit, range and rate after a duel shot, else the weakest in turn', () => {
    const w = lab();
    const { f } = crewed(w, 800, 800, 60);
    w.tick = 1000;
    expect(wantedTrack(w, f)).toBe('range'); // nothing happened: weakest, ties range, rate, armor
    f.battle = { hit: 900 };
    expect(wantedTrack(w, f)).toBe('armor');
    lvl(f, 0, 0, 1);
    f.battle = { shot: 900 };
    expect(wantedTrack(w, f)).toBe('range');
    f.battle = { hit: -5000 };
    lvl(f, 1, 0, 0);
    expect(wantedTrack(w, f)).toBe('rate');
    lvl(f, 1, 1, 0);
    expect(wantedTrack(w, f)).toBe('armor');
  });
  it('a cannon hit on a titan is noted, and the first upgrade is announced once', () => {
    const w = lab(true);
    const a = crewed(w, 1000, 800, 80, 0);
    const b = crewed(w, 1100, 800, 80, 1);
    strikeCannon({ world: w, creatures: undefined, causes: new Map() } as never, { kind: 'cannon', x: a.t.x, y: a.t.y, targetId: a.t.id, shooterId: b.t.id, gunnerId: b.t.id, tribe: 1, due: 0 });
    expect(a.f.battle?.hit).toBe(w.tick);
    expect(b.f.battle?.shot).toBe(w.tick);
    atCheckAll(w);
    updateUpgrades(w);
    w.tick += UPGRADE_INTERVAL;
    updateUpgrades(w);
    const ev = w.events.filter((e) => e.kind === 'build' && e.detail === 'upgrade');
    expect(ev.length).toBe(1);
    expect(narrate(ev[0]!, w)!.length).toBeGreaterThan(10);
  });
  function atCheckAll(w: World) { for (const f of w.forts) while ((w.tick + f.id) % UPGRADE_INTERVAL !== 0) w.tick++; }
});

describe('loss', () => {
  const slay = (w: World, t: Creature) => { t.health = 0; killCreature(w, t, 'rival'); updateCrew(w); };
  it('halving rounds down per track', () => {
    const f: Fort = { id: 1, x: 0, y: 0, wood: 40, stone: 0, carrierId: null, upgrades: { range: 4, rate: 3, armor: 1 } };
    halveUpgrades(f);
    expect(f.upgrades).toEqual({ range: 2, rate: 1, armor: 0 });
  });
  it('an enemy capture keeps half, a same-tribe handover keeps all, a topple loses all', () => {
    const w = lab(true);
    const old = crewed(w, 1000, 800, 30, 0, 4);
    lvl(old.f, 4, 3, 1);
    const foe = crewed(w, 1300, 800, 0, 1, 0);
    w.forts.splice(w.forts.indexOf(foe.f), 1); // the rival titan is free
    slay(w, old.t);
    expect(tribeOf(old.f)).toBe(1);
    expect(old.f.upgrades).toEqual({ range: 2, rate: 1, armor: 0 });

    const w2 = lab(true);
    const a = crewed(w2, 1000, 800, 30, 0, 4);
    lvl(a.f, 4, 3, 1);
    const friend = addTitan(w2, 1300, 800);
    friend.brain = still(); friend.genome.size = 5; friend.age = 400; friend.energy = maxEnergy(friend.genome);
    slay(w2, a.t);
    expect(a.f.carrierId).toBe(friend.id);
    expect(a.f.upgrades).toEqual({ range: 4, rate: 3, armor: 1 });

    const w3 = lab(true);
    const c = crewed(w3, 1000, 800, 30, 0, 4);
    lvl(c.f, 4, 3, 1);
    slay(w3, c.t);
    expect(w3.forts.includes(c.f)).toBe(false);
  });
});

describe('determinism and saves', () => {
  const build = () => {
    const w = lab(true);
    const a = crewed(w, 1000, 800, 90, 0, 6);
    crewed(w, 1200, 800, 90, 1, 6);
    a.f.battle = { hit: 1 };
    return w;
  };
  it('two worlds stay identical', () => {
    const a = build(), b = build();
    run(a, 1500); run(b, 1500);
    expect(JSON.stringify(a.forts)).toBe(JSON.stringify(b.forts));
    expect(a.forts.some((f) => f.upgrades)).toBe(true);
  });
  it('round trips through a save, and an old save with no upgrades loads at level 0', () => {
    const w = build();
    run(w, 1000);
    const back = deserialize(serialize(w));
    expect(back.forts.map((f) => [f.upgrades, f.battle])).toEqual(JSON.parse(JSON.stringify(w.forts.map((f) => [f.upgrades, f.battle]))));
    const old = JSON.parse(serialize(w));
    for (const f of old.world.forts) { delete f.upgrades; delete f.battle; }
    for (const e of old.world.effects) delete e.tier;
    const loaded = deserialize(JSON.stringify(old));
    expect(loaded.forts.every((f) => levelOf(f, 'range') === 0)).toBe(true);
  });
  it('rejects a level outside 0..4', () => {
    const w = build();
    w.forts[0].upgrades = { range: 9, rate: 0, armor: 0 };
    expect(() => deserialize(serialize(w))).toThrow();
  });
});

describe('inspector and drawing', () => {
  it('the titan line lists the fort levels', () => {
    const w = lab();
    const { t, f } = crewed(w, 800, 800, 30);
    expect(crewLine(w, t)).not.toContain('cannons');
    lvl(f, 2, 1, 3);
    expect(crewLine(w, t)).toContain('cannons: range 2, rate 1, armor 3');
  });
  function fakeCtx() {
    const state: Record<string | symbol, unknown> = {};
    let depth = 0;
    const ctx = new Proxy(state, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return (...args: unknown[]) => {
          for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
          if (prop === 'save') depth++;
          if (prop === 'restore') depth--;
          if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
          return undefined;
        };
      },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, depth: () => depth };
  }
  it.each([0, 4])('draws level-%i cannons at both zooms without leaking state', (n) => {
    const f: Fort = { id: 1, x: 0, y: 0, wood: 40, stone: 0, carrierId: 5, shots: [100], upgrades: { range: n, rate: n, armor: n } };
    for (const zoom of [0.2, 2]) {
      const { ctx, depth } = fakeCtx();
      expect(() => drawCannons(ctx, f, 100, 100, 45, 3, 101, 0, false, false, zoom)).not.toThrow();
      expect(depth()).toBe(0);
    }
  });
  it('renders an upgraded fort with tiered cannonballs', () => {
    const w = lab();
    const { t, f } = crewed(w, 800, 800, 40);
    lvl(f, 4, 4, 4);
    w.effects.push({ kind: 'cannonball', x: t.x, y: t.y, tx: 1000, ty: 800, radius: 5, age: 9, duration: 10, tier: 4 });
    const main = fakeCtx().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600, getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const zoom of [0.2, 0.8, 3]) {
      r.camera.zoom = zoom;
      r.centerOn(850, 800);
      expect(() => r.render(w, { selectedId: null, showVision: false, timeMs: 700 })).not.toThrow();
    }
  });
});

describe('a level-4 fort in a duel', () => {
  function duel(levels: [number, number, number]) {
    const w = lab(true);
    const a = crewed(w, 1000, 800, 30, 0, 6);
    const b = crewed(w, 1000 + 400, 800, 30, 1, 6);
    lvl(a.f, ...levels);
    // Fix the blocks so upkeep and upgrades do not decide the outcome.
    return { w, a, b };
  }
  it('beats a level-0 fort with an otherwise equal setup', () => {
    const { w, a, b } = duel([4, 4, 4]);
    for (let i = 0; i < 4000 && a.t.health > 0 && b.t.health > 0 && w.creatures.includes(a.t) && w.creatures.includes(b.t); i++) stepWorld(w);
    const ha = w.creatures.includes(a.t) ? a.t.health : 0, hb = w.creatures.includes(b.t) ? b.t.health : 0;
    console.log('duel lvl4 vs lvl0 health after', w.tick, ha.toFixed(3), hb.toFixed(3));
    expect(ha).toBeGreaterThan(hb);
  });
  it('wins on rate and armor alone when range is equal and both sides are inside it', () => {
    const w = lab(true);
    const a = crewed(w, 1000, 800, 30, 0, 6);
    const b = crewed(w, 1250, 800, 30, 1, 6);
    lvl(a.f, 0, 4, 4);
    for (let i = 0; i < 6000 && w.creatures.includes(a.t) && w.creatures.includes(b.t); i++) stepWorld(w);
    const ha = w.creatures.includes(a.t) ? a.t.health : 0, hb = w.creatures.includes(b.t) ? b.t.health : 0;
    console.log('duel rate+armor 4 vs 0, after', w.tick, ha.toFixed(3), hb.toFixed(3));
    expect(ha).toBeGreaterThan(hb);
  });
  it('the mirror setup (level 4 on the rivals) favours the rivals', () => {
    const w = lab(true);
    const a = crewed(w, 1000, 800, 30, 0, 6);
    const b = crewed(w, 1400, 800, 30, 1, 6);
    lvl(b.f, 4, 4, 4);
    for (let i = 0; i < 4000 && w.creatures.includes(a.t) && w.creatures.includes(b.t); i++) stepWorld(w);
    const ha = w.creatures.includes(a.t) ? a.t.health : 0, hb = w.creatures.includes(b.t) ? b.t.health : 0;
    expect(hb).toBeGreaterThan(ha);
  });
});
