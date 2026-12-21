export const WORLD_W = 2400;
export const WORLD_H = 1600;
export const CELL = 40;
export const COLS = WORLD_W / CELL;
export const ROWS = WORLD_H / CELL;
export const HIDDEN = 10;
/** Ticks a meteor takes to fall (the ground shadow grows meanwhile), and its whole animation. It strikes at the end of the fall. */
export const METEOR_FALL = 45;
export const METEOR_LIFE = 90;
/** Ticks a cannonball is in the air, and its whole animation (the burst follows the landing). */
export const CANNONBALL_FLIGHT = 14;
export const CANNONBALL_LIFE = 18;
export const TICKS_PER_SECOND = 30; // at 1x speed
export const STAT_INTERVAL = 100;
export const MAX_STATS = 600;
export const MAX_EVENTS = 300;
