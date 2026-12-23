# Cannon upgrades (design)

Status: agreed with the user 2026-12-23, not yet built ("implement later").

## Today
All cannons are identical: CANNON_RANGE 220, CANNON_DAMAGE 0.12, CANNON_TITAN_DAMAGE 0.04 (src/sim/cannons.ts).

## Decisions
- **Model:** per-fort tech levels. Each fort has a level per track; all its cannons get it. Optional field on `Fort`, defaulted on load.
- **Tracks:** range, rate of fire (reload), armor plating. Not chosen: ammo types, crew skill.
- **Levels:** 4 per track. Range +15% per level (220 up to about 350). Reload 12% faster per level. Armor cuts incoming titan-cannon damage to the carrying titan by 12% per level (about half at level 4).
- **Cost:** level n costs 3n blocks per track (a maxed track is 30 blocks). Blocks come out of the fort, so it shrinks and may lose cannon slots.
- **Gates:** level 2 from 12 blocks, level 3 from 24, level 4 from 30.
- **Who decides:** builders, from need. The foreman spends spare blocks on the weakest track: armor after taking cannon hits, range and rate after losing a duel.
- **Visuals:** changed cannon looks (longer barrels, brass fittings, different ball colour by level) plus an inspector line listing the fort's levels. No special muzzle flashes.
- **Loss:** captured forts keep half their levels, rounded down. A toppled fort loses everything.
- Not chosen: block-cost-only gating (upkeep, weight); god-given unlocks.

## Notes for the builder
- Pure, deterministic; old saves load (levels default to 0).
- Sim shot origins and the renderer share `fortCannonLayout`; keep that true.
- Apply range to the cannon target query, reload to the cannon cooldown, armor where cannon damage is applied to titans (cannons.ts line ~203).
- Check the interaction with rival balance (crew 6) and capture rules, and re-run balance tests.
