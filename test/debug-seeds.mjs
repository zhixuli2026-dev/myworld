// 固定种子批量复现黑块，并输出建网格日志
import { chromium } from 'playwright';
import { spawn } from 'child_process';

const PORT = 5199;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: process.cwd(), shell: true, detached: true });
await new Promise((r) => setTimeout(r, 3500));

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
});

for (const seed of [11, 22, 33, 44, 55]) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await page.goto(`http://localhost:${PORT}/?seed=${seed}`, { waitUntil: 'networkidle', timeout: 20000 });
    await page.click('#btn-play');
    await page.waitForTimeout(5000);
    // 传送触发大量加载
    await page.evaluate(() => {
      const g = window.__game;
      g.player.pos.x += 150;
      g.player.pos.z += 80;
      g.player.pos.y = g.world.surfaceY(Math.floor(g.player.pos.x), Math.floor(g.player.pos.z)) + 2;
      g.player.pitch = -0.1;
      g.daynight.time = 0.45;
    });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: `test/seed-${seed}.png` });
    // 检查建网格日志：lit=false 或 sky=0 的建造
    const bad = await page.evaluate(() => {
      const g = window.__game;
      const log = g.world._meshLog || [];
      const badBuilds = log.filter((e) => !e.lit);
      // 当前玩家附近区块的地表天光
      const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
      const pcx = px >> 4, pcz = pz >> 4;
      const near = [];
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          const c = g.world.getChunk(pcx + dx, pcz + dz);
          if (!c) continue;
          const wx = (pcx + dx) * 16 + 8, wz = (pcz + dz) * 16 + 8;
          const sy = g.world.surfaceY(wx, wz);
          near.push({ k: dx + ',' + dz, sky: g.world.getSky(wx, sy + 1, wz), hasMesh: !!c.meshSolid });
        }
      }
      return { badBuilds: badBuilds.length, sample: badBuilds.slice(0, 5), near: near.filter((n) => n.sky < 10) };
    });
    console.log(`seed=${seed}`, JSON.stringify(bad));
  } finally {
    await page.close();
  }
}
await browser.close();
try { process.kill(-server.pid, 'SIGKILL'); } catch {}
process.exit(0);
