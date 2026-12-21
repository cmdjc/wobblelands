# Forts, builders and bigger titans Implementation Plan

Status: all four stages complete (2026-12-21)

> Execution: dev-workflow, in stages; each stage is reviewed and merged before the next starts.

**Goal:** Builders that raise forts, titans that carry them, tiny cannons, bigger and more detailed titans.
**Architecture:** Hard-wired instincts over the brain (as for brutes and darts), plus new plain-JSON world entities.
**Spec:** docs/specs/2026-12-21-forts-and-titans-design.md

## Progress
- [x] Stage 1: Titan size slider and detailed titan art (merged; 315 tests; balance 16/16 titans survived 8000 ticks at sizes 3, 5, 12, 25). Follow-ups for stage 2: guard `editGene` on titan size; let brutes notice big titans (brute sight can be shorter than a titan's radius)
- [x] Stage 2: Builders, blocks and ground forts (merged; 366 tests; balance 3/3 seeds builders reach cap 30, forts fill to 40 blocks by tick ~3000, blobs +6..13% vs control). Notes for stage 3: forts fill and builders then idle; lod 2 builder art not yet seen in a browser; `build:ready:<id>` markers accumulate in world.firsts
- [x] Stage 3: Loading onto a titan, crew effects and dependence
- [x] Stage 4: Cannons, killable titan (mob), toppling, narrator and polish (mob needs `mobNeeded(size)` creatures touching it; one cannon per 8 blocks, 45-tick cooldown, 0.12 damage; a toppled fort scatters into piles of at most 5 and the crew fall hurt but alive)

## Global constraints
- `src/sim` pure and deterministic; plain JSON; old saves load. `npm test`, `npm run typecheck` and the build pass
  before each merge. No new dependencies.

## Stage 1: Titan size and art
- `resize` command (titan only, genome size 3..25), inspector slider, save bound = TITAN_MAX.
- Size scales speed down, upkeep scaled so big titans can live, toughness, stomp and shadow (sim parts).
- Titan art: moss and plants on the back, wrinkles, scars, warts, animated legs and tail, expressive face.
- Tests: resize clamps and ignores non-titans; big titan survives 3000 ticks; render does not throw; save round trip.

## Stage 2: Builders, blocks, forts
- `builder` form (genome, look, instincts); `carrying` field; block piles and `world.forts`; Builders and Blocks god
  tools; start crew; arrival; cap; breeding.
- Gather-carry-build loop; shelter zone; save validation; narrator lines.
- Tests: builder fetches a block and adds it; a fort of 12 appears from a seeded world within N ticks; shelter blocks
  bites; god tools; save round trip; old saves load.

## Stage 3: Loading and symbiosis
- Titan walks to a ready fort and stands; crew boards; fort follows the titan; aboard crew untouchable; crew gathers
  blocks near forest/rock; crew feeds, heals and nudges; obligate rules for both species.
- Tests: loading happens; aboard creatures take no damage; healing and food; crewless titan weakens; builders off
  titan cannot breed; balance run of several seeds.
- Fix: a builder with no forest or rock within 8 cells now heads for the nearest one anywhere instead of wandering (seed s1 lost its whole starting crew in the desert).

## Stage 4: Cannons, toppling, polish
- Cannon count from size and blocks; fire at brutes and hungry carnivores; killable by a mob; toppling smashes the
  fort and scatters builders; narrator; README.
- Tests: cannon damage; mob kills a titan, a smaller group does not; toppling leaves blocks and hurt builders;
  full suite and balance runs; browser check.
