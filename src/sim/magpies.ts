/**
 * Magpies: small blue-black thieves. They lift one block at a time from loose piles and from forts left standing on
 * the ground, and drop it in a pile at their nest, where a builder may well pick it up again. They never attack.
 * Like builders their rules are fixed instincts laid over the brain. Deterministic: no random numbers.
 */
import { WORLD_H, WORLD_W } from '../core/config';
import { BLOCKS, BRAIN_OUTPUTS } from '../core/types';
import type { Block, Creature, Food, Fort, World } from '../core/types';
import { emit } from './events';
import { MAX_PILES, addBlocks, blockCount, fortBlocks } from './forts';
import { CARNIVORE_DIET, nearest, steer } from './forms';
import { once } from './lifecycle';
import { hungryNow } from './motion';
import { visionRange } from './senses';
import { terrainAt } from './terrain';

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;

/** Below this share of its energy a magpie only thinks about food. */
export const MAGPIE_HUNGRY = 0.35;
/** A carnivore or brute this close sends a magpie flying. */
export const MAGPIE_FLEE = 70;
/** Close enough to take from a pile or a fort, or to drop at the nest. */
export const MAGPIE_REACH = 14;
/** Magpies leave piles within this of a nest alone, so they never rob themselves. */
export const MAGPIE_NEST_SAFE = 40;
/** Nests are chosen within this of where the magpie is when it first needs one. */
export const MAGPIE_NEST_RANGE = 300;
/** A pile merges into one of the same kind this close to the nest. */
export const PILE_MERGE = 25;
/** A fort needs at least this many blocks before a magpie will rob it. */
export const MIN_FORT_BLOCKS = 3;
/** Ticks a magpie rests after a drop. */
export const STEAL_COOLDOWN = 200;
/** A magpie's thefts make the news at most this often. */
export const STEAL_NEWS_GAP = 1500;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** A dry spot within range of c, found by scanning rings outwards at a fixed set of angles. */
function nestSite(world: World, c: Creature): { x: number; y: number } {
  const turn = (c.id % 12) / 12;
  for (const radius of [60, 120, 180, 240, 300, 0]) {
    for (let k = 0; k < 12; k++) {
      const a = ((k / 12) + turn) * Math.PI * 2;
      const x = c.x + Math.cos(a) * radius, y = c.y + Math.sin(a) * radius;
      if (x < 30 || y < 30 || x > WORLD_W - 30 || y > WORLD_H - 30) continue;
      const ground = terrainAt(world.terrain, x, y);
      if (ground !== 'rock' && ground !== 'water') return { x, y };
    }
  }
  return { x: c.x, y: c.y };
}

/** Sets a block down at the nest: into a pile of the same kind close by, a new pile, or the nearest such pile if the world is full. */
function dropBlock(world: World, c: Creature, nest: { x: number; y: number }): void {
  const kind = c.carrying!;
  const same = world.blocks.filter((p) => p.kind === kind);
  const near = nearest(nest as Creature, same);
  if (near && dist(near, nest) <= PILE_MERGE) near.count++;
  else if (world.blocks.length < MAX_PILES) world.blocks.push({ id: world.nextId++, x: nest.x, y: nest.y, kind, count: 1 });
  else if (near) near.count++;
  c.carrying = null;
  c.work = STEAL_COOLDOWN;
  world.effects.push({ kind: 'dust', x: nest.x, y: nest.y, radius: 10, age: 0, duration: 12 });
  const who = { actor: c.name, actorId: c.id, speciesId: c.speciesId };
  if (!once(world, 'steal:first', { kind: 'steal', detail: 'first', ...who })
    && (c.stoleAt === undefined || world.tick - c.stoleAt >= STEAL_NEWS_GAP)) {
    emit(world, { kind: 'steal', detail: 'again', ...who });
    c.stoleAt = world.tick;
  } else c.stoleAt ??= world.tick;
}

/** The block a fort has more of: wood on a tie. */
const richer = (f: Fort): Block => {
  let best: Block = 'wood';
  for (const k of BLOCKS) if (blockCount(f, k) > blockCount(f, best)) best = k;
  return best;
};

/** Overrides this tick's outputs for a magpie. Magpies never attack. */
export function magpieInstincts(world: World, c: Creature, nearFood: Food[], nearCreatures: Creature[]): void {
  c.outputs[OUT.attack] = -1;
  if (c.work !== undefined && c.work > 0) c.work--;

  // 1. Hungry magpies eat plants and nothing else.
  if (hungryNow(c, MAGPIE_HUNGRY)) {
    c.outputs[OUT.eat] = 1;
    const meal = nearest(c, nearFood.filter((f) => f.kind === 'plant' && f.energy > 0));
    if (meal) steer(c, meal.x, meal.y);
    return;
  }
  // 2. Anything that might eat a magpie sends it flying.
  const danger = nearest(c, nearCreatures.filter((o) => o !== c && o.health > 0 && dist(c, o) < MAGPIE_FLEE
    && (o.form === 'brute' || (o.form === 'blob' && o.genome.diet >= CARNIVORE_DIET))));
  if (danger) {
    steer(c, danger.x, danger.y, true);
    return;
  }
  // 3. Carrying: fly to the nest and let go.
  if (c.carrying) {
    const nest = (c.nest ??= nestSite(world, c));
    if (dist(c, nest) <= MAGPIE_REACH) dropBlock(world, c, nest);
    else steer(c, nest.x, nest.y);
    return;
  }
  // 4. Otherwise look for something to lift, after a rest.
  if ((c.work ?? 0) > 0) return;
  const sight = visionRange(c);
  const nests: { x: number; y: number }[] = [];
  for (const o of world.creatures) if (o.form === 'magpie' && o.nest) nests.push(o.nest);
  const safe = (p: { x: number; y: number }) => !nests.some((n) => dist(n, p) < MAGPIE_NEST_SAFE);
  const robbable = (f: Fort) => f.carrierId === null && f.loaderId == null && fortBlocks(f) >= MIN_FORT_BLOCKS;
  // Look nearby first; with nothing in sight, drift towards the nearest target anywhere.
  const pick = (reach: number) => {
    const pile = nearest(c, world.blocks.filter((p) => dist(c, p) <= reach && safe(p)));
    const fort = nearest(c, world.forts.filter((f) => robbable(f) && dist(c, f) <= reach));
    const target = pile && fort ? (dist(c, pile) <= dist(c, fort) ? pile : fort) : pile ?? fort;
    return { pile, fort, target };
  };
  let { pile, fort, target } = pick(sight);
  if (!target) ({ pile, fort, target } = pick(Infinity));
  if (!target) return; // nothing to steal anywhere: wander
  if (dist(c, target) > MAGPIE_REACH) {
    steer(c, target.x, target.y);
    return;
  }
  c.outputs[OUT.thrust] = -1;
  if (target === pile) {
    c.carrying = pile!.kind;
    if (--pile!.count <= 0) world.blocks.splice(world.blocks.indexOf(pile!), 1);
  } else {
    const f = fort!, kind = richer(f);
    addBlocks(f, kind, -1);
    c.carrying = kind;
  }
  world.effects.push({ kind: 'dust', x: target.x, y: target.y, radius: 8, age: 0, duration: 10 });
}
