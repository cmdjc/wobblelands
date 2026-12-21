import { DEFAULT_SETTINGS, type Settings } from '../core/types';
import type { Controller } from './controller';
import { button, h, setText } from './dom';
import { climateShift, YEAR_TICKS } from '../sim/season';
import { dayNumber, formatCount, seasonReadout, SPEEDS } from './helpers';

const SYLLABLES = ['blo', 'wob', 'snu', 'gri', 'mo', 'pip', 'zu', 'fen', 'tato', 'quib', 'nork', 'lump'];
const randomSeed = (): string =>
  Array.from({ length: 3 }, () => SYLLABLES[Math.floor(Math.random() * SYLLABLES.length)]).join('') +
  '-' + Math.floor(Math.random() * 1000);

export function newWorldDialog(c: Controller, toast: (m: string) => void) {
  const seed = h('input', { type: 'text', spellcheck: false });
  const field = (label: string, key: keyof Settings, min: number, max: number, step: number) => {
    const input = h('input', { type: 'number', min: String(min), max: String(max), step: String(step) });
    return { key, input, min, max, el: h('label', {}, h('span', {}, label), input) };
  };
  const fields = [
    field('Starting creatures', 'initialCreatures', 1, 700, 1),
    field('Creature limit', 'maxCreatures', 50, 1500, 50),
    field('Mutation rate', 'mutationRate', 0, 5, 0.1),
    field('Plant growth', 'plantGrowth', 0, 3, 0.1),
    field('Temperature (-1 to 1)', 'temperature', -1, 1, 0.1),
    field('Metabolism', 'metabolism', 0.3, 3, 0.1),
  ];
  const events = h('input', { type: 'checkbox' });
  const form = h('form', { method: 'dialog' },
    h('h2', {}, 'Let there be... again'),
    h('p', { class: 'muted' }, 'The current world will be replaced. Export it first if you are attached to anyone.'),
    h('label', {}, h('span', {}, 'Seed'), h('div', { class: 'row' }, seed, button('🎲', () => { seed.value = randomSeed(); }, 'btn', 'Random seed'))),
    ...fields.map((f) => f.el),
    h('label', { class: 'check' }, events, 'Absurd random events (meteors, geese, soup)'),
    h('div', { class: 'row end' },
      button('Never mind', () => el.close()),
      h('button', { type: 'submit', class: 'btn primary' }, 'Create world')),
  );
  const el = h('dialog', { class: 'modal' }, form);
  form.addEventListener('submit', () => {
    const settings: Partial<Settings> = { randomEvents: events.checked };
    for (const f of fields) {
      const v = f.input.valueAsNumber;
      if (Number.isFinite(v)) (settings[f.key] as number) = Math.min(f.max, Math.max(f.min, v));
    }
    c.newWorld(seed.value.trim() || randomSeed(), settings);
    toast('A new world wobbles into being.');
  });
  return {
    el,
    open() {
      seed.value = randomSeed();
      for (const f of fields) f.input.value = String(DEFAULT_SETTINGS[f.key]);
      events.checked = DEFAULT_SETTINGS.randomEvents;
      el.showModal();
    },
  };
}

export function topbar(c: Controller, toast: (m: string) => void, openNewWorld: () => void) {
  const speeds = SPEEDS.map((speed) => {
    const label = speed === 0 ? '⏸' : speed === 'turbo' ? '🚀' : `${speed}×`;
    const title = speed === 0 ? 'Pause (space)' : `${speed === 'turbo' ? 'Turbo' : `${speed}x speed`} (key ${SPEEDS.indexOf(speed)})`;
    return { speed, el: button(label, () => c.setSpeed(speed), 'btn speed', title) };
  });
  const stat = (icon: string, caption: string) => {
    const value = h('b');
    return { value, el: h('div', { class: 'stat' }, h('span', {}, icon), h('div', {}, value, h('small', {}, caption))) };
  };
  const pop = stat('🐾', 'alive');
  const day = stat('🌞', 'day');
  // The season clock: icon, season and a word for the temperature, with a thin bar for the year.
  const seasonIcon = h('span'), seasonValue = h('b'), seasonBar = h('i');
  const season = h('div', { class: 'stat season' }, seasonIcon, h('div', {}, seasonValue, h('small', {}, h('span', { class: 'year' }, seasonBar))));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    try {
      c.importWorld(await chosen.text());
      toast('World imported.');
    } catch (err) {
      toast(`That file would not import: ${err instanceof Error ? err.message : String(err)}`);
    }
    file.value = '';
  });
  const save = async () => {
    try {
      await c.save();
      toast('Saved. They will be waiting.');
    } catch (err) {
      toast(`Saving failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const copySeed = async () => {
    const seed = c.world().seed;
    try {
      await navigator.clipboard.writeText(seed);
      toast(`Seed copied: ${seed}`);
    } catch {
      toast(`Seed: ${seed}`);
    }
  };
  const el = h('header', { class: 'topbar' },
    h('h1', {}, 'Wobblelands'),
    h('div', { class: 'speeds' }, ...speeds.map((s) => s.el)),
    pop.el, day.el, season,
    h('div', { class: 'spacer' }),
    button('✨ New', openNewWorld, 'btn primary', 'New world'),
    button('💾', save, 'btn', 'Save'),
    button('📤', () => c.exportWorld(), 'btn', 'Export to a file'),
    button('📥', () => file.click(), 'btn', 'Import from a file'),
    button('🌱', copySeed, 'btn', 'Copy seed'),
    file,
  );
  return {
    el,
    update() {
      const w = c.world();
      for (const s of speeds) s.el.classList.toggle('on', s.speed === c.speed());
      setText(pop.value, formatCount(w.creatures.length));
      setText(day.value, String(dayNumber(w.tick)));
      day.el.title = `Tick ${w.tick} · seed ${w.seed}`;
      // The world-wide temperature: the global setting plus the season (regional climate averages out over the map).
      const s = seasonReadout(w.tick, Math.max(-1, Math.min(1, climateShift(w))));
      setText(seasonIcon, s.icon);
      setText(seasonValue, `${s.name} · ${s.label}`);
      const width = `${(s.progress * 100).toFixed(1)}%`;
      if (seasonBar.style.width !== width) seasonBar.style.width = width;
      season.title = `Year ${Math.floor(w.tick / YEAR_TICKS) + 1}, ${Math.round(s.progress * 100)}% through. Seasons swing the whole world's temperature.`;
    },
  };
}
