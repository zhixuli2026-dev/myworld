// 核心逻辑冒烟测试（不依赖 DOM 的模块）
import { makeAssert } from './assert.mjs';
const { ok, summary } = makeAssert();
import { SimplexNoise, mulberry32 } from '../src/noise.js';
import { BLOCKS, B, ITEMS, getDef, breakTime, willDrop, CROP_STAGES } from '../src/blocks.js';
import { WorldGen, BIOME } from '../src/world/worldgen.js';
import { Chunk, CHUNK_SIZE, WORLD_HEIGHT, SEA_LEVEL } from '../src/world/chunk.js';
import { matchRecipe, SMELT } from '../src/crafting.js';
import { Inventory, ItemStack } from '../src/inventory.js';
import { ingredientsOf, fitsGrid, canCraft, fillGrid } from '../src/recipebook.js';
import { generateLoot, getLootTables } from '../src/world/loot.js';

// --- 噪声 ---
const n = new SimplexNoise(42);
ok(typeof n.noise2D(1.5, 2.5) === 'number', 'noise2D 返回数值');
ok(Math.abs(n.fbm2D(10, 10)) <= 1.01, 'fbm2D 有界');
const n2 = new SimplexNoise(42);
ok(n.noise2D(3.3, 4.4) === n2.noise2D(3.3, 4.4), '同种子可复现');

// --- 方块注册 ---
ok(B.grass > 0 && B.stone > 0 && B.diamond_ore > 0, '基础方块已注册');
ok(BLOCKS[B.grass].cn === '草方块', '方块中文名');
ok(getDef('oak_log').tool === 'axe', '原木用斧');
ok(ITEMS.diamond_pickaxe.toolTier === 4, '钻石镐等级4');
ok(ITEMS.diamond_sword.damage > ITEMS.wooden_sword.damage, '钻石剑伤害更高');

// 挖掘时间
const stoneDef = BLOCKS[B.stone];
ok(breakTime(stoneDef, null) > breakTime(stoneDef, ITEMS.iron_pickaxe), '铁镐比徒手快');
ok(breakTime(BLOCKS[B.bedrock], ITEMS.diamond_pickaxe) === Infinity, '基岩不可破坏');
ok(!willDrop(stoneDef, null), '徒手挖石头无掉落');
ok(willDrop(stoneDef, ITEMS.wooden_pickaxe), '木镐挖石头有掉落');
ok(!willDrop(BLOCKS[B.diamond_ore], ITEMS.wooden_pickaxe), '木镐挖钻石矿无掉落');
ok(willDrop(BLOCKS[B.diamond_ore], ITEMS.iron_pickaxe), '铁镐挖钻石矿有掉落');

// --- 世界生成 ---
const gen = new WorldGen(12345);
const h1 = gen.heightAt(100, 200);
ok(h1 > 0 && h1 < WORLD_HEIGHT, `高度有效 (${h1})`);
ok(gen.biomeAt(0, 0) >= 0 && gen.biomeAt(0, 0) <= 4, '群系有效');

const chunk = new Chunk(0, 0);
gen.generateChunk(chunk);
let stoneCount = 0, grassCount = 0, bedrockCount = 0, oreCount = 0;
for (let i = 0; i < chunk.data.length; i++) {
  const id = chunk.data[i];
  if (id === B.stone) stoneCount++;
  if (id === B.grass) grassCount++;
  if (id === B.bedrock) bedrockCount++;
  if (id === B.coal_ore || id === B.iron_ore || id === B.diamond_ore) oreCount++;
}
ok(bedrockCount >= 16, `基岩层存在 (${bedrockCount})`);
ok(stoneCount > 10000, `石头大量生成 (${stoneCount})`);
ok(grassCount > 0, `草方块生成 (${grassCount})`);
ok(oreCount > 0, `矿石生成 (${oreCount})`);

// 地表连续性：相邻位置高度差不应过大
let maxDiff = 0;
for (let x = 0; x < 100; x++) {
  const diff = Math.abs(gen.heightAt(x, 0) - gen.heightAt(x + 1, 0));
  maxDiff = Math.max(maxDiff, diff);
}
ok(maxDiff < 8, `地形连续 (最大落差 ${maxDiff})`);

// --- 合成 ---
// 木板：1 原木 -> 4 木板
let r = matchRecipe(['oak_log', null, null, null], 2);
ok(r && r.out === 'oak_planks' && r.n === 4, '原木合成木板');
// 工作台
r = matchRecipe(['oak_planks', 'oak_planks', 'oak_planks', 'oak_planks'], 2);
ok(r && r.out === 'crafting_table', '木板合成工作台');
// 木棍
r = matchRecipe(['oak_planks', null, 'oak_planks', null], 2);
ok(r && r.out === 'stick', '合成木棍');
// 熔炉
r = matchRecipe(['cobblestone','cobblestone','cobblestone','cobblestone',null,'cobblestone','cobblestone','cobblestone','cobblestone'], 3);
ok(r && r.out === 'furnace', '合成熔炉');
// 铁镐
r = matchRecipe(['iron_ingot','iron_ingot','iron_ingot',null,'stick',null,null,'stick',null], 3);
ok(r && r.out === 'iron_pickaxe', '合成铁镐');
// 镜像配方（斧头反向）
r = matchRecipe(['cobblestone','cobblestone',null,'stick','cobblestone',null,'stick',null,null], 3);
ok(r && r.out === 'stone_axe', '镜像合成石斧');
// 无效配方
r = matchRecipe(['diamond','diamond','diamond','diamond','diamond','diamond','diamond','diamond','diamond'], 3);
ok(r === null, '无效配方返回null');
ok(SMELT.iron_ore === 'iron_ingot', '熔炉烧铁');
// 床
r = matchRecipe(['wool_white','wool_white','wool_white','oak_planks','oak_planks','oak_planks',null,null,null], 3);
ok(r && r.out === 'bed_item', '合成床');

// --- 背包 ---
const inv = new Inventory();
inv.add('stone', 70); // 超过一组 64
ok(inv.countOf('stone') === 70, '背包堆叠 70 石头');
ok(inv.slots.filter(Boolean).length === 2, '占用两个格子');
inv.add('oak_log', 5);
ok(inv.countOf('oak_log') === 5, '添加原木');
inv.selected = 0;
const before = inv.slots[0].count;
inv.removeSelected(1);
ok(inv.countOf('stone') === 69, '移除选中物品');
// 序列化
const ser = JSON.stringify(inv.serialize());
const inv2 = new Inventory();
inv2.deserialize(JSON.parse(ser));
ok(inv2.countOf('stone') === 69 && inv2.countOf('oak_log') === 5, '背包序列化往返');
// 工具耐久
const inv3 = new Inventory();
inv3.add('wooden_pickaxe', 1);
inv3.selected = inv3.slots.findIndex(Boolean);
let broke = false;
for (let i = 0; i < 100 && !broke; i++) broke = inv3.damageSelectedTool();
ok(broke, '工具最终损坏');
ok(inv3.slots.every((s) => !s), '损坏后物品消失');

// --- 配方书 ---
const planksRecipe = matchRecipe(['oak_log', null, null, null], 2);
ok(planksRecipe && planksRecipe.out === 'oak_planks', '找到木板配方');
const ings = ingredientsOf(planksRecipe);
ok(ings.length === 1 && ings[0].key === 'oak_log' && ings[0].count === 1, '木板配方原料');
ok(fitsGrid(planksRecipe, 2), '木板适配 2×2');

const tableRecipe = matchRecipe(['oak_planks','oak_planks','oak_planks','oak_planks'], 2);
ok(tableRecipe && tableRecipe.out === 'crafting_table', '找到工作台配方');
ok(fitsGrid(tableRecipe, 2) && ingredientsOf(tableRecipe)[0].count === 4, '工作台需要 4 木板');

const pickRecipe = matchRecipe(['iron_ingot','iron_ingot','iron_ingot',null,'stick',null,null,'stick',null], 3);
ok(pickRecipe && pickRecipe.out === 'iron_pickaxe', '找到铁镐配方');
ok(!fitsGrid(pickRecipe, 2) && fitsGrid(pickRecipe, 3), '铁镐只适配 3×3');

const rbInv = new Inventory();
rbInv.add('oak_log', 1);
ok(canCraft(planksRecipe, rbInv), '材料足够可合成木板');
const grid2 = new Array(4).fill(null);
ok(fillGrid(planksRecipe, grid2, rbInv, 2), 'fillGrid 成功');
ok(grid2[0]?.key === 'oak_log' && grid2.filter(Boolean).length === 1, '木板配方填入网格');
ok(rbInv.countOf('oak_log') === 0, '原木被扣除');

// 自动填充前先把旧物品退回背包
rbInv.add('oak_planks', 4);
const grid2b = new Array(4).fill(null);
grid2b[0] = new ItemStack('dirt', 5);
ok(fillGrid(tableRecipe, grid2b, rbInv, 2), 'fillGrid 工作台成功');
ok(rbInv.countOf('dirt') === 5 && rbInv.countOf('oak_planks') === 0, '旧物品退回且木板被扣除');
ok(grid2b.filter((s) => s?.key === 'oak_planks').length === 4, '工作台配方填满 4 格');

// 材料不足
const poorInv = new Inventory();
poorInv.add('oak_planks', 2);
ok(!canCraft(tableRecipe, poorInv), '材料不足不能合成工作台');

// Inventory.remove
const inv4 = new Inventory();
inv4.add('stone', 70);
inv4.remove('stone', 15);
ok(inv4.countOf('stone') === 55, 'remove 扣除跨格数量');

// --- 设置 ---
globalThis.localStorage = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; } };
globalThis.document = { getElementById: () => ({ style: {} }) };
const { Settings, DEFAULT_SETTINGS } = await import('../src/settings.js');
const settings = new Settings(null);
ok(settings.get('fov') === DEFAULT_SETTINGS.fov, '设置存在默认值');
settings.set('sensitivity', 2.0);
ok(settings.get('sensitivity') === 2.0, '设置 set 生效');
settings.load();
ok(settings.get('sensitivity') === 2.0, '设置 load 恢复已存值');
const stubGame = {
  dimManager: { world: { renderDistance: 0 } },
  player: { sensitivity: 0, baseFov: 0 },
  camera: { fov: 0, updateProjectionMatrix() {} },
  audio: { setMasterVolume(v) { this.vol = v; } },
  ui: null,
};
settings.apply(stubGame);
ok(stubGame.dimManager.world.renderDistance === DEFAULT_SETTINGS.renderDistance, 'apply 渲染距离');
ok(stubGame.player.sensitivity === 2.0, 'apply 灵敏度');
ok(stubGame.audio.vol === DEFAULT_SETTINGS.masterVolume, 'apply 主音量');

// --- 结构相关 ---
ok(B.chest > 0 && B.mob_spawner > 0 && B.mossy_cobblestone > 0, '结构方块已注册');
ok(ITEMS.chest_item, '箱子物品已注册');
ok(BLOCKS[B.chest].drops === 'chest_item', '箱子破坏掉落箱子物品');
ok(BLOCKS[B.mob_spawner].luminance > 0, '刷怪笼发光');

// 箱子配方
r = matchRecipe(['oak_planks','oak_planks','oak_planks','oak_planks',null,'oak_planks','oak_planks','oak_planks','oak_planks'], 3);
ok(r && r.out === 'chest_item', '合成箱子');

// 动物交互物品
ok(ITEMS.milk_bucket && ITEMS.shears && ITEMS.carrot && ITEMS.potato && ITEMS.beetroot, '动物交互物品已注册');
ok(ITEMS.milk_bucket.stack === 1 && ITEMS.shears.durability === 238, '牛奶桶不可堆叠且剪刀耐久 238');
ok(ITEMS.carrot.food === 3 && ITEMS.potato.food === 1 && ITEMS.beetroot.food === 1, '作物食物值');
r = matchRecipe(['iron_ingot', 'iron_ingot', null, null], 2);
ok(r && r.out === 'shears', '合成剪刀');

// 盔甲
ok(ITEMS.iron_chestplate.armorType === 'chestplate' && ITEMS.iron_chestplate.defense === 2, '铁胸甲属性');
ok(ITEMS.diamond_boots.defense === 3 && ITEMS.leather_helmet.defense === 1, '钻石靴与皮革头盔防御');
r = matchRecipe(['iron_ingot',null,'iron_ingot','iron_ingot','iron_ingot','iron_ingot','iron_ingot','iron_ingot','iron_ingot'], 3);
ok(r && r.out === 'iron_chestplate', '合成铁胸甲');

// 锄
r = matchRecipe(['iron_ingot','iron_ingot',null,'stick',null,null,'stick',null,null], 3);
ok(r && r.out === 'iron_hoe', '合成铁锄');

// 烹饪扩展
ok(SMELT.raw_chicken === 'cooked_chicken' && SMELT.raw_mutton === 'cooked_mutton' && SMELT.potato === 'baked_potato', '新熔炉配方');
r = matchRecipe(['oak_planks',null,'oak_planks',null,'oak_planks',null,null,null,null], 3);
ok(r && r.out === 'bowl', '合成碗');
r = matchRecipe(['beetroot','beetroot','beetroot','beetroot','beetroot','beetroot','bowl',null,null], 3);
ok(r && r.out === 'beetroot_soup', '合成甜菜汤');

// 背包盔甲槽序列化
const invArmor = new Inventory();
invArmor.equipArmor(new ItemStack('iron_helmet', 1));
const serArmor = JSON.stringify(invArmor.serialize());
const invArmor2 = new Inventory();
invArmor2.deserialize(JSON.parse(serArmor));
ok(invArmor2.getArmorDefense() === 2, '盔甲槽序列化往返');
ok(invArmor2.armor[Inventory.ARMOR_SLOT.helmet]?.key === 'iron_helmet', '盔甲槽位置正确');

// 作物与耕地
ok(B.farmland, '耕地方块已注册');
ok(CROP_STAGES.wheat.length === 8, '小麦 8 生长阶段');
ok(CROP_STAGES.carrots.length === 4 && CROP_STAGES.potatoes.length === 4 && CROP_STAGES.beetroots.length === 4, '胡萝卜/土豆/甜菜 4 阶段');
ok(BLOCKS[B.farmland].drops === 'dirt', '耕地破坏掉泥土');

// 战利品表
ok(getLootTables().includes('dungeon') && getLootTables().includes('mineshaft') && getLootTables().includes('village'), '战利品表存在');
const lootRand = mulberry32(20260721);
const loot = generateLoot(lootRand, 'dungeon', 9);
ok(loot.length === 9, '战利品返回 9 格');
ok(loot.every((s) => !s || s instanceof ItemStack), '战利品为 ItemStack');
const loot2 = generateLoot(mulberry32(20260721), 'dungeon', 9);
const same = loot.every((s, i) => {
  const t = loot2[i];
  return (!s && !t) || (s && t && s.key === t.key && s.count === t.count);
});
ok(same, '同种子战利品完全一致');
// 找一个非空结果验证有实际物品
let nonEmpty = false;
for (let seed = 1; seed < 1000 && !nonEmpty; seed++) {
  const l = generateLoot(mulberry32(seed), 'dungeon', 9);
  if (l.some(Boolean)) nonEmpty = true;
}
ok(nonEmpty, '存在产生非空战利品的种子');

// 结构标记种子确定性
const sg1 = new WorldGen(777);
const sg2 = new WorldGen(777);
const dec1 = [...sg1.decorations(0, 0)].filter((d) => d.type === 'dungeon' || d.type === 'mineshaft' || d.type === 'village');
const dec2 = [...sg2.decorations(0, 0)].filter((d) => d.type === 'dungeon' || d.type === 'mineshaft' || d.type === 'village');
ok(dec1.length === dec2.length, '结构标记数量确定');
for (let i = 0; i < dec1.length; i++) {
  ok(dec1[i].type === dec2[i].type && dec1[i].x === dec2[i].x && dec1[i].y === dec2[i].y && dec1[i].z === dec2[i].z, `结构标记 ${i} 一致`);
}

summary();
