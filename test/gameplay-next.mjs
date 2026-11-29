import assert from 'node:assert/strict';
import { collectPageErrors, launchBrowser, openGame, shutdown, startDevServer } from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const errors = collectPageErrors(page);
let fail = 0;

try {
  await openGame(page, port, { seed: '12345' });
  const ability = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    g.paused = true;
    g.mobSpawnTimer = 999;
    const move = (x, y, z) => {
      g.world.preload(x, z, null, 1);
      g.player.pos.set(x, y, z);
      g.player.vel.set(0, 0, 0);
      g.player.fallStart = null;
      g.player.updateCamera();
    };
    const use = (target) => { g.placeCooldown = 0; g.useOnce(target); };
    const equip = (key, count) => { g.inventory.selected = 0; g.inventory.slots[0] = new ItemStack(key, count); };
    window.nextFixture = { g, B, move, use, equip };
    move(8.5, 65, 8.5);
    g.world.preload(24, 8, null, 1);
    for (let x = 21; x <= 26; x++) for (let z = 7; z <= 9; z++) {
      for (let y = 63; y <= 66; y++) g.world.setBlock(x, y, z, 0);
      g.world.setBlock(x, 62, z, x === 23 || x === 24 ? B.water : B.stone);
      g.world.setBlock(x, 61, z, B.stone);
    }
    const novice = !g.fieldwork.surveyFord();
    g.fieldwork.record('survey', 2);
    const charted = g.fieldwork.surveyFord() && g.fieldwork.mapMarkers().some((marker) => marker.id === 'ford');
    g.player.expedition.target = '1,0';
    g.fieldwork.selectedMarker = null;
    g.daynight.time = 0.5;
    g.worldEvents.previousWeather = { region: '0,0', kind: 'rain' };
    const forecast = g.frontierSky.at, sky = g.world.getSky, surface = g.world.surfaceY;
    g.frontierSky.at = () => 'clear';
    g.world.getSky = (x, y, z) => x === 8 && z === 8 ? 15 : sky.call(g.world, x, y, z);
    g.world.surfaceY = (x, z) => x === 8 && z === 8 ? 64 : surface.call(g.world, x, z);
    try { g.worldEvents.clock = 0; g.worldEvents.tick(0.05); }
    finally { g.frontierSky.at = forecast; g.world.getSky = sky; g.world.surfaceY = surface; }
    const crossing = g.worldEvents.crossing;
    const event = crossing.active;
    if (!event) throw new Error('Test crossing was not found');
    crossing.select('wait');
    move(event.near.x, event.near.y, event.near.z);
    const waiting = !crossing.ready();
    g.daynight.time = event.readyAt + 0.001;
    const waited = crossing.ready();
    crossing.select('detour');
    const wrongBank = !crossing.ready();
    move(event.far.x, event.far.y, event.far.z);
    const bypass = crossing.ready();
    crossing.select('bridge');
    const blocked = !crossing.ready();
    equip('cobblestone', event.cells.length);
    for (const [x, y, z] of event.cells) use({ x, y: y - 1, z, nx: 0, ny: 1, nz: 0 });
    const onFarBank = crossing.marker().x === event.far.x && crossing.marker().z === event.far.z;
    g.worldEvents.tick(0.05);
    g.camera.lookAt(event.far.x, event.far.y + 0.28, event.far.z);
    const cargo = g.worldEvents.interaction();
    if (cargo?.kind === 'cargo') use(null);
    const built = wrongBank && onFarBank && !crossing.active && g.inventory.countOf('trail_ration') === 3 && g.player.expedition.target === '1,0';

    const y = 134;
    move(8.5, y, 8.5);
    for (let x = 3; x < 14; x++) for (let z = 3; z < 14; z++) g.world.setBlock(x, y - 1, z, B.stone);
    const trace = { x: 9, y, z: 8 };
    g.ecology.appear('ridge_ram', trace.x, trace.y, trace.z);
    g.fieldwork.record('track', 2);
    g.ecology.study(trace);
    const territory = g.fieldwork.mapMarkers().find((mark) => mark.id === 'sighting')?.range?.radius;
    const workshop = [8, y, 9];
    g.world.setBlock(...workshop, B.camp_workshop);
    g.fieldwork.record('farm', 3);
    g.inventory.add('wheat', 4);
    g.inventory.add('carrot', 2);
    use({ x: 8, y, z: 9 });
    return { novice, charted, waiting, waited, bypass, blocked, built, territory };
  });
  assert.deepEqual(ability, { novice: true, charted: true, waiting: true, waited: true, bypass: true, blocked: true, built: true, territory: 13 });
  await page.locator('#field-pack-rations').click();
  await page.locator('#field-pack-rations').click();
  assert.deepEqual(await page.evaluate(() => ['wheat', 'carrot', 'trail_ration'].map((key) => window.__game.inventory.countOf(key))), [0, 0, 7]);
  await page.locator('#expedition-close').click();
  console.log('✅ 涨水时可选修桥、改道或等待，熟练度标出渡口与领地并支持重复制粮');

  const travel = await page.evaluate(async () => {
    const { g, B, move, use, equip } = window.nextFixture;
    const { WORLD_RULES, travelLoad } = await import('/src/world-rules.js');
    const { landmarkPoints } = await import('/src/world/frontier.js');
    const y = 134;
    move(8.5, y, 8.5);
    g.world.setBlock(10, y, 8, B.stone);
    g.world.setBlock(11, y - 1, 8, 0);
    equip('silk_rope', 4);
    use({ x: 10, y, z: 8, nx: 1, ny: 0, nz: 0 });
    const rope = [0, 1, 2, 3].every((dy) => g.world.getBlock(11, y - dy, 8) === B.silk_rope) && !g.inventory.selectedStack;
    move(11.5, y - 1.5, 8.5);
    g.player.keys.Space = true;
    const beforeClimb = g.player.pos.y;
    g.player.update(0.04);
    g.player.keys.Space = false;
    const climbed = g.player.pos.y > beforeClimb;
    move(8.5, y, 8.5);
    g.world.setBlock(10, y - 1, 9, B.lava);
    equip('heatway', 1);
    use({ x: 10, y: y - 1, z: 9, id: B.lava });
    const heatway = g.world.getBlock(10, y - 1, 9) === B.heatway && !g.inventory.selectedStack;

    g.inventory.add('stone', 220);
    g.player.sprinting = false;
    const effort = (rules, sailing) => {
      g.player.rules = rules;
      g.player.travelReserve = 20;
      g.player.travelGrace = 0;
      g.player.updateTravel(1, 80, false, 'clear', sailing, travelLoad(g.inventory, rules));
      return g.player.travelReserve;
    };
    const survival = effort(WORLD_RULES.survival, false);
    const expedition = effort(WORLD_RULES.expedition, false);
    const water = effort(WORLD_RULES.expedition, true);
    g.rules = WORLD_RULES.expedition;
    const stop = g.player.expedition.site('1,0');
    const [x, sy, z] = landmarkPoints(stop).arrival;
    move(x + 0.5, sy, z + 0.5);
    g.fieldwork.project = { camp: '0,0', posts: [stop.id, '0,1'], done: true };
    g.world.setBlock(x + 1, sy, z, B.trail_post);
    const restAtStation = g.fieldwork.inShelter();

    g.mode = 'building';
    g.rules = g.player.rules = WORLD_RULES.building;
    move(8.5, y, 8.5);
    for (const [x, z, id] of [[8, 6, B.camp_map], [9, 6, B.bed], [10, 6, B.camp_larder], [11, 6, B.field_bell]]) g.world.setBlock(x, y, z, id);
    g.world.setBlock(9, y + 3, 6, B.oak_planks);
    const bed = g.fieldwork.bindBed({ x: 9, y, z: 6 });
    use({ x: 8, y, z: 6 });
    return { rope, climbed, heatway, cargo: expedition < survival && water > survival, restAtStation, bed };
  });
  assert.deepEqual(travel, { rope: true, climbed: true, heatway: true, cargo: true, restAtStation: true, bed: true });
  await page.locator('#field-build-camp').click();
  assert.match(await page.locator('#expedition-bearing').textContent(), /自建补给营地/);
  await page.evaluate(() => window.__game.save());
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  assert.deepEqual(await page.evaluate(() => {
    const g = window.__game;
    return [g.mode, !!g.fieldwork.builtCamp, !!g.fieldwork.ford, g.world.getBlock(11, 133, 8) !== 0, g.worldEvents.crossing.active];
  }), ['building', true, true, true, null]);
  console.log('✅ 翼丝绳可攀爬，暮岩可跨岩浆，远行负重与驿站休整生效，建造营地读档保留');

  const daily = await browser.newPage();
  const dailyErrors = collectPageErrors(daily);
  await daily.clock.setFixedTime(new Date(2026, 10, 28, 12));
  await openGame(daily, port, { skipStart: true });
  await daily.locator('#btn-daily').click();
  await daily.waitForFunction(() => window.__game?.running);
  const first = await daily.evaluate(() => {
    const g = window.__game;
    const run = g.daily;
    g.paused = true;
    const harbor = g.player.expedition.site(g.player.expedition.target);
    const camp = g.player.expedition.site(run.home);
    const early = run.complete(camp);
    run.visit(harbor);
    for (let i = 0; i < 128; i++) {
      g.player.pos.x = i % 2 ? 31.75 : 32.25;
      run.sail(0.5);
    }
    const circling = run.waterDistance === 64 && run.waterReach <= 0.5 && !run.objectiveReady;
    run.sail(null);
    g.player.pos.x = 100;
    run.sail(1, 99, g.player.pos.z);
    const relaunched = !run.objectiveReady;
    g.player.pos.x = 131;
    run.sail(31);
    g.inventory.add(run.item, run.amount);
    run.seconds = 30;
    return [run.variant, early, circling, relaunched, run.complete(camp), run.result?.score, g.inventory.countOf('river_skiff')];
  });
  assert.deepEqual(first, ['river', false, true, true, true, 1170, 1]);
  await daily.evaluate(() => window.__game.save());
  await daily.reload({ waitUntil: 'networkidle' });
  await daily.locator('#btn-daily-retry').click();
  await daily.waitForFunction(() => window.__game?.running);
  const retried = await daily.evaluate(() => {
    const g = window.__game, run = g.daily;
    g.paused = true;
    const flags = [g.dimManager.seed, run.variant, run.result === null, run.waterDistance, run.best?.score];
    run.visit(g.player.expedition.site(g.player.expedition.target));
    g.player.pos.x = 10; run.sail(40);
    g.player.pos.x = 45; run.sail(24);
    run.seconds = 60;
    g.inventory.add(run.item, run.amount);
    run.complete(g.player.expedition.site(run.home));
    return [...flags, run.result?.score, run.best?.score];
  });
  assert.deepEqual(retried, [20261128, 'river', true, 0, 1170, 1140, 1170]);
  assert.deepEqual(dailyErrors.get(), []);
  await daily.close();

  const night = await browser.newPage();
  const nightErrors = collectPageErrors(night);
  await night.clock.setFixedTime(new Date(2026, 10, 29, 12));
  await openGame(night, port, { skipStart: true });
  await night.locator('#btn-daily').click();
  await night.waitForFunction(() => window.__game?.running);
  const escort = await night.evaluate(async () => {
    const g = window.__game;
    const { landmarkPoints } = await import('/src/world/frontier.js');
    g.paused = true;
    const home = g.player.expedition.site(g.daily.home);
    const [x, y, z] = landmarkPoints(home).arrival;
    g.worldEvents.create('rescue');
    const rescue = g.worldEvents.active.rescue;
    if (!rescue) throw new Error(`夜间挑战未找到旅人 ${JSON.stringify({ home, player: g.player.pos.toArray(), day: g.daily.day, variant: g.daily.variant, last: g.worldEvents.lastCycle })}`);
    g.player.pos.set(rescue.x, rescue.y, rescue.z);
    g.worldEvents.interact(rescue);
    Object.assign(rescue, { x: x + 1, y, z });
    g.player.pos.set(x + 0.5, y, z + 0.5);
    g.worldEvents.clock = 0;
    g.worldEvents.tick(0.02);
    return [g.daily.variant, g.daynight.isDay, rescue.stage, g.daily.escorted, g.daily.complete(home)];
  });
  assert.deepEqual(escort, ['escort', false, 'escort', true, true]);
  assert.deepEqual(nightErrors.get(), []);
  assert.deepEqual(errors.get(), []);
  console.log('✅ 每日水路与夜间护送各自结算，同种子重试清空本局进度并保留最佳成绩');
} catch (error) {
  console.error(error);
  fail = 1;
} finally {
  await shutdown({ browser, server, fail });
}
