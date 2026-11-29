// 存档兼容性测试：构造旧 v1 格式存档，验证加载后自动迁移为 v2
import {
  startDevServer,
  launchBrowser,
  makeAssert,
  collectPageErrors,
  shutdown,
} from './e2e-helper.mjs';
import { Chunk } from '../src/world/chunk.js';
import { B } from '../src/blocks.js';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const { ok, summary, incFail } = makeAssert();
const errors = collectPageErrors(page);

try {
  // 先进入页面以便访问同源 storage
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle', timeout: 20000 });

  // 构造一个缺少 dimensions / version 等字段的 v1 存档
  const v1 = {
    seed: 20260827,
    time: 0.4,
    player: {
      pos: [12.5, 72, 8.5],
      yaw: 1.2,
      pitch: -0.1,
      health: 18,
      hunger: 16,
      spawn: [8.5, 70, 8.5],
    },
    inventory: {
      slots: [{ k: 'dirt', c: 12 }, { k: 'oak_planks', c: 8 }, null, null],
      selected: 1,
      armor: [null, null, null, null],
    },
    chunks: {
      '0,0': [Chunk.index(8, 64, 8), B.cobblestone],
    },
    redstone: { levers: {}, doors: {} },
  };

  // 注入旧存档到 IndexedDB 与 localStorage
  await page.evaluate(async (save) => {
    const { saveRaw, syncSaveToLocalStorage } = await import('/src/storage.js');
    await saveRaw(save);
    syncSaveToLocalStorage(save);
  }, v1);

  // 刷新后点击继续，应触发 v1 → v2 迁移
  await page.reload({ waitUntil: 'networkidle', timeout: 20000 });
  await page.waitForTimeout(300);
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

  const migrated = await page.evaluate(async () => {
    const g = window.__game;
    await g.save();
    const raw = localStorage.getItem('myworld_save_v1');
    const data = raw ? JSON.parse(raw) : null;
    return {
      running: g?.running,
      dim: g?.dimManager?.current,
      x: g?.player?.pos.x,
      y: g?.player?.pos.y,
      z: g?.player?.pos.z,
      dirt: g?.inventory?.countOf('dirt') ?? 0,
      planks: g?.inventory?.countOf('oak_planks') ?? 0,
      version: data?.version,
      hasDimensions: !!data?.dimensions,
      hasOverworldChunks: !!data?.dimensions?.overworld?.chunks,
      hasTileEntities: data?.dimensions?.overworld?.tileEntities !== undefined,
      rawSize: raw?.length ?? 0,
    };
  });

  ok(migrated.running, '旧存档加载后游戏运行中');
  ok(migrated.dim === 'overworld', `加载后维度为主世界 (${migrated.dim})`);
  ok(Number.isFinite(migrated.x) && migrated.y > 0 && Number.isFinite(migrated.z),
    `玩家位置已恢复 (${migrated.x?.toFixed(1)}, ${migrated.y?.toFixed(1)}, ${migrated.z?.toFixed(1)})`);
  ok(migrated.dirt === 12, `背包 dirt 保留 (${migrated.dirt})`);
  ok(migrated.planks === 8, `背包 oak_planks 保留 (${migrated.planks})`);
  ok(migrated.version === 2, `存档已迁移为 v2 (${migrated.version})`);
  ok(migrated.hasDimensions, '迁移后存在 dimensions 字段');
  ok(migrated.hasOverworldChunks, '迁移后存在 dimensions.overworld.chunks');
  ok(migrated.hasTileEntities, '迁移后补齐 tileEntities 字段');
  ok(migrated.rawSize > 0, `迁移后存档写入存储 (${migrated.rawSize} 字节)`);
} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
