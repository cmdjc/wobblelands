import { GENE_RANGES } from '../sim/genome';
import type { StatSample } from '../core/types';
import type { Controller } from './controller';
import { h, hueColor, prepareCanvas } from './dom';
import { dayNumber, niceMax, populationBands, seriesPoints } from './helpers';

const HEIGHT = 130;
const PAD = 30;
const TRAITS: [keyof StatSample['avg'], string, string][] = [
  ['size', 'Size', '#d9534f'], ['speed', 'Speed', '#e8912d'], ['sense', 'Eyesight', '#c9b100'],
  ['diet', 'Carnivory', '#8e44ad'], ['toxinResist', 'Iron stomach', '#3d9a50'],
  ['thermal', 'Likes heat', '#2f7fc1'], ['sexuality', 'Needs a mate', '#d6568f'],
];

interface Line { values: number[]; color: string }

function chart(title: string) {
  const canvas = h('canvas');
  const legend = h('div', { class: 'legend' });
  let legendKey = '';
  return {
    el: h('figure', {}, h('figcaption', {}, title), canvas, legend),
    draw(width: number, max: number, lines: Line[], stacked: boolean, labels: [string, string][], ticks: [string, string]) {
      const key = JSON.stringify(labels);
      if (key !== legendKey) {
        legendKey = key;
        legend.replaceChildren(...labels.map(([text, color]) => {
          const dot = h('i');
          dot.style.background = color;
          return h('span', {}, dot, text);
        }));
      }
      const ctx = prepareCanvas(canvas, width, HEIGHT);
      if (!ctx) return;
      const w = width - PAD - 4;
      const hgt = HEIGHT - 20;
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillStyle = '#8a7b98';
      ctx.strokeStyle = 'rgba(59,47,74,0.12)';
      ctx.lineWidth = 1;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const f of [0, 0.5, 1]) {
        const y = 6 + hgt * (1 - f);
        ctx.fillText(String(Math.round(max * f * 10) / 10), PAD - 4, y);
        ctx.beginPath();
        ctx.moveTo(PAD, y);
        ctx.lineTo(width - 4, y);
        ctx.stroke();
      }
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(ticks[0], PAD, HEIGHT - 2);
      ctx.textAlign = 'right';
      ctx.fillText(ticks[1], width - 4, HEIGHT - 2);
      ctx.save();
      ctx.translate(PAD, 6);
      let base: number[] = [];
      for (const line of lines) {
        const values = stacked ? line.values.map((v, i) => v + (base[i] ?? 0)) : line.values;
        const top = seriesPoints(values, w, hgt, max);
        if (top.length === 1) {
          ctx.fillStyle = line.color;
          ctx.fillRect(top[0].x, top[0].y - 2, 4, 4);
        } else if (top.length > 1) {
          ctx.beginPath();
          top.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          if (stacked) {
            const floor = seriesPoints(values.map((_, i) => base[i] ?? 0), w, hgt, max);
            for (let i = floor.length - 1; i >= 0; i--) ctx.lineTo(floor[i].x, floor[i].y);
            ctx.fillStyle = line.color;
            ctx.fill();
          } else {
            ctx.strokeStyle = line.color;
            ctx.lineWidth = 2;
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
        }
        if (stacked) base = values;
      }
      ctx.restore();
    },
  };
}

export function graphsPanel(c: Controller) {
  const species = chart('Who is winning (population by species)');
  const totals = chart('Mouths and meals');
  const traits = chart('Average traits (share of possible range)');
  const empty = h('p', { class: 'muted' }, 'No history yet. The first sample arrives shortly.');
  const el = h('section', {}, h('h2', {}, 'Graphs'), empty, species.el, totals.el, traits.el);
  let drawn = '';

  return {
    el,
    reset() { drawn = ''; },
    update() {
      const w = c.world();
      const stats = w.stats;
      const width = Math.max(220, el.clientWidth - 4);
      const key = `${stats.length}:${stats.at(-1)?.tick}:${width}`;
      empty.hidden = stats.length > 0;
      if (key === drawn) return;
      drawn = key;
      const ticks: [string, string] = stats.length
        ? [`Day ${dayNumber(stats[0].tick)}`, `Day ${dayNumber(stats[stats.length - 1].tick)}`]
        : ['', ''];
      const bands = populationBands(stats, 7).map((band) => {
        const s = w.species.find((o) => o.id === band.id);
        return { values: band.values, color: s ? hueColor(s.founder.hue, 45 + (s.id % 3) * 13) : '#c9c1d1', name: band.id === null ? 'Everyone else' : s?.name ?? '?' };
      });
      const sums = stats.map((_, i) => bands.reduce((n, b) => n + b.values[i], 0));
      species.draw(width, niceMax(Math.max(0, ...sums)), bands, true, bands.map((b) => [b.name, b.color]), ticks);

      const population = stats.map((s) => s.population);
      const plants = stats.map((s) => s.plants);
      totals.draw(width, niceMax(Math.max(0, ...population, ...plants)),
        [{ values: plants, color: '#5aa83a' }, { values: population, color: '#e0662f' }], false,
        [['Creatures', '#e0662f'], ['Plants', '#5aa83a']], ticks);

      const lines = TRAITS.map(([trait, , color]) => {
        const [min, max] = GENE_RANGES[trait];
        return { color, values: stats.map((s) => ((s.avg[trait] - min) / (max - min)) * 100) };
      });
      traits.draw(width, 100, lines, false, TRAITS.map(([, name, color]) => [name, color]), ticks);
    },
  };
}
