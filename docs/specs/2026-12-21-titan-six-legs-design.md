# Longer six-legged titan, fort clear of its features: design

Status: approved answers (2026-12-21), queued behind the cabbage defences stage (both touch src/render/creature.ts).
**(user)** = user answer; **(call)** = my proposal.

## What the user decided
- Body: **oval, about 1.5x longer than wide**; head at the front, tail at the back. **(user)**
- Legs: **six legs in three pairs, alternating tripod gait** (insect-like); **dust puffs and a faint screen shake when it
  steps** (bigger titans rumble more). **(user)** Legs keep the chunky toed style, scale with titan size (**call**).
- Fort placement: sits on the **middle of the back; face and tail stay clear; bigger forts get small walkways up to the
  tail and to the front** (so the fort grows toward both ends as walkways, not as a wider block). **(user)**
- Fort size: **capped to the middle part of the back** (about the middle half of the body length); more blocks stack
  taller, with more towers and walkways, not wider. **(user)**

## Implementation notes (calls)
- Titan body radius semantics: today `radiusOf(genome) = 9*size` is a circle used by eating reach, stomp reach, picking,
  culling and fort-seat positions. Keep it as the collision/reach radius (the half-LENGTH of the oval, or the existing radius
  with a drawn length of 1.5x? pick one: simplest is keep the sim radius unchanged and draw the oval with half-length =
  radius and half-width = radius/1.5, so no sim rules change). Riders' seats stay inside the oval's back, clear of the head.
- Heading: the oval is drawn along the creature's heading (the existing drawing already rotates by heading).
- Legs: 3 pairs along the body, tripod gait from `pose.phase`; stepping triggers dust effects at the foot positions at a
  rate limited per titan (visual only: do NOT touch sim; the dust is a render-side particle or use existing 'dust' effects
  pushed by the sim only if deterministic and cheap, preferably render-only). Screen shake: a small camera offset scaled by
  nearby titan size, render-only, off if the titan is off screen, and respect a reduce-motion/quality setting if one exists.
- Fort drawing: scale cap = fraction of body length; walkways = narrow plank strips from the fort to the head end and tail
  end, growing with block count, passing beneath eyes and clear of them.
- Tests: no-throw renders for sizes 3..25 at all lods with and without fort and riders; geometry test that the fort rectangle
  plus walkways never overlaps the face (eye) region and tail root; riders seats clear of the face; pick radius unchanged.
