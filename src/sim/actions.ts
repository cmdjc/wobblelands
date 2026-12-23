/** Turns brain outputs into movement, costs and interactions. */
import { WORLD_H, WORLD_W } from '../core/config';
import { BRAIN_OUTPUTS } from '../core/types';
import type { Creature, DeathCause, Food, World } from '../core/types';
import { chance, clamp, rand } from '../core/rng';
import { turnTitan } from './weight';
import { CREWLESS_DECAY, RIDER_FEED, RIDER_SHADE, STRAY_DRAIN, crewFeed, crewHeal, crewSpeed, riderRation } from './crew';
import { mutationBoost } from './disasters';
import { crossoverBrain } from './brain';
import { emit } from './events';
import { CABBAGE_BITE, MOTHER_BITE_CAP, cabbageSize, foodReach } from './food';
import {
  BRUTE_ARMOUR, BRUTE_BITE, MAX_SPEED, maxTurn, moveCostFactor, stompDamage, titanSpeedScale, titanUpkeep, BRUTE_BREED_WAIT, DART_FRAGILE, formCap, PACK_BITE, PACK_SIZE, SNACK_HUNGER, TITAN_SIZE, dartsAround, isHostile, isPrey, mobNeeded, type Mob,
} from './forms';
import { inShelter, SHELTER_DAMAGE, wearBite } from './forts';
import { biteOf, isThorned, thornDamage } from './guards';
import { crossover, genomeDistance } from './genome';
import { inherit, maxEnergy, once, radiusOf, type NewCreature } from './lifecycle';
import { depositScent } from './scent';
import type { SpatialHash } from './spatial';
import { PATCH_STRESS } from './patch';
import { OVERHEAT_ABOVE, OVERHEAT_MULT, localTemperature } from './season';
import { isBlocked, terrainAt } from './terrain';
import { RIVAL_STOMP_SHARE, hasCannons } from './duel';
import { tribeOf } from './tribe';
import { moraleBreedTick } from './decor';

/** Whether titan `c` may stomp titan `o`: the other tribe's, and with no guns to answer. */
const duelFoe = (world: World, c: Creature, o: Creature): boolean => !!world.rivals && tribeOf(o) !== tribeOf(c) && !hasCannons(world, o);

// An output counts as "wants to" above its threshold. Basic needs are lenient so
// that random-brained ancestors eat and breed; aggression has to be meant.
const EAT_ABOVE = -0.5;
const BREED_ABOVE = -0.2;
const ATTACK_ABOVE = 0.5;
const SHARE_ABOVE = 0.6;
const CALL_ABOVE = 0.6;
const SCENT_ABOVE = 0.5;

/** The turn command keeps this share of last tick's command (momentum); outputs this small count as no turn at all. */
const TURN_MOMENTUM = 0.6;
const TURN_DEADZONE = 0.05;
/** Thrust command moves towards the brain's output by at most this much a tick, speeding up slower than slowing down. */
const THRUST_UP = 0.15;
const THRUST_DOWN = 0.3;
const BUMPED = 0.2; // share of the intended step below which it counts as a bump
/** A bump sets the turn command to full lock, away from the wall, so nobody stays pressed against it. */
const WATER_SLOWDOWN = 0.5;
const WATER_COST = 0.03;
// Energy per tick.
const COST_BASE = 0.008;
const COST_SIZE = 0.012; // times size squared
const COST_SPEED = 0.005;
const COST_SENSE = 0.004; // times sense, more with a wider view
const COST_RESIST = 0.004;
const COST_LIFESPAN = 0.003;
const COST_BRAIN = 0.006;
const COST_MOVE = 0.006; // times size times speed squared
const COMFORT = 0.35; // temperature mismatch that costs nothing
const STRESS_ENERGY = 0.04;
const STRESS_HARMS_ABOVE = 0.3;
const STRESS_HARM = 0.004;
const REGEN = 0.001;

const REACH = 6;
const MEAT_BITE = 8; // energy per tick per unit of size
const POISON = 0.3;
const ATTACK_DAMAGE = 0.3;
const ATTACK_COOLDOWN = 30;
const ATTACK_COST = 0.5;
const BITE_BACK = 0.04;
/** Energy a meat-eater tears from its victim, per full health bar removed, per unit of diet and of victim capacity. */
const BITE_FEED = 0.6;
const GANG_BONUS = 0.5;
const GANG_MAX = 2;
/** Share of a bite's damage that gets through to a titan, once a mob is biting it. */
export const TITAN_BITE_SCALE = 0.25;

const SHARE_RATE = 2;
const SHARE_EVENT_CHANCE = 0.02;
const CALL_INTERVAL = 15;
const CALL_COST = 0.2;
const SCENT_AMOUNT = 0.2;
const SCENT_COST = 0.01;

const MATURITY = 300;
const BREED_ENERGY = 0.7; // share of maxEnergy
const BREED_COOLDOWN = 300;
const BIRTH_COST = 3;
const MATE_ENERGY = 0.4;
const MATE_RANGE = 120;
// Two parents are slower to get together than one, so sex has to pay: a better-fed child and a quicker recovery.
const HYBRID_VIGOUR = 1.7;
const MATED_COOLDOWN = BREED_COOLDOWN * 0.6;

/** State shared by every creature during one tick. */
export interface Tick {
  world: World;
  creatures: SpatialHash<Creature>;
  causes: Map<number, DeathCause>;
  births: NewCreature[];
  /** Builders aboard each titan this tick, by titan id. */
  crew: Map<number, number>;
  /** Energy share of each titan with riders at the start of the tick (absent in hand-built ticks: riders then get the full ration). */
  fed?: Map<number, number>;
  /** The mob around each titan this tick, by titan id. */
  mob: Map<number, Mob>;
  /** Morale factor (1.05..1.15) of each titan carrying a decorated fort, by titan id; absent: none (see decor.ts). */
  morale?: Map<number, number>;
  /** Share of the heat-and-cold cost a rider still pays under its fort's awnings or roofs, by titan id; absent: all of it (see shelter.ts). */
  shelter?: Map<number, number>;
}

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;

const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < WORLD_W && y < WORLD_H;
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const inReach = (a: Creature, b: Creature) =>
  distance(a, b) <= radiusOf(a.genome) + radiusOf(b.genome) + REACH;

function hurt(tick: Tick, c: Creature, amount: number, cause: DeathCause): void {
  if (amount <= 0 || c.rideOn != null) return; // a rider is out of harm's way
  if (c.form === 'builder' && inShelter(tick.world, c)) amount *= SHELTER_DAMAGE;
  c.health = Math.max(c.protected ? 0.1 : 0, c.health - amount);
  c.mood = 'hurt';
  if (c.health <= 0) tick.causes.set(c.id, cause);
}

/** Moves, and pays for living: body, brain, weather and water. */
function live(tick: Tick, c: Creature): void {
  const { world } = tick;
  const g = c.genome;
  const riding = c.rideOn != null;
  const crew = c.form === 'titan' ? tick.crew.get(c.id) ?? 0 : 0;
  const limit = maxTurn(c);
  // Only the body's response is smoothed: the brain's (or instinct's) outputs still decide. The turn command has momentum
  // and a dead zone, the thrust command ramps, and no tick turns the creature more than its form's limit.
  const wanted = c.outputs[OUT.thrust];
  const thrust = (c.thrustCmd ?? wanted);
  c.thrustCmd = thrust + clamp(wanted - thrust, -THRUST_DOWN, THRUST_UP);
  let pivoting = false;
  if (!riding && c.form === 'titan') pivoting = turnTitan(c);
  else if (!riding) {
    const raw = Math.abs(c.outputs[OUT.turn]) < TURN_DEADZONE ? 0 : c.outputs[OUT.turn];
    c.turnCmd = TURN_MOMENTUM * (c.turnCmd ?? 0) + (1 - TURN_MOMENTUM) * raw;
    c.heading = (c.heading + clamp(c.turnCmd, -1, 1) * limit) % (Math.PI * 2);
  }
  const wet = terrainAt(world.terrain, c.x, c.y) === 'water';
  let throttle = (c.thrustCmd + 1) / 2;
  if (throttle < 0.02 || pivoting) throttle = 0;
  const speed = throttle * MAX_SPEED * g.speed * (wet ? WATER_SLOWDOWN : 1)
    * (c.form === 'titan' ? titanSpeedScale(g.size) * crewSpeed(crew) : 1);
  c.speed = 0;
  if (speed > 0 && !riding) {
    const x = c.x + Math.cos(c.heading) * speed;
    const y = c.y + Math.sin(c.heading) * speed;
    // Slide along walls; a creature already inside painted rock may walk out.
    const stuck = isBlocked(world.terrain, c.x, c.y);
    const free = (nx: number, ny: number) =>
      inside(nx, ny) && (stuck || !isBlocked(world.terrain, nx, ny));
    const to = free(x, y) ? [x, y] : free(x, c.y) ? [x, c.y] : free(c.x, y) ? [c.x, y] : null;
    if (to) {
      c.speed = distance(c, { x: to[0], y: to[1] });
      [c.x, c.y] = to;
    }
    // A bump turns the creature, so nobody starves with their nose against a rock.
    if (c.speed < speed * BUMPED) c.turnCmd = c.id % 2 ? 1 : -1;
  }

  let brainUse = 0;
  for (const h of c.hidden) brainUse += Math.abs(h);
  brainUse /= c.hidden.length;
  const temperature = localTemperature(world, c.x, c.y);
  const stress = Math.max(0, Math.abs(temperature - g.thermal) - COMFORT) * (terrainAt(world.terrain, c.x, c.y) === 'patch' ? PATCH_STRESS : 1) * (temperature > OVERHEAT_ABOVE ? OVERHEAT_MULT : 1);
  const basal = COST_BASE + COST_SIZE * g.size * g.size + COST_SPEED * g.speed
    + COST_SENSE * g.sense * (0.5 + g.fov) + COST_RESIST * g.toxinResist
    + COST_LIFESPAN * g.lifespan + COST_BRAIN * brainUse;
  const move = COST_MOVE * g.size * c.speed * c.speed * moveCostFactor(c.form);
  const upkeep = c.form === 'titan' ? titanUpkeep(g.size) : 1;
  // Builders are lost without a titan or a fort to call home.
  const stray = c.form === 'builder' && !riding && !inShelter(world, c) ? 1 + STRAY_DRAIN : 1;
  const weather = stress * STRESS_ENERGY * (riding ? RIDER_SHADE * (tick.shelter?.get(c.rideOn!) ?? 1) : 1);
  c.energy -= (basal * stray + move + weather + (wet ? WATER_COST : 0)) * world.settings.metabolism * upkeep;

  // A titan is too big to freeze or overheat.
  if (stress > STRESS_HARMS_ABOVE && c.form !== 'titan') hurt(tick, c, (stress - STRESS_HARMS_ABOVE) * STRESS_HARM, 'exposure');
  else if (stress === 0 && c.form !== 'titan' && c.health > 0 && c.energy > maxEnergy(g) * 0.3) c.health = Math.min(1, c.health + REGEN * (riding ? tick.morale?.get(c.rideOn!) ?? 1 : 1));

  if (riding) c.energy = Math.min(maxEnergy(g), c.energy + RIDER_FEED * riderRation(tick.fed?.get(c.rideOn!) ?? 1));
  if (c.form === 'titan') {
    // Titans do not heal by themselves: the crew feed, mend and carry them, or they slowly fade.
    c.energy = Math.min(maxEnergy(g), c.energy + crewFeed(crew, maxEnergy(g)));
    if (crew > 0) c.health = Math.min(1, c.health + crewHeal(crew) * (tick.morale?.get(c.id) ?? 1));
    else if (c.health > 0) {
      c.health = Math.max(0, c.health - CREWLESS_DECAY);
      if (c.health <= 0) tick.causes.set(c.id, 'starved');
    }
  }
}

function eat(tick: Tick, c: Creature, nearFood: Food[]): void {
  const max = maxEnergy(c.genome);
  if (c.outputs[OUT.eat] <= EAT_ABOVE || c.energy >= max) return;
  const reach = radiusOf(c.genome) + REACH;
  let food: Food | undefined;
  let closest = Infinity;
  for (const f of nearFood) {
    if (f.energy <= 0) continue;
    // A giant is big: its edge, not its centre, has to be in reach.
    const d = distance(c, f) - foodReach(f);
    if (d <= reach && d <= closest) [food, closest] = [f, d];
  }
  if (!food) return;
  const diet = c.genome.diet;
  let bite = food.kind === 'meat' ? Math.min(food.energy, MEAT_BITE * c.genome.size)
    : food.giant ? Math.min(food.energy, CABBAGE_BITE * c.genome.size * (food.giant === 'cabbage' ? cabbageSize(food.age, food.mother) : 1)) : food.energy;
  // A mother is shared slowly: no eater takes more than MOTHER_BITE_CAP a tick.
  const efficiency = food.kind === 'meat' ? 0.15 + 1.25 * diet : 1 - 0.9 * diet * Math.sqrt(diet);
  if (food.mother) bite = Math.min(bite, MOTHER_BITE_CAP);
  food.energy -= bite;
  c.energy = Math.min(max, c.energy + bite * efficiency);
  c.meals++;
  c.mood = 'eating';
  once(tick.world, 'first-meal', { kind: 'first-meal', actor: c.name, actorId: c.id, speciesId: c.speciesId });
  hurt(tick, c, POISON * food.toxicity * (1 - c.genome.toxinResist), 'poisoned');
  // A big cabbage's outer leaves prick whoever eats it, except friends.
  if (food.giant === 'cabbage' && isThorned(c)) hurt(tick, c, thornDamage(cabbageSize(food.age, food.mother), food.mother), 'pricked');
}

/** Creatures in touching distance, nearest first. */
function neighbours(c: Creature, nearCreatures: Creature[]): Creature[] {
  return nearCreatures
    .filter((o) => o !== c && o.health > 0 && inReach(c, o))
    .sort((a, b) => distance(c, a) - distance(c, b) || a.id - b.id);
}

/** Whom c may bite: brutes only eat smaller creatures, and darts and brutes spare their own kind. */
function bitable(world: World, c: Creature, allAdjacent: Creature[], mob: Map<number, Mob>): Creature | undefined {
  // Builders inside a fort's shelter cannot be picked as a target by anyone. A titan is only worth biting for a hostile
  // creature, and only when enough of its kind are around to make a difference.
  const adjacent = allAdjacent.filter((o) => o.rideOn == null && !inShelter(world, o)
    && (o.form !== 'titan' || (c.form === 'titan' ? duelFoe(world, c, o) : isHostile(c) && (mob.get(o.id)?.hostile ?? 0) >= mobNeeded(o.genome.size))));
  const wants = c.outputs[OUT.attack] > ATTACK_ABOVE;
  if (c.form === 'guard') return wants ? adjacent.find((o) => o.form === 'blob') : undefined;
  // A pack member goes for the titan its pack hunts, whoever else is in reach.
  const hunted = c.packTarget === undefined ? undefined : adjacent.find((o) => o.id === c.packTarget);
  if (hunted && wants) return hunted;
  if (c.form === 'brute') return wants ? adjacent.find((o) => isPrey(c, o, world)) : undefined;
  if (c.form === 'dart' || c.form === 'titan') return wants ? adjacent.find((o) => o.form === 'brute' || o.form === 'titan') : undefined;
  // A hungry ordinary creature snaps at any dart in reach, whatever its brain says.
  const snack = c.energy < maxEnergy(c.genome) * SNACK_HUNGER ? adjacent.find((o) => o.form === 'dart') : undefined;
  if (!wants && !snack) return undefined;
  // Strangers first; a creature only turns on its own species when there is nobody else.
  return snack ?? adjacent.find((o) => o.speciesId !== c.speciesId) ?? adjacent[0];
}

function attack(tick: Tick, c: Creature, adjacent: Creature[]): void {
  if (c.attackCooldown > 0) return;
  const target = bitable(tick.world, c, adjacent, tick.mob);
  if (!target) return;
  const gang = tick.creatures.query(target.x, target.y, radiusOf(target.genome) + 30)
    .filter((o) => o !== c && o !== target && o.health > 0 && o.speciesId === c.speciesId && inReach(o, target))
    .length;
  let damage = ATTACK_DAMAGE * clamp(c.genome.size / target.genome.size, 0.3, 2)
    * (0.25 + c.genome.diet) * (1 + GANG_BONUS * Math.min(gang, GANG_MAX));
  if (target.form === 'brute') {
    // Only a pack of darts, biting together, can hurt a brute.
    const pack = c.form === 'dart' ? dartsAround(tick.creatures.query(target.x, target.y, radiusOf(target.genome) + 30), target, inReach) : 0;
    damage = c.form === 'titan' ? stompDamage(c.genome.size) : pack >= PACK_SIZE ? PACK_BITE : damage * BRUTE_ARMOUR;
  } else if (target.form === 'titan' && c.form === 'titan') {
    // A stomp on a titan of the other tribe that has no guns: a finisher, not a slaughter.
    damage = stompDamage(c.genome.size) * RIVAL_STOMP_SHARE;
  } else if (target.form === 'titan') {
    // Bites only count once a whole mob is on it, and a bigger titan shrugs them off more.
    const touching = tick.mob.get(target.id)?.touching ?? 0;
    damage = touching >= mobNeeded(target.genome.size)
      ? damage * TITAN_BITE_SCALE * (TITAN_SIZE / Math.max(TITAN_SIZE, target.genome.size)) : 0;
  } else if (target.form === 'dart') {
    damage = c.form === 'brute' ? BRUTE_BITE : c.form === 'blob' ? damage * DART_FRAGILE : damage;
  }
  if (c.form === 'guard') damage = biteOf(tick.world, c);
  c.attackCooldown = ATTACK_COOLDOWN;
  c.energy -= ATTACK_COST;
  c.mood = 'attacking';
  const wound = Math.min(damage, target.health);
  hurt(tick, target, damage, target.form === 'titan' ? (c.form === 'titan' ? 'rival' : 'mobbed') : 'eaten');
  if (target.form === 'titan' && damage > 0) wearBite(tick.world, target.id);
  // A transfer, not new energy: what the biter gains the bitten loses.
  // Brutes and darts are proper meals for whoever manages to catch them, whatever the biter's usual diet.
  const appetite = c.form === 'titan' || c.form === 'guard' ? 0 : target.form === 'blob' ? c.genome.diet : Math.max(c.genome.diet, 0.5);
  const torn = clamp(BITE_FEED * wound * maxEnergy(target.genome) * appetite, 0,
    Math.max(0, Math.min(target.energy, maxEnergy(c.genome) - c.energy)));
  target.energy -= torn;
  c.energy += torn;
  // A titan bitten empty by a mob has been eaten, not starved.
  if (target.form === 'titan' && target.energy <= 0 && target.health > 0) hurt(tick, target, target.health, 'mobbed');
  if (c.form !== 'titan' && c.form !== 'guard') hurt(tick, c, BITE_BACK * clamp(target.genome.size / c.genome.size, 0.3, 2), 'eaten');
  if (target.health <= 0) {
    c.kills++;
    const event = {
      actor: c.name, actorId: c.id, target: target.name, targetId: target.id, speciesId: c.speciesId,
    };
    const detail = target.form === 'brute' ? (c.form === 'titan' ? 'stomped' : 'felled') : c.form === 'brute' ? 'crushed' : c.form === 'guard' ? 'guarded' : undefined;
    emit(tick.world, { kind: 'kill', ...event, ...(detail && { detail }) });
    once(tick.world, 'first-kill', { kind: 'first-kill', ...event });
  }
}

function share(tick: Tick, c: Creature, adjacent: Creature[]): void {
  if (c.outputs[OUT.share] <= SHARE_ABOVE || c.energy <= maxEnergy(c.genome) * 0.3) return;
  const other = adjacent.find((o) => o.energy < c.energy && o.energy < maxEnergy(o.genome));
  if (!other) return;
  const amount = Math.min(SHARE_RATE, maxEnergy(other.genome) - other.energy);
  c.energy -= amount;
  other.energy += amount;
  c.mood = 'sharing';
  if (chance(tick.world, SHARE_EVENT_CHANCE)) {
    emit(tick.world, {
      kind: 'share', actor: c.name, actorId: c.id, target: other.name, targetId: other.id, speciesId: c.speciesId,
    });
  }
}

function signal(tick: Tick, c: Creature): void {
  const { world } = tick;
  if (c.outputs[OUT.call] > CALL_ABOVE) {
    c.mood = 'calling';
    // Staggered by id so a chorus does not all shout on the same tick.
    if ((world.tick + c.id) % CALL_INTERVAL === 0) {
      world.calls.push({ x: c.x, y: c.y, from: c.id, age: 0 });
      c.energy -= CALL_COST;
    }
  }
  if (c.outputs[OUT.scent] > SCENT_ABOVE) {
    depositScent(world, c.x, c.y, SCENT_AMOUNT);
    c.energy -= SCENT_COST;
  }
}

const ready = (c: Creature, energy: number) =>
  c.health > 0 && !c.hunter && c.age >= MATURITY && c.breedCooldown <= 0
  && c.energy >= maxEnergy(c.genome) * energy && c.outputs[OUT.breed] > BREED_ABOVE;

/** A willing creature nearby and similar enough for c's taste. */
function findMate(c: Creature, nearCreatures: Creature[]): Creature | undefined {
  const limit = 0.06 + (1 - c.genome.choosiness) * 0.5;
  return nearCreatures.find((o) => o !== c && ready(o, MATE_ENERGY)
    && tribeOf(o) === tribeOf(c) && distance(c, o) <= MATE_RANGE && genomeDistance(c.genome, o.genome) <= limit);
}

/** Queues a child; it joins the world once everyone has had their turn. */
function breed(tick: Tick, c: Creature, nearCreatures: Creature[]): void {
  const { world, births } = tick;
  if (c.form === 'titan' || c.form === 'guard') return; // titans are placed or wander in, guards hatch from cabbages
  // Builders only start families at home: aboard a titan, or inside a fort's shelter.
  if (c.form === 'builder' && c.rideOn == null && !inShelter(world, c)) return;
  if (!ready(c, BREED_ENERGY) || world.creatures.length + births.length >= world.settings.maxCreatures) return;
  if (c.form !== 'blob') {
    const alive = world.creatures.filter((o) => o.form === c.form).length
      + births.filter((b) => b.form === c.form).length;
    if (alive >= formCap(world, c.form)) return;
  }
  let parents = [c];
  if (c.genome.sexuality > 0.5) {
    const mate = findMate(c, nearCreatures);
    if (!mate) return;
    parents = [c, mate];
  }
  const [, mate] = parents;
  const child = inherit(
    world,
    mate ? crossover(c.genome, mate.genome, world) : c.genome,
    mate ? crossoverBrain(c.brain, mate.brain, world) : c.brain,
    mutationBoost(world, parents),
  );
  // Each parent gives its share of the child's starting energy, so mates pay half as much.
  let energy = 0;
  for (const p of parents) {
    const gift = Math.min(p.energy * p.genome.brood / parents.length, maxEnergy(child.genome) / parents.length);
    energy += gift;
    p.energy -= gift + BIRTH_COST / parents.length;
    p.breedCooldown = (mate ? MATED_COOLDOWN : BREED_COOLDOWN) * (p.form === 'brute' ? BRUTE_BREED_WAIT : 1);
    p.mood = 'love';
  }
  if (mate) energy = Math.min(maxEnergy(child.genome), energy * HYBRID_VIGOUR);
  const angle = rand(world) * Math.PI * 2;
  const gap = radiusOf(c.genome) * 2 + 4;
  let x = c.x + Math.cos(angle) * gap, y = c.y + Math.sin(angle) * gap;
  if (isBlocked(world.terrain, x, y)) [x, y] = [c.x, c.y];
  births.push({ x, y, ...child, parents, energy, form: c.form, ...(c.tribe ? { tribe: c.tribe } : {}) });
  if (mate) {
    once(world, 'first-sex', {
      kind: 'first-sex', actor: c.name, actorId: c.id, target: mate.name, targetId: mate.id, speciesId: c.speciesId,
    });
  }
}

/** One creature's turn. c.outputs must hold this tick's decision. */
export function act(tick: Tick, c: Creature, nearFood: Food[], nearCreatures: Creature[]): void {
  if (c.breedCooldown > 0) c.breedCooldown--;
  if (c.breedCooldown > 0 && c.rideOn != null) { // a pretty fort lifts its riders' spirits: they are ready to breed a little sooner
    const m = tick.morale?.get(c.rideOn);
    if (m && moraleBreedTick(m, tick.world.tick, c.id)) c.breedCooldown--;
  }
  if (c.attackCooldown > 0) c.attackCooldown--;
  live(tick, c);
  if (c.health <= 0) return;
  eat(tick, c, nearFood);
  if (c.health <= 0) return;
  const adjacent = neighbours(c, nearCreatures);
  attack(tick, c, adjacent);
  if (c.health <= 0) return;
  share(tick, c, adjacent);
  signal(tick, c);
  breed(tick, c, nearCreatures);
}
