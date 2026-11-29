import assert from 'node:assert/strict';
import { collectPageErrors, launchBrowser, openGame, screenshot, shutdown, startDevServer } from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
let fail = 0;

async function goTo(page, id) {
  await page.evaluate(async (id) => {
    const g = window.__game;
    const { landmarkPoints } = await import('/src/world/frontier.js');
    const site = g.player.expedition.site(id);
    const { beacon, arrival } = landmarkPoints(site);
    g.world.preload(site.x, site.z, null, 1);
    g.player.pos.set(arrival[0] + 0.5, arrival[1], arrival[2] + 0.5);
    g.player.vel.set(0, 0, 0);
    g.player.fallStart = null;
    g.placeCooldown = 0;
    g.useOnce({ x: beacon[0], y: beacon[1], z: beacon[2] });
  }, id);
}

async function accept(page) {
  await openGame(page, port, { seed: '12345' });
  await page.keyboard.press('m');
  await page.getByRole('button', { name: '追踪旅人营地', exact: true }).click();
  await page.getByRole('button', { name: '返回游戏', exact: true }).click();
  await goTo(page, '0,0');
  await page.getByRole('button', { name: '接下委托', exact: true }).click();
  const route = await page.evaluate(() => window.__game.player.expedition.journey.serialize());
  assert.equal(route.stage, 'lead');
  await page.getByRole('button', { name: '返回游戏', exact: true }).click();
  return route;
}

try {
  const errors = collectPageErrors(page);
  const route = await accept(page);
  await goTo(page, route.leads[0]);
  const record = page.getByRole('button', { name: '记录回声', exact: true });
  if (await record.isEnabled()) await page.getByRole('button', { name: '向右转', exact: true }).click();
  assert(await record.isDisabled());
  for (let i = 0; i < 8 && await record.isDisabled(); i++) {
    await page.getByRole('button', { name: '向右转', exact: true }).click();
  }
  assert(await record.isEnabled());
  await screenshot(page, 'journey-receiver');
  await record.click();
  assert.equal(await page.evaluate(() => window.__game.player.expedition.target), route.vault);
  await page.getByRole('button', { name: '返回游戏', exact: true }).click();
  await goTo(page, route.vault);
  await page.getByRole('button', { name: '挑战守卫', exact: true }).click();
  const duel = await page.evaluate(async () => {
    const g = window.__game;
    const { ItemStack } = await import('/src/inventory.js');
    const { site, mob } = g.journeyPlay.guard;
    g.paused = true;
    const shielded = mob.damage(10) === false && mob.hp === mob.def.hp;
    g.player.pos.set(mob.pos.x + 3.6, site.y, mob.pos.z);
    const hits = [];
    const step = () => mob.update(0.05, g.player, true, (dmg) => hits.push(dmg), () => {}, () => {}, () => {});
    step();
    const signaled = mob.guardPhase === 'windup';
    g.player.pos.z += 2.4;
    for (let i = 0; i < 60 && mob.guardPhase !== 'open'; i++) step();
    const dodged = hits.length === 0 && mob.guardPhase === 'open';
    g.inventory.selected = 0;
    g.inventory.slots[0] = new ItemStack('iron_sword');
    g.player.pos.copy(mob.pos);
    g.player.pos.z -= 1.65;
    g.camera.position.copy(mob.pos);
    g.camera.position.z -= 1.65;
    g.camera.position.y += 1.3;
    g.camera.lookAt(mob.pos.x, mob.pos.y + 0.9, mob.pos.z);
    for (let i = 0; i < 4 && !mob.dead; i++) {
      g.attackCooldown = 0;
      g.attackOnce();
    }
    g.paused = false;
    return { shielded, signaled, dodged, fallen: mob.dead };
  });
  assert.deepEqual(duel, { shielded: true, signaled: true, dodged: true, fallen: true });
  await page.waitForFunction(() => window.__game.player.expedition.journey.stage === 'return');
  await goTo(page, route.camp);
  await page.getByRole('button', { name: '交付记录', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => {
    const g = window.__game;
    return [g.inventory.countOf('return_compass'), g.inventory.countOf('iron_chestplate')];
  }), [1, 1]);
  const knownBefore = await page.evaluate(() => window.__game.player.expedition.revealed.size);
  await page.locator('#field-journey-survey').click();
  assert.ok(await page.evaluate((count) => window.__game.player.expedition.revealed.size > count, knownBefore));
  assert.ok(await page.locator('#field-journey-survey').isDisabled());
  await page.getByRole('button', { name: '返回游戏', exact: true }).click();
  const recall = await page.evaluate(async (campId) => {
    const g = window.__game;
    const { landmarkPoints } = await import('/src/world/frontier.js');
    const camp = g.player.expedition.site(campId);
    g.player.pos.x += 20;
    g.player.inWater = false;
    g.player.hunger = 12;
    g.inventory.selected = g.inventory.slots.findIndex((s) => s?.key === 'return_compass');
    g.placeCooldown = 0;
    g.useOnce(null);
    g.player.pos.x += 2;
    g.journeyPlay.tick(0.1);
    const canceled = !g.journeyPlay.returning && g.player.hunger === 12;
    g.placeCooldown = 0;
    g.useOnce(null);
    g.player.damage(1);
    const interrupted = !g.journeyPlay.returning && g.player.hunger === 12;
    g.player.hunger = 4;
    g.placeCooldown = 0;
    g.useOnce(null);
    g.journeyPlay.tick(2.5);
    const [x, y, z] = landmarkPoints(camp).arrival;
    const arrived = g.player.pos.x === x + 0.5 && g.player.pos.y === y && g.player.pos.z === z + 0.5;
    await g.save();
    return { canceled, interrupted, arrived, hunger: g.player.hunger };
  }, route.camp);
  assert.deepEqual(recall, { canceled: true, interrupted: true, arrived: true, hunger: 0 });
  await page.reload();
  await page.locator('#btn-continue').evaluate((node) => node.click());
  await page.waitForFunction(() => window.__game?.running);
  assert.deepEqual(await page.evaluate(() => {
    const g = window.__game;
    return [g.player.expedition.journey.stage, g.inventory.countOf('return_compass')];
  }), ['done', 1]);
  assert.deepEqual(errors.get(), []);

  const quiet = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const quietErrors = collectPageErrors(quiet);
  const quietRoute = await accept(quiet);
  await goTo(quiet, quietRoute.leads[1]);
  assert.match(await quiet.locator('#journey-copy').textContent(), /两格深/);
  await quiet.getByRole('button', { name: '返回游戏', exact: true }).click();
  const fishing = await quiet.evaluate(async (harborId) => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    const harbor = g.player.expedition.site(harborId);
    const [dx, dz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][harbor.turn];
    const water = [7, 10, 11, 12, 13].map((n) => [harbor.x + dx * n, harbor.z + dz * n]).find(([x, z]) =>
      g.world.getBlock(x, 62, z) === B.water && g.world.getBlock(x, 61, z) === B.water);
    assertWater(water);
    const [x, z] = water;
    g.player.pos.set(x + 0.5, 64, z + 0.5);
    g.inventory.selected = 0;
    g.inventory.slots[0] = new ItemStack('fishing_rod');
    g.camera.position.set(x + 0.5, 64, z + 0.5);
    g.camera.rotation.set(-Math.PI / 2, 0, 0);
    g.placeCooldown = 0;
    g.useOnce(null);
    g.fishing.update(6);
    g.placeCooldown = 0;
    g.useOnce(null);
    return g.player.expedition.journey.stage;

    function assertWater(value) {
      if (!value) throw new Error('No open fishing water near this harbor');
    }
  }, quietRoute.leads[1]);
  assert.equal(fishing, 'vault');
  await goTo(quiet, quietRoute.vault);
  await quiet.getByRole('button', { name: '取回记录', exact: true }).click();
  assert.equal(await quiet.evaluate(() => window.__game.player.expedition.journey.stage), 'return');
  await quiet.getByRole('button', { name: '返回游戏', exact: true }).click();
  await goTo(quiet, quietRoute.camp);
  await quiet.getByRole('button', { name: '交付记录', exact: true }).click();
  assert.deepEqual(await quiet.evaluate(() => {
    const g = window.__game;
    return [g.player.expedition.journey.stage, g.inventory.countOf('return_compass'), g.inventory.countOf('iron_chestplate')];
  }), ['done', 1, 0]);
  await quiet.getByRole('button', { name: '返回游戏', exact: true }).click();
  await quiet.evaluate(async (id) => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    const site = g.player.expedition.site(id);
    const p = [site.x + 4, site.y, site.z + 1];
    g.world.setBlock(...p, B.camp_larder);
    g.world.setTileEntity(...p, [new ItemStack('bread', 1)]);
  }, quietRoute.camp);
  await goTo(quiet, quietRoute.leads[1]);
  await quiet.locator('#field-journey-freight').click();
  assert.ok(await quiet.locator('#field-journey-freight').isDisabled());
  assert.deepEqual(quietErrors.get(), []);
  console.log('✅ 瞭望塔解谜、闪避与守卫奖励、码头渔获、无战斗路线、归营罗盘与读档通过');
} catch (error) {
  fail++;
  console.error(error);
} finally {
  await shutdown({ server, browser, fail });
}
