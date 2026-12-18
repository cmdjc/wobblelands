import type { RngHolder } from '../core/rng';
export function randomBrain(_h: RngHolder): number[] { throw new Error('not implemented'); }
export function mutateBrain(_w: number[], _h: RngHolder, _rate: number): number[] { throw new Error('not implemented'); }
export function crossoverBrain(_a: number[], _b: number[], _h: RngHolder): number[] { throw new Error('not implemented'); }
/** Pure. Returns new recurrent state and outputs in -1..1. */
export function think(_w: number[], _inputs: number[], _hidden: number[]): { hidden: number[]; outputs: number[] } { throw new Error('not implemented'); }
