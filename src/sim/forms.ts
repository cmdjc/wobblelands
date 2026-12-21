/**
 * The boxy brute and the tiny triangle darts that are its only counter.
 * Their rules are fixed instincts layered over the brain: the brain still grazes and wanders,
 * but who hunts whom, who flees and when a pack charges is decided here.
 */
import { BRAIN_OUTPUTS } from '../core/types';
import type { Creature, Food, Form, Genome, World } from '../core/types';
import { clamp } from '../core/rng';
import { atFort, loadTarget, TITAN_HUNGRY } from './crew';
import { inShelter } from './forts';
import { cabbageExtra, cabbageRadius } from './food';
import { MOTHER_LEAN_RANGE, nearestMother } from './mother';
import { maxEnergy, radiusOf } from './lifecycle';
import { relativeAngle, visionRange } from './senses';
import type { SpatialHash } from './spatial';

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;
const MAX_TURN = 0.25;

/** A brute only eats creatures at most this share of its own size. */
export const PREY_SIZE = 0.85;
/** Darts needed around a brute for their bites to hurt it. */
export const PACK_SIZE = 3;
/** Share of damage a brute takes from anything that is not a pack of darts. */
export const BRUTE_ARMOUR = 0.04;
/** Health a pack dart removes from a brute per bite. */
export const PACK_BITE = 0.3;
/** Health a brute's bite takes from a dart: three bites to kill, so a pack gets to bite back. */
export const BRUTE_BITE = 0.4;
/** Damage multiplier for ordinary creatures biting a dart. */
export const DART_FRAGILE = 3;
/** Ordinary creatures below this energy share snap at any dart in reach. */
export const SNACK_HUNGER = 0.45;

/** World-wide limits, so a lineage cannot take over the map. */
export const FORM_CAP: Record<Form, number> = { blob: Infinity, brute: 3, dart: 45, titan: 2, builder: 30, magpie: 12, guard: 24 };

/** A new titan's size. A titan is far bigger than the size gene allows. */
export const TITAN_SIZE = 5;
/** The gods can make a titan anything from this to TITAN_MAX_SIZE. */
export const TITAN_MIN_SIZE = 3;
export const TITAN_MAX_SIZE = 25;
/** Titans spend this share of the usual energy on living, or they could never fill up. */
export const TITAN_UPKEEP = 0.3;
/** Health a titan's stomp takes from a brute. */
export const TITAN_STOMP = 0.45;
/** A brute keeps at least this far from a titan if it can. */
export const BRUTE_FLEES_TITAN = 90;

const titanSize = (size: number) => clamp(size, TITAN_MIN_SIZE, TITAN_MAX_SIZE);

/** Bigger titans plod: speed is scaled by this, 1 at the default size. */
export const titanSpeedScale = (size: number) => Math.sqrt(TITAN_SIZE / titanSize(size));
/** Share of the usual energy a titan spends on living. Falls with size so the biggest can still graze enough. */
export const titanUpkeep = (size: number) => TITAN_UPKEEP * (TITAN_SIZE / titanSize(size));
/** How many creatures must bite a titan at once to hurt it. */
export const mobNeeded = (size: number) => Math.max(3, Math.round(10 * size / TITAN_SIZE));
/** Health a titan's stomp takes from a brute: bigger feet, bigger stomp. */
export const stompDamage = (size: number) => TITAN_STOMP * clamp(size / TITAN_SIZE, 0.6, 3);

/** Ordinary creatures with at least this diet count as carnivores. */
export const CARNIVORE_DIET = 0.6;
/** Hostile creatures this close to a titan's edge are the mob that may gang up on it. */
export const MOB_RANGE = 80;
/** Touching distance, as in a bite. */
const MOB_REACH = 6;

/** Whether c is the sort that would pile on a titan: a brute, a carnivore or anyone starving. */
export const isHostile = (c: Creature) => c.health > 0 && c.rideOn == null
  && (c.form === 'brute' || (c.form === 'blob' && (c.genome.diet >= CARNIVORE_DIET || c.energy < SNACK_HUNGER * maxEnergy(c.genome))));

/** Per titan: everyone touching it (the bites that count) and the hostile creatures near it (who may join in). */
export interface Mob { touching: number; hostile: number }

/** Counts the mob round every titan once per tick: one hash query per titan. */
export function mobCounts(world: World, hash: SpatialHash<Creature>): Map<number, Mob> {
  const mobs = new Map<number, Mob>();
  for (const t of world.creatures) {
    if (t.form !== 'titan' || t.health <= 0) continue;
    const r = radiusOf(t.genome);
    const mob: Mob = { touching: 0, hostile: 0 };
    for (const o of hash.query(t.x, t.y, r + MOB_RANGE + 30)) {
      if (o === t || o.form === 'titan' || o.health <= 0 || o.rideOn != null) continue;
      const d = dist(t, o);
      if (isHostile(o) && d <= r + radiusOf(o.genome) + MOB_RANGE) mob.hostile++;
      if (d <= r + radiusOf(o.genome) + MOB_REACH) mob.touching++;
    }
    mobs.set(t.id, mob);
  }
  return mobs;
}

/** A brute that has eaten above this share of its energy leaves everyone alone. */
export const BRUTE_SATED = 0.75;
/** Brutes wait three times as long as others between splitting. */
export const BRUTE_BREED_WAIT = 3;

const PACK_RANGE = 160;   // darts this close to each other count as a pack
const SAFE_DISTANCE = 110; // a lone dart keeps this far from a brute
const REGROUP = 45;       // darts closer than this to kin stop closing in
const DART_FLEES_DIET = 0.5;
const DART_FLEE_RANGE = 45;

/** Genome limits that keep a form recognisable however much it mutates. */
export function pinGenome(form: Form, g: Genome): Genome {
  if (form === 'brute') return { ...g, size: Math.max(g.size, 2), diet: Math.max(g.diet, 0.8) };
  if (form === 'dart') return { ...g, size: Math.min(g.size, 0.6), diet: Math.min(g.diet, 0.4) };
  if (form === 'titan') return { ...g, size: titanSize(g.size), diet: Math.min(g.diet, 0.2) };
  if (form === 'builder') return { ...g, size: Math.min(g.size, 0.8), diet: Math.min(g.diet, 0.3) };
  if (form === 'guard') return { ...g, size: Math.min(g.size, 0.5), diet: 0.5, toxinResist: 0.5, sexuality: 0 };
  if (form === 'magpie') return { ...g, size: Math.min(g.size, 0.6), diet: Math.min(g.diet, 0.3) };
  return g;
}

export function bruteGenome(base: Genome): Genome {
  return pinGenome('brute', {
    ...base, size: 2.3, speed: 1.1, sense: 1.4, fov: 0.6, diet: 1, toxinResist: 0.4, thermal: 0,
    lifespan: 1.8, brood: 0.4, sexuality: 0, hue: 24, pattern: 0.5,
  });
}

export function dartGenome(base: Genome): Genome {
  return pinGenome('dart', {
    ...base, size: 0.5, speed: 1.9, sense: 1.8, fov: 0.7, diet: 0.15, toxinResist: 0.6, thermal: 0,
    lifespan: 1.2, brood: 0.5, sexuality: 0, hue: 205, pattern: 0.2,
  });
}

export function builderGenome(base: Genome): Genome {
  return pinGenome('builder', {
    ...base, size: 0.6, speed: 1.1, sense: 1.3, diet: 0.1, toxinResist: 0.3, thermal: 0,
    lifespan: 1.3, brood: 0.5, sexuality: 0, hue: 35, pattern: 0.3,
  });
}

export function magpieGenome(base: Genome): Genome {
  return pinGenome('magpie', {
    ...base, size: 0.5, speed: 2, sense: 1.5, diet: 0.1, toxinResist: 0.3, thermal: 0,
    lifespan: 1.2, brood: 0.5, sexuality: 0, hue: 230, pattern: 0.4,
  });
}

export function guardGenome(base: Genome): Genome {
  return pinGenome('guard', {
    ...base, size: 0.5, speed: 1.4, sense: 1.2, fov: 0.6, diet: 0.5, toxinResist: 0.5, thermal: 0,
    lifespan: 1.5, brood: 0.5, sexuality: 0, hue: 110, pattern: 0.3,
  });
}

export function titanGenome(base: Genome): Genome {
  return pinGenome('titan', {
    ...base, size: TITAN_SIZE, speed: 0.8, sense: 1.5, fov: 0.8, diet: 0, toxinResist: 0.9, thermal: 0,
    lifespan: 2, brood: 0.5, sexuality: 0, hue: 285, pattern: 0.6,
  });
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export function nearest<T extends { x: number; y: number }>(c: Creature, items: T[], measure?: (o: T) => number): T | undefined {
  let best: T | undefined;
  let bestD = Infinity;
  for (const o of items) {
    const d = measure ? measure(o) : dist(c, o);
    if (d < bestD) [best, bestD] = [o, d];
  }
  return best;
}

/** Steers towards (or, with away, directly away from) a point at full speed. */
export function steer(c: Creature, x: number, y: number, away = false): void {
  const angle = relativeAngle(c, x, y) + (away ? Math.PI : 0);
  const wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
  c.outputs[OUT.turn] = clamp(wrapped / MAX_TURN, -1, 1);
  c.outputs[OUT.thrust] = 1;
}

/** Whether `c` is a brute and `o` is small enough to be its meal. */
export const isPrey = (c: Creature, o: Creature, world?: World) =>
  c.form === 'brute' && o.health > 0 && o.form !== 'brute' && o.rideOn == null && o.genome.size <= c.genome.size * PREY_SIZE
  && !(world && inShelter(world, o));

/** Darts alive and within touching distance of the target, c included. */
export function dartsAround(pool: Creature[], target: Creature, reach: (a: Creature, b: Creature) => boolean): number {
  let n = 0;
  for (const o of pool) if (o.form === 'dart' && o.health > 0 && reach(o, target)) n++;
  return n;
}

/** Overrides this tick's outputs for brutes, darts and titans. Blobs are left to their brains; builders and magpies have their own rules. */
export function applyInstincts(c: Creature, nearCreatures: Creature[], nearFood: Food[], world?: World, crew = 0): void {
  if (c.form === 'blob' || c.form === 'builder' || c.form === 'magpie' || c.form === 'guard') return;
  const others = nearCreatures.filter((o) => o !== c && o.health > 0);
  const sight = visionRange(c);
  if (c.form === 'titan') {
    // A gentle grazer that goes after cabbages, and stomps any brute that comes near.
    c.outputs[OUT.eat] = 1;
    const brute = nearest(c, others.filter((o) => o.form === 'brute' && dist(c, o) <= sight));
    if (brute) {
      // A crewed titan keeps its fort out of harm's way: it leans away, and stomps whatever it can reach.
      steer(c, brute.x, brute.y, crew > 0 && dist(c, brute) > radiusOf(c.genome) + BRUTE_FLEES_TITAN * 0.5);
      c.outputs[OUT.attack] = 1;
      return;
    }
    c.outputs[OUT.attack] = -1;
    const hungry = c.energy < TITAN_HUNGRY * maxEnergy(c.genome);
    // Walk to a ready fort and stand at it while the crew heave it aboard. Hunger comes first.
    const fort = world && !hungry ? loadTarget(world, c) : null;
    if (fort) {
      if (atFort(fort, c)) c.outputs[OUT.thrust] = -1;
      else steer(c, fort.x, fort.y);
      return;
    }
    let steered = false;
    if (c.energy < 0.95 * 100 * c.genome.size) {
      const greens = nearFood.filter((f) => f.kind === 'plant' && f.energy > 0);
      const edge = (f: Food) => dist(c, f) - (f.giant === 'cabbage' ? cabbageExtra(f) : 0);
      let meal = nearest(c, greens.filter((f) => f.giant), edge) ?? nearest(c, greens);
      // With a fort aboard, lean towards any cabbage within a good walk.
      if (crew > 0 && world && !hungry) {
        const cabbages = world.food.filter((f) => f.giant === 'cabbage' && f.energy > 0 && edge(f) <= 600);
        meal = nearest(c, cabbages, edge) ?? meal;
      }
      if (meal) { steer(c, meal.x, meal.y); steered = true; }
    }
    // A mother cabbage is a landmark: with nothing else to go for, a titan leans (lightly) towards the nearest one.
    if (world && !hungry && !steered) {
      const mother = nearestMother(world, c.x, c.y, MOTHER_LEAN_RANGE);
      if (mother && dist(c, mother) - cabbageRadius(mother) > radiusOf(c.genome) + 20) {
        const angle = relativeAngle(c, mother.x, mother.y);
        const want = clamp(Math.atan2(Math.sin(angle), Math.cos(angle)) / MAX_TURN, -1, 1);
        c.outputs[OUT.turn] = clamp(0.5 * c.outputs[OUT.turn] + 0.5 * want, -1, 1);
      }
    }
    return;
  }
  if (c.form === 'brute') {
    c.outputs[OUT.eat] = 1;
    // Nothing frightens a brute except the titan.
    // A titan's body can be huge: count it by its edge, and look beyond vision for it.
    const titans = world ? world.creatures.filter((o) => o.form === 'titan' && o.health > 0) : others.filter((o) => o.form === 'titan');
    const titan = nearest(c, titans, (o) => dist(c, o) - radiusOf(o.genome));
    if (titan && dist(c, titan) - radiusOf(titan.genome) < BRUTE_FLEES_TITAN) {
      steer(c, titan.x, titan.y, true);
      c.outputs[OUT.attack] = -1;
      return;
    }
    const peckish = c.energy < BRUTE_SATED * 100 * c.genome.size;
    // A full brute lets the healthy go by, but finishes anything it has already bitten.
    const prey = nearest(c, others.filter((o) => isPrey(c, o, world) && dist(c, o) <= sight && (peckish || o.health < 1)));
    if (prey) {
      steer(c, prey.x, prey.y);
      c.outputs[OUT.attack] = 1;
      return;
    }
    c.outputs[OUT.attack] = -1;
    const meat = nearest(c, nearFood.filter((f) => f.kind === 'meat' && f.energy > 0));
    if (meat) steer(c, meat.x, meat.y);
    return;
  }

  // Dart.
  c.outputs[OUT.attack] = -1;
  const kin = others.filter((o) => o.form === 'dart');
  const brute = nearest(c, others.filter((o) => o.form === 'brute'));
  const packed = kin.filter((o) => dist(o, c) <= PACK_RANGE).length + 1 >= PACK_SIZE;
  if (brute) {
    if (packed) {
      steer(c, brute.x, brute.y);
      c.outputs[OUT.attack] = 1;
    } else if (dist(c, brute) < SAFE_DISTANCE) {
      steer(c, brute.x, brute.y, true);
    } else {
      const friend = nearest(c, kin);
      if (friend && dist(c, friend) > REGROUP) steer(c, friend.x, friend.y);
      else c.outputs[OUT.thrust] = -1;
    }
    return;
  }
  // Wary of carnivores, and of anyone hungry enough to snap at a passing dart.
  const hunter = nearest(c, others.filter((o) => o.form === 'blob'
    && (o.genome.diet >= DART_FLEES_DIET || o.energy < SNACK_HUNGER * 100 * o.genome.size)));
  if (hunter && dist(c, hunter) < DART_FLEE_RANGE) {
    steer(c, hunter.x, hunter.y, true);
    return;
  }
  const friend = nearest(c, kin);
  if (friend && dist(c, friend) > PACK_RANGE * 0.5) steer(c, friend.x, friend.y);
}
