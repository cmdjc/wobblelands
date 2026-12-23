/**
 * The weight of a titan. A titan has a heading and a yaw rate: when the direction to its goal is more than PIVOT_START off
 * it stops, plants its feet and rotates on the spot (slowly: the rate falls with size, and builds up and dies away over a
 * second or so), then walks once it is within PIVOT_END of the goal. Walking corrections use the same yaw machinery, so a
 * titan never turns faster than titanTurnRate. Pure and deterministic: steer() (forms.ts) leaves the angle to the goal in
 * `aim`; live() (actions.ts) calls this once a tick and clears it.
 */
import type { Creature } from '../core/types';
import { clamp } from '../core/rng';
import { titanTurnRate } from './forms';

/** Angle to the goal (radians) above which a standing titan starts to pivot, and below which it stops and walks. */
export const PIVOT_START = 0.7;
export const PIVOT_END = 0.12;
/** Ticks a titan takes to get up to its full turn rate (and to stop turning). */
export const YAW_RAMP = 36;

/** Turns a titan for one tick and returns whether it must stand still (it is pivoting). Consumes c.aim. */
export function turnTitan(c: Creature): boolean {
  const rate = titanTurnRate(c.genome.size);
  const accel = rate / YAW_RAMP;
  const aim = c.aim;
  c.aim = undefined;
  let target = 0;
  if (aim !== undefined && Number.isFinite(aim)) {
    const was = !!c.pivoting;
    c.pivoting = was ? Math.abs(aim) > PIVOT_END : Math.abs(aim) > PIVOT_START;
    // Speed from which the yaw can still stop on the goal: sqrt(2 * accel * angle left).
    target = Math.sign(aim) * Math.min(rate, Math.sqrt(2 * accel * Math.abs(aim)));
  } else if (c.pivoting) c.pivoting = false;
  const yaw = c.yaw ?? 0;
  c.yaw = clamp(yaw + clamp(target - yaw, -accel, accel), -rate, rate);
  if (Math.abs(c.yaw) < 1e-9) c.yaw = 0;
  c.heading = (c.heading + c.yaw) % (Math.PI * 2);
  return !!c.pivoting;
}
