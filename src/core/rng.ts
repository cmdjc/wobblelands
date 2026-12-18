/** Seeded RNG whose whole state is one number, so it saves with the world. */
export interface RngHolder { rngState: number }

export function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** mulberry32: returns [0, 1) and advances holder.rngState. */
export function rand(h: RngHolder): number {
  h.rngState = (h.rngState + 0x6d2b79f5) >>> 0;
  let t = h.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const randRange = (h: RngHolder, min: number, max: number) => min + rand(h) * (max - min);
export const randInt = (h: RngHolder, n: number) => Math.floor(rand(h) * n);
export const chance = (h: RngHolder, p: number) => rand(h) < p;
export const pick = <T>(h: RngHolder, xs: readonly T[]): T => xs[randInt(h, xs.length)];
/** Standard normal (Box-Muller). */
export function randNormal(h: RngHolder): number {
  const u = 1 - rand(h);
  const v = rand(h);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);
