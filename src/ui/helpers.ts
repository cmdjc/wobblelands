/** Pure helpers for the panels: formatting, chart scaling, tree layout, keys. No DOM. */
import { HIDDEN } from '../core/config';
import { BRAIN_INPUTS, type Ancestor, type GeneName, type Species, type StatSample } from '../core/types';
import { seasonName, temperatureLabel, yearProgress, type SeasonName } from '../sim/season';
import type { Speed, Tool } from './controller';

export const TICKS_PER_DAY = 300;

const SEASON_ICONS: Record<SeasonName, string> = { spring: '🌸', summer: '☀️', autumn: '🍂', winter: '❄️' };

/** What the top bar's season clock shows: icon, season, a word for the temperature and how far through the year we are. */
export function seasonReadout(tick: number, temp: number): { icon: string; name: SeasonName; label: string; progress: number } {
  const name = seasonName(tick);
  return { icon: SEASON_ICONS[name], name, label: temperatureLabel(temp), progress: yearProgress(tick) };
}

export const dayNumber = (tick: number): number => Math.floor(tick / TICKS_PER_DAY) + 1;

export function formatDuration(ticks: number): string {
  if (!(ticks >= 30)) return 'newborn';
  const days = ticks / TICKS_PER_DAY;
  const n = days < 10 ? Math.round(days * 10) / 10 : Math.round(days);
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

export function formatCount(n: number): string {
  if (!Number.isFinite(n)) return '–';
  return n < 1000 ? String(Math.round(n)) : `${(n / 1000).toFixed(1)}k`;
}

export function formatGene(gene: GeneName, value: number): string {
  if (!Number.isFinite(value)) return '–';
  return gene === 'hue' ? `${Math.round(value)}°` : value.toFixed(2);
}

/** Smallest 1/2/5 x 10^k (at least 10) that is >= v. */
export function niceMax(v: number): number {
  if (!(v > 10)) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].map((m) => m * p).find((c) => c >= v)!;
}

export function seriesPoints(values: number[], width: number, height: number, max: number): { x: number; y: number }[] {
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values.map((v, i) => {
    const f = max > 0 ? Math.min(1, Math.max(0, v / max)) : 0;
    return { x: i * step, y: height - f * height };
  });
}

/** The `keep` most numerous species over the samples, plus one `null` band for everyone else. */
export function populationBands(stats: StatSample[], keep: number): { id: number | null; values: number[] }[] {
  const totals = new Map<number, number>();
  for (const s of stats) {
    for (const [id, n] of Object.entries(s.species)) totals.set(Number(id), (totals.get(Number(id)) ?? 0) + n);
  }
  const top = [...totals].sort((a, b) => b[1] - a[1]).slice(0, keep).map(([id]) => id);
  const bands: { id: number | null; values: number[] }[] = top.map((id) => ({ id, values: stats.map((s) => s.species[id] ?? 0) }));
  if (totals.size > top.length) {
    const shown = new Set(top);
    bands.push({
      id: null,
      values: stats.map((s) => Object.entries(s.species).reduce((sum, [id, n]) => (shown.has(Number(id)) ? sum : sum + n), 0)),
    });
  }
  return bands;
}

export interface TreeRow {
  species: Species;
  depth: number;
  parentRow: number | null;
  start: number;
  end: number;
}

/** One row per species, depth first, children under parents in birth order. */
export function treeLayout(species: Species[], now: number): TreeRow[] {
  const sorted = [...species].sort((a, b) => a.bornTick - b.bornTick || a.id - b.id);
  const ids = new Set(sorted.map((s) => s.id));
  const children = new Map<number, Species[]>();
  const roots: Species[] = [];
  for (const s of sorted) {
    if (s.parentId === null || !ids.has(s.parentId) || s.parentId === s.id) roots.push(s);
    else children.set(s.parentId, [...(children.get(s.parentId) ?? []), s]);
  }
  const rows: TreeRow[] = [];
  const seen = new Set<number>();
  const walk = (root: Species) => {
    const stack: [Species, number, number | null][] = [[root, 0, null]];
    while (stack.length) {
      const [s, depth, parentRow] = stack.pop()!;
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      const row = rows.push({ species: s, depth, parentRow, start: s.bornTick, end: s.extinctTick ?? now }) - 1;
      for (const child of [...(children.get(s.id) ?? [])].reverse()) stack.push([child, depth + 1, row]);
    }
  };
  roots.forEach(walk);
  sorted.forEach(walk); // whatever is only reachable through a cycle
  return rows;
}

/** Living species, species that once reached `minPeak`, and all their ancestors. */
export function notableSpecies(species: Species[], minPeak: number): Species[] {
  const byId = new Map(species.map((s) => [s.id, s]));
  const keep = new Set<number>();
  for (const s of species) {
    if (s.extinctTick !== null && s.peakCount < minPeak) continue;
    for (let a: Species | undefined = s; a && !keep.has(a.id); a = a.parentId === null ? undefined : byId.get(a.parentId)) {
      keep.add(a.id);
    }
  }
  return species.filter((s) => keep.has(s.id));
}

export interface BrainEdge { layer: 'in' | 'memory' | 'out'; from: number; to: number; weight: number }

/**
 * Assumed layout (see plan, Task 1): for each hidden neuron its input weights, memory weights and bias;
 * then for each output its hidden weights and bias. Bias weights are not drawn.
 */
export function strongestWeights(brain: number[], count: number): BrainEdge[] {
  const inputs = BRAIN_INPUTS.length;
  const stride = inputs + HIDDEN + 1;
  const edges: BrainEdge[] = [];
  brain.forEach((weight, i) => {
    if (!weight) return;
    if (i < stride * HIDDEN) {
      const to = Math.floor(i / stride);
      const src = i % stride;
      if (src < inputs) edges.push({ layer: 'in', from: src, to, weight });
      else if (src < inputs + HIDDEN) edges.push({ layer: 'memory', from: src - inputs, to, weight });
    } else {
      const j = i - stride * HIDDEN;
      const from = j % (HIDDEN + 1);
      if (from < HIDDEN) edges.push({ layer: 'out', from, to: Math.floor(j / (HIDDEN + 1)), weight });
    }
  });
  return edges.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, count);
}

export const SPEEDS: Speed[] = [0, 1, 2, 4, 8, 'turbo'];

export type KeyAction = { type: 'speed'; speed: Speed } | { type: 'deselect' };

/** `resume` is the speed space returns to when the world is paused. */
export function keyAction(key: string, current: Speed, resume: Speed = 1): KeyAction | null {
  if (key === ' ') return { type: 'speed', speed: current === 0 ? resume : 0 };
  if (key === 'Escape') return { type: 'deselect' };
  if (/^[1-5]$/.test(key)) return { type: 'speed', speed: SPEEDS[Number(key)] };
  return null;
}

export function isTypingTarget(target: { tagName?: string; type?: string; isContentEditable?: boolean } | null): boolean {
  if (!target) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'file', 'submit'].includes(target.type ?? '');
}

export interface ToolInfo { label: string; icon: string; hint: string }

export function toolInfo(tool: Tool): ToolInfo {
  switch (tool.type) {
    case 'inspect': return { label: 'Inspect', icon: '🔍', hint: 'Click a creature to read its mind. Drag to pan, scroll to zoom.' };
    case 'food':
      if (tool.meat) {
        return tool.toxic
          ? { label: 'Dodgy meat', icon: '🤢', hint: 'Click to drop meat that has seen better days.' }
          : { label: 'Meat', icon: '🍗', hint: 'Click to drop a drumstick. Ask no questions.' };
      }
      return tool.toxic
        ? { label: 'Toxic plant', icon: '🍄', hint: 'Click to plant something regrettable.' }
        : { label: 'Plant', icon: '🌿', hint: 'Click to sprinkle fresh greens for the hungry.' };
    case 'spawn': return { label: 'Spawn', icon: '🥚', hint: 'Click the ground to hatch a brand new creature.' };
    case 'titan': return { label: 'Titan', icon: '🦣', hint: 'Click to set down a giant, gentle blob. It grazes on cabbage and stomps brutes, and only a big mob can hurt it. It can carry a fort of builders, with cannons. Two at most. Very rarely a very old, well-fed titan with a big crew becomes the Grandfather: a walking forest city with four forts.' };
    case 'slab': return { label: 'Ham', icon: '🍖', hint: 'Click to drop a giant slab of ham. A great feast for everyone, but it rots in about two days.' };
    case 'cabbage': return { label: 'Cabbage', icon: '🥬', hint: 'Click to plant a giant cabbage. It keeps growing for days, up to three times as wide, and gives more food as it does. Herbivores nibble it, and it slowly grows back.' };
    case 'fertiliser': return { label: 'Fertiliser', icon: '🧪', hint: 'Click a giant cabbage to make it grow to full size at once, with a full table of leaves. Click a full-size one again to crown it a mother cabbage (three at most).' };
    case 'brute': return { label: 'Brute', icon: '🟫', hint: 'Click to drop a boxy hunter that eats anything smaller. Only three darts can stop it.' };
    case 'darts': return { label: 'Darts', icon: '🔺', hint: 'Click to drop a pack of three tiny triangles. Together they can fell a brute.' };
    case 'builders': return { label: 'Builders', icon: '👷', hint: 'Click to drop a crew of three hard-hatted builders. They carry wood and stone to a fort, a titan carries the fort about, and they are safe inside its shelter.' };
    case 'magpies': return { label: 'Magpies', icon: '🐦', hint: 'Click to release a pair of magpies. They steal blocks from piles and from forts left on the ground, and hoard them in a nest. They never bite, and they flee from anything that eats meat.' };
    case 'guards': return { label: 'Guards', icon: '🛡️', hint: 'Click to drop two cabbage guards. They guard the nearest cabbage within a short walk and bite any blob that overgrazes it. Without a cabbage they wander off. Big cabbages hatch their own.' };
    case 'blocks': return { label: 'Blocks', icon: '🧱', hint: 'Click to drop a pile of wood and stone. Builders will carry it off to a fort.' };
    case 'smite': return { label: 'Smite', icon: '⚡', hint: 'Click a creature. It will not be around to complain.' };
    case 'meteor': return { label: 'Meteor', icon: '☄️', hint: 'Click to drop a space rock the size of your brush.' };
    case 'paint':
      return tool.terrain === 'patch'
        ? { label: 'Cabbage patch', icon: '🥬', hint: 'Click and drag to lay down cabbage patch: lush ground where plants grow faster and the weather is milder. It still reverts to grass over days if no cabbage is near, so plant some.' }
        : { label: `Paint ${tool.terrain}`, icon: '🖌️', hint: 'Click and drag to reshape the land under your brush.' };
  }
}

export function eventsAfter<T extends { id: number }>(events: T[], lastId: number): T[] {
  let i = events.length;
  while (i > 0 && events[i - 1].id > lastId) i--;
  return events.slice(i);
}

export function childrenOf(lineage: Record<number, Ancestor>, id: number): Ancestor[] {
  return Object.values(lineage).filter((a) => a.parents.includes(id));
}

/** True while a control should not be overwritten from the world. `touchedAt` is ms, null if never used. */
export function userIsAdjusting(now: number, touchedAt: number | null, held: boolean): boolean {
  return held || (touchedAt !== null && now - touchedAt < 600);
}

/** True when the ticker may replace its headline. `shownAt` is ms, null before the first line. */
export function lineIsDue(now: number, shownAt: number | null): boolean {
  return shownAt === null || now - shownAt >= 2600;
}
