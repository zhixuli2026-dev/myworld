// 移动端适配与传播能力测试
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
const { browser } = await launchBrowser();
const { ok, summary, incFail } = makeAssert();
let desktopErrors, mobileErrors;

try {
  // ============================================================
  // 桌面端：传播功能
  // ============================================================
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  desktopErrors = collectPageErrors(desktop);

  await desktop.goto(`http://localhost:${port}`, { waitUntil: 'networkidle', timeout: 20000 });

  // manifest 与主题色
  const manifestHref = await desktop.$eval('link[rel="manifest"]', (el) => el.href).catch(() => null);
  ok(!!manifestHref, `存在 manifest 链接 (${manifestHref})`);
  const themeColor = await desktop.$eval('meta[name="theme-color"]', (el) => el.content).catch(() => null);
  ok(!!themeColor, `存在 theme-color (${themeColor})`);

  // 标题画面种子初始为 '-'
  const titleSeed = await desktop.evaluate(() => document.getElementById('seed-value')?.textContent);
  ok(titleSeed === '-', `标题画面种子初始为 '-' (${titleSeed})`);

  // 进入游戏后种子显示为数字
  await desktop.locator('#btn-play').click();
  await desktop.waitForTimeout(4500);
  const seedAfterStart = await desktop.evaluate(() => document.getElementById('seed-value')?.textContent);
  ok(/^\d+$/.test(seedAfterStart), `游戏开始后种子为数字 (${seedAfterStart})`);

  // 复制种子
  const copied = await desktop.evaluate(async () => await window.__game.copySeed());
  ok(copied === seedAfterStart, `复制种子返回当前种子 (${copied})`);

  // 每日挑战种子
  const daily = await desktop.evaluate(() => window.__game.getDailySeed());
  ok(typeof daily === 'number' && daily > 20260000, `每日挑战为数字 (${daily})`);

  // 截图到剪贴板（headless 走下载 fallback，返回 truthy）
  const shot = await desktop.evaluate(async () => await window.__game.screenshotToClipboard());
  ok(!!shot, `截图功能不报错 (${shot})`);

  // 桌面端不显示触控层
  const touchDisplayDesktop = await desktop.evaluate(() => getComputedStyle(document.getElementById('touch-layer')).display);
  ok(touchDisplayDesktop === 'none', `桌面端触控层隐藏 (${touchDisplayDesktop})`);

  await desktop.close();

  // ============================================================
  // 移动端：触控层与输入映射
  // ============================================================
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  });
  mobileErrors = collectPageErrors(mobile);

  // 强制开启触控模式，避免 headless 检测不到触控设备
  await openGame(mobile, port, {
    localStorage: { myworld_settings: JSON.stringify({ touchEnabled: 'on' }) },
  });

  // service worker 已注册
  const swReady = await mobile.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return !!reg.active;
  });
  ok(swReady, 'service worker 已激活');

  // 触控层可见
  const touchDisplayMobile = await mobile.evaluate(() => getComputedStyle(document.getElementById('touch-layer')).display);
  ok(touchDisplayMobile === 'block', `移动端触控层显示 (${touchDisplayMobile})`);

  // 摇杆映射：上推 -> W
  const joystickForward = await mobile.evaluate(() => {
    const t = window.__game.touch;
    const p = window.__game.player;
    t.joystickVector = { x: 0, y: -1 };
    t.applyMovement();
    return { w: p.keys['KeyW'], s: p.keys['KeyS'], a: p.keys['KeyA'], d: p.keys['KeyD'] };
  });
  ok(joystickForward.w && !joystickForward.s && !joystickForward.a && !joystickForward.d, '摇杆上推映射为前进');

  // 摇杆映射：右推 -> D
  const joystickRight = await mobile.evaluate(() => {
    const t = window.__game.touch;
    const p = window.__game.player;
    t.joystickVector = { x: 1, y: 0 };
    t.applyMovement();
    return { w: p.keys['KeyW'], s: p.keys['KeyS'], a: p.keys['KeyA'], d: p.keys['KeyD'] };
  });
  ok(!joystickRight.w && !joystickRight.s && !joystickRight.a && joystickRight.d, '摇杆右推映射为右移');

  // 摇杆归零 -> 清除方向键
  const joystickClear = await mobile.evaluate(() => {
    const t = window.__game.touch;
    t.clearMovement();
    const p = window.__game.player;
    return { w: p.keys['KeyW'], s: p.keys['KeyS'], a: p.keys['KeyA'], d: p.keys['KeyD'] };
  });
  ok(!joystickClear.w && !joystickClear.s && !joystickClear.a && !joystickClear.d, '摇杆归零清除方向键');

  // 视角拖拽：右移手指应改变 yaw
  const look = await mobile.evaluate(() => {
    const t = window.__game.touch;
    const p = window.__game.player;
    t.lookTouch = 1;
    t.lastLook = { x: 100, y: 100 };
    const before = p.yaw;
    t.onLookMove({ changedTouches: [{ identifier: 1, clientX: 130, clientY: 100 }], preventDefault() {}, stopPropagation() {} });
    return { before, after: p.yaw };
  });
  ok(look.before !== look.after, '视角拖拽改变 yaw');

  // 快捷栏切换
  const hotbarShift = await mobile.evaluate(() => {
    const g = window.__game;
    g.inventory.selected = 0;
    g.touch.shiftHotbar(1);
    return g.inventory.selected;
  });
  ok(hotbarShift === 1, '快捷栏下一格 (selected=1)');

  // 面板打开时触控层隐藏
  const panelHidesTouch = await mobile.evaluate(() => {
    const g = window.__game;
    g.ui.open('inventory');
    return getComputedStyle(document.getElementById('touch-layer')).display;
  });
  ok(panelHidesTouch === 'none', '打开背包时触控层隐藏');
  await mobile.setViewportSize({ width: 320, height: 720 });
  const oneRow = await mobile.locator('#inv-hotbar .ui-slot').evaluateAll((slots) =>
    slots.length === 9 && slots.every((slot) => slot.offsetTop === slots[0].offsetTop));
  ok(oneRow, '320 像素宽的小屏仍能在一行显示九个快捷格');
  await mobile.setViewportSize({ width: 390, height: 844 });

  // 关闭面板后触控层恢复
  await mobile.evaluate(() => window.__game.ui.close());
  const panelShowsTouch = await mobile.evaluate(() => getComputedStyle(document.getElementById('touch-layer')).display);
  ok(panelShowsTouch === 'block', '关闭背包后触控层恢复');

  const canceled = await mobile.evaluate(() => {
    const g = window.__game;
    g.player.keys.Space = true;
    g.mouseDown.left = true;
    document.getElementById('touch-jump').dispatchEvent(new Event('touchcancel', { cancelable: true }));
    document.getElementById('touch-attack').dispatchEvent(new Event('touchcancel', { cancelable: true }));
    return !g.player.keys.Space && !g.mouseDown.left;
  });
  ok(canceled, '系统中断触摸后不再持续跳跃或挖掘');

  // 小屏下设置面板宽度不超过视口
  const settingsWidth = await mobile.evaluate(() => {
    const g = window.__game;
    g.ui.openSettings();
    return document.getElementById('settings-panel').getBoundingClientRect().width;
  });
  ok(settingsWidth <= 390, `移动端设置面板宽度适配 (${settingsWidth})`);

  const fullRatio = await mobile.evaluate(() => window.__game.renderer.getPixelRatio());
  await mobile.locator('#set-render-scale').selectOption('0.6');
  const lowerRatio = await mobile.evaluate(() => window.__game.renderer.getPixelRatio());
  ok(Math.abs(lowerRatio - fullRatio * 0.6) < 1e-8, '渲染精度设置即时应用');

  await mobile.close();

} catch (e) {
  console.error('测试异常:', e.message);
  incFail();
} finally {
  const failCount = summary();
  desktopErrors.print();
  mobileErrors.print();
  await shutdown({ server, browser, fail: failCount });
}
