# Wobblelands Implementation Plan

Status: complete (2026-12-19)

> Execution: dev-workflow (one Sonnet implementer per task, own worktree, TDD, reviewed by the main session).

**Goal:** A browser evolution simulator with neural creatures, god powers, history views and a funny narrator.
**Architecture:** Pure deterministic `src/sim` over a plain-JSON `World`; renderer and UI only read it and send `Command`s.
**Tech:** TypeScript strict, Vite, Vitest, Canvas 2D. No runtime dependencies.
**Spec:** docs/specs/2026-12-18-evolution-sim-design.md

## Progress
- [x] Task 1: Genetics (genome, brain, species) — merged 95c14b5; 24 tests
- [x] Task 2: Environment (terrain, food, scent, spatial hash) — merged 9bd9aad; 23 tests
- [x] Task 3: Flavor (names, narrator, obituaries) — merged; 60 tests
- [x] Task 4: Rendering — merged; 26 tests
- [x] Task 5: UI panels — merged; 27 helper tests, DOM checked by screenshot
- [x] Task 6: Simulation step — merged; plants now wither (PLANT_LIFE) to stop the world clogging
- [x] Task 7: God commands, absurd events, save and replay — merged; 25 tests
- [x] Task 8: App wiring and persistence — merged
- [x] Task 9: Balance — merged; sexual reproduction remains rare (see Follow-ups)

Tasks 1-5 are independent and run in parallel.

## Global constraints
- `src/core/types.ts`, `src/core/config.ts`, `src/ui/controller.ts` are the contract. Do not change
  existing fields or signatures; if one is truly wrong, report it rather than editing around it.
- Stub files already exist with the exported signatures. Replace bodies; keep signatures.
- Only edit files your task owns (plus its tests). No new dependencies.
- `src/core` and `src/sim`: no DOM, no `Math.random`, no `Date`/`performance`. World stays plain
  JSON (no Map/Set/class/NaN/Infinity). Randomness comes from `core/rng` with the World as holder.
- UI and renderer never mutate World. All text is original and hand-written, offline.
- Text from imported saves (names etc.) is put in the DOM with `textContent`, never `innerHTML`.
- `npm test` and `npm run typecheck` pass before committing.

## Review focus
- Population dies out completely: sim and UI keep working and say so; no crash.
- Population explodes: capped at `settings.maxCreatures`, frame rate stays usable.
- Command targets a creature that died meanwhile: ignored silently.
- Malformed or foreign JSON imported: rejected with a message, current world untouched.
- Selected or followed creature dies: inspector shows its obituary, follow stops.

## Task 1: Genetics
Owns `src/sim/{genome,brain,species}.ts`, `tests/genetics.test.ts`.
- Brain weight layout: (inputs + HIDDEN + 1) x HIDDEN for input+recurrent+bias, then (HIDDEN + 1) x outputs.
  tanh activations. `think` is pure and returns outputs in -1..1.
- `mutateBrain`: each weight perturbed with probability ~0.08*rate by normal noise, rare full reset.
- `mutateGenome`: small normal steps scaled by range and rate; stays inside GENE_RANGES; hue wraps.
  Occasional larger jumps. Sexuality must be able to cross 0.5 over many generations.
- `randomGenome`: diet < 0.2, sexuality < 0.3, choosiness mid, hue random within a narrow band per call.
- `genomeDistance`: symmetric, 0 for identical, weighted toward diet/size/hue/thermal; hue is circular.
- `assignSpecies`: keep parent species if distance to its founder <= SPECIES_THRESHOLD; else join the
  closest living species within threshold; else found a new one (name from `flavor/names.speciesName`,
  parentId = parent species, emit 'speciation' if parent not null). Increments totalBorn and count.
- `updateSpecies`: recount from world.creatures, update peakCount, set extinctTick and emit 'extinction' once.
Tests: mutation stays in ranges over 2000 generations; same rng state gives same result; rate 0 leaves genes
unchanged; think is pure and memory changes output; distance properties; species founding, joining, extinction.

## Task 2: Environment
Owns `src/sim/{terrain,food,scent,spatial}.ts`, `tests/environment.test.ts`.
- Terrain: large coherent regions (seeded Voronoi with noisy edges is fine): all of grass, forest, desert,
  tundra, swamp present; some lakes (water) and a few rock ridges with gaps, rock ≤ 12% of cells.
  Cold toward one side, hot toward the other so thermal genes matter. Out of bounds counts as rock.
- Plants: growth per tick proportional to settings.plantGrowth, weighted by terrain (forest high, grass
  medium, swamp medium but toxic, desert/tundra low, water/rock none); hard cap ~2200 plants; some growth
  near existing plants so patches form. Toxicity > 0 mostly in swamp. Meat loses energy with age and disappears.
- `seedPlants` scatters initial plants by the same weights.
- Scent: one grid at CELL resolution, deposits clamp at 1, decays ~1% per tick. Out of bounds samples 0.
- SpatialHash: query returns exactly items within radius.
Tests: each of the above, including determinism from equal rngState and paintTerrain.

## Task 3: Flavor
Owns `src/flavor/*.ts`, `tests/flavor.test.ts`.
- `creatureName(seed,id)`: large original pool (first names plus occasional epithets, >= 2000 combos).
- `speciesName`: silly common name plus mock Latin.
- `narrate`: deadpan nature documentary. >= 6 variants per common kind, chosen by hashing event id.
  Return null for most births so the ticker is not spam; never null for speciation, extinction, disaster,
  goose, soup, firsts, records, god actions (`detail` = command type). Never print "undefined".
- `obituary`: 1-3 sentences using cause, lifespan, parents, species. `speciesBlurb`: encyclopedia entry
  from founder genome (diet, size, habitat preference, reproduction, fate).
Tests: determinism, uniqueness rate, every EventKind and DeathCause yields clean strings with all optional
fields missing.

## Task 4: Rendering
Owns `src/render/*`, `tests/render.test.ts`.
- `createRenderer(canvas: HTMLCanvasElement)` in `renderer.ts` returns
  `{ camera: {x,y,zoom}; resize(): void; render(world, view: {selectedId: number|null; showVision: boolean; timeMs: number}): void;
  screenToWorld(sx,sy): {x,y}; creatureAt(world, wx, wy): Creature | null; pan(dxScreen, dyScreen): void;
  zoomAt(sx, sy, factor): void; centerOn(x, y): void }` (screen coords are CSS pixels relative to the canvas).
- Camera math lives in pure exported functions (tested). Zoom clamped; camera kept over the world.
- Chunky cartoon vector creatures from genes: hue, size, pattern; googly eyes (more forward-facing for
  carnivores), teeth/spikes for carnivores, legs wiggling with speed, mood faces/bubbles.
  Records holders wear hats (crown: oldest, eyepatch or horns: deadliest, party hat: most children).
- Terrain pre-rendered to an offscreen canvas, rebuilt only when cells change; decorations per region.
- Food (toxic visibly purple-spotted, meat as drumsticks), faint scent, call rings, effects
  (meteor, lightning, goose, soup, rain), selection ring, vision cone and range when showVision.
- Level of detail when zoomed out; skip off-screen objects. 600 creatures + 2000 food at 30+ fps.
- `drawPortrait` as declared in `portrait.ts`, sharing the creature drawing code.
Tests: camera transforms round-trip, clamping, creature picking, and render() of a hand-built world on a
recording fake 2D context without throwing (including empty population).

## Task 5: UI panels
Owns `src/ui/*` except `controller.ts`, `src/style.css`, `tests/ui.test.ts`.
- `createUI(root: HTMLElement, c: Controller): { canvas: HTMLCanvasElement; update(): void }` in `ui.ts`.
  `update()` is called every animation frame; throttle heavy DOM work (~5 Hz) and do not rebuild inputs
  the user is interacting with.
- Layout: top bar (speed incl. pause/turbo, population, tick as days, new world with seed + starting
  settings, save/export/import, copy seed); left god toolbar (all Tool types, brush radius, meteor,
  rule sliders sending 'setting' commands); centre canvas; right tabbed panel
  (Inspect, Species, Tree, Graphs); narrator ticker along the bottom (`narrate`, new events by id).
- Inspect: portrait, name, species, age, energy/health, genes (editable: 'editGene'), parents/children
  links, live brain diagram (BRAIN_INPUTS/OUTPUTS labels, activations colored, strongest weights),
  vision toggle, follow, and clone / smite / protect / mutate / "choose mate" (two-step 'pair').
  Dead selection: show `obituary` from world.lineage.
- Species: encyclopedia cards with portrait (founder genome), Latin name, counts, `speciesBlurb`, extinct badge.
- Tree: SVG or canvas branching timeline of species (birth to extinction, parent links, width/colour).
- Graphs: hand-drawn canvas line charts from world.stats (population by species stacked or lines, plants,
  average traits), with legends.
- Keyboard: space pause, 1-5 speeds, Esc deselect. Ignored while typing in an input.
- Pure helpers (chart scaling, tree layout, formatting) in their own module and tested.
Tests (helpers, no DOM library): tree layout with extinct and orphaned species; chart scaling with empty and
single-sample data; formatting.

## Task 6: Simulation step
Owns `src/sim/{sim,senses,actions,lifecycle}.ts`, `tests/sim.test.ts`.
- `createWorld(seed: string, settings?: Partial<Settings>): World` and `stepWorld(world: World): void` in `sim.ts`.
- Each tick: update food, scent, calls, effects; build spatial hashes; for each creature sense
  (BRAIN_INPUTS order; vision limited by sense range and fov, angles -1..1 relative to heading),
  `think`, act; then resolve deaths and births; records; `updateSpecies` periodically; stats every STAT_INTERVAL.
- Energy: basal cost rising with size, speed, sense and brain use; movement cost ~ size*speed^2; temperature
  mismatch with `thermal` drains energy/health; water slows and costs more; rock blocks.
- Eating: plants suit low diet, meat suits high diet (efficiency curves); toxicity damages health unless resisted.
- Attack: in reach, damage by size and diet; kin ganging up adds damage; kill leaves meat; victim bites back a little.
- Breeding: energy threshold and cooldown; asexual splits; sexuality>0.5 requires a nearby willing mate
  within choosiness distance (crossover + mutate). Child near parent. Respect maxCreatures.
- Share: transfer energy to an adjacent creature. Call: add Call (costs a little). Scent: deposit.
- Death: starved, old age (lifespan), eaten, poisoned, exposure; corpse meat; lineage updated; prune lineage
  to living creatures plus ancestors up to 5 generations plus at most 500 recent dead.
- Emit events (birth, death, kill, firsts, share sampled, record, population milestones).
- If population is 0 the world keeps stepping (plants grow) with no errors.
Tests: determinism over 500 ticks; scripted situations for eating, poison, attack/kill/corpse, asexual and
sexual birth, cap, starvation, protected never dies, blocked by rock, extinction is safe, no NaN after 2000 ticks.

## Task 7: God commands, absurd events, save and replay
Owns `src/sim/{commands,disasters,save}.ts`, call sites in `sim.ts`, `tests/commands.test.ts`.
- `applyCommand(world, command)`: all Command types; clamp values; ignore dead or unknown ids; push to
  commandLog with world.tick; emit 'god' (detail = type); add lightning/meteor effects. 'clone' and 'spawn'
  respect maxCreatures. 'pair' produces a child of the two regardless of distance.
- `disasters.ts` `maybeRandomEvent(world)` called from stepWorld when settings.randomEvents: rare meteor,
  visiting goose (wanders, pecks creatures; cause 'goose'), suspicious soup (spawns, boosts mutation of
  eaters), rain (plant boom). Use the sim RNG.
- `save.ts`: `serialize(world): string` (with version), `deserialize(json): World` throwing Error with a
  readable message on bad input (validate shape, not just JSON), `replay(seed, initialSettings, log, untilTick): World`.
Tests: each command; dead id ignored; save/load then step equals uninterrupted run; replay with a command log
equals the original run; garbage and wrong-version imports rejected.

## Task 8: App wiring, balance, end to end
Owns `index.html`, `src/main.ts`, `src/app/*`, `tests/balance.test.ts`, `README.md`.
- Game loop with fixed tick accumulator and per-frame time budget; turbo renders a few times a second.
- Controller implementation; commands applied between ticks; canvas mouse tools, pan, zoom, follow.
- IndexedDB autosave and restore; export/import; new world.
- Headless balance check on several seeds: population survives 30k ticks, average meals per creature
  rises, more than one species appears. Tune constants until true.
- Drive in a real browser: every tool, tab and speed; no console errors.

## Outcome
- 263 tests, typecheck and build pass. Checked in headless Firefox (not Chrome).
- 8 seeds x 30000 ticks with random events: all survived; 19-158 carnivores; 7-13 species of 5+ members;
  save round-trip continued identically.

## Follow-ups
- Sexual lineages rarely establish (0-21 creatures at 30000 ticks in the runs above).
- Balance relies on two nudges that can be removed: two-parent children get 1.7x the energy given
  (`HYBRID_VIGOUR`), and some ancestors start omnivorous or sexual.
- Turbo is limited to roughly 150-400 ticks/s; moving the sim into a Web Worker would keep the UI smoother.
- Replay from seed and command log exists in code and tests but has no button.

## Addendum (2026-12-20): brutes, darts and giant food

Requested after release; design choices were confirmed with the user: present at world start plus god tools,
hard-wired instincts, near-immune brutes, breeding with caps (3 brutes, 45 darts); giant ham slab (god tool and random
event, rots in about two days) and giant cabbage (god tool, regrows), sharing one "giant food" mechanism.

- `Creature.form` (`blob | brute | dart`) and `Species.form`; `src/sim/forms.ts` holds the instincts and constants.
- `Food.giant` (`slab | cabbage`), `giant` command, `arrival` event kind, narrator lines and art for each.
- Tuning: three darts beat a brute about 83% of the time; one or two never do. Brutes stop hunting when fed (75%).
- Tests: `tests/forms.test.ts` (22). Whole suite: 285 pass.

### Titan and bigger giant food (2026-12-21)
- Form `titan`: size pinned to 5 (beyond the size gene's range, so the save check allows it), 30% upkeep, immune to
  exposure and to anything smaller, never breeds, cap 2; stomps brutes, which flee from it. God tool plus random arrival.
- Giant food doubled in radius (52) and energy (slab 1800, cabbage 1000); detailed art with bite marks, steam, flies,
  dew and visitors. Tests: 296 pass.
