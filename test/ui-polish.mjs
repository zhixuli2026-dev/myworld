// UI/UX polish 回归测试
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
  return screenshot(page, `ui-polish-${name}`);
}

async function waitReady(maxWait = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    const ready = await page.evaluate(() => {
      const g = window.__game;
      return !!(g?.running && g?.world);
    });
    if (ready) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Game did not become ready');
}

try {
  await openGame(page, port, { clearStorage: true });

  // 1. 快捷栏数字与选中高亮
  const hotbar = await page.evaluate(() => {
    const g = window.__game;
    g.inventory.selected = 3;
    g.ui.updateHotbar();
    const slots = Array.from(document.querySelectorAll('#hotbar .slot'));
    return {
      numbers: slots.map((s) => s.querySelector('.slot-number')?.textContent),
      selectedIndex: slots.findIndex((s) => s.classList.contains('selected')),
    };
  });
  ok(hotbar.numbers.join(',') === '1,2,3,4,5,6,7,8,9', `快捷栏数字标签为 1-9 (${hotbar.numbers.join(',')})`);
  ok(hotbar.selectedIndex === 3, `选中第 4 个槽位高亮 (${hotbar.selectedIndex})`);

  // 2. 快捷栏 tooltip
  const tooltip = await page.evaluate(async () => {
    const g = window.__game;
    g.inventory.slots[0] = new window.__ItemStack('dirt', 1);
    g.ui.updateHotbar();
    return { itemName: g.ui.game.inventory.slots[0]?.key };
  });
  ok(tooltip.itemName === 'dirt', '快捷栏第 1 格放入 dirt');
  await page.evaluate(() => {
    const el = document.querySelector('#hotbar .slot:nth-child(1)');
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: x, clientY: y }));
    el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
  });
  await page.waitForTimeout(150);
  const tip = await page.evaluate(() => {
    const el = document.getElementById('item-tooltip');
    return { display: el.style.display, name: el.querySelector('.name')?.textContent };
  });
  ok(tip.display === 'block', 'tooltip 已显示');
  ok(tip.name && tip.name.includes('泥土'), `tooltip 显示泥土 (${tip.name})`);

  // 3. Tooltip viewport clamp
  await page.setViewportSize({ width: 400, height: 300 });
  await page.evaluate(() => {
    const g = window.__game;
    g.inventory.slots[0] = null;
    g.inventory.slots[8] = new window.__ItemStack('dirt', 1);
    g.ui.updateHotbar();
  });
  await page.evaluate(() => {
    const el = document.querySelector('#hotbar .slot:nth-child(9)');
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: x, clientY: y }));
    el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
  });
  await page.waitForTimeout(100);
  const clamp = await page.evaluate(() => {
    const r = document.getElementById('item-tooltip').getBoundingClientRect();
    return { right: r.right, width: r.width, innerWidth: window.innerWidth };
  });
  ok(clamp.right <= clamp.innerWidth + 1, `tooltip 未超出右边界 (${clamp.right} <= ${clamp.innerWidth})`);
  await page.setViewportSize({ width: 1280, height: 720 });

  // 4. 设置重置
  await page.evaluate(() => window.__game.ui.openSettings());
  await page.evaluate(() => {
    document.getElementById('set-master-volume').value = '0.25';
    document.getElementById('set-fov').value = '85';
    document.getElementById('set-master-volume').dispatchEvent(new Event('input'));
    document.getElementById('set-fov').dispatchEvent(new Event('input'));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.evaluate(() => document.getElementById('btn-settings-reset').click());
  await page.waitForTimeout(200);
  const reset = await page.evaluate(() => ({
    masterVolume: document.getElementById('set-master-volume').value,
    fov: document.getElementById('set-fov').value,
    volLabel: document.getElementById('val-master-volume').textContent,
    fovLabel: document.getElementById('val-fov').textContent,
  }));
  ok(reset.masterVolume === '1', `重置后主音量为 1 (${reset.masterVolume})`);
  ok(reset.fov === '70', `重置后 FOV 为 70 (${reset.fov})`);
  ok(reset.volLabel === '100%', `重置后音量标签为 100% (${reset.volLabel})`);
  ok(reset.fovLabel === '70', `重置后 FOV 标签为 70 (${reset.fovLabel})`);
  await page.evaluate(() => window.__game.ui.close());

  // 5. 死亡画面统计 + 暂停
  const death = await page.evaluate(async () => {
    const g = window.__game;
    const { Mob } = await import('/src/entities.js');
    g.mobs.forEach((m) => g.scene.remove(m.group));
    g.mobs.length = 0;
    const x = Math.floor(g.player.pos.x) + 2;
    const z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;
    const zombie = new Mob(g.world, 'zombie', x + 0.5, y, z + 0.5);
    g.mobs.push(zombie);
    g.scene.add(zombie.group);
    zombie.hp = 1;
    zombie.damage(5, g.player.pos);
    for (const mob of g.mobs) {
      if (mob.dead) {
        g.scene.remove(mob.group);
        g.stats.record('mobKills');
      }
    }
    g.player.damage(1000, 'test');
    return {
      screenVisible: document.getElementById('death-screen').style.display,
      paused: g.paused,
      statsText: document.getElementById('death-stats')?.textContent || '',
    };
  });
  ok(death.screenVisible === 'flex', '死亡画面已显示');
  ok(death.paused === true, '死亡后游戏已暂停');
  ok(/\d+/.test(death.statsText), `死亡统计包含数字 (${death.statsText})`);

  // 6. 移动端背包按钮
  const mobileInv = await page.evaluate(() => {
    const g = window.__game;
    g.touch.enabledMode = 'on';
    g.touch.show();
    const btn = document.getElementById('touch-inventory');
    btn.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true }));
    return {
      inventoryVisible: document.getElementById('inventory-panel').style.display,
      openName: g.ui.openPanelName,
    };
  });
  ok(mobileInv.inventoryVisible === 'block', '点击触控背包按钮后背包面板显示');
  ok(mobileInv.openName === 'inventory', `打开面板为 inventory (${mobileInv.openName})`);
  await page.evaluate(() => window.__game.ui.close());

  // 7. 成就图标无 emoji
  await page.evaluate(() => window.__game.ui.openAchievements());
  const ach = await page.evaluate(() => {
    const icons = Array.from(document.querySelectorAll('.ach-icon'));
    return {
      svgCount: icons.filter((el) => el.innerHTML.includes('<svg')).length,
      emojiCount: icons.filter((el) => /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u.test(el.textContent)).length,
    };
  });
  ok(ach.svgCount > 0, `成就面板包含 SVG 图标 (${ach.svgCount})`);
  ok(ach.emojiCount === 0, `成就图标无 emoji (${ach.emojiCount})`);
  await page.evaluate(() => window.__game.ui.close());

  // 8. Toast 可访问性
  const toast = await page.evaluate(() => {
    const el = document.getElementById('toast');
    return {
      role: el.getAttribute('role'),
      live: el.getAttribute('aria-live'),
    };
  });
  ok(toast.role === 'status', `toast 有 role=status`);
  ok(toast.live === 'polite', `toast 有 aria-live=polite`);

  // 9. 暂停提示可点击
  const pause = await page.evaluate(async () => {
    const g = window.__game;
    g.ui.close();
    if (g.player.dead) {
      document.getElementById('death-screen').style.display = 'none';
      g.player.respawn();
      g.paused = false;
      g.player.dead = false;
    }
    g.touch.enabledMode = 'off';
    g.locked = true;
    g.player.keys.KeyW = true;
    g.mouseDown.right = true;
    document.dispatchEvent(new Event('pointerlockchange'));
    const time = g.daynight.time;
    await new Promise((r) => setTimeout(r, 200));
    const hintVisible = document.getElementById('pause-hint').style.display;
    const frozen = g.daynight.time === time && !g.player.keys.KeyW && !g.mouseDown.right;
    let requested = false;
    g.renderer.domElement.requestPointerLock = () => { requested = true; g.locked = true; };
    document.getElementById('pause-hint').click();
    await new Promise((r) => setTimeout(r, 200));
    return { hintVisible, requested, frozen };
  });
  ok(pause.hintVisible === 'block', `暂停提示已显示 (${pause.hintVisible})`);
  ok(pause.requested, '点击暂停提示后请求了 pointer lock');
  ok(pause.frozen, '失去鼠标锁定后暂停世界并清除按住的按键');

  const chest = await page.evaluate(async () => {
    const g = window.__game;
    const { B } = await import('/src/blocks.js');
    const { ItemStack } = await import('/src/inventory.js');
    const x = Math.floor(g.player.pos.x) + 2, z = Math.floor(g.player.pos.z);
    const y = g.world.surfaceY(x, z) + 1;
    g.world.setBlock(x, y, z, B.chest);
    g.world.setTileEntity(x, y, z, [new ItemStack('diamond', 2), new ItemStack('iron_axe', 1, 7)]);
    g.inventory.slots.fill(null);
    g.inventory.selected = 0;
    g.inventory.slots[0] = new ItemStack('apple', 1);
    g.player.hunger = 10;
    g.placeCooldown = 0;
    g.useOnce({ x, y, z, id: B.chest });
    return g.ui.openPanelName === 'chest' && g.player.hunger === 10 && g.inventory.countOf('apple') === 1;
  });
  ok(chest, '手持食物且饥饿时，右键箱子优先打开箱子');
  if (chest) {
    const firstSlot = page.locator('#chest-slots .ui-slot').first();
    await firstSlot.focus();
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+Enter');
    const transferred = await page.evaluate(() => {
      const g = window.__game;
      return g.inventory.countOf('diamond') === 2 && g.inventory.slots.some((s) => s?.key === 'iron_axe' && s.durability === 7) &&
        document.activeElement === document.querySelectorAll('#chest-slots .ui-slot')[1];
    });
    ok(transferred, '键盘在箱子内换格并快速转移，焦点、数量与耐久正确');
    await page.locator('#chest-transfer').click();
    await page.locator('#chest-inv-hotbar .ui-slot').first().click();
    ok(await page.evaluate(() => window.__game.ui.chestSlots.some((s) => s?.key === 'apple')), '开启快速转移后可直接点按物品存入箱子');
    ok(!(await page.locator('#item-tooltip').isVisible()), '转移后旧物品悬浮提示关闭');
  }

  await shot('done');
} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  errors.print();
  await shutdown({ server, browser, fail: failCount });
}
