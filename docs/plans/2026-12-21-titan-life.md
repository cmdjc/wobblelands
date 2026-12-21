# Titan mobs, lifecycle and the grandfather titan: Implementation Plan

Status: draft awaiting design approval (2026-12-21). Spec: docs/specs/2026-12-21-titan-life-and-mobs-design.md

## Progress
- [ ] Stage 0 (first): Smooth movement: measure then fix jitter, stop-go and circling; majestic titan strides. See docs/specs/2026-12-21-smooth-movement-design.md
- [ ] Stage 1: Titan aging (longer life, grow with age), names, breeding with baby titans, cap 4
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
