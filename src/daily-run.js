import { getDef } from './blocks.js';
import { landmarkPoints } from './world/frontier.js';
import { SEA_LEVEL } from './world/chunk.js';

const supplies = [['bread', 3], ['torch', 6], ['coal', 3]];
const key = 'myworld_daily_records_v2';
const variants = {
  survey: { label: '边境勘察', start: 0.3 },
  river: { label: '水路勘测', start: 0.3 },
  escort: { label: '夜间护送', start: 0.79 },
};
const bestOf = (a, b) => b.score - a.score || a.deaths - b.deaths || a.seconds - b.seconds;

function readResults() {
  try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; } catch { return {}; }
}

export class DailyRun {
  constructor(game, day, saved, retry) {
    this.game = game;
    this.day = day;
    this.home = saved?.home ?? '0,0';
    this.sites = new Map(saved?.sites ?? []);
    this.seconds = saved?.seconds ?? 0;
    this.deaths = saved?.deaths ?? 0;
    this.result = saved?.result ?? null;
    this.variant = saved ? saved.variant ?? 'survey' : retry ? retry.variant ?? 'survey' : DailyRun.variant(day);
    this.waterDistance = saved?.waterDistance ?? 0;
    // Keep credit for an already achieved survey in saves using the old two-sector rule.
    this.waterReach = saved?.waterReach ?? ((saved?.waterSectors?.length ?? 0) >= 2 ? 32 : 0);
    this.launchPoint = saved?.launchPoint ?? null;
    this.harbor = saved?.harbor ?? null;
    this.escorted = saved?.escorted ?? false;
    this.personalBest = saved?.personalBest ?? retry?.personalBest ?? this.result ?? retry?.result ?? null;
    [this.item, this.amount] = supplies[day % supplies.length];
    if (this.variant === 'river') [this.item, this.amount] = ['silverfish_food', 1];
    if (this.variant === 'escort') [this.item, this.amount] = ['torch', 2];
  }

  static variant(day) { return Object.keys(variants)[day % Object.keys(variants).length]; }

  static title(variant) { return variants[variant].label; }

  static best(day, variant = DailyRun.variant(day)) {
    return (readResults()[day] ?? []).find((score) => (score.variant ?? 'survey') === variant) ?? null;
  }

  get title() { return DailyRun.title(this.variant); }

  get best() { return [DailyRun.best(this.day, this.variant), this.personalBest].filter(Boolean).sort(bestOf)[0] ?? null; }

  start() {
    const { game } = this;
    const { world } = game;
    const exp = game.player.expedition;
    let home = exp.site(this.home);
    if (this.variant === 'escort') {
      const targets = exp.nearby(home.x, home.z, 896).filter((site) => site.type === 'camp');
      // An ocean camp can generate on pilings with no dry ground in escort range.
      home = targets.find((site) => [[-16, 0], [16, 0], [0, -16], [0, 16]].filter(([dx, dz]) => {
        const height = world.gen.heightAt(site.x + dx, site.z + dz);
        return height > SEA_LEVEL && Math.abs(height + 1 - site.y) <= 7;
      }).length >= 2) ?? home;
      this.home = home.id;
    }
    const [x, y, z] = landmarkPoints(home).arrival;
    world.preload(x, z, null, 1);
    game.player.setSpawn(x + 0.5, y, z + 0.5);
    game.daynight.time = variants[this.variant].start;
    if (this.variant === 'river') {
      game.inventory.add('river_skiff', 1);
      game.inventory.add('fishing_rod', 1);
      exp.target = exp.nearby(x, z, 896).find((site) => site.type === 'harbor')?.id ?? null;
    }
    if (this.variant === 'escort') game.inventory.add('bread', 2);
  }

  sail(distance, fromX, fromZ) {
    const { game } = this;
    if (this.variant !== 'river' || this.result) return;
    if (distance === null || game.world.name !== 'overworld') { this.launchPoint = null; return; }
    if (distance <= 0 || this.waterDistance >= 64 && this.waterReach >= 32) return;
    const { x, z } = game.player.pos;
    this.launchPoint ??= { x: fromX ?? x, z: fromZ ?? z };
    this.waterDistance = Math.min(64, this.waterDistance + distance);
    const reach = Math.hypot(x - this.launchPoint.x, z - this.launchPoint.z);
    this.waterReach = Math.min(32, Math.max(this.waterReach, reach));
  }

  escort(camp) {
    if (this.variant !== 'escort' || this.result || camp?.id !== this.home) return;
    this.escorted = true;
    this.game.markSaveDirty();
  }

  get objectiveReady() {
    if (this.variant === 'escort') return this.escorted;
    if (this.variant === 'river') return !!this.harbor && this.waterReach >= 32 && this.waterDistance >= 64;
    return this.sites.size >= 2;
  }

  objective() {
    if (this.variant === 'escort') return this.escorted ? '旅人已安全回营' : '找到夜间求救信号，护送旅人回初始营地';
    if (this.variant === 'river') return `码头 ${this.harbor ? 1 : 0} / 1 · 累计划行 ${Math.floor(this.waterDistance)} / 64 格 · 单次离起航点 ${Math.floor(this.waterReach)} / 32 格`;
    return `登记营地以外两种地标（${Math.min(2, this.sites.size)} / 2）`;
  }

  tick(dt) {
    if (!this.result && !this.game.player.dead) this.seconds += dt;
    const hud = document.getElementById('daily-status');
    hud.hidden = this.game.player.dead || this.game.world.name !== 'overworld';
    if (hud.hidden) return;
    const text = this.result ? `每日挑战完成 · ${this.result.score} 分` :
      `${this.title} · ${this.objective()}`;
    if (hud.textContent !== text) hud.textContent = text;
  }

  visit(site) {
    if (this.result || site.id === this.home || this.sites.has(site.type)) return;
    this.sites.set(site.type, site.id);
    if (site.type === 'harbor') this.harbor = site.id;
    this.game.markSaveDirty();
  }

  death() { if (!this.result) this.deaths++; }

  progress() {
    const best = this.best;
    return `${this.objective()}。回初始营地交 ${getDef(this.item).cn} × ${this.amount}。` +
      (best ? ` 今日最佳 ${best.score} 分。` : '');
  }

  complete(site) {
    const { game } = this;
    if (this.result || site?.id !== this.home || !this.objectiveReady) return false;
    if (game.inventory.countOf(this.item) < this.amount) {
      game.ui.toast(`还需要 ${getDef(this.item).cn} × ${this.amount}。`);
      return false;
    }
    game.inventory.remove(this.item, this.amount);
    const seconds = Math.ceil(this.seconds);
    const deaths = this.deaths;
    this.result = { seconds, deaths, score: Math.max(100, 1200 - seconds - deaths * 120) };
    const best = this.best;
    this.personalBest = best && bestOf(best, this.result) < 0 ? best : this.result;
    try {
      const all = readResults();
      const scores = [...(all[this.day] ?? []), { ...this.result, variant: this.variant }].sort(bestOf);
      all[this.day] = Object.keys(variants).flatMap((variant) => scores.filter((score) => (score.variant ?? 'survey') === variant).slice(0, 5));
      localStorage.setItem(key, JSON.stringify(all));
    } catch {
      // 当前成绩仍随世界保存。
    }
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.ui.toast(`挑战完成 · ${this.result.score} 分`);
    game.audio.levelup();
    return true;
  }

  serialize() {
    return { home: this.home, variant: this.variant, sites: [...this.sites], seconds: this.seconds, deaths: this.deaths, result: this.result,
      waterDistance: this.waterDistance, waterReach: this.waterReach, launchPoint: this.launchPoint, harbor: this.harbor, escorted: this.escorted, personalBest: this.personalBest };
  }
}
