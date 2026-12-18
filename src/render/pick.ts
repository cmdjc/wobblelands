import type { Creature, Genome } from '../core/types';

export const bodyRadius = (g: Genome): number => 9 * g.size;
export const visionRange = (g: Genome): number => 120 * g.sense;

/** The creature whose body (plus `slop` world units) covers the point, nearest relative to its size. */
export function pickCreature(creatures: Creature[], x: number, y: number, slop = 0): Creature | null {
  let best: Creature | null = null;
  let bestScore = Infinity;
  for (const c of creatures) {
    const reach = bodyRadius(c.genome) + slop;
    const score = Math.hypot(c.x - x, c.y - y) / reach;
    if (score <= 1 && score <= bestScore) { best = c; bestScore = score; }
  }
  return best;
}
