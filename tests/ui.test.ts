import { describe, expect, it } from 'vitest';
import { HIDDEN } from '../src/core/config';
import { BRAIN_INPUTS, BRAIN_OUTPUTS, type Species, type StatSample } from '../src/core/types';
import {
  childrenOf, dayNumber, eventsAfter, formatCount, formatDuration, formatGene, isTypingTarget,
  keyAction, niceMax, notableSpecies, populationBands, seriesPoints, strongestWeights, toolInfo,
  lineIsDue, treeLayout, userIsAdjusting,
} from '../src/ui/helpers';

const sp = (id: number, over: Partial<Species> = {}): Species => ({
  id, name: `S${id}`, latin: `L${id}`, parentId: null, bornTick: 0, extinctTick: null,
  founder: {} as Species['founder'], count: 1, peakCount: 1, totalBorn: 1, ...over,
});
const sample = (species: Record<number, number>): StatSample => ({
  tick: 0, population: 0, plants: 0, species,
  avg: { size: 1, speed: 1, sense: 1, diet: 0, toxinResist: 0, thermal: 0, sexuality: 0 },
});

describe('formatting', () => {
  it('counts days from 1, 300 ticks each', () => {
    expect(dayNumber(0)).toBe(1);
    expect(dayNumber(299)).toBe(1);
    expect(dayNumber(300)).toBe(2);
  });
  it('describes durations in days', () => {
    expect(formatDuration(0)).toBe('newborn');
    expect(formatDuration(150)).toBe('0.5 days');
    expect(formatDuration(300)).toBe('1 day');
    expect(formatDuration(3150)).toBe('11 days');
  });
  it('shortens big counts and survives non-numbers', () => {
    expect(formatCount(7)).toBe('7');
    expect(formatCount(1234)).toBe('1.2k');
    expect(formatCount(NaN)).toBe('–');
  });
  it('formats genes with hue as degrees', () => {
    expect(formatGene('hue', 212.6)).toBe('213°');
    expect(formatGene('diet', 0.456)).toBe('0.46');
  });
});

describe('chart scaling', () => {
  it('returns nothing for no data', () => {
    expect(seriesPoints([], 100, 50, 10)).toEqual([]);
  });
  it('places a single sample at the left edge', () => {
    expect(seriesPoints([5], 100, 50, 10)).toEqual([{ x: 0, y: 25 }]);
  });
  it('spreads samples across the width with zero at the bottom', () => {
    expect(seriesPoints([0, 10, 20], 100, 50, 20)).toEqual([{ x: 0, y: 50 }, { x: 50, y: 25 }, { x: 100, y: 0 }]);
  });
  it('keeps points finite and inside the box for a zero maximum and overshoot', () => {
    expect(seriesPoints([0, 0], 100, 50, 0)).toEqual([{ x: 0, y: 50 }, { x: 100, y: 50 }]);
    expect(seriesPoints([99], 100, 50, 10)[0].y).toBe(0);
  });
  it('rounds the axis maximum up to a tidy number', () => {
    expect(niceMax(0)).toBe(10);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(130)).toBe(200);
    expect(niceMax(420)).toBe(500);
    expect(niceMax(2100)).toBe(5000);
  });
  it('bands the biggest species and lumps the rest together', () => {
    const bands = populationBands([sample({ 1: 5, 2: 1 }), sample({ 2: 2, 3: 9 })], 2);
    expect(bands).toEqual([
      { id: 3, values: [0, 9] },
      { id: 1, values: [5, 0] },
      { id: null, values: [1, 2] },
    ]);
  });
  it('has no bands without samples', () => {
    expect(populationBands([], 4)).toEqual([]);
  });
});

describe('tree layout', () => {
  it('is empty without species', () => {
    expect(treeLayout([], 100)).toEqual([]);
  });
  it('orders children under their parent and ends extinct branches at extinction', () => {
    const rows = treeLayout([
      sp(1),
      sp(2, { bornTick: 5 }),
      sp(3, { parentId: 1, bornTick: 20, extinctTick: 60 }),
      sp(4, { parentId: 3, bornTick: 40 }),
    ], 100);
    expect(rows.map((r) => [r.species.id, r.depth, r.parentRow, r.start, r.end])).toEqual([
      [1, 0, null, 0, 100],
      [3, 1, 0, 20, 60],
      [4, 2, 1, 40, 100],
      [2, 0, null, 5, 100],
    ]);
  });
  it('treats species with a missing parent as roots', () => {
    const rows = treeLayout([sp(7, { parentId: 99 })], 10);
    expect(rows).toHaveLength(1);
    expect(rows[0].parentRow).toBeNull();
  });
  it('still lists every species once when an imported save has a parent cycle', () => {
    const rows = treeLayout([sp(1, { parentId: 2 }), sp(2, { parentId: 1 })], 10);
    expect(rows.map((r) => r.species.id).sort()).toEqual([1, 2]);
  });
  it('hides short-lived dead ends but keeps ancestors of notable species', () => {
    const list = [
      sp(1, { extinctTick: 5, peakCount: 1 }),
      sp(2, { parentId: 1, peakCount: 30 }),
      sp(3, { extinctTick: 9, peakCount: 2 }),
      sp(4, { peakCount: 1 }),
    ];
    expect(notableSpecies(list, 5).map((s) => s.id)).toEqual([1, 2, 4]);
  });
});

describe('brain', () => {
  const I = BRAIN_INPUTS.length;
  const size = (I + HIDDEN + 1) * HIDDEN + (HIDDEN + 1) * BRAIN_OUTPUTS.length;
  it('decodes input, memory and output weights, strongest first, skipping bias terms', () => {
    const w = new Array<number>(size).fill(0);
    const stride = I + HIDDEN + 1;
    w[2 * stride + 3] = -4;                                   // input 3 -> hidden 2
    w[1 * stride + I + 5] = 3;                                // memory 5 -> hidden 1
    w[HIDDEN * stride + 6 * (HIDDEN + 1) + 9] = 2;            // hidden 9 -> output 6
    w[stride - 1] = 100;                                      // bias: not an edge
    expect(strongestWeights(w, 3)).toEqual([
      { layer: 'in', from: 3, to: 2, weight: -4 },
      { layer: 'memory', from: 5, to: 1, weight: 3 },
      { layer: 'out', from: 9, to: 6, weight: 2 },
    ]);
  });
  it('copes with an empty or short brain', () => {
    expect(strongestWeights([], 5)).toEqual([]);
    expect(strongestWeights([1], 5)).toHaveLength(1);
  });
});

describe('keyboard', () => {
  it('maps space, number keys and escape', () => {
    expect(keyAction(' ', 4)).toEqual({ type: 'speed', speed: 0 });
    expect(keyAction(' ', 0, 8)).toEqual({ type: 'speed', speed: 8 });
    expect(keyAction(' ', 0)).toEqual({ type: 'speed', speed: 1 });
    expect(keyAction('1', 0)).toEqual({ type: 'speed', speed: 1 });
    expect(keyAction('4', 0)).toEqual({ type: 'speed', speed: 8 });
    expect(keyAction('5', 0)).toEqual({ type: 'speed', speed: 'turbo' });
    expect(keyAction('Escape', 1)).toEqual({ type: 'deselect' });
    expect(keyAction('x', 1)).toBeNull();
  });
  it('treats text fields as typing but not sliders, checkboxes or buttons', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'number' })).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'range' })).toBe(false);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('tools, events, family', () => {
  it('names each tool and says how to use it', () => {
    expect(toolInfo({ type: 'food', meat: true, toxic: true }).label).toBe('Dodgy meat');
    expect(toolInfo({ type: 'paint', terrain: 'swamp' }).label).toBe('Paint swamp');
    for (const type of ['inspect', 'spawn', 'smite', 'meteor'] as const) {
      expect(toolInfo({ type }).hint.length).toBeGreaterThan(10);
    }
  });
  it('returns only events newer than the last one seen', () => {
    const events = [{ id: 3 }, { id: 8 }, { id: 9 }];
    expect(eventsAfter(events, 3)).toEqual([{ id: 8 }, { id: 9 }]);
    expect(eventsAfter(events, -1)).toHaveLength(3);
    expect(eventsAfter([], 5)).toEqual([]);
  });
  it('finds children in the lineage', () => {
    const a = (id: number, parents: number[]) => ({ id, name: '', speciesId: 1, parents, born: 0, died: null, cause: null });
    expect(childrenOf({ 1: a(1, []), 2: a(2, [1]), 3: a(3, [9, 1]), 4: a(4, [2]) }, 1).map((c) => c.id)).toEqual([2, 3]);
  });
});

describe('slider syncing', () => {
  it('syncs a slider nobody has touched, even right after page load', () => {
    expect(userIsAdjusting(100, null, false)).toBe(false);
  });
  it('leaves a slider alone while held or just released', () => {
    expect(userIsAdjusting(5000, null, true)).toBe(true);
    expect(userIsAdjusting(5000, 4600, false)).toBe(true);
    expect(userIsAdjusting(5000, 4000, false)).toBe(false);
  });
});

describe('ticker pacing', () => {
  it('shows the very first line at once', () => {
    expect(lineIsDue(50, null)).toBe(true);
  });
  it('holds each line long enough to read', () => {
    expect(lineIsDue(3000, 1000)).toBe(false);
    expect(lineIsDue(3600, 1000)).toBe(true);
  });
});
