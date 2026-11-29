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
  await page.waitForTimeout(5000);
  const trace = await page.evaluate(async () => {
    const g = window.__game;
    // 找一块平地
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(px + 10, pz + 10) + 1;
    g.player.pos.set(px + 10.5, y + 0.1, pz + 10.5);
    g.player.vel.set(0, 0, 0);
    // 手动创建僵尸
    const { Mob } = await import('/src/entities.js');
    const z = new Mob(g.world, 'zombie', g.player.pos.x + 4, g.player.pos.y, g.player.pos.z);
    g.mobs.push(z);
    g.scene.add(z.group);
    const samples = [];
    const t0 = performance.now();
    await new Promise((resolve) => {
      const iv = setInterval(() => {
        samples.push({
          t: ((performance.now() - t0) / 1000).toFixed(1),
          zx: +z.pos.x.toFixed(2), zy: +z.pos.y.toFixed(2), zz: +z.pos.z.toFixed(2),
          vel: [+z.vel.x.toFixed(2), +z.vel.y.toFixed(2), +z.vel.z.toFixed(2)],
          hp: g.player.health,
          dead: z.dead,
          solidBelow: g.world.isSolid(z.pos.x, z.pos.y - 0.5, z.pos.z),
        });
        if (performance.now() - t0 > 5000) { clearInterval(iv); resolve(); }
      }, 500);
    });
    return samples;
  });
  trace.forEach((s) => console.log(JSON.stringify(s)));
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
  process.exit(0);
}
