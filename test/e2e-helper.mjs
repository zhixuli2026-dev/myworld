// E2E 测试通用 harness：启动 dev server、打开浏览器、进入游戏、断言、截图、清理
import { spawn } from 'child_process';
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export function makeAssert() {
  let pass = 0, fail = 0;
  const ok = (cond, msg) => cond ? pass++ : (fail++, console.log('❌', msg));
  const summary = () => {
    console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} 通过, ${fail} 失败`);
    return fail;
  };
  const incFail = () => fail++;
  return { ok, summary, incFail };
}

export async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export async function startDevServer(port = 0) {
  if (!port) port = process.env.TEST_PORT ? +process.env.TEST_PORT : await getFreePort();
  const server = spawn(`npx vite --port ${port} --strictPort`, {
    cwd: process.cwd(),
    shell: true,
    detached: true,
  });

  const start = Date.now();
  while (Date.now() - start < 30000) {
    await new Promise((r) => setTimeout(r, 200));
    try {
      const status = await new Promise((resolve, reject) => {
        const req = http.get(`http://localhost:${port}/`, (res) => resolve(res.statusCode));
        req.on('error', reject);
        req.setTimeout(1000, () => { req.destroy(); reject(new Error('timeout')); });
      });
      if (status >= 200 && status < 400) return { server, port };
    } catch {}
  }
  throw new Error(`Vite dev server did not start on port ${port} within 30s`);
}

function parseViewport() {
  if (process.env.TEST_VIEWPORT) {
    const [w, h] = process.env.TEST_VIEWPORT.split('x').map(Number);
    if (w && h) return { width: w, height: h };
  }
  const w = process.env.TEST_VIEWPORT_WIDTH ? +process.env.TEST_VIEWPORT_WIDTH : 1280;
  const h = process.env.TEST_VIEWPORT_HEIGHT ? +process.env.TEST_VIEWPORT_HEIGHT : 720;
  return { width: w, height: h };
}

export async function launchBrowser() {
  const defaultEdge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const executablePath = process.env.TEST_BROWSER_PATH || defaultEdge;
  if (!fs.existsSync(executablePath)) {
    throw new Error(
      `Browser executable not found: ${executablePath}\n` +
      `Set TEST_BROWSER_PATH to your Chromium/Edge binary, or install Playwright browsers with "npx playwright install chromium".`
    );
  }
  const headless = process.env.TEST_HEADLESS !== 'false';
  const browser = await chromium.launch({ executablePath, headless });
  const viewport = parseViewport();
  const page = await browser.newPage({ viewport });
  return { browser, page };
}

export async function openGame(page, port, opts = {}) {
  const url = `http://localhost:${port}/${opts.seed ? '?seed=' + encodeURIComponent(opts.seed) : ''}`;
  await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 });

  if (opts.clearStorage) {
    await page.evaluate(async () => {
      localStorage.clear();
      await new Promise((res) => {
        const r = indexedDB.deleteDatabase('myworld');
        r.onsuccess = () => res();
        r.onerror = () => res();
        r.onblocked = () => res();
      });
    });
  }

  if (opts.localStorage) {
    await page.evaluate((data) => {
      for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
    }, opts.localStorage);
    await page.reload({ waitUntil: 'networkidle' });
  }

  if (opts.userAgent) await page.setExtraHTTPHeaders({}); // 无实际作用；若需 UA 应在 newPage 时设置

  if (opts.skipStart) return;

  await page.waitForFunction(() => {
    const button = document.getElementById('btn-play');
    return !!window.__game && button && !button.disabled;
  }, null, { timeout: opts.readyTimeout || 15000 });
  await page.evaluate((id) => document.getElementById(id)?.click(), 'btn-play');

  const maxWait = opts.readyTimeout || 15000;
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    const ready = await page.evaluate(() => {
      const g = window.__game;
      return !!(g?.running && g?.world);
    });
    if (ready) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Game did not become ready after clicking play');
}

export function collectPageErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => {
    if (!e.message.includes('Pointer Lock') && !e.message.includes('user gesture')) {
      errors.push(e.message);
    }
  });
  return {
    get: () => errors,
    print: () => errors.forEach((e) => console.log('页面错误:', e.slice(0, 200))),
  };
}

export async function screenshot(page, name) {
  const dir = path.join(process.cwd(), 'test', 'screenshots');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}-${Date.now()}.png`);
  await page.screenshot({ path: file });
  return file;
}

export async function shutdown({ server, browser, fail = 0 } = {}) {
  if (browser) {
    try { await browser.close(); } catch {}
  }
  if (server) {
    try {
      if (process.platform === 'win32') {
        await execAsync(`taskkill /T /F /PID ${server.pid}`).catch(() => {});
      } else {
        process.kill(-server.pid, 'SIGKILL');
      }
    } catch {}
  }
  process.exit(fail > 0 ? 1 : 0);
}
