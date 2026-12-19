/// <reference types="vite/client" />
import '../style.css';
import type { World } from '../core/types';
import type { Controller, Speed } from './controller';
import { button, h } from './dom';
import { graphsPanel } from './graphs';
import { isTypingTarget, keyAction } from './helpers';
import { inspectPanel } from './inspect';
import { speciesPanel } from './species';
import { ticker } from './ticker';
import { toolbar, toolKey } from './toolbar';
import { newWorldDialog, topbar } from './topbar';
import { treePanel } from './tree';

const REFRESH_MS = 200;
type TabName = 'Inspect' | 'Species' | 'Tree' | 'Graphs';

/** Builds the whole interface inside `root`. Mouse handling on the returned canvas belongs to the app. */
export function createUI(root: HTMLElement, c: Controller): { canvas: HTMLCanvasElement; update(): void } {
  const toastBox = h('div', { class: 'toast', hidden: true, role: 'status' });
  let toastTimer = 0;
  const toast = (message: string) => {
    toastBox.textContent = message;
    toastBox.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toastBox.hidden = true; }, 3500);
  };

  let tab: TabName = 'Inspect';
  let dirty = true;
  const showTab = (name: TabName) => {
    tab = name;
    dirty = true;
    for (const [key, t] of Object.entries(tabs)) {
      t.panel.el.hidden = key !== name;
      t.button.classList.toggle('on', key === name);
    }
    scroller.scrollTop = 0;
  };
  const showInspect = () => showTab('Inspect');

  const dialog = newWorldDialog(c, toast);
  const top = topbar(c, toast, dialog.open);
  const tools = toolbar(c);
  const inspect = inspectPanel(c, toast);
  const species = speciesPanel(c, showInspect);
  const tree = treePanel(c);
  const graphs = graphsPanel(c);
  const news = ticker(c, showInspect);

  const tabs = Object.fromEntries(
    ([['Inspect', inspect], ['Species', species], ['Tree', tree], ['Graphs', graphs]] as const).map(([name, panel]) =>
      [name, { panel, button: button(name, () => showTab(name), 'tab') }]),
  ) as Record<TabName, { panel: { el: HTMLElement; update(): void }; button: HTMLButtonElement }>;
  const scroller = h('div', { class: 'panel-body' }, ...Object.values(tabs).map((t) => t.panel.el));

  const canvas = h('canvas', { class: 'world' });
  let dismissed = false;
  const apocalypse = h('div', { class: 'apocalypse', hidden: true },
    h('div', { class: 'card' },
      h('div', { class: 'stone' }, '🪦'),
      h('h2', {}, 'Everyone is dead.'),
      h('p', {}, 'The plants are thrilled. You may hatch new creatures by hand, or start over and pretend this never happened.'),
      h('div', { class: 'row center' },
        button('✨ New world', dialog.open, 'btn primary'),
        button('Admire the silence', () => { dismissed = true; dirty = true; }))));

  root.classList.add('wobblelands');
  root.replaceChildren(
    top.el,
    tools.el,
    h('main', { class: 'stage' }, canvas, tools.hint, apocalypse, toastBox),
    h('aside', { class: 'panel' }, h('div', { class: 'tabs' }, ...Object.values(tabs).map((t) => t.button)), scroller),
    news.el,
    dialog.el,
  );
  showTab('Inspect');

  let resume: Speed = 1;
  window.addEventListener('keydown', (e) => {
    if (dialog.el.open || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target as HTMLElement | null)) return;
    const action = keyAction(e.key, c.speed(), resume);
    if (!action) return;
    e.preventDefault();
    if (action.type === 'speed') {
      if (!e.repeat) c.setSpeed(action.speed);
    } else if (!inspect.cancelPair()) {
      c.select(null);
      c.follow(null);
    }
    dirty = true;
  });
  // Stops space from also "clicking" whichever button has focus.
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ' && !dialog.el.open && !isTypingTarget(e.target as HTMLElement | null)) e.preventDefault();
  });
  // Any click or edit in the interface is reflected on the next frame, not the next throttle window.
  for (const type of ['click', 'change'] as const) root.addEventListener(type, () => { dirty = true; });

  let world: World | null = null;
  let lastTick = 0;
  let refreshed = 0;
  let state = '';
  let shownSelection: number | null = null;

  return {
    canvas,
    update() {
      const now = performance.now();
      const w = c.world();
      if (w !== world || w.tick < lastTick) {
        world = w;
        dismissed = false;
        inspect.reset();
        species.reset();
        graphs.reset();
        news.reset();
        dirty = true;
      }
      lastTick = w.tick;
      const running = c.speed();
      if (running !== 0) resume = running;
      // Picking a creature, from anywhere, opens it in the inspector.
      const selection = c.selectedId();
      if (selection !== shownSelection) {
        shownSelection = selection;
        if (selection !== null) showInspect();
      }
      // Changes made from the canvas (selection, tool...) show immediately.
      const next = `${running}|${toolKey(c.tool())}|${c.selectedId()}|${c.following()}|${c.showVision()}|${c.brushRadius()}`;
      if (next !== state) {
        state = next;
        dirty = true;
      }
      if (!dirty && now - refreshed < REFRESH_MS) return;
      dirty = false;
      refreshed = now;

      if (w.creatures.length > 0) dismissed = false;
      apocalypse.hidden = w.creatures.length > 0 || dismissed;
      inspect.track();
      top.update();
      tools.update();
      tabs[tab].panel.update();
      news.update(now);
    },
  };
}
