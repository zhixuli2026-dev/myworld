import assert from 'node:assert/strict';
import { collectPageErrors, launchBrowser, openGame, shutdown, startDevServer } from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const errors = collectPageErrors(page);
let fail = 0;

try {
  await openGame(page, port, { seed: '12345' });
  const population = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { Mob } = await import('/src/entities.js');
    const { landmarkPoints } = await import('/src/world/frontier.js');
    g.paused = true;
    g.mobSpawnTimer = 999;
    const move = (x, y, z) => {
      g.world.preload(x, z, null, 1);
      g.player.pos.set(x, y, z);
      g.player.vel.set(0, 0, 0);
      g.player.fallStart = null;
      g.player.updateCamera();
    };
    const station = (id) => {
      const { arrival: [x, y, z], beacon: [bx, by, bz] } = landmarkPoints(g.player.expedition.site(id));
      move(x + 0.5, y, z + 0.5);
      g.placeCooldown = 0;
      g.useOnce({ x: bx, y: by, z: bz });
    };
    const clear = () => {
      for (const mob of g.mobs) g.scene.remove(mob.group);
      g.mobs = [];
    };
    const add = (type, x, y, z) => {
      const mob = new Mob(g.world, type, x, y, z);
      g.mobs.push(mob);
      g.scene.add(mob.group);
      return mob;
    };
    const tick = () => { g.mobSpawnTimer = 0; g.spawnMobs(0); g.mobSpawnTimer = 999; };
    window.regions = { g, move, station };
    clear();
    g.daynight.time = 0.5;
    const y = 134;
    move(8.5, y, 8.5);
    for (let x = 6; x <= 10; x++) for (let z = 6; z <= 10; z++) {
      g.world.setBlock(x, y - 1, z, B.stone);
      if (x === 6 || x === 10 || z === 6 || z === 10) g.world.setBlock(x, y, z, B.stone);
    }
    const sheep = add('sheep', 8.5, y, 8.5);
    const wolf = add('wolf', 9.5, y, 9.5);
    wolf.tamed = true;
    wolf.waiting = true;
    const farSheep = Array.from({ length: 5 }, (_, i) => add('sheep', 18.5 + i, y, 8.5));
    let outsideQuota;
    const random = Math.random;
    Math.random = () => 0;
    try {
      tick();
      // Leave the original population behind and force a valid floor for the new spawn.
      move(1016.5, y, 1016.5);
      g.world.setBlock(1034, y - 1, 1016, B.stone);
      outsideQuota = Array.from({ length: 5 }, (_, i) => add('sheep', 1076.5 + i, y, 1016.5));
      tick();
    } finally { Math.random = random; }
    return {
      fenced: sheep.managed && g.mobs.includes(sheep), tamed: g.mobs.includes(wolf),
      farGone: farSheep.every((mob) => !g.mobs.includes(mob) && !mob.group.parent),
      outsideQuota: outsideQuota.every((mob) => g.mobs.includes(mob)),
      local: g.mobs.some((mob) => mob.type === 'pig' && mob.pos.x === 1034.5 && mob.pos.y === y),
    };
  });
  assert.deepEqual(population, { fenced: true, tamed: true, farGone: true, outsideQuota: true, local: true });

  const groups = await page.evaluate(async () => {
    const { g, move } = window.regions;
    const { sitePoint } = await import('/src/world/frontier-sites.js');
    const { wildIntent } = await import('/src/fauna.js');
    const result = [];
    for (const id of ['-2,-1', '3,-1']) {
      const site = g.player.expedition.site(id);
      move(site.x + 20.5, site.y, site.z + 0.5);
      g.world.preload(site.x, site.z, null, 1);
      g.ecology.spawn(false, 2);
      const group = g.mobs.filter((mob) => mob.encounter === id);
      const atPlan = g.ecology.groupPlan(site).members.every(([x, y, z, type]) => {
        const [wx, wy, wz] = sitePoint(site, x, y, z);
        return group.some((mob) => mob.type === type && mob.pos.x === wx + 0.5 && mob.pos.y === wy && mob.pos.z === wz + 0.5);
      });
      const reacts = group.map((mob) => wildIntent(mob.def.fauna, {
        distance: 3, homeDistance: 0, playerHomeDistance: 3, light: 14, quiet: false, bait: {},
      }));
      for (const mob of group) g.scene.remove(mob.group);
      g.mobs = g.mobs.filter((mob) => !group.includes(mob));
      result.push([group.map((mob) => mob.type), atPlan, reacts, !g.ecology.spawnSiteGroup()]);
    }
    return result;
  });
  assert.deepEqual(groups, [
    [['reed_shell', 'cave_resonator'], true, ['bait', 'avoid'], true],
    [['ridge_ram', 'bramble_pouncer'], true, ['attack', 'avoid'], true],
  ]);
  console.log('✅ 迁移后附近仍能生成动物，圈养和驯服动物保留，两种地形遭遇各自响应诱饵或灯光');

  const visitSurvey = async (id, kind, unavailable, available, reward) => {
    await page.evaluate(([site, time]) => {
      const { g, station } = window.regions;
      g.daynight.time = time;
      station(site);
    }, [id, unavailable]);
    await page.locator('#field-survey-track').click();
    assert.match(await page.locator('#expedition-bearing').textContent(), kind === 'tide' ? /退潮浮标/ : /山口测绘/);
    const precision = page.locator(`[id="field-precision-${id}"]`);
    assert.equal(await precision.textContent(), '显示精确位置');
    const mapState = () => page.evaluate(() => {
      const g = window.__game, marker = g.fieldwork.target(), note = g.siteSurveys.notes.get(marker.surveyId);
      return [marker.approximate, !!marker.range, marker.x === note.x && marker.z === note.z];
    });
    assert.deepEqual(await mapState(), [true, true, false]);
    await precision.click();
    assert.deepEqual(await mapState(), [false, false, true]);
    await precision.click();
    await page.locator('#expedition-close').click();
    const surveyed = await page.evaluate(([id, available, reward]) => {
      const { g, move } = window.regions;
      const note = g.siteSurveys.notes.get(id);
      move(note.x - 1.5, note.y - 0.5, note.z);
      g.camera.lookAt(note.x, note.y, note.z);
      const before = g.inventory.countOf(reward);
      const revealedBefore = g.player.expedition.revealed.size;
      const use = () => { g.placeCooldown = 0; g.useOnce(g.getTarget()); };
      g.siteSurveys.tick();
      const blocked = !g.siteSurveys.marker.visible && !g.siteSurveys.interaction(g.getTarget());
      const signs = g.siteSurveys.signs[note.kind].filter((sign) => sign.visible);
      const markedTrail = signs.length === 2 && signs[0].position.distanceTo(signs[1].position) > 1;
      g.daynight.time = available;
      g.siteSurveys.tick();
      const visible = g.siteSurveys.marker.visible && g.siteSurveys.interaction(g.getTarget()) === note;
      use();
      use();
      return [blocked, markedTrail, visible, note.done === true, g.inventory.countOf(reward) - before, g.player.expedition.revealed.size - revealedBefore];
    }, [id, available, reward]);
    assert.deepEqual(surveyed, [true, true, true, true, kind === 'tide' ? 1 : 2, kind === 'tide' ? 0 : 1]);
  };

  await visitSurvey('1,0', 'tide', 0.5, 0.25, 'prism_fragment');
  await visitSurvey('3,-1', 'ridge', 0.1, 0.5, 'trail_ration');
  // Existing completed roads have no branch field.
  await page.evaluate(() => { window.__game.fieldwork.project = { camp: '0,0', posts: ['1,0', '0,1'], done: true }; });
  await page.evaluate(() => window.__game.save());
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  const restored = await page.evaluate(() => {
    const g = window.__game;
    return [g.siteSurveys.notes.get('1,0')?.done, g.siteSurveys.notes.get('3,-1')?.done,
      g.mobs.some((mob) => mob.type === 'sheep' && mob.managed), g.mobs.some((mob) => mob.type === 'wolf' && mob.tamed && mob.waiting),
      g.ecology.groupDays['-2,-1'] === 0 && g.ecology.groupDays['3,-1'] === 0];
  });
  assert.deepEqual(restored, [true, true, true, true, true]);
  await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    const { landmarkPoints } = await import('/src/world/frontier.js');
    g.paused = true;
    window.smithStation = (id, post) => {
      const site = g.player.expedition.site(id);
      const { arrival: [x, y, z], beacon: [bx, by, bz] } = landmarkPoints(site);
      g.world.preload(site.x, site.z, null, 1);
      if (post) g.world.setBlock(site.x + 4, site.y, site.z + 2, B.trail_post);
      g.player.pos.set(x + 0.5, y, z + 0.5);
      g.placeCooldown = 0;
      g.useOnce({ x: bx, y: by, z: bz });
    };
    g.inventory.slots[0] = new ItemStack('stone_pickaxe', 1, 100);
    window.smithStation('0,0');
  });
  await page.locator('#field-branch-smith').click();
  await page.locator('#expedition-close').click();
  await page.evaluate(() => window.smithStation(window.__game.fieldwork.project.branch.site, true));
  await page.locator('#field-branch-open').click();
  await page.locator('#expedition-close').click();
  await page.evaluate(() => window.smithStation('1,0', true));
  const material = await page.evaluate(() => window.__game.inventory.countOf('cobblestone'));
  await page.locator('#field-branch-repair-stone_pickaxe').click();
  assert.ok(await page.locator('#field-branch-repair-stone_pickaxe').isDisabled());
  const repaired = await page.evaluate(() => {
    const g = window.__game, field = g.fieldwork;
    const today = g.daynight.time;
    const site = g.player.expedition.site('1,0');
    const limited = !field.branchRepair(site, 'stone_pickaxe');
    g.daynight.time = today + 1;
    const anotherDay = field.branchRepair(site, 'stone_pickaxe');
    return [g.inventory.slots[0].durability, g.inventory.countOf('cobblestone'), limited, anotherDay];
  });
  assert.deepEqual(repaired, [0, material, true, true]);
  assert.deepEqual(errors.get(), []);
  console.log('✅ 信标线索可追踪，退潮与白天分别开放，奖励和动物状态读档后保留');
} catch (error) {
  console.error(error);
  fail = 1;
} finally {
  await shutdown({ browser, server, fail });
}
