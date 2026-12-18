import type { RngHolder } from '../core/rng';
import type { GeneName, Genome } from '../core/types';
export const GENE_RANGES: Record<GeneName, [number, number]> = {
  size: [0.5, 2.5], speed: [0.5, 2.5], sense: [0.5, 2], fov: [0.2, 1], diet: [0, 1],
  toxinResist: [0, 1], thermal: [-1, 1], lifespan: [0.5, 2], brood: [0.2, 0.8],
  sexuality: [0, 1], choosiness: [0, 1], hue: [0, 360], pattern: [0, 1],
};
/** A clueless herbivorous ancestor: small variation, asexual. */
export function randomGenome(_h: RngHolder): Genome { throw new Error('not implemented'); }
export function mutateGenome(_g: Genome, _h: RngHolder, _rate: number): Genome { throw new Error('not implemented'); }
export function crossover(_a: Genome, _b: Genome, _h: RngHolder): Genome { throw new Error('not implemented'); }
/** 0 = identical; about 1 = very different. */
export function genomeDistance(_a: Genome, _b: Genome): number { throw new Error('not implemented'); }
