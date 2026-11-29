import assert from 'node:assert/strict';
import { collectPageErrors, launchBrowser, openGame, shutdown, startDevServer } from './e2e-helper.mjs';

const { server, port } = await startDevServer();
const { browser, page } = await launchBrowser();
const errors = collectPageErrors(page);
let fail = 0;

async function fixtures(page) {
  await page.evaluate(async () => {
    const g = window.__game;
    const { B, CROP_STAGES } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    const { landmarkPoints } = await import('/src/world/frontier.js');
    const { featureCaches, sitePoint, sluiceChannel, sluicePoint } = await import('/src/world/frontier-sites.js');
    const { Arrow } = await import('/src/entities.js');
    const { realmSite, mechanisms, channel, realmPos } = await import('/src/world/realm-sites.js');
    const move = (x, y, z) => {
      g.world.preload(x, z, null, 1);
      g.player.pos.set(x, y, z);
      g.player.vel.set(0, 0, 0);
      g.player.fallStart = null;
      g.player.updateCamera();
    };
    const use = (point) => {
      g.placeCooldown = 0;
      g.useOnce(point ? { x: point[0], y: point[1], z: point[2] } : null);
    };
    const equip = (key, count = 1, wear = 0) => {
      g.inventory.selected = 0;
      g.inventory.slots[0] = key ? new ItemStack(key, count, wear) : null;
      g.ui.updateHotbar();
    };
    const station = (id = '0,0') => {
      const site = g.player.expedition.site(id);
      const { arrival, beacon } = landmarkPoints(site);
      const [x, y, z] = arrival;
      move(x + 0.5, y, z + 0.5);
      use(beacon);
    };
    const gaze = (x, y, z) => g.camera.lookAt(x, y, z);
    window.release = { g, B, CROP_STAGES, ItemStack, Arrow, landmarkPoints, featureCaches, sitePoint, sluiceChannel, sluicePoint, realmSite, mechanisms, channel, realmPos, move, use, equip, station, gaze };
    g.mobSpawnTimer = 999;
    g.controlsPaused = false;
  });
}

const closeAtlas = (page) => page.locator('#expedition-close').click();

async function ecologyAndCamp() {
  const behavior = await page.evaluate(() => {
    const { g, B, Arrow, move, use, equip } = window.release;
    g.paused = true;
    const x = 8, y = 116, z = 8;
    move(x + 0.5, y, z + 0.5);
    const floor = [];
    for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) floor.push({ x: x + dx, y: y - 1, z: z + dz, id: B.cobblestone });
    g.world.setBlockBulk(floor);
    const wood = g.ecology.appear('bramble_pouncer', x, y, z);
    const cave = g.ecology.appear('cave_resonator', x - 5, y, z);
    const shell = g.ecology.appear('reed_shell', x + 3, y, z);
    const ram = g.ecology.appear('ridge_ram', x, y, z + 5);
    if (![wood, cave, shell, ram].every(Boolean)) return '动物未成功生成';
    equip(null);
    g.ecology.updateHint(wood, 10);
    const clue = document.getElementById('ecology-status').textContent.includes('窸窣');
    const audio = g.audio, patterns = [], captions = [];
    const tone = audio.tone, noise = audio.noise;
    try {
      for (const mob of [wood, cave, shell, ram]) {
        const events = [];
        audio.tone = (...args) => events.push(['tone', ...args]);
        audio.noise = (...args) => events.push(['noise', ...args]);
        g.ecology.callCooldown = 0;
        g.ecology.updateHint(mob, 18);
        const count = events.length;
        g.ecology.updateHint(mob, 18);
        patterns.push(count && events.length === count ? JSON.stringify(events) : '');
        captions.push(g.ecology.status.textContent);
      }
    } finally { audio.tone = tone; audio.noise = noise; }
    const distinctCalls = !patterns.includes('') && new Set(patterns).size === 4 &&
      captions.every((text) => /^[东西南北]+ · /.test(text)) && new Set(captions).size === 4;
    const trace = g.inventory.countOf('briar_fiber');
    use([x, y, z]); use([x, y, z]);
    const collected = g.inventory.countOf('briar_fiber') === trace + 1 && g.world.getBlock(x, y, z) === 0;
    const noRepeat = !g.ecology.placeTrace('bramble_pouncer', x, y, z);
    const stalled = !g.ecology.spawn(true, 4);
    g.world._skyBrightness = 0;
    g.player.pos.set(x + 4.5, y, z + 0.5);
    const hit = [];
    const step = (mob, shooter = () => {}) => mob.update(0.05, g.player, false, (damage) => hit.push(damage), () => {}, shooter, () => {});
    g.player.sneaking = true;
    step(wood);
    const stealth = wood.wildIntent === 'watch';
    g.player.sneaking = false;
    equip('torch');
    step(wood);
    const lighting = wood.wildIntent === 'avoid';
    equip('field_bait', 2);
    use([x + 1, y, z]);
    step(wood);
    const bait = wood.wildIntent === 'bait' && g.inventory.selectedStack.count === 1;
    for (const lure of [...g.ecology.lures]) g.ecology.removeLure(lure);
    equip(null);
    g.player.pos.set(x + 5.3, y, z + 0.5);
    const armored = shell.damage(7) === false;
    step(shell);
    const signal = shell.guardPhase === 'windup';
    g.player.pos.z += 3;
    for (let i = 0; i < 60 && shell.guardPhase !== 'open'; i++) step(shell);
    const dodged = !hit.length && shell.guardPhase === 'open';
    shell.damage(7);
    const counter = shell.hp === shell.def.hp - 7;
    g.player.pos.set(x + 25, y, z);
    step(shell);
    const territory = shell.wildIntent === 'home';
    g.player.pos.set(x + 0.5, y, z + 0.5);
    let arrow;
    const shoot = (from, to) => { arrow = new Arrow(g.world, from, to); };
    step(cave, shoot);
    const aimed = cave.guardPhase === 'windup';
    const nextImpact = () => {
      arrow = null;
      for (let i = 0; i < 75 && !arrow; i++) step(cave, shoot);
      let playerHit = false;
      if (arrow) for (let i = 0; i < 28 && !arrow.dead; i++) arrow.update(0.035, g.player, () => { playerHit = true; }, g.mobs);
      return arrow?.dead ? (playerHit ? 'player' : 'blocked') : 'miss';
    };
    shell.pos.set(x - 0.5, y, z + 0.5);
    shell.setGuardPhase('seek', 0, shell.def.fauna.accent);
    g.world.setBlock(x - 2, y, z, B.cobblestone);
    g.world.setBlock(x - 2, y + 1, z, B.cobblestone);
    const cover = nextImpact() === 'blocked' && shell.guardPhase === 'seek';
    g.world.setBlock(x - 2, y, z, 0);
    g.world.setBlock(x - 2, y + 1, z, 0);
    const shellHp = shell.hp;
    const shield = nextImpact() === 'blocked' && shell.guardPhase === 'open' && shell.guardTimer > 1 && shell.hp === shellHp;
    shell.setGuardPhase('seek', 0, shell.def.fauna.accent);
    g.player.pos.x = x - 1.5;
    const exposed = nextImpact() === 'player' && shell.guardPhase === 'seek';
    g.world.setBlock(x, y, z - 2, B.field_bell);
    g.ecology.updateHint(wood, 4);
    const bell = document.getElementById('ecology-status').textContent.includes('回声警铃');
    g.world.setBlockBulk([{ x, y, z: z - 2, id: 0 }]);
    g.ecology.updateHint(wood, 4);
    const removed = !document.getElementById('ecology-status').textContent.includes('回声警铃');
    for (const mob of [wood, cave, shell, ram]) { g.scene.remove(mob.group); g.mobs.splice(g.mobs.indexOf(mob), 1); }
    return { clue, distinctCalls, collected, noRepeat, stalled, stealth, lighting, bait, armored, signal, dodged, counter, territory, aimed, cover, shield, exposed, bell, removed };
  });
  assert.equal(typeof behavior, 'object', behavior);
  for (const [name, ok] of Object.entries(behavior)) assert.equal(ok, true, name);

  await page.evaluate(() => { window.release.g.paused = false; });
  await page.keyboard.press('m');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'expedition-close');
  await page.locator('#field-route-camp').focus();
  await page.keyboard.press('Enter');
  assert.match(await page.locator('#expedition-bearing').textContent(), /旅人营地/);
  await closeAtlas(page);
  await page.evaluate(() => window.release.station());
  await page.locator('#field-route-camp').click();
  assert.match(await page.locator('#field-route-camp').textContent(), /已结算/);
  await page.locator('#field-route-cave').click();
  assert.match(await page.locator('#expedition-bearing').textContent(), /浅洞/);
  await closeAtlas(page);
  await page.evaluate(() => {
    const { g, B, ItemStack, move } = window.release;
    move(8.5, 116, 8.5);
    g.world.setBlockBulk([{ x: 9, y: 116, z: 8, id: B.coal_ore }, { x: 10, y: 116, z: 8, id: B.coal_ore }]);
    for (const x of [9, 10]) g.breakBlock(x, 116, 8, B.coal_ore, new ItemStack('wooden_pickaxe'));
  });
  await page.keyboard.press('m');
  await page.locator('#expedition-fieldwork summary').click();
  await page.locator('#field-route-cave').click();
  assert.match(await page.locator('#field-route-cave').textContent(), /已结算/);
  await page.locator('#field-route-river').click();
  assert.match(await page.locator('#expedition-bearing').textContent(), /可抛竿水面/);
  await closeAtlas(page);

  const fishing = await page.evaluate(() => {
    const { g, B, ItemStack, move, gaze, use } = window.release;
    move(8.5, 119, 8.5);
    g.world.setBlock(8, 116, 8, B.water);
    g.world.setBlock(8, 117, 8, B.water);
    assertKit();
    g.inventory.slots[0] = new ItemStack('fishing_rod');
    g.inventory.selected = 0;
    gaze(8.5, 117, 8.5);
    use();
    const random = Math.random;
    Math.random = () => 0.5;
    try { g.fishing.update(7); use(); } finally { Math.random = random; }
    return g.fieldwork.tallies.catch;
    function assertKit() {
      if (g.inventory.countOf('fishing_rod') > 0 || !g.fieldwork.claimed.has('guide:starter-kit')) {
        throw new Error('换线后重复发放了开局工具');
      }
    }
  });
  assert.equal(fishing, 1);
  await page.keyboard.press('m');
  await page.locator('#expedition-fieldwork summary').click();
  await page.locator('#field-route-river').click();
  assert.match(await page.locator('#field-route-river').textContent(), /已结算/);
  await closeAtlas(page);
  console.log('✅ 野外四类实体、避战和战斗窗口、警铃、一次性踪迹材料、三条开局实际结算');
}

async function campAndRoad() {
  const camp = await page.evaluate(() => {
    const { g, B, CROP_STAGES, ItemStack, landmarkPoints, move, use, equip } = window.release;
    const site = g.player.expedition.site('0,0');
    const [cx, y, cz] = landmarkPoints(site).arrival;
    move(cx + 0.5, y, cz + 0.5);
    g.daynight.time = 0.45;
    const campMap = [cx + 2, y, cz + 1];
    const workshop = [cx + 2, y, cz];
    const larder = [cx + 2, y, cz - 1];
    for (const [point, id] of [[campMap, B.camp_map], [workshop, B.camp_workshop], [larder, B.camp_larder]]) g.world.setBlock(...point, id);
    g.world.setTileEntity(...larder, [new ItemStack('bread', 6), new ItemStack('torch', 4)]);
    g.inventory.add('cobblestone', 1);
    equip('stone_pickaxe', 1, 80);
    for (let x = cx - 2; x <= cx; x++) {
      g.world.setBlock(x, y, cz + 1, CROP_STAGES.wheat.at(-1));
      g.harvestCrop(x, y, cz + 1);
    }
    use(campMap);
    return { campMap, workshop, larder, bed: [site.x - 3, site.y, site.z - 2] };
  });
  await page.locator('#field-mark-camp').click();
  assert.match(await page.locator('#expedition-bearing').textContent(), /营地标记/);
  await page.locator('#field-path-farm').click();
  await closeAtlas(page);
  await page.evaluate(({ workshop }) => window.release.use(workshop), camp);
  await page.locator('#field-repair-stone_pickaxe').click();
  assert.equal(await page.evaluate(() => window.release.g.inventory.slots[0].durability), 14);
  const beforeForge = await page.evaluate(() => {
    const { g } = window.release;
    g.inventory.add('coal', 1);
    g.inventory.add('iron_ore', 1);
    return g.inventory.countOf('iron_ingot');
  });
  await page.locator('#field-forge').click();
  assert.equal(await page.evaluate(() => window.release.g.inventory.countOf('iron_ingot')), beforeForge + 1);
  assert.ok(await page.locator('#field-forge').isDisabled());
  await closeAtlas(page);
  await page.evaluate(({ larder }) => {
    window.release.g.player.hunger = 8;
    window.release.use(larder);
  }, camp);
  await page.locator('#chest-resupply').click();
  assert.deepEqual(await page.evaluate((point) => {
    const { g } = window.release;
    return [g.player.hunger, g.world.getTileEntity(...point)[0].count];
  }, camp.larder), [13, 5]);
  await page.keyboard.press('Escape');
  await page.evaluate(({ campMap, bed }) => {
    const { g, use, move } = window.release;
    g.world.setBlock(...campMap, 0);
    use(bed);
    move(8.5, 116, 8.5);
    g.player.damage(1000, 'void');
  }, camp);
  await page.locator('#btn-respawn').click();
  const respawned = await page.evaluate(() => {
    const { g } = window.release;
    return [g.fieldwork.bed, g.player.pos.toArray(), g.fieldwork.death, g.fieldwork.marker];
  });
  assert.ok(respawned[0]);
  assert.ok(Math.hypot(respawned[1][0] - camp.bed[0], respawned[1][2] - camp.bed[2]) < 2.3);
  assert.deepEqual([respawned[2].x, respawned[2].z, respawned[3]], [8, 8, null]);
  const recovery = await page.evaluate(() => {
    const { g } = window.release;
    const cache = [...g.fieldwork.recoveries.values()].at(-1);
    const pos = g.player.pos.clone();
    g.player.pos.set(cache.x + 48, cache.y, cache.z);
    const time = cache.remaining;
    g.fieldwork.tickRecovery(5);
    const far = cache.remaining === time;
    g.player.pos.set(cache.x + 10, cache.y, cache.z);
    g.fieldwork.tickRecovery(5);
    const near = cache.remaining === time - 5;
    g.player.pos.copy(pos);
    return far && near;
  });
  assert.ok(recovery);
  await page.keyboard.press('m');
  await page.locator('#expedition-fieldwork summary').click();
  await page.locator('#field-death').click();
  assert.match(await page.locator('#expedition-bearing').textContent(), /上次死亡/);
  await page.keyboard.press('Escape');
  await page.evaluate(({ bed }) => {
    const { g, move } = window.release;
    g.world.setBlock(...bed, 0);
    move(8.5, 116, 8.5);
    g.player.damage(1000, 'void');
  }, camp);
  await page.locator('#btn-respawn').click();
  assert.ok(await page.evaluate(() => window.release.g.fieldwork.bed === null && window.release.g.player.spawn.distanceTo(window.release.g.player.pos) < 3));
  await page.evaluate(() => window.release.station());
  assert.ok(await page.locator('#field-project-start').isDisabled());
  await page.locator('#field-road-stop-1').selectOption('1,0');
  assert.ok(await page.locator('#field-road-stop-2 option[value="1,1"]').isDisabled());
  await page.locator('#field-road-stop-2').selectOption('0,1');
  await page.locator('#field-project-start').click();
  const project = await page.evaluate(() => window.release.g.fieldwork.project);
  assert.deepEqual(project.posts, ['1,0', '0,1']);
  await page.locator('#field-post0').click();
  assert.match(await page.locator('#expedition-bearing').textContent(), /水运站/);
  await closeAtlas(page);
  const buildPost = (index) => page.evaluate((i) => {
    const { g, B, move, equip } = window.release;
    const site = g.player.expedition.site(g.fieldwork.project.posts[i]);
    const x = site.x + 4, z = site.z + 2, y = site.y;
    move(x - 0.5, y, z + 0.5);
    equip('trail_post');
    g.placeCooldown = 0;
    g.useOnce({ x, y: y - 1, z, nx: 0, ny: 1, nz: 0 });
    return g.world.getBlock(x, y, z) === B.trail_post && g.fieldwork.hasPost(site);
  }, index);
  assert.equal(await buildPost(0), true);
  await page.evaluate(async () => { await window.release.g.save(); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  await fixtures(page);
  const restored = await page.evaluate(() => {
    const { g } = window.release;
    const [a, b] = g.fieldwork.project.posts.map((id) => g.player.expedition.site(id));
    return [a.id, b.id, g.fieldwork.hasPost(a), g.fieldwork.hasPost(b), a.biome !== b.biome];
  });
  assert.deepEqual(restored, ['1,0', '0,1', true, false, true]);
  assert.equal(await buildPost(1), true);
  await page.evaluate(() => window.release.station());
  await page.locator('#field-project-finish').click();
  assert.match(await page.locator('#fieldwork-actions').textContent(), /商路已开通/);
  assert.deepEqual(await page.evaluate((point) => {
    const { g } = window.release;
    return [g.inventory.countOf('diamond'), g.world.getTileEntity(...point).map((s) => s?.count ?? 0), g.fieldwork.project.done];
  }, camp.larder), [2, [1, 0], true]);
  await closeAtlas(page);
  const beforeCaravan = await page.evaluate(() => {
    const { g, station } = window.release;
    g.player.travelReserve = 7;
    station(g.fieldwork.project.posts[0]);
    return g.inventory.countOf('bread');
  });
  await page.locator('#field-road-supply').click();
  assert.deepEqual(await page.evaluate((point) => {
    const { g } = window.release;
    return [g.inventory.countOf('bread'), g.world.getTileEntity(...point)[0], g.player.travelReserve];
  }, camp.larder), [beforeCaravan + 1, null, 15]);
  assert.ok(await page.locator('#field-road-supply').isDisabled());
  await closeAtlas(page);
  const beforeRepair = await page.evaluate(() => {
    const { g, equip, station } = window.release;
    equip('stone_pickaxe', 1, 80);
    g.inventory.add('cobblestone', 1);
    station(g.fieldwork.project.posts[1]);
    return g.inventory.countOf('cobblestone');
  });
  await page.locator('#field-road-repair-stone_pickaxe').click();
  assert.ok(await page.locator('#field-road-repair-stone_pickaxe').isDisabled());
  assert.deepEqual(await page.evaluate(() => {
    const { g } = window.release;
    const stack = g.inventory.slots[0];
    return [stack.durability, g.inventory.countOf('cobblestone')];
  }), [80 - Math.ceil(131 / 2), beforeRepair - 1]);
  await closeAtlas(page);
  await page.evaluate(() => window.release.station());
  await page.locator('#field-branch-fish').click();
  const portId = await page.evaluate(() => window.release.g.fieldwork.project.branch.site);
  assert.equal(await page.locator('#field-branch-smith').count(), 0);
  await closeAtlas(page);
  await page.evaluate((id) => window.release.station(id), portId);
  assert.ok(await page.locator('#field-branch-open').isDisabled());
  await closeAtlas(page);
  await page.evaluate((id) => {
    const { g, station, B } = window.release;
    const site = g.player.expedition.site(id);
    g.world.setBlock(site.x + 4, site.y, site.z + 2, B.trail_post);
    station(id);
  }, portId);
  await page.locator('#field-branch-open').click();
  const freight = await page.evaluate(async (cabinet) => {
    const { g, ItemStack } = window.release;
    const f = g.fieldwork;
    const initial = !f.deliverFish();
    g.daynight.time += 1;
    const full = Array.from({ length: 27 }, () => new ItemStack('bread', 64));
    full[1] = new ItemStack('reed_perch', 63);
    g.world.setTileEntity(...cabinet, full);
    const noSpace = !f.deliverFish() && g.world.getTileEntity(...cabinet)[1].count === 63;
    full[2] = null;
    g.world.setTileEntity(...cabinet, full);
    g.worldEvents.clock = 0;
    g.worldEvents.tick(0.1);
    const saved = await g.save();
    return [initial, noSpace, g.world.getTileEntity(...cabinet)[1].count, g.world.getTileEntity(...cabinet)[2]?.count, !f.deliverFish(), !!saved];
  }, camp.larder);
  assert.deepEqual(freight, [true, true, 64, 1, true, true]);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  await fixtures(page);
  assert.deepEqual(await page.evaluate(() => {
    const f = window.release.g.fieldwork;
    return [f.project.branch.kind, f.project.branch.open, f.deliverFish()];
  }), ['fish', true, false]);
  console.log('✅ 营地设施、死亡追踪、自由选择驿站与中途读档，水运补给和驿站修装');
}

async function ruinsAndWater() {
  const sites = await page.evaluate(() => {
    const { g } = window.release;
    const nearby = g.player.expedition.nearby(g.player.pos.x, g.player.pos.z, 785);
    return { sluice: nearby.find((s) => s.type === 'ruins' && s.layout === 0), bridge: nearby.find((s) => s.type === 'ruins' && s.layout === 1), harbor: nearby.find((s) => s.type === 'harbor' && s.wreck) };
  });
  const result = await page.evaluate(({ sluice, bridge }) => {
    const { g, B, move, use, equip, featureCaches, sitePoint, sluiceChannel, sluicePoint } = window.release;
    move(sluice.x + 3.5, sluice.y, sluice.z + 0.5);
    equip(null);
    const blocked = sluiceChannel(sluice).every(({ pos, id }) => g.world.getBlock(...pos) === id);
    use(sluicePoint(sluice));
    const drained = sluiceChannel(sluice).every(({ pos }) => g.world.getBlock(...pos) === 0);
    move(bridge.x - 1.5, bridge.y, bridge.z + 3.5);
    const gaps = [4, 5, 6].map((z) => sitePoint(bridge, -2, -1, z));
    const broken = gaps.every((point) => g.world.getBlock(...point) === 0);
    equip('oak_planks', 3);
    for (const [x, y, z] of gaps) {
      g.placeCooldown = 0;
      g.useOnce({ x, y, z: z - 1, nx: 0, ny: 0, nz: 1 });
    }
    const solid = gaps.every((point) => g.world.getBlock(...point) === B.oak_planks);
    const cache = g.world.getTileEntity(...featureCaches(bridge)[0].point).some((item) => item.key === 'ridge_horn');
    return { blocked, drained, broken, solid, cache };
  }, sites);
  assert.deepEqual(result, { blocked: true, drained: true, broken: true, solid: true, cache: true });
  await page.evaluate((harbor) => window.release.station(harbor.id), sites.harbor);
  await page.locator('#field-mark-wreck').click();
  assert.match(await page.locator('#expedition-bearing').textContent(), /浅海沉船/);
  await closeAtlas(page);

  const water = await page.evaluate((harbor) => {
    const { g, B, move, use, equip, gaze, sitePoint } = window.release;
    for (let a = 6; a <= 9; a++) for (const dx of [0, -1, 1, -2, 2]) {
      const point = sitePoint(harbor, dx, 62 - harbor.y, a);
      const [x, y, z] = point;
      if (!g.boat.isSurface(x, y, z)) continue;
      const axes = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const row = axes.find(([u, v]) => [1, 2, 3].every((n) => g.boat.isSurface(x + n * u, y, z + n * v)));
      if (!row) continue;
      if (!g.inventory.countOf('river_skiff')) equip('river_skiff');
      const slot = g.inventory.slots.findIndex((stack) => stack?.key === 'river_skiff');
      if (slot < 9) g.inventory.selected = slot;
      else {
        [g.inventory.slots[0], g.inventory.slots[slot]] = [g.inventory.slots[slot], g.inventory.slots[0]];
        g.inventory.selected = 0;
      }
      const boats = g.inventory.countOf('river_skiff');
      move(x + 0.5, y + 1.8, z + 0.5);
      gaze(x + 0.5, y, z + 0.5);
      use();
      if (!g.boat.riding) continue;
      g.player.yaw = Math.atan2(-row[0], -row[1]);
      return { x, y, z, boats };
    }
    return null;
  }, sites.harbor);
  assert.ok(water, '码头附近找到可以上艇的水面');
  await page.keyboard.down('w');
  await page.waitForFunction(({ x, z }) => Math.hypot(window.__game.player.pos.x - x - 0.5, window.__game.player.pos.z - z - 0.5) > 1, water, { timeout: 5000 });
  await page.keyboard.up('w');
  await page.evaluate(() => window.release.g.save());
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  await fixtures(page);
  assert.ok(await page.evaluate((count) => window.release.g.boat.riding &&
    window.release.g.inventory.countOf('river_skiff') === count - 1, water.boats));
  const landed = await page.evaluate(({ harbor, water }) => {
    const { g, B, move, use, sitePoint } = window.release;
    for (let dz = 7; dz <= 11; dz++) for (const dx of [0, 1, -1, 2, -2]) {
      const [x, y, z] = sitePoint(harbor, dx, 62 - harbor.y, dz);
      if (!g.boat.isSurface(x, y, z)) continue;
      move(x + 0.5, y + 1.03, z + 0.5);
      use();
      if (!g.boat.riding) {
        const p = g.player.pos;
        return g.inventory.countOf('river_skiff') === water.boats && g.fieldwork.standing(g.world, Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
      }
    }
    return false;
  }, { harbor: sites.harbor, water });
  assert.equal(landed, true, '小艇可安全靠岸，物品只返还一份');
  const salvage = await page.evaluate((harbor) => {
    const { g, move, use, featureCaches } = window.release;
    const point = featureCaches(harbor)[0].point;
    move(point[0] + 0.5, point[1] + 1.3, point[2] + 0.5);
    use(point);
    return g.ui.openPanelName === 'chest' && g.ui.chestSlots.some((stack) => stack?.key === 'prism_fragment');
  }, sites.harbor);
  assert.equal(salvage, true);
  await page.keyboard.press('Escape');
  console.log('✅ 两种遗迹实地机关、修桥、沉船箱、小艇实际移动、安全靠岸及占用状态读档');
}

async function eventsAndWeather() {
  const outcomes = await page.evaluate(() => {
    const { g, B, move, use, equip, gaze, landmarkPoints } = window.release;
    const camp = g.player.expedition.site('0,0');
    const [cx, cy, cz] = landmarkPoints(camp).arrival;
    // 把天气时钟固定在营地外可通行的平地，便于复现降雨转晴和夜晚。
    const height = cy + 8;
    move(cx + 0.5, height, cz + 7.5);
    const floor = [];
    for (let dx = -24; dx <= 24; dx++) for (let dz = -24; dz <= 27; dz++) floor.push({ x: cx + dx, y: height - 1, z: cz + dz, id: B.stone_bricks });
    g.world.preload(cx, cz, null, 2);
    g.world.setBlockBulk(floor);
    g.player.health = 20;
    g.worldEvents.active = {};
    g.worldEvents.lastCycle = {};
    g.worldEvents.previousWeather = null;
    const skyAt = g.frontierSky.at;
    let weather = 'rain';
    g.frontierSky.at = () => weather;
    const step = (n = 0.6) => g.worldEvents.tick(n);
    const face = (event, height) => {
      move(event.x - 2, event.y, event.z);
      gaze(event.x, event.y + height, event.z);
      equip(null);
    };
    g.daynight.time = 2.4;
    g.frontierSky.update(0.3, g.world, g.player.pos, 1, g.daynight.time);
    const rain = g.frontierSky.kind === 'rain' && g.frontierSky.rain.visible;
    step();
    weather = 'fog';
    step();
    g.frontierSky.update(0.3, g.world, g.player.pos, 1, g.daynight.time);
    const fog = g.frontierSky.kind === 'fog';
    const storm = g.worldEvents.active.storm;
    if (!storm || !g.worldEvents.active.migration) return { rain, fog, storm: !!storm, migration: false };
    const mapped = g.fieldwork.mapMarkers().some((m) => m.id === 'event-storm');
    face(storm, 0.2);
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    g.world.setBlock(px, height + 3, pz, B.stone_bricks);
    g.frontierSky.update(0.3, g.world, g.player.pos, 1, g.daynight.time);
    const shelter = g.frontierSky.kind === 'clear';
    g.world.setBlock(px, height + 3, pz, 0);
    const fragments = g.inventory.countOf('prism_fragment');
    use(); use();
    const collection = !g.worldEvents.active.storm && g.inventory.countOf('prism_fragment') === fragments + 1;
    const migration = g.worldEvents.active.migration;
    const original = { ...migration };
    face(migration, 0.65);
    const tracked = g.fieldwork.tallies.track ?? 0;
    g.player.sneaking = false;
    use();
    const tooLoud = !!g.worldEvents.active.migration;
    g.player.sneaking = true;
    use();
    const started = migration.stage === 'following';
    use();
    const earlyClaimBlocked = g.worldEvents.active.migration === migration && (g.fieldwork.tallies.track ?? 0) === tracked;
    g.player.sneaking = false;
    for (let i = 0; i < 20; i++) step(0.05);
    const spooked = migration.spooked && migration.x === original.x && migration.z === original.z;
    g.player.sneaking = true;
    for (let i = 0; i < 420 && migration.stage === 'following'; i++) {
      g.player.pos.set(migration.x - 4, migration.y, migration.z);
      step(0.05);
    }
    const migrantWalked = Math.hypot(migration.x - original.x, migration.z - original.z) > 5;
    face(migration, 0.65);
    use();
    const observed = !g.worldEvents.active.migration && g.fieldwork.tallies.track === tracked + 1;
    g.worldEvents.active.migration = { ...original, cycle: original.cycle + 1 };
    face(original, 0.65);
    equip('shears');
    const wool = g.inventory.countOf('wool_item');
    use();
    const sheared = !g.worldEvents.active.migration && g.inventory.countOf('wool_item') === wool + 1 &&
      g.inventory.selectedStack.durability === 1 && g.fieldwork.tallies.track === tracked + 1;
    const observes = started && earlyClaimBlocked && spooked && observed && sheared;
    g.player.sneaking = false;
    weather = 'clear';
    g.daynight.time = 2.81;
    step();
    const rescue = g.worldEvents.active.rescue;
    if (!rescue) return { rain, fog, mapped, shelter, collection, migrantWalked, tooLoud, observes, rescue: false };
    face(rescue, 1.1);
    const stock = g.inventory.countOf('bread');
    if (stock) g.inventory.remove('bread', stock);
    use();
    const rejected = rescue.stage === 'found';
    g.inventory.add('bread', 1);
    use(); use();
    const escort = rescue.stage === 'escort' && g.inventory.countOf('bread') === 0 && g.fieldwork.selectedMarker === 'event-camp';
    const commands = g.worldEvents.commandEscort('wait') && rescue.stage === 'wait' &&
      g.worldEvents.commandEscort('resume') && rescue.stage === 'escort';
    const before = { ...rescue };
    move(rescue.x - 6, rescue.y, rescue.z);
    for (let i = 0; i < 64; i++) step(0.05);
    const followed = Math.hypot(rescue.x - before.x, rescue.z - before.z) > 2;
    const [x, y, z] = landmarkPoints(g.player.expedition.site(rescue.camp)).arrival;
    move(x + 0.5, y, z + 0.5);
    Object.assign(rescue, { x: x + 0.5, y, z: z + 0.5, next: null });
    step();
    const returned = !g.worldEvents.active.rescue && g.inventory.countOf('bread') === 3;
    g.frontierSky.at = skyAt;
    return { rain, fog, mapped, shelter, collection, migrantWalked, tooLoud, observes, rejected, escort, commands, followed, returned, camp: rescue.camp };
  });
  for (const [name, ok] of Object.entries(outcomes)) if (name !== 'camp') assert.equal(ok, true, name);
  await page.evaluate((id) => {
    const { g, station, ItemStack } = window.release;
    const depot = g.fieldwork.depot(g.player.expedition.site(id));
    if (depot) g.world.setTileEntity(depot.x, depot.y, depot.z, [new ItemStack('bread', 8), new ItemStack('torch', 18)]);
    g.inventory.add('wheat', 5);
    station(id);
  }, outcomes.camp);
  assert.match(await page.locator('#fieldwork-actions').textContent(), /饲料/);
  await page.locator('#field-path-track').click();
  await page.locator('#field-path-survey').click();
  assert.ok(await page.evaluate(() => {
    const { claimed } = window.release.g.fieldwork;
    return ['path:track:0', 'path:survey:0', 'path:farm:0'].every((key) => claimed.has(key));
  }));
  assert.equal(await page.evaluate((id) => {
    const { g, ItemStack } = window.release;
    const inventory = g.inventory.serialize();
    g.inventory.slots.fill(null);
    g.inventory.slots = g.inventory.slots.map(() => new ItemStack('cobblestone', 64));
    g.inventory.slots[0] = new ItemStack('wheat', 6);
    const rejected = !g.worldEvents.exchange(g.player.expedition.site(id)) && g.inventory.countOf('wheat') === 6;
    g.inventory.deserialize(inventory);
    return rejected;
  }, outcomes.camp), true);
  await page.locator('#field-rescue-trade').click();
  assert.equal(await page.locator('#field-rescue-trade').isDisabled(), true);
  await closeAtlas(page);
  await page.evaluate(() => window.release.g.save());
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  await fixtures(page);
  await page.evaluate((id) => window.release.station(id), outcomes.camp);
  assert.equal(await page.locator('#field-rescue-trade').isDisabled(), true);
  await page.evaluate((id) => {
    const { g, ItemStack } = window.release;
    const depot = g.fieldwork.depot(g.player.expedition.site(id));
    if (depot) g.world.setTileEntity(depot.x, depot.y, depot.z, [new ItemStack('torch', 18), new ItemStack('wheat', 14)]);
    g.daynight.time = 3.45;
    g.expeditionUI.render();
  }, outcomes.camp);
  assert.match(await page.locator('#fieldwork-actions').textContent(), /短缺口粮/);
  assert.equal(await page.locator('#field-rescue-trade').isEnabled(), true);
  await closeAtlas(page);
  console.log('✅ 天气与屋檐、雨后发现、迁徙潜行、夜间救助和跟随、动态交易与已结算读档');
}

async function realmsAndGear() {
  const inNether = await page.evaluate(() => {
    const { g, B, move, use, equip, mechanisms, channel, realmPos } = window.release;
    g.teleportDimension();
    const site = g.realmTrials.site();
    const [x, y, z] = realmPos(site, -3, 0, 0);
    move(x + 0.5, y, z + 0.5);
    g.realmTrials.tick(0.6);
    equip(null);
    const [first, second, cache] = mechanisms(site);
    use(cache.point);
    use(second.point);
    const initial = g.inventory.countOf('basalt_scale') === 0 && channel(site).every((p) => g.world.getBlock(...p) === B.lava);
    use(first.point);
    const cooled = channel(site).every((p) => g.world.getBlock(...p) === B.nether_brick);
    return { initial, cooled, guardians: g.mobs.filter((m) => m.trial === site.id).map((m) => m.type).sort(), id: site.id };
  });
  assert.equal(inNether.initial, true);
  assert.equal(inNether.cooled, true);
  assert.deepEqual(inNether.guardians, ['magma_cube', 'zombie_piglin']);
  await page.evaluate(() => window.release.g.save());
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  await fixtures(page);
  const realmResults = await page.evaluate(async () => {
    const { g, B, ItemStack, move, use, equip, mechanisms, realmPos, channel } = window.release;
    const site = g.realmTrials.site();
    const cooled = g.world.name === 'nether' && g.realmTrials.state[site.id].cooled && channel(site).every((p) => g.world.getBlock(...p) === B.nether_brick);
    const [, second, cache] = mechanisms(site);
    use(second.point); use(cache.point); use(cache.point);
    const netherLoot = g.inventory.countOf('basalt_scale') === 2;
    g.teleportDimension();
    const [a, b, c] = g.player.pos.toArray().map(Math.floor);
    g.world.setBlock(a, b, c, B.end_portal);
    g.teleportDimension();
    const end = g.realmTrials.site();
    const [x, y, z] = realmPos(end, -3, 0, 0);
    move(x + 0.5, y, z + 0.5);
    g.realmTrials.tick(0.65);
    const endGuards = g.mobs.filter((m) => m.trial === end.id).map((m) => m.type).sort().join('/');
    const [west, east, shelf] = mechanisms(end);
    use(shelf.point);
    const unaligned = g.world.name === 'end' && g.inventory.countOf('wing_silk') === 0 && channel(end).every((point) => g.world.getBlock(...point) === 0);
    const obstacle = realmPos(end, 0, 0, -3), receiver = realmPos(end, 2, 0, -1);
    g.world.setBlock(...obstacle, B.stone);
    use(west.point); use(east.point); use(east.point);
    const beamBlocked = !g.realmTrials.state[end.id].opened && !g.realmTrials.beams[1].visible;
    g.world.setBlock(...obstacle, 0);
    g.world.setBlock(...receiver, 0);
    g.realmTrials.tick(0.65);
    const lampMissing = !g.realmTrials.state[end.id].opened && g.realmTrials.beams[1].visible;
    g.world.setBlock(...receiver, B.glowstone);
    g.realmTrials.tick(0.65);
    const linked = channel(end).every((point) => g.world.getBlock(...point) === B.survey_lantern);
    use(shelf.point); use(shelf.point);
    g.teleportDimension();
    const { matchRecipe } = await import('/src/crafting.js');
    const grid = (keys) => [...keys, ...Array(4 - keys.length).fill(null)];
    const cloth = matchRecipe(grid(['basalt_scale', 'briar_fiber', 'leather_chestplate']), 2);
    const light = matchRecipe(grid(['wing_silk', 'torch', 'iron_ingot']), 2);
    const returned = g.world.name === 'overworld' && g.inventory.countOf('wing_silk') === 2;
    return { cooled, netherLoot, unaligned, beamBlocked, lampMissing, linked, endGuards, returned, cloth: cloth?.out, light: light?.out };
  });
  assert.deepEqual(realmResults, {
    cooled: true, netherLoot: true, unaligned: true, beamBlocked: true, lampMissing: true, linked: true, endGuards: 'cave_resonator/enderman', returned: true, cloth: 'frost_mantle', light: 'survey_lantern',
  });
  const gear = await page.evaluate(() => {
    const { g, B, ItemStack, move, equip, use } = window.release;
    const player = g.player;
    const x = 8, y = 120, z = 8;
    move(x + 0.5, y, z + 0.5);
    g.world.setBlock(x, y - 1, z, B.snow);
    g.frontierSky.kind = 'snow';
    const speed = () => {
      player.pos.set(x + 0.5, y, z + 0.5);
      player.vel.set(0, 0, 0);
      player.keys = { KeyW: true };
      player.onGround = true;
      player.update(0.05);
      return Math.abs(player.vel.z);
    };
    g.inventory.armor.fill(null);
    const bare = speed();
    equip('frost_mantle'); use();
    equip('trail_hood'); use();
    const lightFooted = speed() > bare * 1.4;
    player.damage(1, 'arrow');
    const wear = g.inventory.armor[1].durability === 1 && g.inventory.armor[0].durability === 1;
    g.inventory.armor = [new ItemStack('iron_helmet'), new ItemStack('iron_chestplate'), null, null];
    const armored = speed() < bare && player.getArmorMitigation() > 0.2;
    equip('iron_chestplate', 3); use();
    const counts = g.inventory.countOf('iron_chestplate') + g.inventory.armor[1].count;
    equip('survey_lantern');
    const lantern = player.fieldGear.lantern;
    player.keys = {};
    return { lightFooted, armored, wear, counts, lantern };
  });
  assert.deepEqual(gear, { lightFooted: true, armored: true, wear: true, counts: 4, lantern: true });
  console.log('✅ 下界冷却、途中读档及末地折光、两处怪物组合、资源带回和装备取舍');
}

async function slotsAndTouch() {
  const returnTitle = async () => {
    await page.keyboard.press('Escape');
    await page.locator('#btn-return-title').click();
    await page.locator('#world-slot').waitFor({ state: 'visible' });
  };
  await returnTitle();
  await page.locator('#world-slot').selectOption('world-2');
  await page.locator('#world-mode').selectOption('building');
  await page.locator('#btn-play').click();
  await page.waitForFunction(() => window.__game?.running);
  const safe = await page.evaluate(() => {
    const g = window.__game;
    g.inventory.add('gold_ingot', 7);
    g.player.damage(1000, 'void');
    return [g.mode, g.saveSlot, g.rules.hostileLimit, g.rules.resources, g.inventory.countOf('gold_ingot')];
  });
  assert.deepEqual(safe, ['building', 'world-2', 0, 2, 7]);
  await page.locator('#btn-respawn').click();
  await returnTitle();
  await page.locator('#world-slot').selectOption('world-3');
  await page.locator('#world-mode').selectOption('expedition');
  await page.locator('#btn-play').click();
  await page.waitForFunction(() => window.__game?.running);
  const pressure = await page.evaluate(() => {
    const g = window.__game;
    return [g.mode, g.rules.hostileLimit, g.rules.sprintCost, g.inventory.countOf('apple'), g.inventory.countOf('gold_ingot')];
  });
  assert.deepEqual(pressure, ['expedition', 11, 2.7, 1, 0]);
  await returnTitle();
  await page.locator('#world-slot').selectOption('world-2');
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  assert.deepEqual(await page.evaluate(() => [window.__game.mode, window.__game.inventory.countOf('gold_ingot')]), ['building', 7]);
  await returnTitle();
  await page.locator('#world-slot').selectOption('main');
  await page.locator('#btn-continue').click();
  await page.waitForFunction(() => window.__game?.running);
  assert.deepEqual(await page.evaluate(() => [window.__game.mode, window.__game.fieldwork.project.done]), ['survival', true]);

  const touch = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = collectPageErrors(touch);
  await openGame(touch, port, { seed: '12345' });
  await touch.locator('#touch-sneak').tap();
  await touch.waitForFunction(() => window.__game.player.sneaking);
  assert.equal(await touch.locator('#touch-sneak').getAttribute('aria-pressed'), 'true');
  await touch.locator('#expedition-toggle').tap();
  assert.equal(await touch.locator('#touch-sneak').getAttribute('aria-pressed'), 'false');
  await touch.locator('#field-route-river').tap();
  await touch.locator('#expedition-close').tap();
  assert.equal(await touch.locator('#expedition-panel').isVisible(), false);
  const cancel = await touch.evaluate(() => {
    const button = document.getElementById('touch-use');
    const g = window.__game;
    button.dispatchEvent(new Event('touchstart', { cancelable: true }));
    const held = g.mouseDown.right;
    button.dispatchEvent(new Event('touchcancel', { cancelable: true }));
    return [held, g.mouseDown.right, g.fieldwork.route, g.touch.active];
  });
  assert.deepEqual(cancel, [true, false, 'river', true]);
  assert.deepEqual(errors.get(), []);
  await touch.close();
  console.log('✅ 生存、建造、远行档各自读档，死亡规则生效，触屏潜行和触控取消通过');
}

async function frontierCompatibility() {
  const old = await browser.newPage();
  const errors = collectPageErrors(old);
  await openGame(old, port, { skipStart: true });
  const marker = await old.evaluate(async () => {
    const { FrontierGen } = await import('/src/world/frontier.js');
    const { Chunk } = await import('/src/world/chunk.js');
    const { B } = await import('/src/blocks.js');
    const seed = 56789;
    const gen = new FrontierGen(seed, 2);
    const { x, z } = gen.spawnNear(8, 8);
    const y = gen.heightAt(x, z) + 1;
    const pos = [x + 0.5, y, z + 0.5];
    const bx = x + 2;
    localStorage.setItem('myworld_save_v1', JSON.stringify({
      version: 2, worldVersion: 2, seed, time: 0.5,
      player: { pos, spawn: pos, dimension: 'overworld', health: 20, hunger: 20, yaw: 0, pitch: 0 },
      inventory: { slots: [{ k: 'diamond', c: 3, d: 0 }], selected: 0 },
      dimensions: { overworld: { chunks: { [`${bx >> 4},${z >> 4}`]: [Chunk.index(bx & 15, y, z & 15), B.glass] } } },
    }));
    return [bx, y, z];
  });
  await old.reload({ waitUntil: 'networkidle' });
  await old.locator('#btn-continue').click();
  await old.waitForFunction(() => window.__game?.running);
  const restored = await old.evaluate(async (point) => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { loadRaw } = await import('/src/storage.js');
    await g.save();
    const home = g.player.expedition.site('0,0');
    return [g.mode, g.inventory.countOf('diamond'), g.world.getBlock(...point) === B.glass, home.layout === undefined, (await loadRaw()).worldVersion];
  }, marker);
  assert.deepEqual(restored, ['survival', 3, true, true, 2]);
  assert.deepEqual(errors.get(), []);
  await old.close();
  console.log('✅ v2 旧扩展地形的单档原位恢复，地貌、库存和方块改动随再次保存保留');
}

try {
  await openGame(page, port, { seed: '12345' });
  await fixtures(page);
  await ecologyAndCamp();
  await campAndRoad();
  await ruinsAndWater();
  await eventsAndWeather();
  await realmsAndGear();
  await slotsAndTouch();
  await frontierCompatibility();
  assert.deepEqual(errors.get(), []);
} catch (error) {
  fail++;
  errors.print();
  console.error(error);
} finally {
  await shutdown({ server, browser, fail });
}
