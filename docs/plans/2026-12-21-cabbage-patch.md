# Growing cabbages, vines and the cabbage patch: Implementation Plan

Status: draft, awaiting design approval (2026-12-21)

> Execution: dev-workflow; each stage reviewed and merged before the next. Spec: docs/specs/2026-12-21-cabbage-patch-design.md

## Progress
- [x] Stage 1: Growing cabbages (age, size, food, bites, regrowth, art detail) and the Fertiliser tool (merged; 532 tests; finding: blobs eat all cabbages before they grow in default worlds, defences in Stage 3b should fix)
- [x] Stage 2 (now built after Stage 4): Vines and baby cabbages, separate cabbage cap
  - Stage 2 built: `src/sim/vines.ts` (VINE_GAP 300, creep 150 ticks, length 200..400, spread >= 1 rad, tip clear of other
    cabbages by 60 and on land), `Food.vines?`/`Food.parent?`, MAX_CABBAGES 60 separate from MAX_GIANTS 12 (slabs), `vine` event,
    `drawVines`. Balance (3 seeds x 5000 ticks, 4 fertilised cabbages): cabbages peak 11-14, babies 9-12, but herds eat them all by
    ticks 3000-5000, so spread shows without taking over; patch and mother (Stage 3, 4b) are what should make it last.
- [x] Stage 3: Cabbage-patch terrain, seedlings, climate, leaf blocks for builders and magpies
  - Stage 3b built (leaf blocks): `BLOCKS` = wood, stone, leaf; `Fort.leaf?` optional (absent = 0, so old saves load unchanged); builders cut leaf on `patch` cells (old stone rule first, else the kind the fort has fewest of among those in reach), the crew market makes leaf beside patch, magpies steal the kind a fort has most of, wall/keep/tower art mixes colours by composition (`pieceKind`). Tests in `tests/leaf.test.ts`.
- [x] Stage 4 (ORDER: build next, before Stages 2 and 3; user chose defences first): Defences: cabbage guards (new tiny species), thorny leaves scaling with size, titans are friends; and the mother cabbage (12x, names, vines/patch spread from it, landmark for titans and builders). NOTE: consider doing the defences before Stage 2 so cabbages survive long enough to spread
  - Stage 4a (defences) built: new form `guard` (`src/sim/guards.ts`, `FORM_CAP.guard` 24), thorns, `Creature.home`, death cause
    `pricked`, event kind `guard`, god tool Guards. Mother cabbage is NOT built yet (still Stage 4b, after patch). Numbers
    changed from the (call) values: GUARD_BITE 0.1 -> 0.25 and THORN_DAMAGE 0.01 -> 0.03 (full-size cabbages with the originals
    lasted 146-1734 ticks; now 183-3479, 9 of 12 beyond 1500). Builders and magpies are neutral (they can still eat a defended
    cabbage down quickly; two of twelve died within 200 ticks that way). Babies (age 0) still last only 185-759 ticks.
    Thorns cannot kill blobs on their own: a blob below 40% health stops eating, so guards do the killing.
  - Stage 4b built (mother cabbage): `src/sim/mother.ts`, `Food.mother?`/`name?`, event `mother`, size 3 -> 12 over 3600 ticks (radius 624), cap 1000*size^2*0.5 (never under 9000), bite cap 12 a tick, up to 6 vines (300..700, gap 150, spread 0.6 rad), 8 guards, patch reach 8 cells / revert 400 measured from a size-3 rim (not her 624 body, which would cover most of the world), titans lean within 1600, forts start within 300 of her rim. Natural promotion at day checks (tick % 300), Fertiliser on a full-size cabbage promotes. Balance (3 seeds x 5000, 12 fertilised cabbages): a mother appears at tick 300 in all three, lasts 1000-2500 ticks, sometimes growing to size ~10 before being eaten, new ones appear from survivors; blobs 424/609/492 at 5000 (control 351-417), patch peak 118-237, builders up to 30 with leaf 37-56 in forts.

## Global constraints
`src/sim` pure and deterministic; plain JSON; old saves load; `npm test`, `npx tsc --noEmit` and the build pass before every merge.

## Stage 1
Food.age, size function and constants (export `cabbageSize(age)`, `cabbageCap(size)`), eating and regrowth scaled by size,
renderer scales radius and detail layers, picking/culling/eat reach use the grown radius, `fertilise` command + tool +
narrator + save, tests incl. replay, saved ages, old saves.

Stage 1 note: `Food.age` already existed (ticks, all food), so it drives cabbage size directly; save validation now makes it
optional (missing reads as 0). GROW_TICKS = 1800 (a day is 300 ticks). Vision, nearFood and titan grazing use the grown edge
(`cabbageExtra`); regrowth runs up to `cabbageCap(size)` and only while energy is below it.

## Stage 2
Vines data + creep + sprouting, MAX_CABBAGES = 60 (separate from MAX_GIANTS), vine drawing, tests, performance check at 60 cabbages.

## Stage 3
'patch' terrain (types, save, painter palette, renderer), spread/revert rules, plant growth and temperature effects,
seedlings, 'leaf' block (builders gather on patch cells, fort art, magpies), tests, balance runs.

> Stage 3a note (patch terrain, done in its own branch): `patch` terrain, spread/revert (`src/sim/patch.ts`), growth x1.6,
> seedling look, climate and stress, paint tool entry, narrator `patch` event are built. Still to come: leaf blocks for
> builders and magpies, the mother cabbage, seasons.
