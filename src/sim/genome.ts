import { chance, clamp, rand, randNormal, randRange, type RngHolder } from '../core/rng';
import type { GeneName, Genome } from '../core/types';

export const GENE_RANGES: Record<GeneName, [number, number]> = {
  size: [0.5, 2.5], speed: [0.5, 2.5], sense: [0.5, 2], fov: [0.2, 1], diet: [0, 1],
  toxinResist: [0, 1], thermal: [-1, 1], lifespan: [0.5, 2], brood: [0.2, 0.8],
  sexuality: [0, 1], choosiness: [0, 1], hue: [0, 360], pattern: [0, 1],
};

const GENE_NAMES = Object.keys(GENE_RANGES) as GeneName[];

/** How much each gene counts towards telling species apart. */
const DISTANCE_WEIGHTS: Record<GeneName, number> = {
  diet: 3, size: 2, hue: 2, thermal: 2,
  speed: 0.75, sense: 0.75, fov: 0.5, toxinResist: 1, lifespan: 0.5, brood: 0.5,
  sexuality: 1, choosiness: 0.25, pattern: 0.25,
};
const TOTAL_WEIGHT = GENE_NAMES.reduce((sum, n) => sum + DISTANCE_WEIGHTS[n], 0);

/** Typical mutation step and occasional jump, as fractions of the gene's range. */
const STEP = 0.025;
const JUMP = 0.2;
const JUMP_CHANCE = 0.01;

/** A clueless herbivorous ancestor: small variation, asexual. */
export function randomGenome(h: RngHolder): Genome {
  const r = (min: number, max: number) => randRange(h, min, max);
  return {
    size: r(0.85, 1.15), speed: r(0.85, 1.15), sense: r(0.85, 1.15), fov: r(0.45, 0.65),
    diet: r(0, 0.2), toxinResist: r(0, 0.2), thermal: r(-0.2, 0.2), lifespan: r(0.9, 1.1),
    brood: r(0.4, 0.6), sexuality: r(0, 0.3), choosiness: r(0.4, 0.6),
    hue: r(90, 150), pattern: rand(h),
  };
}

export function mutateGenome(g: Genome, h: RngHolder, rate: number): Genome {
  const out = { ...g };
  for (const n of GENE_NAMES) {
    const [min, max] = GENE_RANGES[n];
    let delta = randNormal(h) * STEP * rate;
    if (chance(h, JUMP_CHANCE * rate)) delta += randNormal(h) * JUMP;
    const v = out[n] + delta * (max - min);
    out[n] = n === 'hue' ? ((v % 360) + 360) % 360 : clamp(v, min, max);
  }
  return out;
}

export function crossover(a: Genome, b: Genome, h: RngHolder): Genome {
  const out = { ...a };
  for (const n of GENE_NAMES) if (chance(h, 0.5)) out[n] = b[n];
  return out;
}

/** 0 = identical; about 1 = very different. */
export function genomeDistance(a: Genome, b: Genome): number {
  let sum = 0;
  for (const n of GENE_NAMES) {
    const [min, max] = GENE_RANGES[n];
    const diff = Math.abs(a[n] - b[n]);
    // Hue is a circle: the furthest two hues can be is half a turn.
    sum += DISTANCE_WEIGHTS[n] * (n === 'hue' ? Math.min(diff, 360 - diff) / 180 : diff / (max - min));
  }
  return sum / TOTAL_WEIGHT;
}
