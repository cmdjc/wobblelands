/**
 * A tiny recurrent net. Weight layout in the flat array:
 *   HIDDEN rows of [BRAIN_INPUTS.length inputs, HIDDEN previous hidden, bias], then
 *   BRAIN_OUTPUTS.length rows of [HIDDEN hidden, bias].
 */
import { HIDDEN } from '../core/config';
import { chance, clamp, randNormal, type RngHolder } from '../core/rng';
import { BRAIN_INPUTS, BRAIN_OUTPUTS } from '../core/types';

const IN = BRAIN_INPUTS.length;
const OUT = BRAIN_OUTPUTS.length;
const HIDDEN_ROW = IN + HIDDEN + 1;
const OUTPUT_ROW = HIDDEN + 1;
const OUTPUT_START = HIDDEN_ROW * HIDDEN;
const SIZE = OUTPUT_START + OUTPUT_ROW * OUT;

const INIT_SD = 0.8;
const MAX_WEIGHT = 4;
const PERTURB_CHANCE = 0.08;
const PERTURB_SD = 0.4;
const RESET_CHANCE = 0.002;

const randomWeight = (h: RngHolder) => clamp(randNormal(h) * INIT_SD, -MAX_WEIGHT, MAX_WEIGHT);

export function randomBrain(h: RngHolder): number[] {
  return Array.from({ length: SIZE }, () => randomWeight(h));
}

export function mutateBrain(w: number[], h: RngHolder, rate: number): number[] {
  return w.map((v) => {
    if (chance(h, RESET_CHANCE * rate)) return randomWeight(h);
    if (chance(h, PERTURB_CHANCE * rate)) return clamp(v + randNormal(h) * PERTURB_SD, -MAX_WEIGHT, MAX_WEIGHT);
    return v;
  });
}

/** Each neuron's incoming weights are inherited together from one parent. */
export function crossoverBrain(a: number[], b: number[], h: RngHolder): number[] {
  const out: number[] = [];
  while (out.length < SIZE) {
    const length = out.length < OUTPUT_START ? HIDDEN_ROW : OUTPUT_ROW;
    const from = chance(h, 0.5) ? a : b;
    out.push(...from.slice(out.length, out.length + length));
  }
  return out;
}

/** Pure. Returns new recurrent state and outputs in -1..1. */
export function think(w: number[], inputs: number[], hidden: number[]): { hidden: number[]; outputs: number[] } {
  const next = new Array<number>(HIDDEN);
  for (let n = 0; n < HIDDEN; n++) {
    const row = n * HIDDEN_ROW;
    let sum = w[row + IN + HIDDEN];
    for (let i = 0; i < IN; i++) sum += w[row + i] * inputs[i];
    for (let k = 0; k < HIDDEN; k++) sum += w[row + IN + k] * hidden[k];
    next[n] = Math.tanh(sum);
  }
  const outputs = new Array<number>(OUT);
  for (let o = 0; o < OUT; o++) {
    const row = OUTPUT_START + o * OUTPUT_ROW;
    let sum = w[row + HIDDEN];
    for (let k = 0; k < HIDDEN; k++) sum += w[row + k] * next[k];
    outputs[o] = Math.tanh(sum);
  }
  return { hidden: next, outputs };
}
