/**
 * Seasons: a slow, built-in cycle that nudges every temperature in the world. Pure functions of the tick, so nothing needs
 * saving. A "year" is 8 days; tick 0 is mid-spring (no offset), summer peaks a quarter in and the winter trough is three
 * quarters in.
 */
import type { World } from '../core/types';
import { temperatureAt } from './terrain';

export const YEAR_TICKS = 2400;
/** How far the season swings the temperature, up and down. */
export const SEASON_AMPLITUDE = 0.3;

export type SeasonName = 'spring' | 'summer' | 'autumn' | 'winter';
const NAMES: readonly SeasonName[] = ['summer', 'autumn', 'winter', 'spring'];

export const yearProgress = (tick: number): number => (tick % YEAR_TICKS) / YEAR_TICKS;

/** The shift the season adds to every temperature: 0 at the start of the year, +amplitude in summer, -amplitude in winter. */
export const seasonOffset = (tick: number): number => SEASON_AMPLITUDE * Math.sin(2 * Math.PI * yearProgress(tick));

/** Each season is centred on its peak, so summer is the hottest eighth either side of a quarter. Starts in spring. */
export function seasonName(tick: number): SeasonName {
  return NAMES[Math.floor(((yearProgress(tick) + 0.875) % 1) * 4)];
}
/** A season changes name every YEAR_TICKS/4 ticks, at this offset into the year. */
export const SEASON_CHANGE_AT = YEAR_TICKS / 8;
export const seasonChanges = (tick: number): boolean => tick > 0 && tick % (YEAR_TICKS / 4) === SEASON_CHANGE_AT;

/** The season and global shift that every place's own climate is added to. */
export const climateShift = (world: World): number => world.settings.temperature + seasonOffset(world.tick);

/** -1 freezing .. 1 scorching at this spot now: regional climate, the global shift and the season. */
export const localTemperature = (world: World, x: number, y: number): number =>
  temperatureAt(world.terrain, x, y, climateShift(world));

/** Meat keeps for ever at or below COLD_LIMIT, rots at today's rate up to HOT_START, and up to ROT_MAX times as fast at HOT_LIMIT. */
export const COLD_LIMIT = -0.25;
export const HOT_START = 0.15;
export const HOT_LIMIT = 0.55;
export const ROT_MAX = 4;
export function rotRate(temp: number): number {
  if (temp <= COLD_LIMIT) return 0;
  if (temp <= HOT_START) return 1;
  return 1 + (ROT_MAX - 1) * Math.min(1, (temp - HOT_START) / (HOT_LIMIT - HOT_START));
}

/** Plants wilt above WILT_START down to WILT_FLOOR at WILT_END, and grow a little slower below CHILL_START down to CHILL_FLOOR at -1. */
const WILT_START = 0.3, WILT_END = 0.6, WILT_FLOOR = 0.4;
const CHILL_START = -0.3, CHILL_FLOOR = 0.5;
export function plantHeatFactor(temp: number): number {
  if (temp > WILT_START) return 1 - (1 - WILT_FLOOR) * Math.min(1, (temp - WILT_START) / (WILT_END - WILT_START));
  if (temp < CHILL_START) return 1 - (1 - CHILL_FLOOR) * Math.min(1, (CHILL_START - temp) / (1 + CHILL_START));
  return 1;
}

/** Above this temperature creatures overheat: their temperature stress is multiplied. */
export const OVERHEAT_ABOVE = 0.4;
export const OVERHEAT_MULT = 1.3;

const LABELS: readonly [number, string][] = [
  [-0.4, 'freezing'], [-0.2, 'cold'], [-0.07, 'cool'], [0.07, 'mild'], [0.2, 'warm'], [0.4, 'hot'],
];
export function temperatureLabel(temp: number): string {
  for (const [limit, label] of LABELS) if (temp < limit) return label;
  return 'scorching';
}
