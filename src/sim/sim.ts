/** World creation and the fixed simulation step. Deterministic: all randomness is world.rngState. */
import { COLS, ROWS, STAT_INTERVAL } from '../core/config';
import { hashSeed } from '../core/rng';
import { DEFAULT_SETTINGS } from '../core/types';
import type { Call, Creature, Food, Settings, World } from '../core/types';
import { act, type Tick } from './actions';
import { think } from './brain';
import { updateCannons } from './cannons';
import { updateDuelNews } from './duel';
import { updateUpgrades } from './upgrades';
import { processStrikes } from './strikes';
import { riderInstincts } from './builders';
import { groundInstincts, updateCrews } from './crews';
import { magpieInstincts } from './magpies';
import { updateCaptures, updateFights } from './raids';
import { guardInstincts, hatchGuards, weakBlobsBackAway } from './guards';
import { growVines } from './vines';
import { updatePatch } from './patch';
import { updateClimate } from './climate';
import { emit } from './events';
import { seasonChanges, seasonName } from './season';
import { updateMothers } from './mother';
import { crewCounts, titanShares, updateCrew, updateHandover } from './crew';
import { moraleByTitan } from './decor';
import { shelterByTitan } from './shelter';
import { updateGrime } from './grime';
import { updateTitanLife } from './titanlife';
import { updateGrandfather } from './grandfather';
import { packDrive, updatePacks } from './packs';
import { applyInstincts, mobCounts } from './forms';
import { maybeArrival, maybeRandomEvent, updateVisitors } from './disasters';
import { senseExtra, seedPlants, updateFood } from './food';
import {
  addAncestor, addCreature, addStartingForms, applySafetyNet, lifespanTicks, pruneLineage, recordDeath, sampleStats,
  updatePopulationMilestones, updateRecords,
} from './lifecycle';
import { decayScent } from './scent';
import { sense, visionRange } from './senses';
import { SpatialHash } from './spatial';
import { updateSpecies } from './species';
import { generateTerrain } from './terrain';

const SEED_PLANTS = 1400;
const HASH_CELL = 80;
const CALL_LIFE = 20; // ticks
const SPECIES_INTERVAL = 30;
const MIN_FOR_FORMS = 50;

export function createWorld(seed: string, settings: Partial<Settings> = {}): World {
  const merged = { ...DEFAULT_SETTINGS, ...settings };
  const world: World = {
    seed, tick: 0, rngState: hashSeed(seed), nextId: 1,
    settings: { ...merged }, initialSettings: { ...merged },
    terrain: { cols: COLS, rows: ROWS, cells: [] },
    creatures: [], food: [], blocks: [], forts: [], scent: new Array(COLS * ROWS).fill(0),
    calls: [], effects: [], strikes: [], species: [], lineage: {}, events: [], stats: [],
    records: { oldestId: null, deadliestId: null, parentId: null },
    commandLog: [], firsts: [], visitors: { goose: null, souped: [] },
  };
  world.terrain = generateTerrain(world);
  seedPlants(world, SEED_PLANTS);
  const count = Math.min(merged.initialCreatures, merged.maxCreatures);
  for (let i = 0; i < count; i++) addAncestor(world);
  // Only in worlds big enough to take a hunter without it eating the whole starting population.
  if (count >= MIN_FOR_FORMS) addStartingForms(world);
  updateRecords(world);
  return world;
}

/** Ages calls and effects and drops the finished ones. */
function updateSignals(world: World): void {
  for (const k of world.calls) k.age++;
  world.calls = world.calls.filter((k) => k.age < CALL_LIFE);
  for (const e of world.effects) e.age++;
  world.effects = world.effects.filter((e) => e.age < e.duration);
}

function resolveDeaths(tick: Tick): void {
  const { world, causes } = tick;
  const survivors: Creature[] = [];
  const dead: [Creature, Parameters<typeof recordDeath>[2]][] = [];
  for (const c of world.creatures) {
    if (c.protected) {
      c.energy = Math.max(c.energy, 5);
      c.health = Math.max(c.health, 0.1);
      survivors.push(c);
    } else if (c.health <= 0) dead.push([c, causes.get(c.id) ?? 'exposure']);
    else if (c.energy <= 0) dead.push([c, 'starved']);
    else if (c.age >= lifespanTicks(c)) dead.push([c, 'old age']);
    else survivors.push(c);
  }
  world.creatures = survivors;
  for (const [c, cause] of dead) recordDeath(world, c, cause);
}

export function stepWorld(world: World): void {
  world.tick++;
  if (seasonChanges(world.tick)) emit(world, { kind: 'season', detail: seasonName(world.tick) });
  updateFood(world);
  hatchGuards(world);
  growVines(world);
  updatePatch(world);
  updateClimate(world);
  updateMothers(world);
  decayScent(world);
  updateSignals(world);
  if (world.settings.randomEvents) {
    maybeRandomEvent(world);
    maybeArrival(world);
  }
  updateVisitors(world);

  const foodHash = new SpatialHash<Food>(HASH_CELL);
  for (const f of world.food) foodHash.insert(f);
  // A grown cabbage is sensed from its edge: any whose edge, but not centre, is in sight join the nearby food.
  const grown = world.food.filter((f) => senseExtra(f) > 0);
  const cabbages = new Map<number, Food>();
  for (const f of world.food) if (f.giant === 'cabbage') cabbages.set(f.id, f);
  const callHash = new SpatialHash<Call>(HASH_CELL * 2);
  for (const k of world.calls) callHash.insert(k);
  const crew = crewCounts(world);
  const tick: Tick = {
    world, creatures: new SpatialHash<Creature>(HASH_CELL), causes: new Map(), births: [], crew, fed: titanShares(world, crew), mob: new Map(),
  };
  for (const c of world.creatures) {
    tick.creatures.insert(c);
    c.mood = 'idle';
  }
  tick.mob = mobCounts(world, tick.creatures);
  tick.morale = moraleByTitan(world, tick.crew);
  tick.shelter = shelterByTitan(world);
  const titans = updatePacks(world);

  for (const c of world.creatures) {
    if (c.health <= 0) continue; // killed earlier this tick
    c.age++;
    // Even the shortest sight outreaches every interaction, so one query serves both.
    const range = visionRange(c);
    const nearFood = foodHash.query(c.x, c.y, range);
    for (const f of grown) {
      const d = Math.hypot(f.x - c.x, f.y - c.y);
      if (d > range && d <= range + senseExtra(f)) nearFood.push(f);
    }
    const nearCreatures = tick.creatures.query(c.x, c.y, range);
    c.inputs = sense(world, c, nearFood, nearCreatures, callHash);
    const thought = think(c.brain, c.inputs, c.hidden);
    c.hidden = thought.hidden;
    c.outputs = thought.outputs;
    if (c.form === 'builder') (c.rideOn == null ? groundInstincts(world, c, nearFood) : riderInstincts(c));
    else if (c.form === 'magpie') magpieInstincts(world, c, nearFood, nearCreatures);
    else if (c.form === 'guard') guardInstincts(c, c.home === undefined ? undefined : cabbages.get(c.home), tick.creatures);
    else applyInstincts(c, nearCreatures, nearFood, world, tick.crew.get(c.id) ?? 0);
    if (c.form === 'blob') weakBlobsBackAway(c, nearFood);
    if (c.packTarget !== undefined && c.rideOn == null) { const prey = titans.get(c.packTarget); if (prey) packDrive(c, prey, tick.mob.get(prey.id)?.touching ?? 0); }
    act(tick, c, nearFood, nearCreatures);
  }

  updateCannons(tick);
  updateFights(tick);
  updateCaptures(world);
  updateDuelNews(world);
  processStrikes(tick);
  updateHandover(world);
  updateUpgrades(world);
  resolveDeaths(tick);
  for (const birth of tick.births) addCreature(world, birth);
  updateTitanLife(world);
  updateGrime(world);
  updateGrandfather(world);
  applySafetyNet(world);
  updateCrew(world);
  updateCrews(world);

  updateRecords(world);
  updatePopulationMilestones(world);
  if (world.tick % SPECIES_INTERVAL === 0) updateSpecies(world);
  if (world.tick % STAT_INTERVAL === 0) {
    pruneLineage(world);
    sampleStats(world);
  }
}
