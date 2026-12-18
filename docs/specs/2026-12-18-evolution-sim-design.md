# Wobblelands: a meddling god's evolution simulator

Top-down 2D land ecosystem in the browser. Little animals with mutating neural-network
brains eat, fight, court, call, and die. You are a god who pokes things. A deadpan
documentary narrator reports what actually happens. ("Wobblelands" is a working title.)

## Why
A toy to watch and meddle with that is deep enough to surprise (behaviour and species
emerge rather than being scripted) and slightly funny about it.

## Decided by the user
- Role: meddling god. Life evolves on its own; the player pokes it.
- Evolution: brains (small neural net) and bodies (genes).
- Platform: browser, TypeScript.
- Setting: land ecosystem with distinct regions (warm, cold, rich, barren, toxic) and barriers.
- Food: plants, other creatures, corpses, toxic food (resistance can evolve).
- Reproduction: starts as splitting; lineages can evolve sexual reproduction with mate choice.
- Population: hundreds (300-800).
- Senses/actions beyond seeing, moving, eating, breeding: smell trails, calls, memory, social acts.
- Inspector: live brain diagram, genes, vision rays, ancestry.
- New world: clueless random ancestors.
- God powers (all four): create/destroy, shape land, tweak rules, selective breeding. Free sandbox.
- History: population graphs, tree of life, species encyclopedia.
- Persistence: save/load plus shareable seed with exact replay.
- Humor: documentary narrator, silly names and obituaries, silly visuals, absurd events.
- Text: hand-written templates, offline. Art: chunky cartoon vector. Time: pause to turbo.

## Decided by the builder (user delegated the rest)
- Narrator voice: deadpan nature documentary.
- Name: "Wobblelands". Original art and text only.
- Canvas 2D, no UI framework. Vite, TypeScript strict, Vitest.
- Sim runs on the main thread in fixed ticks with a per-frame time budget; turbo skips
  most drawing. No Web Worker in v1.
- Determinism: one seeded RNG stored in the world; no `Math.random` or clock reads in
  `src/sim` and `src/core`. Player actions are commands applied at tick boundaries and
  logged, so seed + settings + command log replays exactly (same browser engine).
- Autosave to IndexedDB (worlds exceed localStorage limits); export/import as JSON.
- Desktop-first; usable down to about 900px wide.

## Parts
- `src/core`: types, RNG, constants. No dependencies.
- `src/sim`: pure, deterministic, no DOM. Genome, brain, species, environment, step, commands, save.
- `src/flavor`: pure text: names, narrator, obituaries.
- `src/render`: draws a `World` onto a canvas. Reads only.
- `src/ui`: panels and controls. Reads `World`, emits `Command`s.
- `src/app`: game loop, wiring, persistence.

## Success
- A fresh world usually develops competent foraging within several thousand ticks at 4x-turbo.
- Over longer runs the population persists, traits drift by region, and multiple species appear.
- Predation, scavenging and toxin resistance are possible and observable.
- 600 creatures render at 30+ fps at 1x on the user's machine.
- Same seed and command log produces an identical world state.

## Non-goals
Modular body parts, multiplayer, live AI text, mobile/touch, sound, 3D.

## Approaches considered
1. Plain TypeScript + Canvas 2D (chosen): no runtime dependencies, fine for hundreds of creatures.
2. PixiJS/WebGL: more headroom, but procedural wobbly creatures are harder and hundreds don't need it.
3. Web Worker simulation: smoother turbo, but state copying and command plumbing add bugs. Possible later, since `src/sim` has no DOM dependency.
