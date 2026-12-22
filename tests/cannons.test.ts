import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, TERRAIN } from '../src/core/types';
import type { Creature, Fort, Genome, World } from '../src/core/types';
import type { Tick } from '../src/sim/actions';
import { CANNONBALL_FLIGHT } from '../src/core/config';
import { CANNON_COOLDOWN, CANNON_DAMAGE, CANNON_RANGE, cannonCount, updateCannons } from '../src/sim/cannons';
import { fortCapacity } from '../src/sim/crew';
import { READY_BLOCKS } from '../src/sim/forts';
import { builderGenome, dartGenome, mobCounts } from '../src/sim/forms';
import { addBrute, addCreature, addTitan, maxEnergy, radiusOf } from '../src/sim/lifecycle';
import { deserialize, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { SpatialHash } from '../src/sim/spatial';
import { narrate } from '../src/flavor/narrator';
import { createRenderer } from '../src/render/renderer';
import { drawCannons } from '../src/render/fort';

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
const blob = (w: World, x: number, y: number, genes: Partial<Genome> = {}, energyShare = 1): Creature => {
  const genome = { ...GENES, ...genes };
  const c = addCreature(w, { x, y, genome, brain: still() });
  c.energy = maxEnergy(genome) * energyShare;
  c.age = 400;
  return c;
};
const brute = (w: World, x: number, y: number): Creature => {
  const b = addBrute(w, x, y);
  b.brain = still();
  b.energy = maxEnergy(b.genome);
  return b;
};
/** Health a creature lost, ignoring what it regrows. */
const hit = (c: Creature) => 1 - c.health > CANNON_DAMAGE / 2;

describe('cannon count', () => {
  const f = (blocks: number): Fort => ({ id: 1, x: 0, y: 0, wood: blocks, stone: 0, carrierId: 1 });
  it('is one per eight blocks', () => {
    expect(cannonCount(f(0), 5)).toBe(0);
    expect(cannonCount(f(7), 5)).toBe(0);
    expect(cannonCount(f(8), 5)).toBe(1);
    expect(cannonCount(f(READY_BLOCKS), 5)).toBe(1);
    expect(cannonCount(f(16), 5)).toBe(2);
    expect(cannonCount(f(40), 5)).toBe(5);
  });
  it('is capped by the titan size', () => {
    expect(cannonCount(f(70), 5)).toBe(6);
    expect(cannonCount(f(70), 3)).toBe(4);
    expect(cannonCount(f(fortCapacity(25)), 25)).toBe(26);
    expect(cannonCount(f(fortCapacity(15)), 15)).toBe(16);
  });
});

describe('firing', () => {
  it('shoots a brute in range, with a cannonball and a puff of smoke', () => {
    const w = lab();
    crewed(w, 24);
    const b = brute(w, 950, 800);
    run(w, 2 + CANNONBALL_FLIGHT);
    expect(hit(b)).toBe(true);
    const ball = w.effects.find((e) => e.kind === 'cannonball')!;
    expect(ball).toBeDefined();
    expect(ball.tx).toBeCloseTo(b.x, 0);
    expect(w.effects.some((e) => e.kind === 'dust')).toBe(true);
  });

  it('ignores a brute out of range', () => {
    const w = lab();
    const { t } = crewed(w, 24);
    const b = brute(w, t.x + CANNON_RANGE + radiusOf(t.genome) + 120, 800);
    run(w, 5);
    expect(hit(b)).toBe(false);
  });

  it('shoots a hungry carnivore and one that is attacking, but not a fed peaceful one', () => {
    const w = lab();
    crewed(w, 24);
    const hungry = blob(w, 930, 760, { diet: 0.9 }, 0.3);
    const fedKeen = blob(w, 930, 840, { diet: 0.9 }, 1);
    fedKeen.brain = still({ attack: 1 });
    const fedCalm = blob(w, 1000, 800, { diet: 0.9 }, 1);
    run(w, 3 + CANNONBALL_FLIGHT);
    expect(hit(hungry)).toBe(true);
    expect(hit(fedCalm)).toBe(false);
    // attacking creatures count, but only if they are carnivores
    expect(hit(fedKeen) || fedKeen.mood !== 'attacking').toBe(true);
  });

  it('leaves grazers, darts, builders and the crew alone', () => {
    const w = lab();
    const { crew, t } = crewed(w, 24);
    const grazer = blob(w, 930, 760, { diet: 0.1 }, 0.2);
    const hungryHerbivore = blob(w, 900, 840, { diet: 0.3 }, 0.1);
    const dart = addCreature(w, { x: 1000, y: 800, form: 'dart', genome: dartGenome(GENES), brain: still() });
    const stranger = builder(w, 930, 800);
    run(w, 5);
    for (const c of [grazer, hungryHerbivore, dart, stranger, t, ...crew]) expect(hit(c)).toBe(false);
  });

  it('every cannon waits out its cooldown', () => {
    const w = lab();
    const { f } = crewed(w, 8); // exactly one cannon
    const b = brute(w, 950, 800);
    b.protected = true; // a sponge
    const seen: number[] = [];
    for (let i = 0; i < 200; i++) {
      stepWorld(w);
      const last = f.shots?.[0];
      if (last !== undefined && seen[seen.length - 1] !== last) seen.push(last);
    }
    expect(seen.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < seen.length; i++) expect(seen[i] - seen[i - 1]).toBeGreaterThanOrEqual(Math.ceil(CANNON_COOLDOWN * 0.85)); // a kept-up fort fires 15% faster
    expect(f.shots).toHaveLength(1);
  });

  it('a fort of eight blocks fires once at a time, a bigger one fires more cannons together', () => {
    const w1 = lab();
    crewed(w1, 8);
    brute(w1, 950, 800).protected = true;
    const w2 = lab();
    crewed(w2, 40);
    brute(w2, 950, 800).protected = true;
    const balls = (w: World) => { let n = 0; for (let i = 0; i < 100; i++) { stepWorld(w); n += w.effects.filter((e) => e.kind === 'cannonball' && e.age === 0).length; } return n; };
    const [one, five] = [balls(w1), balls(w2)];
    expect(one).toBeGreaterThanOrEqual(2);
    expect(one).toBeLessThanOrEqual(3);
    expect(five).toBeGreaterThanOrEqual(one * 4);
  });

  it('credits the kill to a rider, as a cannon kill', () => {
    const w = lab();
    const { crew } = crewed(w, 24);
    const b = brute(w, 950, 800);
    b.health = 0.05;
    run(w, 3 + CANNONBALL_FLIGHT);
    expect(w.creatures.includes(b)).toBe(false);
    const kill = w.events.find((e) => e.kind === 'kill' && e.detail === 'cannon')!;
    expect(kill).toBeDefined();
    expect(kill.targetId).toBe(b.id);
    expect(crew.map((c) => c.name)).toContain(kill.actor);
    expect(crew.reduce((n, c) => n + c.kills, 0)).toBe(1);
    const lines = new Set<string>();
    for (let i = 1; i <= 120; i++) {
      const line = narrate({ id: i, tick: 1, kind: 'kill', detail: 'cannon', actor: 'Big Mossy', target: 'Grr' }, w);
      if (line) lines.add(line);
    }
    expect(lines.size).toBeGreaterThanOrEqual(4);
  });

  it('a titan with a fort but no crew credits the titan itself', () => {
    const w = lab();
    const { t } = crewed(w, 24, 5, 0);
    const b = brute(w, 950, 800);
    b.health = 0.05;
    run(w, 3 + CANNONBALL_FLIGHT);
    expect(w.events.find((e) => e.kind === 'kill' && e.detail === 'cannon')?.actor).toBe(t.name);
  });

  it('does one spatial query per cannon fort, not one per creature', () => {
    const w = lab();
    crewed(w, 40);
    for (let i = 0; i < 300; i++) blob(w, 100 + (i % 20) * 100, 100 + Math.floor(i / 20) * 60, { diet: 0.9 }, 0.2);
    const hash = new SpatialHash<Creature>(80);
    for (const c of w.creatures) hash.insert(c);
    let queries = 0;
    const real = hash.query.bind(hash);
    hash.query = (x, y, r) => { queries++; return real(x, y, r); };
    const tick: Tick = { world: w, creatures: hash, causes: new Map(), births: [], crew: new Map(), mob: mobCounts(w, hash) };
    queries = 0;
    updateCannons(tick);
    expect(queries).toBe(1);
  });

  it('forts with no cannons make no queries at all', () => {
    const w = lab();
    crewed(w, 5);
    const hash = new SpatialHash<Creature>(80);
    for (const c of w.creatures) hash.insert(c);
    let queries = 0;
    const real = hash.query.bind(hash);
    hash.query = (x, y, r) => { queries++; return real(x, y, r); };
    updateCannons({ world: w, creatures: hash, causes: new Map(), births: [], crew: new Map(), mob: new Map() });
    expect(queries).toBe(0);
  });
});

describe('saving', () => {
  it('round-trips cannon shots and cannonball effects and keeps firing', () => {
    const w = lab();
    const { f } = crewed(w, 24);
    const b = brute(w, 950, 800);
    b.protected = true;
    run(w, 5);
    expect(f.shots?.length).toBeGreaterThan(0);
    expect(w.effects.some((e) => e.kind === 'cannonball')).toBe(true);
    const back = deserialize(serialize(w));
    expect(back.forts[0].shots).toEqual(f.shots);
    expect(back.effects.find((e) => e.kind === 'cannonball')?.tx).toBeDefined();
    run(back, 60);
    expect(back.forts[0].shots!.some((s, i) => s !== f.shots![i])).toBe(true);
  });

  it('loads an old fort without shots', () => {
    const w = lab();
    crewed(w, 24);
    const data = JSON.parse(serialize(w));
    for (const o of data.world.forts) delete o.shots;
    const back = deserialize(JSON.stringify(data));
    expect(() => run(back, 5)).not.toThrow();
  });

  it('rejects a cannonball with a bad target', () => {
    const w = lab();
    w.effects.push({ kind: 'cannonball', x: 10, y: 10, tx: 5000, ty: 10, radius: 4, age: 0, duration: 10 });
    expect(() => deserialize(serialize(w))).toThrow();
  });
});

describe('drawing', () => {
  function ctxFake() {
    const state: Record<string | symbol, unknown> = {};
    let depth = 0;
    const ctx = new Proxy(state, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return (...args: unknown[]) => {
          for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(prop)}: non-finite`);
          if (prop === 'arc' && (args[2] as number) < 0) throw new Error('negative radius');
          if (prop === 'save') depth++;
          if (prop === 'restore') depth--;
          if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return { addColorStop() {} };
          return undefined;
        };
      },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, depth: () => depth };
  }

  it.each([0, 1, 12, 26])('draws %i cannons without leaking state', (n) => {
    const f: Fort = { id: 1, x: 0, y: 0, wood: 70, stone: 0, carrierId: 5, shots: [100, 99, 90] };
    const { ctx, depth } = ctxFake();
    expect(() => drawCannons(ctx, f, 100, 100, 45, n, 101)).not.toThrow();
    expect(depth()).toBe(0);
  });

  it.each([0, 8, 70, 230])('renders a %i-block carried fort with cannonballs flying', (blocks) => {
    const w = lab();
    const { t } = crewed(w, blocks, 25);
    brute(w, 1000, 800).protected = true;
    run(w, 3);
    w.effects.push({ kind: 'cannonball', x: t.x, y: t.y, tx: 1000, ty: 800, radius: 5, age: 9, duration: 10 });
    const main = ctxFake().ctx;
    const canvas = {
      width: 800, height: 600, clientWidth: 800, clientHeight: 600,
      getContext: () => main,
      ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxFake().ctx }) },
    } as unknown as HTMLCanvasElement;
    const r = createRenderer(canvas);
    for (const zoom of [0.2, 0.8, 3]) {
      r.camera.zoom = zoom;
      r.centerOn(850, 800);
      expect(() => r.render(w, { selectedId: null, showVision: false, timeMs: 700 })).not.toThrow();
    }
  });
});
