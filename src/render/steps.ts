/**
 * Footfalls of the big titans: dust puffs where a tripod plants and a faint screen shake. Render-only: nothing here
 * touches the sim; it follows each titan's pose phase and forgets titans that leave.
 */
import { BODY_PER_SIZE } from '../sim/forts';
import { legFoot, plantingTripod, stepIndex, tripodOf, type Foot } from '../sim/titanbody';

/** Most dust puffs alive at once. */
export const MAX_PUFFS = 120;
/** Frames a puff lives. */
export const PUFF_LIFE = 20;
/** Frames a shake takes to die away. */
export const SHAKE_LIFE = 6;
/** Titans smaller than this do not shake the screen. */
export const SHAKE_MIN_SIZE = 8;
/** Largest shake in screen px, for a size-25 titan in the middle of the screen. */
export const SHAKE_MAX_PX = 2.5;
/** Below this zoom no dust is made. */
export const DUST_MIN_ZOOM = 0.15;
/** A titan this still (gait) is not stepping. */
export const STEP_MIN_GAIT = 0.1;

export interface Puff { x: number; y: number; r: number; age: number }

/** Shake in px for a titan of this size whose step is `centre` (0 in the middle .. 1 at the screen's edge) from the middle. */
export function shakeAmplitude(size: number, centre: number): number {
  if (!(size >= SHAKE_MIN_SIZE)) return 0;
  const near = 1 - 0.7 * Math.min(1, Math.max(0, centre));
  return SHAKE_MAX_PX * Math.min(1, size / 25) * near;
}

/** Puffs made when one tripod plants, for a titan of this size: three feet, one more from size 8, two from size 16. */
export const puffsPerStep = (size: number) => 3 + (size >= 8 ? 1 : 0) + (size >= 16 ? 1 : 0);

/** Whether the user asked for less motion. Guarded: the test environment has no matchMedia. */
export function prefersReducedMotion(): boolean {
  try {
    return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  } catch {
    return false;
  }
}

export interface Stepper {
  id: number; x: number; y: number; heading: number; size: number; phase: number; gait: number;
  /** 0 in the middle of the screen .. 1 at its edge; null when the titan is off screen. */
  centre: number | null;
  /** Where the feet really are (body frame, radii), when the gait knows: puffs rise from these instead of the pose's guess. */
  feet?: Foot[];
}

export interface StepFx {
  puffs: Puff[];
  /** Current shake offset in screen px. */
  shake(): { x: number; y: number };
  /** Notes one titan this frame. */
  step(t: Stepper, zoom: number): void;
  /** Ends a frame: forgets titans not noted, ages puffs and the shake. */
  endFrame(): void;
}

export function createStepFx(reduceMotion: () => boolean = prefersReducedMotion): StepFx {
  const last = new Map<number, number>();
  const seen = new Set<number>();
  const puffs: Puff[] = [];
  let amp = 0, age = SHAKE_LIFE, count = 0;
  return {
    puffs,
    shake() {
      if (age >= SHAKE_LIFE || amp === 0) return { x: 0, y: 0 };
      const k = amp * (1 - age / SHAKE_LIFE);
      return { x: k * Math.sin(count * 2.1), y: k * Math.cos(count * 1.3) };
    },
    step(t, zoom) {
      seen.add(t.id);
      const prev = last.get(t.id);
      const idx = stepIndex(t.phase);
      last.set(t.id, idx);
      if (prev === undefined || prev === idx || t.gait < STEP_MIN_GAIT || t.centre === null) return;
      count++;
      if (!reduceMotion()) {
        const a = shakeAmplitude(t.size, t.centre);
        if (a > amp * (1 - Math.min(age, SHAKE_LIFE) / SHAKE_LIFE)) { amp = a; age = 0; }
      }
      if (zoom < DUST_MIN_ZOOM) return;
      const tr = BODY_PER_SIZE * t.size;
      const tripod = plantingTripod(idx);
      const c = Math.cos(t.heading), s = Math.sin(t.heading);
      let made = 0;
      const want = puffsPerStep(t.size);
      for (let leg = 0; leg < 6 && made < want; leg++) {
        if (tripodOf(leg) !== tripod) continue;
        const f = t.feet?.[leg] ?? legFoot(leg, t.size, t.phase, t.gait);
        puffs.push({ x: t.x + (f.x * c - f.y * s) * tr, y: t.y + (f.x * s + f.y * c) * tr, r: 4 + tr * 0.12, age: 0 });
        made++;
      }
      // bigger titans kick up a second cloud at the rear feet
      for (let extra = 0; made < want; extra++, made++) {
        const f = legFoot(extra % 2 === 0 ? 4 : 5, t.size, t.phase, t.gait);
        const x = f.x - 0.2, y = f.y * 1.1;
        puffs.push({ x: t.x + (x * c - y * s) * tr, y: t.y + (x * s + y * c) * tr, r: 3 + tr * 0.09, age: 0 });
      }
      if (puffs.length > MAX_PUFFS) puffs.splice(0, puffs.length - MAX_PUFFS);
    },
    endFrame() {
      for (const id of [...last.keys()]) if (!seen.has(id)) last.delete(id);
      seen.clear();
      for (const p of puffs) p.age++;
      for (let i = puffs.length - 1; i >= 0; i--) if (puffs[i].age >= PUFF_LIFE) puffs.splice(i, 1);
      if (age < SHAKE_LIFE) age++;
    },
  };
}
