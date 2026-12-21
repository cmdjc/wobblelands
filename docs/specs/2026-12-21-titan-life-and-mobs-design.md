# Titan mobs, lifecycle and the grandfather titan: design

Status: draft, awaiting approval (2026-12-21). **(user)** = user answer; **(call)** = my proposal.

## Intent
Titans become mortal in a way that matters: packs of hungry carnivores and rare hunter arrivals can kill one; titans
breed rarely, grow older and bigger, hand their crew to another titan when dying, leave a grand corpse and a monument,
and have names and a legacy. Once in a long while one becomes the "grandfather titan", a walking city.

## What the user decided
- Mob source: **carnivore packs that hunt together**, and **rare "titan hunters" arrive** (an arrival event like brutes and
  darts). A "Stampede/Enrage" tool and starving herds were NOT chosen. **(user)**
- Difficulty: **rare but real, a few titan kills per long game**; cannons and guards make it a fight. **(user)**
- Life: **titans breed rarely with babies**; **a dying titan hands its crew over** to the nearest free titan instead of
  toppling, if there is one; **a longer natural lifespan** (about twice as long); and **as titans get older they get
  bigger**. **(user)**
- Grandfather titan: becomes one through **being very old and well-fed, rare luck**; only one at a time; **about 1.5x the
  biggest normal titan** (size about 37; sim radius 9*size, so about 336 units); carries **many forts and a large crew**
  (more than the 30 cap) and **grows a forest on its back and seeds the land** (trees and cabbages growing on it and dropping
  seedlings behind as it walks). Calming the world and a legendary death event were NOT chosen. **(user)**
- Aftermath: **a grand corpse that feeds the land** (huge meat pile for a long time, scavengers, plant growth around it, rots
  slowly in winter via the season rot rate), **a funeral and a monument** (builders raise a memorial from blocks, a named
  landmark), **titan names and a legacy** (names, narrator mentions, an encyclopedia record). **(user)**

## Rules (calls)
- Aging: titan `age` (ticks) already exists. Lifespan roughly doubles (current gene gives ~12000 ticks; becomes ~24000).
  Size grows with age: `size(age) = baseSize * (1 + 0.5 * min(age / lifespan, 1))` up to a cap of 25 for normal titans, applied
  through the existing `resize` path (genome size, `pinGenome` clamp to TITAN_MAX_SIZE). The god's `resize` still works.
- Breeding: a titan breeds once per lifetime at most every BREED_GAP = 6000 ticks (call) if size >= 8, health and energy >= 80%,
  crew >= 5, world titan count < FORM_CAP.titan (raise cap to 4), producing a baby titan of size 3 next to it, with its own name.
- Carnivore packs: when >= PACK_MIN = 5 hungry (< 45% energy) carnivorous blobs or brutes are within 400 units of a titan
  that has no food-fight deterrent (no cannons firing), they get a shared target (the titan) and `hostile` bites count towards
  `mobNeeded(size)` as now; cannons, guards and stomping defend. Hunters arrival (rare, ~2% per 300 ticks once a titan has existed
  3000+ ticks and none is hunting): 3 tough hunters (new form? simplest: spawn 8 carnivore blobs with boosted genomes and a
  `hunter` flag) that beeline for the largest titan. Numbers tuned by balance runs so kills are a few per 12000 ticks.
- Handover: when a titan's health or remaining life is below 5%, its fort is released and moves to the nearest free titan within
  1500 units if one exists (crew rideOn re-pointed, fort carrierId updated, narrator line); otherwise it topples as now.
- Grandfather: eligibility = age > 0.9 * lifespan at death-bed?? NO: eligibility = age >= 0.6 * lifespan, crew >= 10, energy
  share >= 0.8 for the last 3000 ticks, no other grandfather, chance 20% per day check once eligible. Becomes size 37,
  `grandfather: true`, carries up to 4 forts (list of carried forts per titan), crew cap +40, forest on its back (render and a
  seeding rule: every 150 ticks drop a plant or baby cabbage behind it on land), and gets a title in its name. Dies of old age
  at ~1.5x lifespan as a legendary moment (narrator), its forts topple into piles as now.
- Corpse: titan corpse = huge meat food (energy 20000 (call), radius grows with size, rot slow); plant growth boost in radius
  300 for 3000 ticks; monument: when the corpse is eaten down or on the death tick, builders (if any alive) raise a monument
  structure at the spot over days (a plain drawing entity `monuments?: {x,y,name}[]` with a cap), named after the titan.
- Names: titans get names from a list (and a surname for lineage) at birth; stored on the creature (existing `name`);
  encyclopedia/lineage lists them with a "titan" badge.

## Constraints
- Deterministic sim, plain JSON world, old saves load (new fields optional). Titans are rare: all code paths are O(titans).
- Performance and balance checked with 3 seeds x 12000 ticks.

## Approaches
1. **Extend the existing titan form and systems (chosen).** Packs use the mob mechanics; handover reuses riders/forts.
2. New grandfather form: duplicates titan code for one creature.

## Staged plan
See docs/plans/2026-12-21-titan-life.md.
