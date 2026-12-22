import { TICKS_PER_SECOND, WORLD_H, WORLD_W } from '../core/config';
import { chance, clamp, rand, randInt, randRange } from '../core/rng';
import type { Food, Giant, TerrainKind, World } from '../core/types';
import { emit } from './events';
import { localTemperature, plantHeatFactor, rotRate } from './season';
import { terrainAt } from './terrain';

export const PLANT_ENERGY = 20;
export const MAX_PLANTS = 2200;
/** Growth attempts per tick at plantGrowth 1; each succeeds with the terrain weight. */
export const GROWTH_ATTEMPTS = 4.5;
export const GROWTH_WEIGHT: Record<TerrainKind, number> = {
  forest: 1, grass: 0.6, swamp: 0.6, desert: 0.12, tundra: 0.12, water: 0, rock: 0,
  /** Lush: grass x1.6. */
  patch: 0.96,
};
/** Chance that a new plant sprouts next to an existing one, and how close. */
export const PATCH_CHANCE = 0.25;
export const PATCH_SPREAD = 18;
/** Plants wither between half and one and a half times this age, staggered by id. */
export const PLANT_LIFE = 1000;
/** Meat loses MEAT_ROT_RATE of its energy plus MEAT_ROT_FLAT each tick, gone below MEAT_MIN. */
export const MEAT_ROT_RATE = 0.001;
export const MEAT_ROT_FLAT = 0.01;
export const MEAT_MIN = 1;

/** A titan's corpse holds this much energy per point of its size (size 5: 20000). */
export const TITAN_CORPSE_PER_SIZE = 4000;
/** A corpse loses a 1/CORPSE_ROT_TICKS share of its energy a tick (times the season's rot rate): weeks, and never in the cold. */
export const CORPSE_ROT_TICKS = 6000;
/** No corpse holds more than this: the grandfather's (size 37) would otherwise feed the world for ever. */
export const MAX_CORPSE_ENERGY = 120000;
export const MAX_CORPSES = 6;
/** While fresh, a corpse speeds plant growth within this distance: for this many ticks, and for at most MAX_BOOSTING of them. */
export const CORPSE_BOOST_RADIUS = 300;
export const CORPSE_BOOST_TICKS = 3000;
export const MAX_BOOSTING = 4;
/** How far from its centre a mouth can still reach a corpse. */
export const corpseRadius = (size: number) => Math.max(40, 9 * size);
/** How far from its centre a mouth can reach this food: giants and corpses are big. */
export const foodReach = (f: Food): number => (f.giant ? cabbageRadius(f) : f.corpse ? corpseRadius(f.corpse.size) : 0);
/** How far past its centre a sense of this food reaches: a grown cabbage's growth, a corpse's whole body. */
export const senseExtra = (f: Food): number => (f.giant === 'cabbage' ? cabbageExtra(f) : f.corpse ? corpseRadius(f.corpse.size) : 0);

/** Giant food. Radius is how far from its centre a mouth can still reach it. */
export const GIANT_RADIUS = 52;
/** Giant slabs at most (cabbages have their own, larger limit). */
export const MAX_GIANTS = 12;
/** Cabbages at most, however they came: placed, planted or sprouted from a vine. */
export const MAX_CABBAGES = 60;
export const SLAB_ENERGY = 1800;
/** Energy a slab loses per tick whether or not anyone eats it: gone after about two days (600 ticks). */
export const SLAB_ROT = SLAB_ENERGY / 600;
export const CABBAGE_ENERGY = 1000;
/** Energy a nibbled cabbage regrows per tick at starting size (a bigger one regrows more slowly), up to its cap. */
export const CABBAGE_REGROW = 0.7;
/** Energy a herbivore takes from a cabbage per tick, per unit of size. */
export const CABBAGE_BITE = 5;

/** Ticks a cabbage takes to reach full size if left alone: 6 days (a day is 10 seconds at 30 ticks a second). */
export const GROW_TICKS = 6 * 10 * TICKS_PER_SECOND;
/** A fully grown cabbage is this many times as wide as a new one. */
export const CABBAGE_MAX_SCALE = 3;

/** A mother cabbage swells from CABBAGE_MAX_SCALE to MOTHER_MAX_SCALE over this many ticks after she is fully grown (12 days). */
export const MOTHER_GROW_TICKS = 12 * 10 * TICKS_PER_SECOND;
/** A fully grown mother is this many times as wide as a new cabbage (radius 52 * 12 = 624). */
export const MOTHER_MAX_SCALE = 12;
/** A mother holds this share of what a plain cabbage of her size would (size 12: 1000 * 144 * 0.5 = 72000). */
export const MOTHER_FOOD_MULT = 0.5;
/** The most a single eater takes from a mother cabbage in one tick, so a herd cannot strip her in moments. */
export const MOTHER_BITE_CAP = 12;

/** How big a cabbage of this age is, as a multiple of its starting size: 1 when new, CABBAGE_MAX_SCALE when grown. */
export function cabbageSize(age?: number, mother = false): number {
  const a = Math.max(age ?? 0, 0);
  if (mother) return motherSize(a);
  const t = Math.min(a / GROW_TICKS, 1);
  return 1 + (CABBAGE_MAX_SCALE - 1) * t;
}

/** A mother's size: 3 when fully grown (age GROW_TICKS), 12 a further MOTHER_GROW_TICKS later. */
export function motherSize(age: number): number {
  const t = Math.min(Math.max((age - GROW_TICKS) / MOTHER_GROW_TICKS, 0), 1);
  return CABBAGE_MAX_SCALE + (MOTHER_MAX_SCALE - CABBAGE_MAX_SCALE) * t;
}

/** The size of this cabbage (mother or not). */
export const sizeOf = (f: Food) => cabbageSize(f.age, f.mother);

/**
 * The most energy a cabbage of this size holds: it grows with its area. A mother holds MOTHER_FOOD_MULT of that, but never
 * less than a plain full-size cabbage, so promotion does not shrink the food she already has.
 */
export const cabbageCap = (size: number, mother = false) =>
  mother ? Math.max(CABBAGE_ENERGY * CABBAGE_MAX_SCALE ** 2, CABBAGE_ENERGY * size * size * MOTHER_FOOD_MULT) : CABBAGE_ENERGY * size * size;

/** How far from its centre a mouth can still reach a giant: grown for cabbages, fixed for slabs. */
export const cabbageRadius = (f: Food) => (f.giant === 'cabbage' ? GIANT_RADIUS * cabbageSize(f.age, f.mother) : GIANT_RADIUS);

/** The widest any cabbage gets: a mother's radius. */
export const MAX_CABBAGE_RADIUS = GIANT_RADIUS * MOTHER_MAX_SCALE;

/** How much wider a cabbage has grown than its starting radius: 0 for a new one. Vision and queries reach this much further. */
export const cabbageExtra = (f: Food) => cabbageRadius(f) - GIANT_RADIUS;

export const GIANT_ENERGY: Record<Giant, number> = { slab: SLAB_ENERGY, cabbage: CABBAGE_ENERGY };

/** How many giants of this kind there are. */
export const countGiants = (world: World, giant: Giant) => world.food.reduce((n, f) => n + (f.giant === giant ? 1 : 0), 0);

export const GIANT_CAP: Record<Giant, number> = { slab: MAX_GIANTS, cabbage: MAX_CABBAGES };

/** A giant slab or cabbage. Returns false (and does nothing) if the world already has the most of that kind. */
export function addGiant(world: World, giant: Giant, x: number, y: number): boolean {
  if (countGiants(world, giant) >= GIANT_CAP[giant]) return false;
  addFood(world, giant === 'slab' ? 'meat' : 'plant', x, y, GIANT_ENERGY[giant], 0);
  world.food[world.food.length - 1].giant = giant;
  return true;
}

/** Plants above this toxicity are poisonous: they are kept even under a cabbage (but still never sprout there). */
export const TOXIC_PLANT = 0.25;
/** Plant food keeps this far (units) beyond a cabbage's grown rim. */
export const CABBAGE_MARGIN = 4;
/** Each cabbage clears the plants under it this often, staggered by id. */
export const CLEAR_EVERY = 30;

/** The cabbages of this world. */
export const cabbagesOf = (world: World): Food[] => world.food.filter((f) => f.giant === 'cabbage');

const under = (f: Food, x: number, y: number) => Math.hypot(f.x - x, f.y - y) < cabbageRadius(f) + CABBAGE_MARGIN;

/** Whether (x, y) lies inside any cabbage's grown body (plus a small margin): cabbages sit on bare ground. */
export function insideCabbage(world: World, x: number, y: number, cabbages: Food[] = world.food): boolean {
  for (const f of cabbages) if (f.giant === 'cabbage' && under(f, x, y)) return true;
  return false;
}

/** Removes ordinary (non-toxic) plants whose centre lies inside any of these cabbages, in place. Meat, slabs and toxic plants stay. */
export function clearPlantsUnder(world: World, cabbages: Food[]): number {
  if (cabbages.length === 0) return 0;
  const food = world.food;
  let kept = 0;
  for (const f of food) {
    if (f.kind === 'plant' && !f.giant && f.toxicity <= TOXIC_PLANT && insideCabbage(world, f.x, f.y, cabbages)) continue;
    food[kept++] = f;
  }
  const removed = food.length - kept;
  food.length = kept;
  return removed;
}

/** A titan's grand corpse. The world keeps at most MAX_CORPSES: the oldest goes. */
export function addCorpse(world: World, x: number, y: number, size: number, name: string): void {
  addFood(world, 'meat', x, y, Math.min(TITAN_CORPSE_PER_SIZE * size, MAX_CORPSE_ENERGY), 0);
  world.food[world.food.length - 1].corpse = { size, name };
  let count = 0;
  for (const f of world.food) if (f.corpse) count++;
  while (count-- > MAX_CORPSES) {
    const i = world.food.findIndex((f) => f.corpse);
    world.food.splice(i, 1);
  }
}

/** The fresh corpses that still feed the land: meat left, under CORPSE_BOOST_TICKS old, at most MAX_BOOSTING (the newest). */
export function boostingCorpses(world: World): Food[] {
  const fresh: Food[] = [];
  for (const f of world.food) if (f.corpse && f.energy > 0 && f.age < CORPSE_BOOST_TICKS) fresh.push(f);
  return fresh.slice(-MAX_BOOSTING);
}

export function addFood(world: World, kind: Food['kind'], x: number, y: number, energy: number, toxicity: number): void {
  world.food.push({
    id: world.nextId++,
    kind,
    x: clamp(x, 0, WORLD_W - 0.001),
    y: clamp(y, 0, WORLD_H - 0.001),
    energy,
    toxicity: clamp(toxicity, 0, 1),
    age: 0,
  });
}

/** One attempt at a new plant: near an existing one or anywhere, kept by terrain weight. */
function sprout(world: World, cabbages: Food[], wilts = true, near?: Food): boolean {
  let x: number, y: number;
  const parent = !near && world.food.length > 0 && chance(world, PATCH_CHANCE)
    ? world.food[randInt(world, world.food.length)]
    : null;
  if (parent?.kind === 'plant') {
    x = parent.x + randRange(world, -PATCH_SPREAD, PATCH_SPREAD);
    y = parent.y + randRange(world, -PATCH_SPREAD, PATCH_SPREAD);
  } else if (near) {
    // Inside the circle around a fresh corpse, evenly.
    const a = rand(world) * Math.PI * 2, d = Math.sqrt(rand(world)) * CORPSE_BOOST_RADIUS;
    x = near.x + Math.cos(a) * d;
    y = near.y + Math.sin(a) * d;
  } else {
    x = rand(world) * WORLD_W;
    y = rand(world) * WORLD_H;
  }
  // Out of bounds reads as rock, which has weight 0.
  const terrain = terrainAt(world.terrain, x, y);
  // Heat wilts plants and deep cold slows them; at mild temperatures the factor is exactly 1.
  if (!chance(world, GROWTH_WEIGHT[terrain] * (wilts ? plantHeatFactor(localTemperature(world, x, y)) : 1))) return false;
  const toxic = chance(world, terrain === 'swamp' ? 0.7 : 0.01);
  const toxicity = toxic ? randRange(world, 0.3, 1) : 0;
  // Cabbages sit on bare ground. Every random is already drawn, so the stream is the same either way.
  if (insideCabbage(world, x, y, cabbages)) return false;
  addFood(world, 'plant', x, y, PLANT_ENERGY, toxicity);
  return true;
}

const countPlants = (world: World) => {
  let n = 0;
  for (const f of world.food) if (f.kind === 'plant') n++;
  return n;
};

/** One tick of plant growth, plant/meat ageing and removal of spent food. */
export function updateFood(world: World): void {
  const food = world.food;
  let kept = 0;
  let plants = 0;
  const cabbages: Food[] = [];
  const due: Food[] = [];
  for (const f of food) {
    f.age++;
    if (f.giant === 'slab') {
      f.energy -= SLAB_ROT * rotRate(localTemperature(world, f.x, f.y));
      if (f.energy < MEAT_MIN) continue;
    } else if (f.corpse) {
      f.energy -= (f.energy / CORPSE_ROT_TICKS) * rotRate(localTemperature(world, f.x, f.y));
      if (f.energy < MEAT_MIN) continue;
    } else if (f.kind === 'meat') {
      f.energy -= (f.energy * MEAT_ROT_RATE + MEAT_ROT_FLAT) * rotRate(localTemperature(world, f.x, f.y));
      if (f.energy < MEAT_MIN) continue;
    } else if (f.giant === 'cabbage') {
      // A cabbage does not wither; it regrows until somebody eats the last of it.
      if (f.energy <= 0 || terrainAt(world.terrain, f.x, f.y) === 'rock') {
        if (f.mother) emit(world, { kind: 'mother', detail: 'destroyed', actor: f.name });
        continue;
      }
      cabbages.push(f);
      // Plants under it go as it grows: every CLEAR_EVERY ticks, and the tick after it appears.
      if (f.age <= 1 || (world.tick + f.id) % CLEAR_EVERY === 0) due.push(f);
      const size = cabbageSize(f.age, f.mother);
      const cap = cabbageCap(size, f.mother);
      if (f.mother) {
        // She swells with food: the energy she holds keeps its share of her growing cap.
        const before = cabbageCap(cabbageSize(f.age - 1, true), true);
        if (cap > before && before > 0) f.energy += (cap - before) * Math.min(1, f.energy / before);
      }
      if (f.energy < cap) f.energy = Math.min(cap, f.energy + CABBAGE_REGROW / size);
    } else {
      if (f.energy <= 0 || terrainAt(world.terrain, f.x, f.y) === 'rock') continue;
      if (f.age > PLANT_LIFE * (0.5 + (f.id % 100) / 100)) continue;
      plants++;
    }
    food[kept++] = f;
  }
  food.length = kept;
  plants -= clearPlantsUnder(world, due);

  const expected = GROWTH_ATTEMPTS * world.settings.plantGrowth;
  const attempts = Math.floor(expected) + (chance(world, expected % 1) ? 1 : 0);
  for (let i = 0; i < attempts && plants < MAX_PLANTS; i++) {
    if (sprout(world, cabbages)) plants++;
  }
  // A fresh titan corpse feeds the land: as many again grow in the disc around it as grow anywhere else.
  const area = Math.PI * CORPSE_BOOST_RADIUS ** 2 / (WORLD_W * WORLD_H);
  for (const corpse of boostingCorpses(world)) {
    const more = expected * area;
    const n = Math.floor(more) + (chance(world, more % 1) ? 1 : 0);
    for (let i = 0; i < n && plants < MAX_PLANTS; i++) if (sprout(world, cabbages, true, corpse)) plants++;
  }
}

/** Scatters up to count plants (fewer at the cap or when there is nowhere to grow). The first meadow ignores wilting. */
export function seedPlants(world: World, count: number): void {
  const target = Math.min(count, MAX_PLANTS - countPlants(world));
  let placed = 0;
  const cabbages = cabbagesOf(world);
  for (let i = 0; placed < target && i < target * 30; i++) {
    if (sprout(world, cabbages, false)) placed++;
  }
}
