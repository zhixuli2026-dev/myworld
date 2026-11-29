import assert from 'node:assert/strict';
import { B } from '../src/blocks.js';
import { Chunk } from '../src/world/chunk.js';
import { BIOMES, FRONTIER_VERSION, FrontierGen, SITES, landmarkPoints } from '../src/world/frontier.js';
import { collectPageErrors, launchBrowser, openGame, screenshot, shutdown, startDevServer } from './e2e-helper.mjs';

const seed = 12345;
const gen = new FrontierGen(seed);
const terrain = new Set();
const landmarks = new Set();
for (let z = -1024; z <= 1024; z += 16) {
  for (let x = -1024; x <= 1024; x += 16) terrain.add(gen.terrainAt(x, z).biome);
}
assert.deepEqual(terrain, new Set(Object.keys(BIOMES)));
for (let rz = -3; rz <= 3; rz++) {
  for (let rx = -3; rx <= 3; rx++) {
    const site = gen.siteInRegion(rx, rz);
    if (site.type === 'harbor') {
      const [dx, dz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][site.turn];
      assert([7, 10].some((distance) => gen.heightAt(site.x + dx * distance, site.z + dz * distance) <= 60));
    }
    if (landmarks.has(site.type)) continue;
    landmarks.add(site.type);
    const { beacon, chest, arrival } = landmarkPoints(site);
    const chunk = gen.generateChunk(new Chunk(site.x >> 4, site.z >> 4));
    const at = ([x, y, z]) => chunk.get(x & 15, y, z & 15);
    assert.equal(at(beacon), B.survey_beacon);
    assert.equal(at(chest), B.chest);
    assert.equal(at(arrival), 0);
    assert.equal(at([arrival[0], arrival[1] + 1, arrival[2]]), 0);
    assert.notEqual(at([arrival[0], arrival[1] - 1, arrival[2]]), 0);
  }
}
assert.deepEqual(landmarks, new Set(Object.keys(SITES)));

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const errors = collectPageErrors(page);
let fail = 0;
try {
  await openGame(page, port, { seed });
  for (const id of ['achievements-panel', 'stats-panel', 'recipe-book-panel']) {
    assert.equal(await page.locator('#' + id).isVisible(), false);
  }
  assert.equal(await page.locator('#hotbar .slot-content').count() > 0, true);
  await page.evaluate(() => window.__game.updateObjectiveStrip());
  const objective = await page.locator('#objective-strip').boundingBox();
  const compass = await page.locator('#expedition-hud').boundingBox();
  assert(compass.y >= objective.y + objective.height);
  await page.keyboard.press('m');
  await page.getByRole('dialog', { name: '远行图册' }).waitFor();
  await page.locator('[data-track="0,0"]').click();
  assert.match(await page.locator('#expedition-bearing').textContent(), /旅人营地/);
  await screenshot(page, 'expedition-atlas');
  await page.selectOption('#expedition-span', '1024');
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot(page, 'expedition-atlas-mobile');
  assert.equal(await page.locator('#expedition-panel').evaluate((el) => el.scrollWidth > el.clientWidth), false);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.keyboard.press('Escape');

  const visited = await page.evaluate(async () => {
    const game = window.__game;
    const { landmarkPoints } = await import('/src/world/frontier.js');
    function interact(site) {
      const point = landmarkPoints(site);
      const [x, y, z] = point.beacon;
      game.world.preload(x, z, null, 1);
      const [px, py, pz] = point.arrival;
      game.player.pos.set(px + 0.5, py, pz + 0.5);
      game.placeCooldown = 0;
      game.useOnce({ x, y, z });
    }
    interact(game.world.gen.siteInRegion(0, 0));
    game.inventory.add('coal', 4);
    game.expeditionUI.render();
    window.__surveySecond = () => interact(game.world.gen.siteInRegion(-1, 0));
    return game.player.expedition.visited.has('0,0');
  });
  assert.equal(visited, true);
  await page.getByRole('button', { name: '领取', exact: true }).click();
  await page.locator('#expedition-trades').getByRole('button', { name: '交换' }).first().click();
  assert.deepEqual(await page.evaluate(() => {
    const game = window.__game;
    return [game.inventory.countOf('iron_ingot'), game.inventory.countOf('coal'), game.inventory.countOf('torch')];
  }), [3, 0, 24]);
  await page.getByRole('button', { name: '返回游戏' }).click();
  await page.evaluate(() => window.__surveySecond());
  await page.getByRole('button', { name: '传送', exact: true }).click();
  assert.equal(await page.evaluate(() => window.__game.player.expedition.visited.size), 2);

  const activity = await page.evaluate(async () => {
    const game = window.__game;
    const { B } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    const x = Math.floor(game.player.pos.x) + 2;
    const y = Math.floor(game.player.pos.y);
    const z = Math.floor(game.player.pos.z);
    const water = { x, y, z };
    game.world.setBlockBulk([
      { ...water, id: B.water }, { x, y: y - 1, z, id: B.water }, { x, y: y + 1, z, id: 0 },
      { x: x + 1, y, z, id: B.furnace }, { x: x + 2, y, z, id: B.furnace },
    ]);
    game.inventory.slots[0] = new ItemStack('fishing_rod');
    game.inventory.selected = 0;
    game.camera.position.set(x + 0.5, y + 2, z + 0.5);
    game.camera.rotation.set(-Math.PI / 2, 0, 0);
    game.placeCooldown = 0;
    game.useOnce(null);
    const cast = !!game.fishing.cast;
    game.fishing.update(6);
    game.placeCooldown = 0;
    game.useOnce(null);
    const landed = game.inventory.selectedStack.durability === 1;

    game.inventory.slots[0] = new ItemStack('bucket', 2);
    game.placeCooldown = 0;
    game.useOnce(null);
    const scooped = game.inventory.countOf('water_bucket') === 1 && game.inventory.countOf('bucket') === 1;

    game.inventory.selected = game.inventory.slots.slice(0, 9).findIndex((stack) => !stack);
    game.placeCooldown = 0;
    game.useOnce({ x: x + 1, y, z });
    const firstOpened = game.ui.openPanelName === 'furnace';
    const first = game.ui.furnace;
    first.input = new ItemStack('iron_ore', 1);
    first.fuel = new ItemStack('coal', 1);
    game.ui.updateStations(10);
    game.ui.close();
    game.placeCooldown = 0;
    game.useOnce({ x: x + 2, y, z });
    const independent = firstOpened && game.ui.openPanelName === 'furnace' &&
      !game.ui.furnace.output && first.output?.key === 'iron_ingot';
    game.ui.close();
    const drop = game.spawnDrop(x, y + 1, z, 'iron_axe', 1, 11, [{ id: 'sharpness', lvl: 2 }]);
    drop.vel.set(0, 0, 0);
    window.__surveyFurnace = [x + 1, y, z];
    return { cast, landed, scooped, independent };
  });
  assert.deepEqual(activity, { cast: true, landed: true, scooped: true, independent: true });
  const furnacePosition = await page.evaluate(() => window.__surveyFurnace);

  const persistence = await page.evaluate(async () => {
    const game = window.__game;
    const { syncSaveToLocalStorage, loadRaw } = await import('/src/storage.js');
    const { landmarkPoints } = await import('/src/world/frontier.js');
    const camp = game.world.gen.siteInRegion(0, 0);
    const [x, y, z] = landmarkPoints(camp).chest;
    game.world.setTileEntity(x, y, z, []);
    await game.save();
    const old = await loadRaw();
    syncSaveToLocalStorage({ ...old, time: 42 });
    return { saved: (await loadRaw()).time, marked: old.expedition.visited, generator: old.worldVersion };
  });
  assert.equal(persistence.saved, 42);
  assert.equal(persistence.marked.length, 2);
  assert.equal(persistence.generator, FRONTIER_VERSION);
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => document.getElementById('btn-continue').click());
  await page.waitForFunction(() => window.__game?.running);
  const restored = await page.evaluate(async (station) => {
    const game = window.__game;
    const { landmarkPoints } = await import('/src/world/frontier.js');
    const { B } = await import('/src/blocks.js');
    const { Chunk } = await import('/src/world/chunk.js');
    const [x, y, z] = landmarkPoints(game.world.gen.siteInRegion(0, 0)).chest;
    const [sx, sy, sz] = station;
    game.world.setBlock(sx, sy, sz, B.stone);
    game.world.setBlock(sx, sy, sz, B.furnace);
    const savedDiff = game.world.serializeModified()[`${sx >> 4},${sz >> 4}`];
    const index = Chunk.index(sx & 15, sy, sz & 15);
    return {
      progress: game.player.expedition.visited.size,
      claimed: game.player.expedition.claimed.has(1),
      chest: game.world.getTileEntity(x, y, z).length,
      furnace: game.world.getStation('furnace', ...station).output?.key,
      drop: game.drops.some((d) => d.key === 'iron_axe' && d.durability === 11 && d.ench[0]?.lvl === 2),
      retainsDiff: savedDiff.some((value, i) => i % 2 === 0 && value === index && savedDiff[i + 1] === B.furnace),
    };
  }, furnacePosition);
  assert.deepEqual(restored, { progress: 2, claimed: true, chest: 0, furnace: 'iron_ingot', drop: true, retainsDiff: true });
  assert.deepEqual(errors.get(), []);
  console.log('✅ 地貌、地标、图册、追踪、奖励、交易、传送、钓鱼、取水、独立熔炉与存档往返通过');
} catch (error) {
  console.error(error);
  fail++;
} finally {
  await shutdown({ server, browser, fail });
}
