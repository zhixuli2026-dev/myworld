// 配方书：配方解析与自动填充
import { getRecipes } from './crafting.js';
import { ItemStack } from './inventory.js';

// 把 shaped / shapeless 配方拍平为 { key, count }[]
export function ingredientsOf(recipe) {
  if (recipe.shapeless) {
    const counts = {};
    for (const key of recipe.shapeless) counts[key] = (counts[key] || 0) + 1;
    return Object.entries(counts).map(([key, count]) => ({ key, count }));
  }
  const counts = {};
  for (const row of recipe.shape) {
    for (const ch of row) {
      if (ch === ' ') continue;
      const key = recipe.key[ch];
      if (key) counts[key] = (counts[key] || 0) + 1;
    }
  }
  return Object.entries(counts).map(([key, count]) => ({ key, count }));
}

// 判断配方能否放进 size×size 网格
export function fitsGrid(recipe, size) {
  if (recipe.shapeless) return recipe.shapeless.length <= size * size;
  const rows = recipe.shape.length;
  const cols = recipe.shape[0]?.length || 0;
  return rows <= size && cols <= size;
}

// 材料是否足够
export function canCraft(recipe, inventory) {
  for (const { key, count } of ingredientsOf(recipe)) {
    if (inventory.countOf(key) < count) return false;
  }
  return true;
}

// 把配方填入 grid（size×size），并从 inventory 扣除材料
// grid 是长度为 size*size 的 ItemStack|null 数组
export function fillGrid(recipe, grid, inventory, size) {
  if (!fitsGrid(recipe, size) || !canCraft(recipe, inventory)) return false;

  // 先把已有物品退回背包
  for (let i = 0; i < grid.length; i++) {
    if (grid[i]) {
      inventory.add(grid[i].key, grid[i].count);
      grid[i] = null;
    }
  }

  const items = ingredientsOf(recipe);
  if (recipe.shapeless) {
    let idx = 0;
    for (const { key, count } of items) {
      for (let c = 0; c < count; c++) {
        inventory.remove(key, 1);
        while (idx < grid.length && grid[idx]) idx++;
        if (idx >= grid.length) return false;
        grid[idx] = new ItemStack(key, 1);
      }
    }
    return true;
  }

  // shaped：平移到左上角
  let minR = size, maxR = -1, minC = size, maxC = -1;
  for (let r = 0; r < recipe.shape.length; r++) {
    for (let c = 0; c < recipe.shape[r].length; c++) {
      if (recipe.shape[r][c] !== ' ') {
        minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        minC = Math.min(minC, c); maxC = Math.max(maxC, c);
      }
    }
  }
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      const ch = recipe.shape[r][c];
      if (ch === ' ') continue;
      const key = recipe.key[ch];
      inventory.remove(key, 1);
      const idx = (r - minR) * size + (c - minC);
      grid[idx] = new ItemStack(key, 1);
    }
  }
  return true;
}

export function getAllRecipes() {
  return getRecipes();
}
