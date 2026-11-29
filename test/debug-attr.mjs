// 调试：检查 three.js 几何体属性注册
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
  const info = await page.evaluate(() => {
    const g = window.__game;
    const out = [];
    let i = 0;
    for (const [, c] of g.world.chunks) {
      if (!c.meshSolid) continue;
      const geo = c.meshSolid.geometry;
      const rec = {
        attrs: Object.keys(geo.attributes),
        lightCount: geo.attributes.light?.count,
        lightItemSize: geo.attributes.light?.itemSize,
        posCount: geo.attributes.position?.count,
      };
      // 采样第 100 个顶点的所有属性值
      if (rec.posCount > 200) {
        const n = 100;
        rec.sample = {
          pos: [geo.attributes.position.getX(n), geo.attributes.position.getY(n), geo.attributes.position.getZ(n)].map((v) => +v.toFixed(1)),
          uv: [geo.attributes.uv.getX(n), geo.attributes.uv.getY(n)].map((v) => +v.toFixed(3)),
          col: [geo.attributes.color.getX(n), geo.attributes.color.getY(n), geo.attributes.color.getZ(n)].map((v) => +v.toFixed(2)),
          light: [geo.attributes.light.getX(n), geo.attributes.light.getY(n)].map((v) => +v.toFixed(3)),
        };
      }
      out.push(rec);
      if (++i >= 3) break;
    }
    return out;
  });
  console.log(JSON.stringify(info, null, 1));
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
  process.exit(0);
}
