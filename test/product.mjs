// 产品级端到端测试：串联核心玩法，验证生存、成长、交互、存档全链路
import {
  startDevServer,
  launchBrowser,
  makeAssert,
  collectPageErrors,
  screenshot,
  shutdown,
} from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const { ok, summary, incFail } = makeAssert();
const errors = collectPageErrors(page);

async function clearStorage() {
  await page.evaluate(() => {
    localStorage.clear();
    return new Promise((res) => {
      const req = indexedDB.deleteDatabase('myworld');
      req.onsuccess = () => res();
      req.onerror = () => res();
      req.onblocked = () => res();
    });
  });
}

try {
  await page.goto(`http://localhost:${port}/?seed=12345`, { waitUntil: 'networkidle', timeout: 20000 });
  // 清掉历史存档，确保本测试独立
  await clearStorage();
  await page.locator('#btn-play').click();
  await page.waitForTimeout(4000);

  // helper: 带超时的 evaluate
  async function evalWithTimeout(fn, ms = 30000, label = '') {
    console.log('START', label);
    const res = await Promise.race([
      page.evaluate(fn),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout: ${label}`)), ms)),
    ]);
    console.log('DONE', label);
    return res;
  }

  // ============================================================
  // 阶段 1：基础生存与合成链路
  // ============================================================
  const basic = await evalWithTimeout(async () => {
    const g = window.__game;
    const { ItemStack } = await import('/src/inventory.js');
    const { getDef, B } = await import('/src/blocks.js');
    const origTarget = g.getTarget;

    // 移动到平地
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(px, pz) + 2;
    g.player.pos.set(px + 0.5, y, pz + 0.5);
    g.player.dead = false;
    g.world.preload(px, pz, null);

    // 辅助：在指定位置放置石头基座
    const setStone = (bx, by, bz) => g.world.setBlock(bx, by, bz, B.stone);

    // 1) 挖矿：立一根石头柱子，用铁镐挖掉顶部
    setStone(px + 2, y - 1, pz);
    setStone(px + 2, y, pz);
    g.inventory.add('iron_pickaxe', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'iron_pickaxe');
    g.breakBlock(px + 2, y, pz, B.stone, g.inventory.selectedStack);
    const minedStone = g.inventory.countOf('cobblestone') + g.drops.filter((d) => d.key === 'cobblestone').reduce((a, d) => a + d.count, 0);

    // 2) 放置工作台
    setStone(px + 2, y - 1, pz);
    g.inventory.add('crafting_table', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'crafting_table');
    g.placeCooldown = 0;
    g.getTarget = () => ({ x: px + 2, y: y - 1, z: pz, nx: 0, ny: 1, nz: 0 });
    g.useOnce();
    const hasTable = g.world.getBlock(px + 2, y, pz) === B.crafting_table;

    // 3) 使用工作台合成铁镐
    g.inventory.add('iron_ingot', 3);
    g.inventory.add('stick', 2);
    g.ui.open('crafting');
    const pickGrid = [
      'iron_ingot', 'iron_ingot', 'iron_ingot',
      null, 'stick', null,
      null, 'stick', null,
    ];
    for (let i = 0; i < 9; i++) {
      if (pickGrid[i]) g.ui.craft3x3[i] = new ItemStack(pickGrid[i], 1);
    }
    g.ui.renderPanels();
    const resultEl = document.getElementById('craft-3x3-result');
    if (resultEl) resultEl.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    const craftedPick = g.ui.cursor && g.ui.cursor.key === 'iron_pickaxe' ? g.ui.cursor.count : 0;
    g.ui.close();

    // 4) 放置熔炉
    setStone(px + 3, y - 1, pz);
    g.inventory.add('furnace', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'furnace');
    g.placeCooldown = 0;
    g.getTarget = () => ({ x: px + 3, y: y - 1, z: pz, nx: 0, ny: 1, nz: 0 });
    g.useOnce();
    const furnaceId = g.world.getBlock(px + 3, y, pz);
    const hasFurnace = furnaceId === B.furnace;

    // 5) 放置箱子
    setStone(px + 4, y - 1, pz);
    g.inventory.add('chest_item', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'chest_item');
    g.placeCooldown = 0;
    g.getTarget = () => ({ x: px + 4, y: y - 1, z: pz, nx: 0, ny: 1, nz: 0 });
    g.useOnce();
    const chestId = g.world.getBlock(px + 4, y, pz);
    const hasChest = chestId === B.chest;

    g.getTarget = origTarget;
    return { minedStone, hasTable, craftedPick, hasFurnace, hasChest, y };
  }, 30000, 'basic');
  ok(basic.minedStone >= 1, `挖掘石头有掉落 (${basic.minedStone})`);
  ok(basic.hasTable, '放置工作台');
  ok(basic.craftedPick === 1, `合成铁镐 (${basic.craftedPick})`);
  ok(basic.hasFurnace, '放置熔炉');
  ok(basic.hasChest, '放置箱子');

  // ============================================================
  // 阶段 2：熔炉冶炼与烹饪
  // ============================================================
  const smelt = await page.evaluate(async () => {
    const g = window.__game;
    const { ItemStack } = await import('/src/inventory.js');

    async function smeltOnce(inputKey, fuelKey, expected) {
      g.ui.open('furnace');
      g.ui.furnace.input = new ItemStack(inputKey, 1);
      g.ui.furnace.fuel = new ItemStack(fuelKey, 1);
      g.ui.furnace.output = null;
      for (let i = 0; i < 30 && (!g.ui.furnace.output || g.ui.furnace.output.key !== expected); i++) {
        g.ui.updateFurnace(1);
      }
      const out = g.ui.furnace.output;
      g.ui.close();
      return out && out.key === expected ? out.count : null;
    }

    const iron = await smeltOnce('iron_ore', 'coal', 'iron_ingot');
    const chicken = await smeltOnce('raw_chicken', 'coal', 'cooked_chicken');
    const mutton = await smeltOnce('raw_mutton', 'coal', 'cooked_mutton');
    const potato = await smeltOnce('potato', 'coal', 'baked_potato');
    return { iron, chicken, mutton, potato };
  });
  ok(smelt.iron === 1, `熔炉烧铁锭 (${smelt.iron})`);
  ok(smelt.chicken === 1, `熔炉烧熟鸡肉 (${smelt.chicken})`);
  ok(smelt.mutton === 1, `熔炉烧熟羊肉 (${smelt.mutton})`);
  ok(smelt.potato === 1, `熔炉烤土豆 (${smelt.potato})`);

  // ============================================================
  // 阶段 3：农业全流程（耕地、种植、生长、收获）
  // ============================================================
  const farm = await page.evaluate(async () => {
    const g = window.__game;
    const { B, CROP_STAGES } = await import('/src/blocks.js');
    const px = Math.floor(g.player.pos.x) + 6;
    const pz = Math.floor(g.player.pos.z);
    const y = Math.floor(g.player.pos.y) - 1;
    g.world.preload(px, pz, null);

    for (let i = 0; i < 4; i++) {
      g.world.setBlock(px + i, y, pz, B.dirt);
      g.world.setBlock(px + i, y + 1, pz, 0);
    }

    g.inventory.add('iron_hoe', 1);
    g.inventory.add('wheat_seeds', 4);
    g.inventory.add('carrot', 4);
    g.inventory.add('potato', 4);
    g.inventory.add('beetroot', 4);

    const origTarget = g.getTarget;
    function useAt(x, yy, z) {
      g.getTarget = () => ({ x, y: yy, z, nx: 0, ny: 1, nz: 0 });
      g.placeCooldown = 0;
      g.useOnce();
    }

    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'iron_hoe');
    for (let i = 0; i < 4; i++) useAt(px + i, y, pz);
    const farmlandCount = [0, 1, 2, 3].filter((i) => g.world.getBlock(px + i, y, pz) === B.farmland).length;

    const plant = (key, idx) => {
      g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === key);
      useAt(px + idx, y, pz);
    };
    plant('wheat_seeds', 0);
    plant('carrot', 1);
    plant('potato', 2);
    plant('beetroot', 3);

    g.world.setBlock(px + 0, y + 1, pz, CROP_STAGES.wheat[7]);
    g.world.setBlock(px + 1, y + 1, pz, CROP_STAGES.carrots[3]);
    g.world.setBlock(px + 2, y + 1, pz, CROP_STAGES.potatoes[3]);
    g.world.setBlock(px + 3, y + 1, pz, CROP_STAGES.beetroots[3]);

    const countBefore = {
      wheat: g.inventory.countOf('wheat'),
      wheat_seeds: g.inventory.countOf('wheat_seeds'),
      carrot: g.inventory.countOf('carrot'),
      potato: g.inventory.countOf('potato'),
      beetroot: g.inventory.countOf('beetroot'),
    };
    for (let i = 0; i < 4; i++) {
      g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'wheat_seeds');
      useAt(px + i, y + 1, pz);
    }
    const addDrops = (key) => g.drops.filter((d) => d.key === key).reduce((a, d) => a + d.count, 0);
    const result = {
      farmlandCount,
      wheat: g.inventory.countOf('wheat') + addDrops('wheat') - countBefore.wheat,
      seeds: g.inventory.countOf('wheat_seeds') + addDrops('wheat_seeds') - countBefore.wheat_seeds,
      carrot: g.inventory.countOf('carrot') + addDrops('carrot') - countBefore.carrot,
      potato: g.inventory.countOf('potato') + addDrops('potato') - countBefore.potato,
      beetroot: g.inventory.countOf('beetroot') + addDrops('beetroot') - countBefore.beetroot,
    };
    g.getTarget = origTarget;
    return result;
  });
  ok(farm.farmlandCount === 4, `锄出 4 格耕地 (${farm.farmlandCount})`);
  ok(farm.wheat >= 1, `收获小麦 (${farm.wheat})`);
  ok(farm.seeds >= 1, `收获小麦种子 (${farm.seeds})`);
  ok(farm.carrot >= 1, `收获胡萝卜 (${farm.carrot})`);
  ok(farm.potato >= 1, `收获土豆 (${farm.potato})`);
  ok(farm.beetroot >= 1, `收获甜菜根 (${farm.beetroot})`);

  // ============================================================
  // 阶段 4：护甲装备与减伤
  // ============================================================
  const armor = await page.evaluate(async () => {
    const g = window.__game;
    const { ItemStack } = await import('/src/inventory.js');

    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    g.player.health = 20;
    g.player.dead = false;

    g.inventory.equipArmor(new ItemStack('iron_helmet', 1));
    g.inventory.equipArmor(new ItemStack('iron_chestplate', 1));
    g.inventory.equipArmor(new ItemStack('iron_leggings', 1));
    g.inventory.equipArmor(new ItemStack('iron_boots', 1));
    const defense = g.inventory.getArmorDefense();
    const mitigation = g.player.getArmorMitigation();

    g.inventory.armor.fill(null);
    const nakedHp = g.player.health;
    const { Mob } = await import('/src/entities.js');
    const z1 = new Mob(g.world, 'zombie', g.player.pos.x + 0.8, g.player.pos.y, g.player.pos.z);
    g.mobs.push(z1); g.scene.add(z1.group);
    z1.pos.set(g.player.pos.x + 0.8, g.player.pos.y, g.player.pos.z);
    await new Promise((r) => setTimeout(r, 800));
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const nakedDmg = nakedHp - g.player.health;

    g.player.health = 20;
    g.inventory.equipArmor(new ItemStack('iron_helmet', 1));
    g.inventory.equipArmor(new ItemStack('iron_chestplate', 1));
    g.inventory.equipArmor(new ItemStack('iron_leggings', 1));
    g.inventory.equipArmor(new ItemStack('iron_boots', 1));
    const armoredHp = g.player.health;
    const z2 = new Mob(g.world, 'zombie', g.player.pos.x + 0.8, g.player.pos.y, g.player.pos.z);
    g.mobs.push(z2); g.scene.add(z2.group);
    z2.pos.set(g.player.pos.x + 0.8, g.player.pos.y, g.player.pos.z);
    await new Promise((r) => setTimeout(r, 800));
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const armoredDmg = armoredHp - g.player.health;

    return { defense, mitigation, nakedDmg, armoredDmg };
  });
  ok(armor.defense === 8, `全套铁甲防御值 (${armor.defense})`);
  ok(armor.mitigation > 0.4 && armor.mitigation < 0.5, `护甲减伤比例 (${armor.mitigation.toFixed(2)})`);
  ok(armor.armoredDmg < armor.nakedDmg, `穿甲后受到伤害更少 (${armor.nakedDmg} → ${armor.armoredDmg})`);

  // ============================================================
  // 阶段 5：死亡掉落
  // ============================================================
  const death = await page.evaluate(async () => {
    const g = window.__game;
    const { ItemStack } = await import('/src/inventory.js');
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    g.player.dead = false;
    g.player.health = 20;

    g.inventory.slots.fill(null);
    g.inventory.armor.fill(null);
    g.inventory.add('diamond', 5);
    g.inventory.add('bread', 10);
    g.inventory.equipArmor(new ItemStack('diamond_helmet', 1));
    g.inventory.equipArmor(new ItemStack('diamond_chestplate', 1));

    const dropBefore = g.drops.length;
    g.player.damage(1000, 'test');
    const allEmpty = g.inventory.slots.every((s) => !s) && g.inventory.armor.every((s) => !s);
    const drops = g.drops.slice(dropBefore);
    const hasDiamond = drops.some((d) => d.key === 'diamond');
    const hasArmor = drops.some((d) => d.key === 'diamond_helmet' || d.key === 'diamond_chestplate');
    return { allEmpty, hasDiamond, hasArmor, dropCount: drops.length };
  });
  ok(death.allEmpty, '死亡后背包与护甲栏清空');
  ok(death.hasDiamond, '死亡掉落包含背包物品');
  ok(death.hasArmor, '死亡掉落包含已装备护甲');
  ok(death.dropCount >= 2, `死亡掉落物数量 (${death.dropCount})`);

  // ============================================================
  // 阶段 6：箱子存取与破坏掉落
  // ============================================================
  const chest = await page.evaluate(async () => {
    const g = window.__game;
    const { ItemStack } = await import('/src/inventory.js');
    const { B } = await import('/src/blocks.js');
    const x = Math.floor(g.player.pos.x) + 4;
    const z = Math.floor(g.player.pos.z);
    const y = Math.floor(g.player.pos.y);

    // 清掉场上已有掉落物，避免死亡掉落的面包被玩家自动拾取干扰统计
    for (const d of g.drops) g.scene.remove(d.sprite);
    g.drops = [];

    g.world.setBlock(x, y, z, B.chest);
    g.world.setTileEntity(x, y, z, [new ItemStack('diamond', 3), null, new ItemStack('bread', 8)]);
    g.ui.openChest(x, y, z);
    const visible = document.getElementById('chest-panel').style.display === 'block';
    const hasDiamond = g.ui.chestSlots.some((s) => s && s.key === 'diamond' && s.count === 3);

    const idx = g.ui.chestSlots.findIndex((s) => s && s.key === 'diamond');
    g.ui.clickSlot((i) => g.ui.chestSlots[i], (i, s) => { g.ui.chestSlots[i] = s; }, idx, 0);
    const cursorDiamond = g.ui.cursor && g.ui.cursor.key === 'diamond' && g.ui.cursor.count === 3;
    g.ui.close();

    // 破坏箱子并立刻统计面包掉落，避免被玩家拾取
    g.breakBlock(x, y, z, B.chest, null);
    const breadDrop = g.drops.filter((d) => d.key === 'bread').reduce((a, d) => a + d.count, 0);
    return { visible, hasDiamond, cursorDiamond, breadDrop };
  });
  ok(chest.visible, '箱子面板已打开');
  ok(chest.hasDiamond, '箱子内存入钻石');
  ok(chest.cursorDiamond, '从箱子取出钻石');
  ok(chest.breadDrop === 8, `破坏箱子后面包掉落 (${chest.breadDrop})`);

  // ============================================================
  // 阶段 7：睡觉跳过夜晚
  // ============================================================
  const sleep = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    g.daynight.time = 0.85;
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z) + 2;
    const y = Math.floor(g.player.pos.y);
    g.world.setBlock(x, y, z, B.bed);
    g.trySleep();
    const after = g.daynight.time % 1;
    return { after };
  });
  ok(Math.abs(sleep.after % 1 - 0.25) < 0.01, `睡觉后跳到清晨 (${sleep.after.toFixed(2)})`);

  // ============================================================
  // 阶段 8：动物交互（挤奶、剪毛、繁殖）
  // ============================================================
  const animals = await page.evaluate(async () => {
    const g = window.__game;
    const { Mob } = await import('/src/entities.js');
    const { ItemStack } = await import('/src/inventory.js');
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;

    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;

    const cow = new Mob(g.world, 'cow', x + 0.5, y, z + 0.5);
    g.mobs.push(cow); g.scene.add(cow.group);
    cow.group.updateMatrixWorld(true);
    g.inventory.add('bucket', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'bucket');
    const origRay = g.raycastMobs;
    g.raycastMobs = () => cow;
    g.placeCooldown = 0;
    g.useOnce();
    g.raycastMobs = origRay;
    const milk = g.inventory.countOf('milk_bucket');

    const sheep = new Mob(g.world, 'sheep', x + 1.5, y, z + 0.5);
    g.mobs.push(sheep); g.scene.add(sheep.group);
    sheep.group.updateMatrixWorld(true);
    g.inventory.add('shears', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'shears');
    g.raycastMobs = () => sheep;
    g.placeCooldown = 0;
    g.useOnce();
    g.raycastMobs = origRay;
    const wool = g.drops.filter((d) => d.key === 'wool_item').reduce((a, d) => a + d.count, 0);

    const px = Math.floor(g.player.pos.x) + 4;
    const pz = Math.floor(g.player.pos.z);
    const py = g.world.surfaceY(px, pz) + 1;
    const p1 = new Mob(g.world, 'pig', px + 0.2, py, pz + 0.5);
    const p2 = new Mob(g.world, 'pig', px + 0.8, py, pz + 0.5);
    g.mobs.push(p1, p2); g.scene.add(p1.group, p2.group);
    p1.feed('carrot');
    p2.feed('carrot');
    g.handleBreeding();
    const babies = g.mobs.filter((m) => m.type === 'pig' && m.baby).length;

    return { milk, wool, sheared: sheep.sheared, babies };
  });
  ok(animals.milk === 1, `挤牛奶得到牛奶桶 (${animals.milk})`);
  ok(animals.wool >= 1 && animals.wool <= 3 && animals.sheared, `剪羊毛掉落并变秃 (wool ${animals.wool})`);
  ok(animals.babies === 1, `猪繁殖产生婴儿 (${animals.babies})`);

  // ============================================================
  // 阶段 9：传送门与维度往返
  // ============================================================
  const portal = await page.evaluate(async () => {
    const g = window.__game;
    const { tryIgnitePortal } = await import('/src/dimension.js');
    const { B } = await import('/src/blocks.js');
    const origTarget = g.getTarget;

    const ox = Math.floor(g.player.pos.x) + 10;
    const oz = Math.floor(g.player.pos.z);
    const oy = Math.floor(g.player.pos.y) + 2;
    g.world.preload(ox, oz, null);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 5; j++) {
        const edge = i === 0 || i === 3 || j === 0 || j === 4;
        g.world.setBlock(ox + i, oy + j, oz, edge ? B.obsidian : 0);
      }
    }

    g.inventory.add('flint_and_steel', 1);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'flint_and_steel');
    g.placeCooldown = 0;
    g.getTarget = () => ({ x: ox + 1, y: oy + 1, z: oz, nx: 0, ny: 0, nz: 1 });
    const lit = tryIgnitePortal(g.world, ox + 1, oy + 1, oz);
    g.useOnce();
    g.getTarget = origTarget;

    const portalLit = lit || g.world.getBlock(ox + 1, oy + 1, oz) === B.portal || g.world.getBlock(ox + 2, oy + 2, oz) === B.portal;

    g.player.pos.set(ox + 1.5, oy + 1, oz + 0.5);
    await new Promise((r) => setTimeout(r, 2500));
    const inNether = g.dimManager.current === 'nether';

    if (inNether) {
      g.world.preload(Math.floor(g.player.pos.x), Math.floor(g.player.pos.z), null);
      const nx = Math.floor(g.player.pos.x), nz = Math.floor(g.player.pos.z), ny = Math.floor(g.player.pos.y);
      let foundPortal = false;
      outer:
      for (let dx = -5; dx <= 5 && g.dimManager.current === 'nether'; dx++) {
        for (let dz = -5; dz <= 5; dz++) {
          for (let dy = -3; dy <= 3; dy++) {
            if (g.world.getBlock(nx + dx, ny + dy, nz + dz) === B.portal) {
              foundPortal = true;
              g.player.pos.set(nx + dx + 0.5, ny + dy, nz + dz + 0.5);
              g.portalCooldown = 0;
              g.portalTimer = 0;
              await new Promise((r) => setTimeout(r, 3000));
              break outer;
            }
          }
        }
      }
    }
    const back = g.dimManager.current === 'overworld';
    return { portalLit, inNether, back };
  });
  ok(portal.portalLit, '传送门已点燃');
  ok(portal.inNether, '玩家进入下界');
  ok(portal.back, '玩家通过传送门返回主世界');

  // ============================================================
  // 阶段 10：存档加载
  // ============================================================
  const saveLoad = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    if (g.dimManager.current !== 'overworld') {
      const res = g.dimManager.switchTo('overworld', g.player.pos);
      g.player.pos.set(res.x, res.y, res.z);
    }
    g.inventory.slots.fill(null);
    g.inventory.armor.fill(null);

    // 使用固定出生点附近的地面作为标记，避免玩家从高处摔落导致坐标变化
    const sx = 8, sz = 8;
    const groundY = g.world.surfaceY(sx, sz);
    g.player.pos.set(sx + 0.5, groundY + 2, sz + 0.5);
    g.world.preload(sx, sz, null);
    g.world.setBlock(sx, groundY, sz, B.diamond_ore);
    const markerBefore = g.world.getBlock(sx, groundY, sz);
    g.inventory.add('diamond', 7);
    const invBefore = g.inventory.countOf('diamond');
    await g.save();
    return { markerX: sx, markerY: groundY, markerZ: sz, markerBefore, invBefore };
  });
  ok(saveLoad.invBefore === 7, '保存前背包有钻石');
  ok(saveLoad.markerBefore !== 0, '保存前已放置标记方块');

  await page.reload({ waitUntil: 'networkidle', timeout: 20000 });
  await page.waitForTimeout(1000);
  await page.locator('#btn-continue').click();
  await page.waitForTimeout(5000);

  const loadCheck = await page.evaluate(async () => {
    const g = window.__game;
    const sx = 8, sz = 8;
    const groundY = g.world.surfaceY(sx, sz);
    g.world.preload(sx, sz, null);
    const markerAfter = g.world.getBlock(sx, groundY, sz);
    const invAfter = g.inventory.countOf('diamond');
    return { markerAfter, invAfter };
  });
  ok(loadCheck.invAfter === 7, `加载后钻石保留 (${loadCheck.invAfter})`);
  ok(loadCheck.markerAfter === saveLoad.markerBefore, `加载后标记方块保留 (${loadCheck.markerAfter})`);

} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
