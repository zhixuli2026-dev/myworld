// 方块与物品注册表
// 渲染类型: cube=普通立方体, cross=植物交叉面, torch=小火把, slab/door 等特殊
export const AIR = 0;

let nextId = 1;
const defs = [];

function define(def) {
  const id = nextId++;
  const render = def.render || 'cube';   // cube | cross | torch | lever | dust | fluid | piston
  const block = {
    id,
    name: def.name,
    cn: def.cn || def.name,
    // 各面纹理名；字符串表示六面一致
    tex: typeof def.tex === 'string'
      ? { top: def.tex, side: def.tex, bottom: def.tex }
      : { bottom: def.tex.side, ...def.tex },
    render,
    solid: def.solid ?? (render === 'cube'),
    opaque: def.opaque ?? (render === 'cube'),
    transparent: def.transparent ?? false,
    hardness: def.hardness ?? 1,    // 秒（徒手）
    tool: def.tool || null,         // pickaxe | axe | shovel
    toolTier: def.toolTier ?? 0,    // 需要的最少工具等级
    drops: def.drops,               // undefined=掉自己, null=不掉, string/item名
    luminance: def.luminance || 0,  // 发光强度 0-15
    flammable: def.flammable || false,
    replaceable: def.replaceable || false, // 草/水等可被直接替换
    isFluid: def.isFluid || false,
    gravity: def.gravity || false,  // 沙/沙砾
    slow: def.slow || false,        // 灵魂沙减速
    stack: def.stack ?? 64,
    isItem: false,
    // 作物元数据
    cropType: def.cropType || null,
    stage: def.stage ?? null,
    mature: def.mature ?? false,
    seedDrop: def.seedDrop || null,
    produceDrop: def.produceDrop || null,
  };
  defs[id] = block;
  return block;
}

export const BLOCKS = defs;

export const B = {};
function reg(key, def) {
  const b = define(def);
  B[key] = b.id;
  defs[key] = b; // 也支持名字访问
  return b;
}

// ============ 方块定义 ============
reg('grass',        { name: 'grass', cn: '草方块', tex: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' }, tool: 'shovel', hardness: 0.9, drops: 'dirt' });
reg('dirt',         { name: 'dirt', cn: '泥土', tex: 'dirt', tool: 'shovel', hardness: 0.75 });
reg('stone',        { name: 'stone', cn: '石头', tex: 'stone', tool: 'pickaxe', toolTier: 1, hardness: 2.2, drops: 'cobblestone' });
reg('cobblestone',  { name: 'cobblestone', cn: '圆石', tex: 'cobblestone', tool: 'pickaxe', toolTier: 1, hardness: 2.2 });
reg('bedrock',      { name: 'bedrock', cn: '基岩', tex: 'bedrock', hardness: Infinity });
reg('sand',         { name: 'sand', cn: '沙子', tex: 'sand', tool: 'shovel', hardness: 0.75, gravity: true });
reg('gravel',       { name: 'gravel', cn: '沙砾', tex: 'gravel', tool: 'shovel', hardness: 0.9, gravity: true });
reg('oak_log',      { name: 'oak_log', cn: '橡木原木', tex: { top: 'log_top', side: 'log_side', bottom: 'log_top' }, tool: 'axe', hardness: 2 });
reg('oak_leaves',   { name: 'oak_leaves', cn: '橡树树叶', tex: 'leaves', opaque: false, hardness: 0.35, drops: null, flammable: true });
reg('oak_planks',   { name: 'oak_planks', cn: '橡木木板', tex: 'planks', tool: 'axe', hardness: 2 });
reg('glass',        { name: 'glass', cn: '玻璃', tex: 'glass', transparent: true, opaque: false, hardness: 0.45, drops: null });
reg('water',        { name: 'water', cn: '水', tex: 'water', render: 'fluid', solid: false, opaque: false, transparent: true, replaceable: true, isFluid: true, hardness: 100, drops: null });
reg('lava',         { name: 'lava', cn: '岩浆', tex: 'lava', render: 'fluid', solid: false, opaque: false, luminance: 15, replaceable: true, isFluid: true, hardness: 100, drops: null });
reg('coal_ore',     { name: 'coal_ore', cn: '煤矿石', tex: 'coal_ore', tool: 'pickaxe', toolTier: 1, hardness: 3, drops: 'coal' });
reg('iron_ore',     { name: 'iron_ore', cn: '铁矿石', tex: 'iron_ore', tool: 'pickaxe', toolTier: 2, hardness: 3, drops: 'iron_ore' });
reg('gold_ore',     { name: 'gold_ore', cn: '金矿石', tex: 'gold_ore', tool: 'pickaxe', toolTier: 3, hardness: 3, drops: 'gold_ore' });
reg('diamond_ore',  { name: 'diamond_ore', cn: '钻石矿石', tex: 'diamond_ore', tool: 'pickaxe', toolTier: 3, hardness: 3, drops: 'diamond' });
reg('redstone_ore', { name: 'redstone_ore', cn: '红石矿石', tex: 'redstone_ore', tool: 'pickaxe', toolTier: 3, hardness: 3, drops: 'redstone_item' });
reg('crafting_table', { name: 'crafting_table', cn: '工作台', tex: { top: 'crafting_top', side: 'crafting_side', bottom: 'planks' }, tool: 'axe', hardness: 1.5 });
reg('furnace',      { name: 'furnace', cn: '熔炉', tex: { top: 'furnace_side', side: 'furnace_side', bottom: 'furnace_side', front: 'furnace_front' }, tool: 'pickaxe', toolTier: 1, hardness: 3 });
reg('furnace_lit',  { name: 'furnace_lit', cn: '熔炉', tex: { top: 'furnace_side', side: 'furnace_side', bottom: 'furnace_side', front: 'furnace_front_lit' }, tool: 'pickaxe', toolTier: 1, hardness: 3, luminance: 13, drops: 'furnace' });
reg('brick',        { name: 'brick', cn: '砖块', tex: 'brick', tool: 'pickaxe', toolTier: 1, hardness: 2.2 });
reg('stone_bricks', { name: 'stone_bricks', cn: '石砖', tex: 'stone_bricks', tool: 'pickaxe', toolTier: 1, hardness: 2.2 });
reg('snow',         { name: 'snow', cn: '雪块', tex: 'snow', tool: 'shovel', hardness: 0.8 });
reg('cactus',       { name: 'cactus', cn: '仙人掌', tex: { top: 'cactus_top', side: 'cactus_side', bottom: 'cactus_top' }, hardness: 0.6 });
reg('tnt',          { name: 'tnt', cn: 'TNT', tex: { top: 'tnt_top', side: 'tnt_side', bottom: 'tnt_top' }, hardness: 0.2 });
reg('obsidian',     { name: 'obsidian', cn: '黑曜石', tex: 'obsidian', tool: 'pickaxe', toolTier: 4, hardness: 15 });
reg('torch',        { name: 'torch', cn: '火把', tex: 'torch', render: 'torch', solid: false, opaque: false, transparent: true, luminance: 14, hardness: 0.05, replaceable: true });
reg('redstone_torch', { name: 'redstone_torch', cn: '红石火把', tex: 'redstone_torch', render: 'torch', solid: false, opaque: false, transparent: true, luminance: 7, hardness: 0.05, replaceable: true });
reg('rose',         { name: 'rose', cn: '玫瑰', tex: 'rose', render: 'cross', solid: false, opaque: false, transparent: true, hardness: 0.05, replaceable: true });
reg('dandelion',    { name: 'dandelion', cn: '蒲公英', tex: 'dandelion', render: 'cross', solid: false, opaque: false, transparent: true, hardness: 0.05, replaceable: true });
reg('redstone_dust',{ name: 'redstone_dust', cn: '红石粉', tex: 'redstone_dust', render: 'dust', solid: false, opaque: false, transparent: true, hardness: 0.05, replaceable: true, drops: 'redstone_item' });
reg('lever',        { name: 'lever', cn: '拉杆', tex: 'lever', render: 'torch', solid: false, opaque: false, transparent: true, hardness: 0.1, replaceable: true });
reg('piston',       { name: 'piston', cn: '活塞', tex: { top: 'piston_top', side: 'piston_side', bottom: 'piston_side' }, hardness: 1.5 });
reg('oak_door',     { name: 'oak_door', cn: '橡木门', tex: { top: 'door_oak_top', side: 'door_oak_bottom', bottom: 'door_oak_bottom' }, solid: false, opaque: false, hardness: 1, drops: 'wooden_door_item' });
reg('ladder',       { name: 'ladder', cn: '梯子', tex: 'ladder', render: 'cross', solid: false, opaque: false, transparent: true, hardness: 0.4, replaceable: false });
reg('clay',         { name: 'clay', cn: '黏土', tex: 'gravel', tool: 'shovel', hardness: 0.9 });
// ---- 下界 ----
reg('netherrack',   { name: 'netherrack', cn: '下界岩', tex: 'netherrack', tool: 'pickaxe', toolTier: 1, hardness: 0.6 });
reg('glowstone',    { name: 'glowstone', cn: '荧石', tex: 'glowstone', luminance: 15, hardness: 0.5, drops: 'glowstone_dust' });
reg('soul_sand',    { name: 'soul_sand', cn: '灵魂沙', tex: 'soul_sand', tool: 'shovel', hardness: 0.8, slow: true });
reg('quartz_ore',   { name: 'quartz_ore', cn: '下界石英矿石', tex: 'quartz_ore', tool: 'pickaxe', toolTier: 1, hardness: 3, drops: 'quartz' });
reg('portal',       { name: 'portal', cn: '下界传送门', tex: 'portal', render: 'cross', solid: false, opaque: false, transparent: true, luminance: 11, hardness: Infinity, drops: null, replaceable: true });
reg('nether_brick', { name: 'nether_brick', cn: '下界砖块', tex: 'nether_brick', tool: 'pickaxe', toolTier: 1, hardness: 2.2 });
reg('wool_white',   { name: 'wool_white', cn: '白色羊毛', tex: 'wool_white', hardness: 1.2, flammable: true });
reg('bed',          { name: 'bed', cn: '床', tex: { top: 'bed_top', side: 'bed_side', bottom: 'bed_bottom' }, solid: true, opaque: false, hardness: 0.8, drops: 'bed_item' });

// ============ 物品定义 ============
export const ITEMS = {};
function regItem(key, def) {
  ITEMS[key] = {
    key,
    cn: def.cn,
    icon: def.icon || key,
    stack: def.stack ?? 64,
    isItem: true,
    food: def.food || 0,          // 恢复的饥饿值
    tool: def.tool || null,       // pickaxe | axe | shovel | sword | hoe
    toolTier: def.toolTier || 0,
    durability: def.durability || 0,
    damage: def.damage || 1,      // 近战伤害
    fuel: def.fuel || 0,          // 燃烧时间（秒）
    armorType: def.armorType || null, // helmet | chestplate | leggings | boots
    defense: def.defense || 0,
  };
  return ITEMS[key];
}

regItem('stick',        { cn: '木棍', icon: 'stick', fuel: 5 });
regItem('coal',         { cn: '煤炭', icon: 'coal', fuel: 80 });
regItem('iron_ingot',   { cn: '铁锭', icon: 'iron_ingot', fuel: 0 });
regItem('gold_ingot',   { cn: '金锭', icon: 'gold_ingot' });
regItem('diamond',      { cn: '钻石', icon: 'diamond' });
regItem('redstone_item',{ cn: '红石', icon: 'redstone_item' });
regItem('apple',        { cn: '苹果', icon: 'apple', food: 4 });
regItem('bread',        { cn: '面包', icon: 'bread', food: 5 });
regItem('raw_pork',     { cn: '生猪排', icon: 'raw_pork', food: 3 });
regItem('cooked_pork',  { cn: '熟猪排', icon: 'cooked_pork', food: 8 });
regItem('beef_raw',     { cn: '生牛肉', icon: 'beef_raw', food: 3 });
regItem('steak',        { cn: '牛排', icon: 'steak', food: 8 });
regItem('egg',          { cn: '鸡蛋', icon: 'egg' });
regItem('feather',      { cn: '羽毛', icon: 'feather' });
regItem('leather',      { cn: '皮革', icon: 'leather' });
regItem('bone',         { cn: '骨头', icon: 'bone' });
regItem('arrow_item',   { cn: '箭', icon: 'arrow_item' });
regItem('gunpowder',    { cn: '火药', icon: 'gunpowder' });
regItem('string',       { cn: '线', icon: 'string' });
regItem('bucket',       { cn: '桶', icon: 'bucket', stack: 16 });
regItem('water_bucket', { cn: '水桶', icon: 'water_bucket', stack: 1 });
regItem('lava_bucket',  { cn: '岩浆桶', icon: 'lava_bucket', stack: 1 });
regItem('wheat',        { cn: '小麦', icon: 'wheat' });
regItem('wheat_seeds',  { cn: '小麦种子', icon: 'wheat_seeds' });
regItem('wooden_door_item', { cn: '橡木门', icon: 'wooden_door_item', stack: 16 });
regItem('flint',        { cn: '燧石', icon: 'flint' });
regItem('flint_and_steel', { cn: '打火石', icon: 'flint_and_steel', durability: 64, stack: 1 });
regItem('quartz',       { cn: '下界石英', icon: 'quartz' });
regItem('glowstone_dust', { cn: '荧石粉', icon: 'redstone_item' });
regItem('gold_nugget',  { cn: '金粒', icon: 'gold_nugget' });
regItem('ghast_tear',   { cn: '恶魂之泪', icon: 'ghast_tear' });
regItem('magma_cream',  { cn: '岩浆膏', icon: 'magma_cream' });
regItem('ender_pearl',  { cn: '末影珍珠', icon: 'ender_pearl', stack: 16 });
regItem('slime_ball',   { cn: '黏液球', icon: 'slime_ball' });
regItem('spider_eye',   { cn: '蜘蛛眼', icon: 'spider_eye', food: 2 });
regItem('rotten_flesh', { cn: '腐肉', icon: 'rotten_flesh', food: 4 });
regItem('wool_item',    { cn: '羊毛', icon: 'wool_white' });
regItem('bed_item',     { cn: '床', icon: 'bed_item', stack: 1 });
regItem('milk_bucket',  { cn: '牛奶桶', icon: 'milk_bucket', stack: 1 });
regItem('shears',       { cn: '剪刀', icon: 'shears', stack: 1, durability: 238 });
regItem('carrot',       { cn: '胡萝卜', icon: 'carrot', food: 3 });
regItem('potato',       { cn: '土豆', icon: 'potato', food: 1 });
regItem('beetroot',     { cn: '甜菜根', icon: 'beetroot', food: 1 });

// 烹饪扩展：碗、生/熟鸡肉、生/熟羊肉、烤土豆、甜菜汤
regItem('bowl',         { cn: '碗', icon: 'bowl' });
regItem('raw_chicken',  { cn: '生鸡肉', icon: 'raw_chicken', food: 2 });
regItem('cooked_chicken',{ cn: '熟鸡肉', icon: 'cooked_chicken', food: 6 });
regItem('raw_mutton',   { cn: '生羊肉', icon: 'raw_mutton', food: 2 });
regItem('cooked_mutton',{ cn: '熟羊肉', icon: 'cooked_mutton', food: 6 });
regItem('baked_potato', { cn: '烤土豆', icon: 'baked_potato', food: 5 });
regItem('beetroot_soup',{ cn: '甜菜汤', icon: 'beetroot_soup', food: 6, stack: 1 });

// 盔甲（头/胸/腿/脚），防御值按每件计算
const ARMOR_DEF = { leather: 1, iron: 2, golden: 1.5, diamond: 3 };
const ARMOR_NAME = { helmet: '头盔', chestplate: '胸甲', leggings: '护腿', boots: '靴子' };
const ARMOR_MAT = { leather: '皮革', iron: '铁', golden: '金', diamond: '钻石' };
for (const mat of Object.keys(ARMOR_DEF)) {
  for (const type of Object.keys(ARMOR_NAME)) {
    regItem(`${mat}_${type}`, {
      cn: `${ARMOR_MAT[mat]}${ARMOR_NAME[type]}`,
      icon: `${mat}_${type}`,
      armorType: type,
      defense: ARMOR_DEF[mat],
    });
  }
}

// 工具：等级 1木 2石 3铁 4钻（金效率高但耐久低）
const TIERS = { wooden: 1, stone: 2, iron: 3, golden: 2, diamond: 4 };
const DUR = { wooden: 59, stone: 131, iron: 250, golden: 32, diamond: 1561 };
for (const mat of Object.keys(TIERS)) {
  regItem(`${mat}_pickaxe`, { cn: `${{wooden:'木',stone:'石',iron:'铁',golden:'金',diamond:'钻石'}[mat]}镐`, tool: 'pickaxe', toolTier: TIERS[mat], durability: DUR[mat], stack: 1, damage: 2 });
  regItem(`${mat}_axe`,     { cn: `${{wooden:'木',stone:'石',iron:'铁',golden:'金',diamond:'钻石'}[mat]}斧`, tool: 'axe', toolTier: TIERS[mat], durability: DUR[mat], stack: 1, damage: 3 });
  regItem(`${mat}_shovel`,  { cn: `${{wooden:'木',stone:'石',iron:'铁',golden:'金',diamond:'钻石'}[mat]}锹`, tool: 'shovel', toolTier: TIERS[mat], durability: DUR[mat], stack: 1, damage: 1.5 });
  regItem(`${mat}_hoe`,     { cn: `${{wooden:'木',stone:'石',iron:'铁',golden:'金',diamond:'钻石'}[mat]}锄`, tool: 'hoe', toolTier: TIERS[mat], durability: DUR[mat], stack: 1, damage: 1 });
  regItem(`${mat}_sword`,   { cn: `${{wooden:'木',stone:'石',iron:'铁',golden:'金',diamond:'钻石'}[mat]}剑`, tool: 'sword', toolTier: TIERS[mat], durability: DUR[mat], stack: 1, damage: 4 + TIERS[mat] });
}

// 通过名字查找（方块或物品）
export function getDef(name) {
  if (typeof name === 'number') return BLOCKS[name];
  return BLOCKS[name] || ITEMS[name] || null;
}

// ============ 结构相关方块（必须追加在末尾以兼容旧存档）============
reg('mossy_cobblestone', {
  name: 'mossy_cobblestone', cn: '苔石',
  tex: 'mossy_cobblestone', tool: 'pickaxe', toolTier: 1, hardness: 2.2
});
reg('chest', {
  name: 'chest', cn: '箱子',
  tex: { top: 'chest_top', side: 'chest_side', front: 'chest_front', bottom: 'chest_side' },
  tool: 'axe', hardness: 1.5, drops: 'chest_item'
});
reg('mob_spawner', {
  name: 'mob_spawner', cn: '刷怪笼',
  tex: 'mob_spawner', tool: 'pickaxe', toolTier: 1, hardness: 5, luminance: 7
});

// 农场相关方块（追加在末尾以兼容旧存档）
reg('farmland', {
  name: 'farmland', cn: '耕地',
  tex: 'farmland', tool: 'hoe', hardness: 0.9, drops: 'dirt'
});

// 作物阶段：小麦 8 阶段，胡萝卜/土豆/甜菜 4 阶段
export const CROP_STAGES = {};
function regCrop(key, def) {
  const b = reg(key, {
    name: key, cn: def.cn,
    tex: key,
    render: 'cross', solid: false, opaque: false, transparent: true,
    replaceable: true, hardness: 0.05, drops: def.drops,
    cropType: def.cropType, stage: def.stage, mature: def.mature,
    seedDrop: def.seedDrop, produceDrop: def.produceDrop,
  });
  if (!CROP_STAGES[def.cropType]) CROP_STAGES[def.cropType] = [];
  CROP_STAGES[def.cropType][def.stage] = b.id;
  return b;
}

for (let i = 0; i < 8; i++) {
  regCrop(`wheat_stage_${i}`, {
    cn: `小麦（阶段 ${i}）`, cropType: 'wheat', stage: i, mature: i === 7,
    drops: i === 7 ? 'wheat' : 'wheat_seeds',
    seedDrop: 'wheat_seeds', produceDrop: 'wheat',
  });
}
for (let i = 0; i < 4; i++) {
  regCrop(`carrots_stage_${i}`, {
    cn: `胡萝卜（阶段 ${i}）`, cropType: 'carrots', stage: i, mature: i === 3,
    drops: 'carrot', seedDrop: 'carrot', produceDrop: 'carrot',
  });
  regCrop(`potatoes_stage_${i}`, {
    cn: `土豆（阶段 ${i}）`, cropType: 'potatoes', stage: i, mature: i === 3,
    drops: 'potato', seedDrop: 'potato', produceDrop: 'potato',
  });
  regCrop(`beetroots_stage_${i}`, {
    cn: `甜菜（阶段 ${i}）`, cropType: 'beetroots', stage: i, mature: i === 3,
    drops: 'beetroot', seedDrop: 'beetroot', produceDrop: 'beetroot',
  });
}

regItem('chest_item', { cn: '箱子', icon: 'chest_item', stack: 64 });

// ============ End / 终局内容（追加在末尾以兼容旧存档）============
// 末地方块
reg('end_stone', { name: 'end_stone', cn: '末地石', tex: 'end_stone', tool: 'pickaxe', toolTier: 1, hardness: 3 });
reg('end_stone_bricks', { name: 'end_stone_bricks', cn: '末地石砖', tex: 'end_stone_bricks', tool: 'pickaxe', toolTier: 1, hardness: 3 });
reg('purpur_block', { name: 'purpur_block', cn: '紫珀块', tex: 'purpur_block', tool: 'pickaxe', toolTier: 1, hardness: 1.5 });
reg('purpur_pillar', { name: 'purpur_pillar', cn: '紫珀柱', tex: { top: 'purpur_pillar_top', side: 'purpur_pillar_side', bottom: 'purpur_pillar_top' }, tool: 'pickaxe', toolTier: 1, hardness: 1.5 });
reg('chorus_plant', { name: 'chorus_plant', cn: '折跃植物', tex: 'chorus_plant', render: 'cross', solid: false, opaque: false, transparent: true, replaceable: true, hardness: 0.4 });
reg('chorus_flower', { name: 'chorus_flower', cn: '折跃花', tex: 'chorus_flower', render: 'cross', solid: false, opaque: false, transparent: true, replaceable: true, hardness: 0.4 });
reg('dragon_egg', { name: 'dragon_egg', cn: '龙蛋', tex: 'dragon_egg', hardness: 3, drops: 'dragon_egg' });
reg('end_portal_frame', { name: 'end_portal_frame', cn: '末地传送门框架', tex: { top: 'end_portal_frame_top', side: 'end_portal_frame_side', bottom: 'end_stone' }, hardness: Infinity, drops: null });
reg('end_portal', { name: 'end_portal', cn: '末地传送门', tex: 'end_portal', render: 'cross', solid: false, opaque: false, transparent: true, luminance: 11, hardness: Infinity, drops: null, replaceable: true });
reg('end_crystal', { name: 'end_crystal', cn: '末影水晶', tex: 'end_crystal', render: 'cross', solid: false, opaque: false, transparent: true, luminance: 10, hardness: 0.2, drops: null });
reg('enchanting_table', { name: 'enchanting_table', cn: '附魔台', tex: { top: 'enchanting_table_top', side: 'enchanting_table_side', bottom: 'obsidian' }, tool: 'pickaxe', toolTier: 1, hardness: 5 });
reg('brewing_stand', { name: 'brewing_stand', cn: '酿造台', tex: 'brewing_stand', render: 'cross', solid: false, opaque: false, transparent: true, hardness: 0.5, drops: 'brewing_stand' });

// 终局物品
regItem('bow', { cn: '弓', icon: 'bow', stack: 1 });
regItem('ender_eye', { cn: '末影之眼', icon: 'ender_eye', stack: 16 });
regItem('blaze_rod', { cn: '烈焰棒', icon: 'blaze_rod', fuel: 120 });
regItem('blaze_powder', { cn: '烈焰粉', icon: 'blaze_powder' });
regItem('lapis_lazuli', { cn: '青金石', icon: 'lapis_lazuli' });
regItem('chorus_fruit', { cn: ' chorus 果', icon: 'chorus_fruit', food: 4 });
regItem('glass_bottle', { cn: '玻璃瓶', icon: 'glass_bottle' });
regItem('water_bottle', { cn: '水瓶', icon: 'water_bottle', stack: 1 });
regItem('potion_speed', { cn: '迅捷药水', icon: 'potion_speed', stack: 1 });
regItem('potion_strength', { cn: '力量药水', icon: 'potion_strength', stack: 1 });
regItem('potion_regeneration', { cn: '再生药水', icon: 'potion_regeneration', stack: 1 });
regItem('potion_instant_health', { cn: '治疗药水', icon: 'potion_instant_health', stack: 1 });
regItem('shulker_shell', { cn: '潜影壳', icon: 'shulker_shell' });

// 新方块追加到末尾，保持旧存档中已有的数字 ID。
reg('terracotta', { name: 'terracotta', cn: '赤陶岩', tex: 'terracotta', tool: 'pickaxe', toolTier: 1, hardness: 1.8 });
reg('ochre_rock', { name: 'ochre_rock', cn: '赭砂岩', tex: 'ochre_rock', tool: 'pickaxe', toolTier: 1, hardness: 1.6 });
reg('peat', { name: 'peat', cn: '湿地泥炭', tex: 'peat', tool: 'shovel', hardness: 0.65 });
reg('pine_needles', { name: 'pine_needles', cn: '雪松针叶', tex: 'pine_needles', opaque: false, hardness: 0.35, drops: null });
reg('reeds', { name: 'reeds', cn: '芦苇', tex: 'reeds', render: 'cross', solid: false, opaque: false, transparent: true, replaceable: true, hardness: 0.1 });
reg('survey_beacon', { name: 'survey_beacon', cn: '远行信标', tex: 'survey_beacon', luminance: 11, hardness: Infinity, drops: null });
regItem('fishing_rod', { cn: '钓竿', durability: 64, stack: 1 });
regItem('silverfish_food', { cn: '生银鳞鱼', food: 2 });
regItem('cooked_silverfish', { cn: '烤银鳞鱼', food: 6 });
regItem('return_compass', { cn: '归营罗盘', stack: 1 });
reg('wild_trace', { name: 'wild_trace', cn: '野外踪迹', tex: 'wild_trace', render: 'dust', solid: false, opaque: false, replaceable: true, hardness: 0.1, drops: null });
reg('field_bell', { name: 'field_bell', cn: '回声警铃', tex: 'field_bell', tool: 'pickaxe', hardness: 1.4 });
regItem('field_bait', { cn: '野外诱饵' });
regItem('briar_fiber', { cn: '棘刺纤维' });
regItem('reed_carapace', { cn: '芦泥壳片' });
regItem('echo_shard', { cn: '响岩碎片' });
regItem('ridge_horn', { cn: '风磨岩角' });
regItem('reed_boots', { cn: '踏泥靴', armorType: 'boots', defense: 2, durability: 140, stack: 1 });
regItem('trail_hood', { cn: '行者头巾', armorType: 'helmet', defense: 1, durability: 120, stack: 1 });
reg('camp_map', { name: 'camp_map', cn: '地图墙', tex: 'camp_map', tool: 'axe', hardness: 1.2 });
reg('camp_larder', { name: 'camp_larder', cn: '储粮柜', tex: 'camp_larder', tool: 'axe', hardness: 1.4 });
reg('camp_workshop', { name: 'camp_workshop', cn: '修装台', tex: 'camp_workshop', tool: 'pickaxe', hardness: 2 });
reg('trail_post', { name: 'trail_post', cn: '商路路标', tex: 'trail_post', tool: 'axe', hardness: 1.4, luminance: 5 });
reg('sluice_valve', { name: 'sluice_valve', cn: '排水阀', tex: 'sluice_valve', hardness: Infinity, drops: null });
reg('sluice_gate', { name: 'sluice_gate', cn: '水闸', tex: 'sluice_gate', tool: 'pickaxe', toolTier: 1, hardness: 3, drops: null });
regItem('prism_fragment', { cn: '潮汐棱晶' });
regItem('river_skiff', { cn: '木制小艇', icon: 'oak_planks', stack: 1 });
regItem('reed_perch', { cn: '芦纹鲈', icon: 'silverfish_food', food: 3 });
regItem('smoked_perch', { cn: '熏芦纹鲈', icon: 'cooked_silverfish', food: 8 });
regItem('night_eel', { cn: '夜潮鳗', icon: 'silverfish_food', food: 3 });
regItem('roasted_eel', { cn: '烤夜潮鳗', icon: 'cooked_silverfish', food: 9 });
regItem('trail_ration', { cn: '耐存行粮', icon: 'bread', food: 7 });
reg('survey_lantern', { name: 'survey_lantern', cn: '棱镜提灯', tex: 'survey_lantern', luminance: 14, hardness: 0.7 });
regItem('frost_mantle', { cn: '耐寒外衣', icon: 'leather_chestplate', armorType: 'chestplate', defense: 3, durability: 185, stack: 1 });
regItem('basalt_scale', { cn: '暮岩鳞片', icon: 'magma_cream' });
regItem('wing_silk', { cn: '折光翼丝', icon: 'string' });
reg('realm_valve', { name: 'realm_valve', cn: '暮岩阀门', tex: 'sluice_valve', hardness: Infinity, drops: null, luminance: 6 });
reg('realm_prism', { name: 'realm_prism', cn: '末地棱镜', tex: 'survey_lantern', hardness: Infinity, drops: null, luminance: 11 });
reg('realm_cache', { name: 'realm_cache', cn: '巡路员补给柜', tex: 'camp_larder', hardness: Infinity, drops: null });
reg('realm_shortcut', { name: 'realm_shortcut', cn: '高处检修控制器', tex: 'sluice_valve', hardness: Infinity, drops: null, luminance: 7 });
reg('silk_rope', { name: 'silk_rope', cn: '翼丝攀降索', tex: 'ladder', render: 'cross', solid: false, opaque: false, transparent: true, hardness: 0.4 });
reg('heatway', { name: 'heatway', cn: '暮岩踏板', tex: 'ochre_rock', tool: 'pickaxe', hardness: 2.4 });
reg('glacier', { name: 'glacier', cn: '蓝冰柱', tex: 'glacier', tool: 'pickaxe', hardness: 1.3 });
reg('lake_ice', { name: 'lake_ice', cn: '镜湖冰', tex: 'lake_ice', tool: 'pickaxe', hardness: 1 });
reg('frost_lamp', { name: 'frost_lamp', cn: '冰晶灯', tex: 'frost_lamp', luminance: 13, hardness: 1.2 });

export function getEnchLevel(stack, id) {
  if (!stack?.ench?.length) return 0;
  return stack.ench.reduce((max, e) => e.id === id ? Math.max(max, e.lvl) : max, 0);
}

// 工具对某方块的挖掘速度倍率
const TOOL_SPEED = { 1: 2, 2: 4, 3: 6, 4: 8 };
export function breakTime(blockDef, heldItem) {
  if (!blockDef || blockDef.hardness === Infinity) return Infinity;
  let speed = 1;
  let effective = false;
  if (heldItem && heldItem.tool && blockDef.tool === heldItem.tool && heldItem.toolTier >= (blockDef.toolTier || 0)) {
    speed = TOOL_SPEED[heldItem.toolTier] || 1;
    effective = true;
  } else if (heldItem && heldItem.tool && blockDef.tool === heldItem.tool) {
    speed = TOOL_SPEED[heldItem.toolTier] || 1; // 等级不够也快但不掉东西
  }
  const effLevel = getEnchLevel(heldItem, 'efficiency');
  speed *= 1 + effLevel * 0.3;
  const needsTool = blockDef.toolTier > 0 && !effective;
  let t = blockDef.hardness * (needsTool ? 3.33 : 1.5) / speed;
  return Math.max(0.05, t);
}

// 破坏后是否掉落（需要正确等级的工具才有掉落）
export function willDrop(blockDef, heldItem) {
  if (blockDef.drops === null) return false;
  if (blockDef.toolTier > 0) {
    return !!(heldItem && heldItem.tool === blockDef.tool && heldItem.toolTier >= blockDef.toolTier);
  }
  return true;
}
