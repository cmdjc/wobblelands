/** Tribes: the home tribe (0, or no tag at all) and the rivals (1). Pure helpers, so everything can use them without import loops. */

/** The rival tribe's number. The home tribe is 0 and is never written down. */
export const RIVAL_TRIBE = 1;

/** A thing's tribe: 0 (the home tribe) when it has no tag. */
export const tribeOf = (x: { tribe?: number } | null | undefined): number => x?.tribe ?? 0;

/** Whether two things belong to the same tribe. */
export const sameTribe = (a: { tribe?: number } | null | undefined, b: { tribe?: number } | null | undefined): boolean => tribeOf(a) === tribeOf(b);

/** The colour a tribe flies: the home tribe is yellow, the rivals red (the narrator calls them that). */
export const tribeColour = (tribe: number): string => (tribe === RIVAL_TRIBE ? 'red' : 'yellow');
