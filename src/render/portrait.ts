import type { Form, Genome } from '../core/types';
import { drawCreature } from './creature';

/** Draws a still creature facing right, centred at (cx, cy), fitting in `size` pixels. */
export function drawPortrait(ctx: CanvasRenderingContext2D, genome: Genome, cx: number, cy: number, size: number, form: Form = 'blob', tribe = 0): void {
  if (!(size > 0)) return;
  ctx.save();
  ctx.translate(cx, cy);
  // Legs, tail and antennae reach a bit over two radii; bigger genes fill a bit more of the frame.
  const r = (size / 4.3) * (0.82 + 0.09 * Math.min(genome.size, 2.5));
  drawCreature(ctx, genome, { r, heading: 0, phase: 1, gait: 0.4, mood: 'idle', lod: 2, youth: 0, health: 1, form, ...(tribe ? { tribe } : {}) });
  ctx.restore();
}
