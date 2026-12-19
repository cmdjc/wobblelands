/** Pure loop scheduling: how many ticks a frame runs, and whether it draws. */
import { TICKS_PER_SECOND } from '../core/config';
import type { Speed } from '../ui/controller';

/** Longest gap simulated in one frame, so a hidden tab does not cause a catch-up stampede. */
export const MAX_FRAME_MS = 100;
export const TURBO_RENDER_MS = 250;

export interface TickRequest {
  speed: Speed;
  dtMs: number;
  /** Fraction of a tick left over from the previous frame. */
  carry: number;
  budgetMs: number;
  step(): void;
  now(): number;
}

export function advanceTicks({ speed, dtMs, carry, budgetMs, step, now }: TickRequest): { ticks: number; carry: number } {
  if (speed === 0) return { ticks: 0, carry: 0 };
  let wanted = Infinity;
  let rest = 0;
  if (speed !== 'turbo') {
    const due = carry + (Math.min(Math.max(dtMs, 0), MAX_FRAME_MS) / 1000) * TICKS_PER_SECOND * speed;
    wanted = Math.floor(due + 1e-9); // the epsilon absorbs float drift
    rest = Math.max(0, due - wanted);
  }
  const start = now();
  let ticks = 0;
  while (ticks < wanted && (ticks === 0 || now() - start < budgetMs)) {
    step();
    ticks++;
  }
  // Out of time: forget the backlog rather than owe ever more of it.
  return { ticks, carry: speed === 'turbo' || ticks < wanted ? 0 : rest };
}

export const renderDue = (speed: Speed, sinceRenderMs: number, changed: boolean): boolean =>
  speed !== 'turbo' || changed || sinceRenderMs >= TURBO_RENDER_MS;
