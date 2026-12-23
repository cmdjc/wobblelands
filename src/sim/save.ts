/** Save files and replay. Imported files are untrusted, so every field the app reads is checked. */
import { COLS, HIDDEN, ROWS, WORLD_H, WORLD_W } from '../core/config';
import { BLOCKS, BRAIN_INPUTS, BRAIN_OUTPUTS, FORMS, GIANTS, JOBS, TERRAIN } from '../core/types';
import type { DeathCause, EventKind, LoggedCommand, Mood, RivalStats, Settings, Vine, World } from '../core/types';
import { randomBrain } from './brain';
import { CANNON_COOLDOWN } from './cannons';
import { applyCommand, cleanCommand, SETTING_RANGES } from './commands';
import { GRANDFATHER_SIZE, MAX_GRANDFATHER_FORTS, TITAN_MAX_SIZE } from './forms';
import { GENE_RANGES } from './genome';
import { createWorld, stepWorld } from './sim';

const APP = 'wobblelands';
const VERSION = 1;

export function serialize(world: World): string {
  return JSON.stringify({ app: APP, version: VERSION, world });
}

/** Throws if value is not acceptable; path says where in the file it sits. */
type Check = (value: unknown, path: string) => void;

function fail(path: string, expected: string): never {
  throw new Error(`This save file is damaged: ${path} should be ${expected}.`);
}

/** Far beyond anything the sim produces, small enough that arithmetic stays finite. */
const HUGE = 1e12;

const num = (min = -HUGE, max = HUGE): Check => (v, p) => {
  if (typeof v !== 'number' || !(v >= min && v <= max)) fail(p, `a number from ${min} to ${max}`);
};
const int = (min = -HUGE, max = HUGE): Check => (v, p) => {
  if (!Number.isInteger(v)) fail(p, 'a whole number');
  num(min, max)(v, p);
};
const str: Check = (v, p) => { if (typeof v !== 'string') fail(p, 'text'); };
const name40: Check = (v, p) => { if (typeof v !== 'string' || v.length > 40) fail(p, 'text of at most 40 characters'); };
const bool: Check = (v, p) => { if (typeof v !== 'boolean') fail(p, 'true or false'); };
const oneOf = (options: readonly unknown[]): Check => (v, p) => {
  if (!options.includes(v)) fail(p, `one of ${options.join(', ')}`);
};
const nullable = (check: Check): Check => (v, p) => { if (v !== null) check(v, p); };
const optional = (check: Check): Check => (v, p) => { if (v !== undefined) check(v, p); };
const list = (item: Check, length?: number, max?: number): Check => (v, p) => {
  if (!Array.isArray(v)) fail(p, 'a list');
  if (length !== undefined && v.length !== length) fail(p, `a list of ${length}`);
  if (max !== undefined && v.length > max) fail(p, `a list of at most ${max}`);
  v.forEach((x, i) => item(x, `${p}[${i}]`));
};
const withCheck = (check: Check, extra: Check): Check => (v, p) => { check(v, p); extra(v, p); };
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const record = (item: Check): Check => (v, p) => {
  if (!isObject(v)) fail(p, 'an object');
  for (const [key, x] of Object.entries(v)) item(x, `${p}.${key}`);
};
/** Every key of T must have a check, so a new field cannot be forgotten. */
const shape = <T>(fields: { [K in keyof Required<T>]: Check }): Check => (v, p) => {
  if (!isObject(v)) fail(p, 'an object');
  for (const [key, check] of Object.entries<Check>(fields)) check(v[key], `${p}.${key}`);
};

const CAUSES = Object.keys({
  starved: 0, 'old age': 0, eaten: 0, poisoned: 0, exposure: 0, smitten: 0, meteor: 0, goose: 0, mobbed: 0, pricked: 0, fought: 0, rival: 0,
} satisfies Record<DeathCause, 0>);
const MOODS = Object.keys({
  idle: 0, eating: 0, attacking: 0, hurt: 0, love: 0, calling: 0, sharing: 0,
} satisfies Record<Mood, 0>);
const EVENT_KINDS = Object.keys({
  birth: 0, death: 0, kill: 0, 'first-meal': 0, 'first-kill': 0, 'first-sex': 0, speciation: 0, extinction: 0,
  share: 0, record: 0, population: 0, disaster: 0, goose: 0, soup: 0, rain: 0, god: 0, arrival: 0, build: 0, steal: 0, guard: 0, vine: 0, patch: 0, mother: 0, season: 0, pack: 0,
} satisfies Record<EventKind, 0>);

const id = int(0);
const tick = int(0);
const x = num(0, WORLD_W);
const y = num(0, WORLD_H);
const share = num(0, 1);

const genome = shape<World['species'][number]['founder']>(
  // Titans are bigger than the size gene's usual range.
  Object.fromEntries(Object.entries(GENE_RANGES).map(([gene, range]) => [gene, gene === 'size' ? num(range[0], GRANDFATHER_SIZE) : num(...range)])) as never,
);

const setting = (key: keyof typeof SETTING_RANGES) => {
  const [min, max, whole] = SETTING_RANGES[key];
  return (whole ? int : num)(min, max);
};
const settings = shape<Settings>({
  mutationRate: setting('mutationRate'), plantGrowth: setting('plantGrowth'), temperature: setting('temperature'),
  metabolism: setting('metabolism'), initialCreatures: setting('initialCreatures'),
  maxCreatures: setting('maxCreatures'), randomEvents: bool,
});

const command: Check = (v, p) => { if (!cleanCommand(v)) fail(p, 'a known command'); };

function worldCheck(brainLength: number): Check {
  const amount = num(0);
  return shape<World>({
    seed: str, tick, rngState: int(0, 0xffffffff), nextId: int(1),
    settings, initialSettings: settings,
    terrain: shape<World['terrain']>({
      cols: oneOf([COLS]), rows: oneOf([ROWS]), cells: list(int(0, TERRAIN.length - 1), COLS * ROWS),
    }),
    baseTerrain: optional(list(int(0, TERRAIN.length - 1), COLS * ROWS)),
    creatures: list(shape<World['creatures'][number]>({
      id, name: str, speciesId: id, form: optional(oneOf(FORMS)), x, y, heading: num(), speed: num(0, 100), energy: num(), health: share,
      age: tick, born: tick, generation: int(0), parents: list(id), children: int(0), kills: int(0), meals: int(0),
      genome, brain: list(num(), brainLength), hidden: list(num(), HIDDEN),
      inputs: list(num(), BRAIN_INPUTS.length), outputs: list(num(), BRAIN_OUTPUTS.length),
      breedCooldown: num(), attackCooldown: num(), mood: oneOf(MOODS), protected: bool,
      carrying: optional(nullable(oneOf(BLOCKS))), work: optional(num()), rideOn: optional(nullable(id)),
      nest: optional(shape<{ x: number; y: number }>({ x, y })), stoleAt: optional(tick), home: optional(id),
      turnCmd: optional(num(-1, 1)), yaw: optional(num(-1, 1)), pivoting: optional(bool), grime: optional(share), pests: optional(share), aim: optional(num()), thrustCmd: optional(num(-1, 1)), hungry: optional(bool),
      goalX: optional(num()), goalY: optional(num()), goalKind: optional(oneOf(['food', 'wander', 'rest', 'rival', 'flee'] as const)), goalUntil: optional(tick), goalTarget: optional(id),
      baseSize: optional(num(0.1, TITAN_MAX_SIZE)), lastBirth: optional(tick),
      grandfather: optional(oneOf([true])), fedSince: optional(nullable(tick)), crownedAt: optional(tick),
      crownSize: optional(num(0.1, GRANDFATHER_SIZE)), seedNoteAt: optional(tick),
      pack: optional(id), packTarget: optional(id), packUntil: optional(tick), hunter: optional(oneOf([true])), packedAt: optional(tick),
      crewId: optional(id), job: optional(oneOf(JOBS)), tribe: optional(oneOf([1])),
      raidId: optional(id), fleeUntil: optional(tick), fightAt: optional(tick),
    })),
    food: list(withCheck(shape<World['food'][number]>({
      id, kind: oneOf(['plant', 'meat']), giant: optional(oneOf(GIANTS)), x, y, energy: num(), toxicity: share, age: optional(tick),
      vines: optional(list(shape<Vine>({
        angle: num(-100, 100), length: num(1, 2000), grown: num(0, 2000), sprouted: bool,
      }), undefined, 6)), parent: optional(id), mother: optional(bool), name: optional(name40),
      corpse: optional(shape<NonNullable<World['food'][number]['corpse']>>({ size: num(0.1, 100), name: name40 })),
    }), (f, path) => {
      // Only a mother may have more than 3 vines.
      const vines = (f as { vines?: unknown[]; mother?: boolean }).vines;
      if (vines && vines.length > 3 && !(f as { mother?: boolean }).mother) fail(`${path}.vines`, 'a list of at most 3');
    })),
    blocks: optional(list(shape<World['blocks'][number]>({ id, x, y, kind: oneOf(BLOCKS), count: int(0) }))),
    forts: optional(list(shape<World['forts'][number]>({
      id, x, y, wood: int(0), stone: int(0), leaf: optional(int(0)), carrierId: nullable(id),
      loaderId: optional(nullable(id)), loadStart: optional(nullable(tick)),
      shots: optional(list(num(-CANNON_COOLDOWN))), wear: optional(share), cover: optional(oneOf(['awning', 'roof'] as const)), tribe: optional(oneOf([1])),
      capture: optional(shape<NonNullable<World['forts'][number]['capture']>>({ tribe: oneOf([0, 1]), since: tick })),
      upgrades: optional(shape<NonNullable<World['forts'][number]['upgrades']>>({ range: int(0, 4), rate: int(0, 4), armor: int(0, 4) })),
      battle: optional(shape<NonNullable<World['forts'][number]['battle']>>({ hit: optional(tick), shot: optional(tick) })),
    }))),
    scent: list(share, COLS * ROWS),
    calls: list(shape<World['calls'][number]>({ x, y, from: id, age: tick })),
    strikes: optional(list(shape<NonNullable<World['strikes']>[number]>({
      kind: oneOf(['meteor', 'cannon']), x, y, radius: optional(num(0, 1000)),
      targetId: optional(id), gunnerId: optional(id), shooterId: optional(id), tribe: optional(oneOf([1])), due: tick,
    }))),
    effects: list(shape<World['effects'][number]>({
      kind: oneOf(['meteor', 'lightning', 'goose', 'soup', 'rain', 'dust', 'cannonball', 'drops', 'rope']), x, y,
      tx: optional(x), ty: optional(y), tier: optional(int(0, 4)), radius: num(0, 1000), age: tick, duration: tick,
    })),
    species: list(shape<World['species'][number]>({
      id, name: str, latin: str, parentId: nullable(id), form: optional(oneOf(FORMS)), bornTick: tick, extinctTick: nullable(tick),
      founder: genome, count: int(0), peakCount: int(0), totalBorn: int(0),
    })),
    lineage: record(shape<World['lineage'][number]>({
      id, name: str, speciesId: id, parents: list(id), born: tick, died: nullable(tick),
      cause: nullable(oneOf(CAUSES)),
    })),
    events: list(shape<World['events'][number]>({
      id, tick, kind: oneOf(EVENT_KINDS),
      actor: optional(str), actorId: optional(id), target: optional(str), targetId: optional(id),
      speciesId: optional(id), species: optional(str), cause: optional(oneOf(CAUSES)),
      value: optional(num()), detail: optional(str),
    })),
    stats: list(shape<World['stats'][number]>({
      tick, population: int(0), plants: int(0), species: record(amount),
      avg: shape<World['stats'][number]['avg']>({
        size: num(), speed: num(), sense: num(), diet: num(), toxinResist: num(), thermal: num(), sexuality: num(),
      }),
    })),
    records: shape<World['records']>({ oldestId: nullable(id), deadliestId: nullable(id), parentId: nullable(id) }),
    commandLog: list(shape<LoggedCommand>({ tick, command })),
    firsts: list(str),
    monuments: optional(list(shape<NonNullable<World['monuments']>[number]>({
      id, x, y, name: name40, size: num(0.1, 100), blocks: int(0, 1000), built: bool, born: tick, grandfather: optional(oneOf([true])), tribe: optional(oneOf([1])),
    }), undefined, 100)),
    titanRecords: optional(list(shape<NonNullable<World['titanRecords']>[number]>({
      id, name: name40, born: tick, died: optional(tick), cause: optional(oneOf(CAUSES)),
      size: num(0.1, 100), babies: int(0), kills: int(0), forts: int(0), grandfather: optional(oneOf([true])), tribe: optional(oneOf([1])),
    }), undefined, 200)),
    crewStats: optional(shape<NonNullable<World['crewStats']>>({
      plantings: optional(int(0)), waterings: optional(int(0)), deliveries: optional(int(0)), gifts: optional(int(0)), hammers: optional(int(0)),
    })),
    rivals: optional(shape<NonNullable<World['rivals']>>({
      arrived: tick, name: name40, raidNews: optional(tick),
      stats: optional(shape<RivalStats>({ raids: int(0), stolen: int(0), fights: int(0), kills: int(0), captures: int(0) })),
    })),
    visitors: shape<World['visitors']>({
      goose: nullable(shape<NonNullable<World['visitors']['goose']>>({ heading: num(), cooldown: num() })),
      souped: list(id),
    }),
  });
}

/** Rules that span several fields. */
function checkLinks(world: World): void {
  for (const c of world.creatures) {
    // Only the grandfather titan is bigger than the gods can make a titan.
    if (c.genome.size > TITAN_MAX_SIZE && !(c.grandfather && c.form === 'titan')) fail(`creature ${c.id}.genome.size`, `at most ${TITAN_MAX_SIZE}`);
    if (c.grandfather && c.form !== 'titan') fail(`creature ${c.id}.grandfather`, 'a titan');
  }
  if (world.creatures.filter((c) => c.grandfather && c.health > 0).length > 1) fail('world.creatures', 'at most one living grandfather');
  for (const [key, entry] of Object.entries(world.lineage)) {
    if (key !== String(entry.id)) fail(`world.lineage.${key}`, 'filed under its own id');
  }
  // Species are numbered in order of founding; this also rules out family loops.
  for (const s of world.species) {
    if (s.parentId !== null && s.parentId >= s.id) fail(`species ${s.id}`, 'younger than its parent');
  }
}

/** Throws an Error with a readable message on anything that is not a valid save. */
export function deserialize(json: string): World {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('This file is not readable JSON.');
  }
  if (!isObject(data) || data.app !== APP) throw new Error('This file is not a Wobblelands save.');
  if (data.version !== VERSION) {
    throw new Error(`This save is version ${String(data.version)}; only version ${VERSION} can be opened.`);
  }
  worldCheck(randomBrain({ rngState: 0 }).length)(data.world, 'world');
  const world = data.world as World;
  checkLinks(world);
  // Saves from before brutes and darts existed have only blobs.
  for (const c of world.creatures) c.form ??= 'blob';
  // Saves from before forts have no blocks or forts.
  world.blocks ??= [];
  world.forts ??= [];
  world.strikes ??= [];
  // Titans that were alive before the hall of fame existed get an entry now.
  for (const c of world.creatures) {
    if (c.form === 'titan' && !world.titanRecords?.some((r) => r.id === c.id)) {
      (world.titanRecords ??= []).push({ id: c.id, name: c.name, born: c.born, size: c.genome.size, babies: 0, kills: 0, forts: 0 });
    }
  }
  // Food without an age (a cabbage in a very old save) starts at age 0: a new cabbage's size.
  for (const f of world.food) f.age ??= 0;
  // A carrier, loader or rider that points at a titan that is not there is let go.
  const titans = new Set(world.creatures.filter((c) => c.form === 'titan').map((c) => c.id));
  // One fort per titan, but up to four for the grandfather.
  const carried = new Map<number, number>();
  const grandfathers = new Set(world.creatures.filter((c) => c.grandfather).map((c) => c.id));
  for (const f of world.forts) {
    if (f.carrierId !== null
      && (!titans.has(f.carrierId) || (carried.get(f.carrierId) ?? 0) >= (grandfathers.has(f.carrierId) ? MAX_GRANDFATHER_FORTS : 1))) f.carrierId = null;
    if (f.carrierId !== null) carried.set(f.carrierId, (carried.get(f.carrierId) ?? 0) + 1);
    if (f.loaderId != null && !titans.has(f.loaderId)) f.loaderId = null;
    if (f.loaderId == null || f.carrierId !== null) { delete f.loaderId; delete f.loadStart; }
  }
  for (const c of world.creatures) if (c.rideOn != null && !titans.has(c.rideOn)) c.rideOn = null;
  return world;
}

/** Rebuilds a world from its seed and everything the player did, up to and including untilTick. */
export function replay(seed: string, initialSettings: Settings, log: LoggedCommand[], untilTick: number): World {
  const world = createWorld(seed, initialSettings);
  let next = 0;
  for (;;) {
    while (next < log.length && log[next].tick <= world.tick) applyCommand(world, log[next++].command);
    if (world.tick >= untilTick) return world;
    stepWorld(world);
  }
}
