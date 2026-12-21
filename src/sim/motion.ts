/** Small helpers for steady movement: hunger with hysteresis. Deterministic, no randomness. */
import type { Creature } from '../core/types';
import { maxEnergy } from './lifecycle';

/** A hungry creature stays hungry until it has eaten up to this share of its energy. */
export const HUNGER_LEAVE = 0.5;

/** Whether c is hungry: enters below `enter` of its maximum energy, leaves above HUNGER_LEAVE. Remembers it in c.hungry. */
export function hungryNow(c: Creature, enter: number): boolean {
  const share = c.energy / maxEnergy(c.genome);
  if (c.hungry) { if (share > HUNGER_LEAVE) c.hungry = false; }
  else if (share < enter) c.hungry = true;
  return !!c.hungry;
}
