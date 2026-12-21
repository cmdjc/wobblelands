# Forts, builders and bigger titans: design

Status: draft, awaiting approval (2026-12-21). Decisions marked **(user)** were chosen by the user in a question
session; **(call)** marks a number or rule I proposed that the user has not seen yet.

## Intent
A funny symbiosis: tiny hard-hatted **builders** gather wood and stone, raise a **fort**, and a **titan** strolls over,
lets them heave it onto its back, and carries it around like a walking castle. The crew guards, feeds and heals the
titan with tiny cannons; the titan gives them a safe home that moves between forests and quarries. Titans also become
much bigger and more detailed, with a size slider that allows larger forts and more cannons.

## Goals
- A new species, builders, with a gather-carry-build loop that is visible and funny. **(user)**
- Forts that grow block by block and, once on a titan, keep growing. **(user)**
- A mutual-dependence ("fully obligate") relationship between builders and titans. **(user)**
- Per-titan size slider (inspector) from today's size up to 5x. **(user)** Bigger titan: more block slots and cannons,
  more health so a bigger mob is needed, slower and hungrier, harder stomp and wider shadow. **(user)**
- More detailed titan art: mossy back with plants, wrinkles/scars/warts, chunky animated legs and tail, expressive
  face. **(user)**

## Non-goals
- Physical walls: ground forts are a shelter zone, not obstacles. **(user)**
- Toppling from weight or terrain. A titan topples only when creatures kill it. **(user)**
- Player steering of titans, or builders evolving their instincts.

## Rules (all hard-wired instincts over the existing brain, like brutes and darts)

**Builders** (form `builder`): tiny round creatures in hard hats. **(user)**
- Start: about 5 per world, and a Builders god tool drops a crew of three. A Blocks god tool drops a pile of blocks.
  Random arrival when none exist. **(user)** They eat plants, split when fed, cap about 30. **(user)**
- Loop: walk to wood (forest tiles), stone (rock tiles) or a block pile, take one block (**carrying** wood or stone),
  walk to the fort under construction, add it. With no fort they start one at a site beside forest or rock. **(call)**
  Blocks scattered by a smashed fort are reused. **(user: pieces from forest/rock and dropped piles)**

**Fort** (a new world entity): a growing stack of blocks at a position. **(user)**
- On the ground it is a shelter zone: builders inside its ring take much less damage and cannot be bitten by
  brutes. **(user)**
- Loading: when it has at least 12 blocks **(call)** and a crewless titan is within range, the titan walks over, stands
  still for about 5 seconds **(call)**, and the crew heaves the fort onto its back. **(user)**
- Aboard it keeps growing, drawn on the titan's back and scaled with block count. **(user)** Block capacity and
  cannon count depend on titan size. **(user)**
- Aboard, the fort and its crew are untouchable by creatures, the goose and meteors. God powers (Smite, and killing
  the titan) still work. **(user)**
- The crew gathers wood and stone whenever the titan stands on or beside forest or rock: the "moving market". **(user,
  call for the mechanism)**

**Titan** (existing form, extended):
- Killable by a big mob: ordinary bites do nothing unless at least N creatures are biting it at once, with N scaling
  with its size (about 10 at today's size). **(user: big mob)** **(call: numbers)** Cannons and crew make a crewed titan
  much harder to kill. Titans stomp anything hostile near their crew, not only brutes. **(user)**
- Crew effects: pests kept off, energy delivered (never starves), healing over time, about 20% faster and nudged
  towards cabbages and away from brutes and mobs while still wandering. **(user)** Cannons fire cannonballs at brutes
  and hungry carnivores near the titan. **(user)**
- When killed: the fort smashes into loose blocks on the ground, the builders scatter hurt (some may die), and the
  titan leaves its usual giant corpse. **(user)**
- Obligate: builders away from a titan drain energy faster and cannot breed; a titan with no crew slowly loses
  health. **(user: fully obligate)** **(call: rates)**
- Size slider: genome size 3..25 (today's is 5; "5x today's" is 25), set per titan in the inspector; bigger means
  slower, hungrier, tougher, more slots. **(user)**

## Constraints
- `src/sim` stays pure and deterministic; the world stays plain JSON; old saves must still load (new fields optional
  and defaulted). Titan size beyond 2.5 already passes the save check up to TITAN_SIZE; the bound becomes the new
  maximum.
- New creature field `carrying`, new world entities `forts` and block piles, `crew` link between builders and titan.
- Whole suite and build pass before every merge. Balance runs: titans and builders must survive in most seeds.

## Approaches considered
1. **Hard-wired instincts + new entities (chosen).** Same pattern as brutes, darts and titans; predictable and
   testable; fits the "Design doc then stages" request.
2. Evolve builder behaviour in the brain: far too slow to show a fort in a play session.
3. Physical wall/collision system: big sim change for little gain, and the user chose a shelter zone.

## Left to the builder (marked as calls above)
Block counts and slot formulae, cannon damage and range, mob threshold, upkeep and healing rates, titan speed scaling,
how aboard crews gather blocks, exact art.

## Risks
- Size 25 titans cost ~25x the energy; upkeep must scale or they starve. Needs a balance run.
- Obligate dependence plus a small start population could wipe either species early; the arrival events and a
  starting titan are the safety net.
