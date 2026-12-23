# Titan weight: terrain-like scale (design)

Status: agreed with the user 2026-12-23, not yet built ("implement later"). Build after rival balance and fort weather shelter.

## Goal
Titans should read as huge, almost like moving terrain: slow, heavy turns, no sliding feet. The aim is to make the scale look less cheap.

## Decisions
- **Speed:** strongly size-scaled. A size-25 titan moves at about a third of today's pace; a size-3 baby stays near today's. The grandfather (size 37) is slower still.
- **Turning:** pivot in place, then walk. A titan has a heading. When its goal direction differs by more than a threshold, it stops, plants its feet and rotates (turn rate falls with size), then walks. The grandfather takes several seconds to turn.
- **Legs:** no sliding feet (a planted foot stays fixed to the ground, including through turns); pivot steps (standing and rotating, legs step in sequence); settle on stop (finish the current step, plant all feet, brief sway). Not chosen: heavy footfall dust and screen bob.
- **Gameplay:** keep cannon and duel ranges. Retune pacing so slower titans do not starve in transit: seek ranges, TITAN_MOVE_COST, hunter and pack arrival, handover range, rival approach. Rivals and hunters lean more on cannons.
- Not chosen: scaling cannon turn and rider motion with size; visual-only change.

## Notes for the builder
- Heading is part of the world state (optional field, defaulted on load, so old saves load).
- The gait in `src/render/gait.ts` is driven by distance travelled; extend it with a heading-driven pivot phase and a stop-settle state. Keep planted-foot slip about 0.
- Pure, deterministic sim. Re-run balance tests (tests/balance.test.ts is seed-sensitive) and check that natural titan breeding, handover and rival duels still happen.
- Check a size-25 titan can still cross the map within its lifespan and reach food.
