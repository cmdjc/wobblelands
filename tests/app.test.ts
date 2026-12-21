import { describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from '../src/app/app';
import { createPointerTools } from '../src/app/input';
import { advanceTicks, renderDue } from '../src/app/loop';
import type { Store } from '../src/app/storage';
import type { Command, World } from '../src/core/types';
import { createWorld, stepWorld } from '../src/sim/sim';

/** A clock that only moves when a step "takes time". */
function rig(msPerTick = 0) {
  let t = 0;
  let steps = 0;
  return { now: () => t, step: () => { steps++; t += msPerTick; }, steps: () => steps };
}

function run(speed: Parameters<typeof advanceTicks>[0]['speed'], frames: number, dtMs: number, msPerTick = 0) {
  const r = rig(msPerTick);
  let carry = 0;
  for (let i = 0; i < frames; i++) carry = advanceTicks({ speed, dtMs, carry, budgetMs: 25, ...r }).carry;
  return r.steps();
}

describe('loop', () => {
  it('runs 30 ticks per second at 1x and multiples above', () => {
    expect(run(1, 50, 20)).toBe(30);
    expect(run(1, 144, 1000 / 144)).toBe(30);
    expect(run(2, 50, 20)).toBe(60);
    expect(run(8, 50, 20)).toBe(240);
  });
  it('does nothing while paused', () => {
    expect(run(0, 50, 20)).toBe(0);
  });
  it('caps catch-up after a long gap (hidden tab)', () => {
    expect(run(8, 1, 3_600_000)).toBe(24); // 100 ms worth
  });
  it('stops at the time budget and drops the backlog instead of spiralling', () => {
    const r = rig(10);
    const out = advanceTicks({ speed: 8, dtMs: 100, carry: 0, budgetMs: 25, ...r });
    expect(out).toEqual({ ticks: 3, carry: 0 });
  });
  it('turbo fills the budget, and always makes some progress', () => {
    expect(run('turbo', 1, 16, 5)).toBe(5);
    expect(run('turbo', 1, 16, 500)).toBe(1);
  });
  it('renders every frame, except a few times a second in turbo unless something changed', () => {
    expect(renderDue(1, 16, false)).toBe(true);
    expect(renderDue(0, 16, false)).toBe(true);
    expect(renderDue('turbo', 16, false)).toBe(false);
    expect(renderDue('turbo', 16, true)).toBe(true);
    expect(renderDue('turbo', 300, false)).toBe(true);
  });
});

function memoryStore(initial: string | null = null) {
  const store: Store & { data: string | null; writes: number; failRead: boolean; failWrite: boolean } = {
    data: initial, writes: 0, failRead: false, failWrite: false,
    async read() { if (store.failRead) throw new Error('no storage'); return store.data; },
    async write(text) { if (store.failWrite) throw new Error('quota'); store.writes++; store.data = text; },
  };
  return store;
}

async function makeApp(store = memoryStore(), over: Partial<AppDeps> = {}) {
  const log = { notices: [] as string[], applied: [] as Command[], downloads: [] as [string, string][], replaced: 0 };
  const app = await createApp({
    createWorld: (seed, settings) => createWorld(seed, { initialCreatures: 3, ...settings }),
    stepWorld,
    applyCommand: (_w, c) => { log.applied.push(c); },
    serialize: (w) => `save:${w.seed}`,
    deserialize: (json) => {
      if (!json.startsWith('save:')) throw new Error('not a Wobblelands save');
      return createWorld(json.slice(5), { initialCreatures: 3 });
    },
    store,
    notify: (m) => { log.notices.push(m); },
    download: (name, text) => { log.downloads.push([name, text]); },
    worldReplaced: () => { log.replaced++; },
    randomSeed: () => 'fresh-seed',
    now: () => 0,
    ...over,
  });
  return { app, c: app.controller, store, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('restore and saving', () => {
  it('starts a fresh random world when there is no save, quietly', async () => {
    const { c, log } = await makeApp();
    expect(c.world().seed).toBe('fresh-seed');
    expect(log.notices).toEqual([]);
  });
  it('restores the save', async () => {
    const { c } = await makeApp(memoryStore('save:old'));
    expect(c.world().seed).toBe('old');
  });
  it('leaves an unreadable save alone until a new world is started', async () => {
    const { app, c, store, log } = await makeApp(memoryStore('garbage'));
    expect(c.world().seed).toBe('fresh-seed');
    expect(log.notices[0]).toContain('not a Wobblelands save');
    await app.autosave();
    await expect(c.save()).rejects.toThrow(/left alone/);
    expect(store.data).toBe('garbage');
    c.newWorld('next', {});
    await settle();
    expect(store.data).toBe('save:next');
  });
  it('says so when storage is unavailable', async () => {
    const store = memoryStore();
    store.failRead = true;
    const { app, c, log } = await makeApp(store);
    expect(c.world().seed).toBe('fresh-seed');
    expect(log.notices[0]).toContain('no storage');
    await app.autosave();
    expect(store.writes).toBe(0);
  });
  it('reports a failing autosave once, not every 20 seconds', async () => {
    const { app, store, log } = await makeApp();
    store.failWrite = true;
    await app.autosave();
    await app.autosave();
    expect(log.notices).toHaveLength(1);
  });
  it('manual save rejects with the reason', async () => {
    const { c, store } = await makeApp();
    store.failWrite = true;
    await expect(c.save()).rejects.toThrow('quota');
  });
  it('exports a named JSON file', async () => {
    const { c, log } = await makeApp();
    c.exportWorld();
    expect(log.downloads).toEqual([['wobblelands-fresh-seed-day1.json', 'save:fresh-seed']]);
  });
  it('a bad import throws and keeps the current world', async () => {
    const { c, log } = await makeApp();
    const before = c.world();
    expect(() => c.importWorld('nope')).toThrow('not a Wobblelands save');
    expect(c.world()).toBe(before);
    expect(log.replaced).toBe(0);
  });
  it('import and new world give a new object and clear selection and follow', async () => {
    const { c, log } = await makeApp();
    for (const replace of [() => c.importWorld('save:in'), () => c.newWorld('new', {})]) {
      const before = c.world();
      c.select(before.creatures[0].id);
      c.follow(before.creatures[0].id);
      replace();
      expect(c.world()).not.toBe(before);
      expect(c.selectedId()).toBeNull();
      expect(c.following()).toBeNull();
    }
    expect(log.replaced).toBe(2);
  });
});

describe('commands and errors', () => {
  it('applies commands immediately, even while paused', async () => {
    const { c, log } = await makeApp();
    c.setSpeed(0);
    c.send({ type: 'smite', creatureId: 1 });
    expect(log.applied).toEqual([{ type: 'smite', creatureId: 1 }]);
  });
  it('shows a command failure instead of throwing into the UI', async () => {
    const { c, log } = await makeApp(memoryStore(), { applyCommand: () => { throw new Error('boom'); } });
    expect(() => c.send({ type: 'smite', creatureId: 1 })).not.toThrow();
    expect(log.notices[0]).toContain('boom');
  });
  it('advances the world at the chosen speed', async () => {
    const { app, c } = await makeApp();
    for (let i = 0; i < 10; i++) app.advance(100);
    expect(c.world().tick).toBe(30);
  });
  it('pauses and reports a step error, and does not save the broken world', async () => {
    const { app, c, store, log } = await makeApp(memoryStore('save:good'), {
      stepWorld: () => { throw new Error('kaboom'); },
    });
    app.advance(100);
    expect(c.speed()).toBe(0);
    expect(log.notices[0]).toContain('kaboom');
    await app.autosave();
    expect(store.writes).toBe(0);
  });
  it('stops following the dead but keeps them selected', async () => {
    const { app, c } = await makeApp();
    const w: World = c.world();
    const me = w.creatures[0];
    c.select(me.id);
    c.follow(me.id);
    expect(app.followTarget()).toBe(me);
    w.creatures = [];
    expect(app.followTarget()).toBeNull();
    expect(c.following()).toBeNull();
    expect(c.selectedId()).toBe(me.id);
  });
  it('clamps the brush', async () => {
    const { c } = await makeApp();
    c.setBrushRadius(9999);
    expect(c.brushRadius()).toBe(300);
    c.setBrushRadius(1);
    expect(c.brushRadius()).toBe(10);
  });
});

/** Screen coordinates equal world coordinates. */
async function pointerRig() {
  const made = await makeApp();
  const view = {
    pans: [] as [number, number][], zooms: [] as [number, number, number][],
    screenToWorld: (x: number, y: number) => ({ x, y }),
    creatureAt: (w: World, x: number, y: number) => w.creatures.find((c) => c.x === x && c.y === y) ?? null,
    pan(dx: number, dy: number) { view.pans.push([dx, dy]); },
    zoomAt(x: number, y: number, f: number) { view.zooms.push([x, y, f]); },
  };
  let t = 0;
  const tools = createPointerTools(made.c, view, () => t);
  return { ...made, view, tools, wait: (ms: number) => { t += ms; } };
}

describe('pointer tools', () => {
  it('click selects the creature under the cursor, or nobody', async () => {
    const { c, tools } = await pointerRig();
    const me = c.world().creatures[0];
    tools.down(1, 0, me.x, me.y);
    tools.up(1);
    expect(c.selectedId()).toBe(me.id);
    tools.down(1, 0, 5, 5);
    tools.up(1);
    expect(c.selectedId()).toBeNull();
  });
  it('dragging with inspect pans, stops following and does not select', async () => {
    const { c, view, tools } = await pointerRig();
    const me = c.world().creatures[0];
    c.follow(me.id);
    tools.down(1, 0, me.x, me.y);
    tools.move(1, me.x + 2, me.y);
    expect(view.pans).toEqual([]);
    tools.move(1, me.x + 20, me.y + 10);
    tools.up(1);
    expect(view.pans).toEqual([[20, 10]]);
    expect(c.following()).toBeNull();
    expect(c.selectedId()).toBeNull();
  });
  it('right and middle drag pan with any tool without using it', async () => {
    const { c, view, tools, log } = await pointerRig();
    c.setTool({ type: 'meteor' });
    for (const button of [1, 2]) {
      tools.down(1, button, 100, 100);
      tools.move(1, 130, 100);
      tools.up(1);
    }
    expect(view.pans).toEqual([[30, 0], [30, 0]]);
    expect(log.applied).toEqual([]);
  });
  it('spawn, meteor and smite act once per click', async () => {
    const { c, tools, log } = await pointerRig();
    const me = c.world().creatures[0];
    for (const [type, x, y] of [['spawn', 100, 100], ['meteor', 200, 100], ['smite', me.x, me.y], ['smite', 5, 5]] as const) {
      c.setTool({ type });
      tools.down(1, 0, x, y);
      tools.move(1, x + 50, y);
      tools.up(1);
    }
    expect(log.applied).toEqual([
      { type: 'spawn', x: 100, y: 100 },
      { type: 'meteor', x: 200, y: 100, radius: c.brushRadius() },
      { type: 'smite', creatureId: me.id },
    ]);
  });
  it('builders and blocks tools send their own commands', async () => {
    const { c, tools, log } = await pointerRig();
    c.setTool({ type: 'builders' });
    tools.down(1, 0, 300, 300);
    tools.up(1);
    c.setTool({ type: 'blocks' });
    tools.down(1, 0, 400, 300);
    tools.up(1);
    expect(log.applied).toEqual([
      { type: 'spawn', x: 300, y: 300, form: 'builder' },
      { type: 'blocks', x: 400, y: 300 },
    ]);
  });
  it('fertiliser tool sends a fertilise command on click', async () => {
    const { c, tools, log } = await pointerRig();
    c.setTool({ type: 'fertiliser' });
    tools.down(1, 0, 320, 310);
    tools.up(1);
    expect(log.applied).toEqual([{ type: 'fertilise', x: 320, y: 310 }]);
  });
  it('magpies tool sends a magpie spawn', async () => {
    const { c, tools, log } = await pointerRig();
    c.setTool({ type: 'magpies' });
    tools.down(1, 0, 300, 300);
    tools.up(1);
    expect(log.applied).toEqual([{ type: 'spawn', x: 300, y: 300, form: 'magpie' }]);
  });
  it('ignores clicks outside the world', async () => {
    const { c, tools, log } = await pointerRig();
    c.setTool({ type: 'spawn' });
    tools.down(1, 0, -50, 100);
    expect(log.applied).toEqual([]);
  });
  it('food repeats on drag, rate limited', async () => {
    const { c, tools, log, wait } = await pointerRig();
    c.setTool({ type: 'food', meat: true, toxic: false });
    tools.down(1, 0, 100, 100);
    for (let i = 0; i < 12; i++) { wait(10); tools.move(1, 101 + i, 100); }
    tools.up(1);
    tools.move(1, 500, 500);
    expect(log.applied).toHaveLength(2);
    expect(log.applied[0]).toEqual({ type: 'food', x: 100, y: 100, meat: true, toxic: false });
  });
  it('paint dabs along the stroke without gaps and not while holding still', async () => {
    const { c, tools, log } = await pointerRig();
    c.setTool({ type: 'paint', terrain: 'water' });
    c.setBrushRadius(20);
    tools.down(1, 0, 100, 100);
    tools.move(1, 101, 100);
    expect(log.applied).toHaveLength(1);
    tools.move(1, 200, 100);
    const xs = log.applied.map((a) => (a as { x: number }).x);
    expect(xs.at(-1)).toBe(200);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(20);
  });
  it('a second pointer does not hijack a drag', async () => {
    const { view, tools } = await pointerRig();
    tools.down(1, 0, 0, 0);
    tools.down(2, 0, 500, 500);
    tools.move(2, 600, 600);
    tools.up(2);
    tools.move(1, 10, 0);
    expect(view.pans).toEqual([[10, 0]]);
  });
  it('wheel zooms at the cursor, up is in', async () => {
    const { view, tools } = await pointerRig();
    tools.wheel(10, 20, -100, 0);
    tools.wheel(10, 20, 3, 1);
    expect(view.zooms[0][2]).toBeGreaterThan(1);
    expect(view.zooms[1][2]).toBeLessThan(1);
    expect(view.zooms[0].slice(0, 2)).toEqual([10, 20]);
  });
});
