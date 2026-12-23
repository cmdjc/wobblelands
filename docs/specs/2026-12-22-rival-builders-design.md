# Rival builders: design

Status: answers recorded (2026-12-22), queued after Stage 6 (long forts). **(user)** / **(call)**.

## What the user decided
- Arrival: **a rare arrival event, like the hunters** (not a tool, not present from the start). **(user)**
- What rivals do: **steal blocks and ground forts**, **fight with cannons**, **compete for the cabbage patch and resources**,
  and **raid and capture forts**. **(user)**
- Ending: **open-ended, no winner**; tribes can wipe each other out or live side by side, the narrator comments. **(user)**
- Look: **their own titan, own colour, fort already built**, with a banner; two walking castles. **(user)**
- Capture: **by numbers on the ground, or by killing the titan**. A ground fort is captured when the other tribe's builders
  outnumber its defenders nearby. A fort on a titan is lost only when the titan dies, and then the survivors are taken by the
  nearest rival titan using the existing handover system. No boarding parties. **(user)**
- Strength: **an even match with some luck**: same size and rules as the player's tribe. **(user)**

## Calls
- `tribe?: number` on builders, forts, titans (0 or undefined = the home tribe, 1 = rivals); rivals get a hue shift and banner.
- Arrival: rare check like hunters (a titan with a fort and a crew must exist, no rivals alive, ODDS about 1.5% per 300 ticks,
  not before tick 4000); the rival party is a titan (size 5), a fort of about 30 blocks and a crew of 12, arriving from a map edge.
- Cannons: tribes shoot at the other tribe's titans, forts and builders in range (adds a target class; brutes and carnivores stay).
  Friendly fire never. Damage as for brutes, tuned.
- Raids: free builders of one tribe may take blocks from the other tribe's piles and ground forts (like magpie theft, organised).
- Capture: ground fort changes `tribe` when attackers within 200 units outnumber defenders 2:1 for 150 ticks.
- Resources: both tribes use the same sources, patch and cabbages; nothing special, they just compete.
- Rival numbers capped: FORM_CAP.builder shared; the rival crew counts in it; MAX_FORTS shared.
- Narrator: arrival, first raid, first capture, first rival titan death, rival extinction.
- Everything deterministic, plain JSON, optional fields, old saves load; worlds without rivals unchanged.

## Stages
1. Tribe tag, rival arrival, look (colour, banner), friendly-fire rules and target rules for cannons.
2. Raids and theft, ground fort capture, resource competition.
3. Titan-versus-titan fights (cannons at range, stomps, mobs vs fort), handover to rival titans on death, narrator and balance.

## Balance and capture decisions (2026-12-23)
- Rival crew is 6 builders (`RIVAL_CREW`), matching a typical home crew, down from 12.
- Defection: when a fort-carrying titan dies and no free titan can take the fort, the fort topples as always, but surviving
  riders defect to the nearest living enemy-tribe titan within `CAPTURE_REACH` (edge to edge; not dying, not loading), even one
  carrying its own fort, up to its crew cap. Riders flip tribe and join its crew; the taker's fort and carrier are unchanged.
  Riders who do not fit fall with the fort. A free enemy titan is still preferred and takes fort and riders together.
  Same-tribe handover is untouched. Narrator event: `build` / `defected`.
- Arrival odds: `RIVAL_ODDS` raised so about half of natural worlds see rivals within ~15000 ticks (`RIVAL_ODDS` 0.05 -> 0.35 per 300-tick check; 12 seeds x 15000 ticks: 3/12 arrived before, 4/12 at 0.2, 5/12 at 0.35. 5/12 is the ceiling: in the other 7 seeds the arrival conditions never held).
