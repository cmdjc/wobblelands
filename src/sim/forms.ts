/**
 * The boxy brute and the tiny triangle darts that are its only counter.
 * Their rules are fixed instincts layered over the brain: the brain still grazes and wanders,
 * but who hunts whom, who flees and when a pack charges is decided here.
 */
import { BRAIN_OUTPUTS } from '../core/types';
import type { Creature, Food, Form, Genome, World } from '../core/types';
import { clamp, rand } from '../core/rng';
import { duelDrive } from './duel';
import { atFort, loadTarget, LOAD_REACH, TITAN_HUNGRY, TITAN_LOAD_FLOOR } from './crew';
import { inShelter } from './forts';
import { cabbageExtra, cabbageRadius } from './food';
import { MOTHER_LEAN_RANGE } from './mother';
import { hungryNow } from './motion';
import { isBlocked, terrainAt } from './terrain';
import { WORLD_H, WORLD_W } from '../core/config';
import { maxEnergy, radiusOf } from './lifecycle';
import { relativeAngle, visionRange } from './senses';
import type { SpatialHash } from './spatial';

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;
/** World units per tick at speed gene 1 and full throttle. */
export const MAX_SPEED = 1.8;
/** Steering reaches full turn at this many times the form's turn limit, so approaches ease in without overshoot. */
const STEER_GAIN = 3;
/** Titans are majestic: wandering never asks for more than this share of their turn limit. */
const WANDER_TURN = 0.5;
/** A titan does not stop to pivot for a goal closer than this many body radii; it turns as it walks (the aim is held under NEAR_AIM, radians, below the pivot threshold). */
export const NO_PIVOT_WITHIN = 2.5;
export const NEAR_AIM = 0.5;
/** A titan's cruising throttle when walking to a far destination. */
export const WANDER_THROTTLE = 0.7;
const GRAZE_MIN = 200, GRAZE_SPAN = 200;
const WANDER_MIN = 600, WANDER_SPAN = 900;
const GOAL_RECHECK = 30;
const GOAL_FAR = 300;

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
export const FORM_CAP: Record<Form, number> = { blob: Infinity, brute: 3, dart: 45, titan: 4, builder: 30, magpie: 12, guard: 24 };

/** The most builders there can be while a grandfather titan lives. */
export const GRANDFATHER_BUILDERS = 60;
/** The grandfather titan's size, and the forts it carries: one long one, like any titan's. */
export const GRANDFATHER_SIZE = 37;
export const GRANDFATHER_FORTS = 1;
/** Most forts an old world's grandfather may still carry (worlds saved when it carried up to four small ones). Tolerated, never loaded. */
export const MAX_GRANDFATHER_FORTS = 4;
/** The most builders that can ride a grandfather. */
export const GRANDFATHER_CREW = 45;

/** The world's limit on a form: the builders' is doubled while a living grandfather carries the crew. */
export function formCap(world: World, form: Form): number {
  if (form === 'builder') {
    for (const c of world.creatures) if (c.grandfather && c.health > 0) return GRANDFATHER_BUILDERS;
  }
  return FORM_CAP[form];
}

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

/** A titan grows by this share of its base size over a whole lifespan. */
export const TITAN_GROWTH = 0.5;
/** How much bigger than its base size a titan is at this age: 1 at birth, 1.5 from the end of its natural life. */
export const growthFactor = (age: number, lifespan: number) => 1 + TITAN_GROWTH * clamp(lifespan > 0 ? age / lifespan : 1, 0, 1);
/** A titan's size at an age, from the size it was born (or resized) with. */
export const titanSizeAt = (baseSize: number, age: number, lifespan: number) => titanSize(baseSize * growthFactor(age, lifespan));

/** Share of the usual movement energy a titan pays: a size-25 titan would otherwise pay five times a size-5, and cruising must stay affordable. */
export const TITAN_MOVE_COST = 0.15;
/** Multiplier on the movement term of a form's energy cost. */
export const moveCostFactor = (form: Form) => (form === 'titan' ? TITAN_MOVE_COST : 1);

/**
 * Titans are moving terrain: speed is scaled by this, 1 at the default size, near 1.3 for a baby, about a third of the default
 * at size 25 and slower still beyond it (the grandfather). Not clamped from above, unlike the body's size.
 */
export const titanSpeedScale = (size: number) =>
  Math.min(Math.sqrt(TITAN_SIZE / TITAN_MIN_SIZE), Math.pow(TITAN_SIZE / Math.max(size, TITAN_MIN_SIZE), TITAN_PACE_EXP));
/** How steeply a titan's pace falls with size: (5/25)^1.2 is about 0.145, a third of the old square-root pace at that size. */
export const TITAN_PACE_EXP = 1.2;
/** Radians per tick a titan can turn at most, by size: 0.06 up to size 5, 0.012 at 25 (about 9 s for half a turn at 30 ticks a second), 0.008 for the grandfather (13 s). */
export const titanTurnRate = (size: number) => clamp(0.06 * TITAN_SIZE / Math.max(size, TITAN_MIN_SIZE), 0.003, 0.06);
/** How much longer than a mid-sized titan's a slow titan's walks take: goals must be held for this long to be reached. */
export const titanPaceStretch = (size: number) => Math.max(1, 1 / titanSpeedScale(size));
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
export function pinGenome(form: Form, g: Genome, titanMax = TITAN_MAX_SIZE): Genome {
  if (form === 'brute') return { ...g, size: Math.max(g.size, 2), diet: Math.max(g.diet, 0.8) };
  if (form === 'dart') return { ...g, size: Math.min(g.size, 0.6), diet: Math.min(g.diet, 0.4) };
  if (form === 'titan') return { ...g, size: clamp(g.size, TITAN_MIN_SIZE, titanMax), diet: Math.min(g.diet, 0.2) };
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

/** A titan hunter: a big, fast, tough carnivore that lives only about half a normal life and never breeds. */
export function hunterGenome(base: Genome): Genome {
  return pinGenome('blob', {
    ...base, size: 1.4, speed: 1.3, sense: 2, diet: 1, toxinResist: 0.8, thermal: 0,
    lifespan: 0.5, brood: 0.5, sexuality: 0, hue: 4, pattern: 0.7,
  });
}

export function titanGenome(base: Genome): Genome {
  return pinGenome('titan', {
    ...base, size: TITAN_SIZE, speed: 0.8, sense: 1.5, fov: 0.8, diet: 0, toxinResist: 0.9, thermal: 0,
    lifespan: 2, brood: 0.5, sexuality: 0, hue: 285, pattern: 0.6,
  });
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** The most a creature can turn in one tick, in radians: heavier forms turn slower, titans slowest. */
export function maxTurn(c: Pick<Creature, 'form' | 'genome'>): number {
  switch (c.form) {
    case 'dart': case 'magpie': return 0.3;
    case 'brute': return 0.15;
    case 'titan': return titanTurnRate(c.genome.size);
    default: return 0.25;
  }
}

/** Distance covered per tick at full throttle on dry land. */
const cruiseSpeed = (c: Creature) => MAX_SPEED * c.genome.speed * (c.form === 'titan' ? titanSpeedScale(c.genome.size) : 1);

export function nearest<T extends { x: number; y: number }>(c: Creature, items: T[], measure?: (o: T) => number): T | undefined {
  let best: T | undefined;
  let bestD = Infinity;
  for (const o of items) {
    const d = measure ? measure(o) : dist(c, o);
    if (d < bestD) [best, bestD] = [o, d];
  }
  return best;
}

/**
 * Steers towards (or, with away, directly away from) a point at full speed. It only sets the turn output; live() applies
 * the turn limit. A creature facing away from a target inside its minimum turning circle slows down so it cannot orbit it.
 */
export function steer(c: Creature, x: number, y: number, away = false): void {
  const m = maxTurn(c);
  const angle = relativeAngle(c, x, y) + (away ? Math.PI : 0);
  const wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
  c.outputs[OUT.turn] = clamp(wrapped / (m * STEER_GAIN), -1, 1);
  if (c.form === 'titan') {
    // The weight of a titan: it pivots to face its goal (see weight.ts), unless the goal is right under its nose (a nibble, a
    // fort at its feet): then it just turns as it creeps, or it would spend its life pivoting between crumbs.
    const near = dist(c, { x, y }) < NO_PIVOT_WITHIN * radiusOf(c.genome);
    c.aim = near ? clamp(wrapped, -NEAR_AIM, NEAR_AIM) : wrapped;
  }
  const tight = !away && Math.abs(wrapped) > 1.2 && dist(c, { x, y }) < 3 * cruiseSpeed(c) / m;
  c.outputs[OUT.thrust] = tight ? -0.2 : 1;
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

/** Slows a titan as it closes on its goal, so it comes to a stop at it rather than gliding past. */
function easeIn(c: Creature, gap: number): void {
  const throttle = clamp(gap / 120, 0.2, 1);
  if (throttle < 1) c.outputs[OUT.thrust] = Math.min(c.outputs[OUT.thrust], throttle * 2 - 1);
}
const cruise = (c: Creature, throttle: number) => { c.outputs[OUT.thrust] = throttle * 2 - 1; };
const arrived = (c: Creature, x: number, y: number) => dist(c, { x, y }) <= Math.max(30, radiusOf(c.genome) * 0.5);

/** A far, dry point to walk to. Uses the world's random numbers, but only at the moment a destination is picked. */
function farPoint(world: World, c: Creature): { x: number; y: number } {
  for (let k = 0; k < 8; k++) {
    const a = rand(world) * Math.PI * 2, d = 500 + rand(world) * 900;
    const x = clamp(c.x + Math.cos(a) * d, 80, WORLD_W - 80), y = clamp(c.y + Math.sin(a) * d, 80, WORLD_H - 80);
    if (!isBlocked(world.terrain, x, y) && terrainAt(world.terrain, x, y) !== 'water') return { x, y };
  }
  return { x: WORLD_W / 2, y: WORLD_H / 2 };
}

/** Walk-wander-graze for a titan with nothing else to do. Commits to a destination, then rests there. */
function titanWander(c: Creature, world: World | undefined, now: number): void {
  if (!world) return;
  if (c.goalKind === 'rest' && now < (c.goalUntil ?? 0)) { c.outputs[OUT.thrust] = -1; return; }
  let live = c.goalKind === 'wander' && now < (c.goalUntil ?? 0) && c.goalX !== undefined && c.goalY !== undefined;
  // Walked into a wall or a lake it cannot cross: choose again.
  if (live && (now + c.id) % GOAL_RECHECK === 0 && c.speed < cruiseSpeed(c) * 0.3 && !c.pivoting) live = false;
  if (live && arrived(c, c.goalX!, c.goalY!)) {
    c.goalKind = 'rest';
    c.goalUntil = now + GRAZE_MIN + Math.floor(rand(world) * GRAZE_SPAN);
    c.outputs[OUT.thrust] = -1;
    return;
  }
  if (!live) {
    // Prefer a cabbage or mother a good walk away; otherwise any far dry spot.
    const far = world.food.filter((f) => f.giant === 'cabbage' && f.energy > 0 && dist(c, f) > GOAL_FAR && dist(c, f) <= MOTHER_LEAN_RANGE);
    const target = nearest(c, far) ?? farPoint(world, c);
    c.goalX = target.x;
    c.goalY = target.y;
    c.goalKind = 'wander';
    c.goalUntil = now + Math.floor((WANDER_MIN + Math.floor(rand(world) * WANDER_SPAN)) * titanPaceStretch(c.genome.size));
  }
  steer(c, c.goalX!, c.goalY!);
  c.outputs[OUT.turn] = clamp(c.outputs[OUT.turn], -WANDER_TURN, WANDER_TURN);
  cruise(c, WANDER_THROTTLE);
}

/** A titan's day: stomp or flee brutes, load a ready fort, eat what it can see, otherwise wander and graze at a stately pace. */
function titanDrive(c: Creature, nearFood: Food[], world: World | undefined, crew: number): void {
  const now = world ? world.tick : c.age;
  const was = !!c.hungry;
  const hungry = hungryNow(c, TITAN_HUNGRY);
  if (hungry !== was) c.goalUntil = 0; // hunger crossing: think again at once
  // Walk to a ready fort and stand at it while the crew heave it aboard. Hunger comes first.
  const fort = world && (!hungry || c.energy >= TITAN_LOAD_FLOOR * maxEnergy(c.genome)) ? loadTarget(world, c) : null;
  if (fort) {
    c.goalKind = undefined;
    if (atFort(fort, c)) c.outputs[OUT.thrust] = -1;
    else { steer(c, fort.x, fort.y); easeIn(c, dist(c, fort) - radiusOf(c.genome) - LOAD_REACH); }
    return;
  }
  // Square up to an enemy titan (rival worlds only; never when hungry).
  if (duelDrive(world, c, crew, hungry)) return;
  if (c.energy < 0.95 * 100 * c.genome.size) {
    // Keep going for the same meal until it is time to look again, unless it has been eaten up.
    const at = (f: Food) => f.x === c.goalX && f.y === c.goalY && f.energy > 0;
    let meal = c.goalKind === 'food' && now < (c.goalUntil ?? 0) ? nearFood.find(at) : undefined;
    const walking = !meal && c.goalKind === 'food' && now < (c.goalUntil ?? 0) && !arrived(c, c.goalX!, c.goalY!);
    if (!meal && !walking) {
      const greens = nearFood.filter((f) => f.kind === 'plant' && f.energy > 0);
      const edge = (f: Food) => dist(c, f) - (f.giant === 'cabbage' ? cabbageExtra(f) : 0);
      meal = nearest(c, greens.filter((f) => f.giant), edge) ?? nearest(c, greens);
      // With a fort aboard, lean towards any cabbage within a good walk.
      if (crew > 0 && world && !hungry) {
        const cabbages = world.food.filter((f) => f.giant === 'cabbage' && f.energy > 0 && edge(f) <= 600);
        meal = nearest(c, cabbages, edge) ?? meal;
      }
      if (meal) { c.goalX = meal.x; c.goalY = meal.y; c.goalKind = 'food'; c.goalUntil = now + GOAL_RECHECK; }
    }
    if (meal) {
      const gap = dist(c, meal) - (meal.giant === 'cabbage' ? cabbageRadius(meal) : 0);
      if (gap <= radiusOf(c.genome) + 4) c.outputs[OUT.thrust] = -1; // at the table: eat
      else { steer(c, meal.x, meal.y); easeIn(c, gap - radiusOf(c.genome)); }
      return;
    }
    if (walking) { steer(c, c.goalX!, c.goalY!); return; } // the meal has slipped out of sight: finish the walk
  }
  if (c.goalKind === 'food') c.goalKind = undefined;
  titanWander(c, world, now);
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
    titanDrive(c, nearFood, world, crew);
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
