import type { Creature } from '../core/types';
import { TITAN_HALF_LEN, TITAN_HALF_WID } from '../sim/titanbody';
import { bodyRadius } from './pick';

/** True if the creature's centre lies inside the drawn body oval of any titan other than itself. */
export function isUnderTitan(c: Pick<Creature, 'x' | 'y'>, titans: readonly Creature[]): boolean {
  for (const t of titans) {
    if (t === c) continue;
    const r = bodyRadius(t.genome);
    const dx = c.x - t.x, dy = c.y - t.y;
    const co = Math.cos(t.heading), si = Math.sin(t.heading);
    const u = (dx * co + dy * si) / (r * TITAN_HALF_LEN), v = (-dx * si + dy * co) / (r * TITAN_HALF_WID);
    if (u * u + v * v <= 1) return true;
  }
  return false;
}

/** Draw order of titans: smallest first, so a big one (a grandfather last) hides a small one; ties by id. */
export function titanOrder(a: Creature, b: Creature): number {
  return (a.grandfather ? 1 : 0) - (b.grandfather ? 1 : 0) || a.genome.size - b.genome.size || a.id - b.id;
}
