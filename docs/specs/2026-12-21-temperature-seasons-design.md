# Seasons and temperature change: design

Status: draft; the user asked to be asked questions now and to implement later (2026-12-21). **(user)** = user answer;
**(call)** = my proposal.

## Intent
The world's temperature changes over time. Deep cold stops meat rotting and lets tundra creep out; heat makes meat rot
fast, lets desert creep out, evaporates lakes and wilts plants.

## What the user decided
- Driver: **seasons that cycle slowly**, a long "year" of several days with a deep winter and a hot summer, by themselves.
  **(user)** (The ice-age/heat-wave events, a global slider and a local Sun/Chill tool were offered but NOT chosen: out of scope.)
- Rot: **stops below freezing, fast when hot**, from the local temperature of the spot (region climate + season). Below a cold
  threshold rot is zero, meat and corpses keep indefinitely; between the thresholds it rots at today's rate; when hot up to
  about 4x faster. **(user: shape; call: thresholds and 4x)**
- Tundra: **frost creeps in from existing tundra**: in cold periods grass and forest cells beside tundra slowly turn to
  tundra; when it warms they thaw back (reversible). **(user: "creeps from existing"; call: reversible retreat)**
- Heat: **desert creeps out from existing desert** (grass and swamp near desert dry into desert, quickly, retreating when
  it cools); **lakes slowly evaporate from the edges** (water cells next to land dry to swamp then grass in long heat);
  **plants wilt and creatures overheat faster** in heat. **(user)** Refill of lakes by cold or rain was offered and NOT chosen:
  **(call)** evaporation is reversible only through the existing rain event and the god's landscaping tools.

## Constraints and calls
- Existing: `temperatureAt(terrain, x, y, shift)` in src/sim/terrain.ts with a west-east gradient and per-biome offsets;
  `Settings.temperature` shift exists; creatures have thermal tolerance genes and exposure stress. Seasonal offset adds to
  the shift: `season(tick) = A * sin(2*pi*tick/YEAR)` with YEAR about 8 days (2400 ticks) and amplitude A about 0.35 **(call)**.
- Terrain changes must be cheap and deterministic: update a few random cells per tick, using the world RNG, never scan the
  whole map per tick. Reversible transitions use a stored "original biome" grid so thaw and rewet restore the first
  terrain, not a guess. Save format: optional new grid, old saves default to "current terrain = original".
- Never overwrite rock; keep at least some of each biome (floor) so no biome vanishes; the narrator announces season
  changes ("winter has arrived") and shows the season/temperature in the HUD.
- Rendering: tint the world slightly (blue in winter, warm in summer), snow speckles on frozen tundra edges, heat shimmer, and
  shrinking water edges. A HUD indicator.

## Second round (user answers)
- Severity: **noticeable but survivable** by default. **(user)**
- Controls: **a season clock in the top bar** (season name, temperature, progress through the year); no settings sliders or
  god tools for seasons. **(user)**
- Evolution: **seasons are a selection pressure**; no migration or hibernation code; the encyclopedia may mention it. **(user)**
Status: design complete, implementation deferred until the user says to build it (after the cabbage work).
