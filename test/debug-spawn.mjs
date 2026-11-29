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
  await page.goto(`http://localhost:${PORT}`, { waitUntil: 'networkidle', timeout: 20000 });
  await page.click('#btn-play');
  await page.waitForTimeout(500);
  // 传送玩家到海面上方并采样下落过程
  const trace = await page.evaluate(async () => {
    const g = window.__game;
    g.player.pos.set(8.5, 70, 8.5);
    g.player.vel.set(0, 0, 0);
    const samples = [];
    const t0 = performance.now();
    await new Promise((resolve) => {
      const iv = setInterval(() => {
        const p = g.player.pos;
        samples.push([+p.y.toFixed(2), g.player.inWater, g.world.getBlock(8, Math.floor(p.y) - 1, 8)]);
        if (performance.now() - t0 > 5000) { clearInterval(iv); resolve(); }
      }, 400);
    });
    return {
      samples,
      waterOpaque: window.__BLOCKS[12].opaque,
      sandSolid: window.__BLOCKS[6].solid,
      sandOpaque: window.__BLOCKS[6].opaque,
      blockNames: [1,2,3,6,12].map((i) => i + ':' + window.__BLOCKS[i].name + (window.__BLOCKS[i].opaque ? '(opaque)' : '')),
    };
  });
  console.log(JSON.stringify(trace, null, 1));
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
  process.exit(0);
}
