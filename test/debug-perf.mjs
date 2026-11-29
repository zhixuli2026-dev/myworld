// 性能分析：区块生成/光照/网格化各阶段耗时
import { chromium } from 'playwright';
import { spawn } from 'child_process';

const PORT = 5199;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: process.cwd(), shell: true, detached: true });
await new Promise((r) => setTimeout(r, 3500));

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('ERR', e.message));

try {
  await page.goto(`http://localhost:${PORT}/?seed=11`, { waitUntil: 'networkidle', timeout: 20000 });
  await page.click('#btn-play');
  await page.waitForTimeout(5000);

  const perf = await page.evaluate(async () => {
    const g = window.__game;
    const { Chunk } = await import('/src/world/chunk.js');
    const results = {};
    // 找一个未生成位置
    const px = Math.floor(g.player.pos.x) + 500, pz = Math.floor(g.player.pos.z) + 500;
    const pcx = px >> 4, pcz = pz >> 4;

    // 1. 地形生成
    let t0 = performance.now();
    const chunk = new Chunk(pcx, pcz);
    g.world.gen.generateChunk(chunk);
    results.generateChunk = +(performance.now() - t0).toFixed(1);

    // 2. 光照计算
    const chunk2 = new Chunk(pcx + 1, pcz);
    g.world.gen.generateChunk(chunk2);
    g.world.chunks.set((pcx + 1) + ',' + pcz, chunk2);
    t0 = performance.now();
    g.world.light.computeChunk(chunk2);
    results.computeChunk = +(performance.now() - t0).toFixed(1);

    // 3. 边界传播
    t0 = performance.now();
    g.world.light.propagateAcross([chunk2]);
    results.propagateAcross = +(performance.now() - t0).toFixed(1);

    // 4. 网格化
    t0 = performance.now();
    g.world.mesher.build(chunk2);
    results.mesherBuild = +(performance.now() - t0).toFixed(1);

    // 5. 增量光照（挖/放一个方块的成本）
    t0 = performance.now();
    const bx = Math.floor(g.player.pos.x), bz = Math.floor(g.player.pos.z);
    const by = Math.floor(g.player.pos.y) - 1;
    const oldId = g.world.getBlock(bx, by, bz);
    g.world.light.updateBlock(bx, by, bz, oldId, window.__BLOCKS.stone.id);
    results.updateBlock = +(performance.now() - t0).toFixed(2);

    // 5b. 放高处方块（整列阴影的成本）
    t0 = performance.now();
    g.world.light.updateBlock(bx, by + 30, bz, 0, window.__BLOCKS.stone.id);
    results.updateBlockColumn = +(performance.now() - t0).toFixed(2);

    // 帧耗时统计（走动时）
    g.player.keys['KeyW'] = true;
    const frameTimes = [];
    let last = performance.now();
    const iv = setInterval(() => {
      const now = performance.now();
      frameTimes.push(now - last);
      last = now;
    }, 0);
    await new Promise((r) => setTimeout(r, 10000));
    clearInterval(iv);
    g.player.keys['KeyW'] = false;
    frameTimes.sort((a, b) => a - b);
    results.frameMedian = +frameTimes[Math.floor(frameTimes.length / 2)].toFixed(1);
    results.frameP95 = +frameTimes[Math.floor(frameTimes.length * 0.95)].toFixed(1);
    results.frameMax = +frameTimes[frameTimes.length - 1].toFixed(1);
    results.longFrames100ms = frameTimes.filter((t) => t > 100).length;
    results.totalFrames = frameTimes.length;
    return results;
  });
  console.log(JSON.stringify(perf, null, 1));
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
  process.exit(0);
}
