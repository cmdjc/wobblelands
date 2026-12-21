/** Projectiles in flight: meteors and cannonballs do their damage when they land, not when they are sent. */
import type { Tick } from './actions';
import { strikeCannon } from './cannons';
import { strikeMeteor } from './disasters';

/** Lands everything that is due, in the order it was launched. */
export function processStrikes(tick: Tick): void {
  const { world } = tick;
  const strikes = world.strikes;
  if (!strikes || strikes.length === 0) return;
  const due = strikes.filter((s) => s.due <= world.tick);
  if (due.length === 0) return;
  world.strikes = strikes.filter((s) => s.due > world.tick);
  for (const s of due) {
    if (s.kind === 'meteor') strikeMeteor(world, s.x, s.y, s.radius ?? 0);
    else strikeCannon(tick, s);
  }
}
