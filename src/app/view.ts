/** Where the camera starts: close enough to see faces, over the biggest crowd. */
import { WORLD_H, WORLD_W } from '../core/config';

export const START_ZOOM = 1.2;
const BLOCK = 320;

export function busiestSpot(creatures: readonly { x: number; y: number }[]): { x: number; y: number } {
  const blocks = new Map<string, { x: number; y: number }[]>();
  let best: { x: number; y: number }[] = [];
  for (const c of creatures) {
    const key = `${Math.floor(c.x / BLOCK)},${Math.floor(c.y / BLOCK)}`;
    const block = blocks.get(key) ?? [];
    blocks.set(key, block);
    block.push(c);
    if (block.length > best.length) best = block;
  }
  if (best.length === 0) return { x: WORLD_W / 2, y: WORLD_H / 2 };
  const mean = (f: (c: { x: number; y: number }) => number) => best.reduce((n, c) => n + f(c), 0) / best.length;
  return { x: mean((c) => c.x), y: mean((c) => c.y) };
}
