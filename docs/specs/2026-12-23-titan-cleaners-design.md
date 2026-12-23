# Titan cleaners (design)

Status: built 2026-12-23 (src/sim/grime.ts, src/sim/cleaners.ts, tests/titan-cleaners.test.ts).

## Goal
Builders rappel down the side of a titan to clean it. Gives riders another purpose and makes the titan's body feel like a place.

## Decisions
- **Who:** a new crew job `clean` (alongside maintain, farm, haul) for a few riders of a crew. No new creature type. Riders climb off the fort, work the body, then return.
- **Dirt:** mud, moss and barnacles (grime builds with age, faster after swamp, rain or mud); parasites and ticks (drain a little energy and health until removed); bird droppings (magpies perch and leave mess; deadpan narrator fodder). Not chosen: battle scorch and scars.
- **Reward:** small. A clean titan regenerates a little faster and has no parasite drain; a dirty one slowly suffers and the grime is visible.
- **Look:** tiny climbers on ropes with brushes and buckets, with suds and sparkle where they work; the grime fades as they go. Reuse the rope/drops effects from crews.
- Not chosen: scaffolds and platforms; cosmetic-only; lethal grime.

## Notes for the builder
- Per-titan grime value (optional field, defaulted on load), pure and deterministic; no new RNG beyond the world RNG.
- Cleaners must not starve or die from being off the fort; they keep the rider ration.
- Draw order: climbers sit with riders above the titan body (`src/render/titanlayer.ts`).
- Coordinate with the weather shelter job-pause rules and titan weight pivots (cleaners should rope in while a titan walks, or rest while it turns).
