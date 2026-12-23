/** The titan hall of fame: pure data for the encyclopedia and the inspector. No DOM. */
import type { TitanRecord, World } from '../core/types';
import { tribeOf } from '../sim/tribe';
import { TICKS_PER_DAY } from './helpers';

export interface HallRow {
  id: number;
  name: string;
  alive: boolean;
  /** Days lived (so far, for the living), one decimal. */
  days: number;
  /** Peak size, one decimal. */
  size: number;
  cause: string;
  babies: number;
  kills: number;
  forts: number;
  /** The memorial to a dead titan: none, being raised or built. */
  monument: 'none' | 'rising' | 'built';
  /** The grandfather titan. */
  grandfather: boolean;
  /** A titan of the rival tribe. */
  rival: boolean;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function hallRow(world: World, r: TitanRecord): HallRow {
  const alive = r.died === undefined;
  const live = alive ? world.creatures.find((c) => c.id === r.id) : undefined;
  const memorial = (world.monuments ?? []).find((m) => m.name === r.name && m.born === r.died);
  return {
    id: r.id, name: r.name, alive,
    days: round1(((r.died ?? world.tick) - r.born) / TICKS_PER_DAY),
    size: round1(Math.max(r.size, live?.genome.size ?? 0)),
    cause: alive ? 'alive' : r.cause ?? 'unknown',
    babies: r.babies, kills: live ? live.kills : r.kills, forts: r.forts,
    monument: alive || !memorial ? 'none' : memorial.built ? 'built' : 'rising',
    grandfather: !!r.grandfather || !!live?.grandfather,
    rival: tribeOf(r) !== 0 || tribeOf(live) !== 0,
  };
}

/** Every titan on record: the living first (oldest first), then the dead, the longest-lived first. */
export function titanHall(world: World): HallRow[] {
  const rows = (world.titanRecords ?? []).map((r) => hallRow(world, r));
  return rows.sort((a, b) => Number(b.alive) - Number(a.alive) || b.days - a.days || a.id - b.id);
}

/** One line of the hall of fame. */
export function hallLine(r: HallRow): string {
  const life = r.alive ? `alive, ${r.days} days so far` : `${r.days} days, ${r.cause === 'rival' ? 'killed by a rival' : r.cause}`;
  const memorial = r.monument === 'built' ? ' · monument built' : r.monument === 'rising' ? ' · monument rising' : '';
  const babies = r.babies === 1 ? '1 baby' : `${r.babies} babies`;
  const crown = r.grandfather ? '👑 ' : '';
  const title = r.grandfather ? ' · the Grandfather' : '';
  const tribe = r.rival ? ' (rivals)' : '';
  return `${crown}${r.name}${tribe}: ${life} · peak size ${r.size} · ${babies} · ${r.forts} ${r.forts === 1 ? 'fort' : 'forts'} carried${title}${memorial}`;
}
