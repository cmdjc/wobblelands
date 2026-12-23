/** Birth, death, family trees, records and milestones. */
import { HIDDEN, MAX_STATS, TICKS_PER_SECOND, WORLD_H, WORLD_W } from '../core/config';
import { clamp, rand, randInt, randRange } from '../core/rng';
import { BRAIN_INPUTS, BRAIN_OUTPUTS } from '../core/types';
import type { Ancestor, Creature, DeathCause, Form, Genome, StatSample, World } from '../core/types';
import { creatureName, titanName } from '../flavor/names';
import { mutateBrain, randomBrain } from './brain';
import { emit } from './events';
import { addCorpse, addFood } from './food';
import { mutateGenome, randomGenome } from './genome';
import { FORM_CAP, formCap, builderGenome, bruteGenome, dartGenome, guardGenome, hunterGenome, magpieGenome, pinGenome, titanGenome } from './forms';
import { assignSpecies } from './species';
import { startRecord, titanDied } from './legacy';
import { terrainAt } from './terrain';

const LIFESPAN_TICKS = 6000;
const ENERGY_PER_SIZE = 100;
const RADIUS_PER_SIZE = 9;
const START_ENERGY = 0.7; // share of maxEnergy for a fresh ancestor
const CORPSE_PER_SIZE = 25;
const CORPSE_SHARE = 0.6;
/** While a world is younger than this, a near-empty one is topped up with ancestors. */
export const SAFETY_TICKS = 9000;
const SAFETY_MIN = 40;
const SAFETY_BATCH = 5;
const SAFETY_INTERVAL = 30;
/** Shares of ancestors born as omnivores, or needing a mate, so those ways of life get a chance early. */
const OMNIVORE_SHARE = 0.15;
const OMNIVORE_DIET: [number, number] = [0.5, 0.8];
const OMNIVORE_TEMPER = 1.2; // added to the attack bias
const SEXUAL_SHARE = 0.25;
const SEXUAL_GENE: [number, number] = [0.6, 0.9];
const LINEAGE_GENERATIONS = 5;
const LINEAGE_RECENT_DEAD = 500;
const POPULATION_MILESTONES = [200, 300, 400, 500, 600, 700];
/** Sizes of the steps at which a record is worth announcing again. */
const AGE_STEP = 5 * 10 * TICKS_PER_SECOND; // 5 days
const KILL_STEP = 3;
const CHILD_STEP = 5;

export const radiusOf = (g: Genome) => RADIUS_PER_SIZE * g.size;
export const maxEnergy = (g: Genome) => ENERGY_PER_SIZE * g.size;
export const maxAge = (g: Genome) => LIFESPAN_TICKS * g.lifespan;
/** Titans live this many times as long as their lifespan gene says. */
export const TITAN_LIFE_MULT = 2;
/** The grandfather titan lives this many times as long again as a normal titan. */
export const GRANDFATHER_LIFE_MULT = 1.5;
/** Ticks a creature lives at most: what ageing and death go by. */
export const lifespanTicks = (c: Pick<Creature, 'form' | 'genome' | 'grandfather'>) =>
  maxAge(c.genome) * (c.form === 'titan' ? TITAN_LIFE_MULT * (c.grandfather ? GRANDFATHER_LIFE_MULT : 1) : 1);

export interface NewCreature {
  x: number;
  y: number;
  genome: Genome;
  brain: number[];
  parents?: Creature[];
  /** Join this species instead of letting the genome decide. */
  speciesId?: number;
  energy?: number;
  /** Overrides the generated name. */
  name?: string;
  /** Defaults to the first parent's form, else blob. */
  form?: Form;
  /** Defaults to the first parent's tribe; 0 (the home tribe) is never written down. */
  tribe?: number;
}

function joinSpecies(world: World, speciesId: number): void {
  const s = world.species.find((o) => o.id === speciesId);
  if (!s) return;
  s.extinctTick = null;
  s.count++;
  s.totalBorn++;
  s.peakCount = Math.max(s.peakCount, s.count);
}

/** Adds a creature with its name, species and family tree entry. Does not check maxCreatures. */
export function addCreature(world: World, init: NewCreature): Creature {
  const parents = init.parents ?? [];
  const form = init.form ?? parents[0]?.form ?? 'blob';
  const genome = pinGenome(form, init.genome);
  const tribe = init.tribe ?? parents[0]?.tribe ?? 0;
  let speciesId = init.speciesId;
  if (speciesId === undefined) speciesId = assignSpecies(world, genome, parents[0]?.speciesId ?? null, form);
  else joinSpecies(world, speciesId);
  const id = world.nextId++;
  const c: Creature = {
    id, name: init.name ?? (form === 'titan' ? titanName(world.seed, id) : creatureName(world.seed, id)), speciesId, form,
    x: init.x, y: init.y, heading: rand(world) * Math.PI * 2, speed: 0,
    energy: Math.min(init.energy ?? maxEnergy(genome) * START_ENERGY, maxEnergy(genome)),
    health: 1, age: 0, born: world.tick,
    generation: parents.length ? Math.max(...parents.map((p) => p.generation)) + 1 : 0,
    parents: parents.map((p) => p.id), children: 0, kills: 0, meals: 0,
    genome, brain: init.brain,
    hidden: new Array(HIDDEN).fill(0),
    inputs: new Array(BRAIN_INPUTS.length).fill(0),
    outputs: new Array(BRAIN_OUTPUTS.length).fill(0),
    breedCooldown: 100 + randInt(world, 300), attackCooldown: 0, mood: 'idle', protected: false,
    ...(tribe ? { tribe } : {}),
  };
  world.creatures.push(c);
  world.lineage[id] = {
    id, name: c.name, speciesId, parents: [...c.parents], born: world.tick, died: null, cause: null,
  };
  if (form === 'titan') startRecord(world, c);
  if (form === 'magpie' && parents[0]?.nest) c.nest = { ...parents[0].nest };
  for (const p of parents) p.children++;
  const [parent] = parents;
  if (parent) {
    emit(world, {
      kind: 'birth', actor: parent.name, actorId: parent.id, target: c.name, targetId: id,
      speciesId, value: parent.children, ...(form === 'titan' ? { detail: 'titan' } : {}),
    });
  }
  return c;
}

/** A dry, open spot anywhere in the world. */
export function openSpot(world: World): { x: number; y: number } {
  let x = 0, y = 0;
  for (let i = 0; i < 20; i++) {
    x = randRange(world, 0, WORLD_W - 1);
    y = randRange(world, 0, WORLD_H - 1);
    const t = terrainAt(world.terrain, x, y);
    if (t !== 'rock' && t !== 'water') break;
  }
  return { x, y };
}

const OUTPUT_ROW = HIDDEN + 1;
/** Ancestors' output weights are random but damped, with a few inborn leanings. */
const ANCESTOR_LEANINGS: Partial<Record<(typeof BRAIN_OUTPUTS)[number], { damping: number; bias: number }>> = {
  turn: { damping: 0.2, bias: 0 },
  thrust: { damping: 0.4, bias: 0.8 },
  eat: { damping: 0.4, bias: 1 },
  attack: { damping: 0.5, bias: -1 },
  breed: { damping: 0.4, bias: 0.8 },
};

function ancestorBrain(world: World): number[] {
  const brain = randomBrain(world);
  const outputStart = brain.length - OUTPUT_ROW * BRAIN_OUTPUTS.length;
  BRAIN_OUTPUTS.forEach((name, o) => {
    const leaning = ANCESTOR_LEANINGS[name];
    if (!leaning) return;
    const row = outputStart + o * OUTPUT_ROW;
    for (let k = 0; k < OUTPUT_ROW; k++) brain[row + k] *= leaning.damping;
    brain[row + HIDDEN] += leaning.bias;
  });
  return brain;
}

/** A clueless ancestor. All of them are small variations on the first species' founder. */
export function addAncestor(world: World): Creature {
  const founding = world.species[0];
  const genome = founding ? mutateGenome(founding.founder, world, 1) : randomGenome(world);
  const brain = ancestorBrain(world);
  const roll = rand(world);
  if (roll < OMNIVORE_SHARE) {
    genome.diet = randRange(world, ...OMNIVORE_DIET);
    const attackBias = brain.length - OUTPUT_ROW * (BRAIN_OUTPUTS.length - BRAIN_OUTPUTS.indexOf('attack')) + HIDDEN;
    brain[attackBias] += OMNIVORE_TEMPER;
  } else if (roll < OMNIVORE_SHARE + SEXUAL_SHARE) {
    genome.sexuality = randRange(world, ...SEXUAL_GENE);
  }
  return addCreature(world, { ...openSpot(world), genome, brain, speciesId: founding?.id });
}

/** Starting numbers of the boxy hunter and its counter, in a fresh world. */
export const START_BRUTES = 1;
export const START_DART_PACKS = 2;
export const PACK_SPREAD = 14;
export const START_BUILDERS = 5;
export const BUILDER_CREW = 3;
export const START_MAGPIES = 3;
export const MAGPIE_FLOCK = 2;

const founderGenome = (world: World): Genome =>
  world.species[0]?.founder ?? randomGenome(world);

/** A brute: big, square, and not to be argued with. */
export function addBrute(world: World, x: number, y: number): Creature {
  return addCreature(world, { x, y, form: 'brute', genome: bruteGenome(founderGenome(world)), brain: ancestorBrain(world) });
}

/** A peaceful giant. */
export function addTitan(world: World, x: number, y: number, extra: { tribe?: number; name?: string } = {}): Creature {
  return addCreature(world, { x, y, form: 'titan', genome: titanGenome(founderGenome(world)), brain: ancestorBrain(world), ...extra });
}

/** A crew of builders close together. Stops at the builder cap and at maxCreatures; returns who was added. */
export function addBuilderCrew(world: World, x: number, y: number, n = BUILDER_CREW, tribe = 0): Creature[] {
  const have = world.creatures.filter((c) => c.form === 'builder').length;
  const room = Math.min(n, formCap(world, 'builder') - have, world.settings.maxCreatures - world.creatures.length);
  const crew: Creature[] = [];
  for (let i = 0; i < room; i++) {
    const angle = (i / Math.max(1, room)) * Math.PI * 2;
    crew.push(addCreature(world, {
      x: x + Math.cos(angle) * PACK_SPREAD, y: y + Math.sin(angle) * PACK_SPREAD,
      form: 'builder', genome: builderGenome(founderGenome(world)), brain: ancestorBrain(world), tribe,
    }));
  }
  return crew;
}

/** Titan hunters spread round a spot, flagged and hungry. Stops at maxCreatures; returns who was added. */
export function addHunters(world: World, x: number, y: number, n: number): Creature[] {
  const room = Math.min(n, world.settings.maxCreatures - world.creatures.length);
  const out: Creature[] = [];
  for (let i = 0; i < room; i++) {
    const angle = (i / Math.max(1, room)) * Math.PI * 2;
    const genome = hunterGenome(founderGenome(world));
    const c = addCreature(world, {
      x: x + Math.cos(angle) * PACK_SPREAD * 2, y: y + Math.sin(angle) * PACK_SPREAD * 2,
      genome, brain: ancestorBrain(world), energy: maxEnergy(genome) * 0.5,
    });
    c.hunter = true;
    out.push(c);
  }
  return out;
}

/** A flock of magpies close together. Stops at the magpie cap and at maxCreatures; returns who was added. */
export function addMagpies(world: World, x: number, y: number, n = MAGPIE_FLOCK): Creature[] {
  const have = world.creatures.filter((c) => c.form === 'magpie').length;
  const room = Math.min(n, FORM_CAP.magpie - have, world.settings.maxCreatures - world.creatures.length);
  const flock: Creature[] = [];
  for (let i = 0; i < room; i++) {
    const angle = (i / Math.max(1, room)) * Math.PI * 2;
    flock.push(addCreature(world, {
      x: x + Math.cos(angle) * PACK_SPREAD, y: y + Math.sin(angle) * PACK_SPREAD,
      form: 'magpie', genome: magpieGenome(founderGenome(world)), brain: ancestorBrain(world),
    }));
  }
  return flock;
}

/** Guards close together, living on the cabbage with this food id (if any). Stops at the guard cap and at maxCreatures; returns who was added. */
export function addGuards(world: World, x: number, y: number, n: number, home?: number): Creature[] {
  const have = world.creatures.filter((c) => c.form === 'guard').length;
  const room = Math.min(n, FORM_CAP.guard - have, world.settings.maxCreatures - world.creatures.length);
  const out: Creature[] = [];
  for (let i = 0; i < room; i++) {
    const angle = (i / Math.max(1, room)) * Math.PI * 2;
    const c = addCreature(world, {
      x: x + Math.cos(angle) * (room > 1 ? PACK_SPREAD / 2 : 0), y: y + Math.sin(angle) * (room > 1 ? PACK_SPREAD / 2 : 0),
      form: 'guard', genome: guardGenome(founderGenome(world)), brain: ancestorBrain(world),
    });
    if (home !== undefined) c.home = home;
    out.push(c);
  }
  return out;
}

/** Three darts, close together, which is the whole point of them. */
export function addDartPack(world: World, x: number, y: number): Creature[] {
  const pack: Creature[] = [];
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    pack.push(addCreature(world, {
      x: x + Math.cos(angle) * PACK_SPREAD, y: y + Math.sin(angle) * PACK_SPREAD,
      form: 'dart', genome: dartGenome(founderGenome(world)), brain: ancestorBrain(world),
    }));
  }
  return pack;
}

/** The hunter and its counter that every new world starts with. */
export function addStartingForms(world: World): void {
  for (let i = 0; i < START_BRUTES; i++) addBrute(world, ...spot(world));
  for (let i = 0; i < START_DART_PACKS; i++) addDartPack(world, ...spot(world));
  addBuilderCrew(world, ...spot(world), START_BUILDERS);
  addTitan(world, ...spot(world));
  addMagpies(world, ...spot(world), START_MAGPIES);
}
const spot = (world: World): [number, number] => {
  const { x, y } = openSpot(world);
  return [x, y];
};

export function applySafetyNet(world: World): void {
  const wanted = world.initialSettings.initialCreatures;
  if (world.tick >= SAFETY_TICKS || world.tick % SAFETY_INTERVAL !== 0 || wanted <= 0) return;
  if (world.creatures.filter((c) => c.form === 'blob').length >= Math.min(SAFETY_MIN, wanted)) return;
  for (let i = 0; i < SAFETY_BATCH && world.creatures.length < world.settings.maxCreatures; i++) {
    addAncestor(world);
  }
}

/** Child genome and brain are mutated copies (or a mutated mix) of the parents'. */
export function inherit(
  world: World, genome: Genome, brain: number[], boost = 1,
): { genome: Genome; brain: number[] } {
  const rate = world.settings.mutationRate * boost;
  return { genome: mutateGenome(genome, world, rate), brain: mutateBrain(brain, world, rate) };
}

/** Corpse, family tree and announcement. The caller removes the creature from world.creatures. */
export function recordDeath(world: World, c: Creature, cause: DeathCause): void {
  const titan = c.form === 'titan';
  if (titan) addCorpse(world, c.x, c.y, c.genome.size, c.name);
  else addFood(world, 'meat', c.x, c.y, CORPSE_PER_SIZE * c.genome.size + CORPSE_SHARE * Math.max(0, c.energy), 0);
  const entry = world.lineage[c.id];
  if (entry) {
    entry.died = world.tick;
    entry.cause = cause;
  }
  emit(world, {
    kind: 'death', actor: c.name, actorId: c.id, speciesId: c.speciesId, cause, value: c.age, ...(titan ? { detail: c.grandfather ? 'grandfather-death' : cause === 'rival' ? 'rival-kill' : 'titan' } : {}),
  });
  if (titan) {
    titanDied(world, c, cause);
    // If anyone is left to build, they say a few words.
    if (world.creatures.some((b) => b.form === 'builder' && b.health > 0)) {
      emit(world, { kind: 'build', detail: 'funeral', actor: c.name, actorId: c.id });
    }
  }
}

/** Removes a creature at once, even a protected one. Unknown or dead creatures are ignored. */
export function killCreature(world: World, c: Creature, cause: DeathCause): void {
  const i = world.creatures.indexOf(c);
  if (i < 0) return;
  world.creatures.splice(i, 1);
  recordDeath(world, c, cause);
}

/** Keeps the living, their recent ancestors and the latest dead. */
export function pruneLineage(world: World): void {
  const kept: Record<number, Ancestor> = {};
  let generation: number[] = world.creatures.map((c) => c.id);
  for (let depth = 0; depth <= LINEAGE_GENERATIONS; depth++) {
    const next: number[] = [];
    for (const id of generation) {
      const entry = world.lineage[id];
      if (!entry || kept[id]) continue;
      kept[id] = entry;
      next.push(...entry.parents);
    }
    generation = next;
  }
  Object.values(world.lineage)
    .filter((a) => a.died !== null && !kept[a.id])
    .sort((a, b) => b.died! - a.died! || b.id - a.id)
    .slice(0, LINEAGE_RECENT_DEAD)
    .forEach((a) => { kept[a.id] = a; });
  world.lineage = kept;
}

/** Announces a record the first time it reaches each new step. */
function announceRecord(world: World, c: Creature, detail: string, value: number, step: number): void {
  const level = Math.floor(value / step);
  const prefix = `record:${detail}:`;
  const i = world.firsts.findIndex((f) => f.startsWith(prefix));
  // The first age step is every creature's second week: start announcing from the second.
  const floor = detail === 'oldest' ? 1 : 0;
  if (level <= (i < 0 ? floor : Number(world.firsts[i].slice(prefix.length)))) return;
  if (i < 0) world.firsts.push(prefix + level);
  else world.firsts[i] = prefix + level;
  emit(world, { kind: 'record', detail, actor: c.name, actorId: c.id, speciesId: c.speciesId, value });
}

export function updateRecords(world: World): void {
  let oldest: Creature | undefined, deadliest: Creature | undefined, parent: Creature | undefined;
  for (const c of world.creatures) {
    if (!oldest || c.age > oldest.age) oldest = c;
    if (c.kills > (deadliest?.kills ?? 0)) deadliest = c;
    if (c.children > (parent?.children ?? 0)) parent = c;
  }
  world.records = {
    oldestId: oldest?.id ?? null, deadliestId: deadliest?.id ?? null, parentId: parent?.id ?? null,
  };
  if (oldest) announceRecord(world, oldest, 'oldest', oldest.age, AGE_STEP);
  if (deadliest) announceRecord(world, deadliest, 'deadliest', deadliest.kills, KILL_STEP);
  if (parent) announceRecord(world, parent, 'parent', parent.children, CHILD_STEP);
}

/** Emits an event the first time only. Returns whether it did. */
export function once(world: World, key: string, event: Parameters<typeof emit>[1]): boolean {
  if (world.firsts.includes(key)) return false;
  world.firsts.push(key);
  emit(world, event);
  return true;
}

export function updatePopulationMilestones(world: World): void {
  const population = world.creatures.length;
  for (const n of POPULATION_MILESTONES) {
    if (population >= n) once(world, `population:${n}`, { kind: 'population', value: n });
  }
  const empty = 'population:empty';
  if (population > 0) {
    const i = world.firsts.indexOf(empty);
    if (i >= 0) world.firsts.splice(i, 1);
  } else if (Object.keys(world.lineage).length > 0) {
    once(world, empty, { kind: 'population', value: 0 });
  }
}

export function sampleStats(world: World): void {
  const n = world.creatures.length;
  const species: Record<number, number> = {};
  const avg: StatSample['avg'] = { size: 0, speed: 0, sense: 0, diet: 0, toxinResist: 0, thermal: 0, sexuality: 0 };
  const genes = Object.keys(avg) as (keyof StatSample['avg'])[];
  for (const c of world.creatures) {
    species[c.speciesId] = (species[c.speciesId] ?? 0) + 1;
    for (const g of genes) avg[g] += c.genome[g];
  }
  if (n > 0) for (const g of genes) avg[g] = clamp(avg[g] / n, -1, 3);
  let plants = 0;
  for (const f of world.food) if (f.kind === 'plant') plants++;
  world.stats.push({ tick: world.tick, population: n, plants, species, avg });
  if (world.stats.length > MAX_STATS) world.stats.splice(0, world.stats.length - MAX_STATS);
}
