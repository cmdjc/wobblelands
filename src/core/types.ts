/**
 * Shared data model. Everything inside World is plain JSON (no classes, Maps,
 * typed arrays, Infinity or NaN) so that save/load and replay are trivial.
 */

export const TERRAIN = ['grass', 'forest', 'desert', 'tundra', 'swamp', 'water', 'rock', 'patch'] as const;
export type TerrainKind = (typeof TERRAIN)[number];

export interface Terrain {
  cols: number;
  rows: number;
  /** Row-major indices into TERRAIN, length cols*rows. */
  cells: number[];
}

export interface Genome {
  size: number;          // 0.5..2.5   body radius multiplier
  speed: number;         // 0.5..2.5   max speed multiplier
  sense: number;         // 0.5..2.0   vision range multiplier
  fov: number;           // 0.2..1.0   fraction of a full circle it can see
  diet: number;          // 0 herbivore .. 1 carnivore
  toxinResist: number;   // 0..1
  thermal: number;       // -1 likes cold .. 1 likes heat
  lifespan: number;      // 0.5..2.0
  brood: number;         // 0.2..0.8   share of parent energy given to a child
  sexuality: number;     // 0..1; >0.5 means the creature needs a mate
  choosiness: number;    // 0..1; how similar a mate must be
  hue: number;           // 0..360 (wraps)
  pattern: number;       // 0..1 cosmetic
}
export type GeneName = keyof Genome;

/** Order matters: brain weights index into these. Used as labels by the brain view. */
export const BRAIN_INPUTS = [
  'bias', 'energy', 'health', 'age', 'temp stress',
  'plant near', 'plant angle', 'plant toxic',
  'meat near', 'meat angle',
  'other near', 'other angle', 'other bigger', 'other kin', 'other fierce',
  'wall ahead', 'scent left', 'scent right',
  'call near', 'call angle',
] as const;
export const BRAIN_OUTPUTS = [
  'turn', 'thrust', 'eat', 'attack', 'breed', 'call', 'scent', 'share',
] as const;

export type DeathCause =
  | 'starved' | 'old age' | 'eaten' | 'poisoned' | 'exposure' | 'smitten' | 'meteor' | 'goose' | 'mobbed' | 'pricked' | 'fought' | 'rival';

/** Body plan. Blobs are the evolving ancestors; brutes and darts are the boxy hunter and its triangle counter; a titan is a peaceful giant that stomps brutes; builders are tiny hard-hatted creatures that raise forts; magpies are small blue-black thieves that carry blocks off to a nest; guards are tiny armoured bugs that hatch from big cabbages and bite whoever overgrazes them. */
export const FORMS = ['blob', 'brute', 'dart', 'titan', 'builder', 'magpie', 'guard'] as const;
export type Form = (typeof FORMS)[number];

export type Mood = 'idle' | 'eating' | 'attacking' | 'hurt' | 'love' | 'calling' | 'sharing';

export interface Creature {
  id: number;
  name: string;
  speciesId: number;
  form: Form;
  x: number;
  y: number;
  heading: number;       // radians
  speed: number;         // current, world units per tick
  energy: number;
  health: number;        // 0..1
  age: number;           // ticks
  born: number;          // tick
  generation: number;
  parents: number[];     // 0, 1 or 2 ids
  children: number;
  kills: number;
  meals: number;
  genome: Genome;
  brain: number[];       // weights, see sim/brain.ts
  hidden: number[];      // recurrent memory, length HIDDEN
  inputs: number[];      // last tick, length BRAIN_INPUTS.length
  outputs: number[];     // last tick, length BRAIN_OUTPUTS.length, each -1..1
  breedCooldown: number; // ticks
  attackCooldown: number;
  mood: Mood;
  protected: boolean;    // god-protected: cannot die
  /** A builder's or magpie's load; absent or null when empty. */
  carrying?: Block | null;
  /** Builders: ticks spent quarrying; negative while setting a block down. Magpies: ticks left before the next theft. */
  work?: number;
  /** Builders only: the titan this builder is riding on, if any. */
  rideOn?: number | null;
  /** Magpies only: where stolen blocks are dropped. Chosen on the first theft; children inherit it. */
  nest?: { x: number; y: number };
  /** Magpies only: the tick of the last theft that was announced. */
  stoleAt?: number;
  /** Guards only: the id of the cabbage they live on and defend. Absent for guards the gods dropped far from any cabbage. */
  home?: number;
  /** Smoothed turn command (momentum): -1..1, see live() in sim/actions.ts. Absent in old saves (0). */
  turnCmd?: number;
  /** Titans: turn rate (radians per tick, signed) and whether the titan is standing and pivoting to face its goal. Absent in old saves (0, false). */
  yaw?: number;
  pivoting?: boolean;
  /** Titans: how dirty the hide is (mud, moss, barnacles, droppings) and how many parasites it carries, 0..1. Absent in old saves (0). */
  grime?: number;
  pests?: number;
  /** Titans: the angle (radians, relative to the heading) to this tick's steering goal; set by steer() and consumed by live(), never kept between ticks. */
  aim?: number;
  /** Smoothed thrust command, -1..1; absent in old saves (starts at the brain's output). */
  thrustCmd?: number;
  /** Builders, magpies and titans: true while hungry, entering below 35% and leaving above 50% of max energy. */
  hungry?: boolean;
  /** Titans: the committed destination, what it is (food, wander or rest) and the tick it holds until. */
  goalX?: number;
  goalY?: number;
  goalKind?: 'food' | 'wander' | 'rest' | 'rival' | 'flee';
  goalUntil?: number;
  /** Titans: the enemy titan a 'rival' or 'flee' goal is about. */
  goalTarget?: number;
  /** Titans: the size it was born or resized with; its size grows from this with age. Absent in old saves. */
  baseSize?: number;
  /** Titans: its age when it last had a baby. Absent means never. */
  lastBirth?: number;
  /** Titans: the one grandfather titan. Absent for everyone else. */
  grandfather?: true;
  /** Titans: the tick its energy share first rose to the fed level, or null after a dip. Absent: never tracked. */
  fedSince?: number | null;
  /** The grandfather: the tick it was crowned and the size it had then; its size grows from one to 37 over 600 ticks. */
  crownedAt?: number;
  crownSize?: number;
  /** The grandfather: the tick of its last remark about the forest it leaves behind. */
  seedNoteAt?: number;
  /** Carnivores hunting a titan together: the id of the pack's leader, the titan hunted and the tick the hunt ends. Absent when not in a pack. */
  pack?: number;
  packTarget?: number;
  packUntil?: number;
  /** Titans: the tick a pack last formed against it, so the same titan is not hunted again at once. */
  packedAt?: number;
  /** A titan hunter: it arrived to kill a titan, never breeds and lives briefly. */
  hunter?: true;
  /** Builders in a crew: the foreman's creature id (the lowest id in the team). Absent when working alone. */
  crewId?: number;
  /** Builders in a crew: what the team does when no fort or monument needs blocks. Absent: the old block work. */
  job?: Job;
  /** Which tribe this builder or titan (and anything they breed) belongs to: absent or 0 is the home tribe, 1 the rivals. */
  tribe?: number;
  /** Builders: the id of the enemy fort being raided; absent when not raiding. */
  raidId?: number;
  /** Builders: flees (walks away from the enemy) until this tick, after being beaten below a quarter of its health. */
  fleeUntil?: number;
  /** Builders: the tick of the last blow it dealt in a fight (drawn as an angry mark for a few ticks). */
  fightAt?: number;
}

/** What a builder crew can do besides raising forts and monuments. */
export const JOBS = ['maintain', 'farm', 'haul', 'clean'] as const;
export type Job = (typeof JOBS)[number];

/** Running totals of what crews have done, for the balance reports. Absent until a crew first does something. */
export interface CrewStats {
  plantings?: number;
  waterings?: number;
  deliveries?: number;
  gifts?: number;
  hammers?: number;
}

/** What builders carry. */
export const BLOCKS = ['wood', 'stone', 'leaf'] as const;
export type Block = (typeof BLOCKS)[number];

/** Loose blocks lying on the ground. */
export interface BlockPile { id: number; x: number; y: number; kind: Block; count: number }

/**
 * A growing stack of blocks. carrierId is the titan carrying it. While a titan stands loading it,
 * loaderId is that titan and loadStart the tick the loading began.
 */
export interface Fort {
  id: number; x: number; y: number; wood: number; stone: number; carrierId: number | null;
  /** Cabbage-leaf blocks; absent in older saves (none). */
  leaf?: number;
  loaderId?: number | null; loadStart?: number | null;
  /** The tick each cannon last fired, by cannon number. */
  shots?: number[];
  /** Damage from shots, rides and bites, 0 (kept up) to 1 (neglected); riders hammer it away. Absent: 0. */
  wear?: number;
  /** Shelter its riders have put up for the season: awnings in heat, roofed huts with stoves in cold. Absent: none (see sim/shelter.ts). */
  cover?: 'awning' | 'roof';
  /** The tribe whose fort this is: absent or 0 is the home tribe, 1 the rivals. */
  tribe?: number;
  /** A ground fort being taken: the tribe that outnumbers its defenders, and the tick it began. Absent when nobody is. */
  capture?: { tribe: number; since: number };
  /** Cannon tech levels (0..4 per track); absent: all 0. */
  upgrades?: { range: number; rate: number; armor: number };
  /** Ticks of the last enemy hit on the carrying titan and of the last hit its cannons landed on an enemy titan: what the crew upgrade for. */
  battle?: { hit?: number; shot?: number };
}

/** Giant food: a ham slab (meat) or a cabbage (a plant that regrows). */
export const GIANTS = ['slab', 'cabbage'] as const;
export type Giant = (typeof GIANTS)[number];

/** A runner a mature cabbage sends out. A baby cabbage sprouts at its tip once `grown` reaches `length`. */
export interface Vine {
  /** Direction from the cabbage's centre, radians. */
  angle: number;
  /** Units from the cabbage's rim to the tip, fixed when the vine starts. */
  length: number;
  /** How far the tip has crept, 0..length. */
  grown: number;
  sprouted: boolean;
}

export interface Food {
  id: number;
  kind: 'plant' | 'meat';
  /** Absent for ordinary food. */
  giant?: Giant;
  x: number;
  y: number;
  energy: number;
  toxicity: number;      // 0..1
  age: number;
  /** Cabbages only: up to 3 vines (6 for a mother). Absent when none. */
  vines?: Vine[];
  /** A baby cabbage: id of the cabbage whose vine it grew from. */
  parent?: number;
  /** Cabbages only: the mother of a patch, far bigger than the rest. */
  mother?: boolean;
  /** Mother cabbages only: her name. */
  name?: string;
  /** A titan's grand corpse (meat): the titan's size and name. Absent for ordinary food. */
  corpse?: { size: number; name: string };
}

/** A memorial to a dead titan that builders raise from blocks. Stays for ever once built. */
export interface Monument {
  id: number; x: number; y: number;
  /** The titan's name and size. */
  name: string; size: number;
  /** Blocks laid so far. */
  blocks: number;
  built: boolean;
  /** A grandfather titan's memorial: bigger. */
  grandfather?: true;
  /** The tick the site was marked. */
  born: number;
  /** The dead titan's tribe: only that tribe's builders raise it. */
  tribe?: number;
}

/** The legacy of a titan: kept for the encyclopedia's hall of fame. */
export interface TitanRecord {
  id: number; name: string; born: number;
  died?: number; cause?: DeathCause;
  /** Peak size. */
  size: number;
  babies: number; kills: number; forts: number;
  /** The grandfather titan's record. */
  grandfather?: true;
  /** The titan's tribe: 1 for the rivals. Absent: the home tribe. */
  tribe?: number;
}

export interface Call { x: number; y: number; from: number; age: number }

export interface Species {
  id: number;
  name: string;
  latin: string;
  parentId: number | null;
  /** Absent for ordinary blobs. */
  form?: Form;
  bornTick: number;
  extinctTick: number | null;
  founder: Genome;
  count: number;
  peakCount: number;
  totalBorn: number;
}

/** Minimal record kept for family trees after a creature dies. */
export interface Ancestor {
  id: number;
  name: string;
  speciesId: number;
  parents: number[];
  born: number;
  died: number | null;
  cause: DeathCause | null;
}

export type EventKind =
  | 'birth' | 'death' | 'kill' | 'first-meal' | 'first-kill' | 'first-sex'
  | 'speciation' | 'extinction' | 'share' | 'record' | 'population'
  | 'disaster' | 'goose' | 'soup' | 'rain' | 'god' | 'arrival' | 'build' | 'steal' | 'guard' | 'vine' | 'patch' | 'mother' | 'season' | 'pack';

export interface SimEvent {
  id: number;
  tick: number;
  kind: EventKind;
  actor?: string;        // creature name
  actorId?: number;
  target?: string;
  targetId?: number;
  speciesId?: number;
  species?: string;      // species name at the time
  cause?: DeathCause;
  value?: number;        // age in ticks, population, children count...
  detail?: string;       // god command type, record type, disaster type
}

export interface Effect {
  kind: 'meteor' | 'lightning' | 'goose' | 'soup' | 'rain' | 'dust' | 'cannonball' | 'drops' | 'rope';
  x: number;
  y: number;
  /** Where a cannonball lands. */
  tx?: number;
  ty?: number;
  /** A cannonball: the firing fort's top upgrade level, for its colour. Absent: 0. */
  tier?: number;
  radius: number;
  age: number;
  duration: number;
}

/** A projectile in flight: it does its damage when `due` comes round, not when it is launched. */
export interface Strike {
  kind: 'meteor' | 'cannon';
  /** Where it lands (a cannonball: where it was aimed). */
  x: number;
  y: number;
  /** Meteor blast radius. */
  radius?: number;
  /** Cannonball: the creature aimed at, the one credited with the shot, and the titan that carries the gun. */
  targetId?: number;
  gunnerId?: number;
  shooterId?: number;
  /** Cannonball: the tribe that fired it (absent: the home tribe); it never hurts its own tribe. */
  tribe?: number;
  /** World tick of the landing. */
  due: number;
}

export interface Settings {
  mutationRate: number;      // multiplier, default 1
  plantGrowth: number;       // multiplier, default 1
  temperature: number;       // global shift -1..1, default 0
  metabolism: number;        // energy cost multiplier, default 1
  initialCreatures: number;  // default 150
  maxCreatures: number;      // default 700
  randomEvents: boolean;     // default true
}

export const DEFAULT_SETTINGS: Settings = {
  mutationRate: 1, plantGrowth: 1, temperature: 0, metabolism: 1,
  initialCreatures: 150, maxCreatures: 700, randomEvents: true,
};

export interface StatSample {
  tick: number;
  population: number;
  plants: number;
  species: Record<number, number>; // speciesId -> count
  avg: { size: number; speed: number; sense: number; diet: number; toxinResist: number; thermal: number; sexuality: number };
}

export type Command =
  | { type: 'food'; x: number; y: number; meat: boolean; toxic: boolean }
  | { type: 'giant'; x: number; y: number; giant: Giant }
  | { type: 'fertilise'; x: number; y: number }
  | { type: 'spawn'; x: number; y: number; fromId?: number; form?: Form }
  | { type: 'smite'; creatureId: number }
  | { type: 'meteor'; x: number; y: number; radius: number }
  | { type: 'paint'; x: number; y: number; radius: number; terrain: TerrainKind }
  | { type: 'setting'; key: keyof Settings; value: number | boolean }
  | { type: 'clone'; creatureId: number }
  | { type: 'pair'; a: number; b: number }
  | { type: 'protect'; creatureId: number; value: boolean }
  | { type: 'editGene'; creatureId: number; gene: GeneName; value: number }
  | { type: 'mutate'; creatureId: number }
  | { type: 'resize'; creatureId: number; size: number }
  | { type: 'blocks'; x: number; y: number };

export interface LoggedCommand { tick: number; command: Command }

export interface Records {
  oldestId: number | null;     // living creature with greatest age
  deadliestId: number | null;  // living creature with most kills (>0)
  parentId: number | null;     // living creature with most children (>0)
}

export interface World {
  seed: string;
  tick: number;
  rngState: number;
  nextId: number;              // shared counter for creatures, food, species, events
  settings: Settings;
  initialSettings: Settings;
  terrain: Terrain;
  /** The biome of each cell before the seasons changed it (frost, desert, dried lakes). Only present once something has changed. */
  baseTerrain?: number[];
  creatures: Creature[];
  food: Food[];
  blocks: BlockPile[];         // loose building blocks
  forts: Fort[];
  scent: number[];             // COLS*ROWS, 0..1
  calls: Call[];
  effects: Effect[];
  /** Meteors and cannonballs in the air. Absent in older saves. */
  strikes?: Strike[];
  species: Species[];
  lineage: Record<number, Ancestor>;
  events: SimEvent[];          // oldest first, capped at MAX_EVENTS
  stats: StatSample[];
  records: Records;
  commandLog: LoggedCommand[];
  firsts: string[];            // once-only milestones already announced
  visitors: Visitors;
  /** Memorials to dead titans. Absent in older saves. */
  monuments?: Monument[];
  /** Titan hall of fame. Absent in older saves. */
  titanRecords?: TitanRecord[];
  /** What builder crews have done. Absent in older saves and until they first work. */
  crewStats?: CrewStats;
  /** Set once the rival tribe has arrived (they come at most once): the tick, and their titan's name. Absent in older saves and until then. */
  rivals?: { arrived: number; name: string; stats?: RivalStats; raidNews?: number };
}

/** Running counts of the quarrel between the tribes; created when the first thing happens. */
export interface RivalStats { raids: number; stolen: number; fights: number; kills: number; captures: number }

/** State of the absurd events that outlives their visual effect. */
export interface Visitors {
  /** The goose's wandering; its position and lifetime are the 'goose' effect. */
  goose: { heading: number; cooldown: number } | null;
  souped: number[];            // ids of living creatures that have sipped the soup
}
