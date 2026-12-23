/**
 * Titan cleaners. A few riders of a crew take the job 'clean': they rappel down the side of their titan with brushes and
 * buckets, scrub the grime and the parasites away, and climb back up. A team forms when the titan's grime reaches
 * CLEAN_START (or its pests PESTS_START) and the crew is big enough; maintenance always comes first (a fort worn to
 * REST_BELOW_WEAR is mended by everyone, and cleaners are only ever taken from riders not on the maintenance team, from
 * the end of the id order). Cleaners stay riders, so they keep the rider ration; they rope in and wait while the titan walks
 * or pivots, and at weather extremes, like the other jobs. Deterministic: no random numbers.
 */
import type { Creature, World } from '../core/types';
import { carriedForts, seat } from './crew';
import { once, radiusOf } from './lifecycle';
import { fortCapacityOf } from './crew';
import { fortBlocks, wearOf } from './forts';
import { cleanSpotWorld, grimeOf, pestsOf } from './grime';
import { REST_BELOW_WEAR, isExtreme } from './shelter';
import { localTemperature } from './season';
import { clamp } from '../core/rng';

/** A team forms from this grime or these pests, works until both are under CLEAN_STOP. */
export const CLEAN_START = 0.25;
export const PESTS_START = 0.3;
export const CLEAN_STOP = 0.05;
/** Grime and pests one cleaner scrubs off per tick, its walking speed over the back, energy per scrub tick. */
export const SCRUB_GRIME = 0.0004;
export const SCRUB_PESTS = 0.0006;
export const CLEAN_WALK = 1.2;
export const CLEAN_COST = 0.005;
/** The crew must be at least this big, and a quarter of it (at least two) cleans. */
export const CLEAN_MIN_CREW = 5;
export const cleanTeamSize = (crew: number): number => Math.max(2, Math.round(crew / 4));
/** A titan walking faster than this (px per tick) or pivoting makes the cleaners rope in. */
export const ROPE_IN_SPEED = 0.04;
/** A stood-down team climbs home with this work value (so grime growing back does not call it out again), then drops the job. */
export const RETURNING = 9;

/** Whether the titan's grime or pests call for a team (hysteresis: a working team goes on until both are under CLEAN_STOP). */
const dirty = (t: Creature, working: boolean): boolean =>
  working ? grimeOf(t) > CLEAN_STOP || pestsOf(t) > CLEAN_STOP : grimeOf(t) >= CLEAN_START || pestsOf(t) >= PESTS_START;

/** The titan is moving: walking faster than ROPE_IN_SPEED or turning on the spot. */
export const titanMoving = (t: Creature): boolean => !!t.pivoting || t.speed > ROPE_IN_SPEED;

/** Per tick, after maintenance: cleaning teams form, scrub and stand down. */
export function updateCleaners(world: World): void {
  const titans = new Map<number, Creature>();
  const riders = new Map<number, Creature[]>();
  for (const c of world.creatures) {
    if (c.form === 'titan' && c.health > 0) titans.set(c.id, c);
  }
  for (const c of world.creatures) {
    if (c.form !== 'builder') continue;
    if (c.job === 'clean' && (c.rideOn == null || c.health <= 0 || !titans.has(c.rideOn))) { delete c.job; delete c.crewId; continue; }
    if (c.rideOn == null || c.health <= 0 || !titans.has(c.rideOn)) continue;
    const list = riders.get(c.rideOn);
    if (list) list.push(c); else riders.set(c.rideOn, [c]);
  }
  for (const [tid, list] of riders) {
    const t = titans.get(tid)!;
    list.sort((a, b) => a.id - b.id);
    const forts = carriedForts(world, t);
    let team = list.filter((b) => b.job === 'clean');
    const worn = forts.some((f) => wearOf(f) >= REST_BELOW_WEAR);
    const extreme = isExtreme(localTemperature(world, t.x, t.y));
    const moving = titanMoving(t);
    const returning = team.some((b) => b.work === RETURNING);
    const stop = returning || worn || !dirty(t, team.length > 0);
    if (stop && !returning) for (const b of team) b.work = RETURNING;
    if (team.length === 0) {
      if (stop || extreme || moving || list.length < CLEAN_MIN_CREW) continue;
      const free = list.filter((b) => b.job !== 'maintain' && b.job !== 'clean');
      const n = Math.min(cleanTeamSize(list.length), free.length);
      if (n < 2) continue;
      team = free.slice(free.length - n);
      for (const b of team) { b.job = 'clean'; b.crewId = team[0].id; }
      once(world, 'job:clean', { kind: 'build', detail: 'clean', actor: team[0].name, actorId: team[0].id, speciesId: team[0].speciesId, target: t.name });
    }
    const r = radiusOf(t.genome);
    const own = forts.length === 1 ? forts[0] : undefined;
    const shape = own ? { blocks: fortBlocks(own), capacity: fortCapacityOf(t, 1) } : undefined;
    const rest = stop || extreme || moving;
    let finished = false;
    team.forEach((b, k) => {
      let gx: number, gy: number;
      if (rest) {
        const s = seat(b.id, r, t.heading, shape);
        gx = t.x + s.dx; gy = t.y + s.dy;
      } else ({ x: gx, y: gy } = cleanSpotWorld(t, k));
      const d = Math.hypot(gx - b.x, gy - b.y);
        if (d > CLEAN_WALK) {
        b.x += ((gx - b.x) / d) * CLEAN_WALK;
        b.y += ((gy - b.y) / d) * CLEAN_WALK;
        b.heading = Math.atan2(gy - b.y, gx - b.x);
        b.speed = 0.5;
        return;
      }
      b.x = gx;
      b.y = gy;
      b.speed = 0;
      if (rest) {
        // Roped in: waits on its seat. A finished or outranked team stands down; one that is only waiting out the weather or the walk keeps its job.
        if (stop) { delete b.job; delete b.crewId; b.work = 0; finished = !worn; }
        return;
      }
      b.heading = t.heading + (k % 2 === 0 ? Math.PI / 2 : -Math.PI / 2);
      b.work = -2;
      if (b.energy > 1) b.energy -= CLEAN_COST;
      t.grime = clamp(grimeOf(t) - SCRUB_GRIME, 0, 1);
      t.pests = clamp(pestsOf(t) - SCRUB_PESTS, 0, 1);
      const tick = world.tick + b.id;
      if (tick % 30 === 0) {
        // a rope from the middle of the back down to the cleaner
        world.effects.push({ kind: 'rope', x: t.x, y: t.y, tx: gx, ty: gy, radius: 14, age: 0, duration: 30 });
      }
      if (tick % 12 === 0) {
        world.effects.push({ kind: 'drops', x: gx, y: gy - 4, tx: gx, ty: gy, radius: 14, age: 0, duration: 20 });
      }
    });
    if (finished) once(world, 'clean:done', { kind: 'build', detail: 'clean-done', actor: team[0].name, actorId: team[0].id, speciesId: team[0].speciesId, target: t.name });
  }
}
