# Titan weight: terrain-like scale (design)

Status: built 2026-12-23 (see "As built" at the end).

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

## As built
- **Speed:** `titanSpeedScale(size) = min(sqrt(5/3), (5/size)^1.2)`: 1.29 for a baby, 1 at size 5, 0.145 at 25, 0.09 for the grandfather (37). Not clamped from above any more. At 30 ticks a second a size-25 titan walks about 0.15 px per tick (4.4 px a second): the 2900 px map diagonal takes about 16500 ticks, two thirds of its 24000-tick life.
- **Turning:** `titanTurnRate(size) = 0.06 * 5 / size` radians per tick (0.06 up to size 5, 0.012 at 25: 9 s for half a turn, 0.008 for the grandfather: 13 s). `steer()` leaves the angle to the goal in `aim`; `turnTitan()` (src/sim/weight.ts) keeps a `yaw` rate that builds up and dies away over 36 ticks and stops on the goal without overshoot. Above 0.7 rad off a titan stops (`pivoting`), below 0.12 it walks again; smaller errors are corrected while walking. A goal closer than 2.5 body radii never makes it pivot (a hungry titan would otherwise spend its life turning between crumbs). `yaw`, `pivoting` and `aim` are optional creature fields, absent in old saves.
- **Pacing:** wander goals are held `1 / titanSpeedScale` times longer for slow titans; the stall check does not fire while pivoting; the walking-wear and grandfather-seeding speed thresholds fell to 0.04 px per tick. TITAN_MOVE_COST, the seek ranges (RIVAL_SEEK 2500, MOTHER_LEAN_RANGE 1600, HANDOVER_RANGE 1500) and the cannon and duel ranges are unchanged: movement energy falls with the square of the speed, and titans of the usual sizes (5 to 14) move at 1 to 0.5 times their old pace.
- **Feet (render only):** `createGait()` keeps a world-space anchor for every planted foot, so a planted foot cannot slide whatever the body does. Walking lifts two tripods; turning on the spot lifts one foot at a time (left side down, right side up); a titan that stops finishes its step, tucks stretched feet home one group at a time and its fort sways for a moment. The stride phase is still driven by distance plus arc turned. The existing footfall dust follows the real feet and is unchanged otherwise (nothing heavier was added).
