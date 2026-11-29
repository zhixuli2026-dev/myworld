// 在黑化状态下同时采样：光照数据 vs 网格属性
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
  await page.waitForTimeout(6000);

  await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    outer: for (let r = 40; r < 120; r += 4) {
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const x = px + Math.floor(Math.cos(a) * r), z = pz + Math.floor(Math.sin(a) * r);
        const y = g.world.surfaceY(x, z);
        if (g.world.getBlock(x, y, z) === B.sand.id && y <= 63) {
          g.player.pos.set(x + 0.5, y + 1.1, z + 0.5);
          break outer;
        }
      }
    }
    g.player.pitch = -0.15;
    g.daynight.time = 0.45;
  });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'test/diag2-view.png' });

  const diag = await page.evaluate(() => {
    const g = window.__game;
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    const pcx = px >> 4, pcz = pz >> 4;
    const rows = [];
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const c = g.world.getChunk(pcx + dx, pcz + dz);
        if (!c) { rows.push({ k: dx + ',' + dz, missing: true }); continue; }
        const wx = (pcx + dx) * 16 + 8, wz = (pcz + dz) * 16 + 8;
        const sy = g.world.surfaceY(wx, wz);
        const skyAbove = g.world.getSky(wx, sy + 1, wz);
        // 采样网格中 y>55 的顶点的 light
        let meshLight = null, highVerts = 0;
        if (c.meshSolid) {
          const pos = c.meshSolid.geometry.attributes.position;
          const lattr = c.meshSolid.geometry.attributes.light;
          let sum = 0;
          for (let i = 0; i < pos.count; i += 7) {
            if (pos.getY(i) > 55) { sum += lattr.getX(i); highVerts++; }
          }
          meshLight = highVerts ? +(sum / highVerts).toFixed(3) : 'no-verts';
        }
        rows.push({ k: dx + ',' + dz, lit: !!c.lit, dirty: c.dirty, skyAbove, meshLight, highVerts });
      }
    }
    return rows;
  });
  for (const r of diag) console.log(JSON.stringify(r));
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
  process.exit(0);
}
