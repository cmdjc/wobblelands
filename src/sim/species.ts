import type { Form, Genome, Species, World } from '../core/types';
import { speciesName } from '../flavor/names';
import { emit } from './events';
import { genomeDistance } from './genome';

export const SPECIES_THRESHOLD = 0.16;

/** Picks the species for a newborn, founding a new one (and emitting 'speciation') if it has drifted. */
export function assignSpecies(
  world: World, genome: Genome, parentSpeciesId: number | null, form: Form = 'blob',
): number {
  const species = findSpecies(world, genome, parentSpeciesId, form) ?? foundSpecies(world, genome, parentSpeciesId, form);
  species.extinctTick = null;
  species.count++;
  species.totalBorn++;
  species.peakCount = Math.max(species.peakCount, species.count);
  return species.id;
}

/** The parent's species if still close enough, else the closest living one within reach. */
function findSpecies(world: World, genome: Genome, parentSpeciesId: number | null, form: Form): Species | undefined {
  const sameForm = (s: Species) => (s.form ?? 'blob') === form;
  const parent = world.species.find((s) => s.id === parentSpeciesId);
  if (parent && sameForm(parent) && genomeDistance(genome, parent.founder) <= SPECIES_THRESHOLD) return parent;
  let best: Species | undefined;
  let bestDistance = SPECIES_THRESHOLD;
  for (const s of world.species) {
    if (s.extinctTick !== null || !sameForm(s)) continue;
    const d = genomeDistance(genome, s.founder);
    if (d <= bestDistance) [best, bestDistance] = [s, d];
  }
  return best;
}

function foundSpecies(world: World, genome: Genome, parentId: number | null, form: Form): Species {
  const id = world.nextId++;
  const species: Species = {
    id, ...speciesName(world.seed, id), parentId, bornTick: world.tick, extinctTick: null,
    founder: { ...genome }, count: 0, peakCount: 0, totalBorn: 0,
    ...(form !== 'blob' && { form }),
  };
  world.species.push(species);
  if (parentId !== null) emit(world, { kind: 'speciation', speciesId: id, species: species.name });
  return species;
}

/** Recounts living members; marks extinctions and emits 'extinction'. */
export function updateSpecies(world: World): void {
  const counts = new Map<number, number>();
  for (const c of world.creatures) counts.set(c.speciesId, (counts.get(c.speciesId) ?? 0) + 1);
  for (const s of world.species) {
    s.count = counts.get(s.id) ?? 0;
    s.peakCount = Math.max(s.peakCount, s.count);
    if (s.count > 0) {
      s.extinctTick = null;
    } else if (s.extinctTick === null) {
      s.extinctTick = world.tick;
      emit(world, { kind: 'extinction', speciesId: s.id, species: s.name });
    }
  }
}
