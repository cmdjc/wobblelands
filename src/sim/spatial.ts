/** Uniform grid for neighbour queries. Rebuilt each tick; not part of saved state. */
export class SpatialHash<T extends { x: number; y: number }> {
  constructor(readonly cell: number) {}
  insert(_item: T): void { throw new Error('not implemented'); }
  /** Items within radius of (x, y), in insertion order per bucket. */
  query(_x: number, _y: number, _radius: number): T[] { throw new Error('not implemented'); }
}
