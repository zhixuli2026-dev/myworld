// UI 系统：HUD、背包、工作台、熔炉界面
import { getIconCanvas } from './textures.js';
import { getDef, B } from './blocks.js';
import { ItemStack } from './inventory.js';
import { matchRecipe, SMELT } from './crafting.js';
import { ingredientsOf, fitsGrid, canCraft, fillGrid, getAllRecipes } from './recipebook.js';
import { ACHIEVEMENTS } from './achievements.js';
import { BREW_FUEL, BREW_FUEL_TIME, BREW_TIME, getBrewOutput } from './brewing.js';
import { createStation } from './workstations.js';

const $ = (id) => document.getElementById(id);
const FURNACE_SLOTS = [['furnace-input', 'input'], ['furnace-fuel', 'fuel'], ['furnace-output', 'output']];
const ARMOR_TYPES = ['helmet', 'chestplate', 'leggings', 'boots'];

export function formatTime(seconds) {
  const s = Math.floor(seconds || 0);
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return m + 'm' + rem + 's';
  const h = Math.floor(m / 60);
  return h + 'h' + (m % 60) + 'm';
}

export class UI {
  constructor(game) {
    this.game = game;
    this.cursor = null; // 鼠标上的 ItemStack
    this.craft2x2 = new Array(4).fill(null);
    this.craft3x3 = new Array(9).fill(null);
    this.furnace = createStation('furnace');
    this.defaultFurnace = this.furnace;
    this.chestSlots = new Array(27).fill(null); // 当前打开的箱子内容
    this.chestPos = null; // {x,y,z}
    this.enchant = createStation('enchanting');
    this.brew = createStation('brewing');
    this.defaultBrewer = this.brew;
    this.openPanelName = null;
    this.recipeBookOpen = false;
    this.recipeBookStation = null; // 'inventory' | 'crafting'
    this._furnaceRenderNext = 0;
    this.slotVisuals = new WeakMap();

    // 配方书按钮
    $('btn-recipe-inv').onclick = () => this.openRecipeBook('inventory');
    $('btn-recipe-craft').onclick = () => this.openRecipeBook('crafting');
    $('btn-recipe-close').onclick = () => this.closeRecipeBook();
    $('chest-transfer').onclick = () => {
      this.fastChestTransfer = !this.fastChestTransfer;
      $('chest-transfer').setAttribute('aria-pressed', String(this.fastChestTransfer));
    };

    // 面板关闭按钮（移动端/鼠标通用）
    for (const name of ['inv', 'craft', 'furnace', 'chest', 'enchant', 'brew', 'settings', 'achievements', 'stats']) {
      const button = $('btn-' + name + '-close');
      button.onclick = () => this.game.dismissPanel();
      if (button.tagName !== 'BUTTON') {
        button.tabIndex = 0;
        button.setAttribute('role', 'button');
        button.onkeydown = (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          button.click();
        };
      }
    }

    // 附魔按钮
    $('btn-enchant-do').onclick = () => this.doEnchant();
    // 设置面板按钮
    $('btn-fullscreen').onclick = () => this.toggleFullscreen();

    // 成就面板按钮
    $('btn-achievements-title').onclick = () => this.openAchievements();
    $('btn-achievements-settings').onclick = () => this.openAchievements();
    $('btn-achievements-copy-seed').onclick = () => { this.game.copySeed?.(); };
    $('btn-achievements-screenshot').onclick = () => { this.game.screenshotToClipboard?.(); };

    // 统计面板按钮
    $('btn-stats-title').onclick = () => this.openStats();
    $('btn-stats-settings').onclick = () => this.openStats();

    // 心/饥饿图标
    this.buildBars();
    this.buildHotbar();

    document.addEventListener('mousemove', (e) => {
      if (!this.cursor || !this.hasOpenPanel()) return;
      const el = $('cursor-item');
      el.style.left = e.clientX - 18 + 'px';
      el.style.top = e.clientY - 18 + 'px';
    });

    // UI 交互统一音效
    document.addEventListener('mousedown', (e) => {
      if (e.target.closest('.mc-btn, .recipe-btn, .ui-slot, .slot')) {
        this.game.audio?.click();
      }
    });

    // 设置重置
    $('btn-settings-reset').onclick = () => {
      if (!confirm('确定要恢复默认设置吗？')) return;
      this.game.settings.reset();
      this.renderSettings();
      this.toast('设置已恢复默认');
    };
  }

  // ---------- 图标 ----------
  slotContent(el, stack) {
    const fingerprint = stack ? `${stack.key}:${stack.count}:${stack.durability}` : '';
    if (this.slotVisuals.get(el) === fingerprint) return;
    this.slotVisuals.set(el, fingerprint);
    el.querySelectorAll('.slot-content').forEach((c) => c.remove());
    if (el.classList.contains('ui-slot')) {
      el.setAttribute('aria-label', stack ? `${stack.def?.cn ?? stack.key}，${stack.count} 个` : '空物品格');
    }
    if (!stack) return;
    const def = getDef(stack.key);
    if (!def) return;
    const iconName = def.icon || (def.tex ? (typeof def.tex === 'string' ? def.tex : def.tex.top) : stack.key);
    // 方块用侧面纹理当图标更直观
    const blockIcon = def.tex ? (typeof def.tex === 'string' ? def.tex : def.tex.side) : iconName;
    const src = getIconCanvas(def.isItem ? iconName : blockIcon);
    const c = document.createElement('canvas');
    c.className = 'slot-content';
    c.width = 16; c.height = 16;
    c.getContext('2d').drawImage(src, 0, 0);
    el.appendChild(c);
    if (stack.count > 1) {
      const s = document.createElement('span');
      s.className = 'count slot-content';
      s.textContent = stack.count;
      el.appendChild(s);
    }
    if (def.durability) {
      const d = document.createElement('div');
      d.className = 'durability slot-content';
      const inner = document.createElement('div');
      const pct = 1 - stack.durability / def.durability;
      inner.style.width = pct * 100 + '%';
      inner.style.background = pct > 0.5 ? '#0f0' : pct > 0.25 ? '#ff0' : '#f00';
      d.appendChild(inner);
      el.appendChild(d);
    }
  }

  // ---------- 血条/饥饿 ----------
  buildBars() {
    const mk = (parent, full, half, empty) => {
      parent.innerHTML = '';
      const icons = [];
      for (let i = 0; i < 10; i++) {
        const el = document.createElement('canvas');
        el.width = 9; el.height = 9;
        el.style.width = '18px'; el.style.height = '18px';
        el.style.imageRendering = 'pixelated';
        parent.appendChild(el);
        icons.push({ el, full, half, empty });
      }
      return icons;
    };
    this.healthIcons = mk($('health-bar'), '#e02020', '#901010', '#301010');
    this.hungerIcons = mk($('hunger-bar'), '#b07030', '#604018', '#281808');
  }

  drawBarIcon(icon, value, idx) {
    // value 0-20，每个图标2点
    const ctx = icon.el.getContext('2d');
    ctx.clearRect(0, 0, 9, 9);
    const v = value - idx * 2;
    const draw = (color, w) => {
      ctx.fillStyle = color;
      ctx.fillRect(2, 1, 5, 3);
      ctx.fillRect(1, 2, 7, 3);
      ctx.fillRect(2, 5, 5, 2);
      ctx.fillRect(3, 7, 3, 1);
    };
    ctx.globalAlpha = 1;
    draw(icon.empty, 7);
    if (v >= 2) draw(icon.full, 7);
    else if (v === 1) {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, 4.5, 9); ctx.clip();
      draw(icon.full, 7);
      ctx.restore();
    }
  }

  updateBars(health, hunger) {
    this.healthIcons.forEach((ic, i) => this.drawBarIcon(ic, health, i));
    this.hungerIcons.forEach((ic, i) => this.drawBarIcon(ic, hunger, i));
  }

  // ---------- 快捷栏 ----------
  buildHotbar() {
    const bar = $('hotbar');
    bar.innerHTML = '';
    this.hotbarEls = [];
    for (let i = 0; i < 9; i++) {
      const el = document.createElement('div');
      el.className = 'slot';
      const num = document.createElement('span');
      num.className = 'slot-number';
      num.textContent = i + 1;
      el.appendChild(num);
      bar.appendChild(el);
      this.hotbarEls.push(el);
      el.onmouseenter = () => this.showTooltip(this.game.inventory?.slots[i]?.key);
      el.onmousemove = (e) => this.moveTooltip(e.clientX, e.clientY);
      el.onmouseleave = () => this.hideTooltip();
    }
  }

  updateHotbar() {
    const inv = this.game.inventory;
    for (let i = 0; i < 9; i++) {
      this.hotbarEls[i].classList.toggle('selected', i === inv.selected);
      this.slotContent(this.hotbarEls[i], inv.slots[i]);
    }
  }

  // ---------- 面板 ----------
  hasOpenPanel() { return !!this.openPanelName || this.recipeBookOpen; }

  open(name) {
    this.close();
    this.openPanelName = name;
    this._furnaceRenderNext = 0;
    $(name + '-panel').style.display = 'block';
    this.renderPanels();
    this.pauseForPanel();
  }

  pauseForPanel() {
    this.game.resetHeldInputs();
    this.game.updateInteractionHint(null);
    this.game.touch.hide();
    this.game.updatePauseHint();
    this.game.releasePointerForPanel();
    if (this.game.running) this.game.paused = true;
  }

  openStation(kind, { x, y, z }) {
    const state = this.game.world.getStation(kind, x, y, z);
    if (kind === 'furnace') this.furnace = state;
    if (kind === 'brewing') this.brew = state;
    if (kind === 'enchanting') this.enchant = state;
    this.open(kind);
  }

  syncOpenChest() {
    if (!this.chestPos) return;
    const { x, y, z } = this.chestPos;
    if ([B.chest, B.camp_larder].includes(this.game.world.getBlock(x, y, z))) {
      this.game.world.setTileEntity(x, y, z, this.chestSlots.map((s) => s?.clone() ?? null));
    }
  }

  floatingStacks() {
    return [this.cursor, ...this.craft2x2, ...this.craft3x3].filter(Boolean);
  }

  close() {
    // 保存箱子内容（如果打开过箱子）
    if (this.openPanelName === 'chest' && this.chestPos) {
      this.syncOpenChest();
      this.chestPos = null;
      this.chestSlots = new Array(27).fill(null);
    }
    for (const p of document.querySelectorAll('.panel')) p.style.display = 'none';
    this.closeRecipeBook();
    if (this.openPanelName) {
      if (this.game.inventory) {
        for (const stack of this.floatingStacks()) this.game.returnToInventory(stack);
        this.cursor = null;
        this.craft2x2.fill(null);
        this.craft3x3.fill(null);
        this.updateHotbar();
      }
    }
    this.openPanelName = null;
    this.updateCursor();
    this._furnaceRenderNext = 0;
    if (!this.hasOpenPanel() && this.game.running) {
      this.game.paused = false;
      this.game.touch?.show();
    }
  }

  openSettings() {
    this.close();
    this.openPanelName = 'settings';
    $('settings-panel').style.display = 'block';
    this.pauseForPanel();
    this.renderSettings();
  }

  openAchievements() {
    this.close();
    this.openPanelName = 'achievements';
    $('achievements-panel').style.display = 'flex';
    this.pauseForPanel();
    this.renderAchievementsPanel();
  }

  openStats() {
    this.close();
    this.openPanelName = 'stats';
    $('stats-panel').style.display = 'flex';
    this.pauseForPanel();
    this.renderStatsPanel();
  }

  renderStatsPanel() {
    const stats = this.game.stats;
    const current = stats.getCurrentRun();
    // 本局
    const score = current ? stats.computeScore(current) : 0;
    $('stats-current-score').textContent = score;
    $('stats-current-time').textContent = current ? formatTime(current.playTimeSeconds) : '0s';
    $('stats-current-broken').textContent = current ? current.blocksBroken : 0;
    $('stats-current-placed').textContent = current ? current.blocksPlaced : 0;
    $('stats-current-kills').textContent = current ? current.mobKills : 0;
    $('stats-current-deaths').textContent = current ? current.deaths : 0;
    // 本种子排行
    const seedList = $('stats-seed-list');
    seedList.innerHTML = '';
    const seed = current ? String(current.seed) : '';
    const entries = seed ? stats.getLeaderboard(seed) : [];
    if (entries.length === 0) {
      seedList.innerHTML = '<div style="font-size:12px;color:#666">暂无记录</div>';
    } else {
      entries.forEach((e, i) => {
        const row = document.createElement('div');
        row.className = 'stats-entry';
        row.innerHTML = `<span class="rank">#${i + 1}</span><span>${formatTime(e.playTimeSeconds)}</span><span>击杀 ${e.mobKills}</span><span>死亡 ${e.deaths}</span><span class="score">${e.score}</span>`;
        seedList.appendChild(row);
      });
    }
    // 全球累计
    const g = stats.getGlobal();
    $('stats-global-runs').textContent = g.runsRecorded;
    $('stats-global-time').textContent = formatTime(g.playTimeSeconds);
    $('stats-global-broken').textContent = g.blocksBroken;
    $('stats-global-placed').textContent = g.blocksPlaced;
    $('stats-global-kills').textContent = g.mobKills;
    $('stats-global-deaths').textContent = g.deaths;
  }

  renderDeathStats(entry) {
    const el = $('death-stats');
    if (!entry) { el.style.display = 'none'; return; }
    el.innerHTML = `
      <div style="display:flex;gap:24px;justify-content:center">
        <div style="text-align:center"><b style="display:block;font-size:28px;color:#ffffa0">${entry.score}</b>分数</div>
        <div style="text-align:center"><b style="display:block;font-size:28px;color:#ffffa0">${formatTime(entry.playTimeSeconds)}</b>时间</div>
        <div style="text-align:center"><b style="display:block;font-size:28px;color:#ffffa0">${entry.mobKills}</b>击杀</div>
      </div>
      <div style="margin-top:6px;color:#ddd">破坏 ${entry.blocksBroken} · 放置 ${entry.blocksPlaced} · 死亡 ${entry.deaths}${entry.reason ? ' · ' + entry.reason : ''}</div>`;
    el.style.display = 'block';
  }

  renderAchievementsPanel() {
    const list = $('ach-list');
    list.innerHTML = '';
    const prog = this.game.achievements.progress();
    $('ach-progress').textContent = `进度：${prog.unlocked} / ${prog.total}`;
    const checkSvg = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="#0a8f0a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M4 12l6 6 10-12"/></svg>`;
    const lockSvg = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="#555555" d="M18 10h-1V7a4 4 0 00-8 0v3H8a2 2 0 00-2 2v7a2 2 0 002 2h10a2 2 0 002-2v-7a2 2 0 00-2-2zm-4 7a1 1 0 11-2 0 1 1 0 012 0zm-5-7h8V7a3 3 0 00-6 0v3z"/></svg>`;
    for (const ach of ACHIEVEMENTS) {
      const unlocked = this.game.achievements.isUnlocked(ach.id);
      const row = document.createElement('div');
      row.className = 'ach-row ' + (unlocked ? 'unlocked' : 'locked');
      row.innerHTML = `<div class="ach-icon">${unlocked ? checkSvg : lockSvg}</div><div class="ach-info"><div class="ach-name">${ach.name}</div><div class="ach-desc">${ach.desc}</div></div>`;
      list.appendChild(row);
    }
  }

  openChest(x, y, z) {
    this.close();
    const larder = this.game.world.getBlock(x, y, z) === B.camp_larder;
    $('chest-name').textContent = larder ? '储粮柜' : '箱子';
    const resupply = $('chest-resupply');
    resupply.hidden = !larder;
    resupply.onclick = larder ? () => {
      if (this.openPanelName !== 'chest' || this.game.world.getBlock(x, y, z) !== B.camp_larder) return;
      if (!this.game.fieldwork.resupply(this.chestSlots)) return;
      this.syncOpenChest();
      this.renderPanels();
    } : null;
    this.fastChestTransfer = false;
    $('chest-transfer').setAttribute('aria-pressed', 'false');
    const slots = this.game.world.getTileEntity(x, y, z);
    this.chestSlots = slots ? slots.map((s) => s ? s.clone?.() || new ItemStack(s.key, s.count, s.durability) : null) : new Array(27).fill(null);
    this.chestPos = { x, y, z };
    this.openPanelName = 'chest';
    $('chest-panel').style.display = 'block';
    this.pauseForPanel();
    this.renderPanels();
  }

  renderSettings() {
    const s = this.game.settings;
    $('return-title-row').hidden = !this.game.running;
    const setVal = (id, val) => { const el = $(id); if (el) el.value = val; };
    const setChecked = (id, val) => { const el = $(id); if (el) el.checked = val; };
    setVal('set-graphics', s.get('graphics'));
    setVal('set-exposure', s.get('exposure'));
    setVal('set-render-distance', s.get('renderDistance'));
    setVal('set-render-scale', s.get('renderScale'));
    setVal('set-sensitivity', s.get('sensitivity'));
    setVal('set-master-volume', s.get('masterVolume'));
    setVal('set-fov', s.get('fov'));
    setChecked('set-debug', s.get('showDebug'));
    setVal('set-touch-enabled', s.get('touchEnabled'));
    setVal('set-touch-sensitivity', s.get('touchSensitivity'));
    setVal('set-touch-button-size', s.get('touchButtonSize'));
    this.updateSettingLabels();

    $('set-graphics').onchange = (e) => {
      s.set('graphics', e.target.value);
      s.apply();
    };
    $('set-exposure').oninput = (e) => {
      s.set('exposure', +e.target.value);
      s.apply();
      this.updateSettingLabels();
    };
    $('set-render-distance').onchange = (e) => {
      s.set('renderDistance', +e.target.value);
      s.apply(this.game);
    };
    $('set-render-scale').onchange = (e) => {
      s.set('renderScale', +e.target.value);
      s.apply();
    };
    $('set-sensitivity').oninput = (e) => {
      s.set('sensitivity', +e.target.value);
      s.apply(this.game);
      this.updateSettingLabels();
    };
    $('set-master-volume').oninput = (e) => {
      s.set('masterVolume', +e.target.value);
      s.apply(this.game);
      this.updateSettingLabels();
    };
    $('set-fov').oninput = (e) => {
      s.set('fov', +e.target.value);
      s.apply(this.game);
      this.updateSettingLabels();
    };
    $('set-debug').onchange = (e) => {
      s.set('showDebug', e.target.checked);
      s.apply(this.game);
    };
    $('set-touch-enabled').onchange = (e) => {
      s.set('touchEnabled', e.target.value);
      s.apply(this.game);
    };
    $('set-touch-sensitivity').oninput = (e) => {
      s.set('touchSensitivity', +e.target.value);
      s.apply(this.game);
      this.updateSettingLabels();
    };
    $('set-touch-button-size').oninput = (e) => {
      s.set('touchButtonSize', +e.target.value);
      s.apply(this.game);
      this.updateSettingLabels();
    };
  }

  updateSettingLabels() {
    const s = this.game.settings;
    const label = (id, text) => { const el = $(id); if (el) el.textContent = text; };
    label('val-exposure', Math.round(s.get('exposure') * 100) + '%');
    label('val-sensitivity', s.get('sensitivity').toFixed(1));
    label('val-master-volume', Math.round(s.get('masterVolume') * 100) + '%');
    label('val-fov', String(s.get('fov')));
    label('val-touch-sensitivity', s.get('touchSensitivity').toFixed(1));
    label('val-touch-button-size', s.get('touchButtonSize').toFixed(1));
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  openRecipeBook(station) {
    this.recipeBookOpen = true;
    this.recipeBookStation = station;
    $('recipe-book-panel').style.display = 'block';
    this.pauseForPanel();
    this.renderRecipeBook();
  }

  closeRecipeBook() {
    this.recipeBookOpen = false;
    $('recipe-book-panel').style.display = 'none';
    if (!this.hasOpenPanel() && this.game.running) {
      this.game.paused = false;
      this.game.touch?.show();
    }
  }

  renderRecipeBook() {
    const list = $('recipe-list');
    list.innerHTML = '';
    const size = this.recipeBookStation === 'crafting' ? 3 : 2;
    const grid = size === 3 ? this.craft3x3 : this.craft2x2;
    for (const recipe of getAllRecipes()) {
      const row = document.createElement('div');
      row.className = 'recipe-row';
      const ok = fitsGrid(recipe, size) && canCraft(recipe, this.game.inventory);
      if (!ok) row.classList.add('disabled');

      const out = document.createElement('div');
      out.className = 'recipe-out';
      const outDef = getDef(recipe.out);
      this.slotContent(out, new ItemStack(recipe.out, recipe.n));
      const name = document.createElement('span');
      name.textContent = outDef?.cn || recipe.out;
      out.appendChild(name);
      row.appendChild(out);

      const ings = document.createElement('div');
      ings.className = 'recipe-ingredients';
      for (const { key, count } of ingredientsOf(recipe)) {
        const ing = document.createElement('div');
        ing.className = 'recipe-ing';
        this.slotContent(ing, new ItemStack(key, count));
        const lbl = document.createElement('span');
        lbl.textContent = (getDef(key)?.cn || key) + '×' + count;
        ing.appendChild(lbl);
        ings.appendChild(ing);
      }
      row.appendChild(ings);

      row.onmousedown = (e) => {
        e.preventDefault();
        this.onRecipeClick(recipe, grid, size);
      };
      list.appendChild(row);
    }
  }

  onRecipeClick(recipe, grid, size) {
    if (!fitsGrid(recipe, size)) { this.toast('该配方需要更大的合成网格'); return; }
    if (!canCraft(recipe, this.game.inventory)) { this.toast('材料不足'); return; }
    if (this.cursor) { this.toast('请先放下手中的物品'); return; }
    if (fillGrid(recipe, grid, this.game.inventory, size)) {
      this.renderPanels();
      this.toast('已填入配方');
      this.renderRecipeBook();
    } else {
      this.toast('无法填入配方');
    }
  }

  bindSlotInput(el, read, activate, grid = null, index = 0) {
    el.setAttribute('role', 'button');
    if (!grid) el.tabIndex = 0;
    const focus = () => {
      if (grid) {
        for (const child of grid.children) child.tabIndex = child === el ? 0 : -1;
      }
      el.focus({ preventScroll: true });
    };
    el.onmousedown = (event) => {
      event.preventDefault();
      focus();
      activate(event.button, event.shiftKey);
    };
    el.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate(0, event.shiftKey);
        return;
      }
      if (!grid || !event.key.startsWith('Arrow')) return;
      event.preventDefault();
      const children = [...grid.children];
      const columns = children.filter((child) => child.offsetTop === children[0].offsetTop).length;
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
      const next = children[index + delta];
      if (!next) return;
      el.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    };
    el.oncontextmenu = (event) => event.preventDefault();
    el.onmouseenter = () => this.showTooltip(read()?.key);
    el.onmousemove = (event) => this.moveTooltip(event.clientX, event.clientY);
    el.onmouseleave = () => this.hideTooltip();
  }

  quickTransfer(source, index, destination, start, end) {
    const stack = source[index];
    if (!stack) return;
    let left = stack.count;
    for (let i = start; i < end && left; i++) {
      const item = destination[i];
      if (!item?.canMerge(stack)) continue;
      const moved = Math.min(left, item.maxStack - item.count);
      item.count += moved;
      left -= moved;
    }
    for (let i = start; i < end && left; i++) {
      if (destination[i]) continue;
      const moved = Math.min(left, stack.maxStack);
      destination[i] = stack.clone(moved);
      left -= moved;
    }
    if (left === stack.count) return;
    source[index] = left ? stack.clone(left) : null;
    this.game.inventory.dirty = true;
    this.game.markSaveDirty();
    this.hideTooltip();
    this.renderPanels();
  }

  clickSlot(getStack, setStack, i, button) {
    const cur = getStack(i);
    if (button === 0) { // 左键：整堆交换
      if (this.cursor && cur?.canMerge(this.cursor)) {
        const take = Math.min(this.cursor.count, cur.maxStack - cur.count);
        cur.count += take; this.cursor.count -= take;
        if (this.cursor.count <= 0) this.cursor = null;
      } else {
        setStack(i, this.cursor);
        this.cursor = cur || null;
      }
    } else if (button === 2) { // 右键：放一个/拿一半
      if (this.cursor && !cur) {
        setStack(i, this.cursor.clone(1));
        this.cursor.count--;
        if (this.cursor.count <= 0) this.cursor = null;
      } else if (this.cursor && cur?.canMerge(this.cursor)) {
        cur.count++;
        this.cursor.count--;
        if (this.cursor.count <= 0) this.cursor = null;
      } else if (!this.cursor && cur) {
        const half = Math.ceil(cur.count / 2);
        this.cursor = cur.clone(half);
        cur.count -= half;
        if (cur.count <= 0) setStack(i, null);
      }
    }
    this.updateCursor();
    this.renderPanels();
  }

  updateCursor() {
    const el = $('cursor-item');
    if (this.cursor) {
      el.style.display = 'block';
      this.slotContent(el, this.cursor);
    } else {
      el.style.display = 'none';
    }
  }

  // ---------- 面板渲染 ----------
  renderPanels() {
    const inv = this.game.inventory;
    const name = this.openPanelName;
    if (!name) { this.updateHotbar(); return; }

    const buildGrid = (containerId, size, getStack, setStack, cls = '', quick = null) => {
      const c = $(containerId);
      if (!c.childElementCount) {
        for (let i = 0; i < size; i++) {
          const slot = document.createElement('div');
          slot.tabIndex = i === 0 ? 0 : -1;
          c.appendChild(slot);
        }
      }
      for (let i = 0; i < size; i++) {
        const el = c.children[i];
        const slotCls = typeof cls === 'function' ? cls(i) : cls;
        el.className = 'ui-slot ' + slotCls;
        this.slotContent(el, getStack(i));
        this.bindSlotInput(el, () => getStack(i), (button, shift) => {
          if (quick && button === 0 && (shift || (name === 'chest' && this.fastChestTransfer))) return quick(i);
          if (containerId.endsWith('-armor') && this.cursor && this.cursor.def?.armorType !== ARMOR_TYPES[i]) {
            this.toast('此栏位需要对应部位的护甲');
            return;
          }
          this.clickSlot(getStack, setStack, i, button);
        }, c, i);
      }
    };

    const invMainGetter = (i) => inv.slots[i + 9];
    const invMainSetter = (i, s) => { inv.slots[i + 9] = s; };
    const invHotGetter = (i) => inv.slots[i];
    const invHotSetter = (i, s) => { inv.slots[i] = s; };
    const armorGetter = (i) => inv.armor[i];
    const armorSetter = (i, s) => { inv.armor[i] = s; };

    if (name === 'inventory') {
      buildGrid('craft-2x2', 4, (i) => this.craft2x2[i], (i, s) => { this.craft2x2[i] = s; });
      buildGrid('inv-armor', 4, armorGetter, armorSetter);
      buildGrid('inv-main', 27, invMainGetter, invMainSetter, '', (i) => this.quickTransfer(inv.slots, i + 9, inv.slots, 0, 9));
      buildGrid('inv-hotbar', 9, invHotGetter, invHotSetter, (i) => i === inv.selected ? 'selected' : '',
        (i) => this.quickTransfer(inv.slots, i, inv.slots, 9, 36));
      this.renderCraftResult('craft-2x2-result', this.craft2x2, 2);
    } else if (name === 'crafting') {
      buildGrid('craft-3x3', 9, (i) => this.craft3x3[i], (i, s) => { this.craft3x3[i] = s; });
      buildGrid('craft-armor', 4, armorGetter, armorSetter);
      buildGrid('craft-inv-main', 27, invMainGetter, invMainSetter);
      buildGrid('craft-inv-hotbar', 9, invHotGetter, invHotSetter, (i) => i === inv.selected ? 'selected' : '');
      this.renderCraftResult('craft-3x3-result', this.craft3x3, 3);
    } else if (name === 'furnace') {
      buildGrid('furnace-inv-main', 27, invMainGetter, invMainSetter);
      buildGrid('furnace-inv-hotbar', 9, invHotGetter, invHotSetter, (i) => i === inv.selected ? 'selected' : '');
      for (const [elId, k] of FURNACE_SLOTS) {
        const el = $(elId);
        this.bindSlotInput(el, () => this.furnace[k], (button) => this.clickFurnaceSlot(k, button));
      }
      this.renderFurnaceSlots();
      this.renderFurnaceLight();
    } else if (name === 'chest') {
      buildGrid('chest-slots', 27, (i) => this.chestSlots[i], (i, s) => { this.chestSlots[i] = s; }, '',
        (i) => this.quickTransfer(this.chestSlots, i, inv.slots, 0, 36));
      buildGrid('chest-inv-main', 27, invMainGetter, invMainSetter, '',
        (i) => this.quickTransfer(inv.slots, i + 9, this.chestSlots, 0, 27));
      buildGrid('chest-inv-hotbar', 9, invHotGetter, invHotSetter, (i) => i === inv.selected ? 'selected' : '',
        (i) => this.quickTransfer(inv.slots, i, this.chestSlots, 0, 27));
    } else if (name === 'enchanting') {
      const e = this.enchant;
      const enchantSlots = [['enchant-item', 'item'], ['enchant-catalyst', 'catalyst'], ['enchant-output', 'output']];
      for (const [elId, k] of enchantSlots) {
        const el = $(elId);
        this.slotContent(el, e[k]);
        this.bindSlotInput(el, () => e[k], (button) => {
          this.clickSlot(() => e[k], (_, s) => { e[k] = s; this.game.markSaveDirty(); }, 0, button);
        });
      }
      buildGrid('enchant-inv-main', 27, invMainGetter, invMainSetter);
      buildGrid('enchant-inv-hotbar', 9, invHotGetter, invHotSetter, (i) => i === inv.selected ? 'selected' : '');
    } else if (name === 'brewing') {
      const b = this.brew;
      for (let i = 0; i < 3; i++) {
        const el = $('brew-bottle-' + i);
        this.slotContent(el, b.bottles[i]);
        this.bindSlotInput(el, () => b.bottles[i], (button) => {
          this.clickSlot(() => b.bottles[i], (_, s) => { b.bottles[i] = s; this.game.markSaveDirty(); }, 0, button);
        });
      }
      const brewSlots = [['brew-ingredient', 'ingredient'], ['brew-fuel', 'fuel']];
      for (const [elId, k] of brewSlots) {
        const el = $(elId);
        this.slotContent(el, b[k]);
        this.bindSlotInput(el, () => b[k], (button) => {
          this.clickSlot(() => b[k], (_, s) => { b[k] = s; this.game.markSaveDirty(); }, 0, button);
        });
      }
      $('brew-progress').style.width = (b.progress * 100) + '%';
      $('brew-fuel-time').textContent = Math.max(0, Math.ceil(b.fuelTime));
      buildGrid('brew-inv-main', 27, invMainGetter, invMainSetter);
      buildGrid('brew-inv-hotbar', 9, invHotGetter, invHotSetter, (i) => i === inv.selected ? 'selected' : '');
    }
    this.updateHotbar();
  }

  clickFurnaceSlot(k, button) {
    const f = this.furnace;
    const cur = f[k];
    if (k === 'output' && this.cursor && (!cur || this.cursor.key !== cur.key)) return;
    if (button === 0) {
      if (this.cursor && cur?.canMerge(this.cursor)) {
        const take = Math.min(this.cursor.count, cur.maxStack - cur.count);
        cur.count += take; this.cursor.count -= take;
        if (this.cursor.count <= 0) this.cursor = null;
      } else {
        f[k] = this.cursor;
        this.cursor = cur || null;
      }
    } else if (button === 2) {
      if (this.cursor && !cur && k !== 'output') {
        f[k] = this.cursor.clone(1);
        this.cursor.count--;
        if (this.cursor.count <= 0) this.cursor = null;
      } else if (!this.cursor && cur) {
        const half = Math.ceil(cur.count / 2);
        this.cursor = cur.clone(half);
        cur.count -= half;
        if (cur.count <= 0) f[k] = null;
      }
    }
    this.updateCursor();
    this.renderPanels();
  }

  renderCraftResult(elId, grid, size) {
    const el = $(elId);
    const recipe = matchRecipe(grid.map((s) => (s ? s.key : null)), size);
    const result = recipe ? new ItemStack(recipe.out, recipe.n) : null;
    this.slotContent(el, result);
    this.bindSlotInput(el, () => result, (button) => {
      if (button !== 0 || !result) return;
      if (!this.cursor) this.cursor = result.clone();
      else if (this.cursor.canMerge(result) && this.cursor.count + result.count <= this.cursor.maxStack) {
        this.cursor.count += result.count;
      } else return;
      this.consumeGrid(grid);
      if (recipe.out === 'crafting_table') this.game.achievements.unlock('first_craft');
      this.game.stats.record('itemsCrafted', recipe.n);
      this.updateCursor();
      this.renderPanels();
    });
    el.setAttribute('aria-disabled', String(!result));
  }

  consumeGrid(grid) {
    for (let i = 0; i < grid.length; i++) {
      if (grid[i]) {
        grid[i].count--;
        if (grid[i].count <= 0) grid[i] = null;
      }
    }
  }

  doEnchant() {
    const e = this.enchant;
    if (!e.item || !e.catalyst) { this.toast('请放入物品和催化剂'); return; }
    if (e.output) { this.toast('请先取走输出物品'); return; }
    // 催化剂：青金石或末影珍珠
    if (e.catalyst.key !== 'lapis_lazuli' && e.catalyst.key !== 'ender_pearl') { this.toast('需要青金石或末影珍珠作为催化剂'); return; }
    const def = e.item.def;
    if (!def) { this.toast('无效物品'); return; }
    let enchId = null;
    if (def.tool === 'sword' || def.tool === 'axe') enchId = 'sharpness';
    else if (def.tool === 'pickaxe' || def.tool === 'shovel' || def.tool === 'axe') enchId = 'efficiency';
    else if (def.armorType) enchId = 'protection';
    if (!enchId) { this.toast('该物品无法附魔'); return; }
    const lvl = 1 + Math.floor(Math.random() * 2); // 1-2 级
    const result = e.item.clone();
    result.ench = [{ id: enchId, lvl }];
    e.output = result;
    e.catalyst.count--;
    if (e.catalyst.count <= 0) e.catalyst = null;
    e.item = null;
    this.game.achievements.unlock('enchant_item');
    this.game.markSaveDirty();
    this.renderPanels();
    this.toast(`附魔成功：${enchId} ${lvl}`);
  }

  // ---------- 酿造逻辑（每帧调用） ----------
  updateStations(dt) {
    for (const { kind, state } of this.game.world.loadedStations()) {
      if (kind === 'furnace') this.updateFurnace(dt, state);
      if (kind === 'brewing') this.updateBrewing(dt, state);
    }
    if (this.furnace === this.defaultFurnace) this.updateFurnace(dt);
    if (this.brew === this.defaultBrewer) this.updateBrewing(dt);
  }

  updateBrewing(dt, b = this.brew) {
    // 燃料
    if (b.fuel && b.fuel.key === BREW_FUEL && b.fuelTime <= 0) {
      b.fuelTime = BREW_FUEL_TIME;
      b.fuel.count--;
      if (b.fuel.count <= 0) b.fuel = null;
    }
    if (b.fuelTime > 0) b.fuelTime -= dt;

    // 检查是否可以酿造
    const hasBottle = b.bottles.some((s) => s?.key === 'water_bottle');
    const canBrew = b.fuelTime > 0 && hasBottle && b.ingredient;
    if (!canBrew) { b.progress = 0; if (b === this.brew) this._renderBrewIfDue(); return; }

    // 所有水瓶都能产出才推进
    let allHaveOutput = true;
    for (let i = 0; i < 3; i++) {
      const bottle = b.bottles[i];
      if (!bottle) continue;
      if (bottle.key !== 'water_bottle') continue;
      const out = getBrewOutput(bottle.key, b.ingredient.key);
      if (!out) { allHaveOutput = false; break; }
    }
    if (!allHaveOutput) { b.progress = 0; if (b === this.brew) this._renderBrewIfDue(); return; }

    b.progress += dt / BREW_TIME;
    if (b.progress >= 1) {
      b.progress = 0;
      let brewed = false;
      for (let i = 0; i < 3; i++) {
        const bottle = b.bottles[i];
        if (bottle?.key === 'water_bottle') {
          const out = getBrewOutput(bottle.key, b.ingredient.key);
          if (out) {
            b.bottles[i] = new ItemStack(out, 1);
            brewed = true;
          }
        }
      }
      if (b.ingredient) {
        b.ingredient.count--;
        if (b.ingredient.count <= 0) b.ingredient = null;
      }
      if (brewed) {
        this.game.achievements.unlock('brew_potion');
        this.game.audio.levelup();
        if (this.openPanelName === 'brewing' && b === this.brew) this.renderPanels();
      }
    }
    if (b === this.brew) this._renderBrewIfDue();
  }

  _renderBrewIfDue() {
    if (this.openPanelName !== 'brewing') return;
    $('brew-progress').style.width = (this.brew.progress * 100) + '%';
    $('brew-fuel-time').textContent = Math.max(0, Math.ceil(this.brew.fuelTime));
  }

  // ---------- 熔炉逻辑（每帧调用） ----------
  updateFurnace(dt, f = this.furnace) {
    const out = f.input && SMELT[f.input.key];
    const hasRoom = !f.output || (f.output.key === out && f.output.count < f.output.maxStack);
    const fuelTime = f.fuel?.def?.fuel || 0;
    let itemsChanged = false;
    if (out && hasRoom && f.burnTime <= 0 && fuelTime > 0) {
      f.fuelTime = fuelTime;
      f.burnTime = fuelTime;
      f.fuel.count--;
      if (f.fuel.count <= 0) f.fuel = null;
      itemsChanged = true;
    }
    const elapsed = Math.min(dt, f.burnTime);
    f.burnTime -= elapsed;
    if (!out || !hasRoom) {
      f.progress = 0;
    } else if (elapsed > 0) {
      f.progress += elapsed / 10; // 10秒烧一个
      if (f.progress >= 1 - 1e-8) {
        f.progress = 0;
        f.input.count--;
        if (f.input.count <= 0) f.input = null;
        if (f.output) f.output.count++;
        else f.output = new ItemStack(out, 1);
        itemsChanged = true;
        this.game.achievements.unlock('first_smelt');
        this.game.stats.record('itemsSmelted');
        this.game.audio.levelup();
      }
    }
    if (f === this.furnace) this._renderFurnaceIfDue(itemsChanged);
  }

  _renderFurnaceIfDue(itemsChanged) {
    if (this.openPanelName !== 'furnace') return;
    if (itemsChanged) this.renderFurnaceSlots();
    const now = performance.now();
    if (now < this._furnaceRenderNext) return;
    this._furnaceRenderNext = now + 100;
    this.renderFurnaceLight();
  }

  renderFurnaceSlots() {
    for (const [id, key] of FURNACE_SLOTS) this.slotContent($(id), this.furnace[key]);
  }

  renderFurnaceLight() {
    $('furnace-flame').style.opacity = this.furnace.burnTime > 0 ? 1 : 0.15;
    $('furnace-progress').style.width = (this.furnace.progress * 100) + '%';
  }

  // ---------- 其他 ----------
  toast(msg, ms = 3000) {
    const el = $('toast');
    el.textContent = msg;
    el.style.opacity = 1;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => (el.style.opacity = 0), ms);
  }

  hurtFlash() {
    const el = $('vignette-hurt');
    el.style.opacity = 1;
    setTimeout(() => (el.style.opacity = 0), 200);
  }

  setDebug(text) {
    const el = $('debug');
    if (text) { el.style.display = 'block'; el.textContent = text; }
    else el.style.display = 'none';
  }

  // ---------- 提示 ----------
  showTooltip(key) {
    const el = $('item-tooltip');
    if (!key) { el.style.display = 'none'; return; }
    const def = getDef(key);
    if (!def) { el.style.display = 'none'; return; }
    el.querySelector('.name').textContent = def.cn || def.name || key;
    const hints = [];
    if (def.food) hints.push(`食用恢复 ${def.food} 饥饿`);
    if (def.fuel) hints.push(`可燃烧 ${def.fuel} 秒`);
    if (def.tool) hints.push(`工具：${{pickaxe:'镐',axe:'斧',shovel:'锹',sword:'剑',hoe:'锄'}[def.tool] || def.tool}`);
    if (def.armorType) hints.push(`防御 +${def.defense}`);
    if (def.durability) hints.push(`耐久 ${def.durability}`);
    if (key === 'return_compass') hints.push('手持右键归营 · 消耗 4 点饱食度');
    if (key === 'trail_hood') hints.push('轻装移动更快，潜行时更难被野兽发现');
    if (key === 'reed_boots') hints.push('轻装移动更快，缓解泥地阻力，并提升游泳速度');
    if (key === 'frost_mantle') hints.push('减轻积雪的移动阻力和岩浆伤害');
    if (key === 'survey_lantern') hints.push('手持可扩大雾中视野并驱离怕光的野兽');
    if (def.armorType && /^(iron|diamond)_/.test(key)) hints.push('穿戴两件重装会降低移动速度');
    if (key === 'river_skiff') hints.push('对准开放水面右键下艇，靠岸后使用键收起');
    if (!def.isItem) hints.push(def.solid ? '可放置' : '可放置（非固体）');
    el.querySelector('.hint').textContent = hints.join(' · ');
    el.style.display = 'block';
  }

  moveTooltip(x, y) {
    const el = $('item-tooltip');
    let left = x + 14;
    let top = y + 14;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    const rect = el.getBoundingClientRect();
    const pad = 8;
    if (rect.right > innerWidth - pad) left -= rect.right - (innerWidth - pad);
    if (rect.bottom > innerHeight - pad) top -= rect.bottom - (innerHeight - pad);
    if (left < pad) left = pad;
    if (top < pad) top = pad;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  hideTooltip() {
    $('item-tooltip').style.display = 'none';
  }
}
