/** Mouse tools on the map: what a press, drag, release or wheel turn means. DOM-free. */
import { WORLD_H, WORLD_W } from '../core/config';
import type { Creature, World } from '../core/types';
import type { Controller } from '../ui/controller';

export interface PointerView {
  screenToWorld(sx: number, sy: number): { x: number; y: number };
  creatureAt(world: World, wx: number, wy: number): Creature | null;
  pan(dxScreen: number, dyScreen: number): void;
  zoomAt(sx: number, sy: number, factor: number): void;
}

/** Screen pixels a press may wobble and still count as a click. */
const CLICK_SLOP = 5;
const FOOD_EVERY_MS = 100;
/** Paint dabs are spaced this fraction of the brush radius apart. */
const PAINT_SPACING = 0.5;
const MAX_DABS = 40;

interface Drag {
  id: number;
  mode: 'maybe-click' | 'pan' | 'food' | 'paint' | 'done';
  startX: number; startY: number;
  x: number; y: number;
  /** World point and time of the last food drop or paint dab. */
  at: { x: number; y: number; t: number };
}

const inWorld = (p: { x: number; y: number }) => p.x >= 0 && p.y >= 0 && p.x <= WORLD_W && p.y <= WORLD_H;

export function createPointerTools(c: Controller, view: PointerView, now: () => number) {
  let drag: Drag | null = null;

  function use(p: { x: number; y: number }): void {
    if (!inWorld(p)) return;
    const tool = c.tool();
    const { x, y } = p;
    if (tool.type === 'spawn') c.send({ type: 'spawn', x, y });
    else if (tool.type === 'slab' || tool.type === 'cabbage') c.send({ type: 'giant', x, y, giant: tool.type });
    else if (tool.type === 'fertiliser') c.send({ type: 'fertilise', x, y });
    else if (tool.type === 'titan') c.send({ type: 'spawn', x, y, form: 'titan' });
    else if (tool.type === 'brute') c.send({ type: 'spawn', x, y, form: 'brute' });
    else if (tool.type === 'builders') c.send({ type: 'spawn', x, y, form: 'builder' });
    else if (tool.type === 'magpies') c.send({ type: 'spawn', x, y, form: 'magpie' });
    else if (tool.type === 'guards') c.send({ type: 'spawn', x, y, form: 'guard' });
    else if (tool.type === 'blocks') c.send({ type: 'blocks', x, y });
    else if (tool.type === 'darts') c.send({ type: 'spawn', x, y, form: 'dart' });
    else if (tool.type === 'meteor') c.send({ type: 'meteor', x, y, radius: c.brushRadius() });
    else if (tool.type === 'food') c.send({ type: 'food', x, y, meat: tool.meat, toxic: tool.toxic });
    else if (tool.type === 'paint') c.send({ type: 'paint', x, y, radius: c.brushRadius(), terrain: tool.terrain });
    else if (tool.type === 'smite') {
      const target = view.creatureAt(c.world(), x, y);
      if (target) c.send({ type: 'smite', creatureId: target.id });
    }
  }

  return {
    /** `button` as in PointerEvent: 0 left, 1 middle, 2 right. */
    down(id: number, button: number, sx: number, sy: number): void {
      if (drag || button > 2) return;
      const p = view.screenToWorld(sx, sy);
      const type = c.tool().type;
      const mode = button !== 0 ? 'pan'
        : type === 'inspect' ? 'maybe-click'
        : type === 'food' || type === 'paint' ? type
        : 'done';
      drag = { id, mode, startX: sx, startY: sy, x: sx, y: sy, at: { ...p, t: now() } };
      if (button === 0 && type !== 'inspect') use(p);
    },

    move(id: number, sx: number, sy: number): void {
      if (!drag || drag.id !== id) return;
      if (drag.mode === 'maybe-click') {
        if (Math.hypot(sx - drag.startX, sy - drag.startY) < CLICK_SLOP) return;
        drag.mode = 'pan';
      }
      if (drag.mode === 'pan') {
        c.follow(null);
        view.pan(sx - drag.x, sy - drag.y);
      } else if (drag.mode === 'food') {
        const p = view.screenToWorld(sx, sy);
        if (now() - drag.at.t >= FOOD_EVERY_MS) {
          drag.at = { ...p, t: now() };
          use(p);
        }
      } else if (drag.mode === 'paint') {
        const p = view.screenToWorld(sx, sy);
        const from = drag.at;
        const step = c.brushRadius() * PAINT_SPACING;
        const distance = Math.hypot(p.x - from.x, p.y - from.y);
        if (distance >= step) {
          const dabs = Math.min(MAX_DABS, Math.ceil(distance / step));
          for (let i = 1; i <= dabs; i++) {
            use({ x: from.x + ((p.x - from.x) * i) / dabs, y: from.y + ((p.y - from.y) * i) / dabs });
          }
          drag.at = { ...p, t: now() };
        }
      }
      drag.x = sx;
      drag.y = sy;
    },

    up(id: number): void {
      if (!drag || drag.id !== id) return;
      if (drag.mode === 'maybe-click') {
        const p = view.screenToWorld(drag.startX, drag.startY);
        c.select(view.creatureAt(c.world(), p.x, p.y)?.id ?? null);
      }
      drag = null;
    },

    /** The browser took the pointer away: no click. */
    cancel(id: number): void {
      if (drag?.id === id) drag = null;
    },

    /** `deltaMode` as in WheelEvent: 0 pixels, 1 lines, 2 pages. */
    wheel(sx: number, sy: number, deltaY: number, deltaMode: number): void {
      const pixels = deltaY * (deltaMode === 1 ? 33 : deltaMode === 2 ? 300 : 1);
      view.zoomAt(sx, sy, Math.exp(-Math.max(-300, Math.min(300, pixels)) * 0.0015));
    },
  };
}
