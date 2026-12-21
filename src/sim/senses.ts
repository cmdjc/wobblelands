/** What a creature's brain is told each tick, in BRAIN_INPUTS order. */
import { CELL } from '../core/config';
import { clamp } from '../core/rng';
import type { Call, Creature, Food, World } from '../core/types';
import { cabbageExtra } from './food';
import { lifespanTicks, maxEnergy, radiusOf } from './lifecycle';
import { sampleScent } from './scent';
import type { SpatialHash } from './spatial';
import { localTemperature } from './season';
import { isBlocked } from './terrain';

const VISION_RANGE = 120;
const HEARING = 1.5; // calls carry further than sight, and all round
const SCENT_DISTANCE = CELL;
const SCENT_ANGLE = Math.PI / 4;
const WALL_NEAR = 20;
const WALL_FAR = 45;

/** A titan sees from the edge of its huge body, not from its middle. */
export const visionRange = (c: Creature) => VISION_RANGE * c.genome.sense + (c.form === 'titan' ? radiusOf(c.genome) : 0);

/** Direction of (x, y) relative to where c is heading, -PI..PI. Positive is clockwise on screen. */
export function relativeAngle(c: Creature, x: number, y: number): number {
  let a = (Math.atan2(y - c.y, x - c.x) - c.heading) % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a || 0;
}

interface Seen<T> { item: T; distance: number; angle: number }

/** The closest item within the field of view. */
function nearest<T extends { x: number; y: number }>(
  c: Creature, items: T[], ok: (item: T) => boolean, reach?: (item: T) => number,
): Seen<T> | null {
  const half = c.genome.fov * Math.PI;
  let best: Seen<T> | null = null;
  let bestSquared = Infinity;
  for (const item of items) {
    if (!ok(item)) continue;
    const dx = item.x - c.x, dy = item.y - c.y;
    let squared = dx * dx + dy * dy;
    const extra = reach ? reach(item) : 0;
    if (extra > 0) squared = Math.max(0, Math.sqrt(squared) - extra) ** 2;
    if (squared >= bestSquared) continue;
    const angle = relativeAngle(c, item.x, item.y);
    if (Math.abs(angle) > half) continue;
    bestSquared = squared;
    best = { item, distance: Math.sqrt(squared), angle };
  }
  return best;
}

function wallAhead(world: World, c: Creature): number {
  const dx = Math.cos(c.heading), dy = Math.sin(c.heading);
  const r = radiusOf(c.genome);
  if (isBlocked(world.terrain, c.x + dx * (r + WALL_NEAR), c.y + dy * (r + WALL_NEAR))) return 1;
  return isBlocked(world.terrain, c.x + dx * (r + WALL_FAR), c.y + dy * (r + WALL_FAR)) ? 0.5 : 0;
}

const scentAt = (world: World, c: Creature, turn: number) => sampleScent(
  world,
  c.x + Math.cos(c.heading + turn) * SCENT_DISTANCE,
  c.y + Math.sin(c.heading + turn) * SCENT_DISTANCE,
);

/** nearFood and nearCreatures are everything within vision range, in any direction. */
export function sense(
  world: World, c: Creature, nearFood: Food[], nearCreatures: Creature[], calls: SpatialHash<Call>,
): number[] {
  const range = visionRange(c);
  const near = (s: Seen<unknown> | null) => (s ? clamp(1 - s.distance / range, 0, 1) : 0);
  const angle = (s: Seen<unknown> | null) => (s ? s.angle / Math.PI : 0);
  const plant = nearest(c, nearFood, (f) => f.kind === 'plant' && f.energy > 0, (f) => (f.giant === 'cabbage' ? cabbageExtra(f) : 0));
  const meat = nearest(c, nearFood, (f) => f.kind === 'meat' && f.energy > 0);
  const other = nearest(c, nearCreatures, (o) => o !== c && o.health > 0);
  const o = other?.item;

  const hearing = range * HEARING;
  let call: Call | null = null;
  let callDistance = hearing;
  for (const k of calls.query(c.x, c.y, hearing)) {
    if (k.from === c.id) continue;
    const d = Math.hypot(k.x - c.x, k.y - c.y);
    if (d <= callDistance) [call, callDistance] = [k, d];
  }

  return [
    1,
    clamp(c.energy / maxEnergy(c.genome), 0, 1),
    c.health,
    clamp(c.age / lifespanTicks(c), 0, 1),
    clamp(localTemperature(world, c.x, c.y) - c.genome.thermal, -1, 1),
    near(plant), angle(plant), plant?.item.toxicity ?? 0,
    near(meat), angle(meat),
    near(other), angle(other),
    o ? clamp(o.genome.size - c.genome.size, -1, 1) : 0,
    o && o.speciesId === c.speciesId ? 1 : 0,
    o?.genome.diet ?? 0,
    wallAhead(world, c),
    scentAt(world, c, -SCENT_ANGLE),
    scentAt(world, c, SCENT_ANGLE),
    call ? clamp(1 - callDistance / hearing, 0, 1) : 0,
    call ? relativeAngle(c, call.x, call.y) / Math.PI : 0,
  ];
}
