// 下界维度端到端测试：光照、传送门、维度切换、下界生物
import {
  startDevServer,
  launchBrowser,
  openGame,
  makeAssert,
  collectPageErrors,
  screenshot,
  shutdown,
} from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const { ok, summary, incFail } = makeAssert();
const errors = collectPageErrors(page);

async function shot(name) {
  return screenshot(page, `dimension-${name}`);
}

try {
  await openGame(page, port, { readyTimeout: 10000 });

  // 1. 光照：垂直柱最高处天光应为 15（排除树荫/悬垂干扰）
  const light = await page.evaluate(() => {
    const g = window.__game;
    const p = g.player.pos;
    const x = Math.floor(p.x), z = Math.floor(p.z);
    let maxSky = 0;
    for (let y = Math.floor(p.y) + 2; y < Math.floor(p.y) + 40; y++) {
      maxSky = Math.max(maxSky, g.world.getSky(x, y, z));
    }
    // 找洞穴深处
    let caveSky = null, caveY = null;
    for (let y = 15; y < 50; y++) {
      if (g.world.getBlock(x, y, z) === 0 && g.world.getBlock(x, y - 1, z) !== 0) {
        caveSky = g.world.getSky(x, y, z);
        caveY = y;
        break;
      }
    }
    return { surfaceSky: maxSky, caveSky, caveY };
  });
  ok(light.surfaceSky === 15, `开阔柱天光=15 (实际 ${light.surfaceSky})`);
  if (light.caveSky !== null) ok(light.caveSky < 10, `洞穴内天光衰减 (y=${light.caveY}, ${light.caveSky})`);

  // 2. 夜晚 + 火把照亮
  await page.evaluate(() => {
    const g = window.__game;
    g.daynight.time = 0.9; // 深夜
  });
  await page.waitForTimeout(800);
  await shot('night-dark');
  const torchLight = await page.evaluate(() => {
    const g = window.__game;
    const p = g.player.pos;
    const x = Math.floor(p.x), y = Math.floor(p.y) + 2, z = Math.floor(p.z); // 头顶空地放火把
    const torchId = window.__BLOCKS.torch.id;
    return new Promise((resolve) => {
      // 先垫一个石块再插火把
      g.world.setBlock(x + 2, y - 1, z + 2, window.__BLOCKS.stone.id);
      g.world.setBlock(x + 2, y, z + 2, torchId);
      setTimeout(() => {
        // 采样六邻域 + 斜上方，找衰减 1 格的空气格
        const samples = [
          [x + 3, y, z + 2], [x + 1, y, z + 2], [x + 2, y, z + 3], [x + 2, y, z + 1],
          [x + 3, y + 1, z + 2], [x + 2, y + 1, z + 3], [x + 2, y + 1, z + 2],
        ].map(([sx, sy, sz]) => ({
          l: g.world.getBlockLight(sx, sy, sz),
          b: g.world.getBlock(sx, sy, sz),
        }));
        resolve({
          at: g.world.getBlockLight(x + 2, y, z + 2),
          near: Math.max(...samples.map((s) => s.l)),
          samples,
        });
      }, 500);
    });
  });
  console.log('火把光照:', JSON.stringify(torchLight));
  ok(torchLight.at >= 13, `火把处方块光≈14 (实际 ${torchLight.at})`);
  ok(torchLight.near >= 12, `邻格衰减1~2 (实际 ${torchLight.near})`);
  await page.waitForTimeout(500);
  await shot('torch');

  // 3. 建造传送门并点燃
  const portal = await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const p = g.player.pos;
    const bx = Math.floor(p.x) + 4, by = Math.floor(p.y) - 1, bz = Math.floor(p.z);
    // 4x5 框架
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 5; j++) {
        const edge = i === 0 || i === 3 || j === 0 || j === 4;
        g.world.setBlock(bx + i, by + j, bz, edge ? B.obsidian.id : 0);
      }
    }
    // 点燃
    return import('/src/dimension.js').then(({ tryIgnitePortal }) => {
      const okIgnite = tryIgnitePortal(g.world, bx, by, bz);
      return { okIgnite, center: g.world.getBlock(bx + 1, by + 1, bz) === B.portal.id };
    });
  });
  ok(portal.okIgnite && portal.center, '传送门点燃成功');
  await page.waitForTimeout(500);
  await shot('portal');

  // 4. 走进传送门 → 下界
  await page.evaluate(() => {
    const g = window.__game;
    const B = window.__BLOCKS;
    // 找传送门方块并站进去
    const p = g.player.pos;
    const bx = Math.floor(p.x) + 4, by = Math.floor(p.y) - 1, bz = Math.floor(p.z);
    g.player.pos.set(bx + 1.5, by + 1.1, bz + 0.5);
    g.portalCooldown = 0;
  });
  await page.waitForTimeout(4000);
  const nether = await page.evaluate(() => {
    const g = window.__game;
    return {
      dim: g.dimManager.current,
      pos: g.player.pos.toArray().map((v) => +v.toFixed(1)),
      blocks: (() => {
        const p = g.player.pos;
        const found = new Set();
        // 大范围细粒度扫描（返程门附近被清空过）
        for (let dx = -24; dx <= 24; dx += 3) for (let dy = -12; dy <= 12; dy += 3) for (let dz = -24; dz <= 24; dz += 3) {
          const id = g.world.getBlock(Math.floor(p.x) + dx, Math.floor(p.y) + dy, Math.floor(p.z) + dz);
          if (id) found.add(window.__BLOCKS[id]?.name || id);
        }
        return [...found];
      })(),
    };
  });
  console.log('下界状态:', JSON.stringify(nether));
  ok(nether.dim === 'nether', '已传送到下界');
  ok(nether.blocks.includes('netherrack'), '下界岩存在');
  await shot('nether');

  // 5. 下界生物生成（多次尝试；先走出传送门避免往返振荡）
  await page.evaluate(() => {
    const g = window.__game;
    g.player.pos.x += 6;
    g.player.pos.z += 6;
  });
  let netherMobs = [];
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => { window.__game.mobSpawnTimer = 0.05; });
    await page.waitForTimeout(2500);
    netherMobs = await page.evaluate(() => [...new Set(window.__game.mobs.map((m) => m.type))]);
    if (netherMobs.length) break;
  }
  ok(netherMobs.length > 0, `下界生物生成 (${netherMobs.join('/')})`);

  // 6. 返回主世界：找到下界返程门并触发维度传送
  await page.evaluate(async () => {
    const g = window.__game;
    const B = window.__BLOCKS;
    const p = g.player.pos;
    let px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
    let found = false;
    for (let dx = -12; dx <= 12 && !found; dx++) {
      for (let dy = -6; dy <= 6 && !found; dy++) {
        for (let dz = -12; dz <= 12 && !found; dz++) {
          if (g.world.getBlock(px + dx, py + dy, pz + dz) === B.portal.id) {
            px += dx; py += dy; pz += dz;
            found = true;
          }
        }
      }
    }
    if (found) g.player.pos.set(px + 0.5, py + 0.5, pz + 0.5);
    g.portalCooldown = 0;
    g.portalTimer = 0;
    g.teleportDimension();
  });
  await page.waitForTimeout(3000);
  const back = await page.evaluate(() => window.__game.dimManager.current);
  ok(back === 'overworld', '返回主世界');
  await shot('back');

} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
