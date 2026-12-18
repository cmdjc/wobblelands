import type { RngHolder } from '../core/rng';
import type { Terrain, TerrainKind } from '../core/types';
export function generateTerrain(_h: RngHolder): Terrain { throw new Error('not implemented'); }
export function terrainAt(_t: Terrain, _x: number, _y: number): TerrainKind { throw new Error('not implemented'); }
/** True for rock and for anything outside the world. */
export function isBlocked(_t: Terrain, _x: number, _y: number): boolean { throw new Error('not implemented'); }
/** -1 freezing .. 1 scorching, including the global shift, clamped. */
export function temperatureAt(_t: Terrain, _x: number, _y: number, _shift: number): number { throw new Error('not implemented'); }
export function paintTerrain(_t: Terrain, _x: number, _y: number, _radius: number, _kind: TerrainKind): void { throw new Error('not implemented'); }
