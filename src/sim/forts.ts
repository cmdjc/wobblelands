/** Forts and their shelter zone. Pure helpers, so that actions and forms can use them without import loops. */
import { BLOCKS } from '../core/types';
import type { Block, Creature, Fort, World } from '../core/types';

/** A fort with this many blocks is ready to be loaded onto a titan. */
export const READY_BLOCKS = 12;
/** A fort on the ground stops growing here. */
export const FORT_GROUND_CAP = 40;
export const MAX_FORTS = 3;
/** While a grandfather titan lives, the world has room for the three more forts it can carry beyond the usual one. */
export const GRANDFATHER_EXTRA_FORTS = 3;
/** Forts at most in the world, carried ones included. */
export const maxForts = (world: World): number => {
  for (const c of world.creatures) if (c.grandfather && c.health > 0) return MAX_FORTS + GRANDFATHER_EXTRA_FORTS;
  return MAX_FORTS;
};
/** Loose piles in the world at once. */
export const MAX_PILES = 20;
/** Builders at a source this long get one block. */
export const QUARRY_TICKS = 40;
/** A new fort keeps at least this far from every other. */
export const FORT_SPACING = 150;

export const SHELTER_BASE = 40;
/** Share of damage a builder still takes inside a shelter. */
export const SHELTER_DAMAGE = 0.2;

/** The widest a fort is drawn, in its own units, at full growth. */
export const FORT_WIDTH = 72;
/** Body radius of a creature per point of size, as drawn (render/pick bodyRadius). */
export const BODY_PER_SIZE = 9;
/** Half the side of a fort's square footprint, in its own units, for this many blocks and this capacity. */
export const fortHalf = (blocks: number, cap: number) =>
  8 + (FORT_WIDTH / 2 - 8) * Math.sqrt(Math.min(Math.max(blocks, 0), cap) / cap);
export const fortBlocks = (f: Fort) => f.wood + f.stone + (f.leaf ?? 0);
/** How many blocks of one kind a fort holds. */
export const blockCount = (f: Fort, kind: Block) => f[kind] ?? 0;
/** Adds (or with a negative n, removes) blocks of one kind. */
export const addBlocks = (f: Fort, kind: Block, n = 1): void => { f[kind] = (f[kind] ?? 0) + n; };
/** The kind of block among `kinds` that the fort has the fewest of (ties: wood, stone, leaf), or null if none offered. */
export function scarcest(f: Fort, kinds: readonly Block[]): Block | null {
  let best: Block | null = null;
  for (const k of BLOCKS) if (kinds.includes(k) && (best === null || blockCount(f, k) < blockCount(f, best))) best = k;
  return best;
}

/** Builders within this of a fort are sheltered. */
export const shelterRadius = (f: Fort) => SHELTER_BASE + 4 * Math.sqrt(fortBlocks(f));

/** True for a builder standing inside any fort's shelter ring. */
export function inShelter(world: World, c: Creature): boolean {
  if (c.form !== 'builder') return false;
  for (const f of world.forts) {
    if (f.carrierId !== null) continue; // a carried fort protects its riders by other means
    if (Math.hypot(c.x - f.x, c.y - f.y) <= shelterRadius(f)) return true;
  }
  return false;
}
