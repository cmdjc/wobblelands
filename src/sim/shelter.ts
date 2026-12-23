/**
 * Fort weather shelter. Forts from SHELTER_FROM blocks put up awnings when it is hot and roofed huts with a stove when it
 * is cold, following the season (the titan's local temperature, with a gap between going up and coming down so it does not
 * flap), and take them down when it is mild. Each time costs a few of the fort's own blocks, spent by the riders. A sheltered
 * rider pays far less of the heat-and-cold cost, stacking with RIDER_SHADE. At the extremes riders rest in the shelter:
 * maintenance and farming pause (hauling carries on). Pure and deterministic; no random draw.
 */
import type { Block, Creature, Fort, World } from '../core/types';
import { BLOCKS } from '../core/types';
import { addBlocks, blockCount, fortBlocks } from './forts';
import { once } from './lifecycle';
import { localTemperature } from './season';

/** Smallest fort that builds shelter. */
export const SHELTER_FROM = 12;
/** Awnings go up at this much above 0 (heat) and roofs at this much below, and come down inside SHELTER_DOWN. */
export const SHELTER_UP = 0.25;
export const SHELTER_DOWN = 0.12;
/** From this far from 0 riders rest in shelter and the maintain and farm jobs pause. */
export const EXTREME = 0.35;
/** At an extreme riders rest instead of starting maintenance while the fort's wear is below this; from here up the team works regardless. */
export const REST_BELOW_WEAR = 0.25;
/** Share of the heat-and-cold cost a fully sheltered rider still pays (near immunity). */
export const SHELTERED_COST = 0.1;
/** Share of the deck the cover covers: from 0.25 at SHELTER_FROM blocks to HALF_DECK at SHELTER_FULL blocks. */
export const HALF_DECK = 0.5;
export const SHELTER_FULL = 36;

export type Cover = NonNullable<Fort['cover']>;

/** Blocks one awning or roof costs: 2, plus one per 12 blocks past 12, at most 4. */
export const shelterCost = (blocks: number): number => Math.min(4, 2 + Math.max(0, Math.floor((blocks - SHELTER_FROM) / 12)));
/** The share of the deck cover takes, 0.25..0.5, growing with the fort. */
export const coverShare = (blocks: number): number =>
  0.25 + (HALF_DECK - 0.25) * Math.min(1, Math.max(0, (blocks - SHELTER_FROM) / (SHELTER_FULL - SHELTER_FROM)));
/** How much of the crew fits under the cover, 0..1 (the cover at half the deck holds everyone). */
export const shelteredShare = (blocks: number): number => Math.min(1, coverShare(blocks) / HALF_DECK);
/** The share of the temperature cost a rider pays under this fort's cover (1 with none): 0.1 fully sheltered, between for partial. */
export const shelterFactor = (f: Fort): number => (f.cover ? 1 - (1 - SHELTERED_COST) * shelteredShare(fortBlocks(f)) : 1);
/** Whether this temperature is extreme enough that riders rest and jobs pause. */
export const isExtreme = (temp: number): boolean => Math.abs(temp) >= EXTREME;

/** The cover the weather wants given the one up now (hysteresis): awning when hot, roof when cold, none when mild. */
export function coverWanted(temp: number, now: Cover | undefined): Cover | undefined {
  if (temp >= SHELTER_UP || (now === 'awning' && temp >= SHELTER_DOWN)) return 'awning';
  if (temp <= -SHELTER_UP || (now === 'roof' && temp <= -SHELTER_DOWN)) return 'roof';
  return undefined;
}

/** Takes n blocks from the fort, from the kind it has most of (ties: wood, stone, leaf). */
function spend(f: Fort, n: number): void {
  for (let i = 0; i < n; i++) {
    let best: Block | null = null;
    for (const k of BLOCKS) if (blockCount(f, k) > 0 && (best === null || blockCount(f, k) > blockCount(f, best))) best = k;
    if (best) addBlocks(f, best, -1);
  }
}

/** Per tick: carried forts put up or take down shelter with the weather; a ground fort has none. */
export function updateShelter(world: World): void {
  let titans: Map<number, Creature> | undefined;
  for (const f of world.forts) {
    if (f.carrierId === null) { if (f.cover) delete f.cover; continue; }
    titans ??= new Map(world.creatures.filter((c) => c.form === 'titan').map((c) => [c.id, c]));
    const t = titans.get(f.carrierId);
    if (!t) continue;
    const want = coverWanted(localTemperature(world, t.x, t.y), f.cover);
    if (want === f.cover) continue;
    if (!want) { delete f.cover; continue; }
    const cost = shelterCost(fortBlocks(f));
    const hands = world.creatures.some((c) => c.form === 'builder' && c.rideOn === t.id && c.health > 0);
    if (!hands || fortBlocks(f) < SHELTER_FROM) { if (f.cover) delete f.cover; continue; }
    spend(f, cost);
    f.cover = want;
    once(world, `shelter:${want}`, { kind: 'build', detail: want, actor: 'The crew', target: t.name });
  }
}

/** Share of the temperature cost riders still pay, by carrier titan id, for every titan whose fort has cover (absent: all of it). */
export function shelterByTitan(world: World): Map<number, number> {
  const out = new Map<number, number>();
  for (const f of world.forts) {
    if (f.carrierId === null || !f.cover) continue;
    out.set(f.carrierId, Math.min(out.get(f.carrierId) ?? 1, shelterFactor(f)));
  }
  return out;
}

/** The fort a titan carries has cover up and it is extreme at the titan: its riders rest and do no maintenance. */
export const restingAt = (world: World, t: Creature, forts: Fort[]): boolean =>
  forts.some((f) => f.cover) && isExtreme(localTemperature(world, t.x, t.y));

/** Whether farming at this spot is paused by an extreme. */
export const farmPausedAt = (world: World, x: number, y: number): boolean => isExtreme(localTemperature(world, x, y));
