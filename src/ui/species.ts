import { speciesBlurb } from '../flavor/narrator';
import type { Species, World } from '../core/types';
import type { Controller } from './controller';
import { button, h, hueColor, portrait, setText } from './dom';
import { dayNumber, formatCount } from './helpers';
import { hallLine, titanHall } from './hall';

const PAGE = 24;

export function speciesPanel(c: Controller, showInspect: () => void) {
  const summary = h('p', { class: 'muted' });
  const list = h('div', { class: 'cards' });
  let limit = PAGE;
  const more = button('Show more', () => { limit += PAGE; }, 'btn');
  const hallList = h('ul', { class: 'hall' });
  const hall = h('div', { class: 'hall-of-fame', hidden: true }, h('h3', {}, 'Titan hall of fame'), hallList);
  const el = h('section', {}, h('h2', {}, 'Encyclopedia'), summary, list, more, hall);
  let hallKey = '';
  const cards = new Map<number, { el: HTMLElement; update(s: Species, w: World): void }>();

  function card(s: Species) {
    const name = h('h3');
    const badge = h('span', { class: 'badge' }, 'EXTINCT');
    const counts = h('div', { class: 'counts' });
    const blurb = h('p');
    const find = button('Meet one', () => {
      const one = c.world().creatures.find((o) => o.speciesId === s.id);
      if (!one) return;
      c.select(one.id);
      c.follow(one.id);
      showInspect();
    }, 'btn small');
    const root = h('article', { class: 'card' },
      h('div', { class: 'card-head' }, portrait(s.founder, 56, s.form), h('div', {}, name, h('i', {}, s.latin), badge)),
      counts, blurb, find);
    root.style.setProperty('--species', hueColor(s.founder.hue));
    return {
      el: root,
      update(now: Species, w: World) {
        const extinct = now.extinctTick !== null;
        setText(name, now.name);
        badge.hidden = !extinct;
        find.hidden = extinct;
        root.classList.toggle('extinct', extinct);
        setText(counts, `${formatCount(now.count)} alive · peak ${formatCount(now.peakCount)} · ${formatCount(now.totalBorn)} ever · since day ${dayNumber(now.bornTick)}`);
        setText(blurb, speciesBlurb(now, w));
      },
    };
  }

  return {
    el,
    reset() {
      cards.clear();
      list.replaceChildren();
      hallList.replaceChildren();
      hallKey = '';
      limit = PAGE;
    },
    update() {
      const w = c.world();
      const living = w.species.filter((s) => s.extinctTick === null).length;
      setText(summary, `${living} living, ${w.species.length - living} extinct.`);
      const sorted = [...w.species].sort((a, b) =>
        Number(a.extinctTick !== null) - Number(b.extinctTick !== null) || b.count - a.count || b.peakCount - a.peakCount);
      const shown = sorted.slice(0, limit);
      const ids = new Set(shown.map((s) => s.id));
      for (const [id, made] of cards) if (!ids.has(id)) { made.el.remove(); cards.delete(id); }
      shown.forEach((s, rank) => {
        let made = cards.get(s.id);
        if (!made) {
          made = card(s);
          cards.set(s.id, made);
          list.append(made.el);
        }
        // CSS order rather than moving nodes, so a click is never yanked from under the pointer.
        made.el.style.order = String(rank);
        made.update(s, w);
      });
      more.hidden = sorted.length <= limit;
      const rows = titanHall(w);
      hall.hidden = rows.length === 0;
      const lines = rows.map((r) => hallLine(r));
      const key = lines.join('\n');
      if (key !== hallKey) {
        hallKey = key;
        hallList.replaceChildren(...rows.map((r, i) => h('li', { class: r.alive ? 'alive' : 'dead' }, lines[i])));
      }
    },
  };
}
