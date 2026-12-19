import type { LoggedCommand, Settings, World } from '../core/types';
export function serialize(_world: World): string { throw new Error('not implemented'); }
/** Throws an Error with a readable message on anything that is not a valid save. */
export function deserialize(_json: string): World { throw new Error('not implemented'); }
export function replay(_seed: string, _initialSettings: Settings, _log: LoggedCommand[], _untilTick: number): World { throw new Error('not implemented'); }
