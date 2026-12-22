# Rival builders plan

Spec: docs/specs/2026-12-22-rival-builders-design.md

- [x] Stage 1: Tribe tag, rival arrival event, colours and banner, cannon target rules
  - Done: `tribe` on creatures/forts/monuments/records (src/sim/tribe.ts), `world.rivals` flag (`rivalsArrivedAt` folded into it), arrival in src/sim/rivals.ts (RIVAL_ODDS 0.015, min tick 4000, edge spot >= 900 from home titans, titan size 5 + 30-block fort + 12 builders), crimson titans/hats/armbands/banners, cannons shoot the other tribe's titans and ground builders (never aboard, never friendly). Tuned: cannon damage to titans 0.06 (0.12 made duels last about 100 ticks). Titans do not seek each other yet (Stage 3).
- [ ] Stage 2: Raids, theft, ground fort capture, resource competition
- [ ] Stage 3: Titan-versus-titan fights, handover across tribes, narrator, balance
