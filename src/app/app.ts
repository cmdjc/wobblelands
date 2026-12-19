/** The Controller: owns the current world, applies commands, runs ticks and looks after saves. */
import { TICKS_PER_SECOND } from '../core/config';
import { clamp } from '../core/rng';
import type { Command, Creature, Settings, World } from '../core/types';
import type { Controller, Speed, Tool } from '../ui/controller';
import { dayNumber } from '../ui/helpers';
import { advanceTicks } from './loop';
import type { Store } from './storage';

export const MIN_BRUSH = 10;
export const MAX_BRUSH = 300;
/** Sim time allowed per frame, leaving room to draw and to answer the mouse. */
const BUDGET_MS = 1000 / TICKS_PER_SECOND - 9;

export interface AppDeps {
  createWorld(seed: string, settings?: Partial<Settings>): World;
  stepWorld(world: World): void;
  applyCommand(world: World, command: Command): void;
  serialize(world: World): string;
  deserialize(json: string): World;
  store: Store;
  notify(message: string): void;
  download(filename: string, text: string): void;
  /** The world object was swapped: the camera should start over. */
  worldReplaced(): void;
  randomSeed(): string;
  now(): number;
}

export interface App {
  controller: Controller;
  /** Runs the ticks owed for a frame lasting `dtMs`. Returns how many ran. */
  advance(dtMs: number): number;
  /** The followed creature, or null. Stops following one that has died. */
  followTarget(): Creature | null;
  autosave(): Promise<void>;
  /** Something in the frame threw: pause and say so. */
  fail(error: unknown): void;
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function createApp(deps: AppDeps): Promise<App> {
  let world: World | null = null;
  /** Why the stored save must not be overwritten right now, or null if it may be. */
  let saveLock: string | null = null;
  let autosaveFailed = false;

  try {
    const text = await deps.store.read();
    if (text !== null) world = deps.deserialize(text);
  } catch (err) {
    saveLock = 'The old save could not be read, so it is being left alone. Start a new world to replace it.';
    deps.notify(`Could not load your saved world (${reason(err)}). Here is a fresh one; nothing gets saved over the old one until you start a new world.`);
  }
  let current: World = world ?? deps.createWorld(deps.randomSeed());

  let selected: number | null = null;
  let followed: number | null = null;
  let tool: Tool = { type: 'inspect' };
  let brush = 60;
  let speed: Speed = 1;
  let vision = false;
  let carry = 0;

  async function write(): Promise<void> {
    if (saveLock) throw new Error(saveLock);
    await deps.store.write(deps.serialize(current));
    autosaveFailed = false;
  }

  async function autosave(): Promise<void> {
    if (saveLock) return;
    try {
      await write();
    } catch (err) {
      if (!autosaveFailed) deps.notify(`Autosave failed: ${reason(err)}. Export the world if you want to keep it.`);
      autosaveFailed = true;
    }
  }

  function replace(next: World): void {
    current = next;
    selected = followed = null;
    carry = 0;
    saveLock = null;
    deps.worldReplaced();
    void autosave();
  }

  function fail(error: unknown): void {
    speed = 0;
    carry = 0;
    console.error(error);
    deps.notify(`Something broke, so time is paused: ${reason(error)}`);
  }

  const controller: Controller = {
    world: () => current,
    send(command) {
      // Events never interrupt a tick, so applying right away is applying between ticks.
      try {
        deps.applyCommand(current, command);
      } catch (err) {
        console.error(err);
        deps.notify(`That divine act failed: ${reason(err)}`);
      }
    },
    selectedId: () => selected,
    select: (id) => { selected = id; },
    follow: (id) => { followed = id; },
    following: () => followed,
    tool: () => tool,
    setTool: (t) => { tool = t; },
    brushRadius: () => brush,
    setBrushRadius: (r) => { brush = clamp(r, MIN_BRUSH, MAX_BRUSH); },
    speed: () => speed,
    setSpeed: (s) => { speed = s; },
    showVision: () => vision,
    setShowVision: (v) => { vision = v; },
    newWorld(seed, settings) {
      try {
        replace(deps.createWorld(seed, settings));
      } catch (err) {
        fail(err);
      }
    },
    save: write,
    exportWorld() {
      try {
        const name = current.seed.replace(/[^\w-]+/g, '_').slice(0, 40);
        deps.download(`wobblelands-${name}-day${dayNumber(current.tick)}.json`, deps.serialize(current));
      } catch (err) {
        deps.notify(`Export failed: ${reason(err)}`);
      }
    },
    importWorld: (json) => replace(deps.deserialize(json)),
  };

  return {
    controller,
    autosave,
    fail,
    advance(dtMs) {
      try {
        const out = advanceTicks({
          speed, dtMs, carry, budgetMs: BUDGET_MS, now: deps.now, step: () => deps.stepWorld(current),
        });
        carry = out.carry;
        return out.ticks;
      } catch (err) {
        // The world may be half-stepped: keep it off the last good save.
        saveLock = 'The world broke mid-step, so the last good save is being kept. Start a new world or import one.';
        fail(err);
        return 0;
      }
    },
    followTarget() {
      if (followed === null) return null;
      const target = current.creatures.find((c) => c.id === followed) ?? null;
      if (!target) followed = null;
      return target;
    },
  };
}
