# Titan mobs, lifecycle and the grandfather titan: Implementation Plan

Status: draft awaiting design approval (2026-12-21). Spec: docs/specs/2026-12-21-titan-life-and-mobs-design.md

## Progress
- [x] Stage 0 (first): Smooth movement: measure then fix jitter, stop-go and circling; majestic titan strides. See docs/specs/2026-12-21-smooth-movement-design.md (done: turn limits + momentum + thrust ramp in `live()`, committed titan goals, hunger hysteresis, guard patrol; jitter down 70-99% for every form, titan jitter 0.22 -> 0.001; metrics in src/sim/motionstats.ts)
- [x] Stage 1: Titan aging (longer life, grow with age), names, breeding with baby titans, cap 4 (done: lifespanTicks x2 = ~24000, size = base x (1 + 0.5 x age/lifespan) every 50 ticks via baseSize, 40 titan names, breeding in src/sim/titanlife.ts: size >= 6 (not 8: a default titan only reaches 7.5), age >= 30%, energy and health >= 80%, 5 crew, 6000 gap, 30% energy cost, baby 'Little X' at size 3; FORM_CAP.titan = 4. Fort-loading diagnosis: see the stage report; no code fix needed)
- [x] Stage 2: Carnivore packs and titan hunters arrival, tuned to a few kills per long game (done: src/sim/packs.ts. Hungry (<45%) carnivores within 800 of a titan's edge form a pack when there are max(5, ceil(0.7 x mobNeeded)); 900-tick commitment, leave when sated (>75%), pack falls apart under 3, 3000-tick cooldown per titan. Hunters: 4% per 300-tick check once a titan is 3000+ ticks old and nobody is hunting; 1.5 x mobNeeded (12..30) boosted blobs, 3000-tick lives, never breed, 2400-tick hunt. Pack members only bite once the mob touching the titan is big enough, and a titan bitten empty dies 'mobbed'. About 0.7 mob deaths per 12000 ticks over 6 seeds. Side fixes: titan movement cost x0.15 (small effect: the basal upkeep is what drains) and hungry titans with 20% energy still go to and load a ready fort)
- [x] Stage 3: Handover of fort and crew to another titan; grand corpse, monument, legacy (encyclopedia) (done: a dying titan (health <= 8%, age >= 98.5% of life or energy <= 3%) hands its fort and crew to the nearest free titan within 1500 units, else topples as before (src/sim/crew.ts updateHandover); a titan's corpse is one meat food of 4000 x size energy, rots at energy/6000 x the season rot rate (never in the cold), doubles plant growth within 300 units for 3000 ticks, at most 6 carcasses; a monument site (world.monuments, 8 at most) is marked where any titan dies and builders within 900 units raise it from 24 + 2 x size blocks (forts needing blocks come first, given up on after 6000 ticks); world.titanRecords (40 at most) feed a hall of fame in the encyclopedia and the inspector. About 1 handover and 1 titan death per 6 seeds x 12000 ticks: the default world has a single titan, so handovers need a second titan)
- [ ] Stage 4: Grandfather titan: eligibility, 37 size, many forts and big crew, forest on its back, legendary death

## Global constraints
`src/sim` deterministic; plain JSON; old saves load; tests, tsc and build pass before each merge; balance runs of 3 seeds
x 12000 ticks after each stage.

## Added after the titan stages (queued)
- [ ] Stage 5: Builder crews with jobs (maintain, farm, haul) in teams of 3 to 5 with a foreman
- [ ] Stage 6: Long forts that fit the titan's body (rectangle along the spine, tapered, many keeps, sway with the gait)
See docs/specs/2026-12-21-builder-crews-long-forts-design.md.
