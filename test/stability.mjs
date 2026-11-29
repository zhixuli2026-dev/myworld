// 稳定性测试：跑图 + 多次保存/加载，验证存档不膨胀、状态合理
import {
  startDevServer,
  launchBrowser,
  openGame,
  makeAssert,
  collectPageErrors,
  shutdown,
} from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const { ok, summary, incFail } = makeAssert();
const errors = collectPageErrors(page);

try {
  await openGame(page, port, { seed: '20260827', clearStorage: true, readyTimeout: 15000 });

  // 初始存档大小
  const initial = await page.evaluate(async () => {
    const g = window.__game;
    await g.save();
    const raw = localStorage.getItem('myworld_save_v1');
    return {
      size: raw?.length ?? 0,
      x: g.player.pos.x,
      y: g.player.pos.y,
      z: g.player.pos.z,
    };
  });
  ok(initial.size > 0, `初始存档大小 ${initial.size} 字节`);

  // 跑图并中间保存
  for (let round = 0; round < 5; round++) {
    await page.evaluate((roundIdx) => {
      const p = window.__game.player;
      const a = roundIdx * 1.2;
      p.keys['KeyW'] = true;
      p.keys['KeyA'] = Math.sin(a) > 0;
      p.keys['KeyD'] = Math.sin(a) <= 0;
      p.keys['Space'] = true;
    }, round);
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const p = window.__game.player;
      p.keys['KeyW'] = false;
      p.keys['KeyA'] = false;
      p.keys['KeyD'] = false;
      p.keys['Space'] = false;
    });
    await page.waitForTimeout(300);
    await page.evaluate(async () => { await window.__game.save(); });
  }

  // 最终状态断言
  const after = await page.evaluate(() => {
    const g = window.__game;
    const raw = localStorage.getItem('myworld_save_v1');
    return {
      size: raw?.length ?? 0,
      x: g.player.pos.x,
      y: g.player.pos.y,
      z: g.player.pos.z,
      dim: g.dimManager.current,
      mobs: g.mobs.length,
      drops: g.drops.length,
    };
  });
  ok(Number.isFinite(after.x) && Number.isFinite(after.y) && Number.isFinite(after.z), `玩家坐标合法 (${after.x.toFixed(1)}, ${after.y.toFixed(1)}, ${after.z.toFixed(1)})`);
  ok(after.y > 0 && after.y < 320, `玩家未掉出世界 (y=${after.y.toFixed(1)})`);
  ok(after.dim === 'overworld', `仍在主世界 (${after.dim})`);
  ok(after.mobs <= 120, `生物数量可控 (${after.mobs})`);
  ok(after.drops <= 80, `掉落物数量可控 (${after.drops})`);
  const maxSize = Math.max(initial.size, 1) * 1.5;
  ok(after.size <= maxSize, `存档未膨胀 (${after.size} <= ${Math.floor(maxSize)})`);

  // 重新加载并继续存档
  await page.reload({ waitUntil: 'networkidle', timeout: 20000 });
  await page.waitForTimeout(500);
  await page.locator('#btn-continue').click();
  const start = Date.now();
  while (Date.now() - start < 15000) {
    const ready = await page.evaluate(() => {
      const g = window.__game;
      return !!(g?.running && g?.world);
    });
    if (ready) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const loaded = await page.evaluate(() => {
    const g = window.__game;
    return {
      ok: g?.running && g?.dimManager.current === 'overworld',
      y: g.player.pos.y,
      size: localStorage.getItem('myworld_save_v1')?.length ?? 0,
    };
  });
  ok(loaded.ok && loaded.y > 0, `重新加载并继续存档成功 (y=${loaded.y.toFixed(1)})`);
  ok(loaded.size > 0, `加载后存档仍在 localStorage (${loaded.size} 字节)`);
} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
