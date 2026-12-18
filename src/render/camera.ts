/** Pure camera math. (x, y) is the world point at the canvas centre; zoom is CSS pixels per world unit. */
import { WORLD_H, WORLD_W } from '../core/config';
import { clamp } from '../core/rng';

export interface Camera { x: number; y: number; zoom: number }
export interface View { w: number; h: number }
export const MAX_ZOOM = 4;

/** Zoom at which the whole world just fits in the view. */
export const minZoom = (v: View): number =>
  Math.min(MAX_ZOOM, Math.max(1, v.w) / WORLD_W, Math.max(1, v.h) / WORLD_H);

function clampAxis(c: number, span: number, world: number): number {
  if (span >= world || !Number.isFinite(c)) return world / 2;
  return clamp(c, span / 2, world - span / 2);
}

export function clampCamera(c: Camera, v: View): Camera {
  const zoom = Number.isFinite(c.zoom) ? clamp(c.zoom, minZoom(v), MAX_ZOOM) : minZoom(v);
  return { x: clampAxis(c.x, v.w / zoom, WORLD_W), y: clampAxis(c.y, v.h / zoom, WORLD_H), zoom };
}

export const screenToWorld = (c: Camera, v: View, sx: number, sy: number) =>
  ({ x: c.x + (sx - v.w / 2) / c.zoom, y: c.y + (sy - v.h / 2) / c.zoom });

export const worldToScreen = (c: Camera, v: View, x: number, y: number) =>
  ({ x: (x - c.x) * c.zoom + v.w / 2, y: (y - c.y) * c.zoom + v.h / 2 });

/** Zooms by `factor` keeping the world point under (sx, sy) still (unless the world edge intervenes). */
export function zoomAtPoint(c: Camera, v: View, sx: number, sy: number, factor: number): Camera {
  const p = screenToWorld(c, v, sx, sy);
  const zoom = clamp(c.zoom * factor, minZoom(v), MAX_ZOOM);
  return clampCamera({ x: p.x - (sx - v.w / 2) / zoom, y: p.y - (sy - v.h / 2) / zoom, zoom }, v);
}

/** Drag semantics: the world follows a pointer that moved by (dx, dy) screen pixels. */
export const panBy = (c: Camera, v: View, dx: number, dy: number): Camera =>
  clampCamera({ x: c.x - dx / c.zoom, y: c.y - dy / c.zoom, zoom: c.zoom }, v);

export function visibleRect(c: Camera, v: View) {
  const hw = v.w / 2 / c.zoom, hh = v.h / 2 / c.zoom;
  return { x0: c.x - hw, y0: c.y - hh, x1: c.x + hw, y1: c.y + hh };
}
