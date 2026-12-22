/** God powers. Commands are cleaned first, so the log only ever holds values that can be replayed. */
import { WORLD_H, WORLD_W } from '../core/config';
import { clamp } from '../core/rng';
import { FORMS, GIANTS, TERRAIN } from '../core/types';
import type { Command, Creature, GeneName, Settings, World } from '../core/types';
import { MAX_PILES } from './forts';
import { FORM_CAP, growthFactor, nearest, pinGenome, TITAN_MAX_SIZE, TITAN_MIN_SIZE } from './forms';
import { crossover, GENE_RANGES, mutateGenome } from './genome';
import { crossoverBrain, mutateBrain } from './brain';
import { GOD_EVENT_GAP, launchMeteor, mutationBoost } from './disasters';
import { emit } from './events';
import { startVines, vineMax } from './vines';
import { MAX_MOTHERS, mothersOf, promote } from './mother';
import { addFood, clearPlantsUnder, insideCabbage, addGiant, sizeOf, cabbageCap, cabbageRadius, CABBAGE_MAX_SCALE, GROW_TICKS, MAX_PLANTS, PLANT_ENERGY } from './food';
import { addAncestor, addBrute, addBuilderCrew, addCreature, addGuards, addMagpies, MAGPIE_FLOCK, BUILDER_CREW, addDartPack, addTitan, inherit, killCreature, lifespanTicks, maxEnergy, radiusOf } from './lifecycle';
import { isBlocked, paintTerrain, terrainAt } from './terrain';

type NumericSetting = Exclude<keyof Settings, 'randomEvents'>;
/** Allowed range of every numeric setting, and whether it must be whole. */
export const SETTING_RANGES: Record<NumericSetting, [min: number, max: number, whole?: true]> = {
  mutationRate: [0, 10],
  plantGrowth: [0, 10],
  temperature: [-1, 1],
  metabolism: [0.1, 10],
  initialCreatures: [0, 5000, true],
  maxCreatures: [0, 5000, true],
};

const METEOR_RADIUS = [20, 300] as const;
const BRUSH_RADIUS = [1, 300] as const;
const MEAT_ENERGY = 40;
const MAX_MEAT = 1500;
/** Mutation rate used by the 'mutate' power, whatever the world's own rate is. */
const SCRAMBLE_RATE = 4;
/** How far outside a cabbage's edge a click still counts as on it. */
const FERTILISE_SLOP = 20;
/** Guards a god drops at a time, and how far from the click a cabbage still becomes their home. */
const GUARD_DROP = 2;
const GUARD_HOME_RANGE = 200;
const LIGHTNING = { radius: 30, duration: 20 };

const has = <T extends object>(table: T, key: unknown): key is keyof T =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
const finite = (...values: unknown[]) => values.every((v) => Number.isFinite(v));
const isId = (v: unknown): v is number => Number.isInteger(v);
const inX = (x: number) => clamp(x, 0, WORLD_W - 0.001) || 0;
const inY = (y: number) => clamp(y, 0, WORLD_H - 0.001) || 0;

/** A fresh, clamped copy of a command, or null if it makes no sense. */
export function cleanCommand(input: unknown): Command | null {
  if (typeof input !== 'object' || input === null) return null;
  const c = input as Command;
  switch (c.type) {
    case 'food':
      if (!finite(c.x, c.y) || typeof c.meat !== 'boolean' || typeof c.toxic !== 'boolean') return null;
      return { type: c.type, x: inX(c.x), y: inY(c.y), meat: c.meat, toxic: c.toxic };
    case 'giant':
      if (!finite(c.x, c.y) || !GIANTS.includes(c.giant)) return null;
      return { type: c.type, x: inX(c.x), y: inY(c.y), giant: c.giant };
    case 'fertilise':
      if (!finite(c.x, c.y)) return null;
      return { type: c.type, x: inX(c.x), y: inY(c.y) };
    case 'spawn': {
      if (!finite(c.x, c.y) || (c.fromId !== undefined && !isId(c.fromId))) return null;
      if (c.form !== undefined && !FORMS.includes(c.form)) return null;
      const spawn: Command = { type: c.type, x: inX(c.x), y: inY(c.y) };
      if (c.fromId !== undefined) Object.assign(spawn, { fromId: c.fromId });
      if (c.form !== undefined && c.form !== 'blob') Object.assign(spawn, { form: c.form });
      return spawn;
    }
    case 'blocks':
      return finite(c.x, c.y) ? { type: c.type, x: inX(c.x), y: inY(c.y) } : null;
    case 'meteor':
      if (!finite(c.x, c.y, c.radius)) return null;
      return { type: c.type, x: inX(c.x), y: inY(c.y), radius: clamp(c.radius, ...METEOR_RADIUS) };
    case 'paint':
      if (!finite(c.x, c.y, c.radius) || !TERRAIN.includes(c.terrain)) return null;
      return { type: c.type, x: inX(c.x), y: inY(c.y), radius: clamp(c.radius, ...BRUSH_RADIUS), terrain: c.terrain };
    case 'setting': {
      if (c.key === 'randomEvents') {
        return typeof c.value === 'boolean' ? { type: c.type, key: c.key, value: c.value } : null;
      }
      if (!has(SETTING_RANGES, c.key) || typeof c.value !== 'number' || !finite(c.value)) return null;
      const [min, max, whole] = SETTING_RANGES[c.key];
      const value = clamp(c.value, min, max);
      return { type: c.type, key: c.key, value: (whole ? Math.round(value) : value) || 0 };
    }
    case 'smite':
    case 'clone':
    case 'mutate':
      return isId(c.creatureId) ? { type: c.type, creatureId: c.creatureId } : null;
    case 'pair':
      return isId(c.a) && isId(c.b) && c.a !== c.b ? { type: c.type, a: c.a, b: c.b } : null;
    case 'protect':
      return isId(c.creatureId) && typeof c.value === 'boolean'
        ? { type: c.type, creatureId: c.creatureId, value: c.value } : null;
    case 'resize':
      if (!isId(c.creatureId) || !finite(c.size)) return null;
      return { type: c.type, creatureId: c.creatureId, size: clamp(c.size, TITAN_MIN_SIZE, TITAN_MAX_SIZE) };
    case 'editGene': {
      if (!isId(c.creatureId) || !has(GENE_RANGES, c.gene) || !finite(c.value)) return null;
      const gene: GeneName = c.gene;
      const value = gene === 'hue' ? ((c.value % 360) + 360) % 360 : clamp(c.value, ...GENE_RANGES[gene]);
      return { type: c.type, creatureId: c.creatureId, gene, value: value || 0 };
    }
    default:
      return null;
  }
}

function announce(world: World, detail: string, target?: Creature): void {
  // Dragged tools send a command per mouse step: one line is plenty.
  const dragged = detail === 'food' || detail === 'paint';
  if (dragged && world.events.some(
    (e) => e.kind === 'god' && e.detail === detail && world.tick - e.tick < GOD_EVENT_GAP,
  )) return;
  emit(world, {
    kind: 'god', detail,
    ...(target && { target: target.name, targetId: target.id, speciesId: target.speciesId }),
  });
}

const living = (world: World, id: number) => world.creatures.find((c) => c.id === id);
const full = (world: World) => world.creatures.length >= world.settings.maxCreatures;

function dropFood(world: World, x: number, y: number, meat: boolean, toxic: boolean): void {
  const kind = meat ? 'meat' : 'plant';
  const count = world.food.reduce((n, f) => n + (f.kind === kind ? 1 : 0), 0);
  if (count >= (meat ? MAX_MEAT : MAX_PLANTS) || terrainAt(world.terrain, x, y) === 'rock') return;
  if (!meat && insideCabbage(world, x, y)) return; // no plants on a cabbage
  addFood(world, kind, x, y, meat ? MEAT_ENERGY : PLANT_ENERGY, toxic ? 0.8 : 0);
}

/** An exact copy of source, standing at (x, y). */
function copy(world: World, source: Creature, x: number, y: number, parents: Creature[]): void {
  addCreature(world, {
    x, y, parents, genome: { ...source.genome }, brain: [...source.brain], speciesId: source.speciesId,
    form: source.form,
  });
}

/** Beside c, or on top of it if that spot is rock or off the map. */
function beside(world: World, c: Creature): [number, number] {
  const x = c.x + radiusOf(c.genome) * 2 + 4;
  return isBlocked(world.terrain, x, c.y) ? [c.x, c.y] : [x, c.y];
}

/** Returns false if the command had nothing to act on. */
function perform(world: World, command: Command): boolean {
  switch (command.type) {
    case 'food':
      dropFood(world, command.x, command.y, command.meat, command.toxic);
      announce(world, command.type);
      return true;
    case 'giant': {
      if (terrainAt(world.terrain, command.x, command.y) === 'rock' || !addGiant(world, command.giant, command.x, command.y)) {
        return false;
      }
      announce(world, command.giant);
      return true;
    }
    case 'fertilise': {
      // The cabbage whose centre is nearest the click, among those whose grown circle holds it or that it just misses
      // (so in a crowded cluster the click goes to the cabbage under the cursor, not to a bigger neighbour).
      let target: World['food'][number] | null = null;
      let best = Infinity;
      for (const f of world.food) {
        if (f.giant !== 'cabbage') continue;
        const gap = Math.hypot(f.x - command.x, f.y - command.y) - cabbageRadius(f);
        const d = Math.hypot(f.x - command.x, f.y - command.y);
        if (gap <= FERTILISE_SLOP && d < best) [target, best] = [f, d];
      }
      if (!target) return false;
      // A cabbage that is already full size, fertilised again, becomes a mother if the world has room for one.
      if (target.age >= GROW_TICKS && !target.mother && mothersOf(world).length < MAX_MOTHERS) promote(world, target);
      target.age = Math.max(target.age, GROW_TICKS);
      clearPlantsUnder(world, [target]); // it just jumped in size: the plants under it go at once
      target.energy = cabbageCap(target.mother ? sizeOf(target) : CABBAGE_MAX_SCALE, target.mother);
      startVines(world, target, Math.min(2, vineMax(target) - (target.vines?.length ?? 0)));
      announce(world, command.type);
      return true;
    }
    case 'paint':
      paintTerrain(world.terrain, command.x, command.y, command.radius, command.terrain, world.baseTerrain);
      announce(world, command.type);
      return true;
    case 'setting':
      (world.settings as unknown as Record<string, number | boolean>)[command.key] = command.value;
      announce(world, command.type);
      return true;
    case 'meteor':
      announce(world, command.type);
      launchMeteor(world, command.x, command.y, command.radius);
      return true;
    case 'spawn': {
      const source = command.fromId === undefined ? undefined : living(world, command.fromId);
      if (full(world) || (command.fromId !== undefined && !source)) return false;
      if (command.form === 'titan') {
        if (full(world) || world.creatures.filter((o) => o.form === 'titan').length >= FORM_CAP.titan) return false;
        addTitan(world, command.x, command.y);
        announce(world, 'titan');
        return true;
      }
      if (command.form === 'builder') {
        if (world.creatures.length + BUILDER_CREW > world.settings.maxCreatures) return false;
        if (addBuilderCrew(world, command.x, command.y).length === 0) return false;
        announce(world, 'builders');
        return true;
      }
      if (command.form === 'magpie') {
        if (world.creatures.length + MAGPIE_FLOCK > world.settings.maxCreatures) return false;
        if (addMagpies(world, command.x, command.y).length === 0) return false;
        announce(world, 'magpies');
        return true;
      }
      if (command.form === 'guard') {
        if (world.creatures.length + GUARD_DROP > world.settings.maxCreatures) return false;
        // They live on the nearest cabbage within reach of the click; without one they soon wander off.
        const home = nearest(command as unknown as Creature, world.food.filter((f) => f.giant === 'cabbage' && f.energy > 0
          && Math.hypot(f.x - command.x, f.y - command.y) <= GUARD_HOME_RANGE));
        if (addGuards(world, command.x, command.y, GUARD_DROP, home?.id).length === 0) return false;
        announce(world, 'guards');
        return true;
      }
      if (command.form === 'brute' || command.form === 'dart') {
        const pack = command.form === 'dart';
        if (world.creatures.length + (pack ? 3 : 1) > world.settings.maxCreatures) return false;
        if (pack) addDartPack(world, command.x, command.y);
        else addBrute(world, command.x, command.y);
        announce(world, pack ? 'darts' : 'brute');
        return true;
      }
      if (source) copy(world, source, command.x, command.y, []);
      else Object.assign(addAncestor(world), { x: command.x, y: command.y });
      announce(world, command.type, world.creatures[world.creatures.length - 1]);
      return true;
    }
    case 'pair': {
      const a = living(world, command.a), b = living(world, command.b);
      if (!a || !b || full(world)) return false;
      announce(world, command.type, a);
      const child = inherit(
        world,
        crossover(a.genome, b.genome, world),
        crossoverBrain(a.brain, b.brain, world),
        mutationBoost(world, [a, b]),
      );
      const [x, y] = beside(world, a);
      addCreature(world, { x, y, ...child, parents: [a, b] });
      return true;
    }
    case 'blocks': {
      if (isBlocked(world.terrain, command.x, command.y) || world.blocks.length + 2 > MAX_PILES) return false;
      const spot = (dx: number): [number, number] =>
        isBlocked(world.terrain, command.x + dx, command.y) ? [command.x, command.y] : [command.x + dx, command.y];
      world.blocks.push({ id: world.nextId++, kind: 'wood', count: 5, x: spot(-12)[0], y: spot(-12)[1] });
      world.blocks.push({ id: world.nextId++, kind: 'stone', count: 3, x: spot(12)[0], y: spot(12)[1] });
      announce(world, command.type);
      return true;
    }
    case 'resize': {
      const c = living(world, command.creatureId);
      if (!c || c.form !== 'titan' || c.grandfather) return false; // a grandfather's size is not the gods' to set
      announce(world, command.type, c);
      c.genome = pinGenome('titan', { ...c.genome, size: command.size });
      // The chosen size is the size it has now; ageing carries on from there.
      c.baseSize = c.genome.size / growthFactor(c.age, lifespanTicks(c));
      c.energy = Math.min(c.energy, maxEnergy(c.genome));
      return true;
    }
    default: {
      const c = living(world, command.creatureId);
      if (!c || (command.type === 'clone' && full(world))) return false;
      // A titan's size is its own slider's business: the gene range would shrink it.
      if (command.type === 'editGene' && command.gene === 'size' && c.form === 'titan') return false;
      announce(world, command.type, c);
      if (command.type === 'smite') {
        world.effects.push({ kind: 'lightning', x: c.x, y: c.y, age: 0, ...LIGHTNING });
        killCreature(world, c, 'smitten');
      } else if (command.type === 'clone') {
        copy(world, c, ...beside(world, c), [c]);
      } else if (command.type === 'protect') {
        c.protected = command.value;
      } else if (command.type === 'editGene') {
        c.genome = { ...c.genome, [command.gene]: command.value };
        c.energy = Math.min(c.energy, maxEnergy(c.genome));
      } else {
        c.genome = mutateGenome(c.genome, world, SCRAMBLE_RATE);
        c.brain = mutateBrain(c.brain, world, SCRAMBLE_RATE);
      }
      return true;
    }
  }
}

/** Applies a player action at a tick boundary and records it in world.commandLog. */
export function applyCommand(world: World, command: Command): void {
  const clean = cleanCommand(command);
  if (clean && perform(world, clean)) world.commandLog.push({ tick: world.tick, command: clean });
}
