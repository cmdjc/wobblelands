/**
 * Where each titan is in its stride. The phase is driven by the ground it has covered, not by the clock, so a planted foot
 * stays put: it slows and stops with the titan, and a bigger titan (longer stride) takes slower steps. Render-only state,
 * one entry per titan, independent of zoom, frame rate and the sim's RNG.
 */
import { BODY_PER_SIZE } from '../sim/forts';
import { phasePerPx } from '../sim/titanbody';

/** Most ground (px) one frame may count: a jump bigger than this (a teleport, a long pause) leaves the legs where they were. */
export const MAX_STEP_PX = 80;

export interface Gait {
  /** Notes where a titan is this frame and returns its stride phase (radians of the pose clock). */
  advance(id: number, x: number, y: number, size: number, gait: number): number;
  /** The phase a titan was last given, if it was noted lately. */
  phaseOf(id: number): number | undefined;
  /** Ends a frame: forgets titans not noted since the last one. */
  endFrame(): void;
}

export function createGait(): Gait {
  const state = new Map<number, { x: number; y: number; phase: number }>();
  const seen = new Set<number>();
  return {
    advance(id, x, y, size, gait) {
      seen.add(id);
      let s = state.get(id);
      if (!s) {
        s = { x, y, phase: id * 1.7 };
        state.set(id, s);
        return s.phase;
      }
      const d = Math.hypot(x - s.x, y - s.y);
      if (Number.isFinite(d) && d <= MAX_STEP_PX) {
        s.phase += d * phasePerPx(size, Number.isFinite(gait) ? gait : 0, BODY_PER_SIZE * size);
      }
      if (Number.isFinite(x) && Number.isFinite(y)) { s.x = x; s.y = y; }
      return s.phase;
    },
    phaseOf: (id) => state.get(id)?.phase,
    endFrame() {
      for (const id of [...state.keys()]) if (!seen.has(id)) state.delete(id);
      seen.clear();
    },
  };
}
