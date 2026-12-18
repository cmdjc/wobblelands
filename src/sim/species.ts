import type { Genome, World } from '../core/types';
export const SPECIES_THRESHOLD = 0.16;
/** Picks the species for a newborn, founding a new one (and emitting 'speciation') if it has drifted. */
export function assignSpecies(_world: World, _genome: Genome, _parentSpeciesId: number | null): number { throw new Error('not implemented'); }
/** Recounts living members; marks extinctions and emits 'extinction'. */
export function updateSpecies(_world: World): void { throw new Error('not implemented'); }
