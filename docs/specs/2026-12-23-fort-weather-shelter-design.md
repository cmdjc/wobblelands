# Fort weather shelter (design)

Status: agreed with the user 2026-12-23, built (src/sim/shelter.ts). Build after the rival balance branch merges (both touch crew.ts / decor.ts).

## Goal
Builders and forts adapt to heat and cold. The user said "builders die at extremes", so protection is strong.

## Decisions
- **Builder reactions:** seek shade or shelter (hot: shaded corners and towers; cold: near campfire or gatehouse) and change work habits (rest in shelter at extremes; maintenance and farm jobs pause, haul still runs; work resumes in mild weather).
- **Fort adaptation:** awnings in heat, roofed huts with chimney smoke and stoves in cold. Not chosen: visible snow/frost look, gardens reacting (gardens may still be drawn as usual).
- **Trigger:** follows the season. Awnings go up when hot and come down when mild; roofs and stoves go up in cold and come down in spring.
- **Cost:** builders spend a few fort blocks each time, so shelter competes with fort growth.
- **Gate:** forts from 12 blocks. Cover grows with fort size, up to about half the deck.
- **Strength:** a fully sheltered rider takes about 10% of the temperature cost (near immunity); partial shelter scales between. Stacks with the existing RIDER_SHADE 0.5.
- **Not in scope:** gear on builders, a dedicated shelter crew job, tribe differences.

## Notes for the builder
- Pure and deterministic; no new RNG. New world fields optional with defaults on load.
- Reuse decor.ts conventions (night/season helpers, draws nothing below zoom 0.12).
- Add narrator lines, deadpan.
