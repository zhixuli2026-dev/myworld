// 浏览器端运行时测试：加载游戏、进入世界、验证渲染与物理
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

const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error' && !msg.text().includes('404')) errors.push(msg.text()); });
page.on('pageerror', (err) => { if (!err.message.includes('Pointer Lock') && !err.message.includes('user gesture')) errors.push('PAGEERROR: ' + err.message); });

function killServer() {
  try { process.kill(-server.pid, 'SIGKILL'); } catch { try { server.kill(); } catch {} }
}

try {
  await page.goto(`http://localhost:${PORT}`, { waitUntil: 'networkidle', timeout: 20000 });
  await page.click('#btn-play');
  await page.waitForTimeout(6000);

  // 玩家状态
  const state = await page.evaluate(() => {
    const g = window.__game;
    const p = g.player.pos;
    const under = g.world.getBlock(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z));
    return {
      pos: [p.x.toFixed(1), p.y.toFixed(1), p.z.toFixed(1)],
      health: g.player.health,
      blockUnder: under,
      onGround: g.player.onGround,
      chunks: g.world.chunks.size,
    };
  });
  console.log('玩家状态:', JSON.stringify(state));

  // 看向地平线截图（俯仰角调平）
  await page.evaluate(() => { const g = window.__game; g.player.pitch = -0.15; g.player.yaw = 0.8; });
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'test/screenshot-spawn.png' });

  // 挖掘测试：准星对准脚下
  await page.evaluate(() => {
    const g = window.__game;
    g.player.pitch = -Math.PI / 2 + 0.05; // 垂直向下看
  });
  await page.waitForTimeout(300);
  await page.mouse.down();
  await page.waitForTimeout(3000);
  await page.mouse.up();
  const digResult = await page.evaluate(() => {
    const g = window.__game;
    return { drops: g.drops.length, invCount: g.inventory.slots.filter(Boolean).map((s) => `${s.key}x${s.count}`).join(', ') };
  });
  console.log('挖掘结果:', JSON.stringify(digResult));
  await page.screenshot({ path: 'test/screenshot-dig.png' });

  // 环视全景
  await page.evaluate(() => { const g = window.__game; g.player.pitch = -0.1; g.player.yaw = 2.5; });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test/screenshot-look.png' });

  if (errors.length) {
    console.log('\n⚠️ 控制台错误:');
    errors.slice(0, 10).forEach((e) => console.log('  -', e.slice(0, 300)));
  } else {
    console.log('\n✅ 无控制台错误');
  }
} finally {
  await browser.close();
  killServer();
  process.exit(0);
}
