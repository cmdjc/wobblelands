# Builder crews with jobs, and long forts that fit the titan's body: design

Status: answers recorded (2026-12-21), queued after the smooth-movement and titan-life stages. **(user)** / **(call)**.

## What the user decided
- New builder jobs: **maintain and repair the fort** (walk around the fort and titan patching damage, visibly hammering and
  carrying on the titan's back), **tend plants and farm the patch** (plant cabbages, water seedlings, helping the mother cabbage
  and the land), **haul resources between ground and titan** (ferry blocks up and food down, with a visible ladder or rope).
  Scouting ahead was NOT chosen. **(user)**
- Motion: **formation: crew works in teams**: crews of 3 to 5 with a foreman who leads them, so work looks coordinated. **(user)**
- Fort shape: **stretch along the spine as a long rectangle**: a big titan carries a long castle with several keeps and a wall
  running its length. **(user)**
- Fort look: **fits the oval and tapers at both ends** (never overhangs the body edge); **keeps clear of the face and tail
  as before** with walkways to both ends; **more keeps and towers as it grows** (a keep, a gatehouse and extra towers spaced along
  its length, with cannons along the whole wall); **moves with the titan's gait** (gentle sway with each stride). **(user)**

## Calls
- Fort footprint becomes a rotated rounded rectangle along the heading with half-length up to ~0.55 of the body half-length
  (face and tail clear zones from titanbody.ts stay), half-width up to ~0.7 of the body half-width, tapered to the oval; extra blocks
  first lengthen the fort, then stack taller. Cannon slots spread along the whole perimeter. Riders' seats follow the new footprint.
- Crews: assign each builder an optional `crew?: number` (team id) and a role (`maintain`, `farm`, `haul`) by team; foreman = lowest
  id; teams of 3 to 5 follow the foreman with smooth steering. Maintenance: a carried fort has a "wear" value (optional `fort.wear`)
  that rises with cannon fire and damage and is reduced by maintainers hammering, affecting nothing critical (visual and a
  small cannon reload bonus when well-kept). Farming: planting baby cabbages near patch cells and mothers (within a cap, using the
  world cabbage cap). Hauling: ground builders carry blocks to a carried fort within reach as "ladder" trips, food to hungry
  builders.
- Depends on smooth movement (stage 0) so formations don't jitter.
