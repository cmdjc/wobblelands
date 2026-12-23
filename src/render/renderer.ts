import { CELL, WORLD_H, WORLD_W } from '../core/config';
import { clamp } from '../core/rng';
import { FORT_GROUND_CAP, fortBlocks, shelterRadius } from '../sim/forts';
import { LONG_LEN_FULL, carriedScale, fortSlot, fortSway } from '../sim/titanbody';
import { lifespanTicks, maxEnergy } from '../sim/lifecycle';
import { CABBAGE_MAX_SCALE, GIANT_RADIUS, MAX_CABBAGE_RADIUS } from '../sim/food';
import type { Creature, World } from '../core/types';
import {
  clampCamera, panBy, screenToWorld, visibleRect, worldToScreen, zoomAtPoint, type Camera, type View,
} from './camera';
import { TAU, drawCreature, drawFightMark, stampCreature, type Hats, type Pose } from './creature';
import { drawEffect } from './effects';
import { MOTHER_VINE_REACH, VINE_REACH, drawCabbages, drawFood, drawVines } from './food';
import { drawMonument, monumentRadius } from './legacy';
import { corpseRadius } from '../sim/food';
import { decorOf, nightness } from '../sim/decor';
import { drawBlockPile, drawCannons, drawCaptureBar, drawFort, drawLoadBar, drawShelter, drawWalkways } from './fort';
import { createGait } from './gait';
import { titanSpeedScale } from '../sim/forms';
import { PUFF_LIFE, createStepFx } from './steps';

/** A fight mark stays over a builder this many ticks after its last blow. */
const FIGHT_MARK_TICKS = 6;
import { cannonCount } from '../sim/cannons';
import { CAPTURE_TICKS } from '../sim/raids';
import { LOAD_TICKS, fortCapacityOf } from '../sim/crew';
import { bodyRadius, pickCreature, visionRange } from './pick';
/** Grime and parasites on a titan are drawn from this zoom in; below it they are too small to see. */
export const GRIME_ZOOM = 0.12;
import { isUnderTitan, titanOrder } from './titanlayer';
import { createSpriteCache } from './sprites';
import { drawHaze, drawSeasonalFood, drawSeasonTint, drawSnow } from './season';
import { climateShift } from '../sim/season';
import { noise, paintMap, terrainKey } from './terrain';

export interface FrameView { selectedId: number | null; showVision: boolean; timeMs: number }

export interface Renderer {
  camera: Camera;
  resize(): void;
  render(world: World, view: FrameView): void;
  screenToWorld(sx: number, sy: number): { x: number; y: number };
  creatureAt(world: World, wx: number, wy: number): Creature | null;
  pan(dxScreen: number, dyScreen: number): void;
  zoomAt(sx: number, sy: number, factor: number): void;
  centerOn(x: number, y: number): void;
}

const TERRAIN_SCALE = 1.5;   // offscreen pixels per world unit
const PICK_SLOP_PX = 6;
const CALL_LIFE = 20;        // ticks over which a call ring fades
const YOUTH_TICKS = 300;

/** Frames between repaints of the ground when only the sim (not the player) changed it. */
export const GROUND_GAP = 30;

export function createRenderer(canvas: HTMLCanvasElement): Renderer {
  const ctx = canvas.getContext('2d')!;
  const sprites = createSpriteCache(canvas.ownerDocument);
  const ground = canvas.ownerDocument.createElement('canvas');
  ground.width = WORLD_W * TERRAIN_SCALE;
  ground.height = WORLD_H * TERRAIN_SCALE;
  const groundCtx = ground.getContext('2d')!;
  let groundKey: number | null = null;
  /** Frames since the ground was last repainted, and the command count then: slow patch spread repaints at most every GROUND_GAP frames, god commands at once. */
  let groundAge = 0, groundCommands = -1;
  let gooseSeen: { x: number; facing: number }[] = [];
  const stepFx = createStepFx();
  /** Each titan's stride phase, driven by ground covered so the feet do not skate. */
  const gaits = createGait();
  let lastFrameMs: number | null = null;

  const size = (): View => ({ w: canvas.clientWidth || canvas.width || 1, h: canvas.clientHeight || canvas.height || 1 });
  const dpr = () => globalThis.devicePixelRatio || 1;

  function resize(): void {
    const v = size(), w = Math.round(v.w * dpr()), h = Math.round(v.h * dpr());
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }

  /** Smell trails: a sprinkle of specks, denser-looking the stronger the smell. */
  function drawScent(world: World, rect: ReturnType<typeof visibleRect>): void {
    const { cols, rows } = world.terrain;
    const x0 = Math.max(0, Math.floor(rect.x0 / CELL)), x1 = Math.min(cols - 1, Math.floor(rect.x1 / CELL));
    const y0 = Math.max(0, Math.floor(rect.y0 / CELL)), y1 = Math.min(rows - 1, Math.floor(rect.y1 / CELL));
    ctx.fillStyle = 'rgba(214,60,170,0.3)';
    ctx.beginPath();
    for (let row = y0; row <= y1; row++) {
      for (let col = x0; col <= x1; col++) {
        const s = world.scent[row * cols + col] ?? 0;
        if (s <= 0.05) continue;
        const r = 1.2 + 2.4 * Math.min(1, s);
        for (let k = 0; k < 4; k++) {
          const i = row * cols + col;
          const x = (col + noise(i, 20 + k)) * CELL, y = (row + noise(i, 30 + k)) * CELL;
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, TAU);
        }
      }
    }
    ctx.fill();
  }

  function drawVision(c: Creature, zoom: number): void {
    // A titan sees from the edge of its body.
    const range = visionRange(c.genome) + (c.form === 'titan' ? bodyRadius(c.genome) : 0);
    const half = clamp(c.genome.fov, 0, 1) * Math.PI;
    ctx.save();
    ctx.lineWidth = 2 / zoom;
    ctx.setLineDash([7 / zoom, 6 / zoom]);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.arc(c.x, c.y, range, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    if (c.genome.fov < 1) ctx.moveTo(c.x, c.y);
    ctx.arc(c.x, c.y, range, c.heading - half, c.heading + half);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,250,180,0.2)';
    ctx.fill();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,240,120,0.9)';
    ctx.stroke();
    ctx.restore();
  }

  function drawSelection(c: Creature, zoom: number, timeMs: number): void {
    const r = Math.max(bodyRadius(c.genome) * 1.9, 13 / zoom);
    const spin = timeMs / 700;
    ctx.save();
    ctx.lineCap = 'round';
    for (const [style, width] of [['#2a2622', 6], ['#fff36b', 3]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width / zoom;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, spin + (i * TAU) / 4, spin + (i * TAU) / 4 + 0.95);
        ctx.stroke();
      }
    }
    ctx.font = `bold ${13 / zoom}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5 / zoom;
    ctx.strokeStyle = '#2a2622';
    ctx.fillStyle = '#fff';
    const y = c.y + r + 15 / zoom;
    ctx.strokeText(c.name, c.x, y);
    ctx.fillText(c.name, c.x, y);
    ctx.restore();
  }

  const renderer: Renderer = {
    // zoom 0 clamps to "whole world fits" on the first frame
    camera: { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0 },
    resize,

    render(world, view) {
      resize();
      const v = size();
      const cam = (renderer.camera = clampCamera(renderer.camera, v));
      const { zoom } = cam;
      const rect = visibleRect(cam, v);
      const seen = (x: number, y: number, m: number) => x > rect.x0 - m && x < rect.x1 + m && y > rect.y0 - m && y < rect.y1 + m;

      const key = terrainKey(world.terrain);
      groundAge++;
      const frameMs = lastFrameMs === null ? 0 : Math.max(0, view.timeMs - lastFrameMs);
      lastFrameMs = view.timeMs;
      if (key !== groundKey && (groundKey === null || groundAge >= GROUND_GAP || world.commandLog.length !== groundCommands)) {
        groundKey = key;
        groundAge = 0;
        groundCommands = world.commandLog.length;
        groundCtx.setTransform(TERRAIN_SCALE, 0, 0, TERRAIN_SCALE, 0, 0);
        paintMap(groundCtx, world.terrain);
      }

      ctx.save();
      ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
      ctx.fillStyle = '#2d2933';
      ctx.fillRect(0, 0, v.w, v.h);
      const origin = worldToScreen(cam, v, 0, 0);
      const shake = stepFx.shake();
      ctx.setTransform(dpr() * zoom, 0, 0, dpr() * zoom, dpr() * (origin.x + shake.x), dpr() * (origin.y + shake.y));
      ctx.drawImage(ground, 0, 0, WORLD_W, WORLD_H);

      drawScent(world, rect);
      drawSnow(ctx, world, rect, zoom, view.timeMs);
      drawHaze(ctx, world, rect, zoom, view.timeMs);
      const shownFood = world.food.filter((f) => seen(f.x, f.y, f.giant ? (f.mother ? MAX_CABBAGE_RADIUS * 1.15 + 40 : GIANT_RADIUS * (CABBAGE_MAX_SCALE + 0.5)) : f.corpse ? corpseRadius(f.corpse.size) * 2 + 60 : 20));
      drawFood(ctx, sprites, shownFood, zoom, view.timeMs, world.terrain);
      drawVines(ctx, world.food.filter((f) => f.vines !== undefined && f.vines.length > 0 && seen(f.x, f.y, f.mother ? MOTHER_VINE_REACH : VINE_REACH)), zoom, view.timeMs);
      drawCabbages(ctx, shownFood, zoom, view.timeMs);
      drawSeasonalFood(ctx, world, shownFood, zoom);

      for (const call of world.calls) {
        const k = call.age / CALL_LIFE;
        if (k >= 1 || !seen(call.x, call.y, 200)) continue;
        // Faint on purpose: a chatty population would otherwise bury the map.
        ctx.strokeStyle = `rgba(255,255,255,${0.22 * (1 - k)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(call.x, call.y, 14 + call.age * 2, 0, TAU);
        ctx.stroke();
      }

      for (const m of world.monuments ?? []) if (seen(m.x, m.y, monumentRadius(m.size) + 100)) drawMonument(ctx, m, view.timeMs, zoom);
      for (const f of world.forts) {
        if (!seen(f.x, f.y, shelterRadius(f) + 60)) continue;
        if (zoom >= 0.3 && zoom <= 3) drawShelter(ctx, f, zoom);
      }
      for (const pile of world.blocks) if (seen(pile.x, pile.y, 60)) drawBlockPile(ctx, pile);
      for (const f of world.forts) {
        if (f.carrierId !== null || !seen(f.x, f.y, 100)) continue;
        const loading = f.loadStart != null;
        if (loading) {
          ctx.save();
          ctx.translate(0, Math.sin(view.timeMs / 70) * 1.4); // the fort wobbles as they heave
        }
        drawFort(ctx, f, view.timeMs, { decor: decorOf(f, 0, FORT_GROUND_CAP), zoom, night: nightness(world.tick) });
        if (f.capture) drawCaptureBar(ctx, f.x, f.y - 54, (world.tick - f.capture.since) / CAPTURE_TICKS, f.capture.tribe, zoom);
        if (loading) {
          drawLoadBar(ctx, f.x, f.y - 54, (world.tick - f.loadStart!) / LOAD_TICKS);
          ctx.restore();
        }
      }

      const selected = world.creatures.find((c) => c.id === view.selectedId) ?? null;
      if (selected && view.showVision) drawVision(selected, zoom);

      // Dust kicked up by the big titans' footfalls lies on the ground, under every body.
      for (const p of stepFx.puffs) {
        const k = p.age / PUFF_LIFE;
        ctx.fillStyle = `rgba(196,170,120,${0.65 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (0.5 + 1.4 * k), 0, TAU);
        ctx.fill();
      }

      const { oldestId, deadliestId, parentId } = world.records;
      // A crew on the grandfather is drawn bigger still, or it would vanish on that enormous back (but not so big that 45 hide its one long fort).
      const grand = new Set<number>();
      for (const c of world.creatures) if (c.grandfather) grand.add(c.id);
      // A carried fort and its crew sway with the titan's stride: the titan's centre, heading and sway this frame.
      const titans = world.creatures.filter((c) => c.form === 'titan').sort(titanOrder);
      const swayOf = new Map<number, { x: number; y: number; heading: number; dy: number; rot: number }>();
      const drawBody = (c: Creature) => {
        const youth = clamp(1 - c.age / YOUTH_TICKS, 0, 1);
        // Riders are drawn a little bigger than life so a crew can be seen on a big titan's back.
        // Guards are drawn half as big again, or they would vanish against the leaves they live on.
        const r = Math.max(bodyRadius(c.genome) * (1 - 0.3 * youth) * (c.form === 'guard' ? 1.5 : 1), c.rideOn != null ? (grand.has(c.rideOn) ? 10 : 7) : 0);
        // Legs, tail and shade reach well past the body of a big creature.
        if (!seen(c.x, c.y, 80 + r * 2.2)) return;
        const px = r * zoom;
        ctx.save();
        const sway = c.rideOn != null ? swayOf.get(c.rideOn) : undefined;
        if (sway) {
          // the rider's place in the titan's frame, swayed (shifted across and rolled), and back to the world
          const co = Math.cos(sway.heading), si = Math.sin(sway.heading);
          const ox = c.x - sway.x, oy = c.y - sway.y;
          const lx = ox * co + oy * si, ly = -ox * si + oy * co;
          const cr = Math.cos(sway.rot), sr = Math.sin(sway.rot);
          const sx = lx * cr - ly * sr, sy = lx * sr + ly * cr + sway.dy;
          ctx.translate(sway.x + sx * co - sy * si, sway.y + sx * si + sy * co);
        } else ctx.translate(c.x, c.y);
        const pose: Pose = {
          r, heading: c.heading, mood: c.goalKind === 'rival' && c.mood === 'idle' ? 'attacking' : c.mood, // squaring up, not asleep
          youth, health: c.health,
          phase: c.form === 'titan' ? gaits.advance(c.id, c.x, c.y, c.genome.size, clamp(c.speed / titanSpeedScale(c.genome.size), 0, 1), c.heading, frameMs) : view.timeMs * 0.012 + c.id * 1.7,
          gait: c.form === 'titan' ? clamp(c.speed / titanSpeedScale(c.genome.size), 0, 1) : clamp(c.speed, 0, 1),
          ...(c.form === 'titan' ? { feet: gaits.feetOf(c.id) } : {}),
          lod: px < 3.6 ? 0 : px < 12 ? 1 : 2, form: c.form,
          seed: c.id, hunger: 1 - clamp(c.energy / maxEnergy(c.genome), 0, 1),
          age01: c.form === 'titan' ? clamp(c.age / lifespanTicks(c), 0, 1) : undefined,
          grandfather: c.grandfather ? true : undefined,
          carrying: c.carrying ?? null, building: c.job !== 'clean' && ((c.work ?? 0) < 0 || (c.work ?? 0) > 0),
          tending: c.job === 'farm' && c.rideOn == null ? true : undefined,
          cleaning: c.job === 'clean' && c.rideOn != null && (c.work ?? 0) < 0 ? true : undefined,
          ...(c.form === 'titan' && zoom >= GRIME_ZOOM ? { grime: c.grime ?? 0, pests: c.pests ?? 0 } : {}),
          tribe: c.tribe ? c.tribe : undefined,
        };
        const hats: Hats = {
          crown: c.id === oldestId, patch: c.id === deadliestId, party: c.id === parentId, halo: c.protected,
        };
        if (c.form === 'titan') {
          const s = worldToScreen(cam, v, c.x, c.y);
          const centre = Math.min(1, Math.hypot((s.x - v.w / 2) / (v.w / 2), (s.y - v.h / 2) / (v.h / 2)) / Math.SQRT2);
          stepFx.step({
            id: c.id, x: c.x, y: c.y, heading: c.heading, size: c.genome.size, phase: pose.phase, gait: pose.gait, centre, feet: pose.feet,
          }, zoom);
        }
        if (pose.lod === 2) drawCreature(ctx, c.genome, pose, hats);
        else stampCreature(ctx, sprites, c.genome, pose, hats);
        if (c.fightAt !== undefined && world.tick - c.fightAt < FIGHT_MARK_TICKS && !(c.form !== 'titan' && isUnderTitan(c, titans))) drawFightMark(ctx, r, view.timeMs, zoom);
        ctx.restore();
      };
      // Titans lie over every other creature, like a cabbage: the small ones first, the grandfather last.
      const riders: Creature[] = [];
      for (const c of world.creatures) {
        if (c.rideOn != null) riders.push(c);
        else if (c.form !== 'titan') drawBody(c);
      }
      for (const c of titans) drawBody(c);

      // A carried fort sits on its titan's back, with its crew on and around it.
      const slotOf = new Map<number, number>();
      const carriedBy = new Map<number, number>();
      const crewOf = new Map<number, number>(), farmOf = new Map<number, number>();
      for (const r of riders) {
        crewOf.set(r.rideOn!, (crewOf.get(r.rideOn!) ?? 0) + 1);
        if (r.job === 'farm' && r.health > 0) farmOf.set(r.rideOn!, (farmOf.get(r.rideOn!) ?? 0) + 1);
      }
      for (const f of world.forts) if (f.carrierId !== null) carriedBy.set(f.carrierId, (carriedBy.get(f.carrierId) ?? 0) + 1);
      for (const f of world.forts) {
        if (f.carrierId === null) continue;
        const slot = slotOf.get(f.carrierId) ?? 0;
        slotOf.set(f.carrierId, slot + 1);
        const t = world.creatures.find((c) => c.id === f.carrierId);
        if (!t) continue;
        const tr = bodyRadius(t.genome);
        if (!seen(t.x, t.y, 100 + tr * 2)) continue;
        // only an old world's grandfather with several small forts draws them as squares; one fort is a long fort like any titan's
        const gf = !!t.grandfather && (carriedBy.get(t.id) ?? 1) > 1;
        const scale = carriedScale(tr, gf);
        // the whole fort sways a little with each stride (a grandfather's four forts stay put)
        const swing = gaits.swayOf(t.id);
        const sway = gf ? { dy: 0, rot: 0 } : swing ? fortSway(swing.phase, swing.amp, tr) : fortSway(gaits.phaseOf(t.id) ?? t.id * 1.7, clamp(t.speed / titanSpeedScale(t.genome.size), 0, 1), tr);
        if (!gf) swayOf.set(t.id, { x: t.x, y: t.y, heading: t.heading, ...sway });
        const capacity = fortCapacityOf(t, carriedBy.get(t.id) ?? 1);
        // The fort sits on the middle of the back and turns with the titan; plank walkways run to the head and the tail.
        // A grandfather's four forts each have a corner of the back and no walkways.
        const at = gf ? fortSlot(slot, tr, t.heading) : { dx: 0, dy: 0 };
        if (!gf) {
          ctx.save();
          ctx.translate(t.x, t.y);
          ctx.rotate(t.heading);
          drawWalkways(ctx, fortBlocks(f), capacity, tr, true);
          ctx.restore();
        }
        ctx.save();
        if (!gf && (sway.dy !== 0 || sway.rot !== 0)) {
          ctx.translate(t.x, t.y);
          ctx.rotate(t.heading);
          ctx.translate(0, sway.dy);
          ctx.rotate(sway.rot);
          ctx.rotate(-t.heading);
          ctx.translate(-t.x, -t.y);
        }
        drawFort(ctx, f, view.timeMs, {
          scale, cap: capacity * (gf ? 0.5 : LONG_LEN_FULL), capacity, at: { x: t.x + at.dx, y: t.y + at.dy }, heading: t.heading,
          long: !gf, tr, zoom, night: nightness(world.tick), ...(f.cover && !gf ? { cover: f.cover } : {}),
          ...(gf ? {} : { decor: decorOf(f, crewOf.get(t.id) ?? 0, capacity, farmOf.get(t.id) ?? 0) }),
        });
        drawCannons(ctx, f, t.x + at.dx, t.y + at.dy, tr, cannonCount(f, t.genome.size), world.tick, t.heading, gf, !!t.grandfather, zoom);
        ctx.restore();
      }
      for (const c of riders) drawBody(c);

      if (selected) drawSelection(selected, zoom, view.timeMs);

      // Geese turn to face the way they are walking.
      const geese: typeof gooseSeen = [];
      for (const e of world.effects) {
        let facing = 1;
        if (e.kind === 'goose') {
          const was = gooseSeen[geese.length];
          facing = !was || e.x === was.x ? was?.facing ?? 1 : e.x > was.x ? 1 : -1;
          geese.push({ x: e.x, facing });
        }
        if (seen(e.x, e.y, Math.max(0, e.radius) + 450)) drawEffect(ctx, e, facing, view.timeMs);
      }
      gooseSeen = geese;
      stepFx.endFrame();
      gaits.endFrame();
      // The season washes over everything, in screen space: blue-white in deep winter, warm in high summer.
      ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
      drawSeasonTint(ctx, v.w, v.h, climateShift(world));
      ctx.restore();
    },

    screenToWorld: (sx, sy) => screenToWorld(renderer.camera, size(), sx, sy),
    creatureAt: (world, wx, wy) => pickCreature(world.creatures, wx, wy, PICK_SLOP_PX / Math.max(0.05, renderer.camera.zoom)),
    pan(dx, dy) { renderer.camera = panBy(renderer.camera, size(), dx, dy); },
    zoomAt(sx, sy, factor) {
      const v = size();
      renderer.camera = zoomAtPoint(clampCamera(renderer.camera, v), v, sx, sy, factor);
    },
    centerOn(x, y) { renderer.camera = clampCamera({ ...renderer.camera, x, y }, size()); },
  };
  return renderer;
}

