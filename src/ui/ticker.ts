import { narrate } from '../flavor/narrator';
import type { Controller } from './controller';
import { button, h } from './dom';
import { dayNumber, eventsAfter, lineIsDue } from './helpers';

const QUEUE = 4;
const LOG = 80;

interface Line { text: string; tick: number; actorId?: number }

export function ticker(c: Controller, showInspect: () => void) {
  const shown = h('div', { class: 'lines' });
  const log = h('div', { class: 'log', hidden: true });
  const el = h('footer', { class: 'ticker' },
    h('span', { class: 'mic' }, '🎙️'), shown,
    button('📜 Log', () => { log.hidden = !log.hidden; }, 'btn', 'Everything the narrator has said'),
    log);
  let lastId = -1;
  let shownAt: number | null = null;
  let queue: Line[] = [];

  const line = (l: Line) => {
    const day = h('small', {}, `Day ${dayNumber(l.tick)}`);
    if (l.actorId === undefined) return h('p', {}, day, l.text);
    const id = l.actorId;
    const link = button('', () => { c.select(id); showInspect(); }, 'line-link', 'Show who this is about');
    link.append(day, l.text);
    return h('p', {}, link);
  };

  const idle = () => h('p', { class: 'muted' }, 'The narrator clears their throat and waits for something to happen.');
  shown.append(idle());

  return {
    el,
    reset() {
      lastId = -1;
      shownAt = null;
      queue = [];
      shown.replaceChildren(idle());
      log.replaceChildren();
    },
    update(now: number) {
      const w = c.world();
      const fresh = eventsAfter(w.events, lastId);
      if (fresh.length) lastId = fresh[fresh.length - 1].id;
      for (const event of fresh) {
        const text = narrate(event, w);
        if (!text) continue;
        const l = { text, tick: event.tick, actorId: event.actorId };
        log.prepend(line(l));
        queue.push(l);
      }
      while (log.childElementCount > LOG) log.lastElementChild!.remove();
      // At turbo speed lines arrive faster than anyone can read: keep only the newest few.
      if (queue.length > QUEUE) queue = queue.slice(-QUEUE);
      if (queue.length && lineIsDue(now, shownAt)) {
        shownAt = now;
        shown.querySelector('.muted')?.remove();
        shown.prepend(line(queue.shift()!));
        while (shown.childElementCount > 2) shown.lastElementChild!.remove();
      }
    },
  };
}
