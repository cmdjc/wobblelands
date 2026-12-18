import type { Controller } from './controller';
import { h, hueColor, prepareCanvas } from './dom';
import { dayNumber, notableSpecies, treeLayout, type TreeRow } from './helpers';

const ROW = 22;
const TOP = 18;
const MIN_PEAK = 4;

export function treePanel(c: Controller) {
  const canvas = h('canvas', { class: 'tree' });
  const all = h('input', { type: 'checkbox' });
  const note = h('p', { class: 'muted small' });
  const el = h('section', {}, h('h2', {}, 'Tree of life'),
    h('label', { class: 'check' }, all, 'Include short-lived dead ends'), note, canvas);
  let rows: TreeRow[] = [];
  canvas.addEventListener('mousemove', (e) => {
    const s = rows[Math.floor((e.offsetY - TOP) / ROW)]?.species;
    canvas.title = s ? `${s.name} (${s.latin})\n${s.count} alive, peak ${s.peakCount}\nDay ${dayNumber(s.bornTick)}${s.extinctTick === null ? ', still going' : ` to day ${dayNumber(s.extinctTick)}`}` : '';
  });

  return {
    el,
    update() {
      const w = c.world();
      const list = all.checked ? w.species : notableSpecies(w.species, MIN_PEAK);
      rows = treeLayout(list, w.tick);
      const hidden = w.species.length - list.length;
      note.textContent = rows.length === 0 ? 'No species yet. Give it a moment.' : hidden ? `${hidden} brief experiments not shown.` : 'Thicker branches were more numerous.';
      const width = Math.max(220, el.clientWidth - 4);
      const height = TOP + Math.max(1, rows.length) * ROW;
      const ctx = prepareCanvas(canvas, width, height);
      if (!ctx) return;
      const labelW = Math.round(width * 0.45);
      const span = Math.max(1, w.tick);
      const x = (tick: number) => labelW + 6 + (Math.min(tick, span) / span) * (width - labelW - 14);
      const y = (row: number) => TOP + row * ROW + ROW / 2;
      ctx.font = '11px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#8a7b98';
      ctx.fillText('Day 1', labelW + 6, 8);
      ctx.textAlign = 'right';
      ctx.fillText(`Day ${dayNumber(w.tick)}`, width - 4, 8);
      ctx.textAlign = 'left';
      rows.forEach((row, i) => {
        const s = row.species;
        const extinct = s.extinctTick !== null;
        if (i % 2) {
          ctx.fillStyle = 'rgba(59,47,74,0.05)';
          ctx.fillRect(0, TOP + i * ROW, width, ROW);
        }
        const color = extinct ? '#b3a9bd' : hueColor(s.founder.hue, 52);
        ctx.strokeStyle = color;
        ctx.lineCap = 'round';
        if (row.parentRow !== null) {
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x(row.start), y(row.parentRow));
          ctx.lineTo(x(row.start), y(i));
          ctx.stroke();
        }
        ctx.lineWidth = Math.min(12, 2 + Math.log2(1 + s.peakCount) * 1.2);
        ctx.beginPath();
        ctx.moveTo(x(row.start), y(i));
        ctx.lineTo(Math.max(x(row.start) + 1, x(row.end)), y(i));
        ctx.stroke();
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, TOP + i * ROW, labelW, ROW);
        ctx.clip();
        ctx.fillStyle = extinct ? '#8a7b98' : '#3b2f4a';
        ctx.fillText(`${extinct ? '✝ ' : ''}${s.name}`, 4 + Math.min(row.depth, 6) * 7, y(i));
        ctx.restore();
      });
    },
  };
}
