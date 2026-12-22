/**
 * Builders: tiny hard-hatted creatures that fetch wood and stone and stack them into forts.
 * Like brutes and darts their rules are fixed instincts laid over the brain. Deterministic: no random numbers.
 */
import { CELL, WORLD_H, WORLD_W } from '../core/config';
import { BLOCKS, BRAIN_OUTPUTS } from '../core/types';
import type { Block, BlockPile, Creature, Food, Fort, Monument, TerrainKind, World } from '../core/types';
import {
  FORT_GROUND_CAP, FORT_SPACING, maxForts, QUARRY_TICKS, READY_BLOCKS, addBlocks, fortBlocks, scarcest,
} from './forts';
import { nearest, steer } from './forms';
import { ALT_RANGE, crowded, crowdedSpots } from './compete';
import { cabbageRadius } from './food';
import { once } from './lifecycle';
import { active, monumentBlocks } from './legacy';
import { hungryNow } from './motion';
import { MOTHER_FORT_NEAR, MOTHER_FORT_SEEK, nearestMother } from './mother';
import { visionRange } from './senses';
import { terrainAt } from './terrain';
import { tribeOf } from './tribe';

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;

/** Below this share of its energy a builder only thinks about food. */
export const BUILDER_HUNGRY = 0.35;
/** A builder this close to a fort can add its block. */
export const FORT_REACH = 30;
/** And this close to a pile can take from it. */
export const PILE_REACH = 14;
/** Ticks a builder stands hammering after setting a block down. */
export const PLACE_TICKS = 12;
/** How far, in cells, a builder looks for forest or rock. */
export const SCAN_CELLS = 8;
/** Standing within this of a rock cell's edge counts as being at the quarry. */
const QUARRY_EDGE = 10;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

interface Source { kind: Block; x: number; y: number }

/** The nearest forest (wood), rock (stone) and cabbage-patch (leaf) cells around c, by cell centre. */
function scanSources(world: World, c: Creature, reach = SCAN_CELLS, avoid?: { x: number; y: number }[]): Record<Block, Source | null> {
  const t = world.terrain;
  const c0 = Math.floor(c.x / CELL), r0 = Math.floor(c.y / CELL);
  const found: Record<Block, Source | null> = { wood: null, stone: null, leaf: null };
  const best: Record<Block, number> = { wood: Infinity, stone: Infinity, leaf: Infinity };
  for (let r = Math.max(0, r0 - reach); r <= Math.min(t.rows - 1, r0 + reach); r++) {
    for (let col = Math.max(0, c0 - reach); col <= Math.min(t.cols - 1, c0 + reach); col++) {
      const x = (col + 0.5) * CELL, y = (r + 0.5) * CELL;
      const kind: TerrainKind = terrainAt(t, x, y);
      const block: Block | null = kind === 'forest' ? 'wood' : kind === 'rock' ? 'stone' : kind === 'patch' ? 'leaf' : null;
      if (!block) continue;
      const d = (x - c.x) ** 2 + (y - c.y) ** 2;
      if (d < best[block] && !(avoid && crowded(avoid, x, y))) { best[block] = d; found[block] = { kind: block, x, y }; }
    }
  }
  return found;
}

/** The distance to the nearest source of any kind in c's scan, or Infinity when there is none. */
export function nearestSourceDistance(world: World, c: Creature): number {
  let best = Infinity;
  const found = scanSources(world, c);
  for (const k of BLOCKS) { const s = found[k]; if (s) best = Math.min(best, dist(c, s)); }
  return best;
}

/**
 * Rival tribes compete for the same forests and rocks: a source that four or more of the other tribe are already working is
 * swapped for the nearest free one of the same kind within ALT_RANGE, if there is one. Does nothing without rivals.
 */
function avoidCrowds(world: World, c: Creature, sources: Record<Block, Source | null>): Record<Block, Source | null> {
  const spots = crowdedSpots(world, tribeOf(c));
  if (spots.length === 0) return sources;
  let alt: Record<Block, Source | null> | null = null;
  const out = { ...sources };
  for (const k of BLOCKS) {
    const s = sources[k];
    if (!s || !crowded(spots, s.x, s.y)) continue;
    alt ??= scanSources(world, c, Math.ceil(ALT_RANGE / CELL), spots);
    const a = alt[k];
    if (a && dist(c, a) <= ALT_RANGE) out[k] = a;
  }
  return out;
}

/** Whether c is close enough to a source to work it. */
function atSource(world: World, c: Creature, s: Source): boolean {
  if (s.kind === 'wood') return terrainAt(world.terrain, c.x, c.y) === 'forest';
  if (s.kind === 'leaf') return terrainAt(world.terrain, c.x, c.y) === 'patch';
  return Math.max(Math.abs(c.x - s.x), Math.abs(c.y - s.y)) <= CELL / 2 + QUARRY_EDGE;
}

/** Whether a fort could stand here: inside the world, not on rock or water, clear of every other fort. */
function siteOk(world: World, x: number, y: number): boolean {
  if (x < 30 || y < 30 || x > WORLD_W - 30 || y > WORLD_H - 30) return false;
  const ground = terrainAt(world.terrain, x, y);
  if (ground === 'rock' || ground === 'water') return false;
  return !world.forts.some((f) => dist(f, { x, y }) < FORT_SPACING);
}

/** A spot just outside a mother cabbage's rim (within MOTHER_FORT_NEAR), on the side facing c. */
function motherSite(world: World, c: Creature): { x: number; y: number } | null {
  const mother = nearestMother(world, c.x, c.y, MOTHER_FORT_SEEK);
  if (!mother) return null;
  const toward = Math.atan2(c.y - mother.y, c.x - mother.x);
  const rim = cabbageRadius(mother);
  for (const gap of [0.2, 0.4, 0.6, 0.8, 0.97].map((s) => s * MOTHER_FORT_NEAR)) {
    for (let k = 0; k < 12; k++) {
      // Alternate either side of the direction facing the builder: 0, +30, -30, +60, ...
      const a = toward + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 6);
      const x = mother.x + Math.cos(a) * (rim + gap), y = mother.y + Math.sin(a) * (rim + gap);
      if (siteOk(world, x, y)) return { x, y };
    }
  }
  return null;
}

/** A dry spot near c, away from every other fort; null if there is none. A mother cabbage in range draws forts to her. */
function fortSite(world: World, c: Creature): { x: number; y: number } | null {
  const near = motherSite(world, c);
  if (near) return near;
  for (const radius of [0, 40, 80, 120, 160, 200, 240]) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const x = c.x + Math.cos(a) * radius, y = c.y + Math.sin(a) * radius;
      if (siteOk(world, x, y)) return { x, y };
    }
  }
  return null;
}

/** Builders within this of an unbuilt monument may help raise it. */
export const MONUMENT_SEEK = 900;
/** A builder this close to a monument can add its block. */
export const MONUMENT_REACH = 45;

/**
 * The monument a free builder should work on: the nearest one still being raised within MONUMENT_SEEK, unless a fort on the
 * ground nearby still needs its first blocks (forts come first).
 */
function monumentFor(world: World, c: Creature): Monument | null {
  const list = world.monuments;
  if (!list || list.length === 0) return null;
  let best: Monument | null = null;
  let bestD = MONUMENT_SEEK;
  for (const m of list) {
    const d = dist(c, m);
    if (d <= bestD && tribeOf(m) === tribeOf(c) && active(world, m)) [best, bestD] = [m, d];
  }
  if (!best) return null;
  for (const f of world.forts) if (f.carrierId === null && tribeOf(f) === tribeOf(c) && fortBlocks(f) < READY_BLOCKS && dist(c, f) <= MONUMENT_SEEK) return null;
  return best;
}

function addMonumentBlock(world: World, c: Creature, m: Monument): void {
  m.blocks++;
  c.carrying = null;
  c.work = -PLACE_TICKS;
  world.effects.push({ kind: 'dust', x: m.x, y: m.y, radius: 16, age: 0, duration: 14 });
  if (m.blocks >= monumentBlocks(m.size, m.grandfather) && !m.built) {
    m.built = true;
    once(world, `monument:${m.id}`, { kind: 'build', detail: 'monument', actor: m.name, value: m.blocks });
  }
}

function addBlock(world: World, c: Creature, f: Fort): void {
  const kind = c.carrying!;
  addBlocks(f, kind);
  c.carrying = null;
  c.work = -PLACE_TICKS;
  world.effects.push({ kind: 'dust', x: f.x, y: f.y, radius: 14, age: 0, duration: 14 });
  const who = { actor: c.name, actorId: c.id, speciesId: c.speciesId };
  once(world, 'build:first', { kind: 'build', detail: 'first', ...who });
  if (fortBlocks(f) === READY_BLOCKS) {
    once(world, `build:ready:${f.id}`, { kind: 'build', detail: 'ready', value: READY_BLOCKS, ...who });
  }
}

/** Takes one block from a pile, removing the pile when it is gone. */
function takeFromPile(world: World, c: Creature, pile: BlockPile): void {
  c.carrying = pile.kind;
  c.work = 0;
  if (--pile.count <= 0) world.blocks.splice(world.blocks.indexOf(pile), 1);
}

/** A builder aboard a titan stays put and does not bite or graze: its food comes with the ride. */
export function riderInstincts(c: Creature): void {
  c.outputs[OUT.attack] = -1;
  c.outputs[OUT.eat] = -1;
  c.outputs[OUT.thrust] = -1;
  c.carrying = null;
}

/** Overrides this tick's outputs for a builder. Builders never attack. A hauler passes the carried fort it is fetching blocks for. */
export function builderInstincts(world: World, c: Creature, nearFood: Food[], haulFort?: Fort): void {
  c.outputs[OUT.attack] = -1;
  const work = c.work ?? 0;

  // 1. Hungry builders eat and nothing else.
  if (hungryNow(c, BUILDER_HUNGRY)) {
    c.outputs[OUT.eat] = 1;
    c.work = 0;
    const meal = nearest(c, nearFood.filter((f) => f.kind === 'plant' && f.energy > 0));
    if (meal) steer(c, meal.x, meal.y);
    return;
  }
  // Hammering after setting a block down.
  if (work < 0) {
    c.work = work + 1;
    c.outputs[OUT.thrust] = -1;
    return;
  }

  const open = world.forts.filter((f) => f.carrierId === null && tribeOf(f) === tribeOf(c) && fortBlocks(f) < FORT_GROUND_CAP);
  const monument = monumentFor(world, c);
  // 2. Carrying: take it to the monument being raised, else the nearest fort with room, or start one.
  if (c.carrying && monument) {
    if (dist(c, monument) <= MONUMENT_REACH) {
      addMonumentBlock(world, c, monument);
      c.outputs[OUT.thrust] = -1;
    } else steer(c, monument.x, monument.y);
    return;
  }
  if (c.carrying) {
    let target = nearest(c, open);
    if (!target) {
      const site = world.forts.length < maxForts(world) ? fortSite(world, c) : null;
      if (!site) return; // nowhere to put it: wander
      target = { id: world.nextId++, x: site.x, y: site.y, wood: 0, stone: 0, leaf: 0, carrierId: null, ...(c.tribe ? { tribe: c.tribe } : {}) };
      world.forts.push(target);
    }
    if (dist(c, target) <= FORT_REACH) {
      addBlock(world, c, target);
      c.outputs[OUT.thrust] = -1;
    } else steer(c, target.x, target.y);
    return;
  }

  // 3. Fetch a block, unless there is no fort that could take it. (A hauler fetches for the fort on a titan's back.)
  if (!haulFort && !monument && open.length === 0 && world.forts.length >= maxForts(world)) return;
  // A monument is a stone titan: stone first.
  const home = haulFort ?? (monument ? null : nearest(c, world.forts.filter((f) => f.carrierId === null && tribeOf(f) === tribeOf(c))));
  const wantStone = monument ? true : !!home && home.stone * 2 < home.wood;

  const pile = nearest(c, world.blocks.filter((p) => dist(c, p) <= visionRange(c)));
  if (pile) {
    c.work = 0;
    if (dist(c, pile) <= PILE_REACH) {
      takeFromPile(world, c, pile);
      c.outputs[OUT.thrust] = -1;
    } else steer(c, pile.x, pile.y);
    return;
  }
  let sources = scanSources(world, c);
  // Nothing in sight: head for the nearest forest or rock anywhere, rather than wander off and perish.
  if (!sources.wood && !sources.stone && !sources.leaf) {
    sources = scanSources(world, c, Math.max(world.terrain.cols, world.terrain.rows));
  }
  if (world.rivals) sources = avoidCrowds(world, c, sources);
  // Which kind: the old rule (stone while the fort has under half as much stone as wood) comes first; when stone is not
  // called for and leaf is within reach, take the kind among those nearby that the fort has the fewest of (ties wood,
  // stone, leaf); otherwise wood before stone. Leaf is only ever taken where the patch is within the builder's scan.
  const near = BLOCKS.filter((k) => sources[k]);
  let kind: Block | null;
  if (wantStone && sources.stone) kind = 'stone';
  else if (home && sources.leaf && near.length > 1) kind = scarcest(home, near);
  else kind = sources.wood ? 'wood' : sources.stone ? 'stone' : sources.leaf ? 'leaf' : null;
  const source = kind ? sources[kind] : null;
  if (!source) { c.work = 0; return; } // nothing to do: wander
  if (atSource(world, c, source)) {
    c.outputs[OUT.thrust] = -1;
    c.work = work + 1;
    if (c.work >= QUARRY_TICKS) {
      c.carrying = source.kind;
      c.work = 0;
    }
  } else {
    c.work = 0;
    steer(c, source.x, source.y);
  }
}

