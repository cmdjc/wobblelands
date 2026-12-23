/**
 * Builder crews with jobs. Free builders near each other form teams of three to five led by a foreman (the lowest id).
 * When no fort or monument needs blocks (the old block work always comes first) a team farms the cabbage patch or hauls
 * blocks up to a titan's fort; riders of a carried fort form a maintenance team that walks round the wall and hammers
 * the wear away. Cost is O(builders) a tick; teams are re-formed every TEAM_INTERVAL ticks. Deterministic: no random
 * numbers (a planting uses the same helper a vine does, which draws none either).
 */
import { BRAIN_OUTPUTS } from '../core/types';
import type { Creature, CrewStats, Fort, Food, Job, World } from '../core/types';
import { BUILDER_HUNGRY, MONUMENT_SEEK, PLACE_TICKS, builderInstincts } from './builders';
import { fortCannonLayout } from './cannons';
import { LOAD_REACH, carriedForts, fortCapacityOf, fortSeat, seat } from './crew';
import { steer } from './forms';
import { MAX_CABBAGES, cabbageRadius, cabbageSize } from './food';
import {
  BODY_PER_SIZE, FORT_GROUND_CAP, WEAR_WALK, addBlocks, addWear, fortBlocks, maxForts, wearOf,
} from './forts';
import { maxEnergy, once, radiusOf } from './lifecycle';
import { active } from './legacy';
import { hungryNow } from './motion';
import { isMother } from './mother';
import { fortSlot } from './titanbody';
import { updateCleaners } from './cleaners';
import { REST_BELOW_WEAR, farmPausedAt, restingAt, updateShelter } from './shelter';
import { sproutBaby } from './vines';
import { raidInstincts } from './raids';
import { tribeOf } from './tribe';

const OUT = Object.fromEntries(BRAIN_OUTPUTS.map((n, i) => [n, i])) as Record<(typeof BRAIN_OUTPUTS)[number], number>;

/** Teams hold three to five builders, all within this of their foreman when formed. */
export const TEAM_MIN = 3;
export const TEAM_MAX = 5;
export const TEAM_RANGE = 400;
/** Ground teams are re-formed this often, on this tick of the cycle. */
export const TEAM_INTERVAL = 300;
export const TEAM_PHASE = 150;

/** Farming: a team plants at most one baby cabbage this often, near a big cabbage within FARM_REACH. */
export const FARM_INTERVAL = 600;
export const FARM_REACH = 600;
/** A cabbage under this size is a seedling worth watering. */
export const SEEDLING = 1.5;
/** Extra age a watered cabbage gains per tick (it also gets the usual 1), and how close the waterer stands to its rim. */
export const WATER_BOOST = 0.5;
export const WATER_REACH = 40;
/** A baby is planted this far past its parent's rim. */
const PLANT_GAP = 80;

/** Hauling: builders work for a carried fort whose titan is within this. */
export const HAUL_RANGE = 900;
/** A haul builder with this share of its energy, empty-handed, gives GIFT_SHARE of it to a rider below GIFT_HUNGRY, every GIFT_GAP ticks. */
export const GIFT_GAP = 100;
export const GIFT_SHARE = 0.05;
export const GIFT_GIVER = 0.7;
export const GIFT_HUNGRY = 0.35;

/** Maintenance: a team forms when a fort's wear reaches MEND_START and works until it falls below MEND_STOP. */
export const MEND_START = 0.03;
export const MEND_STOP = 0.005;
/** Wear one hammering rider mends per tick, riders in a team (at most), their walking speed, energy per hammer tick. */
export const MEND_PER_TICK = 0.0006;
/** A team is at least MEND_MAX riders, and half the crew on a bigger one (up to MEND_CAP). */
export const MEND_MAX = 5;
export const MEND_CAP = 20;
export const mendTeamSize = (crew: number) => Math.min(crew, Math.min(MEND_CAP, Math.max(MEND_MAX, Math.ceil(crew / 2))));
export const RIDER_WALK = 1.2;
export const HAMMER_COST = 0.01;
/** A team moves to the next wall point this often. */
export const PATROL_TICKS = 150;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const isFree = (c: Creature) => c.form === 'builder' && c.health > 0 && c.rideOn == null;

function stat(world: World, key: keyof CrewStats): void {
  const s = (world.crewStats ??= {});
  s[key] = (s[key] ?? 0) + 1;
}

// ---- per-tick lookups ----

interface Cache {
  tick: number; list: Creature[]; length: number;
  teams: Map<number, Creature[]>; titans: Map<number, Creature>; cabbages: Food[] | null;
}
const caches = new WeakMap<World, Cache>();

function cache(world: World): Cache {
  const hit = caches.get(world);
  if (hit && hit.tick === world.tick && hit.list === world.creatures && hit.length === world.creatures.length) return hit;
  const groups = new Map<number, Creature[]>();
  const titans = new Map<number, Creature>();
  for (const c of world.creatures) {
    if (c.form === 'titan' && c.health > 0) titans.set(c.id, c);
    else if (c.crewId !== undefined && isFree(c)) {
      const g = groups.get(c.crewId);
      if (g) g.push(c); else groups.set(c.crewId, [c]);
    }
  }
  const teams = new Map<number, Creature[]>();
  for (const [id, g] of groups) {
    g.sort((a, b) => a.id - b.id);
    if (g.length >= TEAM_MIN && g.length <= TEAM_MAX && g[0].id === id) teams.set(id, g);
  }
  const made: Cache = { tick: world.tick, list: world.creatures, length: world.creatures.length, teams, titans, cabbages: null };
  caches.set(world, made);
  return made;
}

/** The ground team c belongs to, foreman first, or null when it works alone (or its team has fallen under three). */
export function teamOf(world: World, c: Creature): Creature[] | null {
  if (c.crewId === undefined) return null;
  const team = cache(world).teams.get(c.crewId);
  return team && team.includes(c) ? team : null;
}

/** 'foreman' for the lowest id of a team, 'member' for the rest, null for a builder working alone. */
export function crewRole(world: World, c: Creature): 'foreman' | 'member' | null {
  if (!teamOf(world, c)) return null;
  return c.id === c.crewId ? 'foreman' : 'member';
}

/**
 * Whether forts or monuments could use another block from c (the old block work comes first, always): a ground fort short of
 * its cap or an unbuilt monument within MONUMENT_SEEK, or room for a new fort while some titan has none to carry.
 */
export function blocksWanted(world: World, c: Creature): boolean {
  const tribe = tribeOf(c);
  for (const f of world.forts) if (f.carrierId === null && tribeOf(f) === tribe && fortBlocks(f) < FORT_GROUND_CAP && dist(c, f) <= MONUMENT_SEEK) return true;
  for (const m of world.monuments ?? []) if (tribeOf(m) === tribe && active(world, m) && dist(c, m) <= MONUMENT_SEEK) return true;
  if (world.forts.length >= maxForts(world)) return false;
  // Room for another fort: wanted unless every titan already has one (then another would only sit on the ground).
  let own = 0;
  for (const t of cache(world).titans.values()) {
    if (tribeOf(t) !== tribe) continue;
    own++;
    if (!world.forts.some((f) => f.carrierId === t.id)) return true;
  }
  return own === 0;
}

/** What team member c is doing now: its team's job, unless blocks are wanted (then the old work, null). */
export function jobOf(world: World, c: Creature): Job | null {
  if (c.job !== 'farm' && c.job !== 'haul') return null;
  if (!teamOf(world, c) || blocksWanted(world, c)) return null;
  if (c.job === 'farm' && farmPausedAt(world, c.x, c.y)) return null; // too hot or cold to farm: haul carries on
  return c.job;
}

// ---- forming teams ----

function cabbagesNow(world: World): Food[] {
  const k = cache(world);
  return (k.cabbages ??= world.food.filter((f) => f.giant === 'cabbage'));
}

/** Cabbages near c: the nearest seedling and the nearest grown cabbage or mother (edge distance within FARM_REACH). */
function field(world: World, c: Creature): { small: Food | null; big: Food | null; count: number } {
  let small: Food | null = null, big: Food | null = null;
  let ds = Infinity, db = Infinity;
  const list = cabbagesNow(world);
  for (const f of list) {
    const d = dist(c, f);
    if (d - cabbageRadius(f) > FARM_REACH) continue;
    if (isMother(f) || cabbageSize(f.age, f.mother) >= SEEDLING) { if (d < db) [big, db] = [f, d]; }
    else if (d < ds) [small, ds] = [f, d];
  }
  return { small, big, count: list.length };
}

/** Whether a carried fort with room is within HAUL_RANGE of c: its titan and the fort. */
function haulTarget(world: World, c: Creature): { t: Creature; f: Fort } | null {
  let best: { t: Creature; f: Fort } | null = null;
  let bestD = HAUL_RANGE;
  const titans = cache(world).titans;
  const forts = new Map<number, number>();
  for (const f of world.forts) if (f.carrierId !== null) forts.set(f.carrierId, (forts.get(f.carrierId) ?? 0) + 1);
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    const t = titans.get(f.carrierId);
    if (!t || tribeOf(t) !== tribeOf(c)) continue;
    const d = dist(c, t);
    if (d > bestD || fortBlocks(f) >= fortCapacityOf(t, forts.get(t.id))) continue;
    [best, bestD] = [{ t, f }, d];
  }
  return best;
}

/** Needs scores of the jobs a ground team could take (0 when it cannot): farm, then haul (ties go to the earlier). */
function chooseJob(world: World, foreman: Creature): Job | undefined {
  if (blocksWanted(world, foreman)) return undefined;
  const near = field(world, foreman);
  const farm = near.big ? 0.45 + 0.15 * (1 - near.count / MAX_CABBAGES) + (near.small ? 0.1 : 0) : 0;
  const target = haulTarget(world, foreman);
  const haul = target ? 0.1 + 0.9 * (1 - fortBlocks(target.f) / fortCapacityOf(target.t, carriedForts(world, target.t).length)) : 0;
  if (farm <= 0 && haul <= 0) return undefined;
  return farm >= haul ? 'farm' : 'haul';
}

/** Forms the ground teams afresh: nearby free builders in groups of 3 to 5 led by the lowest id, each picking a job. */
export function formTeams(world: World): void {
  const free: Creature[] = [];
  for (const c of world.creatures) {
    if (c.form !== 'builder' || c.rideOn != null) continue;
    if (c.crewId !== undefined) delete c.crewId;
    if (c.job !== undefined) delete c.job;
    if (c.health > 0) free.push(c);
  }
  caches.delete(world);
  if (free.length < TEAM_MIN) return;
  free.sort((a, b) => a.id - b.id);
  const taken = new Set<Creature>();
  for (const a of free) {
    if (taken.has(a)) continue;
    const others: { c: Creature; d: number }[] = [];
    for (const o of free) {
      if (o.id <= a.id || taken.has(o) || tribeOf(o) !== tribeOf(a)) continue;
      const d = dist(a, o);
      if (d <= TEAM_RANGE) others.push({ c: o, d });
    }
    if (others.length + 1 < TEAM_MIN) continue;
    others.sort((p, q) => p.d - q.d || p.c.id - q.c.id);
    const team = [a, ...others.slice(0, TEAM_MAX - 1).map((o) => o.c)];
    const job = chooseJob(world, a);
    for (const m of team) {
      taken.add(m);
      m.crewId = a.id;
      if (job) m.job = job;
    }
  }
  caches.delete(world);
}

// ---- wear ----

/** A titan walking faster than this (px per tick) wears its fort: titans are slow, a big one cruises at about 0.15. */
const WALK_SPEED = 0.04;

/** A fort wears a little for every tick its carrier walks. */
export function updateWear(world: World): void {
  let titans: Map<number, Creature> | null = null;
  for (const f of world.forts) {
    if (f.carrierId === null) continue;
    titans ??= cache(world).titans;
    const t = titans.get(f.carrierId);
    if (t && t.speed > WALK_SPEED) addWear(f, WEAR_WALK);
  }
}

/** Riders aboard form a maintenance team per fort when it wears; they walk round the wall and hammer the wear away. */
function updateMaintenance(world: World): void {
  let any = false;
  for (const f of world.forts) if (f.carrierId !== null) { any = true; break; }
  if (!any) return;
  const titans = cache(world).titans;
  const riders = new Map<number, Creature[]>();
  for (const c of world.creatures) {
    if (c.form !== 'builder' || c.rideOn == null || c.health <= 0) continue;
    // A builder that climbed aboard from a farm or haul team drops that job.
    if (c.crewId !== undefined && c.job !== 'maintain' && c.job !== 'clean') { delete c.crewId; delete c.job; }
    const list = riders.get(c.rideOn);
    if (list) list.push(c); else riders.set(c.rideOn, [c]);
  }
  for (const [tid, list] of riders) {
    const t = titans.get(tid);
    if (!t) continue;
    const forts = carriedForts(world, t);
    if (forts.length === 0) continue;
    list.sort((a, b) => a.id - b.id);
    const r = radiusOf(t.genome);
    const resting = restingAt(world, t, forts); // an extreme: a rested crew does not start mending light wear (from REST_BELOW_WEAR it works regardless, and keeps on until the wear is mended)
    forts.forEach((f, j) => {
      const many = !!t.grandfather && forts.length > 1;
      const crew = many ? list.filter((b) => b.id % forts.length === j) : list;
      const wear = wearOf(f);
      let team = crew.filter((b) => b.job === 'maintain');
      if (team.length === 0 && !(resting && wear < REST_BELOW_WEAR) && wear >= MEND_START && crew.length >= TEAM_MIN) {
        // light wear: the cleaners stay at their brushes (heavier wear calls everyone)
        team = crew.filter((b) => b.job !== 'clean' || wear >= REST_BELOW_WEAR).slice(0, mendTeamSize(crew.length));
        if (team.length === 0) return;
        for (const b of team) { b.crewId = team[0].id; b.job = 'maintain'; }
        once(world, 'job:maintain', { kind: 'build', detail: 'maintain', actor: team[0].name, actorId: team[0].id, speciesId: team[0].speciesId, target: t.name });
      }
      if (team.length === 0) return;
      const stand = crew.length < TEAM_MIN || wear < MEND_STOP;
      const at = many ? fortSlot(j, BODY_PER_SIZE * t.genome.size, t.heading) : { dx: 0, dy: 0 };
      team.forEach((b, m) => {
        let goal: { dx: number; dy: number; angle: number };
        if (stand) {
          const s = many ? fortSeat(b.id, r, t.heading, j) : seat(b.id, r, t.heading, { blocks: fortBlocks(f), capacity: fortCapacityOf(t, forts.length) });
          goal = { dx: s.dx, dy: s.dy, angle: b.heading };
        } else {
          const l = fortCannonLayout(f, t.genome.size, !!t.grandfather, (m * 5) % 12, t.heading, !many);
          goal = { dx: at.dx + l.cx, dy: at.dy + l.cy, angle: l.angle };
        }
        const gx = t.x + goal.dx, gy = t.y + goal.dy;
        const d = dist(b, { x: gx, y: gy });
        if (d > RIDER_WALK) {
          b.x += ((gx - b.x) / d) * RIDER_WALK;
          b.y += ((gy - b.y) / d) * RIDER_WALK;
          b.heading = Math.atan2(gy - b.y, gx - b.x);
          b.speed = 0.5;
          return;
        }
        b.x = gx;
        b.y = gy;
        b.speed = 0;
        if (stand) {
          delete b.job;
          delete b.crewId;
          return;
        }
        b.heading = goal.angle;
        b.work = -2;
        if (b.energy > 1) b.energy -= HAMMER_COST;
        addWear(f, -MEND_PER_TICK);
        stat(world, 'hammers');
        if ((world.tick + b.id) % 10 === 0) {
          world.effects.push({ kind: 'dust', x: gx + Math.cos(goal.angle) * 4, y: gy + Math.sin(goal.angle) * 4, radius: 6, age: 0, duration: 10 });
        }
      });
    });
  }
}

/** Per tick, after the crew have moved: teams are reviewed on their cycle, forts wear, maintenance teams work. */
export function updateCrews(world: World): void {
  if (world.tick % TEAM_INTERVAL === TEAM_PHASE) formTeams(world);
  updateWear(world);
  updateShelter(world);
  updateMaintenance(world);
  updateCleaners(world);
}

// ---- working on the ground ----

/** Walks c to its slot behind and beside the foreman, easing in so it settles rather than orbits. */
function follow(c: Creature, team: Creature[]): void {
  const foreman = team[0];
  const idx = team.indexOf(c);
  const row = Math.floor((idx - 1) / 2);
  const back = 30 + 15 * row, side = (idx % 2 ? 1 : -1) * (15 + 10 * row);
  const ch = Math.cos(foreman.heading), sh = Math.sin(foreman.heading);
  const x = foreman.x - ch * back - sh * side, y = foreman.y - sh * back + ch * side;
  const gap = Math.hypot(x - c.x, y - c.y);
  if (gap < 6) { c.outputs[OUT.thrust] = -1; return; }
  steer(c, x, y);
  if (gap < 50) c.outputs[OUT.thrust] = Math.min(c.outputs[OUT.thrust], 2 * Math.max(0.2, gap / 50) - 1);
}

function plant(world: World, c: Creature, parent: Food): void {
  const base = (c.crewId! + Math.floor(world.tick / FARM_INTERVAL)) * 2.399963;
  const d = cabbageRadius(parent) + PLANT_GAP;
  for (let k = 0; k < 8; k++) {
    const a = base + (k * Math.PI) / 4;
    const x = parent.x + Math.cos(a) * d, y = parent.y + Math.sin(a) * d;
    const baby = sproutBaby(world, x, y, parent);
    if (!baby) continue;
    stat(world, 'plantings');
    world.effects.push({ kind: 'dust', x: baby.x, y: baby.y, radius: 14, age: 0, duration: 14 });
    world.effects.push({ kind: 'drops', x: baby.x, y: baby.y - 6, tx: baby.x, ty: baby.y, radius: 18, age: 0, duration: 24 });
    once(world, 'job:farm', { kind: 'build', detail: 'farm', actor: c.name, actorId: c.id, speciesId: c.speciesId });
    return;
  }
}

/** The foreman farms: walks to the nearest seedling and waters it, and plants a baby beside a grown cabbage on its cycle. */
function farmForeman(world: World, c: Creature): boolean {
  const { small, big } = field(world, c);
  if (!big) return false;
  if ((world.tick + c.crewId!) % FARM_INTERVAL === 0) plant(world, c, big);
  const goal = small ?? big;
  const gap = dist(c, goal) - cabbageRadius(goal);
  const reach = small ? WATER_REACH : 60;
  if (gap > reach) { steer(c, goal.x, goal.y); return true; }
  c.outputs[OUT.thrust] = -1;
  if (small) {
    small.age += WATER_BOOST;
    stat(world, 'waterings');
    once(world, 'job:farm', { kind: 'build', detail: 'farm', actor: c.name, actorId: c.id, speciesId: c.speciesId });
    if ((world.tick + c.id) % 8 === 0) {
      world.effects.push({ kind: 'drops', x: c.x, y: c.y, tx: small.x, ty: small.y, radius: 18, age: 0, duration: 22 });
    }
  }
  return true;
}

/** A haul builder with spare energy feeds a hungry rider of the titan it works for (a small, bounded gift). */
function gift(world: World, c: Creature, t: Creature): void {
  if (c.energy <= GIFT_GIVER * maxEnergy(c.genome) || dist(c, t) - radiusOf(t.genome) > LOAD_REACH) return;
  let hungry: Creature | null = null;
  for (const o of world.creatures) {
    if (o.rideOn !== t.id || o.health <= 0 || o.energy >= GIFT_HUNGRY * maxEnergy(o.genome)) continue;
    if (!hungry || o.energy < hungry.energy) hungry = o;
  }
  if (!hungry) return;
  const amount = Math.min(GIFT_SHARE * c.energy, maxEnergy(hungry.genome) - hungry.energy);
  c.energy -= amount;
  hungry.energy += amount;
  stat(world, 'gifts');
}

/** A haul builder carries what it has to the titan, climbs the rope to its fort and sets the block down. */
function haulInstincts(world: World, c: Creature, nearFood: Food[], team: Creature[]): void {
  const target = haulTarget(world, c);
  if (!target) {
    if (c.carrying || c.id === c.crewId) builderInstincts(world, c, nearFood);
    else follow(c, team);
    return;
  }
  const { t, f } = target;
  if (c.carrying) {
    if (dist(c, t) - radiusOf(t.genome) > LOAD_REACH) { steer(c, t.x, t.y); return; }
    addBlocks(f, c.carrying);
    c.carrying = null;
    c.work = -PLACE_TICKS;
    c.outputs[OUT.thrust] = -1;
    stat(world, 'deliveries');
    world.effects.push({ kind: 'rope', x: c.x, y: c.y, tx: t.x, ty: t.y, radius: 14, age: 0, duration: 26 });
    once(world, 'job:haul', { kind: 'build', detail: 'haul', actor: c.name, actorId: c.id, speciesId: c.speciesId, target: t.name });
    return;
  }
  if ((world.tick + c.id) % GIFT_GAP === 0) gift(world, c, t);
  builderInstincts(world, c, nearFood, f);
}

/** The ground builder's rules: in a team, jobs and formation on top of the old block work; alone, the old block work. */
export function groundInstincts(world: World, c: Creature, nearFood: Food[]): void {
  if (world.rivals && raidInstincts(world, c)) return;
  const team = teamOf(world, c);
  if (!team || c.carrying && jobOf(world, c) !== 'haul') return builderInstincts(world, c, nearFood);
  if (hungryNow(c, BUILDER_HUNGRY) || (c.work ?? 0) < 0) return builderInstincts(world, c, nearFood);
  const job = jobOf(world, c);
  if (job === 'haul') return haulInstincts(world, c, nearFood, team);
  const foreman = c.id === c.crewId;
  if (job === 'farm') {
    if (foreman) { if (!farmForeman(world, c)) builderInstincts(world, c, nearFood); } else follow(c, team);
    return;
  }
  if (blocksWanted(world, c)) return builderInstincts(world, c, nearFood);
  // Nothing to do: the crew keeps together behind its foreman.
  if (foreman) builderInstincts(world, c, nearFood); else follow(c, team);
}
