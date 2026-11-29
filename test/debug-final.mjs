// 最终验证：用户原始场景 —— 海岸挖掘+放置+跳跃后方块正常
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

  // 海岸边
  await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    outer: for (let r = 5; r < 100; r += 3) {
      for (let a = 0; a < Math.PI * 2; a += 0.25) {
        const x = px + Math.floor(Math.cos(a) * r), z = pz + Math.floor(Math.sin(a) * r);
        const y = g.world.surfaceY(x, z);
        if (g.world.getBlock(x, y, z) === B.sand.id && y >= 62 && y <= 63) {
          g.player.pos.set(x + 0.5, y + 1.1, z + 0.5);
          break outer;
        }
      }
    }
    g.daynight.time = 0.45;
  });
  await page.waitForTimeout(1500);

  // 挖掘+放置+在水里跳
  await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const x = Math.floor(g.player.pos.x), z = Math.floor(g.player.pos.z);
    g.world.setBlock(x + 2, 62, z + 2, 0);
    g.world.setBlock(x + 1, 62, z + 3, B.cobblestone.id);
    g.world.setBlock(x + 2, 63, z + 4, B.cobblestone.id);
  });
  for (let i = 0; i < 8; i++) {
    await page.keyboard.down('w');
    await page.keyboard.down('Space');
    await page.waitForTimeout(150);
    await page.keyboard.up('Space');
    await page.waitForTimeout(300);
  }
  await page.keyboard.up('w');
  await page.waitForTimeout(2000);
  // 四个方向截图
  for (let i = 0; i < 4; i++) {
    await page.evaluate((i) => { window.__game.player.yaw = i * Math.PI / 2 + 0.4; window.__game.player.pitch = -0.15; }, i);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `test/final-yaw${i}.png` });
  }
  console.log('done');
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
  process.exit(0);
}
