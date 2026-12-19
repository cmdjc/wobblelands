# Wobblelands

A top-down evolution simulator where you are a meddling god. Small animals with neural-network
brains eat, fight, court, call and die while a deadpan narrator reports on them. New species
appear and vanish on their own; you poke at things.

## Run

    npm install
    npm run dev        # then open the printed address
    npm run build      # static site in dist/ (serve it, e.g. npm run preview)
    npm test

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
