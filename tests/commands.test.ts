import { describe, expect, it } from 'vitest';
import { METEOR_FALL, WORLD_H, WORLD_W } from '../src/core/config';
import { TERRAIN } from '../src/core/types';
import type { Command, Creature, World } from '../src/core/types';
import { applyCommand } from '../src/sim/commands';
import {
  GOD_EVENT_GAP, maybeRandomEvent, SOUP_BOOST, mutationBoost, startGoose, startMeteor, startRain, startSoup,
  updateVisitors,
} from '../src/sim/disasters';
import { addFood, MAX_PLANTS } from '../src/sim/food';
import { inherit } from '../src/sim/lifecycle';
import { deserialize, replay, serialize } from '../src/sim/save';
import { createWorld, stepWorld } from '../src/sim/sim';
import { terrainAt } from '../src/sim/terrain';

const X = 1200, Y = 800;

/** Flat grass, no food, no growth, no random events. */
function lab(n = 3): World {
  const w = createWorld('gods', { initialCreatures: n, plantGrowth: 0, randomEvents: false });
  w.terrain.cells.fill(TERRAIN.indexOf('grass'));
  w.food = [];
  for (const c of w.creatures) Object.assign(c, { x: X, y: Y });
  return w;
}
const small = () => createWorld('replay', { initialCreatures: 40 });
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) stepWorld(w); };
const gods = (w: World) => w.events.filter((e) => e.kind === 'god');
const alive = (w: World, c: Creature) => w.creatures.some((o) => o.id === c.id);
const plants = (w: World) => w.food.filter((f) => f.kind === 'plant');

describe('applyCommand', () => {
  it('places food, logs it and announces it', () => {
    const w = lab();
    w.tick = 7;
    applyCommand(w, { type: 'food', x: X, y: Y, meat: false, toxic: true });
    applyCommand(w, { type: 'food', x: X, y: Y, meat: true, toxic: false });
    expect(w.food.map((f) => f.kind)).toEqual(['plant', 'meat']);
    expect(w.food[0].toxicity).toBeGreaterThan(0.3);
    expect(w.food[1].toxicity).toBe(0);
    expect(w.commandLog).toHaveLength(2);
    expect(w.commandLog[0]).toEqual({ tick: 7, command: { type: 'food', x: X, y: Y, meat: false, toxic: true } });
    expect(gods(w).map((e) => e.detail)).toEqual(['food']);
  });

  it('announces dragged food and paint again only after a pause', () => {
    const w = lab();
    const paint: Command = { type: 'paint', x: X, y: Y, radius: 50, terrain: 'water' };
    for (let i = 0; i < 20; i++) applyCommand(w, paint);
    expect(gods(w)).toHaveLength(1);
    w.tick += GOD_EVENT_GAP;
    applyCommand(w, paint);
    expect(gods(w)).toHaveLength(2);
    expect(w.commandLog).toHaveLength(21);
  });

  it('bounds god-placed plants by MAX_PLANTS', () => {
    const w = lab();
    for (let i = 0; i < MAX_PLANTS; i++) addFood(w, 'plant', X, Y, 20, 0);
    applyCommand(w, { type: 'food', x: X, y: Y, meat: false, toxic: false });
    expect(plants(w)).toHaveLength(MAX_PLANTS);
  });

  it('paints terrain', () => {
    const w = lab();
    applyCommand(w, { type: 'paint', x: X, y: Y, radius: 60, terrain: 'water' });
    expect(terrainAt(w.terrain, X, Y)).toBe('water');
  });

  it('clamps positions and ignores nonsense', () => {
    const w = lab();
    applyCommand(w, { type: 'food', x: -50, y: 1e9, meat: true, toxic: false });
    expect(w.food[0].x).toBe(0);
    expect(w.food[0].y).toBeLessThan(WORLD_H);
    const before = serialize(w);
    const bad = [
      { type: 'food', x: NaN, y: 1, meat: false, toxic: false },
      { type: 'meteor', x: 1, y: 1, radius: Infinity },
      { type: 'paint', x: 1, y: 1, radius: 20, terrain: 'lava' },
      { type: 'setting', key: 'nonsense', value: 1 },
      { type: 'setting', key: 'mutationRate', value: true },
      { type: 'editGene', creatureId: w.creatures[0].id, gene: 'wings', value: 1 },
      { type: 'launch' },
    ] as unknown as Command[];
    for (const command of bad) applyCommand(w, command);
    expect(serialize(w)).toBe(before);
  });

  it('spawns an ancestor where asked, or a copy of fromId', () => {
    const w = lab();
    applyCommand(w, { type: 'spawn', x: 100, y: 200 });
    const a = w.creatures.at(-1)!;
    expect([a.x, a.y]).toEqual([100, 200]);
    expect(gods(w).at(-1)).toMatchObject({ detail: 'spawn', target: a.name, targetId: a.id });
    const source = w.creatures[0];
    applyCommand(w, { type: 'spawn', x: 300, y: 200, fromId: source.id });
    const b = w.creatures.at(-1)!;
    expect(b.genome).toEqual(source.genome);
    expect(b.brain).toEqual(source.brain);
    expect(b.speciesId).toBe(source.speciesId);
  });

  it('smites even a protected creature, with lightning', () => {
    const w = lab();
    const c = w.creatures[0];
    c.protected = true;
    applyCommand(w, { type: 'smite', creatureId: c.id });
    expect(alive(w, c)).toBe(false);
    expect(w.lineage[c.id].cause).toBe('smitten');
    expect(w.effects.map((e) => e.kind)).toEqual(['lightning']);
    expect(gods(w)[0]).toMatchObject({ detail: 'smite', target: c.name });
  });

  it('meteor kills and clears the area but spares the protected and the distant', () => {
    const w = lab();
    const [near, saved, far] = w.creatures;
    saved.protected = true;
    far.x = X + 500;
    addFood(w, 'plant', X + 10, Y, 20, 0);
    applyCommand(w, { type: 'meteor', x: X, y: Y, radius: 100 });
    run(w, METEOR_FALL);
    expect(alive(w, near)).toBe(false);
    expect(w.lineage[near.id].cause).toBe('meteor');
    expect(alive(w, saved)).toBe(true);
    expect(alive(w, far)).toBe(true);
    expect(plants(w)).toHaveLength(0);
    expect(w.effects[0]).toMatchObject({ kind: 'meteor', radius: 100 });
    expect(gods(w)[0]).toMatchObject({ detail: 'meteor' });
    expect(gods(w)[0].target).toBeUndefined();
  });

  it('changes settings within limits', () => {
    const w = lab();
    applyCommand(w, { type: 'setting', key: 'temperature', value: 9 });
    applyCommand(w, { type: 'setting', key: 'maxCreatures', value: 99.6 });
    applyCommand(w, { type: 'setting', key: 'randomEvents', value: true });
    expect(w.settings).toMatchObject({ temperature: 1, maxCreatures: 100, randomEvents: true });
    expect(w.initialSettings.temperature).toBe(0);
  });

  it('clones a creature, respecting the cap', () => {
    const w = lab(1);
    const [c] = w.creatures;
    applyCommand(w, { type: 'clone', creatureId: c.id });
    const copy = w.creatures[1];
    expect(copy.genome).toEqual(c.genome);
    expect(copy.brain).toEqual(c.brain);
    expect(copy.parents).toEqual([c.id]);
    expect(gods(w)[0]).toMatchObject({ detail: 'clone', target: c.name });
    w.settings.maxCreatures = 2;
    applyCommand(w, { type: 'clone', creatureId: c.id });
    applyCommand(w, { type: 'spawn', x: X, y: Y });
    applyCommand(w, { type: 'pair', a: c.id, b: copy.id });
    expect(w.creatures).toHaveLength(2);
    expect(w.commandLog).toHaveLength(1);
  });

  it('pairs two creatures however far apart', () => {
    const w = lab(2);
    const [a, b] = w.creatures;
    b.x = X + 900;
    applyCommand(w, { type: 'pair', a: a.id, b: b.id });
    expect(w.creatures).toHaveLength(3);
    expect(w.creatures[2].parents).toEqual([a.id, b.id]);
    expect(gods(w)[0]).toMatchObject({ detail: 'pair', target: a.name });
    applyCommand(w, { type: 'pair', a: a.id, b: a.id });
    expect(w.creatures).toHaveLength(3);
  });

  it('protects, edits genes within range and mutates', () => {
    const w = lab();
    const c = w.creatures[0];
    applyCommand(w, { type: 'protect', creatureId: c.id, value: true });
    expect(c.protected).toBe(true);
    applyCommand(w, { type: 'editGene', creatureId: c.id, gene: 'size', value: 99 });
    applyCommand(w, { type: 'editGene', creatureId: c.id, gene: 'hue', value: 370 });
    expect(c.genome.size).toBe(2.5);
    expect(c.genome.hue).toBe(10);
    w.settings.mutationRate = 0;
    const before = JSON.stringify([c.genome, c.brain]);
    applyCommand(w, { type: 'mutate', creatureId: c.id });
    expect(JSON.stringify([c.genome, c.brain])).not.toBe(before);
    expect(gods(w).map((e) => e.detail)).toEqual(['protect', 'editGene', 'editGene', 'mutate']);
  });

  it('ignores dead and unknown ids silently', () => {
    const w = lab();
    const [dead, other] = w.creatures;
    applyCommand(w, { type: 'smite', creatureId: dead.id });
    const before = serialize(w);
    for (const id of [dead.id, 999999]) {
      applyCommand(w, { type: 'smite', creatureId: id });
      applyCommand(w, { type: 'clone', creatureId: id });
      applyCommand(w, { type: 'mutate', creatureId: id });
      applyCommand(w, { type: 'protect', creatureId: id, value: true });
      applyCommand(w, { type: 'editGene', creatureId: id, gene: 'size', value: 1 });
      applyCommand(w, { type: 'pair', a: id, b: other.id });
      applyCommand(w, { type: 'spawn', x: 1, y: 1, fromId: id });
    }
    expect(serialize(w)).toBe(before);
  });

  it('logs a copy, not the caller object', () => {
    const w = lab();
    const command: Command = { type: 'food', x: 5, y: 5, meat: false, toxic: false };
    applyCommand(w, command);
    command.x = 900;
    expect(w.commandLog[0].command).toMatchObject({ x: 5 });
  });
});

describe('absurd events', () => {
  it('happen rarely when stepping with random events on', () => {
    const w = small();
    const kinds = new Set<string>();
    for (let i = 0; i < 200_000 && kinds.size < 4; i++) {
      w.tick++;
      maybeRandomEvent(w);
      for (const e of w.events) {
        if (['disaster', 'goose', 'soup', 'rain'].includes(e.kind)) kinds.add(e.kind);
      }
      w.effects = [];
      w.visitors.goose = null;
      w.events = [];
    }
    expect([...kinds].sort()).toEqual(['disaster', 'goose', 'rain', 'soup']);
  });

  it('stepWorld triggers them only with randomEvents on', () => {
    const happened = (randomEvents: boolean) => {
      const w = createWorld('often', { initialCreatures: 0, randomEvents });
      let seen = false;
      for (let i = 0; i < 6000 && !seen; i++) {
        stepWorld(w);
        seen = w.events.some((e) => ['disaster', 'goose', 'soup', 'rain'].includes(e.kind));
      }
      return seen;
    };
    expect(happened(true)).toBe(true);
    expect(happened(false)).toBe(false);
  });

  it('a random meteor spares the protected', () => {
    const w = lab(2);
    w.creatures[1].protected = true;
    startMeteor(w, X, Y);
    run(w, METEOR_FALL);
    expect(w.creatures.map((c) => c.protected)).toEqual([true]);
    expect(w.events.find((e) => e.kind === 'disaster')?.detail).toBe('meteor');
    expect(w.effects[0].kind).toBe('meteor');
  });

  it('the goose wanders, pecks to death, spares the protected and leaves', () => {
    const w = lab(2);
    const [victim, saved] = w.creatures;
    saved.protected = true;
    startGoose(w, X, Y);
    const goose = w.effects[0];
    for (let i = 0; i < 600; i++) updateVisitors(w);
    expect(w.lineage[victim.id].cause).toBe('goose');
    expect(alive(w, saved)).toBe(true);
    expect(saved.health).toBe(1);
    expect([goose.x, goose.y]).not.toEqual([X, Y]);
    expect(goose.x >= 0 && goose.x < WORLD_W && goose.y >= 0 && goose.y < WORLD_H).toBe(true);
    w.effects = [];
    updateVisitors(w);
    expect(w.visitors.goose).toBeNull();
  });

  it('soup boosts the mutation of those who sip it', () => {
    const w = lab(2);
    const [sipper, other] = w.creatures;
    other.x = X + 600;
    startSoup(w, X, Y);
    updateVisitors(w);
    expect(w.visitors.souped).toEqual([sipper.id]);
    expect(mutationBoost(w, [other])).toBe(1);
    expect(mutationBoost(w, [other, sipper])).toBe(SOUP_BOOST);
    const changed = (boost: number) => {
      const child = inherit({ ...w, rngState: 1 }, sipper.genome, sipper.brain, boost);
      return child.brain.filter((v, i) => v !== sipper.brain[i]).length;
    };
    expect(changed(SOUP_BOOST)).toBeGreaterThan(changed(1) * 2);
  });

  it('rain makes plants boom, up to the cap', () => {
    const w = lab();
    startRain(w, X, Y);
    for (let i = 0; i < 100; i++) updateVisitors(w);
    expect(plants(w).length).toBeGreaterThan(50);
    for (let i = 0; i < MAX_PLANTS; i++) updateVisitors(w);
    expect(plants(w)).toHaveLength(MAX_PLANTS);
  });
});

/** A bit of everything, including commands on one tick while "paused". */
function meddle(w: World): void {
  const [a, b, c] = w.creatures;
  applyCommand(w, { type: 'food', x: X, y: Y, meat: false, toxic: true });
  applyCommand(w, { type: 'spawn', x: X, y: Y });
  if (a) applyCommand(w, { type: 'clone', creatureId: a.id });
  if (b && c) applyCommand(w, { type: 'pair', a: b.id, b: c.id });
  if (b) applyCommand(w, { type: 'mutate', creatureId: b.id });
  if (c) applyCommand(w, { type: 'smite', creatureId: c.id });
  applyCommand(w, { type: 'paint', x: 500, y: 500, radius: 80, terrain: 'swamp' });
  applyCommand(w, { type: 'meteor', x: 800, y: 600, radius: 90 });
  applyCommand(w, { type: 'setting', key: 'mutationRate', value: 2.5 });
}

describe('save and replay', () => {
  it('a loaded world steps exactly like the uninterrupted one', () => {
    const w = small();
    run(w, 100);
    meddle(w);
    startGoose(w, X, Y);
    startSoup(w, X, Y);
    startRain(w, X, Y);
    run(w, 50);
    const loaded = deserialize(serialize(w));
    expect(serialize(loaded)).toBe(serialize(w));
    run(w, 300);
    run(loaded, 300);
    expect(serialize(loaded)).toBe(serialize(w));
  });

  it('replaying the command log gives the same world', () => {
    const w = small();
    meddle(w);
    run(w, 60);
    meddle(w);
    meddle(w);
    run(w, 200);
    meddle(w); // logged at the final tick
    const again = replay(w.seed, w.initialSettings, w.commandLog, w.tick);
    expect(serialize(again)).toBe(serialize(w));
  });

  it('round-trips an emptied and a long-running world', () => {
    const empty = lab(1);
    applyCommand(empty, { type: 'smite', creatureId: empty.creatures[0].id });
    run(empty, 200);
    expect(() => deserialize(serialize(empty))).not.toThrow();
    const busy = createWorld('long', { initialCreatures: 100 });
    run(busy, 1500);
    expect(() => deserialize(serialize(busy))).not.toThrow();
  });

  it('rejects garbage, foreign and wrong-version files with a readable message', () => {
    expect(() => deserialize('nonsense{')).toThrow(/not.*JSON/i);
    for (const json of ['null', '[]', '42', '{}', '{"app":"other","version":1,"world":{}}']) {
      expect(() => deserialize(json)).toThrow(/not a Wobblelands save/i);
    }
    const save = JSON.parse(serialize(lab()));
    expect(() => deserialize(JSON.stringify({ ...save, version: 99 }))).toThrow(/version 99/);
  });

  it('rejects damaged worlds', () => {
    const w = small();
    meddle(w);
    startGoose(w, X, Y);
    run(w, 200);
    const good = serialize(w);
    type Damage = (world: any) => void;
    const damage: Record<string, Damage> = {
      'missing field': (d) => delete d.creatures,
      'wrong type': (d) => { d.tick = '5'; },
      'short terrain': (d) => d.terrain.cells.pop(),
      'bad terrain index': (d) => { d.terrain.cells[0] = 99; },
      'short scent': (d) => d.scent.pop(),
      'short brain': (d) => d.creatures[0].brain.pop(),
      'short memory': (d) => d.creatures[0].hidden.pop(),
      'null gene': (d) => { d.creatures[0].genome.size = null; },
      'absurd gene': (d) => { d.creatures[0].genome.sense = 1e9; },
      'far away': (d) => { d.creatures[0].x = 1e300; },
      'infinite energy': (d) => { d.creatures[0].energy = 'x'; },
      'numeric name': (d) => { d.creatures[0].name = 7; },
      'bad food kind': (d) => { d.food[0].kind = 'rock'; },
      'species cycle': (d) => { d.species[0].parentId = d.species[0].id; },
      'no founder': (d) => delete d.species[0].founder,
      'bad lineage': (d) => { d.lineage[Object.keys(d.lineage)[0]] = null; },
      'bad event': (d) => { d.events[0].kind = 'apocalypse'; },
      'bad stats': (d) => delete d.stats[0].avg,
      'bad command': (d) => { d.commandLog[0].command = { type: 'launch' }; },
      'bad settings': (d) => { d.settings.maxCreatures = -1; },
      'bad effect': (d) => { d.effects.push({ kind: 'ufo' }); },
      'bad visitors': (d) => { d.visitors.souped = 'soup'; },
      'bad records': (d) => { d.records = null; },
    };
    for (const [name, hurt] of Object.entries(damage)) {
      const save = JSON.parse(good);
      hurt(save.world);
      expect(() => deserialize(JSON.stringify(save)), name).toThrow(/damaged/i);
    }
    expect(() => deserialize(good.replace(/"rngState":\d+/, '"rngState":1e999')), 'overflow').toThrow(/damaged/i);
  });
});
