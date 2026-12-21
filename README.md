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

A cabbage never stops growing. It starts at that size and swells over about six days to three times as wide, gaining
extra leaf layers, dew and visitors on the way. A bigger cabbage holds more food (about nine times as much when fully
grown), gives bigger bites and regrows more slowly. The **Fertiliser** tool jumps a cabbage straight to full size.
In a crowded world the herds will often eat a cabbage down long before it gets there.

A grown, well-fed cabbage (60% of full size, 70% of its energy cap) sends out a **vine** about once a day, up to three,
each 200 to 400 units long. The vine creeps along the ground for about half a day and a baby cabbage sprouts at its tip, on
land and clear of other cabbages. The vine stays drawn until its parent is eaten away. Fertiliser starts two vines at once.
Cabbages have their own limit of 60 (the ham slabs keep theirs, 12).

Big cabbages now fight back. From size 1.5 a cabbage hatches **cabbage guards**, tiny armoured bugs in green helmets that
live on it, one every half a day up to four on a full-grown cabbage, and bite any blob that dawdles in its zone. The
bigger the cabbage, the harder they bite. Its outer leaves grow thorns (from size 1.6 you can see them) that prick
whoever eats from it, a little more the bigger it gets. A badly hurt blob stops eating and backs away. Baby cabbages have
neither, titans are friends and get neither bites nor pricks, and builders and magpies are left alone. A guard dies if its cabbage is eaten away.
The **Guards** tool drops two of them by the nearest cabbage. Even so a hungry herd can still eat a cabbage down, given a few days.

Where three or more big cabbages (size 1.5 or more) stand close together, the grass around them slowly turns into
**cabbage patch**: a lush, bluish dark green. About once a day each grass cell within three cells of such a group has a
one in four chance of changing; patch with no cabbage within five cells reverts to grass at a one in seven chance a day.
On patch plants grow and regrow 1.6 times as fast (some show as baby cabbages), the air is a little milder and
temperature stress costs 40% less. The **Cabbage patch** paint tool lays it down by hand, but it still reverts when no
cabbage is near.

Each patch can crown one **mother cabbage** (three in the world at most). A fully grown cabbage with five or more patch
cells within five cells of it, 800 units from any other mother, is picked once a day (the oldest, nearest the heart of the
patch), or you can click a cabbage that is already full size with the **Fertiliser** a second time. She is given a name
("Big Gerald", "Her Majesty Cabbagina"...) and the narrator announces her. Over the next twelve days she swells to 12 times a new
cabbage's width (a radius of 624), holding up to 72,000 energy and regrowing very slowly. No eater can take more than 12 a
tick from her, so she feeds a herd for days. She grows up to six vines of 300 to 700 units, more often, keeps eight guards,
spreads the patch further (as three big cabbages) and wears a gold crown and a red pennant. Titans lean towards the nearest
mother and builders start their forts beside her. When she is eaten away the narrator says so.

The **Titan** is a giant, gentle blob with too many eyes, a mossy back and warts. It grazes (giant cabbages first),
and stomps any brute that comes near, so brutes keep their distance. It moves with slow, steady strides: it picks a far
destination (a cabbage or mother when there is one), walks there in a wide smooth arc at a cruising pace, then stands and grazes
for a while before choosing another; heavier titans turn more slowly. Every creature now turns gradually (a turn limit per form, with
a little momentum) and speeds up and slows down smoothly, while the evolved brains still decide where to go. Ordinary bites do nothing to it: only a **mob**
of about ten hungry carnivores, brutes and other desperate creatures biting at once will wear it down. Titans do not
breed and there are at most two. Use the Titan tool, or wait for one to wander in when there is none. In the
inspector a **size slider** makes a titan from a little bigger than a brute to five times today's: bigger titans
are slower, hungrier, tougher (and need a bigger mob), stomp harder, and can carry bigger forts with more cannons.

## Builders, forts and walking castles

The tiny, hard-hatted **builders** fetch wood from forests and stone from rocky ground, or take blocks from loose
piles, and stack them into a **fort**. A fort grows block by block, and builders inside its shelter ring take
much less damage and cannot be picked on. Five builders start in a new world (at most 30), and they eat plants and split
when fed. The **Builders** tool drops a crew of three and the **Blocks** tool drops a pile of wood and stone.
On cabbage patch they also cut **cabbage leaf**, a third block kind that makes green walls. A builder picks wood, stone or
leaf, whichever kind the fort has fewest of among those in reach (the old rule that wants stone while the fort has less
than half as much stone as wood still comes first). Magpies steal leaf like any block.

Once a fort has twelve blocks a free titan walks over, stands still for about five seconds and lets the crew heave it
aboard. From then on the fort is a **walking castle**: it rides on the titan's back and keeps growing as the crew
collect wood and stone wherever the titan stands on or beside forest or rock. The two need each other.

- The crew feed and mend the titan and make it a fifth faster. A titan with no crew slowly fades.
- Builders that stray away from a titan or a fort burn energy faster and cannot breed.
- Creatures, the goose and meteors cannot touch a fort that is aboard, or its crew. God powers still work.
- **Cannons**: one for every eight blocks, up to one more than the titan's size. Each fires every 1.5 seconds or so at
  the nearest brute or hungry carnivore near the titan (not ordinary grazers, darts or builders).
- **Toppling**: if a titan carrying a fort dies, from anything, the fort comes apart into loose piles of blocks, the
  crew tumble out hurt (but never killed by the fall), and the builders start collecting the pieces to build again.

## Magpies

**Magpies** are small blue-black birds with a white belly, a long tail and an orange beak, and they are thieves. A magpie
lifts one block at a time from a loose pile or from a fort left standing on the ground (never from one a titan is
carrying or loading, and not from a fort with fewer than three blocks), flies it to a **nest** within about 300 units and
sets it down there as a new pile. A magpie with nothing in sight to steal drifts towards the nearest robbable pile or fort anywhere on the map. The builders will notice sooner or later, and carry it back. A fort that is robbed down
to nothing stays where it is as an empty site. Magpies never bite, they flee from carnivores and brutes, and a hungry one
eats plants and nothing else. Three start in a new world (at most 12), and they split when fed. The **Magpies** tool
releases a pair, and a pair may wander in when there are none. They are small enough for a brute or a carnivore to eat,
but cannons never fire on them.

## Seasons

The world has a slow year of 8 days (2400 ticks): spring, summer, autumn, winter. A season clock in the top bar shows the season, a word for the temperature and how far through the year you are. The season adds up to 0.3 to every temperature in summer and takes it away in winter, on top of the Temperature setting and each region's own climate. Nothing to set and nothing to paint: it is a selection pressure, so creatures with the wrong thermal gene have a bad time in the wrong season.

- **Meat and corpses**: below -0.25 they do not rot at all (frozen meat shows a pale blue glaze); up to 0.15 they rot at the old rate; from there they rot faster and faster, four times as fast from 0.55. The temperature is the local one, so the cold west keeps meat and the hot east loses it quickly.
- **Plants** wilt in heat (growth falls from 0.3 to 40% at 0.6, and plants go a little yellow) and grow a bit slower in deep cold. Creatures take 30% more temperature stress above 0.4.
- **Frost** creeps out of the tundra in cold spells (grass and forest beside tundra freeze, a few cells over a winter) and thaws back when it warms. **Desert** creeps out of desert in heat (grass and swamp beside it) and retreats when it cools. **Lakes** slowly evaporate from the edges in hot summers in the hot half of the map (to swamp, then grass); only your landscaping tools put water back. Each cell remembers its original biome, rock and cabbage patch are never touched, no biome drops below 6 cells, and what you paint becomes the new original.
- The screen gets a faint blue-white tint in winter and a warm one in summer, snow flecks along the tundra edge and a heat haze over the desert; the narrator announces each season, the first frost and the first drying lake.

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
