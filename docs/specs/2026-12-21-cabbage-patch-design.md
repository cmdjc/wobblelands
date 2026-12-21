# Growing cabbages, vines and the cabbage patch: design

Status: draft, awaiting approval (2026-12-21). **(user)** = chosen by the user in a question session; **(call)** = my proposal.

## Intent
Giant cabbages stop being static props. They start at today's size, swell over days to 3x as wide, send out vines that
sprout baby cabbages, and a dense cluster slowly turns the ground into a lush cabbage-patch biome.

## Goals
- A cabbage keeps growing as it ages, starting at today's size (radius 52 stays the starting size). **(user)**
- Fully grown is about 3x as wide (radius 156), reached in about 6 days if left alone. **(user)** Shrinks when eaten
  down? Not asked: **(call)** size follows age only; eating reduces energy, not size.
- Bigger means more food, bigger bites and slower regrowth. **(user)**
- More detail as it grows: extra leaf layers, dew, visitors. **(user, from the first round)**
- Vines creep out from a mature cabbage over days and a baby cabbage sprouts at the vine's tip; the vine stays drawn,
  linking parent to child. **(user)**
- Spread is slow and capped: needs an old, well-fed cabbage; cabbages get a separate world cap of about 60
  (hams keep the 12 cap). **(user)**
- A new terrain, the cabbage patch, spreads under dense clusters; it grows extra plants and small seedlings, is cooler
  and damp (easier climate), reverts to grass if the cabbages die, is paintable with landscaping tools, and builders can
  harvest "cabbage leaf" blocks there as a third block type (green walls), which magpies also steal. **(user)**
- A Fertiliser god tool: click a cabbage and it jumps to full size and grows vines. **(user)**

## Non-goals
- Player size sliders for cabbages. Winter die-back. Unlimited spread.

## Rules
- Cabbage `age` (optional field on Food, ticks) drives `size = lerp(1, 3, min(age / GROW_TICKS, 1))` (radius 52..156).
  GROW_TICKS = 6 days in ticks (check config for ticks per day) **(call)**. Old saves: cabbages without age start at 0.
- Energy cap and bite scale with size: `cabbageCap = CABBAGE_ENERGY * size^2` (area) **(call)**, bite `CABBAGE_BITE * size`,
  regrow `CABBAGE_REGROW / size` **(call)**. Eating reach is measured from the edge as today.
- Vines: a cabbage with age >= 60% of GROW_TICKS and energy >= 70% of its cap, when the cabbage count is below
  MAX_CABBAGES = 60, grows a vine every VINE_GAP ticks (about 1 day) **(call)** toward a deterministic direction (world RNG), length
  200..400, taking about half a day to creep; at the tip a baby cabbage (age 0) appears. Vines are stored on the parent as
  plain data (`vines?: {angle, length, grown}[]` or a world list); capped at 3 vines per cabbage.
- Patch terrain `patch` added to TERRAIN (stored as an existing Uint8 grid; old saves have none): when 3 or more
  cabbages with size >= 1.5 are within a 3-cell radius of a grass cell, that cell turns to `patch` with a slow
  probability each day **(call)**; a patch cell with no cabbage within 5 cells reverts to grass over days. Patch: plant growth
  x1.6, seedlings (plain plant food drawn as tiny cabbages) are likelier, temperature stress reduced. Paintable.
- Builders: wood (forest), stone (rock), and leaf (patch cells) **(user)**; fort drawing uses a green leaf look for leaf
  blocks; magpies steal leaf blocks as any block. `Block` gains 'leaf'.
- Fertiliser: new command `{ type: 'fertilise', x, y }` finds the nearest cabbage under the click, sets its age to
  GROW_TICKS, energy to cap, and starts vines; refused if none; announced; logged; replayable.

## Constraints
- `src/sim` deterministic, world plain JSON, old saves load (new fields optional). Terrain addition must not break
  terrain encoding or the terrain painter UI. Performance: 60 cabbages with vines, rendering stays smooth.

## Approaches
1. **Age-driven size, vines as data, patch as a terrain kind (chosen).** Matches existing entities and save format.
2. Cabbage as a creature form: wrong, it is food.
3. Patch as a visual overlay only: wouldn't affect gameplay, which the user wanted.

## Left to the builder
Exact growth and vine numbers, patch spread probabilities, the vine and leaf-block art, narrator lines.

## Addendum (user answers, 2026-12-21): mother cabbage and defences
Finding from Stage 1: in a default crowded world (400+ blobs) every cabbage, even fertilised to full size, is eaten
within ~250 ticks, so growth, vines and patches would rarely appear. The defences below exist partly to fix that.

- **Mother cabbage (user):** each patch grows one "mother" cabbage at its centre, far bigger than the others: 12x today's
  width (radius about 624), a landmark. It makes vines and patch terrain spread from it (longer, more vines, faster
  sprouting; the patch grows outward around it); it holds a huge amount of energy and regrows slowly so it feeds a herd
  for days; titans like to stand beside it and builders put forts near it (landmark attraction); it gets a name and the
  narrator announces its birth and its destruction. Built in the patch stage. How it is chosen is **(call)**: the oldest,
  best-fed cabbage with the most big neighbours when a patch forms, and the Fertiliser tool used on a cabbage already at full
  size promotes it. (The user's answer: "a mother cabbage in the middle of a patch".)
- **Defences (user):** (1) **cabbage guards**, a new tiny creature form that lives on a mature cabbage and bites eaters, with
  its own genes, species and narrator lines, like builders and magpies; (2) **thorny outer leaves** that hurt anything biting
  a big cabbage. Both **scale with cabbage size**: baby cabbages have none, the mother cabbage has serious ones. Enemies
  are ordinary herbivore blobs that overgraze; **titans are friends**: guards and thorns let titans graze unharmed
  (and presumably builders, crew and magpies are neutral: **(call)**). Strength: annoying to small eaters, scaled by size.
- Guards hatch from cabbages with size >= 1.5 **(call)**, cap about 4 per big cabbage and a world cap **(call)**; they stay
  near their cabbage, chase eaters within its radius, never leave far, die if their cabbage is eaten down.
- Thorns: damage to a non-titan biter = THORN_DAMAGE * (size - 1)/2 per bite **(call)**, ignored by titans and guards.
