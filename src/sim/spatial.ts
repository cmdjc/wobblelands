/** Packs cell coordinates into one number; unique while |cy| < KEY_STRIDE / 2. */
const KEY_STRIDE = 1 << 16;

/** Uniform grid for neighbour queries. Rebuilt each tick; not part of saved state. */
export class SpatialHash<T extends { x: number; y: number }> {
  private readonly buckets = new Map<number, T[]>();

  constructor(readonly cell: number) {}

  insert(item: T): void {
    const key = Math.floor(item.x / this.cell) * KEY_STRIDE + Math.floor(item.y / this.cell);
    const bucket = this.buckets.get(key);
    if (bucket) bucket.push(item);
    else this.buckets.set(key, [item]);
  }

  /** Items within radius of (x, y), in insertion order per bucket. */
  query(x: number, y: number, radius: number): T[] {
    const found: T[] = [];
    const r2 = radius * radius;
    const x1 = Math.floor((x + radius) / this.cell);
    const y0 = Math.floor((y - radius) / this.cell);
    const y1 = Math.floor((y + radius) / this.cell);
    for (let cx = Math.floor((x - radius) / this.cell); cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const bucket = this.buckets.get(cx * KEY_STRIDE + cy);
        if (!bucket) continue;
        for (const item of bucket) {
          const dx = item.x - x, dy = item.y - y;
          if (dx * dx + dy * dy <= r2) found.push(item);
        }
      }
    }
    return found;
  }
}
