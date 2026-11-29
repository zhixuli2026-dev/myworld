import { B } from './blocks.js';
import { ItemStack } from './inventory.js';

export function stationKind(id) {
  if (id === B.furnace || id === B.furnace_lit) return 'furnace';
  if (id === B.brewing_stand) return 'brewing';
  if (id === B.enchanting_table) return 'enchanting';
  return null;
}

export function createStation(kind) {
  if (kind === 'furnace') return { input: null, fuel: null, output: null, progress: 0, burnTime: 0, fuelTime: 0 };
  if (kind === 'brewing') return { bottles: [null, null, null], ingredient: null, fuel: null, progress: 0, fuelTime: 0 };
  return { item: null, catalyst: null, output: null };
}

export function serializeStation(state) {
  return Object.fromEntries(Object.entries(state).map(([key, value]) => [
    key, Array.isArray(value) ? value.map((stack) => stack?.serialize() ?? null) : value?.serialize?.() ?? value,
  ]));
}

export function restoreStation(kind, saved) {
  const state = createStation(kind);
  for (const [key, value] of Object.entries(state)) {
    if (Array.isArray(value)) state[key] = value.map((_, i) => ItemStack.deserialize(saved?.[key]?.[i]));
    else if (value === null) state[key] = ItemStack.deserialize(saved?.[key]);
    else if (Number.isFinite(saved?.[key])) state[key] = saved[key];
  }
  return state;
}

export function stationItems(state) {
  return Object.values(state).flat().filter((value) => value instanceof ItemStack);
}
