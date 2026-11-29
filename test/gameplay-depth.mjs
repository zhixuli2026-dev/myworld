import assert from 'node:assert/strict';
import { planRoutes } from '../src/route-planner.js';
import { collectPageErrors, launchBrowser, openGame, shutdown, startDevServer } from './e2e-helper.mjs';

const terrain = (x, z) => ({ height: z > 18 && z < 48 ? 57 : x > 30 && x < 65 && Math.abs(z) < 10 ? 115 : 66 });
const paths = planRoutes({ x: 0, z: 0 }, { x: 116, z: 0 }, terrain, (_, z) => z < -10 ? 'fog' : 'clear');
assert.ok(paths[1].climb < paths[0].climb);
assert.ok(paths[1].length > paths[0].length);
assert.equal(paths[2].unavailable, false);

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const errors = collectPageErrors(page);
let fail = 0;

async function reload(page, button = '#btn-continue') {
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator(button).click();
  await page.waitForFunction(() => window.__game?.running);
}

try {
  await openGame(page, port, { seed: '12345' });
  const setup = await page.evaluate(async () => {
    const g = window.__game;
    const { B, BLOCKS } = await import('/src/blocks.js');
    const { Mob } = await import('/src/entities.js');
    const { ItemStack } = await import('/src/inventory.js');
    g.paused = true;
    g.daynight.time = 0.5;
    const y = 134;
    g.world.preload(8, 8, null, 1);
    const floor = [];
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) floor.push({ x, y: y - 1, z, id: B.stone });
    g.world.setBlockBulk(floor);
    g.world.setBlock(2, y, 2, B.stone);
    g.world.setBlock(2, y + 1, 2, B.stone);
    g.player.pos.set(3.19, y, 2.5);
    const zombie = new Mob(g.world, 'zombie', 1.81, y, 2.5);
    let damage = 0;
    const step = (mob) => mob.update(0.016, g.player, false, (hit) => { damage += hit; }, () => {}, () => {}, () => {});
    step(zombie);
    const blocked = damage === 0;
    g.world.setBlock(2, y, 2, 0);
    g.world.setBlock(2, y + 1, 2, 0);
    g.world.setBlock(2, y, 2, B.oak_door);
    step(zombie);
    const closedDoor = damage === 0 && g.world.isSolid(2, y + 1, 2);
    g.redstone.toggleDoor(2, y, 2);
    step(zombie);
    const open = damage === 3 && !g.world.isSolid(2, y + 1, 2);
    const ram = g.ecology.appear('ridge_ram', 4, y, 3);
    g.player.pos.set(8, y, 3.5);
    ram.guardAim.set(1, 0, 0);
    ram.setGuardPhase('rush', 1, 0xff0000);
    g.world.setBlock(5, y, 3, B.stone);
    step(ram);
    const staggered = ram.guardPhase === 'open' && ram.guardTimer > 2.5;
    const shell = g.ecology.appear('reed_shell', 4, y, 5);
    shell.yaw = 0;
    const front = shell.pos.clone().add({ x: 0, y: 0, z: -1 });
    const side = shell.pos.clone().add({ x: 1, y: 0, z: 0 });
    const flank = shell.damage(5, front) === false && shell.damage(5, side) !== false;
    const trace = [...g.ecology.traces.values()].find((item) => item.type === 'ridge_ram');
    const direction = trace.next.some((p, i) => p !== trace.home[i]);
    g.ecology.study(trace);
    const marked = g.fieldwork.sighting?.label === '风脊岩羊活动区';
    ram.vel.set(1, 0, 0);
    for (const x of [5.5, 7.5, 9.5, 11.5, 13.5]) {
      ram.pos.set(x, y, 8.5);
      ram.footprintAfter = 0;
      g.ecology.leaveFootprint(ram);
    }
    const prints = [...g.ecology.traces.values()].filter((p) => p.trail && p.type === 'ridge_ram');
    const nextPrint = prints[1];
    const trail = prints.length === 4 && prints[0].next.join() === [nextPrint.x, nextPrint.y, nextPrint.z].join() &&
      g.world.getBlock(4, y, 8) === 0 && prints.every((p) => g.world.getBlock(p.x, y, p.z) === B.wild_trace);
    const beforeHorn = g.inventory.countOf('ridge_horn');
    g.ecology.study(prints[0]);
    const trackedHome = g.fieldwork.sighting?.range?.x === ram.wildHome.x && g.inventory.countOf('ridge_horn') === beforeHorn;
    for (const mob of [ram, shell]) g.scene.remove(mob.group);
    g.mobs = [];
    g.world.setBlock(9, y - 1, 7, B.farmland);
    g.world.setBlock(10, y - 1, 7, B.water);
    g.world.tickCrops(300);
    g.inventory.slots[0] = new ItemStack('wheat_seeds', 2);
    g.inventory.selected = 0;
    g.placeCooldown = 0;
    g.useOnce({ x: 9, y: y - 1, z: 7 });
    g.world.tickCrops(437);
    const crop = BLOCKS[g.world.getBlock(9, y, 7)]?.stage;
    g.daynight.time = 437 / 600;
    const wolf = new Mob(g.world, 'wolf', 12.5, y, 10.5);
    g.mobs.push(wolf); g.scene.add(wolf.group);
    g.player.pos.set(10.5, y, 10.5);
    g.player.updateCamera();
    g.camera.lookAt(wolf.pos.x, wolf.pos.y + 0.55, wolf.pos.z);
    g.scene.updateMatrixWorld(true);
    g.camera.updateMatrixWorld(true);
    g.inventory.slots[0] = new ItemStack('bone', 2);
    g.placeCooldown = 0;
    g.useOnce(null);
    g.placeCooldown = 0;
    g.useOnce(null);
    await g.save();
    return { blocked, closedDoor, open, staggered, flank, direction, marked, trail, trackedHome, crop, waiting: wolf.tamed && wolf.waiting };
  });
  assert.deepEqual(setup, { blocked: true, closedDoor: true, open: true, staggered: true, flank: true, direction: true, marked: true, trail: true, trackedHome: true, crop: 2, waiting: true });

  await reload(page);
  const farm = await page.evaluate(async () => {
    const g = window.__game;
    const { B, BLOCKS } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    const crop = BLOCKS[g.world.getBlock(9, 134, 7)]?.stage;
    const waiting = g.mobs.some((m) => m.type === 'wolf' && m.tamed && m.waiting);
    g.world.tickCrops(750);
    const mature = BLOCKS[g.world.getBlock(9, 134, 7)]?.mature;
    g.placeCooldown = 0;
    g.useOnce({ x: 9, y: 134, z: 7 });
    const soil = g.world.getBlock(9, 133, 7) === B.farmland && g.world.getBlock(9, 134, 7) === 0;
    g.inventory.slots[0] = new ItemStack('wheat_seeds', 1);
    g.inventory.selected = 0;
    g.placeCooldown = 0;
    g.useOnce({ x: 9, y: 133, z: 7 });
    return { crop, mature, waiting, soil, replanted: BLOCKS[g.world.getBlock(9, 134, 7)]?.stage };
  });
  assert.deepEqual(farm, { crop: 2, mature: true, waiting: true, soil: true, replanted: 0 });

  const fishing = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    g.paused = true;
    for (let y = 134; y <= 137; y++) g.world.setBlock(14, y, 14, B.water);
    g.player.pos.set(14.5, 138, 14.5);
    g.inventory.slots[0] = new ItemStack('fishing_rod');
    g.inventory.add('field_bait', 2);
    g.inventory.selected = 0;
    const target = g.getTarget, terrain = g.world.gen.terrainAt, random = Math.random;
    const stock = g.inventory.countOf('field_bait');
    g.getTarget = () => ({ id: B.water, x: 14, y: 137, z: 14 });
    g.world.gen.terrainAt = () => ({ height: 60, biome: 'marsh' });
    Math.random = () => 0.55;
    let emptyHook, secondBite, caught, wrongReel, touchEel;
    try {
      g.fishing.use();
      emptyHook = !g.fishing.cast.bait && g.inventory.countOf('field_bait') === stock;
      g.fishing.reset();
      g.fieldwork.fishingBait = 'field_bait';
      g.fishing.use();
      g.fishing.update(8);
      g.fishing.use();
      secondBite = g.fishing.cast.reeled && g.inventory.countOf('field_bait') === stock - 1;
      g.fishing.update(1.2);
      g.fishing.use();
      caught = g.inventory.countOf('reed_perch');
      g.daynight.time = 0.9;
      g.world.gen.terrainAt = () => ({ height: 60, biome: 'shore' });
      g.fieldwork.fishingBait = 'wheat_seeds';
      g.inventory.add('wheat_seeds', 2);
      const hookEel = () => { g.fishing.use(); g.fishing.update(6); g.fishing.use(); };
      hookEel();
      g.fishing.use();
      wrongReel = !g.fishing.cast && !g.inventory.countOf('night_eel');
      g.touch.setEnabled('on');
      hookEel();
      const attack = document.getElementById('touch-attack');
      const taught = g.fishing.cast.taut && attack.getAttribute('aria-label') === '放线' && g.fishing.status.textContent.includes('点「放线」');
      const tap = (el) => {
        el.dispatchEvent(new Event('touchstart', { cancelable: true }));
        el.dispatchEvent(new Event('touchend', { cancelable: true }));
      };
      tap(attack);
      g.fishing.update(1);
      g.placeCooldown = 0;
      tap(document.getElementById('touch-use'));
      touchEel = taught && attack.getAttribute('aria-label') === '攻击' && g.inventory.countOf('night_eel') === 1 && !g.fishing.cast;
    } finally {
      g.touch.setEnabled('auto');
      g.getTarget = target;
      g.world.gen.terrainAt = terrain;
      Math.random = random;
    }
    g.player.pos.set(14.5, 135, 14.5);
    g.player.update(0.05);
    g.player.travelReserve = 9;
    g.player.updateTravel(2, 144, false, 'snow', false);
    const spent = g.player.travelReserve < 9;
    g.player.eatFieldFood('trail_ration', 7, false);
    return { emptyHook, secondBite, caught, wrongReel, touchEel, diving: g.player.air < 18, spent, recovered: g.player.travelReserve > 9 };
  });
  assert.deepEqual(fishing, { emptyHook: true, secondBite: true, caught: 1, wrongReel: true, touchEel: true, diving: true, spent: true, recovered: true });

  await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    g.player.pos.set(9.5, 134, 10.5);
    g.world.setBlock(9, 134, 10, B.end_portal);
    g.teleportDimension();
    const dragon = g.mobs.find((m) => m.type === 'ender_dragon');
    dragon.hp = 131;
    dragon.phase = 'strafe';
    dragon.phaseTimer = 12;
    await g.save();
  });
  await reload(page);
  assert.deepEqual(await page.evaluate(() => {
    const g = window.__game;
    const mob = g.mobs.find((m) => m.type === 'ender_dragon');
    return [g.world.name, mob?.hp, mob?.phase];
  }), ['end', 131, 'strafe']);
  const optics = await page.evaluate(async () => {
    const g = window.__game;
    const { mechanisms } = await import('/src/world/realm-sites.js');
    g.paused = true;
    const site = g.realmTrials.site();
    g.world.preload(site.x, site.z, null, 1);
    const [first, , cache, control] = mechanisms(site);
    const use = ({ point: [x, y, z] }) => { g.placeCooldown = 0; g.useOnce({ x, y, z }); };
    use(first);
    const beam = g.realmTrials.beams[1].visible;
    const unavailable = !g.realmTrials.state[site.id].opened;
    const [x, y, z] = control.point;
    g.player.pos.set(x + 1.5, y, z + 0.5);
    g.player.travelReserve = 20;
    g.player.health = 20;
    use(control);
    const cost = g.player.travelReserve === 16 && g.player.health === 16;
    use(cache);
    return { beam, unavailable, cost, silk: g.inventory.countOf('wing_silk') };
  });
  assert.deepEqual(optics, { beam: true, unavailable: true, cost: true, silk: 1 });
  await page.evaluate(() => {
    const g = window.__game;
    g.controlsPaused = false;
    g.paused = false;
    g.mobs.find((m) => m.type === 'ender_dragon').dead = true;
  });
  await page.waitForFunction(() => window.__game.world.endBattle?.defeated);
  assert.ok(await page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world } = window.__game;
    return [51, 52].some((y) => world.getBlock(0, y, 0) === B.end_portal && world.isSolid(0, y - 1, 0));
  }));
  await page.evaluate(() => window.__game.save());
  await reload(page);
  assert.ok(await page.evaluate(() => window.__game.world.endBattle?.defeated &&
    !window.__game.mobs.some((m) => m.type === 'ender_dragon')));
  console.log('✅ 格挡与野怪反制、方向踪迹、耕作复种、驯养持久化、稀有鱼与余力、光束和旁路、末地战前战后读档');

  const daily = await browser.newPage();
  await daily.clock.setFixedTime(new Date(2026, 10, 27, 12));
  const dailyErrors = collectPageErrors(daily);
  await openGame(daily, port, { skipStart: true });
  await daily.locator('#btn-daily').click();
  await daily.waitForFunction(() => window.__game?.running);
  await daily.evaluate(async () => {
    const g = window.__game;
    const { landmarkPoints } = await import('/src/world/frontier.js');
    const exp = g.player.expedition;
    const home = exp.site('0,0');
    const enter = (site) => {
      const { beacon, arrival } = landmarkPoints(site);
      g.world.preload(site.x, site.z, null, 1);
      g.player.pos.set(arrival[0] + 0.5, arrival[1], arrival[2] + 0.5);
      g.placeCooldown = 0;
      g.useOnce({ x: beacon[0], y: beacon[1], z: beacon[2] });
    };
    for (const site of exp.nearby(home.x, home.z, 512)) {
      if (site.id === home.id || g.daily.sites.has(site.type)) continue;
      enter(site);
      g.expeditionUI.close();
      if (g.daily.sites.size === 2) break;
    }
    g.inventory.add(g.daily.item, g.daily.amount);
    g.daily.seconds = 156;
    g.daily.deaths = 1;
    g.stats.current.distanceTraveled = 10000;
    enter(home);
  });
  const expected = { seconds: 156, deaths: 1, score: 924 };
  await daily.locator('#field-daily-complete').click();
  assert.deepEqual(await daily.evaluate(() => window.__game.daily.result), expected);
  await daily.evaluate(() => window.__game.save());
  await reload(daily, '#btn-daily');
  assert.deepEqual(await daily.evaluate(() => window.__game.daily.result), expected);
  assert.deepEqual(dailyErrors.get(), []);
  await daily.close();
  assert.deepEqual(errors.get(), []);
  console.log('✅ 三类可比较路线、每日任务信标与交付、读档保留成绩且不把里程计入每日评分');
} catch (e) {
  console.error(e);
  errors.print();
  fail++;
} finally {
  await shutdown({ server, browser, fail });
}
