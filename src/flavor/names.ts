/** Deterministic: same (seed, id) gives the same name. Never touches the sim RNG. */
export function creatureName(_seed: string, id: number): string { return `Blob ${id}`; }
export function speciesName(_seed: string, id: number): { name: string; latin: string } {
  return { name: `Species ${id}`, latin: `Blobus ${id}` };
}
