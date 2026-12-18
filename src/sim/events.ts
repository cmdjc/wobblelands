import { MAX_EVENTS } from '../core/config';
import type { SimEvent, World } from '../core/types';
export function emit(world: World, event: Omit<SimEvent, 'id' | 'tick'>): void {
  world.events.push({ ...event, id: world.nextId++, tick: world.tick });
  if (world.events.length > MAX_EVENTS) world.events.splice(0, world.events.length - MAX_EVENTS);
}
