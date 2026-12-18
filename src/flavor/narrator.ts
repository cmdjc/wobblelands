import type { Ancestor, SimEvent, Species, World } from '../core/types';
/** Returns a narrator line, or null if the event is not worth remarking on. */
export function narrate(_event: SimEvent, _world: World): string | null { return null; }
export function obituary(a: Ancestor, _world: World): string { return `${a.name} is no longer with us.`; }
export function speciesBlurb(s: Species, _world: World): string { return s.name; }
