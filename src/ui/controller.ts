import type { Command, Settings, TerrainKind, World } from '../core/types';

export type Tool =
  | { type: 'inspect' }
  | { type: 'food'; meat: boolean; toxic: boolean }
  | { type: 'spawn' }
  | { type: 'slab' }
  | { type: 'cabbage' }
  | { type: 'fertiliser' }
  | { type: 'titan' }
  | { type: 'brute' }
  | { type: 'darts' }
  | { type: 'builders' }
  | { type: 'blocks' }
  | { type: 'magpies' }
  | { type: 'guards' }
  | { type: 'smite' }
  | { type: 'meteor' }
  | { type: 'paint'; terrain: TerrainKind };

/** 0 = paused; 'turbo' = as many ticks as the frame budget allows. */
export type Speed = 0 | 1 | 2 | 4 | 8 | 'turbo';

/** What the UI may ask of the app. The UI never mutates World directly. */
export interface Controller {
  world(): World;
  send(command: Command): void;
  selectedId(): number | null;
  select(id: number | null): void;
  follow(id: number | null): void;
  following(): number | null;
  tool(): Tool;
  setTool(tool: Tool): void;
  brushRadius(): number;
  setBrushRadius(r: number): void;
  speed(): Speed;
  setSpeed(s: Speed): void;
  showVision(): boolean;
  setShowVision(v: boolean): void;
  newWorld(seed: string, settings: Partial<Settings>): void;
  save(): Promise<void>;
  exportWorld(): void;          // downloads a JSON file
  importWorld(json: string): void;
}
