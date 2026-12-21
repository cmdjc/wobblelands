/**
 * Climate creep. In long cold spells frost creeps out of the tundra; in long heat the desert creeps out of the desert and
 * lakes dry from their edges. Cold and heat are the global shift plus the season, so every region feels them alike
 * (the cold west would otherwise freeze for good and the hot east dry for good). Evaporation also depends on how hot the
 * spot's own climate is. Frost and desert are reversible: a cell that changed goes back to its base biome when the
 * weather turns. The base grid is only stored once something has changed, and what the god paints becomes the new base.
 *
 * Cost: every cell is visited once every CLIMATE_PERIOD ticks (a few cells a tick); a whole-map count is only taken
 * when a conversion is about to happen. Deterministic: only the world RNG.
 */
import { CELL, COLS, ROWS } from '../core/config';
import { chance } from '../core/rng';
import { TERRAIN } from '../core/types';
import type { World } from '../core/types';
import { once } from './lifecycle';
import { climateShift } from './season';
import { temperatureAt } from './terrain';

/** Every cell is visited this often (3 times a day). */
export const CLIMATE_PERIOD = 100;
/** Cold spreads frost at or below this shift, and tundra that was something else thaws at or above THAW_TEMP. */
export const FROST_TEMP = -0.15;
export const THAW_TEMP = 0;
/** Chance per visit that a grass or forest cell beside tundra freezes (in the cold west; less in the hot east), and that frozen ground thaws. */
export const FROST_SPREAD = 0.05;
export const THAW = 0.25;
/** Heat dries grass and swamp beside desert at or above DRY_TEMP, quickly; desert that was something else comes back at or below DRY_BACK. */
export const DRY_TEMP = 0.2;
export const DRY_BACK = 0.1;
export const DESERT_SPREAD = 0.12;
export const DESERT_BACK = 0.25;
/** In a hot spell (shift at DRY_TEMP), water beside land at a spot this hot (local temperature) dries to swamp, and dried-lake swamp then turns to grass, slowly. */
export const EVAP_TEMP = 0.4;
export const EVAPORATE = 0.04;
export const DRIED = 0.02;
/** No biome is made smaller than this by the creep. */
export const FLOOR = 6;

const [GRASS, FOREST, DESERT, TUNDRA, SWAMP, WATER, ROCK, PATCH] = ['grass', 'forest', 'desert', 'tundra', 'swamp', 'water', 'rock', 'patch']
  .map((k) => TERRAIN.indexOf(k as (typeof TERRAIN)[number]));

const total = COLS * ROWS;

function countKind(cells: number[], kind: number): number {
  let n = 0;
  for (let i = 0; i < total; i++) if (cells[i] === kind) n++;
  return n;
}

const has = (cells: number[], i: number, kind: number): boolean => {
  const c = i % COLS;
  return (c > 0 && cells[i - 1] === kind) || (c < COLS - 1 && cells[i + 1] === kind)
    || (i >= COLS && cells[i - COLS] === kind) || (i < total - COLS && cells[i + COLS] === kind);
};
/** True if a neighbour is land: not water, not rock. */
const landBeside = (cells: number[], i: number): boolean => {
  const c = i % COLS;
  const land = (j: number) => cells[j] !== WATER && cells[j] !== ROCK;
  return (c > 0 && land(i - 1)) || (c < COLS - 1 && land(i + 1)) || (i >= COLS && land(i - COLS)) || (i < total - COLS && land(i + COLS));
};

/** One tick of creep. The shift is the global setting plus the season unless a test holds it. */
export function updateClimate(world: World, shift = climateShift(world)): void {
  const cells = world.terrain.cells;
  const cold = shift <= FROST_TEMP, thaw = shift >= THAW_TEMP;
  const hot = shift >= DRY_TEMP, cool = shift <= DRY_BACK;
  const phase = world.tick % CLIMATE_PERIOD;

  /** Changes cell i to kind, making sure the original is remembered first. */
  const change = (i: number, kind: number) => {
    world.baseTerrain ??= cells.slice();
    cells[i] = kind;
  };
  /** The base biome a changed cell goes back to (a base of cabbage patch comes back as plain grass). */
  const original = (i: number): number | undefined => {
    const b = world.baseTerrain?.[i];
    return b === PATCH ? GRASS : b;
  };

  for (let i = phase; i < total; i += CLIMATE_PERIOD) {
    const kind = cells[i];
    const x = ((i % COLS) + 0.5) / COLS; // 0..1 across the map
    const west = x * 2 - 1;              // -1 west .. 1 east
    if (kind === GRASS || kind === FOREST) {
      if (cold && has(cells, i, TUNDRA) && chance(world, FROST_SPREAD * (1 - 0.6 * west)) && countKind(cells, kind) > FLOOR) {
        change(i, TUNDRA);
        once(world, 'season:frost', { kind: 'season', detail: 'frost' });
      } else if (kind === GRASS && hot && has(cells, i, DESERT) && chance(world, DESERT_SPREAD * (1 + 0.6 * west)) && countKind(cells, kind) > FLOOR) {
        change(i, DESERT);
      }
    } else if (kind === SWAMP) {
      if (hot && has(cells, i, DESERT) && chance(world, DESERT_SPREAD * (1 + 0.6 * west)) && countKind(cells, SWAMP) > FLOOR) {
        change(i, DESERT);
      } else if (hot && world.baseTerrain?.[i] === WATER && temperatureAt(world.terrain, (i % COLS + 0.5) * CELL, (Math.floor(i / COLS) + 0.5) * CELL, shift) >= EVAP_TEMP && chance(world, DRIED)) {
        change(i, GRASS);
      }
    } else if (kind === TUNDRA) {
      const back = original(i);
      if (thaw && back !== undefined && back !== TUNDRA && chance(world, THAW) && countKind(cells, TUNDRA) > FLOOR) cells[i] = back;
    } else if (kind === DESERT) {
      const back = original(i);
      if (cool && back !== undefined && back !== DESERT && chance(world, DESERT_BACK) && countKind(cells, DESERT) > FLOOR) cells[i] = back;
    } else if (kind === WATER) {
      if (!landBeside(cells, i)) continue;
      const cx = (i % COLS + 0.5) * CELL, cy = (Math.floor(i / COLS) + 0.5) * CELL;
      if (hot && temperatureAt(world.terrain, cx, cy, shift) >= EVAP_TEMP && chance(world, EVAPORATE) && countKind(cells, WATER) > FLOOR) {
        change(i, SWAMP);
        once(world, 'season:drought', { kind: 'season', detail: 'drought' });
      }
    }
  }
}
