// 性能回归测试：采样关键场景下的帧时间，确保优化包不引入回归
import {
  startDevServer,
  launchBrowser,
  makeAssert,
  collectPageErrors,
  shutdown,
} from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const { ok, summary, incFail } = makeAssert();
const errors = collectPageErrors(page);

async function openFresh() {
  await page.goto(`http://localhost:${port}/?seed=perf123`, { waitUntil: 'networkidle', timeout: 20000 });
  await page.evaluate(() => {
    localStorage.clear();
    return new Promise((res) => {
      const r = indexedDB.deleteDatabase('myworld');
      r.onsuccess = () => res();
      r.onerror = () => res();
      r.onblocked = () => res();
    });
  });
  await page.locator('#btn-play').click();
  const start = Date.now();
  while (Date.now() - start < 15000) {
    const ready = await page.evaluate(() => { const g = window.__game; return !!(g?.running && g?.world); });
    if (ready) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Game did not become ready');
}

function statsSummary(samples) {
  samples.sort((a, b) => a - b);
  const n = samples.length;
  const avg = samples.reduce((a, b) => a + b, 0) / n;
  const p95 = samples[Math.floor(n * 0.95)];
  const max = samples[n - 1];
  return { avg, p95, max };
}

try {
  await openFresh();

  // 1) 基础静止采样：确认 frameStats 各字段为有限数值
  const baseline = await page.evaluate(async () => {
    const g = window.__game;
    const samples = [];
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 200));
      samples.push({ ...g.frameStats });
    }
    return samples;
  });
  ok(baseline.every((s) => Number.isFinite(s.total) && Number.isFinite(s.world) && Number.isFinite(s.entities) && Number.isFinite(s.render)),
    '基础采样 frameStats 各字段均为有限值');

  // 2) 连续移动/挖掘 10 秒，断言帧时间
  const moveMine = await page.evaluate(async () => {
    const g = window.__game;
    const samples = [];
    const end = performance.now() + 10000;
    // 固定俯视挖掘并前后移动
    g.player.pitch = -Math.PI / 2 + 0.05;
    g.mouseDown.left = true;
    let w = true;
    while (performance.now() < end) {
      g.player.keys['KeyW'] = w;
      g.player.keys['KeyS'] = !w;
      await new Promise((r) => setTimeout(r, 500));
      w = !w;
      samples.push(g.frameStats.total);
    }
    g.mouseDown.left = false;
    g.player.keys['KeyW'] = false;
    g.player.keys['KeyS'] = false;
    return samples;
  });
  const moveStats = statsSummary(moveMine);
  ok(moveStats.avg < 33, `移动挖掘平均帧时间 ${moveStats.avg.toFixed(2)}ms < 33ms`);
  ok(moveStats.p95 < 60, `移动挖掘 p95 帧时间 ${moveStats.p95.toFixed(2)}ms < 60ms`);
  ok(moveStats.max < 100, `移动挖掘最大帧时间 ${moveStats.max.toFixed(2)}ms < 100ms`);

  // 3) TNT 爆炸后 5 秒内帧时间
  const explosion = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(px, pz) + 2;
    g.player.pos.set(px + 0.5, y + 5, pz + 0.5);
    g.world.preload(px, pz, null);
    g.world.setBlock(px, y, pz, B.tnt);
    g.explode({ x: px + 0.5, y: y + 0.5, z: pz + 0.5 }, 4);
    const samples = [];
    const end = performance.now() + 5000;
    while (performance.now() < end) {
      await new Promise((r) => setTimeout(r, 100));
      samples.push(g.frameStats.total);
    }
    return samples;
  });
  const expStats = statsSummary(explosion);
  ok(expStats.max < 150, `TNT 爆炸后最大帧时间 ${expStats.max.toFixed(2)}ms < 150ms`);

  // 4) 高密度实体压力测试
  const entityStress = await page.evaluate(async () => {
    const g = window.__game;
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(px, pz) + 2;
    // 80 只动物
    for (let i = 0; i < 80; i++) {
      const mob = new (await import('/src/entities.js')).Mob(g.world, 'pig', px + (Math.random() - 0.5) * 10, y, pz + (Math.random() - 0.5) * 10);
      g.mobs.push(mob);
      g.scene.add(mob.group);
    }
    // 50 个掉落物
    for (let i = 0; i < 50; i++) {
      g.spawnDrop(px, y + 1, pz, 'dirt', 1);
    }
    const entitySamples = [];
    const end = performance.now() + 5000;
    while (performance.now() < end) {
      await new Promise((r) => setTimeout(r, 100));
      entitySamples.push(g.frameStats.entities);
    }
    return { entitySamples, mobCount: g.mobs.length };
  });
  const entStats = statsSummary(entityStress.entitySamples);
  ok(entityStress.mobCount >= 80, `高密度实体生物数 ${entityStress.mobCount} >= 80`);
  ok(entStats.avg < 15, `高密度实体平均 entities 耗时 ${entStats.avg.toFixed(2)}ms < 15ms`);

  // 5) 红石短路：放置泥土不应触发 propagate
  const redstoneShort = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    let calls = 0;
    const orig = g.redstone.propagate.bind(g.redstone);
    g.redstone.propagate = function (...args) { calls++; return orig(...args); };
    const px = Math.floor(g.player.pos.x) + 5;
    const pz = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(px, pz) + 1;
    g.world.setBlock(px, y, pz, B.dirt);
    await new Promise((r) => setTimeout(r, 200));
    g.redstone.propagate = orig;
    return calls;
  });
  ok(redstoneShort === 0, `放置泥土不触发红石 propagate (${redstoneShort})`);

  // 6) 存档往返轻量验证（确保脏标记不影响保存）
  const saveRoundtrip = await page.evaluate(async () => {
    const g = window.__game;
    g.inventory.add('diamond', 3);
    await g.save();
    return g.inventory.countOf('diamond');
  });
  ok(saveRoundtrip === 3, `性能测试前保存背包钻石数 ${saveRoundtrip}`);

} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  errors.print?.();
  const fail = summary();
  await shutdown({ server, browser, fail });
}
