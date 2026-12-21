# Smooth movement for creatures and majestic titans: design

Status: approved and implemented (2026-12-21). **(user)** = user answer; **(call)** = my proposal.

## Problem (reported by the user)
Creatures, especially titans, move erratically: jittery turning (twitching left and right), constant stop-and-go, and spinning or
circling in place. **(user)**

## What the user decided
- Titans: **slow, steady, majestic strides**: pick a destination and walk to it in a smooth arc, turn slowly (heavier titans
  turn more slowly), pause for long grazes. **(user)**
- Ordinary creatures: **smooth the turning but keep the evolved brain in charge**: turn-rate limits and momentum so heading
  changes are gradual, but the brains still decide where to go. **(user)**
- Method: **measure first, then fix**: record heading changes and speed for sample creatures, find the cause (brain output
  noise, instinct overrides fighting each other, no turn limit), show numbers before and after. **(user)**

## Approach (calls)
1. Diagnose with a deterministic scratch measurement outside the repo: per creature per tick record |dheading|, sign flips
   of turn (jitter score = share of ticks where the turn sign flips within 4 ticks), speed 0/1 transitions per 100 ticks
   (stop-go), cumulative absolute turning vs net displacement (circling score). Sample blobs, brutes, darts, builders,
   magpies, guards and titans over 3000 ticks on 3 seeds. Report the numbers.
2. Fix likely causes in `live()` (actions.ts) and the instincts: a max turn rate per tick `MAX_TURN` (by form and size: blobs
   ~0.25 rad, titans 0.02-0.06 scaled down with size), exponential smoothing of the `turn` and `thrust` outputs (momentum,
   e.g. 0.6 previous + 0.4 new; stored in an optional field or derived from last outputs), a dead-zone on tiny turns, a
   minimum run time before changing thrust from moving to stopped for instinct-driven forms, and instinct overrides that
   steer toward a target use smooth steering (`steer()` already exists: make it respect the turn limit instead of setting
   the heading directly).
3. Titans: a wander-destination state (optional creature fields `goalX`, `goalY`, `goalUntil`) picks a far target (graze
   spots, cabbages, mothers, forest/rock for the crew) every long interval and walks at a steady speed in a smooth arc,
   pausing to graze; a small noise is kept only in the destination, never in the heading.
4. Must not break the evolution: blobs still evolve brains; only the physical turn/thrust response is smoothed; sensory
   inputs unchanged. Balance runs must stay in the same range (population within ~15% of the previous results) and
   tests stay green (update only tests that assert exact instant turning, with explanations).
5. Report before/after jitter, stop-go and circling scores per form.

## Constraints
Deterministic, no new randomness in the heading, old saves load (new fields optional).

## As built
- `live()` (actions.ts): turn output has a 0.05 dead zone and momentum (`turnCmd = 0.6 prev + 0.4 new`), heading change per tick is
  at most `maxTurn(form, size)` (blob/builder/guard 0.25, dart/magpie 0.3, brute 0.15, titan `0.06*sqrt(5/size)` in [0.012, 0.06]);
  thrust output ramps (`thrustCmd`: +0.15 up, -0.3 down per tick); a bump sets full turn lock away instead of jerking the heading.
- `steer()` only sets the turn output (gain 1 at 3x the turn limit, so approaches ease in) and slows to 40% when the target is behind
  and inside 3 turning radii (no orbiting).
- Titans commit to goals (`goalX/goalY/goalKind/goalUntil`): food (re-checked every 30 ticks), wander (far cabbage/mother or a random
  dry point, 600-1500 ticks, throttle 0.7, turn capped to half the limit) and rest (200-400 ticks). Hunger crossing re-thinks at once.
- Builders, magpies and titans use hunger hysteresis (`hungry`: enter < 35%, leave > 50%).
- Guards patrol a point drifting round the cabbage rim instead of spinning on the spot.
- Not done: a generic MIN_RUN: measurements showed the remaining instinct stops are real arrivals (pile, quarry, nest), and the thrust ramp removes toggling.
