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

## Brutes, darts and giant food

Besides the evolving blobs, every full-size world starts with one boxy **brute** and two packs of three
triangular **darts**. They follow fixed instincts layered over the usual brain:

- A brute eats anything smaller than itself, and until it has eaten its fill. It takes almost no damage from
  ordinary creatures. Only **three or more darts** biting it together hurt it. One or two cannot.
- Darts run from a brute until three of them are together, then charge as a pack. They also keep away from
  carnivores and hungry creatures. A hungry ordinary creature will snap at any dart in reach.
- Brutes and darts breed (at most 3 brutes and 45 darts at once). If either dies out, newcomers eventually
  wander in. The Brute and Darts tools drop more.

The **Ham** tool drops a giant slab of meat (flag included): everyone can feed on it at once, and it rots away in
about two days. A slab also falls from the sky now and then. The **Cabbage** tool plants a giant cabbage that
herbivores nibble a bite at a time and that grows back. Giants are big (about 100 units across) and rich in food, and at most 12 exist at once.

The **Titan** is a giant, gentle blob with too many eyes. It grazes (giant cabbages first), cannot be hurt by
anything smaller, and stomps any brute that comes near, so brutes keep their distance. Titans do not breed and
there are at most two. Use the Titan tool, or wait for one to wander in when there is none.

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
