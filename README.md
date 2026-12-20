# Wobblelands

A top-down evolution simulator where you are a meddling god. Small animals with neural-network
brains eat, fight, court, call and die while a deadpan narrator reports on them. New species
appear and vanish on their own; you poke at things.

**[▶ Play in your browser](https://cmdjc.github.io/wobblelands/)**

Stack: TypeScript, Vite, Canvas 2D (all art drawn by code), Vitest. No runtime dependencies.

## Run

Needs Node.js 22.12 or later.

```
npm install
npm run dev        # dev server (http://localhost:5173)
npm test           # unit tests (Vitest), including headless balance runs
npm run typecheck
npm run build      # typecheck + production build into dist/
```

## Controls

| Input | Effect |
| --- | --- |
| Left click | Use the chosen god power (with Inspect: select a creature) |
| Left drag | Pan (Inspect); keep dropping food or painting terrain |
| Right or middle drag | Pan with any tool |
| Mouse wheel | Zoom at the cursor |
| Space | Pause or resume |
| 1 to 5 | 1x, 2x, 4x, 8x, turbo (0 pauses) |
| Esc | Cancel a match, or deselect |

The left bar holds the god powers, landscaping brushes and laws of nature. The right panel
inspects a creature and shows species, the tree of life and graphs.

## Saving

The world autosaves in the browser about every 20 seconds and when you leave the page, and is
restored next time. Export and import move it around as a JSON file. A seed plus starting
settings recreates the same starting world.

## Layout

```
src/sim/      pure, deterministic simulation over a plain-JSON world
src/core/     types, config, seeded RNG
src/flavor/   names and the narrator
src/render/   canvas renderer
src/ui/       panels, toolbar, graphs, tree of life
src/app/      game loop, input, storage
tests/        Vitest tests
docs/         spec, research notes, plan
```

## Deployment

A GitHub Actions workflow (`.github/workflows/pages.yml`) deploys the game to GitHub Pages on each push to `main`. It runs the tests and the build first.

## License

Wobblelands is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
