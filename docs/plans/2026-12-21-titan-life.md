# Titan mobs, lifecycle and the grandfather titan: Implementation Plan

Status: draft awaiting design approval (2026-12-21). Spec: docs/specs/2026-12-21-titan-life-and-mobs-design.md

## Progress
- [x] Stage 0 (first): Smooth movement: measure then fix jitter, stop-go and circling; majestic titan strides. See docs/specs/2026-12-21-smooth-movement-design.md (done: turn limits + momentum + thrust ramp in `live()`, committed titan goals, hunger hysteresis, guard patrol; jitter down 70-99% for every form, titan jitter 0.22 -> 0.001; metrics in src/sim/motionstats.ts)
- [x] Stage 1: Titan aging (longer life, grow with age), names, breeding with baby titans, cap 4 (done: lifespanTicks x2 = ~24000, size = base x (1 + 0.5 x age/lifespan) every 50 ticks via baseSize, 40 titan names, breeding in src/sim/titanlife.ts: size >= 6 (not 8: a default titan only reaches 7.5), age >= 30%, energy and health >= 80%, 5 crew, 6000 gap, 30% energy cost, baby 'Little X' at size 3; FORM_CAP.titan = 4. Fort-loading diagnosis: see the stage report; no code fix needed)
- [ ] Stage 2: Carnivore packs and titan hunters arrival, tuned to a few kills per long game
- [ ] Stage 3: Handover of fort and crew to another titan; grand corpse, monument, legacy (encyclopedia)
- [ ] Stage 4: Grandfather titan: eligibility, 37 size, many forts and big crew, forest on its back, legendary death

## Global constraints
`src/sim` deterministic; plain JSON; old saves load; tests, tsc and build pass before each merge; balance runs of 3 seeds
x 12000 ticks after each stage.

## Added after the titan stages (queued)
- [ ] Stage 5: Builder crews with jobs (maintain, farm, haul) in teams of 3 to 5 with a foreman
- [ ] Stage 6: Long forts that fit the titan's body (rectangle along the spine, tapered, many keeps, sway with the gait)
See docs/specs/2026-12-21-builder-crews-long-forts-design.md.
