// 结构战利品表
import { ItemStack } from '../inventory.js';

const LOOT_TABLES = {
  dungeon: [
    { key: 'string', min: 1, max: 8, w: 0.8 },
    { key: 'gunpowder', min: 1, max: 8, w: 0.7 },
    { key: 'wheat', min: 1, max: 4, w: 0.7 },
    { key: 'bread', min: 1, max: 3, w: 0.6 },
    { key: 'redstone_item', min: 1, max: 5, w: 0.5 },
    { key: 'coal', min: 1, max: 8, w: 0.5 },
    { key: 'iron_ingot', min: 1, max: 5, w: 0.4 },
    { key: 'bucket', min: 1, max: 1, w: 0.3 },
    { key: 'gold_ingot', min: 1, max: 3, w: 0.25 },
    { key: 'diamond', min: 1, max: 2, w: 0.15 },
  ],
  mineshaft: [
    { key: 'torch', min: 1, max: 16, w: 0.8 },
    { key: 'wooden_pickaxe', min: 1, max: 1, w: 0.4 },
    { key: 'stone_pickaxe', min: 1, max: 1, w: 0.3 },
    { key: 'coal', min: 1, max: 8, w: 0.7 },
    { key: 'iron_ingot', min: 1, max: 4, w: 0.5 },
    { key: 'bread', min: 1, max: 3, w: 0.5 },
    { key: 'apple', min: 1, max: 2, w: 0.4 },
    { key: 'gold_ingot', min: 1, max: 2, w: 0.2 },
    { key: 'diamond', min: 1, max: 1, w: 0.1 },
  ],
  village: [
    { key: 'bread', min: 1, max: 4, w: 0.8 },
    { key: 'wheat', min: 1, max: 8, w: 0.7 },
    { key: 'wheat_seeds', min: 1, max: 4, w: 0.6 },
    { key: 'carrot', min: 1, max: 4, w: 0.55 },
    { key: 'potato', min: 1, max: 4, w: 0.55 },
    { key: 'beetroot', min: 1, max: 4, w: 0.5 },
    { key: 'apple', min: 1, max: 3, w: 0.5 },
    { key: 'oak_planks', min: 2, max: 6, w: 0.5 },
    { key: 'iron_ingot', min: 1, max: 3, w: 0.3 },
    { key: 'coal', min: 1, max: 4, w: 0.4 },
    { key: 'torch', min: 1, max: 8, w: 0.4 },
  ],
};

export function generateLoot(rand, tableName, slotCount = 9) {
  const table = LOOT_TABLES[tableName];
  if (!table) throw new Error(`unknown loot table: ${tableName}`);
  const slots = new Array(slotCount).fill(null);
  const rolls = 3 + Math.floor(rand() * 5);
  for (let i = 0; i < rolls; i++) {
    const entry = table[Math.floor(rand() * table.length)];
    if (rand() > entry.w) continue;
    const idx = Math.floor(rand() * slotCount);
    if (slots[idx]) continue;
    const count = entry.min + Math.floor(rand() * (entry.max - entry.min + 1));
    slots[idx] = new ItemStack(entry.key, count);
  }
  return slots;
}

export function getLootTables() { return Object.keys(LOOT_TABLES); }
