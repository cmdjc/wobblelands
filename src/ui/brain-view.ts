import { HIDDEN } from '../core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, type Creature } from '../core/types';
import { prepareCanvas } from './dom';
import { strongestWeights } from './helpers';

const ROW = 15;
const EDGES = 45;

/** Orange for positive, blue for negative; fades to pale near zero. */
function activationColor(v: number): string {
  const a = Math.min(1, Math.abs(v) || 0);
  return v >= 0 ? `hsl(28 90% ${92 - 40 * a}%)` : `hsl(208 80% ${92 - 42 * a}%)`;
}

export function drawBrain(canvas: HTMLCanvasElement, creature: Creature, width: number): void {
  const height = BRAIN_INPUTS.length * ROW + 8;
  const ctx = prepareCanvas(canvas, width, height);
  if (!ctx) return;
  const inX = 78;
  const outX = width - 52;
  const midX = (inX + outX) / 2;
  const column = (count: number, spacing: number) => (i: number) => height / 2 + (i - (count - 1) / 2) * spacing;
  const inY = column(BRAIN_INPUTS.length, ROW);
  const hidY = column(HIDDEN, 27);
  const outY = column(BRAIN_OUTPUTS.length, 34);

  for (const edge of strongestWeights(creature.brain, EDGES)) {
    const source = edge.layer === 'in' ? creature.inputs[edge.from] : creature.hidden[edge.from];
    // Edges carrying a signal right now stand out.
    ctx.globalAlpha = 0.18 + 0.6 * Math.min(1, Math.abs(source ?? 0));
    ctx.strokeStyle = edge.weight >= 0 ? '#e07a1f' : '#2f7fc1';
    ctx.lineWidth = Math.min(3.5, 0.5 + Math.abs(edge.weight));
    ctx.beginPath();
    if (edge.layer === 'in') {
      ctx.moveTo(inX, inY(edge.from));
      ctx.lineTo(midX, hidY(edge.to));
    } else if (edge.layer === 'out') {
      ctx.moveTo(midX, hidY(edge.from));
      ctx.lineTo(outX, outY(edge.to));
    } else if (edge.from === edge.to) {
      ctx.arc(midX + 9, hidY(edge.from), 7, 0, Math.PI * 2);
    } else {
      ctx.moveTo(midX, hidY(edge.from));
      ctx.quadraticCurveTo(midX + 34, (hidY(edge.from) + hidY(edge.to)) / 2, midX, hidY(edge.to));
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'middle';
  ctx.font = '10px system-ui, sans-serif';

  const node = (x: number, y: number, r: number, value: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = activationColor(value);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#3b2f4a';
    ctx.stroke();
  };
  const label = (text: string, x: number, y: number, align: CanvasTextAlign) => {
    ctx.textAlign = align;
    ctx.fillStyle = '#3b2f4a';
    ctx.fillText(text, x, y);
  };
  BRAIN_INPUTS.forEach((name, i) => {
    node(inX, inY(i), 5, creature.inputs[i] ?? 0);
    label(name, inX - 9, inY(i), 'right');
  });
  for (let i = 0; i < HIDDEN; i++) node(midX, hidY(i), 7, creature.hidden[i] ?? 0);
  BRAIN_OUTPUTS.forEach((name, i) => {
    const v = creature.outputs[i] ?? 0;
    node(outX, outY(i), 7, v);
    label(name, outX + 11, outY(i), 'left');
  });
}
