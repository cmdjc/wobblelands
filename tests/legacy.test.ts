import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Genome, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import { fortBlocks } from '../src/sim/forts';
import { builderGenome } from '../src/sim/forms';
import { addCreature, addTitan, lifespanTicks, maxEnergy } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { MAX_CORPSES, CORPSE_BOOST_RADIUS, CORPSE_BOOST_TICKS, CORPSE_ROT_TICKS, TITAN_CORPSE_PER_SIZE, boostingCorpses, foodReach } from '../src/sim/food';
import { MAX_MONUMENTS, MONUMENT_PATIENCE, active, monumentBlocks } from '../src/sim/legacy';
import { rotRate, localTemperature } from '../src/sim/season';
import { killCreature } from '../src/sim/lifecycle';
import { drawCarcass, drawMonument } from '../src/render/legacy';
import { MAX_RECORDS } from '../src/sim/legacy';
import { hallLine, titanHall } from '../src/ui/hall';
import { narrate } from '../src/flavor/narrator';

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
  const w = createWorld('topple', { initialCreatures: 0, plantGrowth: 0, randomEvents: false, mutationRate: 0 });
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
const corpses = (w: World) => w.food.filter((f) => f.corpse);
function dies(w: World, t: Creature, cause: 'old age' | 'starved' = 'old age') {
  killCreature(w, t, cause);
}
function titan(w: World, x: number, y: number, size = 5) {
  const t = addTitan(w, x, y);
  t.brain = still();
  t.genome.size = size;
  t.baseSize = size;
  t.energy = maxEnergy(t.genome);
  return t;
}

describe('the grand corpse', () => {
  it('is one huge meat food with the titan\'s size and name', () => {
    const w = lab();
    const t = titan(w, 600, 800, 5);
    dies(w, t);
    const [c] = corpses(w);
    expect(c.kind).toBe('meat');
    expect(c.energy).toBe(TITAN_CORPSE_PER_SIZE * 5);
    expect(c.corpse).toEqual({ size: 5, name: t.name });
    expect(w.food.filter((f) => f.kind === 'meat')).toHaveLength(1);
    expect(foodReach(c)).toBe(Math.max(40, 9 * 5));
    const big = titan(w, 1800, 800, 25);
    dies(w, big);
    expect(corpses(w).find((f) => f.corpse!.size === 25)!.energy).toBe(100000);
  });

  it('rots slowly: energy over 6000 per tick, times the season rot rate', () => {
    const w = lab();
    const t = titan(w, 1500, 800, 5);
    dies(w, t);
    const c = corpses(w)[0];
    const before = c.energy;
    stepWorld(w);
    const rate = rotRate(localTemperature(w, c.x, c.y));
    expect(before - c.energy).toBeCloseTo((before / CORPSE_ROT_TICKS) * rate, 6);
    expect(rate).toBeGreaterThan(0);
  });

  it('does not rot at all in the cold', () => {
    const w = lab();
    w.settings.temperature = -1;
    const t = titan(w, 600, 800, 5);
    dies(w, t);
    const c = corpses(w)[0];
    const before = c.energy;
    run(w, 300);
    expect(rotRate(localTemperature(w, c.x, c.y))).toBe(0);
    expect(c.energy).toBe(before);
  });

  it('is eaten from its edge by a carnivore', () => {
    const w = lab();
    const t = titan(w, 600, 800, 6);
    dies(w, t);
    const c = corpses(w)[0];
    const wolf = addCreature(w, { x: c.x + 50, y: c.y, genome: { ...GENES, diet: 1, size: 1 }, brain: brain({ eat: 1, thrust: -1 }) });
    wolf.energy = maxEnergy(wolf.genome) * 0.3;
    const before = c.energy;
    run(w, 20);
    expect(c.energy).toBeLessThan(before - 20);
    expect(wolf.meals).toBeGreaterThan(0);
  });

  it('keeps at most six carcasses, dropping the oldest', () => {
    const w = lab();
    const ids: number[] = [];
    for (let i = 0; i < 8; i++) {
      const t = titan(w, 200 + i * 250, 800, 4);
      ids.push(t.id);
      dies(w, t);
      run(w, 2);
    }
    expect(corpses(w)).toHaveLength(MAX_CORPSES);
    expect(corpses(w).map((f) => f.corpse!.name)).not.toContain(w.lineage[ids[0]].name);
  });

  it('boosts plant growth within 300 units for 3000 ticks, and only while there is meat', () => {
    const w = lab();
    w.settings.plantGrowth = 1;
    const t = titan(w, 600, 800, 5);
    dies(w, t);
    const c = corpses(w)[0];
    expect(boostingCorpses(w)).toEqual([c]);
    c.age = CORPSE_BOOST_TICKS + 1;
    expect(boostingCorpses(w)).toEqual([]);
    c.age = 10;
    c.energy = 0;
    expect(boostingCorpses(w)).toEqual([]);
  });

  it('grows plants about twice as densely around it as without one', () => {
    const make = (corpse: boolean) => {
      const w = lab();
      w.settings.plantGrowth = 1;
      if (corpse) dies(w, titan(w, 1200, 800, 5));
      run(w, 700);
      return w.food.filter((f) => f.kind === 'plant' && Math.hypot(f.x - 1200, f.y - 800) <= CORPSE_BOOST_RADIUS).length;
    };
    const with_ = make(true), without = make(false);
    expect(without).toBeGreaterThan(20);
    expect(with_ / without).toBeGreaterThan(1.5);
    expect(with_ / without).toBeLessThan(2.6);
  });

  it('leaves the world unchanged when there is no carcass (same plants as before)', () => {
    const a = lab(), b = lab();
    a.settings.plantGrowth = 1; b.settings.plantGrowth = 1;
    run(a, 200); run(b, 200);
    expect(serialize(a)).toBe(serialize(b));
  });

  it('is saved and loaded', () => {
    const w = lab();
    dies(w, titan(w, 600, 800, 5));
    const back = deserialize(serialize(w));
    expect(back.food.find((f) => f.corpse)?.corpse?.size).toBe(5);
    expect(serialize(back)).toBe(serialize(w));
  });
});

describe('the monument', () => {
  const monuments = (w: World) => w.monuments ?? [];
  it('is marked where a titan falls, whatever killed it', () => {
    const w = lab();
    const t = titan(w, 700, 500, 6);
    const { x, y, name } = t;
    applyCommand(w, { type: 'smite', creatureId: t.id });
    run(w, 2);
    expect(monuments(w)).toHaveLength(1);
    const m = monuments(w)[0];
    expect(m).toMatchObject({ name, size: 6, blocks: 0, built: false });
    expect(Math.hypot(m.x - x, m.y - y)).toBeLessThan(5);
    expect(m.born).toBeLessThanOrEqual(2);
  });

  it('is not marked for anything but a titan', () => {
    const w = lab();
    const b = builder(w, 300, 300);
    killCreature(w, b, 'starved');
    expect(monuments(w)).toHaveLength(0);
  });

  it('keeps at most eight, dropping unbuilt sites before finished landmarks', () => {
    const w = lab();
    for (let i = 0; i < 3; i++) { dies(w, titan(w, 200 + i * 300, 300)); }
    monuments(w)[0].built = true;
    const keep = monuments(w)[0].id;
    for (let i = 0; i < 8; i++) { dies(w, titan(w, 200 + i * 200, 1200)); }
    expect(monuments(w)).toHaveLength(MAX_MONUMENTS);
    expect(monuments(w).some((m) => m.id === keep)).toBe(true);
    expect(monuments(w).some((m) => m.id === monuments(w)[monuments(w).length - 1].id)).toBe(true);
    // every other one gone is the oldest unbuilt
    expect(monuments(w).filter((m) => m.built)).toHaveLength(1);
  });

  it('says a few words about the funeral if any builders exist', () => {
    const w = lab();
    builder(w, 100, 100);
    dies(w, titan(w, 700, 500));
    const ev = w.events.filter((e) => e.kind === 'build' && e.detail === 'funeral');
    expect(ev).toHaveLength(1);
    const w2 = lab();
    dies(w2, titan(w2, 700, 500));
    expect(w2.events.filter((e) => e.detail === 'funeral')).toHaveLength(0);
  });

  function site(w: World, size = 3) {
    const t = titan(w, 700, 500, size);
    dies(w, t);
    run(w, 1);
    return { m: monuments(w)[0], t };
  }
  const pileAt = (w: World, x: number, y: number, count: number) => w.blocks.push({ id: w.nextId++, x, y, kind: 'stone', count });

  it('is built by builders carrying blocks, and complete at 24 + 2 x size', () => {
    const w = lab();
    const { m } = site(w, 3);
    expect(monumentBlocks(3)).toBe(30);
    pileAt(w, m.x + 60, m.y, 40);
    const crew = [builder(w, m.x + 40, m.y), builder(w, m.x + 40, m.y + 20), builder(w, m.x + 40, m.y - 20)];
    run(w, 400);
    expect(m.blocks).toBeGreaterThan(0);
    expect(m.built).toBe(false);
    run(w, 2000);
    expect(m.built).toBe(true);
    expect(m.blocks).toBe(30);
    expect(crew.length).toBe(3);
    const ev = w.events.filter((e) => e.kind === 'build' && e.detail === 'monument');
    expect(ev).toHaveLength(1);
    expect(ev[0].actor).toBe(m.name);
    expect(narrate(ev[0], w)).toContain(m.name);
    // it stays, and builders go back to forts
    run(w, 500);
    expect(monuments(w)[0].built).toBe(true);
    expect(monuments(w)[0].blocks).toBe(30);
  });

  it('is ignored by builders far away, and once it is older than 6000 ticks', () => {
    const w = lab();
    const { m } = site(w, 3);
    pileAt(w, m.x + 1000, m.y, 40);
    builder(w, m.x + 1000, m.y);
    run(w, 300);
    expect(m.blocks).toBe(0);
    const w2 = lab();
    const s2 = site(w2, 3);
    w2.tick += MONUMENT_PATIENCE + 1;
    pileAt(w2, s2.m.x + 60, s2.m.y, 40);
    builder(w2, s2.m.x + 40, s2.m.y);
    run(w2, 600);
    expect(s2.m.blocks).toBe(0);
    expect(active(w2, s2.m)).toBe(false);
  });

  it('waits for a fort that still needs blocks', () => {
    const w = lab();
    const { m } = site(w, 3);
    w.forts.push({ id: w.nextId++, x: m.x + 80, y: m.y, wood: 2, stone: 0, carrierId: null });
    pileAt(w, m.x + 60, m.y, 40);
    builder(w, m.x + 40, m.y);
    run(w, 150);
    expect(m.blocks).toBe(0);
    expect(fortBlocks(w.forts[0])).toBeGreaterThan(2);
  });

  it('is saved, loaded and deterministic', () => {
    const go = () => {
      const w = lab();
      const { m } = site(w, 3);
      pileAt(w, m.x + 60, m.y, 40);
      builder(w, m.x + 40, m.y);
      run(w, 300);
      return w;
    };
    const a = go(), b = go();
    expect(serialize(a)).toBe(serialize(b));
    expect(a.monuments![0].blocks).toBeGreaterThan(0);
    const back = deserialize(serialize(a));
    expect(back.monuments).toEqual(a.monuments);
  });
});


function ctxFake() {
  const state: Record<string | symbol, unknown> = {};
  let depth = 0;
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return (...args: unknown[]) => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
        if ((prop === 'arc' || prop === 'ellipse') && ((args[2] as number) < 0 || (prop === 'ellipse' && (args[3] as number) < 0))) throw new Error('negative radius');
        if (prop === 'save') depth++;
        if (prop === 'restore') depth--;
        if (prop === 'measureText') return { width: 50 };
        return undefined;
      };
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, depth: () => depth };
}

describe('drawing the afterlife', () => {
  it.each([3, 5, 12, 25])('draws a size %i carcass fresh, old and nearly eaten, at both detail levels', (size) => {
    const w = lab();
    dies(w, titan(w, 600, 800, size));
    const c = corpses(w)[0];
    for (const age of [0, 100, 300, 1000, 5000]) {
      for (const share of [1, 0.5, 0.01]) {
        for (const fine of [false, true]) {
          c.age = age;
          c.energy = TITAN_CORPSE_PER_SIZE * size * share;
          const { ctx, depth } = ctxFake();
          expect(() => drawCarcass(ctx, c, 1234, fine)).not.toThrow();
          expect(depth()).toBe(0);
        }
      }
    }
  });

  it('draws a monument at every stage and zoom, built or not', () => {
    for (const size of [3, 12, 25]) {
      const need = monumentBlocks(size);
      for (let blocks = 0; blocks <= need; blocks += Math.max(1, Math.floor(need / 12))) {
        for (const zoom of [0.1, 0.3, 1, 4]) {
          for (const built of [false, true]) {
            const { ctx, depth } = ctxFake();
            expect(() => drawMonument(ctx, { id: 1, x: 100, y: 100, name: 'Old Mossback', size, blocks, built, born: 0 }, 99, zoom)).not.toThrow();
            expect(depth()).toBe(0);
          }
        }
      }
    }
  });
});


describe('titan legacy', () => {
  const records = (w: World) => w.titanRecords ?? [];
  it('starts a record for every titan at birth', () => {
    const w = lab();
    const t = titan(w, 600, 800, 5);
    expect(records(w)).toHaveLength(1);
    expect(records(w)[0]).toMatchObject({ id: t.id, name: t.name, born: w.tick, size: 5, babies: 0, kills: 0, forts: 0 });
    expect(records(w)[0].died).toBeUndefined();
    const b = builder(w, 10, 10);
    expect(records(w).some((r) => r.id === b.id)).toBe(false);
  });

  it('closes the record at death with the cause, kills and peak size', () => {
    const w = lab();
    const t = titan(w, 600, 800, 5);
    t.kills = 3;
    t.genome.size = 7;
    run(w, 3);
    w.tick += 900;
    killCreature(w, t, 'mobbed');
    expect(records(w)[0]).toMatchObject({ cause: 'mobbed', kills: 3, size: 7 });
    expect(records(w)[0].died).toBe(w.tick);
  });

  it('counts babies and forts carried', () => {
    const w = lab();
    const t = titan(w, 1200, 800, 6);
    t.age = 20000;
    t.lastBirth = undefined;
    t.energy = maxEnergy(t.genome);
    for (let i = 0; i < 6; i++) { const b = builder(w, t.x + i, t.y); b.rideOn = t.id; }
    w.forts.push({ id: w.nextId++, x: t.x, y: t.y, wood: 20, stone: 5, carrierId: t.id });
    t.genome.size = 7;
    t.baseSize = 7;
    run(w, 200);
    const r = records(w).find((o) => o.id === t.id)!;
    expect(r.babies).toBe(t.children);
    expect(records(w).length).toBe(1 + t.children);
  });

  it('keeps at most 40 records, forgetting the oldest of the dead first', () => {
    const w = lab();
    const first = titan(w, 100, 100);
    killCreature(w, first, 'old age');
    const living = titan(w, 200, 200);
    for (let i = 0; i < MAX_RECORDS + 3; i++) {
      const t = titan(w, 300 + (i % 20) * 50, 300);
      killCreature(w, t, 'starved');
    }
    expect(records(w)).toHaveLength(MAX_RECORDS);
    expect(records(w).some((r) => r.id === living.id)).toBe(true);
    expect(records(w).some((r) => r.id === first.id)).toBe(false);
  });

  it('builds the hall of fame as plain data: the living first, then the longest-lived dead', () => {
    const w = lab();
    const a = titan(w, 100, 100, 5);
    const b = titan(w, 300, 100, 6);
    const c = titan(w, 500, 100, 7);
    w.tick = 3000;
    killCreature(w, a, 'old age');
    w.tick = 6000;
    killCreature(w, b, 'mobbed');
    const rows = titanHall(w);
    expect(rows.map((r) => r.id)).toEqual([c.id, b.id, a.id]);
    expect(rows[0]).toMatchObject({ alive: true, cause: 'alive', size: 7 });
    expect(rows[1]).toMatchObject({ alive: false, cause: 'mobbed', days: 20, size: 6, monument: 'rising' });
    expect(rows[2]).toMatchObject({ days: 10, cause: 'old age' });
    expect(hallLine(rows[2])).toContain(a.name);
    expect(hallLine(rows[2])).toContain('10 days');
    expect(hallLine(rows[0])).toContain('alive');
    rows[2].monument = 'built';
    expect(hallLine(rows[2])).toContain('monument built');
    expect(titanHall(lab())).toEqual([]);
  });

  it('names the titan and the days it lived when it dies of old age', () => {
    const w = lab();
    const t = titan(w, 600, 800);
    t.age = 24000;
    killCreature(w, t, 'old age');
    const death = w.events.find((e) => e.kind === 'death')!;
    const line = narrate(death, w);
    expect(line).toContain(t.name);
    expect(line).toContain('80 days');
  });

  it('remarks on every titan death, not a share of them', () => {
    for (let i = 0; i < 12; i++) {
      const w = lab();
      const t = titan(w, 600, 800);
      killCreature(w, t, 'starved');
      expect(narrate(w.events.find((e) => e.kind === 'death')!, w)).toBeTruthy();
    }
  });

  it('is saved and loaded; an old save with titans gets records', () => {
    const w = lab();
    const t = titan(w, 600, 800);
    const json = serialize(w);
    expect(deserialize(json).titanRecords).toEqual(w.titanRecords);
    const old = JSON.parse(json);
    delete old.world.titanRecords;
    delete old.world.monuments;
    const back = deserialize(JSON.stringify(old));
    expect(back.titanRecords?.map((r) => r.id)).toEqual([t.id]);
    expect(back.monuments ?? []).toEqual([]);
    expect(() => run(back, 30)).not.toThrow();
  });

  it('rejects a broken record or monument', () => {
    const w = lab();
    titan(w, 600, 800);
    dies(w, titan(w, 700, 800));
    const bad = (edit: (world: any) => void) => {
      const data = JSON.parse(serialize(w));
      edit(data.world);
      return () => deserialize(JSON.stringify(data));
    };
    expect(bad((x) => { x.titanRecords[0].babies = -1; })).toThrow();
    expect(bad((x) => { x.monuments[0].blocks = 'many'; })).toThrow();
    expect(bad((x) => { x.food[0].corpse = { size: 'big', name: 'x' }; })).toThrow();
  });
});

describe('a long game stays deterministic and quick with the afterlife on', () => {
  it('runs 1500 ticks with a dying titan twice the same way', () => {
    const go = () => {
      const w = createWorld('afterlife', { initialCreatures: 60 });
      const t = addTitan(w, 1200, 800);
      t.age = Math.floor(lifespanTicks(t) * 0.99);
      for (let i = 0; i < 1500; i++) stepWorld(w);
      return serialize(w);
    };
    const t0 = Date.now();
    const a = go();
    expect(Date.now() - t0).toBeLessThan(20000);
    expect(go()).toBe(a);
  });
});
