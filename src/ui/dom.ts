/** Small DOM builders. All text goes through textContent / text nodes, never markup. */
import type { Form, Genome } from '../core/types';
import { drawPortrait } from '../render/portrait';
import { userIsAdjusting } from './helpers';

type Child = Node | string | null | undefined | false;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[K]> & { class?: string };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { class: cls, ...rest } = props;
  Object.assign(el, rest);
  if (cls) el.className = cls;
  el.append(...children.filter((c): c is Node | string => Boolean(c)));
  return el;
}

export const button = (label: string, onClick: () => void, cls = 'btn', title = ''): HTMLButtonElement =>
  h('button', { type: 'button', class: cls, title, onclick: onClick }, label);

/** Writes only on change so selections and hover states survive refreshes. */
export function setText(el: Node, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

let held: EventTarget | null = null;
let watching = false;
function watchPointer(): void {
  if (watching) return;
  watching = true;
  const release = () => { held = null; };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
}

export interface Slider { el: HTMLElement; sync(value: number): void }

/** A labelled range input that commits on release and is not overwritten while being used. */
export function slider(opts: {
  label: string; min: number; max: number; step: number;
  format: (v: number) => string; onCommit: (v: number) => void;
}): Slider {
  watchPointer();
  const out = h('output');
  const input = h('input', { type: 'range', min: String(opts.min), max: String(opts.max), step: String(opts.step) });
  let touched: number | null = null;
  input.addEventListener('pointerdown', () => { held = input; });
  input.addEventListener('input', () => { touched = performance.now(); setText(out, opts.format(input.valueAsNumber)); });
  input.addEventListener('change', () => { touched = performance.now(); opts.onCommit(input.valueAsNumber); });
  return {
    el: h('label', { class: 'slider' }, h('span', {}, opts.label), out, input),
    sync(value) {
      if (userIsAdjusting(performance.now(), touched, held === input)) return;
      input.value = String(value);
      setText(out, opts.format(value));
    },
  };
}

/** A canvas with a crisp backing store for its CSS size; clears it. */
export function prepareCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(width * dpr);
  const hgt = Math.round(height * dpr);
  if (canvas.width !== w || canvas.height !== hgt) {
    canvas.width = w;
    canvas.height = hgt;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx?.clearRect(0, 0, width, height);
  return ctx;
}

export function portrait(genome: Genome, size: number, form: Form = 'blob', tribe = 0): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'portrait' });
  const ctx = prepareCanvas(canvas, size, size);
  if (ctx) drawPortrait(ctx, genome, size / 2, size / 2, size, form, tribe);
  return canvas;
}

export const hueColor = (hue: number, light = 55): string => `hsl(${Number(hue) || 0} 62% ${light}%)`;
