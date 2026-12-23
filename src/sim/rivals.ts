/**
 * The rival tribe: once in a long while, when the home tribe has a titan walking about with a fort and a crew on its back,
 * a second tribe arrives from the edge of the world with a titan, a fort and a crew of its own. They come at most once;
 * `world.rivals` is the flag that they exist or existed. Deterministic. The world's random numbers are drawn only once every
 * condition holds (the dice, then the spot), so a world the rivals never come to keeps its random stream untouched.
 */
import { WORLD_H, WORLD_W } from '../core/config';
import { chance, rand } from '../core/rng';
import type { Creature, Fort, World } from '../core/types';
import { rivalName } from '../flavor/names';
import { emit } from './events';
import { FORM_CAP, TITAN_SIZE, formCap } from './forms';
import { addBuilderCrew, addTitan, maxEnergy, radiusOf } from './lifecycle';
import { RIVAL_COMMIT, standoffPoint } from './duel';
import { noteFort } from './legacy';
import { terrainAt } from './terrain';
import { RIVAL_TRIBE, tribeOf } from './tribe';

/** Chance per arrival check (every 300 ticks) once the conditions hold. Raised from 0.05: measured 3/12 -> 5/12 natural worlds (the rest never meet the conditions). */
export const RIVAL_ODDS = 0.35;
/** Not before the world has had this long. */
export const RIVAL_MIN_TICK = 3500;
/** A home titan must be at least this old (ticks), with a fort carrying RIVAL_MIN_RIDERS riders or RIVAL_MIN_BUILDERS home builders alive. */
export const RIVAL_MIN_AGE = 1500;
export const RIVAL_MIN_RIDERS = 3;
export const RIVAL_MIN_BUILDERS = 5;
/** The rivals arrive at least this far (edge to edge) from every home titan. */
export const RIVAL_DISTANCE = 900;
/** The rival titan's fort and crew: an even match for the home tribe's. */
export const RIVAL_FORT_BLOCKS = 30;
export const RIVAL_CREW = 6;
/** Room the party needs: titans below the cap (so the home tribe can still raise one), and builders for the whole crew. */
const TITAN_ROOM = 1;
/** Edge points within this share of the nearest valid one count as a tie, which one random number settles. */
const TIE_WINDOW = 1.05;

/** Whether the home tribe is worth rivalling: a living home titan old enough, with a crewed fort or a good many builders about. */
function hasRivalFodder(world: World): boolean {
  const riders = new Map<number, number>();
  let builders = 0;
  for (const c of world.creatures) {
    if (c.form !== 'builder' || c.health <= 0 || tribeOf(c) !== 0) continue;
    builders++;
    if (c.rideOn != null) riders.set(c.rideOn, (riders.get(c.rideOn) ?? 0) + 1);
  }
  for (const t of world.creatures) {
    if (t.form !== 'titan' || t.health <= 0 || tribeOf(t) !== 0 || t.age < RIVAL_MIN_AGE) continue;
    if (builders >= RIVAL_MIN_BUILDERS) return true;
    if ((riders.get(t.id) ?? 0) >= RIVAL_MIN_RIDERS && world.forts.some((f) => f.carrierId === t.id)) return true;
  }
  return false;
}

/** Whether the rivals could arrive now (everything but the dice). Draws no random number. */
export function rivalConditions(world: World): boolean {
  if (world.tick < RIVAL_MIN_TICK || world.rivals) return false;
  let titans = 0, builders = 0;
  for (const c of world.creatures) {
    if (c.form === 'titan') titans++;
    else if (c.form === 'builder') builders++;
  }
  if (titans >= FORM_CAP.titan - TITAN_ROOM || builders >= formCap(world, 'builder') - RIVAL_CREW) return false;
  if (world.creatures.length + 1 + RIVAL_CREW > world.settings.maxCreatures) return false;
  return hasRivalFodder(world);
}

/** The sixteen edge points the rivals may arrive at: the corners, the middles and the quarter points of the four sides. */
export function rivalCandidates(): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const xs = [40, WORLD_W / 4, WORLD_W / 2, WORLD_W * 3 / 4, WORLD_W - 40], ys = [40, WORLD_H / 4, WORLD_H / 2, WORLD_H * 3 / 4, WORLD_H - 40];
  for (const x of xs) { out.push({ x, y: 40 }, { x, y: WORLD_H - 40 }); }
  for (const y of ys.slice(1, -1)) { out.push({ x: 40, y }, { x: WORLD_W - 40, y }); }
  return out;
}

/**
 * Where the rivals come in: of the dry edge points at least RIVAL_DISTANCE (edge to edge) from every home titan, the one
 * nearest a home titan, so the tribes meet. One random number is always drawn, and only settles near-ties (within 5%).
 * Null when no edge point is far enough.
 */
function rivalSpot(world: World): { x: number; y: number } | null {
  const tie = rand(world);
  const homeTitans = world.creatures.filter((c) => c.form === 'titan' && c.health > 0 && tribeOf(c) === 0);
  const newcomer = radiusOf({ size: TITAN_SIZE } as Creature['genome']);
  const scored: { x: number; y: number; d: number }[] = [];
  for (const p of rivalCandidates()) {
    const ground = terrainAt(world.terrain, p.x, p.y);
    if (ground === 'rock' || ground === 'water') continue;
    let d = Infinity;
    for (const t of homeTitans) d = Math.min(d, Math.hypot(t.x - p.x, t.y - p.y) - radiusOf(t.genome) - newcomer);
    if (d >= RIVAL_DISTANCE) scored.push({ ...p, d });
  }
  if (scored.length === 0) return null;
  const best = Math.min(...scored.map((s) => s.d));
  const pool = scored.filter((s) => s.d <= best * TIE_WINDOW + 1);
  const pick = pool[Math.min(pool.length - 1, Math.floor(tie * pool.length))];
  return { x: pick.x, y: pick.y };
}

/**
 * Brings the rival party in at the world's edge: a titan with a fort already on its back and a crew aboard, at full
 * strength and already walking towards the nearest home titan, and announces it. No dice, and no check of the conditions
 * (the lab and the dice call this). Returns false when there is nowhere to put them.
 */
export function spawnRivals(world: World): boolean {
  if (world.rivals) return false;
  const at = rivalSpot(world);
  if (!at) return false;
  const t: Creature = addTitan(world, at.x, at.y, { tribe: RIVAL_TRIBE });
  const name = rivalName(world.seed, t.id);
  t.name = name;
  const entry = world.lineage[t.id];
  if (entry) entry.name = name;
  const rec = world.titanRecords?.find((r) => r.id === t.id);
  if (rec) rec.name = name;
  t.energy = maxEnergy(t.genome);
  t.health = 1;
  const fort: Fort = {
    id: world.nextId++, x: t.x, y: t.y, wood: Math.ceil(RIVAL_FORT_BLOCKS * 0.6), stone: RIVAL_FORT_BLOCKS - Math.ceil(RIVAL_FORT_BLOCKS * 0.6),
    carrierId: t.id, tribe: RIVAL_TRIBE,
  };
  world.forts.push(fort);
  const crew = addBuilderCrew(world, at.x, at.y, RIVAL_CREW, RIVAL_TRIBE);
  for (const b of crew) b.rideOn = t.id;
  noteFort(world, t.id);
  // Already on its way to the nearest home titan.
  let foe: Creature | undefined, best = Infinity;
  for (const o of world.creatures) {
    if (o.form !== 'titan' || o.health <= 0 || tribeOf(o) !== 0) continue;
    const d = Math.hypot(o.x - t.x, o.y - t.y);
    if (d < best) [foe, best] = [o, d];
  }
  if (foe) {
    const p = standoffPoint(t, foe);
    t.goalKind = 'rival';
    t.goalX = p.x;
    t.goalY = p.y;
    t.goalTarget = foe.id;
    t.goalUntil = world.tick + RIVAL_COMMIT;
  }
  world.rivals = { arrived: world.tick, name };
  emit(world, { kind: 'arrival', detail: 'rivals', target: name, targetId: t.id, speciesId: t.speciesId, value: crew.length });
  return true;
}

/** The arrival check: the conditions, then the dice, then the party. Returns whether the rivals arrived. */
export function maybeRivals(world: World): boolean {
  if (!rivalConditions(world) || !chance(world, RIVAL_ODDS)) return false;
  return spawnRivals(world);
}
