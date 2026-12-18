# Architecture notes

Greenfield project (empty folder). Environment: Node 22.20, 16 cores, 62 GB RAM; no Rust/Go/Godot.

- Scale: 700 creatures with a 20-input, 10-hidden recurrent, 8-output net is 380 weights each,
  about 270k multiply-adds per tick. Plain JS handles this comfortably; neighbour search
  must use a spatial hash (all-pairs would be about 500k pairs plus food).
- Persistence: 700 x 380 weights as JSON is several MB, over the usual 5 MB localStorage quota,
  so autosave uses IndexedDB.
- Determinism: a single-number RNG state (mulberry32) stored in World saves trivially.
  Math.sin/cos/log can differ between JS engines, so exact replay is guaranteed per engine only.
- Recommendation: Vite + TypeScript + Vitest, Canvas 2D, no runtime dependencies.
