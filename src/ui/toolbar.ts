import { TERRAIN, type Settings, type TerrainKind } from '../core/types';
import type { Controller, Tool } from './controller';
import { button, h, setText, slider } from './dom';
import { toolInfo } from './helpers';

const SWATCH: Record<TerrainKind, string> = {
  grass: '#8fce5a', forest: '#3f8f4f', desert: '#eccb76', tundra: '#dcebf2', swamp: '#7d8a4a', water: '#4fa8e0', rock: '#8b8791', patch: '#2f8a5c',
};

const TOOLS: Tool[] = [
  { type: 'inspect' }, { type: 'spawn' }, { type: 'brute' }, { type: 'darts' }, { type: 'titan' }, { type: 'builders' }, { type: 'blocks' }, { type: 'magpies' }, { type: 'guards' }, { type: 'slab' }, { type: 'cabbage' }, { type: 'fertiliser' },
  { type: 'food', meat: false, toxic: false }, { type: 'food', meat: false, toxic: true },
  { type: 'food', meat: true, toxic: false }, { type: 'food', meat: true, toxic: true },
  { type: 'smite' }, { type: 'meteor' },
];

type NumericSetting = Exclude<keyof Settings, 'randomEvents'>;

export const toolKey = (t: Tool): string =>
  t.type === 'food' ? `food:${t.meat}:${t.toxic}` : t.type === 'paint' ? `paint:${t.terrain}` : t.type;

export function toolbar(c: Controller) {
  const toolButtons = TOOLS.map((tool) => {
    const info = toolInfo(tool);
    const el = button('', () => c.setTool(tool), 'tool', info.hint);
    el.append(h('span', {}, info.icon), info.label);
    return { tool, el };
  });
  const paints = TERRAIN.map((terrain) => {
    const tool: Tool = { type: 'paint', terrain };
    const el = button('', () => c.setTool(tool), 'swatch', toolInfo(tool).label);
    el.style.background = SWATCH[terrain];
    el.setAttribute('aria-label', toolInfo(tool).label);
    return { tool, el };
  });
  const brush = slider({
    label: 'Brush size', min: 10, max: 300, step: 5,
    format: (v) => String(Math.round(v)), onCommit: (v) => c.setBrushRadius(v),
  });
  const rule = (label: string, key: NumericSetting, min: number, max: number, step: number, format: (v: number) => string) => ({
    key,
    ...slider({ label, min, max, step, format, onCommit: (value) => c.send({ type: 'setting', key, value }) }),
  });
  const times = (v: number) => `${v.toFixed(1)}×`;
  const rules = [
    rule('Mutation', 'mutationRate', 0, 5, 0.1, times),
    rule('Plant growth', 'plantGrowth', 0, 3, 0.1, times),
    rule('Temperature', 'temperature', -1, 1, 0.05, (v) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2))),
    rule('Metabolism', 'metabolism', 0.3, 3, 0.1, times),
    rule('Creature limit', 'maxCreatures', 50, 1500, 50, (v) => String(v)),
  ];
  const events = h('input', { type: 'checkbox' });
  events.addEventListener('change', () => c.send({ type: 'setting', key: 'randomEvents', value: events.checked }));

  const el = h('nav', { class: 'toolbar' },
    h('h3', {}, 'God powers'),
    h('div', { class: 'tools' }, ...toolButtons.map((t) => t.el)),
    h('h3', {}, 'Landscaping'),
    h('div', { class: 'swatches' }, ...paints.map((p) => p.el)),
    brush.el,
    h('h3', {}, 'Laws of nature'),
    ...rules.map((r) => r.el),
    h('label', { class: 'check' }, events, 'Random nonsense'),
  );

  const nowIcon = h('span', { class: 'now-icon' });
  const nowLabel = h('b');
  const nowHint = h('span');
  const hint = h('div', { class: 'hint' }, nowIcon, h('div', {}, nowLabel, nowHint));

  return {
    el,
    hint,
    update() {
      const current = toolKey(c.tool());
      for (const t of [...toolButtons, ...paints]) t.el.classList.toggle('on', toolKey(t.tool) === current);
      const info = toolInfo(c.tool());
      setText(nowIcon, info.icon);
      setText(nowLabel, info.label);
      setText(nowHint, info.hint);
      brush.sync(c.brushRadius());
      const s = c.world().settings;
      for (const r of rules) r.sync(s[r.key]);
      events.checked = s.randomEvents;
    },
  };
}
