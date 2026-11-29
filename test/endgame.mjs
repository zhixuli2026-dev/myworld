// 终局内容端到端测试：末地、末影龙、弓箭、附魔、酿造、成就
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
  return screenshot(page, `endgame-${name}`);
}

try {
  await openGame(page, port, { clearStorage: true, readyTimeout: 10000 });
  await page.waitForTimeout(1500); // 等待世界区块生成稳定

  // ============================================================
  // 1. 搭建并点燃末地传送门，进入末地
  // ============================================================
  const endEntry = await page.evaluate(async () => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const { tryIgniteEndPortal } = await import('/src/dimension.js');
    const p = g.player.pos;
    const bx = Math.floor(p.x);
    const by = Math.floor(p.y);
    const bz = Math.floor(p.z);
    // 3×3 末地门框架环（中心空）
    g.world.setBlock(bx, by, bz, 0);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) continue;
        g.world.setBlock(bx + dx, by, bz + dz, B.end_portal_frame.id);
      }
    }
    const frameIds = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (dx !== 0 || dz !== 0) frameIds.push(g.world.getBlock(bx + dx, by, bz + dz));
    const centerId = g.world.getBlock(bx, by, bz);
    const ignited = tryIgniteEndPortal(g.world, bx, by, bz);
    // 站进传送门并触发传送
    g.player.pos.set(bx + 0.5, by + 0.1, bz + 0.5);
    g.portalCooldown = 0;
    if (ignited) g.teleportDimension();
    return {
      ignited,
      bx, by, bz,
      frameIds,
      centerId,
      frameId: B.end_portal_frame.id,
      dim: g.dimManager.current,
      hasDragon: g.mobs.some((m) => m.type === 'ender_dragon'),
      enterEnd: g.achievements.isUnlocked('enter_end'),
    };
  });
  await page.waitForTimeout(1500);
  console.log('末地进入:', JSON.stringify(endEntry));
  ok(endEntry.ignited, '末地传送门已点燃');
  ok(endEntry.dim === 'end', `已传送到末地 (实际 ${endEntry.dim})`);
  ok(endEntry.hasDragon, '末影龙已生成');
  ok(endEntry.enterEnd, '解锁成就：末地行者');
  await shot('end-entry');

  // ============================================================
  // 2. 黑曜石柱与末影水晶存在
  // ============================================================
  const crystals = await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    let n = 0;
    for (let x = -80; x <= 80; x += 2) {
      for (let y = 40; y <= 90; y++) {
        for (let z = -80; z <= 80; z += 2) {
          if (g.world.getBlock(x, y, z) === B.end_crystal.id) n++;
        }
      }
    }
    return n;
  });
  console.log('末影水晶数:', crystals);
  ok(crystals >= 4, `末影水晶存在 (${crystals})`);

  // ============================================================
  // 3. 弓箭对末影龙造成伤害
  // ============================================================
  const bowSetup = await page.evaluate(() => {
    const g = window.__game;
    // 给玩家弓和箭
    g.inventory.add('bow', 1);
    g.inventory.add('arrow_item', 64);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'bow');
    const dragon = g.mobs.find((m) => m.type === 'ender_dragon');
    // 玩家面朝 -Z，龙在正前方
    g.player.pos.set(0.5, 52, 0.5);
    g.player.yaw = 0;
    g.player.pitch = 0;
    dragon.pos.set(0.5, 52, -5);
    dragon.vel.set(0, 0, 0);
    // 临时冻结龙，避免 AI 移动导致箭矢脱靶
    dragon._origUpdate = dragon.update;
    dragon.update = () => { dragon.group.position.copy(dragon.pos); };
    g.player.update(0.016);
    g.camera.updateMatrixWorld();
    g.attackCooldown = 0;
    const hp = dragon.hp;
    const arrowsBefore = g.inventory.countOf('arrow_item');
    g.attackOnce();
    return { hp, arrows: arrowsBefore };
  });
  await page.waitForTimeout(800);

  const bowDebug = await page.evaluate(() => {
    const g = window.__game;
    const dragon = g.mobs.find((m) => m.type === 'ender_dragon');
    return {
      hpAfter: dragon?.hp ?? 0,
      dead: dragon?.dead ?? true,
      arrows: g.arrows.map((a) => ({ pos: a.pos.toArray(), life: a.life, dead: a.dead })),
      dragonPos: dragon?.pos.toArray(),
      arrowCount: g.inventory.countOf('arrow_item'),
    };
  });
  console.log('弓箭伤害:', JSON.stringify({ before: bowSetup.hp, after: bowDebug.hpAfter, arrows: bowDebug.arrows, dragonPos: bowDebug.dragonPos }));
  ok(
    bowDebug.hpAfter < bowSetup.hp || bowDebug.dead,
    `弓箭对龙造成伤害 (${bowSetup.hp} -> ${bowDebug.hpAfter})`
  );
  ok(bowSetup.arrows > bowDebug.arrowCount, '弓箭射击消耗箭');

  // ============================================================
  // 4. 击杀末影龙：返回门 + 龙蛋 + 成就
  // ============================================================
  await page.evaluate(async () => {
    const g = window.__game;
    // 确保原点周围框架区块已生成，buildEndReturnPortal 才能成功
    g.world.preload(0, 0);
    await new Promise((r) => setTimeout(r, 600));
    const dragon = g.mobs.find((m) => m.type === 'ender_dragon');
    if (dragon) {
      // 恢复原始 update 以便正常触发死亡处理
      if (dragon._origUpdate) dragon.update = dragon._origUpdate;
      dragon.damage(1000, g.player.pos);
    }
  });
  await page.waitForTimeout(800);

  const dragonDeath = await page.evaluate(async () => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const { PLATFORM_Y } = await import('/src/world/endgen.js');
    // 强制加载原点周围区块，确保框架已生成
    g.world.preload(0, 0);
    await new Promise((r) => setTimeout(r, 500));
    let frameCount = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (dx !== 0 || dz !== 0) {
      if (g.world.getBlock(dx, PLATFORM_Y - 1, dz) === B.end_portal_frame.id) frameCount++;
    }
    const portal = g.world.getBlock(0, PLATFORM_Y - 1, 0) === B.end_portal.id;
    const eggDrop = g.drops.some((d) => d.key === 'dragon_egg');
    return {
      portal,
      frameCount,
      eggDrop,
      slay: g.achievements.isUnlocked('slay_dragon'),
      mobsLeft: g.mobs.filter((m) => m.type === 'ender_dragon').length,
    };
  });
  console.log('屠龙结果:', JSON.stringify(dragonDeath));
  ok(dragonDeath.portal, '击杀龙后中央生成返回传送门');
  ok(dragonDeath.eggDrop, '击杀龙后掉落龙蛋');
  ok(dragonDeath.slay, '解锁成就：屠龙者');
  ok(dragonDeath.mobsLeft === 0, '末影龙已从生物列表移除');
  await shot('dragon-death');

  // ============================================================
  // 5. 附魔台：给铁剑附魔
  // ============================================================
  const enchant = await page.evaluate(() => {
    const g = window.__game;
    g.ui.open('enchanting');
    g.ui.enchant.item = new window.__ItemStack('iron_sword', 1);
    g.ui.enchant.catalyst = new window.__ItemStack('lapis_lazuli', 1);
    g.ui.doEnchant();
    return {
      outputKey: g.ui.enchant.output?.key,
      ench: g.ui.enchant.output?.ench,
      ach: g.achievements.isUnlocked('enchant_item'),
    };
  });
  console.log('附魔结果:', JSON.stringify(enchant));
  ok(enchant.outputKey === 'iron_sword', '附魔输出为铁剑');
  ok(Array.isArray(enchant.ench) && enchant.ench.length > 0, '附魔输出携带 ench 属性');
  ok(enchant.ach, '解锁成就：附魔师');

  // ============================================================
  // 6. 酿造台：水瓶 + 糖 → 迅捷药水
  // ============================================================
  const brew = await page.evaluate(() => {
    const g = window.__game;
    g.ui.open('brewing');
    g.ui.brew.bottles = [
      new window.__ItemStack('water_bottle', 1),
      new window.__ItemStack('water_bottle', 1),
      null,
    ];
    g.ui.brew.ingredient = new window.__ItemStack('sugar', 1);
    g.ui.brew.fuel = new window.__ItemStack('blaze_powder', 1);
    g.ui.updateBrewing(15);
    return {
      outs: g.ui.brew.bottles.map((b) => b?.key),
      ach: g.achievements.isUnlocked('brew_potion'),
    };
  });
  console.log('酿造结果:', JSON.stringify(brew));
  ok(brew.outs[0] === 'potion_speed' && brew.outs[1] === 'potion_speed', '水瓶酿造为迅捷药水');
  ok(brew.ach, '解锁成就：炼金术士');

} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
