// 成就系统测试：解锁、提示、面板、跨世界持久化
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
  return screenshot(page, `achievements-${name}`);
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

  // 1. 成就管理器已加载且初始为空
  const init = await page.evaluate(() => {
    const g = window.__game;
    return {
      exists: !!g.achievements,
      unlocked: g.achievements.unlocked.size,
      progress: g.achievements.progress(),
    };
  });
  ok(init.exists, '成就管理器已实例化');
  ok(init.unlocked === 0, `初始未解锁任何成就 (${init.unlocked})`);
  ok(init.progress.total === 24, `成就总数为 24 (${init.progress.total})`);

  // 2. 挖矿钩子：挖圆石解锁“石器时代”
  const mineStone = await page.evaluate(async () => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const x = Math.floor(g.player.pos.x);
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z);
    g.world.setBlock(x, y, z, B.stone.id);
    g.breakBlock(x, y, z, B.stone.id, null);
    await new Promise((r) => setTimeout(r, 100));
    return {
      unlocked: g.achievements.isUnlocked('mine_stone'),
      toast: document.getElementById('toast').textContent,
      toastOpacity: parseFloat(document.getElementById('toast').style.opacity || 0),
    };
  });
  ok(mineStone.unlocked, '挖圆石解锁“石器时代”');
  ok(mineStone.toast.includes('成就解锁'), `解锁时出现 toast (${mineStone.toast})`);
  ok(mineStone.toastOpacity > 0, 'toast 可见');

  // 3. 放置钩子：放置火把解锁“点亮黑暗”
  const placeTorch = await page.evaluate(async () => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const x = Math.floor(g.player.pos.x);
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z);
    g.world.setBlock(x, y, z, B.dirt.id);
    g.world.setBlock(x, y + 1, z, 0);
    g.inventory.slots.fill(null);
    g.inventory.add('torch', 4);
    g.inventory.selected = g.inventory.slots.findIndex((s) => s && s.key === 'torch');
    g.placeCooldown = 0;
    const origTarget = g.getTarget;
    g.getTarget = () => ({ x, y, z, nx: 0, ny: 1, nz: 0 });
    g.useOnce();
    g.getTarget = origTarget;
    await new Promise((r) => setTimeout(r, 100));
    return {
      placed: g.world.getBlock(x, y + 1, z) === B.torch.id,
      unlocked: g.achievements.isUnlocked('place_torch'),
    };
  });
  ok(placeTorch.placed, '火把已放置');
  ok(placeTorch.unlocked, '放置火把解锁“点亮黑暗”');

  // 4. 成就面板渲染
  const panel = await page.evaluate(() => {
    const g = window.__game;
    g.ui.openAchievements();
    const rows = [...document.querySelectorAll('#ach-list .ach-row')];
    return {
      panelVisible: document.getElementById('achievements-panel').style.display,
      rowCount: rows.length,
      unlockedCount: rows.filter((r) => r.classList.contains('unlocked')).length,
      progressText: document.getElementById('ach-progress').textContent,
      hasName: rows.some((r) => r.querySelector('.ach-name')?.textContent.includes('石器时代')),
    };
  });
  ok(panel.panelVisible === 'flex', '成就面板已打开');
  ok(panel.rowCount === 24, `成就列表有 24 行 (${panel.rowCount})`);
  ok(panel.unlockedCount === 2, `已解锁 2 个成就 (${panel.unlockedCount})`);
  ok(/2\s*\/\s*24/.test(panel.progressText), `进度显示为 2/24 (${panel.progressText})`);
  ok(panel.hasName, '列表包含“石器时代’');
  await shot('panel');

  await page.evaluate(() => window.__game.ui.close());

  // 5. 跨世界持久化：刷新页面进入新世界，成就应保持
  await page.goto(`http://localhost:${port}/?seed=98765&world=world-2`, { waitUntil: 'networkidle' });
  await page.locator('#btn-play').click();
  await waitReady();

  const persisted = await page.evaluate(() => {
    const g = window.__game;
    return {
      mineStone: g.achievements.isUnlocked('mine_stone'),
      placeTorch: g.achievements.isUnlocked('place_torch'),
      unlocked: g.achievements.unlocked.size,
      seed: g.dimManager.seed,
    };
  });
  ok(persisted.mineStone, '新世界仍保留“石器时代”');
  ok(persisted.placeTorch, '新世界仍保留“点亮黑暗”');
  ok(persisted.unlocked === 2, `新世界中仍有 2 个解锁成就 (${persisted.unlocked})`);
  ok(persisted.seed === 98765, '新档使用新种子');

  // 6. 新世界面板应显示之前的解锁
  const panel2 = await page.evaluate(() => {
    const g = window.__game;
    g.ui.openAchievements();
    return {
      progressText: document.getElementById('ach-progress').textContent,
      unlockedRows: document.querySelectorAll('#ach-list .ach-row.unlocked').length,
    };
  });
  ok(/2\s*\/\s*24/.test(panel2.progressText), `新世界成就面板显示 2/24 (${panel2.progressText})`);
  ok(panel2.unlockedRows === 2, `新世界面板有 2 个 unlocked 行 (${panel2.unlockedRows})`);

  // 7. 通过经理直接解锁另一个成就验证回调与事件
  const eventTest = await page.evaluate(() => {
    let received = null;
    const handler = (e) => { received = e.detail; };
    document.addEventListener('achievement-unlock', handler);
    const unlocked = window.__game.achievements.unlock('die');
    document.removeEventListener('achievement-unlock', handler);
    return { unlocked, received };
  });
  ok(eventTest.unlocked, '直接调用 unlock 成功');
  ok(eventTest.received?.id === 'die', `触发了 achievement-unlock 事件 (${eventTest.received?.id})`);

  await shot('persisted');

} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
