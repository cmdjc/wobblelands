import type { Food, World } from '../core/types';
export function addFood(_world: World, _kind: Food['kind'], _x: number, _y: number, _energy: number, _toxicity: number): void { throw new Error('not implemented'); }
/** One tick of plant growth, plant/meat ageing and removal of spent food. */
export function updateFood(_world: World): void { throw new Error('not implemented'); }
export function seedPlants(_world: World, _count: number): void { throw new Error('not implemented'); }
