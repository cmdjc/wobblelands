/**
 * Where each titan is in its stride, and where its feet are. Render-only, one entry per titan, independent of zoom, frame
 * rate and the sim's RNG.
 *
 * The stride phase (the pose clock) is driven by the ground the titan has covered and the arc it has turned through, never
 * by the clock, so a bigger titan (longer stride) takes slower steps and a titan that stands still stops stepping.
 *
 * The feet are planted in the world: a planted foot is an anchor in world px that never moves until the foot lifts, so it
 * cannot slide, whatever the body does (walking, curving, or pivoting on the spot). A walking titan lifts its feet in two
 * tripods; one that is turning on the spot lifts them one at a time in sequence round the body. A step in the air is
 * driven by the same distance and rotation, and a titan that stops finishes the step it is in, then tucks any stretched
 * foot home (a leg at a time), so it ends with every foot planted, and sways a little as its weight settles.
 */
import { BODY_PER_SIZE } from '../sim/forts';
import { GAIT_RATE, LEG_COUNT, legFoot, phasePerPx, strideRadii, type Foot } from '../sim/titanbody';

/** Most ground (px) one frame may count: a jump bigger than this (a teleport, a long pause) leaves the legs where they were. */
export const MAX_STEP_PX = 80;
/** Radius (in body radii) at which turning on the spot moves the feet: how far a foot travels per radian turned. */
export const PIVOT_ARM = 0.6;
/** The order a titan standing and turning lifts its feet in: down the left side and up the right. */
export const PIVOT_ORDER = [0, 2, 4, 5, 3, 1];
const TRIPODS: number[][] = [[0, 3, 4], [1, 2, 5]];
/** How long a step takes in the air when the titan has stopped and is settling, by size: bigger titans, slower steps. */
export const settleMs = (size: number) => 500 + 25 * size;
/** The titan counts as stopped after this long without moving, and its weight sways for about this long afterwards. */
const STILL_MS = 150;
const SWAY_MS = 700;
/** Biggest frame time (ms) that counts: a stalled tab does not play a whole step. */
const MAX_DT_MS = 100;
/** A foot further than this share of a stride from home is tucked in once the titan has stopped. */
const TUCK_SHARE = 0.2;
/** Swaying after a stop: radians of the pose phase per ms, so the sway runs at a lazy half beat per second. */
const SWAY_RATE = (2 * Math.PI * 0.5) / 1000 / (2 * GAIT_RATE);

export interface Gait {
  /**
   * Notes where a titan is this frame, which way it faces and how long the frame was, and returns its stride phase (radians
   * of the pose clock). Heading and frame time are optional: without them the titan is taken to face east and feet only move
   * with the body.
   */
  advance(id: number, x: number, y: number, size: number, gait: number, heading?: number, dtMs?: number): number;
  /** The phase a titan was last given, if it was noted lately. */
  phaseOf(id: number): number | undefined;
  /** Each foot of a titan in its body frame, in radii (like legFoot), as last noted. Planted feet are fixed to the ground. */
  feetOf(id: number): Foot[] | undefined;
  /** The sway of the fort on its back: a phase for fortSway and a strength 0..1 (the gait while walking, dying away after a stop). */
  swayOf(id: number): { phase: number; amp: number } | undefined;
  /** Ends a frame: forgets titans not noted since the last one. */
  endFrame(): void;
}

interface Leg {
  /** World px of the planted foot (or of where the swing began). */
  ax: number; ay: number;
  /** Current world position of the foot. */
  px: number; py: number;
  lift: number;
}

interface State {
  x: number; y: number; heading: number; phase: number;
  legs: Leg[];
  /** The legs in the air together, their progress 0..1, how far one step is (px of travel), and whether they are tucking home. */
  group: number[] | null; progress: number; span: number; tuck: boolean;
  /** Which group goes next (an index into the walking tripods or the pivot order). */
  next: number;
  /** Smoothed ground covered and arc turned (px per frame), to tell walking from pivoting. */
  walked: number; turned: number;
  stillMs: number;
  amp: number; swayPhase: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where a foot rests when the titan stands: its hip, set out to the side (legFoot with the stride at zero). */
function homeOf(leg: number, size: number, x: number, y: number, heading: number, tr: number): { x: number; y: number } {
  const f = legFoot(leg, size, 0, 0);
  const c = Math.cos(heading), s = Math.sin(heading);
  return { x: x + (f.x * c - f.y * s) * tr, y: y + (f.x * s + f.y * c) * tr };
}

export function createGait(): Gait {
  const state = new Map<number, State>();
  const seen = new Set<number>();
  const feet = new Map<number, Foot[]>();

  /** Plants every foot at home and drops any step in the air. */
  function reset(s: State, size: number, x: number, y: number, heading: number): void {
    const tr = BODY_PER_SIZE * size;
    s.legs = [];
    for (let leg = 0; leg < LEG_COUNT; leg++) {
      const h = homeOf(leg, size, x, y, heading, tr);
      s.legs.push({ ax: h.x, ay: h.y, px: h.x, py: h.y, lift: 0 });
    }
    s.group = null;
    s.progress = 0;
  }

  function publish(id: number, s: State, size: number, x: number, y: number, heading: number): void {
    const tr = BODY_PER_SIZE * size;
    const c = Math.cos(heading), si = Math.sin(heading);
    const out: Foot[] = [];
    for (let leg = 0; leg < LEG_COUNT; leg++) {
      const l = s.legs[leg];
      const dx = (l.px - x) / tr, dy = (l.py - y) / tr;
      const hip = legFoot(leg, size, 0, 0);
      // into the body frame: rotate by -heading
      out.push({ x: dx * c + dy * si, y: -dx * si + dy * c, hx: hip.hx, hy: hip.hy, lift: l.lift });
    }
    feet.set(id, out);
  }

  return {
    advance(id, x, y, size, gait, heading = 0, dtMs = 0) {
      seen.add(id);
      const g = Number.isFinite(gait) ? gait : 0;
      const dt = Number.isFinite(dtMs) ? Math.min(MAX_DT_MS, Math.max(0, dtMs)) : 0;
      const h = Number.isFinite(heading) ? heading : 0;
      let s = state.get(id);
      if (!s) {
        s = {
          x, y, heading: h, phase: id * 1.7, legs: [], group: null, progress: 0, span: 1, tuck: false, next: 0,
          walked: 0, turned: 0, stillMs: 0, amp: 0, swayPhase: id * 1.7,
        };
        if (Number.isFinite(x) && Number.isFinite(y)) reset(s, size, x, y, h);
        else { s.x = 0; s.y = 0; reset(s, size, 0, 0, h); }
        state.set(id, s);
        publish(id, s, size, s.x, s.y, h);
        return s.phase;
      }
      const tr = BODY_PER_SIZE * size;
      const d = Math.hypot(x - s.x, y - s.y);
      const turn = Math.abs(wrap(h - s.heading));
      if (!Number.isFinite(d) || d > MAX_STEP_PX || !Number.isFinite(turn)) {
        // a teleport or a bad number: the legs stay where they were relative to the body
        if (Number.isFinite(x) && Number.isFinite(y)) { s.x = x; s.y = y; s.heading = h; reset(s, size, x, y, h); }
        publish(id, s, size, s.x, s.y, s.heading);
        return s.phase;
      }
      const m = d + turn * PIVOT_ARM * tr;
      const moved = m > 1e-6;
      s.phase += m * phasePerPx(size, g, tr);
      s.walked += 0.25 * (d - s.walked);
      s.turned += 0.25 * (turn * PIVOT_ARM * tr - s.turned);
      s.stillMs = moved ? 0 : s.stillMs + dt;
      const stopped = s.stillMs >= STILL_MS;
      const stride = strideRadii(size, Math.max(g, 0.4)) * tr;

      // Which feet are in the air: continue the step, start the next, or (once stopped) tuck stretched feet home.
      let carry = moved ? m : 0;
      let seconds = stopped ? dt : 0;
      for (let guard = 0; guard < 4; guard++) {
        if (!s.group) {
          if (moved || stopped) {
            const pivot = s.turned > s.walked;
            const groups = pivot ? PIVOT_ORDER.map((l) => [l]) : TRIPODS;
            let pick = -1;
            if (moved) pick = s.next % groups.length;
            else {
              // stopped: tuck the group whose feet are furthest from home, if any is really stretched
              let worst = 0;
              groups.forEach((grp, k) => {
                for (const leg of grp) {
                  const home = homeOf(leg, size, x, y, h, tr);
                  const e = Math.hypot(s.legs[leg].ax - home.x, s.legs[leg].ay - home.y);
                  if (e > TUCK_SHARE * stride && e > worst) { worst = e; pick = k; }
                }
              });
            }
            if (pick < 0) break;
            s.group = groups[pick];
            s.next = moved ? (pick + 1) % groups.length : s.next;
            s.progress = 0;
            s.tuck = !moved;
            // a foot is planted for (groups - 1) steps, and sweeps 2 strides back in that time
            s.span = Math.max(1e-3, (2 * stride) / Math.max(1, groups.length - 1));
            for (const leg of s.group) { const l = s.legs[leg]; l.ax = l.px; l.ay = l.py; }
          } else break;
        }
        const need = (1 - s.progress) * s.span;
        const timeNeed = (1 - s.progress) * settleMs(size);
        if (carry > 0) {
          if (carry < need) { s.progress += carry / s.span; carry = 0; break; }
          carry -= need; s.progress = 1;
        } else if (seconds > 0) {
          if (seconds < timeNeed) { s.progress += seconds / settleMs(size); seconds = 0; break; }
          seconds -= timeNeed; s.progress = 1;
        } else break;
        for (const leg of s.group!) { // landed: where it stands now is its anchor
          const l = s.legs[leg];
          const t = stepTarget(leg, s.legs[leg], size, x, y, h, tr, stride, s.tuck);
          l.px = l.ax = t.x; l.py = l.ay = t.y; l.lift = 0;
        }
        s.group = null;
        s.progress = 0;
      }
      if (s.group) {
        const k = smooth(Math.min(1, Math.max(0, s.progress)));
        for (const leg of s.group) {
          const l = s.legs[leg];
          const t = stepTarget(leg, l, size, x, y, h, tr, stride, s.tuck);
          l.px = l.ax + (t.x - l.ax) * k;
          l.py = l.ay + (t.y - l.ay) * k;
          l.lift = Math.sin(Math.PI * Math.min(1, Math.max(0, s.progress)));
        }
      }

      // The weight of the fort: sways with the stride, and keeps swaying a moment after a stop.
      const fade = Math.exp(-dt / (SWAY_MS / 3));
      if (moved) { s.amp = Math.max(Math.min(1, g), s.amp * fade); s.swayPhase = s.phase; } else if (dt > 0) {
        s.amp *= fade;
        s.swayPhase += dt * SWAY_RATE;
      }

      s.x = x; s.y = y; s.heading = h;
      publish(id, s, size, x, y, h);
      return s.phase;
    },
    phaseOf: (id) => state.get(id)?.phase,
    feetOf: (id) => feet.get(id),
    swayOf(id) {
      const s = state.get(id);
      return s ? { phase: s.swayPhase, amp: s.amp } : undefined;
    },
    endFrame() {
      for (const id of [...state.keys()]) if (!seen.has(id)) { state.delete(id); feet.delete(id); }
      seen.clear();
    },
  };
}

/** Where a lifting foot lands: ahead of home by as far as it trails behind (at most a stride), or exactly home when tucking. */
function stepTarget(
  leg: number, l: Leg, size: number, x: number, y: number, heading: number, tr: number, stride: number, tuck: boolean,
): { x: number; y: number } {
  const home = homeOf(leg, size, x, y, heading, tr);
  if (tuck) return home;
  let dx = home.x - l.ax, dy = home.y - l.ay;
  const len = Math.hypot(dx, dy);
  if (len > stride) { dx *= stride / len; dy *= stride / len; }
  return { x: home.x + dx, y: home.y + dy };
}
