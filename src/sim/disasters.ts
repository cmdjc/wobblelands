/** Absurd events: meteors, a visiting goose, suspicious soup and rain. All randomness is world.rngState. */
import { METEOR_FALL, METEOR_LIFE, STAT_INTERVAL, WORLD_H, WORLD_W } from '../core/config';
import { chance, clamp, rand, randNormal, randRange } from '../core/rng';
import type { Creature, Effect, World } from '../core/types';
import { emit } from './events';
import { addFood, cabbagesOf, insideCabbage, addGiant, GROWTH_WEIGHT, MAX_PLANTS, PLANT_ENERGY } from './food';
import { addBrute, addBuilderCrew, addHunters, addMagpies, addDartPack, addTitan, killCreature, radiusOf } from './lifecycle';
import { HUNTER_DISTANCE, HUNTER_MIN, HUNTER_ODDS, HUNTER_TTL, formPack, hunterCount, hunting, huntedTitan } from './packs';
import { maybeRivals } from './rivals';
import { terrainAt } from './terrain';
import { tribeOf } from './tribe';

/** Minimum ticks between narrator events for the same dragged god tool. */
export const GOD_EVENT_GAP = 90;
/** Mutation rate multiplier for the children of soup drinkers. */
export const SOUP_BOOST = 5;

/** Nothing absurd happens before the world has had a moment to settle. */
const QUIET_TICKS = 900;
/** Chance per tick of each event. */
const ODDS = { meteor: 1 / 12000, goose: 1 / 9000, soup: 1 / 8000, rain: 1 / 4000, slab: 1 / 7000 };

const METEOR_RADIUS = [60, 140] as const;

const GOOSE_LIFE = 900;
const GOOSE_RADIUS = 30;
const GOOSE_SPEED = 1.6;
const GOOSE_SIGHT = 160;
const GOOSE_PECK = 0.4; // health
const GOOSE_COOLDOWN = 40;

const SOUP_LIFE = 900;
const SOUP_RADIUS = 40;

const RAIN_LIFE = 300;
const RAIN_RADIUS = 260;
const RAIN_ATTEMPTS = 3; // per tick

/** Kills everyone unprotected inside the circle and destroys the food there, as the meteor lands. */
export function strikeMeteor(world: World, x: number, y: number, radius: number): void {
  const hit = (o: { x: number; y: number }) => Math.hypot(o.x - x, o.y - y) <= radius;
  world.food = world.food.filter((f) => !hit(f));
  for (const c of world.creatures.filter((o) => !o.protected && o.rideOn == null && hit(o))) killCreature(world, c, 'meteor');
}

/**
 * Sends a meteor: its shadow shows where it will land, and it strikes METEOR_FALL ticks later, so whoever is
 * still there then is hit. The caller announces it.
 */
export function launchMeteor(world: World, x: number, y: number, radius: number): void {
  (world.strikes ??= []).push({ kind: 'meteor', x, y, radius, due: world.tick + METEOR_FALL });
  world.effects.push({ kind: 'meteor', x, y, radius, age: 0, duration: METEOR_LIFE });
}

export function startMeteor(world: World, x: number, y: number): void {
  emit(world, { kind: 'disaster', detail: 'meteor' });
  launchMeteor(world, x, y, randRange(world, ...METEOR_RADIUS));
}

function show(world: World, kind: 'goose' | 'soup' | 'rain', x: number, y: number, radius: number, duration: number): void {
  world.effects.push({ kind, x, y, radius, age: 0, duration });
  emit(world, { kind });
}

/** There is only ever one goose. */
export function startGoose(world: World, x: number, y: number): void {
  if (world.effects.some((e) => e.kind === 'goose')) return;
  world.visitors.goose = { heading: rand(world) * Math.PI * 2, cooldown: 0 };
  show(world, 'goose', x, y, GOOSE_RADIUS, GOOSE_LIFE);
}

/** A giant ham slab drops from the sky somewhere dry. */
export function startSlab(world: World, x: number, y: number): void {
  if (terrainAt(world.terrain, x, y) === 'rock' || !addGiant(world, 'slab', x, y)) return;
  emit(world, { kind: 'arrival', detail: 'slab' });
}

export const startSoup = (world: World, x: number, y: number) => show(world, 'soup', x, y, SOUP_RADIUS, SOUP_LIFE);
export const startRain = (world: World, x: number, y: number) => show(world, 'rain', x, y, RAIN_RADIUS, RAIN_LIFE);

/** Rarely starts something silly. */
export function maybeRandomEvent(world: World): void {
  if (world.tick < QUIET_TICKS) return;
  let roll = rand(world);
  const starts = { meteor: startMeteor, goose: startGoose, soup: startSoup, rain: startRain, slab: startSlab };
  for (const kind of Object.keys(ODDS) as (keyof typeof ODDS)[]) {
    if (roll < ODDS[kind]) {
      starts[kind](world, randRange(world, 0, WORLD_W - 1), randRange(world, 0, WORLD_H - 1));
      return;
    }
    roll -= ODDS[kind];
  }
}

/** How often, and how likely, a lost lineage is replaced by newcomers wandering in. */
const ARRIVAL_INTERVAL = 300;
const ARRIVAL_CHANCE = 0.1;
const MIN_PACK = 3;

/** Rarely, word of a very large and edible titan reaches the carnivores and a party of hunters arrives to take it down. */
function maybeHunters(world: World): boolean {
  const titan = huntedTitan(world);
  if (!titan || hunting(world) || !chance(world, HUNTER_ODDS)) return false;
  const n = hunterCount(titan.genome.size);
  if (world.creatures.length + HUNTER_MIN > world.settings.maxCreatures) return false;
  for (let k = 0; k < 8; k++) {
    const a = rand(world) * Math.PI * 2;
    const x = clamp(titan.x + Math.cos(a) * HUNTER_DISTANCE, 40, WORLD_W - 40), y = clamp(titan.y + Math.sin(a) * HUNTER_DISTANCE, 40, WORLD_H - 40);
    const ground = terrainAt(world.terrain, x, y);
    if (ground === 'rock' || ground === 'water') continue;
    const party = addHunters(world, x, y, n);
    if (party.length === 0) return false;
    formPack(world, party, titan, HUNTER_TTL, false);
    emit(world, { kind: 'arrival', detail: 'hunters', target: titan.name, targetId: titan.id, value: party.length });
    return true;
  }
  return false;
}

/** If the brute or the darts have died out, they eventually turn up again. */
export function maybeArrival(world: World): void {
  if (world.tick < QUIET_TICKS || world.tick % ARRIVAL_INTERVAL !== 0) return;
  if (maybeHunters(world) || maybeRivals(world)) return;
  let brutes = 0, darts = 0, titans = 0, builders = 0, magpies = 0;
  for (const c of world.creatures) {
    if (c.form === 'brute') brutes++;
    else if (c.form === 'dart') darts++;
    else if (c.form === 'titan') { if (tribeOf(c) === 0) titans++; }
    else if (c.form === 'builder') { if (tribeOf(c) === 0) builders++; }
    else if (c.form === 'magpie') magpies++;
  }
  const missing = brutes === 0 ? 'brute' : darts < MIN_PACK ? 'darts' : titans === 0 ? 'titan' : builders === 0 ? 'builders' : magpies === 0 ? 'magpies' : null;
  if (!missing || !chance(world, ARRIVAL_CHANCE)) return;
  // Newcomers walk in from a random edge of the world.
  const edge = rand(world) < 0.5;
  const x = edge ? (rand(world) < 0.5 ? 20 : WORLD_W - 20) : randRange(world, 20, WORLD_W - 20);
  const y = edge ? randRange(world, 20, WORLD_H - 20) : (rand(world) < 0.5 ? 20 : WORLD_H - 20);
  if (terrainAt(world.terrain, x, y) === 'rock' || world.creatures.length + MIN_PACK > world.settings.maxCreatures) return;
  if (missing === 'brute') addBrute(world, x, y);
  else if (missing === 'titan') addTitan(world, x, y);
  else if (missing === 'builders') addBuilderCrew(world, x, y);
  else if (missing === 'magpies') addMagpies(world, x, y);
  else addDartPack(world, x, y);
  emit(world, { kind: 'arrival', detail: missing });
}

function walkGoose(world: World, effect: Effect): void {
  const goose = world.visitors.goose;
  if (!goose) return;
  let prey: Creature | undefined;
  let closest = GOOSE_SIGHT;
  for (const c of world.creatures) {
    const d = Math.hypot(c.x - effect.x, c.y - effect.y);
    if (!c.protected && c.rideOn == null && d < closest) [prey, closest] = [c, d];
  }
  goose.heading = prey
    ? Math.atan2(prey.y - effect.y, prey.x - effect.x)
    : (goose.heading + randNormal(world) * 0.15) % (Math.PI * 2);
  if (goose.cooldown > 0) goose.cooldown--;

  const reach = prey ? effect.radius + radiusOf(prey.genome) : 0;
  if (!prey || closest > reach) {
    const x = effect.x + Math.cos(goose.heading) * GOOSE_SPEED;
    const y = effect.y + Math.sin(goose.heading) * GOOSE_SPEED;
    effect.x = clamp(x, 0, WORLD_W - 1);
    effect.y = clamp(y, 0, WORLD_H - 1);
    // Turn back at the edge of the world.
    if (x !== effect.x || y !== effect.y) goose.heading = (goose.heading + Math.PI) % (Math.PI * 2);
  } else if (goose.cooldown === 0) {
    goose.cooldown = GOOSE_COOLDOWN;
    prey.health = Math.max(0, prey.health - GOOSE_PECK);
    if (prey.health === 0) killCreature(world, prey, 'goose');
  }
}

function sip(world: World, soup: Effect): void {
  const souped = world.visitors.souped;
  for (const c of world.creatures) {
    if (Math.hypot(c.x - soup.x, c.y - soup.y) <= soup.radius + radiusOf(c.genome) && !souped.includes(c.id)) {
      souped.push(c.id);
    }
  }
}

function pour(world: World, rain: Effect): void {
  let plants = 0;
  for (const f of world.food) if (f.kind === 'plant') plants++;
  const cabbages = cabbagesOf(world);
  for (let i = 0; i < RAIN_ATTEMPTS && plants < MAX_PLANTS; i++) {
    const angle = rand(world) * Math.PI * 2;
    const distance = Math.sqrt(rand(world)) * rain.radius;
    const x = rain.x + Math.cos(angle) * distance, y = rain.y + Math.sin(angle) * distance;
    const terrain = terrainAt(world.terrain, x, y); // out of bounds is rock
    if (!chance(world, GROWTH_WEIGHT[terrain])) continue;
    const toxic = chance(world, terrain === 'swamp' ? 0.7 : 0.01);
    const toxicity = toxic ? randRange(world, 0.3, 1) : 0;
    if (insideCabbage(world, x, y, cabbages)) continue; // no plants on a cabbage
    addFood(world, 'plant', x, y, PLANT_ENERGY, toxicity);
    plants++;
  }
}

/** Keeps running events going, whether or not new ones are allowed. */
export function updateVisitors(world: World): void {
  let goose = false;
  for (const e of world.effects) {
    if (e.kind === 'goose') {
      goose = true;
      walkGoose(world, e);
    } else if (e.kind === 'soup') sip(world, e);
    else if (e.kind === 'rain') pour(world, e);
  }
  if (!goose) world.visitors.goose = null;
  if (world.visitors.souped.length > 0 && world.tick % STAT_INTERVAL === 0) {
    const living = new Set(world.creatures.map((c) => c.id));
    world.visitors.souped = world.visitors.souped.filter((id) => living.has(id));
  }
}

export function mutationBoost(world: World, parents: Creature[]): number {
  return parents.some((p) => world.visitors.souped.includes(p.id)) ? SOUP_BOOST : 1;
}
