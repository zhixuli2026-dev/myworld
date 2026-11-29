import { launchBrowser, startDevServer, shutdown } from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
let fail = 0;

try {
  await page.setViewportSize({ width: 960, height: 540 });
  await page.goto(`http://localhost:${port}/?seed=12345`);
  const report = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    const start = performance.now();
    await g.start(false);
    const openMs = performance.now() - start;
    const median = (xs, quantile) => {
      const sorted = xs.toSorted((a, b) => a - b);
      return +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))].toFixed(2);
    };
    const summarize = (xs) => ({ p50: median(xs, 0.50), p95: median(xs, 0.95), max: median(xs, 1) });
    const frame = () => new Promise(requestAnimationFrame);
    const first = await frame();
    const flight = [];
    const world = [];
    g.world.renderDistance = 10;
    g.player.fly = true;
    g.player.pos.y += 30;
    g.player.keys.KeyW = true;
    g.player.keys.ShiftLeft = true;
    g.player.yaw = 0;
    let previous = first;
    do {
      const now = await frame();
      flight.push(now - previous);
      world.push(g.frameStats.world);
      previous = now;
    } while (previous - first < 4800);
    g.player.keys = {};
    g.mobs.length = 0;

    const x = Math.floor(g.player.pos.x), z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 3;
    const edits = [];
    for (let i = 0; i < 30; i++) {
      const before = performance.now();
      g.world.setBlock(x, y, z, i % 2 ? 0 : B.stone);
      edits.push(performance.now() - before);
    }
    g.ui.open('furnace');
    g.ui.furnace.fuel = new ItemStack('coal', 1);
    g.ui.furnace.input = new ItemStack('iron_ore', 2);
    let panelBuilds = 0;
    const render = g.ui.renderPanels.bind(g.ui);
    g.ui.renderPanels = (...args) => { panelBuilds++; return render(...args); };
    await new Promise((resolve) => setTimeout(resolve, 1100));
    return {
      readyMs: +openMs.toFixed(1),
      flightFrameMs: summarize(flight),
      flightWorldMs: summarize(world),
      editsMs: summarize(edits),
      furnacePanelRebuildsIn1100ms: panelBuilds,
      chunks: g.world.chunks.size,
    };
  });
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(error);
  fail++;
} finally {
  await shutdown({ server, browser, fail });
}
