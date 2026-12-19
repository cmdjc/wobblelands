import './app/app.css';
import { createApp } from './app/app';
import { bindCanvas, createNotice, download } from './app/dom';
import { renderDue } from './app/loop';
import { idbStore } from './app/storage';
import { WORLD_H, WORLD_W } from './core/config';
import { createRenderer, type Renderer } from './render/renderer';
import { applyCommand } from './sim/commands';
import { deserialize, serialize } from './sim/save';
import { createWorld, stepWorld } from './sim/sim';
import { createUI } from './ui/ui';

const AUTOSAVE_MS = 20_000;

async function main(): Promise<void> {
  const root = document.getElementById('app')!;
  const notify = createNotice();
  let renderer: Renderer | null = null;
  let changed = true;

  const app = await createApp({
    createWorld, stepWorld, applyCommand, serialize, deserialize, notify, download,
    store: idbStore(),
    worldReplaced() {
      // zoom 0 clamps to "whole world fits"
      if (renderer) renderer.camera = { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0 };
      changed = true;
    },
    randomSeed: () => Math.random().toString(36).slice(2, 8),
    now: () => performance.now(),
  });
  const c = app.controller;

  root.replaceChildren();
  const ui = createUI(root, c);
  renderer = createRenderer(ui.canvas);
  const canvas = bindCanvas(ui.canvas, c, renderer, () => { changed = true; });
  new ResizeObserver(() => { changed = true; }).observe(ui.canvas);
  // Speed, selection and tool changes come from the interface.
  for (const type of ['click', 'change', 'keydown']) window.addEventListener(type, () => { changed = true; });

  let last: number | null = null;
  let drawn = 0;
  let reported = '';
  function frame(time: number): void {
    // Scheduled first so that nothing below can stop the loop.
    requestAnimationFrame(frame);
    const dt = last === null ? 0 : time - last;
    last = time;
    try {
      app.advance(dt);
      const target = app.followTarget();
      if (target) renderer!.centerOn(target.x, target.y);
      if (renderDue(c.speed(), time - drawn, changed)) {
        changed = false;
        drawn = time;
        renderer!.render(c.world(), { selectedId: c.selectedId(), showVision: c.showVision(), timeMs: time });
        canvas.drawBrush();
      }
      ui.update();
    } catch (err) {
      // While paused, a fault that repeats every frame is only reported once.
      if (c.speed() === 0 && String(err) === reported) return;
      reported = String(err);
      app.fail(err);
    }
  }
  requestAnimationFrame(frame);

  window.setInterval(() => void app.autosave(), AUTOSAVE_MS);
  window.addEventListener('pagehide', () => void app.autosave());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void app.autosave();
  });
}

main().catch((err) => {
  console.error(err);
  document.getElementById('app')!.textContent = `Wobblelands could not start: ${err instanceof Error ? err.message : err}`;
});
