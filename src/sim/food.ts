import { WORLD_H, WORLD_W } from '../core/config';
import { chance, clamp, rand, randInt, randRange } from '../core/rng';
import type { Food, TerrainKind, World } from '../core/types';
import { terrainAt } from './terrain';

export const PLANT_ENERGY = 20;
export const MAX_PLANTS = 2200;
/** Growth attempts per tick at plantGrowth 1; each succeeds with the terrain weight. */
export const GROWTH_ATTEMPTS = 4.5;
export const GROWTH_WEIGHT: Record<TerrainKind, number> = {
  forest: 1, grass: 0.6, swamp: 0.6, desert: 0.12, tundra: 0.12, water: 0, rock: 0,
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
function sprout(world: World): boolean {
  let x: number, y: number;
  const parent = world.food.length > 0 && chance(world, PATCH_CHANCE)
    ? world.food[randInt(world, world.food.length)]
    : null;
  if (parent?.kind === 'plant') {
    x = parent.x + randRange(world, -PATCH_SPREAD, PATCH_SPREAD);
    y = parent.y + randRange(world, -PATCH_SPREAD, PATCH_SPREAD);
  } else {
    x = rand(world) * WORLD_W;
    y = rand(world) * WORLD_H;
  }
  // Out of bounds reads as rock, which has weight 0.
  const terrain = terrainAt(world.terrain, x, y);
  if (!chance(world, GROWTH_WEIGHT[terrain])) return false;
  const toxic = chance(world, terrain === 'swamp' ? 0.7 : 0.01);
  addFood(world, 'plant', x, y, PLANT_ENERGY, toxic ? randRange(world, 0.3, 1) : 0);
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
  for (const f of food) {
    f.age++;
    if (f.kind === 'meat') {
      f.energy -= f.energy * MEAT_ROT_RATE + MEAT_ROT_FLAT;
      if (f.energy < MEAT_MIN) continue;
    } else {
      if (f.energy <= 0 || terrainAt(world.terrain, f.x, f.y) === 'rock') continue;
      if (f.age > PLANT_LIFE * (0.5 + (f.id % 100) / 100)) continue;
      plants++;
    }
    food[kept++] = f;
  }
  food.length = kept;

  const expected = GROWTH_ATTEMPTS * world.settings.plantGrowth;
  const attempts = Math.floor(expected) + (chance(world, expected % 1) ? 1 : 0);
  for (let i = 0; i < attempts && plants < MAX_PLANTS; i++) {
    if (sprout(world)) plants++;
  }
}

/** Scatters up to count plants (fewer at the cap or when there is nowhere to grow). */
export function seedPlants(world: World, count: number): void {
  const target = Math.min(count, MAX_PLANTS - countPlants(world));
  let placed = 0;
  for (let i = 0; placed < target && i < target * 30; i++) {
    if (sprout(world)) placed++;
  }
}
