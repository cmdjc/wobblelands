/** Browser-only glue: canvas listeners, the brush outline, downloads and the app's own notice. */
import type { Renderer } from '../render/renderer';
import { worldToScreen } from '../render/camera';
import type { Controller } from '../ui/controller';
import { createPointerTools } from './input';

/** `changed` is called whenever the picture should be redrawn. */
export function bindCanvas(canvas: HTMLCanvasElement, c: Controller, renderer: Renderer, changed: () => void) {
  const tools = createPointerTools(c, renderer, () => performance.now());
  let pointer: { x: number; y: number } | null = null;
  const local = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  canvas.addEventListener('pointerdown', (e) => {
    pointer = local(e);
    canvas.setPointerCapture(e.pointerId);
    tools.down(e.pointerId, e.button, pointer.x, pointer.y);
    changed();
  });
  canvas.addEventListener('pointermove', (e) => {
    pointer = local(e);
    tools.move(e.pointerId, pointer.x, pointer.y);
    changed();
  });
  canvas.addEventListener('pointerup', (e) => { tools.up(e.pointerId); changed(); });
  canvas.addEventListener('pointercancel', (e) => tools.cancel(e.pointerId));
  canvas.addEventListener('lostpointercapture', (e) => tools.cancel(e.pointerId));
  canvas.addEventListener('pointerleave', () => { pointer = null; changed(); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // Stops the middle button from starting the browser's autoscroll.
  canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    tools.wheel(p.x, p.y, e.deltaY, e.deltaMode);
    changed();
  }, { passive: false });

  return {
    /** Outline of what an area tool would hit. Draw after the world. */
    drawBrush(): void {
      const tool = c.tool().type;
      const ctx = canvas.getContext('2d');
      if (!ctx || !pointer || (tool !== 'meteor' && tool !== 'paint')) return;
      const view = { w: canvas.clientWidth, h: canvas.clientHeight };
      const p = renderer.screenToWorld(pointer.x, pointer.y);
      const at = worldToScreen(renderer.camera, view, p.x, p.y);
      const dpr = window.devicePixelRatio || 1;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      ctx.arc(at.x, at.y, c.brushRadius() * renderer.camera.zoom, 0, Math.PI * 2);
      for (const [color, width] of [['#2a2622', 4], ['#ffffff', 2]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
      ctx.restore();
    },
  };
}

export function download(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A message that stays until dismissed; the newest replaces the last. */
export function createNotice(): (message: string) => void {
  const text = document.createElement('span');
  const close = document.createElement('button');
  close.className = 'btn';
  close.textContent = 'OK';
  const box = document.createElement('div');
  box.className = 'notice';
  box.setAttribute('role', 'alert');
  box.hidden = true;
  box.append(text, close);
  close.addEventListener('click', () => { box.hidden = true; });
  return (message) => {
    text.textContent = message;
    if (!box.isConnected) document.body.append(box);
    box.hidden = false;
  };
}
