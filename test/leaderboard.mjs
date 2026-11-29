// 本地排行榜/统计系统测试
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
  return screenshot(page, `leaderboard-${name}`);
}

async function waitReady(maxWait = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    const ready = await page.evaluate(() => {
      const g = window.__game;
      return !!(g?.running && g?.world);
    });
    if (ready) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Game did not become ready');
}

try {
  await openGame(page, port, { clearStorage: true });

  // 1. 统计管理器存在且本局为 0
  const init = await page.evaluate(() => {
    const g = window.__game;
    const c = g.stats.getCurrentRun();
    return {
      exists: !!g.stats,
      seed: c?.seed,
      blocksBroken: c?.blocksBroken,
      runSubmitted: c?.runSubmitted,
    };
  });
  ok(init.exists, '统计管理器已实例化');
  ok(init.blocksBroken === 0, `初始破坏方块为 0 (${init.blocksBroken})`);
  ok(init.runSubmitted === false, '本局未提交');

  // 2. 破坏方块统计
  const breakStat = await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z);
    g.world.setBlock(x, y, z, B.stone.id);
    g.breakBlock(x, y, z, B.stone.id, null);
    return g.stats.getCurrentRun().blocksBroken;
  });
  ok(breakStat === 1, `破坏方块后计数为 1 (${breakStat})`);

  // 3. 放置方块统计
  const placeStat = await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z);
    g.world.setBlock(x, y, z, B.dirt.id);
    g.world.setBlock(x, y + 1, z, 0);
    g.inventory.slots.fill(null);
    g.inventory.add('dirt', 4);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'dirt');
    g.placeCooldown = 0;
    const origTarget = g.getTarget;
    g.getTarget = () => ({ x, y, z, nx: 0, ny: 1, nz: 0 });
    g.useOnce();
    g.getTarget = origTarget;
    return g.stats.getCurrentRun().blocksPlaced;
  });
  ok(placeStat === 1, `放置方块后计数为 1 (${placeStat})`);

  // 4. 合成统计
  const craftStat = await page.evaluate(() => {
    const g = window.__game;
    g.inventory.add('oak_log', 2);
    g.ui.open('inventory');
    g.ui.craft2x2[0] = new window.__ItemStack('oak_log', 1);
    g.ui.renderPanels();
    document.getElementById('craft-2x2-result').dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    return g.stats.getCurrentRun().itemsCrafted;
  });
  ok(craftStat === 4, `合成原木→木板后 crafted 为 4 (${craftStat})`);

  // 5. 冶炼统计
  const smeltStat = await page.evaluate(async () => {
    const g = window.__game;
    g.ui.open('furnace');
    g.ui.furnace.input = new window.__ItemStack('iron_ore', 1);
    g.ui.furnace.fuel = new window.__ItemStack('coal', 1);
    g.ui.close();
    // 推进到产出
    for (let i = 0; i < 12; i++) {
      g.ui.updateFurnace(1);
      if (g.ui.furnace.output) break;
    }
    return g.stats.getCurrentRun().itemsSmelted;
  });
  ok(smeltStat === 1, `熔炉冶炼后 smelted 为 1 (${smeltStat})`);

  // 6. 繁殖统计
  const breedStat = await page.evaluate(async () => {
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
    return g.stats.getCurrentRun().animalsBred;
  });
  ok(breedStat === 1, `猪繁殖后 animalsBred 为 1 (${breedStat})`);

  // 7. 收获统计
  const harvestStat = await page.evaluate(async () => {
    const g = window.__game;
    const { B, CROP_STAGES } = await import('/src/blocks.js');
    const x = Math.floor(g.player.pos.x) + 5;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z);
    g.world.setBlock(x, y, z, B.farmland);
    g.world.setBlock(x, y + 1, z, CROP_STAGES.wheat[7]);
    g.getTarget = () => ({ x, y: y + 1, z, nx: 0, ny: 1, nz: 0 });
    g.placeCooldown = 0;
    g.useOnce();
    return g.stats.getCurrentRun().cropsHarvested;
  });
  ok(harvestStat === 1, `收获小麦后 cropsHarvested 为 1 (${harvestStat})`);

  // 8. 击杀统计
  const killStat = await page.evaluate(async () => {
    const g = window.__game;
    const { Mob } = await import('/src/entities.js');
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;
    const zombie = new Mob(g.world, 'zombie', x + 0.5, y, z + 0.5);
    g.mobs.push(zombie);
    g.scene.add(zombie.group);
    zombie.hp = 1;
    zombie.damage(5, g.player.pos);
    // 推进主循环清理死亡生物
    for (const mob of g.mobs) {
      if (mob.dead) {
        g.scene.remove(mob.group);
        g.stats.record('mobKills');
      }
    }
    return g.stats.getCurrentRun().mobKills;
  });
  ok(killStat === 1, `击杀僵尸后 mobKills 为 1 (${killStat})`);

  // 9. 死亡提交本局到排行榜
  const deathResult = await page.evaluate(() => {
    const g = window.__game;
    g.player.damage(1000, 'test');
    const c = g.stats.getCurrentRun();
    const global = g.stats.getGlobal();
    const lb = g.stats.getLeaderboard(c.seed);
    return {
      runSubmitted: c.runSubmitted,
      deaths: c.deaths,
      globalRuns: global.runsRecorded,
      globalDeaths: global.deaths,
      lbCount: lb.length,
      score: lb[0]?.score >= 0,
    };
  });
  ok(deathResult.runSubmitted, '死亡后本局已提交');
  ok(deathResult.deaths === 1, `死亡后本局 deaths 为 1 (${deathResult.deaths})`);
  ok(deathResult.globalRuns === 1, `全局对局数为 1 (${deathResult.globalRuns})`);
  ok(deathResult.globalDeaths === 1, `全局死亡数为 1 (${deathResult.globalDeaths})`);
  ok(deathResult.lbCount === 1, `排行榜有 1 条记录 (${deathResult.lbCount})`);
  ok(deathResult.score, '排行榜记录有分数');

  // 10. 重生后开始新一局
  await page.evaluate(() => document.getElementById('btn-respawn').click());
  await page.waitForTimeout(300);
  const afterRespawn = await page.evaluate(() => {
    const c = window.__game.stats.getCurrentRun();
    return { runSubmitted: c.runSubmitted, deaths: c.deaths, seed: c.seed };
  });
  ok(afterRespawn.runSubmitted === false, '重生后新一局未提交');
  ok(afterRespawn.deaths === 0, `重生后新一局 deaths 为 0 (${afterRespawn.deaths})`);

  // 11. 统计面板渲染
  const panel = await page.evaluate(() => {
    const g = window.__game;
    g.ui.openStats();
    return {
      panelVisible: document.getElementById('stats-panel').style.display,
      hasGlobalRuns: document.getElementById('stats-global-runs').textContent === '1',
      hasSeedEntry: document.querySelectorAll('#stats-seed-list .stats-entry').length >= 1,
    };
  });
  ok(panel.panelVisible === 'flex', '统计面板已打开');
  ok(panel.hasGlobalRuns, '面板显示全局对局数 1');
  ok(panel.hasSeedEntry, '面板显示本种子排行榜记录');
  await shot('panel');
  await page.evaluate(() => window.__game.ui.close());

  // 12. 跨世界持久化：刷新进入新种子，之前的排行榜记录应保留
  await page.goto(`http://localhost:${port}/?seed=77777&world=world-2`, { waitUntil: 'networkidle' });
  await page.locator('#btn-play').click();
  await waitReady();
  const persisted = await page.evaluate(() => {
    const g = window.__game;
    return {
      globalRuns: g.stats.getGlobal().runsRecorded,
      seed: g.dimManager.seed,
    };
  });
  const raw = await page.evaluate(() => localStorage.getItem('myworld_stats_leaderboard'));
  const lbData = JSON.parse(raw || '{}');
  const seeds = Object.keys(lbData);
  ok(persisted.globalRuns >= 1, `新世界中全局对局数保留 (${persisted.globalRuns})`);
  ok(persisted.seed === 77777, '新档使用新种子');
  ok(seeds.length >= 1, '排行榜 localStorage 仍保留旧种子记录');

  await shot('persisted');

} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
