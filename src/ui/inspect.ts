import { GRANDFATHER_SIZE, TITAN_MAX_SIZE, TITAN_MIN_SIZE } from '../sim/forms';
import { carriedForts, fortCapacityOf } from '../sim/crew';
import { PEST_HARM } from '../sim/grime';
import { crewRole, jobOf, teamOf } from '../sim/crews';
import { decorOf } from '../sim/decor';
import { shelterFactor } from '../sim/shelter';
import { fortBlocks, wearOf } from '../sim/forts';
import { levelOf } from '../sim/upgrades';
import { GENE_RANGES } from '../sim/genome';
import { lifespanTicks } from '../sim/lifecycle';
import { obituary } from '../flavor/narrator';
import type { Creature, Fort, GeneName, Mood, World } from '../core/types';
import { drawBrain } from './brain-view';
import type { Controller } from './controller';
import { button, h, portrait, setText, slider } from './dom';
import { childrenOf, formatDuration, formatGene } from './helpers';
import { hallLine, hallRow } from './hall';
import { recordOf } from '../sim/legacy';

const GENE_LABELS: Record<GeneName, string> = {
  size: 'Size', speed: 'Speed', sense: 'Eyesight', fov: 'Field of view', diet: 'Carnivory',
  toxinResist: 'Iron stomach', thermal: 'Likes heat', lifespan: 'Longevity', brood: 'Parental generosity',
  sexuality: 'Needs a mate', choosiness: 'Pickiness', hue: 'Colour', pattern: 'Pattern',
};
const MOODS: Record<Mood, string> = {
  idle: '😐 pottering about', eating: '😋 eating', attacking: '😠 attacking', hurt: '🤕 hurt',
  love: '😍 in love', calling: '📢 yelling', sharing: '🤝 sharing',
};
const MAX_LINKS = 12;

interface View { id: number; alive: boolean; el: HTMLElement; update(w: World, c?: Creature): void }

/** The grandfather's tally tail: its fort (blocks over capacity; an old world's several forts are listed by count) and its crew. */
export function grandfatherLine(world: World, me: Creature): string {
  const crew = world.creatures.reduce((n, o) => n + (o.rideOn === me.id ? 1 : 0), 0);
  const forts = carriedForts(world, me);
  const fort = forts.length === 0 ? 'no fort'
    : forts.length === 1 ? `fort: ${fortBlocks(forts[0])} blocks / ${fortCapacityOf(me, 1)}`
      : `${forts.length} forts: ${forts.reduce((n, f) => n + fortBlocks(f), 0)} blocks`;
  return ` · 👑 Grandfather: ${fort}, crew ${crew}`;
}

/** What a titan's fort carries, as a short tail ('' while it has none). */
function decorLine(world: World, me: Creature, fort: Fort): string {
  let crew = 0, farmers = 0;
  for (const c of world.creatures) if (c.rideOn === me.id && c.health > 0) { crew++; if (c.job === 'farm') farmers++; }
  const d = decorOf(fort, crew, fortCapacityOf(me, 1), farmers);
  return d.level === 0 ? '' : ` · 🎏 decor: ${d.banners} banners, ${d.gardens} gardens, ${d.lanterns} lanterns${d.campfire ? ', campfire' : ''}`;
}

/** The weather cover a titan's fort has up ('' while none): how well it protects the riders. */
function coverLine(fort: Fort): string {
  if (!fort.cover) return '';
  const pct = Math.round((1 - shelterFactor(fort)) * 100);
  return fort.cover === 'awning' ? ` · ⛱ awnings up (riders ${pct}% cooler)` : ` · 🏠 roofs and stoves up (riders ${pct}% warmer)`;
}

/** A fort's cannon tech as a short tail: '' while it has none. */
export function upgradeLine(forts: Fort[]): string {
  const best = (t: 'range' | 'rate' | 'armor') => Math.max(0, ...forts.map((f) => levelOf(f, t)));
  const [r, s, a] = [best('range'), best('rate'), best('armor')];
  return r + s + a === 0 ? '' : ` · 🔩 cannons: range ${r}, rate ${s}, armor ${a}`;
}

/** How dirty a titan is and who is scrubbing it ('' while it is spotless and nobody is). */
export function grimeLine(world: World, me: Creature): string {
  let cleaners = 0;
  for (const c of world.creatures) if (c.rideOn === me.id && c.job === 'clean' && c.health > 0) cleaners++;
  const grime = Math.round((me.grime ?? 0) * 100);
  if (grime < 5 && cleaners === 0 && (me.pests ?? 0) < 0.05) return '';
  const pests = (me.pests ?? 0) > PEST_HARM ? ', parasites' : '';
  return ` · 🧽 grime ${grime}%${pests}${cleaners > 0 ? `, ${cleaners} cleaner${cleaners === 1 ? '' : 's'}` : ''}`;
}

/** The crew a builder works in, or the wear on the fort a titan carries, as a short tail for the tally line. */
export function crewLine(world: World, me: Creature): string {
  if (me.form === 'titan') {
    const forts = carriedForts(world, me);
    const foe = me.goalTarget === undefined ? undefined : world.lineage[me.goalTarget]?.name;
    const duel = me.goalKind === 'rival' ? ` · ⚔ squaring up to ${foe ?? 'a rival titan'}` : me.goalKind === 'flee' ? ' · 🏃 retreating to mend' : '';
    const grime = grimeLine(world, me);
    if (forts.length === 0) return grime + duel;
    const wear = Math.max(...forts.map(wearOf));
    const decor = forts.length === 1 ? decorLine(world, me, forts[0]) + coverLine(forts[0]) : '';
    return ` · 🔧 fort wear ${Math.round(wear * 100)}%${wear > 0.8 ? ' (neglected)' : wear === 0 ? ' (kept up)' : ''}${decor}${upgradeLine(forts)}${grime}${duel}`;
  }
  if (me.form !== 'builder') return '';
  return crewTail(world, me) + quarrelTail(world, me);
}

/** What a builder is doing about the other tribe: running away, fighting or raiding. */
function quarrelTail(world: World, me: Creature): string {
  if (me.fleeUntil !== undefined && me.fleeUntil > world.tick) return ' · 🏃 running away';
  if (me.fightAt !== undefined && world.tick - me.fightAt < 6) return ' · ⚔ fighting';
  if (me.raidId !== undefined) return ' · 🏴 raiding an enemy fort';
  return '';
}

function crewTail(world: World, me: Creature): string {
  const team = teamOf(world, me);
  if (team) {
    const job = jobOf(world, me);
    return ` · 👷 ${crewRole(world, me) === 'foreman' ? 'Foreman' : 'Crew member'} of ${team.length}, ${job ? job : 'on block work'}`;
  }
  if (me.job === 'clean' && me.rideOn != null) return ' · 🧽 cleaner, scrubbing the titan';
  if (me.job === 'maintain' && me.crewId !== undefined) {
    const n = world.creatures.reduce((k, o) => k + (o.rideOn === me.rideOn && o.job === 'maintain' && o.crewId === me.crewId ? 1 : 0), 0);
    return ` · 👷 ${me.id === me.crewId ? 'Foreman' : 'Crew member'} of ${n}, maintain`;
  }
  return '';
}

export function inspectPanel(c: Controller, toast: (m: string) => void) {
  const el = h('section', { class: 'inspect' });
  let view: View | null = null;
  /** First parent of a pending god-arranged match. */
  let pairFrom: number | null = null;

  const speciesName = (w: World, id: number) => w.species.find((s) => s.id === id)?.name ?? 'mystery species';

  function familyLinks() {
    const box = h('div', { class: 'family' });
    let signature = '';
    const chip = (w: World, id: number) => {
      const name = w.lineage[id]?.name ?? w.creatures.find((o) => o.id === id)?.name;
      if (name === undefined) return h('span', { class: 'chip forgotten' }, 'forgotten');
      const dead = !w.creatures.some((o) => o.id === id);
      return button(dead ? `${name} ✝` : name, () => c.select(id), dead ? 'chip dead' : 'chip');
    };
    return {
      el: box,
      update(w: World, parents: number[], id: number) {
        const kids = childrenOf(w.lineage, id).map((a) => a.id);
        const living = new Set(w.creatures.map((o) => o.id));
        const next = [...parents, '|', ...kids].map((k) => (typeof k === 'number' && living.has(k) ? k : `${k}x`)).join(',');
        if (next === signature) return;
        signature = next;
        const row = (title: string, ids: number[], none: string) => h('div', {},
          h('b', {}, title),
          ...(ids.length ? ids.slice(-MAX_LINKS).map((i) => chip(w, i)) : [h('span', { class: 'muted' }, none)]),
          ids.length > MAX_LINKS && h('span', { class: 'muted' }, `+${ids.length - MAX_LINKS} more`));
        box.replaceChildren(row('Parents', parents, 'none, sprang from the mud'), row('Children', kids, 'none yet'));
      },
    };
  }

  function aliveView(w: World, creature: Creature): View {
    const id = creature.id;
    const face = h('div', { class: 'face' });
    let faceKey = '';
    const mood = h('div', { class: 'mood' });
    const age = h('div', { class: 'muted' });
    const meter = (label: string, cls: string) => {
      const fill = h('i');
      const value = h('em');
      return { fill, value, el: h('div', { class: `meter ${cls}` }, h('span', {}, label), h('div', {}, fill), value) };
    };
    const energy = meter('Energy', 'energy');
    const health = meter('Health', 'health');
    const tally = h('div', { class: 'tally' });

    const vision = button('👁 Vision', () => c.setShowVision(!c.showVision()), 'btn', 'Show what creatures can see');
    const follow = button('🎥 Follow', () => c.follow(c.following() === id ? null : id), 'btn', 'Camera follows this one');
    const protect = button('🛡 Protect', () => {
      const me = c.world().creatures.find((o) => o.id === id);
      if (me) c.send({ type: 'protect', creatureId: id, value: !me.protected });
    }, 'btn', 'A protected creature cannot die');
    const mate = button('💘 Choose mate', () => {
      pairFrom = pairFrom === null ? id : null;
      if (pairFrom !== null) c.setTool({ type: 'inspect' });
    }, 'btn', 'Then pick the other parent');
    const actions = h('div', { class: 'actions' },
      follow, vision, protect,
      button('🧬 Clone', () => c.send({ type: 'clone', creatureId: id }), 'btn', 'Make a copy'),
      button('🎲 Mutate', () => c.send({ type: 'mutate', creatureId: id }), 'btn', 'Scramble genes and brain a little'),
      mate,
      button('⚡ Smite', () => c.send({ type: 'smite', creatureId: id }), 'btn danger', 'Goodbye'),
    );

    const brain = h('canvas', { class: 'brain' });
    const family = familyLinks();
    const genes = (Object.keys(GENE_RANGES) as GeneName[]).map((gene) => {
      const [min, max] = GENE_RANGES[gene];
      if (gene === 'size' && creature.form === 'titan') {
        // A titan is far bigger than the size gene allows, so it gets its own, bigger slider.
        return {
          gene,
          ...slider({
            label: creature.grandfather ? 'Titan size (fixed)' : 'Titan size', min: TITAN_MIN_SIZE,
            max: creature.grandfather ? GRANDFATHER_SIZE : TITAN_MAX_SIZE, step: 0.5,
            format: (v) => v.toFixed(1),
            // A grandfather's size is not the gods' to set: the sim refuses, so do not even send it.
            onCommit: (size) => { if (!c.world().creatures.find((o) => o.id === id)?.grandfather) c.send({ type: 'resize', creatureId: id, size }); },
          }),
        };
      }
      return {
        gene,
        ...slider({
          label: GENE_LABELS[gene], min, max, step: (max - min) / 200,
          format: (v) => formatGene(gene, v),
          onCommit: (value) => c.send({ type: 'editGene', creatureId: id, gene, value }),
        }),
      };
    });

    const root = h('div', {},
      h('div', { class: 'who' }, face, h('div', {},
        h('h2', {}, creature.name),
        h('div', { class: 'species-name' }, speciesName(w, creature.speciesId)),
        mood, age)),
      energy.el, health.el, tally, actions,
      h('h3', {}, 'Brain, live'),
      h('p', { class: 'muted small' }, 'Senses → thoughts → actions. Orange excites, blue inhibits.'),
      brain,
      h('h3', {}, 'Family'), family.el,
      h('h3', {}, 'Genes (drag to tamper)'), ...genes.map((g) => g.el),
    );

    return {
      id, alive: true, el: root,
      update(world, me) {
        if (!me) return;
        const key = me.form + (me.tribe ?? 0) + JSON.stringify(me.genome);
        if (key !== faceKey) {
          faceKey = key;
          face.replaceChildren(portrait(me.genome, 76, me.form, me.tribe ?? 0));
        }
        setText(mood, MOODS[me.mood] ?? me.mood);
        setText(age, `${formatDuration(me.age)} old${me.form === 'titan' ? ` (lives about ${formatDuration(lifespanTicks(me))})` : ''} · generation ${me.generation}`);
        energy.fill.style.width = `${Math.min(100, Math.max(0, me.energy))}%`;
        setText(energy.value, String(Math.round(me.energy)));
        health.fill.style.width = `${Math.min(100, Math.max(0, me.health * 100))}%`;
        setText(health.value, `${Math.round(me.health * 100)}%`);
        const rec = me.form === 'titan' ? recordOf(world, me.id) : undefined;
        let grandfather = '';
        if (me.grandfather) {
          grandfather = grandfatherLine(world, me);
        }
        setText(tally, `🍽 ${me.meals} meals · 🐣 ${me.children} children · 🗡 ${me.kills} kills${rec ? ` · 🏰 ${rec.forts} forts carried` : ''}${grandfather}${crewLine(world, me)}${me.tribe ? ' · 🚩 Tribe: rivals' : ''}`);
        vision.classList.toggle('on', c.showVision());
        follow.classList.toggle('on', c.following() === id);
        protect.classList.toggle('on', me.protected);
        mate.classList.toggle('on', pairFrom === id);
        family.update(world, me.parents, id);
        for (const g of genes) g.sync(me.genome[g.gene]);
        drawBrain(brain, me, Math.max(240, el.clientWidth - 24));
      },
    };
  }

  function deadView(w: World, id: number): View {
    const a = w.lineage[id];
    const family = familyLinks();
    const titanRecord = recordOf(w, id);
    const root = h('div', { class: 'grave' },
      h('div', { class: 'stone' }, '🪦'),
      h('h2', {}, a ? `Here lies ${a.name}` : 'Gone and forgotten'),
      a && h('div', { class: 'species-name' }, speciesName(w, a.speciesId)),
      h('p', { class: 'obit' }, a ? obituary(a, w) : 'Too long ago for anyone to remember a thing about them.'),
      a && titanRecord && h('p', { class: 'obit' }, hallLine(hallRow(w, titanRecord))),
      a && h('p', { class: 'muted' },
        `Day ${Math.floor(a.born / 300) + 1} – day ${Math.floor((a.died ?? w.tick) / 300) + 1}${a.cause ? ` · ${a.cause}` : ''}`),
      a && family.el,
    );
    return { id, alive: false, el: root, update: (world) => { if (a) family.update(world, a.parents, id); } };
  }

  const empty = h('div', { class: 'empty' },
    h('div', { class: 'stone' }, '🔍'),
    h('h2', {}, 'Nobody selected'),
    h('p', {}, 'Pick the Inspect tool and click a creature to see its brain, its genes and its relatives.'),
  );
  const banner = h('div', { class: 'banner', hidden: true });
  const body = h('div');
  el.append(banner, body);
  body.append(empty);

  /** Runs even when the tab is hidden: completes pairings and stops following the dead. */
  function track(): void {
    const w = c.world();
    const followed = c.following();
    if (followed !== null && !w.creatures.some((o) => o.id === followed)) c.follow(null);
    if (pairFrom !== null) {
      const first = w.creatures.find((o) => o.id === pairFrom);
      const chosen = c.selectedId();
      if (!first) {
        pairFrom = null;
        toast('The would-be parent has died. The date is off.');
      } else if (chosen !== null && chosen !== pairFrom && w.creatures.some((o) => o.id === chosen)) {
        c.send({ type: 'pair', a: pairFrom, b: chosen });
        toast(`${first.name} has been introduced to someone. No pressure.`);
        pairFrom = null;
      }
    }
    banner.hidden = pairFrom === null;
    if (pairFrom !== null) {
      setText(banner, `💘 Now click the other parent on the map (${w.creatures.find((o) => o.id === pairFrom)?.name ?? ''} is waiting). Esc cancels.`);
    }
  }

  return {
    el,
    track,
    cancelPair(): boolean {
      const pending = pairFrom !== null;
      pairFrom = null;
      return pending;
    },
    reset() {
      pairFrom = null;
      view = null;
      body.replaceChildren(empty);
    },
    update() {
      const w = c.world();
      const id = c.selectedId();
      if (id === null) {
        if (view) body.replaceChildren(empty);
        view = null;
        return;
      }
      const me = w.creatures.find((o) => o.id === id);
      if (!view || view.id !== id || view.alive !== Boolean(me)) {
        view = me ? aliveView(w, me) : deadView(w, id);
        body.replaceChildren(view.el);
        el.parentElement?.scrollTo(0, 0);
      }
      view.update(w, me);
    },
  };
}
