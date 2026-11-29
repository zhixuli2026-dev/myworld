// 天空颜色验证：深夜 vs 黄昏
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
  await page.goto(`http://localhost:${PORT}`, { waitUntil: 'networkidle', timeout: 20000 });
  await page.click('#btn-play');
  await page.waitForTimeout(5000);
  await page.evaluate(() => { const g = window.__game; g.player.pitch = 0.1; g.player.yaw = 1.2; });

  await page.evaluate(() => { window.__game.daynight.time = 0.95; }); // 深夜
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'test/sky-midnight.png' });

  await page.evaluate(() => { window.__game.daynight.time = 0.74; }); // 黄昏
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'test/sky-dusk.png' });

  await page.evaluate(() => { window.__game.daynight.time = 0.5; }); // 正午
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'test/sky-noon.png' });
  console.log('done');
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
  process.exit(0);
}
