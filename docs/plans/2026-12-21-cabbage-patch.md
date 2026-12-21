# Growing cabbages, vines and the cabbage patch: Implementation Plan

Status: draft, awaiting design approval (2026-12-21)

> Execution: dev-workflow; each stage reviewed and merged before the next. Spec: docs/specs/2026-12-21-cabbage-patch-design.md

## Progress
- [ ] Stage 1: Growing cabbages (age, size, food, bites, regrowth, art detail) and the Fertiliser tool
- [ ] Stage 2: Vines and baby cabbages, separate cabbage cap
- [ ] Stage 3: Cabbage-patch terrain, seedlings, climate, leaf blocks for builders and magpies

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
