// 合成系统：2×2 随身 + 3×3 工作台，经典配方
// 配方格式: shape 数组（行字符串，空格=空）+ key 映射，或无形状配方
const RECIPES = [
  // ---- 基础 ----
  { out: 'oak_planks', n: 4, shape: ['#'], key: { '#': 'oak_log' } },
  { out: 'stick', n: 4, shape: ['#', '#'], key: { '#': 'oak_planks' } },
  { out: 'crafting_table', n: 1, shape: ['##', '##'], key: { '#': 'oak_planks' } },
  { out: 'torch', n: 4, shape: ['c', 's'], key: { c: 'coal', s: 'stick' } },
  { out: 'furnace', n: 1, shape: ['###', '# #', '###'], key: { '#': 'cobblestone' } },
  { out: 'ladder', n: 3, shape: ['# #', '###', '# #'], key: { '#': 'stick' } },
  { out: 'fishing_rod', n: 1, shape: ['  w', ' ws', 'w s'], key: { w: 'stick', s: 'string' } },
  { out: 'field_bait', n: 3, shapeless: ['apple', 'wheat_seeds'] },
  { out: 'reed_boots', n: 1, shape: ['# #', '# #'], key: { '#': 'reed_carapace' } },
  { out: 'trail_hood', n: 1, shape: ['##', 's '], key: { '#': 'briar_fiber', s: 'string' } },
  { out: 'field_bell', n: 1, shape: [' # ', '#r#', ' o '], key: { '#': 'echo_shard', r: 'ridge_horn', o: 'oak_planks' } },
  { out: 'camp_map', n: 1, shapeless: ['oak_planks', 'oak_planks', 'coal'] },
  { out: 'river_skiff', n: 1, shape: ['o o', 'ooo'], key: { o: 'oak_planks' } },
  { out: 'survey_lantern', n: 1, shapeless: ['prism_fragment', 'torch', 'iron_ingot'] },
  { out: 'survey_lantern', n: 1, shapeless: ['wing_silk', 'torch', 'iron_ingot'] },
  { out: 'silk_rope', n: 12, shapeless: ['wing_silk', 'string'] },
  { out: 'heatway', n: 12, shapeless: ['basalt_scale', 'cobblestone'] },
  { out: 'trail_ration', n: 2, shapeless: ['bread', 'cooked_silverfish'] },
  { out: 'trail_ration', n: 2, shapeless: ['bread', 'smoked_perch'] },
  { out: 'frost_mantle', n: 1, shapeless: ['basalt_scale', 'briar_fiber', 'leather_chestplate'] },
  { out: 'camp_larder', n: 1, shapeless: ['chest_item', 'oak_planks', 'wheat'] },
  { out: 'camp_workshop', n: 1, shapeless: ['crafting_table', 'cobblestone', 'iron_ingot'] },
  { out: 'trail_post', n: 2, shape: ['c', 's', 'o'], key: { c: 'torch', s: 'stick', o: 'oak_planks' } },
  { out: 'wooden_door_item', n: 1, shape: ['##', '##', '##'], key: { '#': 'oak_planks' } },
  // ---- 方块 ----
  { out: 'stone_bricks', n: 4, shape: ['##', '##'], key: { '#': 'stone' } },
  { out: 'tnt', n: 1, shape: ['g#g', '#g#', 'g#g'], key: { g: 'gunpowder', '#': 'sand' } },
  { out: 'piston', n: 1, shape: ['www', 'cic', 'crc'], key: { w: 'oak_planks', c: 'cobblestone', i: 'iron_ingot', r: 'redstone_item' } },
  { out: 'redstone_torch', n: 1, shape: ['r', 's'], key: { r: 'redstone_item', s: 'stick' } },
  { out: 'lever', n: 1, shape: ['s', 'c'], key: { s: 'stick', c: 'cobblestone' } },
  // ---- 工具 ----
  ...toolRecipes('wooden', 'oak_planks'),
  ...toolRecipes('stone', 'cobblestone'),
  ...toolRecipes('iron', 'iron_ingot'),
  ...toolRecipes('golden', 'gold_ingot'),
  ...toolRecipes('diamond', 'diamond'),
  // ---- 盔甲 ----
  ...armorRecipes('leather', 'leather'),
  ...armorRecipes('iron', 'iron_ingot'),
  ...armorRecipes('golden', 'gold_ingot'),
  ...armorRecipes('diamond', 'diamond'),
  // ---- 食物/杂项 ----
  { out: 'bread', n: 1, shape: ['###'], key: { '#': 'wheat' } },
  { out: 'bowl', n: 4, shape: ['# #', ' # '], key: { '#': 'oak_planks' } },
  { out: 'beetroot_soup', n: 1, shapeless: ['bowl', 'beetroot', 'beetroot', 'beetroot', 'beetroot', 'beetroot', 'beetroot'] },
  { out: 'bucket', n: 1, shape: ['# #', ' # '], key: { '#': 'iron_ingot' } },
  { out: 'flint_and_steel', n: 1, shapeless: ['iron_ingot', 'flint'] },
  { out: 'shears', n: 1, shapeless: ['iron_ingot', 'iron_ingot'] },
  { out: 'gold_ingot', n: 1, shape: ['###', '###', '###'], key: { '#': 'gold_nugget' } },
  { out: 'wool_white', n: 1, shape: ['##', '##'], key: { '#': 'string' } },
  { out: 'glowstone', n: 1, shape: ['##', '##'], key: { '#': 'glowstone_dust' } },
  { out: 'bed_item', n: 1, shape: ['###', 'www'], key: { '#': 'wool_white', w: 'oak_planks' } },
  { out: 'chest_item', n: 1, shape: ['###', '# #', '###'], key: { '#': 'oak_planks' } },
  // ---- End / 终局内容 ----
  { out: 'bow', n: 1, shape: [' #s', '# s', ' #s'], key: { '#': 'stick', s: 'string' } },
  { out: 'glass_bottle', n: 3, shape: ['# #', ' # '], key: { '#': 'glass' } },
  { out: 'ender_eye', n: 1, shapeless: ['blaze_powder', 'ender_pearl'] },
  { out: 'blaze_powder', n: 2, shapeless: ['blaze_rod'] },
  { out: 'enchanting_table', n: 1, shape: [' d ', 'dod', 'ooo'], key: { o: 'obsidian', d: 'diamond' } },
  { out: 'brewing_stand', n: 1, shape: ['###', ' c ', 'BBB'], key: { '#': 'blaze_rod', c: 'cobblestone', B: 'cobblestone' } },
];

function armorRecipes(mat, ing) {
  return [
    { out: `${mat}_helmet`, n: 1, shape: ['###', '# #'], key: { '#': ing } },
    { out: `${mat}_chestplate`, n: 1, shape: ['# #', '###', '###'], key: { '#': ing } },
    { out: `${mat}_leggings`, n: 1, shape: ['###', '# #', '# #'], key: { '#': ing } },
    { out: `${mat}_boots`, n: 1, shape: ['# #', '# #'], key: { '#': ing } },
  ];
}

function toolRecipes(mat, ing) {
  return [
    { out: `${mat}_pickaxe`, n: 1, shape: ['###', ' s ', ' s '], key: { '#': ing, s: 'stick' } },
    { out: `${mat}_axe`, n: 1, shape: ['##', '#s', ' s'], key: { '#': ing, s: 'stick' } },
    { out: `${mat}_shovel`, n: 1, shape: ['#', 's', 's'], key: { '#': ing, s: 'stick' } },
    { out: `${mat}_hoe`, n: 1, shape: ['##', 's ', 's '], key: { '#': ing, s: 'stick' } },
    { out: `${mat}_sword`, n: 1, shape: ['#', '#', 's'], key: { '#': ing, s: 'stick' } },
  ];
}

// 熔炉配方: 输入 -> 输出
export const SMELT = {
  iron_ore: 'iron_ingot',
  gold_ore: 'gold_ingot',
  sand: 'glass',
  cobblestone: 'stone',
  raw_pork: 'cooked_pork',
  beef_raw: 'steak',
  raw_chicken: 'cooked_chicken',
  raw_mutton: 'cooked_mutton',
  silverfish_food: 'cooked_silverfish',
  reed_perch: 'smoked_perch',
  night_eel: 'roasted_eel',
  potato: 'baked_potato',
  clay: 'brick',
  oak_log: 'coal', // 木炭简化为煤
};

// 将 3×3（或 2×2）网格裁剪为最小包围盒（二维数组，空格为 null）
function normalize(grid, size) {
  let minR = size, maxR = -1, minC = size, maxC = -1;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r * size + c]) {
        minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        minC = Math.min(minC, c); maxC = Math.max(maxC, c);
      }
    }
  }
  if (maxR < 0) return null;
  const rows = [];
  for (let r = minR; r <= maxR; r++) {
    const row = [];
    for (let c = minC; c <= maxC; c++) row.push(grid[r * size + c] || null);
    rows.push(row);
  }
  return rows;
}

// 匹配配方：grid 为物品 key 数组（空为 null），支持平移与左右镜像
export function matchRecipe(grid, size) {
  const items = grid.filter(Boolean);
  if (items.length === 0) return null;
  // 无序配方：多重集相等
  for (const r of RECIPES) {
    if (!r.shapeless) continue;
    if (r.shapeless.length !== items.length) continue;
    const sorted = [...items].sort().join(',');
    if ([...r.shapeless].sort().join(',') === sorted) return r;
  }
  const norm = normalize(grid, size);
  if (!norm) return null;
  for (const r of RECIPES) {
    if (!r.shape) continue;
    const shape = r.shape;
    if (shape.length !== norm.length) continue;
    if (shape[0].length !== norm[0].length) continue;
    for (const flip of [false, true]) {
      let ok = true;
      for (let i = 0; i < shape.length && ok; i++) {
        for (let j = 0; j < shape[0].length && ok; j++) {
          const ch = flip ? shape[i][shape[0].length - 1 - j] : shape[i][j];
          const expect = ch === ' ' ? null : r.key[ch];
          if (norm[i][j] !== expect) ok = false;
        }
      }
      if (ok) return r;
    }
  }
  return null;
}

export function getRecipes() { return RECIPES; }
