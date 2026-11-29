// 验证：夜晚水下视野
import { chromium } from 'playwright';
import { spawn } from 'child_process';

const PORT = 5199;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: process.cwd(), shell: true, detached: true });
await new Promise((r) => setTimeout(r, 3500));

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('ERR', e.message));

try {
  await page.goto(`http://localhost:${PORT}/?seed=11`, { waitUntil: 'networkidle', timeout: 20000 });
  await page.click('#btn-play');
  await page.waitForTimeout(5000);

  // 到水中，夜晚
  await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    outer: for (let r = 5; r < 100; r += 3) {
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const x = px + Math.floor(Math.cos(a) * r), z = pz + Math.floor(Math.sin(a) * r);
        if (g.world.getBlock(x, 62, z) === B.water.id && g.world.getBlock(x, 61, z) === B.water.id) {
          g.player.pos.set(x + 0.5, 60.5, z + 0.5);
          break outer;
        }
      }
    }
    g.daynight.time = 0.95; // 深夜
    g.player.pitch = 0.2;
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test/night-water.png' });

  await page.evaluate(() => { window.__game.daynight.time = 0.45; }); // 白天对比
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'test/day-water.png' });
  console.log('done');
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
  process.exit(0);
}
