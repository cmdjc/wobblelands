/** Pure metrics for how smoothly a creature moves: one sample per tick, no world access. */

export interface Sample { x: number; y: number; heading: number; speed: number }

/** A turn this small is not counted as a turn. */
export const JITTER_MIN = 0.02;
/** A sign flip within this many ticks of the previous real turn is a twitch. */
export const JITTER_WINDOW = 4;
/** Below this speed a creature counts as standing still. */
export const STILL_BELOW = 0.05;
/** Ticks per window for the circling score. */
export const CIRCLE_WINDOW = 100;

const TAU = Math.PI * 2;

/** The shortest signed turn from heading a to heading b. */
export function wrapAngle(d: number): number {
  const w = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return w;
}

/** Heading change at each tick after the first. */
export function headingDeltas(s: Sample[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < s.length; i++) out.push(wrapAngle(s[i].heading - s[i - 1].heading));
  return out;
}

/** Share of ticks whose turn flips sign versus the previous real turn within JITTER_WINDOW ticks. */
export function jitter(s: Sample[]): number {
  const d = headingDeltas(s);
  if (d.length === 0) return 0;
  let lastAt = -Infinity, last = 0, flips = 0;
  for (let i = 0; i < d.length; i++) {
    if (Math.abs(d[i]) <= JITTER_MIN) continue;
    if (i - lastAt <= JITTER_WINDOW && Math.sign(d[i]) !== Math.sign(last)) flips++;
    lastAt = i;
    last = d[i];
  }
  return flips / d.length;
}

/** Transitions between standing still and moving, per 100 ticks. */
export function stopGo(s: Sample[]): number {
  if (s.length < 2) return 0;
  let n = 0;
  for (let i = 1; i < s.length; i++) if ((s[i].speed < STILL_BELOW) !== (s[i - 1].speed < STILL_BELOW)) n++;
  return (n / (s.length - 1)) * 100;
}

/** Mean absolute heading change per tick. */
export function meanTurn(s: Sample[]): number {
  const d = headingDeltas(s);
  return d.length ? d.reduce((a, b) => a + Math.abs(b), 0) / d.length : 0;
}

export function median(v: number[]): number {
  if (v.length === 0) return 0;
  const a = [...v].sort((p, q) => p - q);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Median over whole windows of: total turning divided by net displacement (at least 1). 0 when there is no full window. */
export function circling(s: Sample[], window = CIRCLE_WINDOW): number {
  const scores: number[] = [];
  for (let from = 0; from + window < s.length; from += window) {
    const part = s.slice(from, from + window + 1);
    const turned = headingDeltas(part).reduce((a, b) => a + Math.abs(b), 0);
    const net = Math.hypot(part[part.length - 1].x - part[0].x, part[part.length - 1].y - part[0].y);
    scores.push(turned / Math.max(net, 1));
  }
  return median(scores);
}

export interface Motion { jitter: number; stopGo: number; circling: number; meanTurn: number }

export const analyse = (s: Sample[]): Motion => ({ jitter: jitter(s), stopGo: stopGo(s), circling: circling(s), meanTurn: meanTurn(s) });
