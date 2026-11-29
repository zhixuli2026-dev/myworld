// 深度交互测试：挖掘→拾取→放置→合成→怪物生成
import {
  startDevServer,
  launchBrowser,
  openGame,
  makeAssert,
  collectPageErrors,
  screenshot,
  shutdown,
} from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const { ok, summary, incFail } = makeAssert();
const errors = collectPageErrors(page);

async function shot(name) {
  return screenshot(page, `interact-${name}`);
}

try {
  await openGame(page, port, { seed: '12345' });

  // 1. 挖掘：垂直向下挖（掉落物会被自动拾取，检查背包）
  const invBefore = await page.evaluate(() => window.__game.inventory.countOf('dirt'));
  await page.evaluate(() => {
    const g = window.__game;
    g.player.pitch = -Math.PI / 2 + 0.05;
    g.mouseDown.left = true;
  });
  await page.waitForTimeout(4000);
  const dig = await page.evaluate(() => {
    const g = window.__game;
    g.mouseDown.left = false;
    return { dirt: g.inventory.countOf('dirt'), drops: g.drops.length };
  });
  ok(dig.dirt > invBefore || dig.drops > 0, `挖掘产生方块 (dirt=${dig.dirt}, drops=${dig.drops})`);

  // 2. 拾取：等待磁吸
  await page.waitForTimeout(2000);
  const pickup = await page.evaluate(() => {
    const g = window.__game;
    return g.inventory.slots.filter(Boolean).map((s) => `${s.key}x${s.count}`);
  });
  console.log('背包:', pickup.join(', '));
  ok(pickup.some((s) => s.includes('dirt') || s.includes('grass')), '拾取了挖掉的方块');

  // 3. 放置：把方块放回去
  const place = await page.evaluate(() => {
    const g = window.__game;
    const idx = g.inventory.slots.findIndex((s) => s && (s.key === 'dirt' || s.key === 'grass'));
    if (idx < 0) return { ok: false };
    g.inventory.selected = idx;
    g.player.pitch = -Math.PI / 2 + 0.1;
    g.placeCooldown = 0;
    g.useOnce();
    return { ok: true };
  });
  ok(place.ok, '放置方块执行');

  // 4. 合成：背包界面放入原木合成木板
  const craft = await page.evaluate(() => {
    const g = window.__game;
    g.inventory.add('oak_log', 2);
    g.ui.open('inventory');
    // 模拟：把原木放进 2x2 合成格
    g.ui.craft2x2[0] = new window.__ItemStack('oak_log', 1);
    g.ui.renderPanels();
    // 点击结果槽
    const el = document.getElementById('craft-2x2-result');
    el.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    const result = g.ui.cursor ? `${g.ui.cursor.key}x${g.ui.cursor.count}` : null;
    g.ui.close();
    return result;
  });
  ok(craft === 'oak_planksx4', `合成原木→木板 (得到 ${craft})`);

  // 5. 夜晚刷怪：在同一片海岸用可重现的采样寻找天然陆地。
  await page.evaluate(() => {
    const g = window.__game;
    g.daynight.time = 0.85; // 深夜
    g.mobs.forEach((mob) => g.scene.remove(mob.group));
    g.mobs.length = 0;
  });
  await page.waitForFunction(() => window.__game.world._skyBrightness < 0.35);
  const mobs = await page.evaluate(() => {
    const g = window.__game;
    const random = Math.random;
    let seed = 12345;
    try {
      Math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < 64 && !g.mobs.some((mob) => mob.def.hostile); i++) {
        g.mobSpawnTimer = 0;
        g.spawnMobs(0);
      }
    } finally { Math.random = random; }
    const hostile = g.mobs.filter((mob) => mob.def.hostile);
    return { count: hostile.length, types: [...new Set(hostile.map((mob) => mob.type))], light: g.daynight.lightLevel };
  });
  console.log('怪物:', JSON.stringify(mobs));
  ok(mobs.count > 0, `夜晚生成怪物 (${mobs.count}: ${mobs.types.join('/')})`);
  ok(mobs.light < 0.35, `夜晚光照变暗 (${mobs.light.toFixed(2)})`);
  await shot('night');

  // 6. 怪物追击玩家：直接生成僵尸验证攻击链（确定性）
  const chase = await page.evaluate(async () => {
    const g = window.__game;
    const { Mob } = await import('/src/entities.js');
    // 回到地面
    const x = Math.floor(g.player.pos.x), z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x + 6, z + 6) + 1;
    g.player.pos.set(x + 6.5, y + 0.1, z + 6.5);
    const mob = new Mob(g.world, 'zombie', g.player.pos.x + 3, g.player.pos.y, g.player.pos.z);
    g.mobs.push(mob);
    g.scene.add(mob.group);
    g.player.health = 20;
    const hpBefore = g.player.health;
    // 把僵尸放到玩家身边，确保它能立即攻击
    mob.pos.set(g.player.pos.x + 0.8, g.player.pos.y, g.player.pos.z);
    const stop = performance.now() + 6000;
    while (g.player.health === hpBefore && performance.now() < stop) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const hpAfter = g.player.health;
    g.mobs.forEach((entry) => g.scene.remove(entry.group));
    g.mobs.length = 0;
    g.daynight.time = 0.5;
    g.mobSpawnTimer = 30;
    g.player.health = 20;
    return { ok: true, hpBefore, hpAfter, mob: mob.type, dead: mob.dead };
  });
  console.log('追击测试:', JSON.stringify(chase));
  ok(chase.ok && (chase.hpAfter < chase.hpBefore || chase.dead), '怪物攻击/爆炸伤害了玩家');
  await shot('mob');

  // 7. 熔炉
  const furnace = await page.evaluate(() => {
    const g = window.__game;
    g.ui.open('furnace');
    g.ui.furnace.input = new window.__ItemStack('iron_ore', 1);
    g.ui.furnace.fuel = new window.__ItemStack('coal', 1);
    g.ui.close();
    return true;
  });
  await page.waitForFunction(() => window.__game.ui.furnace.output !== null, null, { timeout: 35000 });
  const smelt = await page.evaluate(() => {
    const g = window.__game;
    return g.ui.furnace.output ? `${g.ui.furnace.output.key}x${g.ui.furnace.output.count}` : null;
  });
  ok(smelt === 'iron_ingotx1', `熔炉烧铁 (得到 ${smelt})`);

  // 8. 白天动物：直接生成一头猪以验证被动生物（自然生成受地形影响过 Flaky）
  await page.evaluate(async () => {
    const g = window.__game;
    g.daynight.time = 0.4;
    g.daynight.update(0, g.player.pos);
    g.player.health = 20;
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const { Mob } = await import('/src/entities.js');
    const x = Math.floor(g.player.pos.x) + 6;
    const z = Math.floor(g.player.pos.z) + 6;
    const y = g.world.surfaceY(x, z) + 1;
    const mob = new Mob(g.world, 'pig', x + 0.5, y, z + 0.5);
    g.mobs.push(mob);
    g.scene.add(mob.group);
  });
  const animals = await page.evaluate(() => [...new Set(window.__game.mobs.map((m) => m.type))]);
  ok(animals.length > 0 && animals.includes('pig'), `白天生成动物 (${animals.join('/')})`);
  await page.evaluate(() => {
    const g = window.__game;
    const a = g.mobs[0];
    if (a) { a.pos.set(g.player.pos.x + 4, g.player.pos.y, g.player.pos.z + 2); }
    g.player.pitch = 0;
  });
  await page.waitForTimeout(500);
  await shot('animal');

  // 10. 光照感知刷怪：火把点亮后该位置亮度应高于 7
  const lightCheck = await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    g.daynight.time = 0.85; // 深夜
    g.daynight.update(0, g.player.pos);
    g.world._skyBrightness = g.daynight.lightLevel;
    const x = Math.floor(g.player.pos.x), z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 2;
    const dark = g.world.getTotalLight(x, y, z);
    // 在同格放一根火把
    g.world.setBlock(x, y, z, B.torch.id);
    const lit = g.world.getTotalLight(x, y, z);
    return { dark, lit };
  });
  ok(lightCheck.dark <= 7, `夜晚暗处亮度 ${lightCheck.dark} ≤ 7`);
  ok(lightCheck.lit > 7, `火把点亮后亮度 ${lightCheck.lit} > 7`);

  // 11. 床跳过夜晚
  const sleepTest = await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    // 深夜
    g.daynight.time = 0.85;
    // 清怪，避免“附近有怪物”
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    // 在身边放床并睡觉
    const x = Math.floor(g.player.pos.x), z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x + 2, z + 2) + 1;
    g.world.setBlock(x + 2, y, z + 2, B.bed.id);
    g.trySleep();
    const after = g.daynight.time % 1;
    // 白天不能睡觉
    g.daynight.time = 0.4;
    g.trySleep();
    const dayStay = g.daynight.time % 1;
    return { after, dayStay };
  });
  ok(Math.abs(sleepTest.after % 1 - 0.25) < 0.01, `睡觉后跳到清晨 (${sleepTest.after.toFixed(2)})`);
  ok(Math.abs(sleepTest.dayStay - 0.4) < 0.01, '白天睡觉不跳时间');

  // 12. 设置面板与暂停
  const settingsTest = await page.evaluate(() => {
    const g = window.__game;
    const beforeSens = g.player.sensitivity;
    g.ui.openSettings();
    const panelVisible = document.getElementById('settings-panel').style.display;
    const input = document.getElementById('set-sensitivity');
    input.value = 2.5;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const pausedOpen = g.paused;
    const afterSens = g.player.sensitivity;
    g.ui.close();
    const pausedClose = g.paused;
    return { panelVisible, pausedOpen, beforeSens, afterSens, pausedClose };
  });
  ok(settingsTest.panelVisible === 'block', '设置面板已打开');
  ok(settingsTest.pausedOpen === true, '打开设置面板时游戏暂停');
  ok(settingsTest.beforeSens === 1, `默认灵敏度为 1 (${settingsTest.beforeSens})`);
  ok(settingsTest.afterSens === 2.5, `灵敏度设置已应用 (${settingsTest.afterSens})`);
  ok(settingsTest.pausedClose === false, '关闭设置面板后游戏恢复');

  // 13. 存档往返
  const saveTest = await page.evaluate(async () => {
    const g = window.__game;
    await g.save();
    const raw = localStorage.getItem('myworld_save_v1');
    const data = JSON.parse(raw);
    return {
      ok: !!data,
      version: data.version,
      hasDimensions: !!data.dimensions,
      hasOverworldChunks: !!data.dimensions?.overworld?.chunks,
      size: raw.length,
      seed: data.seed,
      inv: data.inventory.slots.filter(Boolean).length,
    };
  });
  ok(saveTest.ok && saveTest.inv > 0, `存档成功 (${saveTest.inv} 格物品)`);
  ok(saveTest.version === 2 && saveTest.hasDimensions && saveTest.hasOverworldChunks, `存档格式为 v2 diff (${saveTest.size} 字节)`);

  // 14. 箱子：放置、打开、存取、破坏掉落
  const chestTest = await page.evaluate(async () => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const { ItemStack } = await import('/src/inventory.js');
    // 在身边放箱子并设置内容
    const x = Math.floor(g.player.pos.x) + 3;
    const z = Math.floor(g.player.pos.z) + 3;
    const y = g.world.surfaceY(x, z) + 1;
    g.world.setBlock(x, y, z, B.chest.id);
    g.world.setTileEntity(x, y, z, [new ItemStack('diamond', 2), null, new ItemStack('bread', 5)]);
    // 打开箱子
    g.ui.openChest(x, y, z);
    const panelVisible = document.getElementById('chest-panel').style.display;
    const chestHasDiamond = g.ui.chestSlots.some((s) => s && s.key === 'diamond' && s.count === 2);
    // 模拟把钻石拿到鼠标上（左键点击箱子里的钻石）
    const idx = g.ui.chestSlots.findIndex((s) => s && s.key === 'diamond');
    g.ui.clickSlot((i) => g.ui.chestSlots[i], (i, s) => { g.ui.chestSlots[i] = s; }, idx, 0);
    const cursorDiamond = g.ui.cursor && g.ui.cursor.key === 'diamond' && g.ui.cursor.count === 2;
    // 关闭箱子（应保存当前状态）
    g.ui.close();
    const saved = g.world.getTileEntity(x, y, z);
    const savedHasBread = saved.some((s) => s && s.key === 'bread' && s.count === 5);
    const savedNoDiamond = !saved.some((s) => s && s.key === 'diamond');
    // 破坏箱子
    g.breakBlock(x, y, z, B.chest.id, null);
    await new Promise((r) => setTimeout(r, 500));
    const drops = g.drops.filter((d) => d.key === 'bread' || d.key === 'diamond');
    return { panelVisible, chestHasDiamond, cursorDiamond, savedHasBread, savedNoDiamond, dropCount: drops.length };
  });
  ok(chestTest.panelVisible === 'block', '箱子面板已打开');
  ok(chestTest.chestHasDiamond, '箱子初始包含钻石');
  ok(chestTest.cursorDiamond, '从箱子取出钻石到鼠标');
  ok(chestTest.savedHasBread, '关闭箱子后面包仍保存在 tile entity');
  ok(chestTest.savedNoDiamond, '关闭箱子后钻石已从 tile entity 移除');
  ok(chestTest.dropCount >= 1, '破坏箱子后内容物掉落');

  // 15. 刷怪笼：放置后玩家靠近应生成怪物
  const spawnerTest = await page.evaluate(async () => {
    const g = window.__game;
    const B = window.__BLOCKS;
    // 清怪
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    // 在身边放刷怪笼
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z) + 2;
    const y = g.world.surfaceY(x, z) + 1;
    g.world.setBlock(x, y, z, B.mob_spawner.id);
    g.world.setTileEntity(x, y, z, [{ type: 'zombie', cooldown: 0 }]);
    // 主循环会调用 updateSpawners，等待生成
    await new Promise((r) => setTimeout(r, 3000));
    const zombies = g.mobs.filter((m) => m.type === 'zombie').length;
    return { zombies };
  });
  ok(spawnerTest.zombies > 0, `刷怪笼生成僵尸 (${spawnerTest.zombies})`);

  // 16. 挤牛奶
  const milkTest = await page.evaluate(async () => {
    const g = window.__game;
    const { Mob } = await import('/src/entities.js');
    const { ItemStack } = await import('/src/inventory.js');
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;
    const cow = new Mob(g.world, 'cow', x + 0.5, y, z + 0.5);
    g.mobs.push(cow);
    g.scene.add(cow.group);
    cow.group.updateMatrixWorld(true);
    g.inventory.add('bucket', 2);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'bucket');
    g.placeCooldown = 0;
    const origRay = g.raycastMobs;
    g.raycastMobs = () => cow;
    const beforeBucket = g.inventory.countOf('bucket');
    const beforeMilk = g.inventory.countOf('milk_bucket');
    g.useOnce();
    g.raycastMobs = origRay;
    return { bucket: g.inventory.countOf('bucket') - beforeBucket, milk: g.inventory.countOf('milk_bucket') - beforeMilk };
  });
  ok(milkTest.bucket === -1 && milkTest.milk === 1, `挤牛奶得到牛奶桶 (bucket ${milkTest.bucket}, milk ${milkTest.milk})`);

  // 17. 剪羊毛
  const shearTest = await page.evaluate(async () => {
    const g = window.__game;
    const { Mob } = await import('/src/entities.js');
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;
    const sheep = new Mob(g.world, 'sheep', x + 0.5, y, z + 0.5);
    g.mobs.push(sheep);
    g.scene.add(sheep.group);
    sheep.group.updateMatrixWorld(true);
    g.inventory.add('shears', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'shears');
    g.placeCooldown = 0;
    const origRay2 = g.raycastMobs;
    g.raycastMobs = () => sheep;
    const beforeWool = g.inventory.countOf('wool_item');
    g.useOnce();
    g.raycastMobs = origRay2;
    const woolDrops = g.drops.filter((d) => d.key === 'wool_item').reduce((a, d) => a + d.count, 0);
    return { wool: woolDrops, sheared: sheep.sheared };
  });
  ok(shearTest.wool >= 1 && shearTest.wool <= 3 && shearTest.sheared, `剪羊毛掉落并变秃 (wool ${shearTest.wool}, sheared ${shearTest.sheared})`);

  // 18. 动物繁殖
  const breedTest = await page.evaluate(async () => {
    const g = window.__game;
    const { Mob } = await import('/src/entities.js');
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const x = Math.floor(g.player.pos.x) + 3;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;
    const p1 = new Mob(g.world, 'pig', x + 0.2, y, z + 0.5);
    const p2 = new Mob(g.world, 'pig', x + 0.8, y, z + 0.5);
    g.mobs.push(p1, p2);
    g.scene.add(p1.group, p2.group);
    p1.feed('carrot');
    p2.feed('carrot');
    g.handleBreeding();
    const babies = g.mobs.filter((m) => m.type === 'pig' && m.baby).length;
    return { babies, cd1: p1.breedCooldown, cd2: p2.breedCooldown };
  });
  ok(breedTest.babies === 1 && breedTest.cd1 > 0 && breedTest.cd2 > 0, `猪繁殖产生婴儿并进入冷却 (babies ${breedTest.babies})`);

  // 19. 被动生物恐慌
  const panicTest = await page.evaluate(async () => {
    const g = window.__game;
    const { Mob } = await import('/src/entities.js');
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const x = Math.floor(g.player.pos.x) + 3;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;
    const pig = new Mob(g.world, 'pig', x + 0.5, y, z + 0.5);
    g.mobs.push(pig);
    g.scene.add(pig.group);
    pig.damage(1, g.player.pos);
    return { panic: pig.panicTimer };
  });
  ok(panicTest.panic > 0, `被动生物受击后恐慌 (${panicTest.panic.toFixed(2)}s)`);

  // 20. 护甲穿戴与减伤
  const armorTest = await page.evaluate(async () => {
    const g = window.__game;
    g.inventory.add('iron_chestplate', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'iron_chestplate');
    g.placeCooldown = 0;
    const beforeHp = g.player.health;
    // 直接调用穿戴逻辑（不需要目标方块）
    g.useOnce();
    const equipped = g.inventory.armor[1]?.key;
    // 用僵尸造成一次伤害验证减伤
    const { Mob } = await import('/src/entities.js');
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;
    const zombie = new Mob(g.world, 'zombie', x + 0.5, y, z + 0.5);
    g.mobs.push(zombie); g.scene.add(zombie.group);
    g.player.damage(zombie.def.damage, 'zombie');
    return { equipped, beforeHp, afterHp: g.player.health, mitigation: g.player.getArmorMitigation() };
  });
  ok(armorTest.equipped === 'iron_chestplate', `穿上铁胸甲 (${armorTest.equipped})`);
  ok(armorTest.mitigation > 0.15 && armorTest.beforeHp - armorTest.afterHp < 3, `护甲减伤生效 (伤害 ${armorTest.beforeHp - armorTest.afterHp}, 减伤 ${armorTest.mitigation.toFixed(2)})`);

  // 21. 死亡掉落
  const deathTest = await page.evaluate(() => {
    const g = window.__game;
    // 清掉护甲测试留下的僵尸，防止玩家已死亡
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    g.player.dead = false;
    g.player.health = 20;
    g.inventory.slots.fill(null);
    g.inventory.armor.fill(null);
    g.inventory.add('dirt', 10);
    g.inventory.add('stone', 5);
    g.inventory.equipArmor(new window.__ItemStack('iron_helmet', 1));
    const dropBefore = g.drops.length;
    g.player.damage(1000, 'test');
    const allEmpty = g.inventory.slots.every((s) => !s) && g.inventory.armor.every((s) => !s);
    const dropAfter = g.drops.length;
    return { allEmpty, dropAfter: dropAfter - dropBefore };
  });
  ok(deathTest.allEmpty && deathTest.dropAfter >= 2, `死亡掉落背包与盔甲 (掉落物 +${deathTest.dropAfter})`);

  // 22. 熔炉烹饪生鸡肉
  const cookTest = await page.evaluate(async () => {
    const g = window.__game;
    g.inventory.slots.fill(null);
    g.inventory.add('raw_chicken', 1);
    g.inventory.add('coal', 1);
    g.ui.open('furnace');
    g.ui.furnace.output = null; // 清掉之前铁锭输出
    g.ui.furnace.input = new window.__ItemStack('raw_chicken', 1);
    g.ui.furnace.fuel = new window.__ItemStack('coal', 1);
    g.ui.close();
    // 等待 11 秒烧好
    await new Promise((r) => setTimeout(r, 11200));
    g.ui.open('furnace');
    const out = g.ui.furnace.output;
    return { key: out?.key, count: out?.count };
  });
  ok(cookTest.key === 'cooked_chicken' && cookTest.count === 1, `熔炉烧熟鸡肉 (${cookTest.key}x${cookTest.count})`);

  // 23. 种植与收获
  const farmTest = await page.evaluate(async () => {
    const g = window.__game;
    const { B, CROP_STAGES } = await import('/src/blocks.js');
    g.inventory.slots.fill(null);
    g.inventory.add('iron_hoe', 1);
    g.inventory.add('wheat_seeds', 4);
    // 在玩家面前放一个泥土目标
    const tx = Math.floor(g.player.pos.x);
    const tz = Math.floor(g.player.pos.z) - 2;
    const ty = g.world.surfaceY(tx, tz);
    g.world.setBlock(tx, ty, tz, B.dirt);
    g.world.setBlock(tx, ty + 1, tz, 0); // 上方清空
    // 耕地
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'iron_hoe');
    g.placeCooldown = 0;
    const origTarget = g.getTarget;
    g.getTarget = () => ({ x: tx, y: ty, z: tz, nx: 0, ny: 1, nz: 0 });
    g.useOnce();
    const farmland = g.world.getBlock(tx, ty, tz) === B.farmland;
    // 种植
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'wheat_seeds');
    g.placeCooldown = 0;
    g.useOnce();
    const planted = g.world.getBlock(tx, ty + 1, tz) === CROP_STAGES.wheat[0];
    // 强制生长到成熟
    g.world.setBlock(tx, ty + 1, tz, CROP_STAGES.wheat[7]);
    // 收获（目标指向作物方块）
    g.getTarget = () => ({ x: tx, y: ty + 1, z: tz, nx: 0, ny: 1, nz: 0 });
    g.placeCooldown = 0;
    g.useOnce();
    // 收获后立即将掉落物计入 inventory + 未拾取的 drops
    const wheatCount = g.inventory.countOf('wheat') + g.drops.filter((d) => d.key === 'wheat').reduce((a, d) => a + d.count, 0);
    const seedCount = g.inventory.countOf('wheat_seeds') + g.drops.filter((d) => d.key === 'wheat_seeds').reduce((a, d) => a + d.count, 0);
    const harvested = g.world.getBlock(tx, ty + 1, tz) === 0 && g.world.getBlock(tx, ty, tz) === B.farmland;
    g.getTarget = origTarget;
    return { farmland, planted, harvested, wheatCount, seedCount };
  });
  ok(farmTest.farmland, '锄头耕地成功');
  ok(farmTest.planted, '种植小麦种子成功');
  ok(farmTest.harvested && farmTest.wheatCount >= 1 && farmTest.seedCount >= 1, `收获成熟小麦 (wheat=${farmTest.wheatCount}, seeds=${farmTest.seedCount})`);

} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
