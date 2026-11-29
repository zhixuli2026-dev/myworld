import { B, getDef } from './blocks.js';
import { ItemStack } from './inventory.js';
import { SEA_LEVEL } from './world/chunk.js';
import { findCrossing } from './trail-crossings.js';

export const STARTER_ROUTES = {
  camp: { name: '找旅人营地', detail: '登记旅人营地信标，开放营地补给交换。旧世界可以安置一张床。', event: 'camp', count: 1, rewards: [['bread', 3], ['torch', 6]] },
  river: { name: '沿水找食物', detail: '带上钓竿钓一尾鱼，获得小艇和耐存行粮。钓竿可合成，也可在码头取用。', event: 'catch', count: 1, rewards: [['trail_ration', 2], ['field_bait', 4], ['river_skiff', 1]] },
  cave: { name: '去浅洞找煤', detail: '带木镐挖出两块煤矿，获得石镐并开放修装台的快速冶炼。', event: 'coal', count: 2, rewards: [['torch', 12], ['stone_pickaxe', 1]] },
};
export const PATHS = [
  { id: 'survey', name: '探索', action: '首次登记地标', thresholds: [2, 5, 9], rewards: [['torch', 12], ['trail_post', 2], ['camp_map', 1]] },
  { id: 'track', name: '狩猎', action: '调查踪迹或击退野兽', thresholds: [2, 5, 9], rewards: [['field_bait', 6], ['trail_hood', 1], ['field_bell', 1]] },
  { id: 'farm', name: '耕作', action: '采收成熟作物', thresholds: [3, 8, 16], rewards: [['bread', 5], ['camp_larder', 1], ['gold_ingot', 3]] },
];

const FACILITIES = new Map([
  [B.camp_map, '地图墙'], [B.camp_larder, '储粮柜'], [B.camp_workshop, '修装台'],
  [B.field_bell, '回声警铃'], [B.trail_post, '商路路标'],
]);
const location = (world, x, y, z) => ({ name: world.name, x, y, z });
const keyAt = ({ name, x, y, z }) => `${name}/${x},${y},${z}`;
const flatDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const stepDirections = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
export const ROAD_BRANCHES = {
  fish: { name: '渔港支线', service: '从开通次日起，每个游戏日向营地储粮柜送两尾芦纹鲈。' },
  smith: { name: '山地工坊支线', service: '巡修匠在沿线驿站提供修装。全线每日一次，由工坊出材料，恢复一半最大耐久。' },
};
const toolMaterial = {
  wooden: 'oak_planks', stone: 'cobblestone', iron: 'iron_ingot', golden: 'gold_ingot',
  diamond: 'diamond', leather: 'leather', fishing: 'string', reed: 'reed_carapace', trail: 'briar_fiber', frost: 'basalt_scale',
};

export function roadService(site) {
  if (site.type === 'harbor') return { kind: 'dock', label: '水运站', reserve: 8 };
  if (site.type === 'ruins' || site.type === 'vault') return { kind: 'workshop', label: '修装站', reserve: 4 };
  return { kind: 'survey', label: '测绘站', reserve: 4 };
}

export class Fieldwork {
  constructor(game, saved = {}) {
    this.game = game;
    this.route = STARTER_ROUTES[saved.route] ? saved.route : null;
    this.guide = saved.guide ?? null;
    this.wreck = saved.wreck ?? null;
    this.fishingBait = ['field_bait', 'wheat_seeds'].includes(saved.fishingBait) ? saved.fishingBait : null;
    this.sighting = saved.sighting ?? null;
    this.ford = saved.ford ?? null;
    this.builtCamp = saved.builtCamp ?? null;
    this.tallies = { ...(saved.tallies ?? {}) };
    this.claimed = new Set(saved.claimed ?? []);
    this.bed = saved.bed ?? null;
    this.death = saved.death ?? null;
    this.recoveries = new Map((saved.recoveries ?? []).map((cache) => [cache.id, cache]));
    this.nextRecovery = saved.nextRecovery ?? 1;
    this.marker = saved.marker ?? null;
    this.selectedMarker = saved.selectedMarker ?? null;
    this.facilities = new Map((saved.facilities ?? []).filter((p) => FACILITIES.has(p.id)).map((p) => [keyAt(p), p]));
    this.project = saved.project ?? null;
  }

  serialize() {
    return {
      route: this.route, guide: this.guide, wreck: this.wreck, tallies: this.tallies, claimed: [...this.claimed], bed: this.bed, death: this.death,
      marker: this.marker, selectedMarker: this.selectedMarker, facilities: [...this.facilities.values()], project: this.project,
      recoveries: [...this.recoveries.values()], nextRecovery: this.nextRecovery, sighting: this.sighting,
      fishingBait: this.fishingBait,
      ford: this.ford, builtCamp: this.builtCamp,
    };
  }

  watch(world) {
    world.onBlockChange((x, y, z, id) => this.noteBlock(world, x, y, z, id));
  }

  noteBlock(world, x, y, z, id) {
    const point = location(world, x, y, z);
    const key = keyAt(point);
    if (FACILITIES.has(id)) this.facilities.set(key, { ...point, id });
    else this.facilities.delete(key);
    if (this.bed && keyAt(this.bed) === key && id !== B.bed) {
      this.bed = null;
      this.game.ui.toast('床已移除，下次会在出生区域重生。');
    }
    if (this.marker && keyAt(this.marker) === key && id !== B.camp_map) this.marker = null;
  }

  record(event, amount = 1, detail) {
    this.tallies[event] = (this.tallies[event] ?? 0) + amount;
    if (event === 'hunt') this.tallies.track = (this.tallies.track ?? 0) + amount;
    if (event === 'survey' && detail === 'camp') this.tallies.camp = (this.tallies.camp ?? 0) + amount;
    const route = STARTER_ROUTES[this.route];
    if (route && (route.event === event || (detail === 'camp' && route.event === 'camp')) &&
        this.ready(route) && !this.claimed.has(`starter:${this.route}`)) {
      this.game.ui.toast('出发目标已达成 · 打开地图领补给');
    }
    this.game.markSaveDirty();
  }

  ready(route) { return (this.tallies[route.event] ?? 0) >= route.count; }

  inShelter() {
    const { game } = this;
    if (game.world.name !== 'overworld') return false;
    const pos = game.player.pos;
    if ([this.marker, this.bed].some((point) => point && flatDistance(pos, point) < 9 && Math.abs(pos.y - point.y) < 5)) return true;
    if (game.rules.cargo && this.project?.done && this.roadStops().some((id) => {
      const stop = game.player.expedition.site(id);
      return stop && flatDistance(stop, pos) < 12 && Math.abs(stop.y - pos.y) < 12 && this.roadLinked(stop);
    })) return true;
    const site = game.world.getLandmark(Math.floor(pos.x), Math.floor(pos.z));
    return site?.type === 'camp' && flatDistance(pos, site) <= 7 && Math.abs(pos.y - site.y) < 5;
  }

  chooseRoute(id) {
    if (!STARTER_ROUTES[id]) return;
    const { game } = this;
    this.route = id;
    this.selectedMarker = null;
    this.guide = null;
    if (id === 'camp') {
      const home = game.player.expedition.site('0,0');
      if (home) game.player.expedition.target = home.id;
      else this.chooseGuide('camp');
    } else {
      game.player.expedition.target = null;
      this.chooseGuide(id);
      const kit = id === 'river' ? 'fishing_rod' : 'wooden_pickaxe';
      const tookKit = ['guide:starter-kit', 'guide:river', 'guide:cave'].some((key) => this.claimed.has(key));
      if (!tookKit && game.inventory.countOf(kit) === 0) {
        if (this.award('guide:starter-kit', [[kit, 1]])) game.ui.toast('已领一件开局工具。切换路线后可自行准备其他工具。');
      }
    }
    game.markSaveDirty();
  }

  chooseGuide(id) {
    const { game } = this;
    const { gen } = game.world;
    const { pos, spawn } = game.player;
    if (id === 'camp') {
      this.guide = { ...location(game.world, spawn.x, spawn.y, spawn.z), label: '出生点营地' };
    } else {
      const x0 = Math.floor(pos.x), z0 = Math.floor(pos.z);
      let best, score = Infinity;
      for (const [range, step] of [[72, 4], [160, 8], [312, 12]]) {
        for (let dz = -range; dz <= range; dz += step) {
          for (let dx = -range; dx <= range; dx += step) {
            const x = x0 + dx, z = z0 + dz, y = gen.heightAt(x, z);
            if (id === 'river' ? y > SEA_LEVEL - 2 : y <= SEA_LEVEL + 1) continue;
            const relief = id === 'cave' ? Math.max(...stepDirections.map(([u, v]) => Math.abs(y - gen.heightAt(x + u * 4, z + v * 4)))) : 0;
            if (id === 'cave' && relief < 3) continue;
            const candidate = Math.hypot(dx, dz) + (id === 'cave' ? 25 / relief : 0);
            if (candidate >= score) continue;
            score = candidate;
            best = location(game.world, x, y, z);
          }
        }
        if (best) break;
      }
      this.guide = best && { ...best, label: id === 'river' ? '可抛竿水面' : '浅洞与露岩搜索区' };
    }
    if (this.guide) this.selectedMarker = 'starter';
  }

  award(key, rewards) {
    const { game } = this;
    if (this.claimed.has(key)) return false;
    const snapshot = game.inventory.serialize();
    for (const [item, count] of rewards) {
      if (!game.inventory.add(item, count)) continue;
      game.inventory.deserialize(snapshot);
      game.ui.toast('背包空间不足，奖励仍可领取。');
      return false;
    }
    this.claimed.add(key);
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.levelup();
    return true;
  }

  claimRoute() {
    const selected = STARTER_ROUTES[this.route];
    return !!selected && this.ready(selected) && this.award(`starter:${this.route}`, selected.rewards);
  }

  canUseRoute(id) { return this.claimed.has(`starter:${id}`); }

  quickSmelt(point) {
    const { game } = this;
    if (!this.canUseRoute('cave') || !this.validFacility(point) || point.id !== B.camp_workshop) return false;
    const day = Math.floor(game.daynight.time);
    if (this.tallies.forgeDay === day) { game.ui.toast('今天的工作台快炼已用。'); return false; }
    const before = game.inventory.serialize();
    if (game.inventory.remove('coal', 1) !== 1 || game.inventory.remove('iron_ore', 1) !== 1 || game.inventory.add('iron_ingot', 1)) {
      game.inventory.deserialize(before);
      game.ui.toast('快炼需要煤 × 1、铁矿石 × 1 和背包空间。');
      return false;
    }
    this.tallies.forgeDay = day;
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.click();
    return true;
  }

  claimPath(path, level) {
    return (this.tallies[path.id] ?? 0) >= path.thresholds[level] &&
      this.award(`path:${path.id}:${level}`, [path.rewards[level]]);
  }

  skilled(id) { return (this.tallies[id] ?? 0) >= PATHS.find((path) => path.id === id).thresholds[0]; }

  surveyFord() {
    const { game } = this;
    if (!this.skilled('survey') || game.world.name !== 'overworld') return false;
    const ford = findCrossing(game, true);
    if (!ford) { game.ui.toast('附近未测到两岸均可上岸的浅水渡口。'); return false; }
    this.ford = { ...ford.near, name: 'overworld', clue: `共 ${ford.cells.length} 格浅水，对岸可上岸。` };
    this.selectedMarker = 'ford';
    game.player.expedition.target = null;
    game.markSaveDirty();
    return true;
  }

  packRations(point) {
    const { game } = this;
    if (!this.skilled('farm') || point?.id !== B.camp_workshop || !this.validFacility(point)) return false;
    const produce = ['carrot', 'potato'].find((key) => game.inventory.countOf(key) > 0);
    const before = game.inventory.serialize();
    if (!produce || game.inventory.remove('wheat', 2) !== 2 || game.inventory.remove(produce, 1) !== 1 || game.inventory.add('trail_ration', 2)) {
      game.inventory.deserialize(before);
      game.ui.toast('制粮需要小麦 × 2、胡萝卜或马铃薯 × 1，以及背包空间。');
      return false;
    }
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.pickup();
    return true;
  }

  campBuild(point) {
    const { game } = this;
    if (!game.rules.campProject || game.world.name !== 'overworld' || point?.id !== B.camp_map || !this.validFacility(point) || this.builtCamp) return false;
    const nearby = (p) => p?.name === game.world.name && flatDistance(p, point) <= 12 && Math.abs(p.y - point.y) <= 5;
    const types = [B.camp_larder, B.camp_workshop, B.field_bell];
    if (!nearby(this.bed) || game.world.getBlock(this.bed.x, this.bed.y, this.bed.z) !== B.bed ||
        !types.every((id) => [...this.facilities.values()].some((p) => p.id === id && nearby(p) && game.world.getBlock(p.x, p.y, p.z) === id))) {
      game.ui.toast('地图墙 12 格内需要已绑定的床、储粮柜、修装台和回声警铃。');
      return false;
    }
    if (![2, 3, 4, 5, 6].some((dy) => game.world.isSolid(this.bed.x, this.bed.y + dy, this.bed.z))) {
      game.ui.toast('给床上方加一处屋顶，再登记营地。');
      return false;
    }
    if (!this.award('building-camp', [['oak_planks', 24], ['glass', 12], ['torch', 12]])) return false;
    this.builtCamp = { ...point, label: '自建补给营地', clue: '营地项目已完成。' };
    this.selectedMarker = 'built-camp';
    game.player.expedition.target = null;
    game.markSaveDirty();
    return true;
  }

  bindBed(target) {
    const { game } = this;
    const { x, y, z } = target;
    if (game.world.name !== 'overworld' || game.world.getBlock(x, y, z) !== B.bed) return false;
    const bed = location(game.world, x, y, z);
    if (!this.bedLanding(bed, game.world)) {
      game.ui.toast('床旁需要留出能站立的空地。');
      return false;
    }
    this.bed = bed;
    if (!game.world.gen.siteInRegion && !this.tallies.camp) this.record('camp');
    game.markSaveDirty();
    return true;
  }

  standing(world, x, y, z) {
    return world.isSolid(x, y - 1, z) && !world.isSolid(x, y, z) && !world.isSolid(x, y + 1, z) &&
      !world.isFluidAt(x, y, z) && !world.isFluidAt(x, y + 1, z);
  }

  bedLanding(bed, world) {
    if (!bed || bed.name !== world.name || world.getBlock(bed.x, bed.y, bed.z) !== B.bed) return null;
    for (const [dx, dz] of stepDirections) {
      for (const dy of [0, 1, -1]) {
        const x = bed.x + dx, y = bed.y + dy, z = bed.z + dz;
        if (this.standing(world, x, y, z)) return [x + 0.5, y, z + 0.5];
      }
    }
    return null;
  }

  noteDeath() {
    const { game } = this;
    const p = game.player.pos;
    this.death = location(game.world, Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
    game.markSaveDirty();
  }

  createRecovery() {
    const { game } = this;
    const { world, player } = game;
    const { x, y, z } = player.pos;
    const safe = (px, py, pz) => this.standing(world, Math.floor(px), Math.floor(py), Math.floor(pz));
    let position = safe(x, y, z) ? [x, y, z] : null;
    if (!position && player.lastSafeGround) {
      const [sx, sy, sz] = player.lastSafeGround;
      if (safe(sx, sy, sz)) position = [sx, sy, sz];
    }
    if (!position) {
      const x0 = world.name === 'end' ? 0 : Math.floor(x);
      const z0 = world.name === 'end' ? 0 : Math.floor(z);
      world.preload(x0, z0, null, 1);
      const level = world.name === 'nether' ? (game.netherSurfaceY(x0, z0) ?? 40) : world.surfaceY(x0, z0) + 1;
      position = [x0 + 0.5, level, z0 + 0.5];
    }
    const id = this.nextRecovery++;
    const [sx, sy, sz] = position;
    const cache = { id, ...location(world, sx, sy, sz), remaining: 300 };
    this.recoveries.set(id, cache);
    this.markRecovery(cache);
    return cache;
  }

  markRecovery(cache) {
    const panel = document.getElementById('death-recovery');
    panel.hidden = !cache;
    if (cache) panel.textContent = `遗物在 ${cache.name === 'nether' ? '下界' : cache.name === 'end' ? '末地' : '主世界'} ${Math.floor(cache.x)}, ${Math.floor(cache.y)}, ${Math.floor(cache.z)}。进入 32 格范围后累计计时 5 分钟。`;
  }

  tickRecovery(dt) {
    const { game } = this;
    let closest = null, nearest = Infinity;
    const counts = new Set(game.drops.filter((drop) => !drop.dead && drop.cacheId).map((drop) => drop.cacheId));
    for (const [id, cache] of this.recoveries) {
      if (cache.name !== game.world.name) continue;
      if (!counts.has(id)) {
        this.recoveries.delete(id);
        game.markSaveDirty();
        continue;
      }
      const p = game.player.pos;
      const distance = Math.hypot(p.x - cache.x, p.y - cache.y, p.z - cache.z);
      if (distance <= 32 && !game.player.dead) cache.remaining -= dt;
      if (cache.remaining <= 0) {
        for (const item of game.drops) if (item.cacheId === id) item.dead = true;
        this.recoveries.delete(id);
        game.ui.toast('遗物的回收时间已结束。');
        game.markSaveDirty();
        continue;
      }
      if (distance < nearest) { nearest = distance; closest = cache; }
    }
    const hud = document.getElementById('recovery-status');
    hud.hidden = !closest || game.player.dead;
    if (closest && !hud.hidden) {
      const seconds = Math.ceil(closest.remaining);
      const text = `遗物 ${Math.floor(closest.x)}, ${Math.floor(closest.y)}, ${Math.floor(closest.z)} · ${Math.round(nearest)} 格 · ${seconds} 秒${nearest > 32 ? '（计时暂停）' : ''}`;
      if (hud.textContent !== text) hud.textContent = text;
    }
  }

  track(key) {
    this.selectedMarker = this.selectedMarker === key ? null : key;
    this.game.player.expedition.target = null;
    this.game.markSaveDirty();
  }

  mapMarkers() {
    const { game } = this;
    const points = [];
    for (const [id, point, label, color] of [
      ['bed', this.bed, '安置点', '#dcbea6'],
      ['death', this.death, '上次死亡', '#eb947f'],
      ['camp-map', this.marker, '营地标记', '#d3d793'],
      ['starter', this.guide, this.guide?.label, '#abd6cc'],
      ['wreck', this.wreck, '浅海沉船', '#a5caf1'],
      ['ford', this.ford, '浅水渡口', '#82d1da'],
      ['built-camp', this.builtCamp, '自建补给营地', '#e7bc84'],
    ]) if (point?.name === game.world.name) points.push({ ...point, id, label, color });
    if (game.world.name === 'overworld') points.push(...game.worldEvents.markers(), ...game.siteSurveys.markers());
    const crossing = game.world.name === 'overworld' && game.worldEvents.crossing.marker();
    if (crossing) points.push(crossing);
    if (this.sighting?.name === game.world.name) points.push({ ...this.sighting, id: 'sighting', color: '#dbc792',
      range: this.skilled('track') ? this.sighting.range : null });
    for (const cache of this.recoveries.values()) {
      if (cache.name === game.world.name) points.push({ ...cache, id: `recovery-${cache.id}`, label: '待回收遗物', color: '#efb677' });
    }
    if (this.project) {
      for (const [i, siteId] of this.project.posts.entries()) {
        const site = game.player.expedition.site(siteId);
        if (site && game.world.name === 'overworld') {
          const built = this.hasPost(site);
          points.push({ ...site, id: `post${i}`, label: `${roadService(site).label} · ${built ? '已立路标' : '待立路标'}`, color: built ? '#b8dc87' : '#e6c57a' });
        }
      }
      const branch = this.project.branch;
      if (branch && game.world.name === 'overworld') {
        const site = game.player.expedition.site(branch.site);
        if (site) points.push({ ...site, id: 'road-branch', color: '#d5af75',
          label: `${ROAD_BRANCHES[branch.kind].name} · ${branch.open ? '终点' : '待开通'}` });
      }
    }
    return points;
  }

  target() { return this.selectedMarker ? this.mapMarkers().find((point) => point.id === this.selectedMarker) : null; }

  markWreck(site) {
    if (!site?.wreck) return;
    const { x, y, z } = site.wreck;
    this.wreck = { ...location(this.game.world, Math.round(x / 8) * 8, y, Math.round(z / 8) * 8), site: site.id };
    this.selectedMarker = 'wreck';
    this.game.player.expedition.target = null;
    this.game.markSaveDirty();
  }

  locateWreck() {
    const { game } = this;
    const wreck = game.player.expedition.site(this.wreck?.site)?.wreck;
    if (!wreck || this.wreck.exact || flatDistance(game.player.pos, wreck) > 22) return false;
    this.wreck = { ...this.wreck, ...location(game.world, wreck.x, wreck.y, wreck.z), exact: true };
    this.selectedMarker = 'wreck';
    game.player.expedition.target = null;
    game.markSaveDirty();
    game.ui.toast('提灯照出了沉船残骸，已标记准确位置。');
    return true;
  }

  validFacility(point) {
    const { game } = this;
    return point && point.name === game.world.name && game.world.getBlock(point.x, point.y, point.z) === point.id &&
      Math.hypot(game.player.pos.x - point.x - 0.5, game.player.pos.y - point.y, game.player.pos.z - point.z - 0.5) < 7;
  }

  markCamp(point) {
    if (!this.validFacility(point) || point.id !== B.camp_map) return false;
    this.marker = location(this.game.world, point.x, point.y, point.z);
    this.selectedMarker = 'camp-map';
    this.game.player.expedition.target = null;
    this.game.markSaveDirty();
    return true;
  }

  resupply(slots) {
    const { game } = this;
    const index = slots.findIndex((item) => item?.def?.food > 0 && game.player.eatFieldFood(item.key, item.def.food, true));
    if (index < 0) {
      game.ui.toast('储粮柜里没有当前可用的补给。');
      return false;
    }
    const stack = slots[index];
    if (--stack.count <= 0) slots[index] = null;
    game.markSaveDirty();
    game.audio.eat();
    return true;
  }

  repairable() {
    const { inventory } = this.game;
    return [...inventory.slots, ...inventory.armor].filter((stack) => stack?.durability > 0 && toolMaterial[stack.key.split('_')[0]]);
  }

  repair(kind, supplied = false) {
    const { game } = this;
    const worn = [...game.inventory.slots, ...game.inventory.armor].filter((stack) => stack?.durability > 0);
    const stack = worn.find((item) => item.key === kind);
    if (!stack) return false;
    const name = stack.key.split('_')[0];
    const material = toolMaterial[name];
    if (!material || !supplied && game.inventory.remove(material, 1) !== 1) {
      game.ui.toast(material ? `修补需要${getDef(material).cn} × 1` : '这件物品暂时无法修补。');
      return false;
    }
    stack.durability = Math.max(0, stack.durability - Math.ceil(stack.def.durability / 2));
    game.inventory.dirty = true;
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.click();
    return true;
  }

  roadCandidates(camp) {
    const exp = this.game.player.expedition;
    const nearby = (radius) => exp.nearby(camp.x, camp.z, radius).filter((site) => flatDistance(camp, site) <= radius && site.id !== camp.id);
    let choices = nearby(480);
    if (new Set(choices.map((site) => site.biome)).size < 2) choices = nearby(720);
    return choices;
  }

  startProject(camp, posts) {
    if (this.project || camp?.type !== 'camp' || !this.atRoadSite(camp) || posts?.length !== 2) return false;
    const choices = this.roadCandidates(camp);
    const [first, second] = posts.map((id) => choices.find((site) => site.id === id));
    if (!first || !second || first.biome === second.biome) return false;
    this.project = { camp: camp.id, posts: [first.id, second.id], done: false };
    this.game.markSaveDirty();
    return true;
  }

  branchOptions(camp) {
    if (!this.project?.done || this.project.camp !== camp?.id) return {};
    if (this.branchChoices) return this.branchChoices;
    const choices = {};
    for (const radius of [384, 896]) {
      const sites = this.game.player.expedition.nearby(camp.x, camp.z, radius).filter((site) =>
        site.id !== camp.id && !this.project.posts.includes(site.id) && flatDistance(site, camp) <= radius);
      choices.fish ??= sites.find((site) => site.type === 'harbor');
      choices.smith ??= sites.find((site) => ['tower', 'ruins', 'grove'].includes(site.type) && site.y >= SEA_LEVEL + 14);
      if (choices.fish && choices.smith) break;
    }
    this.branchChoices = choices;
    return choices;
  }

  chooseBranch(camp, kind) {
    if (!this.project?.done || this.project.branch || camp?.id !== this.project.camp || !this.atRoadSite(camp)) return false;
    const site = this.branchOptions(camp)[kind];
    if (!site) return false;
    this.project.branch = { kind, site: site.id, open: false };
    this.selectedMarker = 'road-branch';
    this.game.player.expedition.target = null;
    this.game.markSaveDirty();
    return true;
  }

  roadStops() {
    const { posts, branch } = this.project;
    return branch ? [...posts, branch.site] : posts;
  }

  openBranch(site) {
    const branch = this.project?.branch;
    if (!branch || branch.open || site?.id !== branch.site || !this.atRoadSite(site) || !this.hasPost(site)) return false;
    branch.open = true;
    branch.openDay = Math.floor(this.game.daynight.time);
    this.game.markSaveDirty();
    this.game.ui.toast(`${ROAD_BRANCHES[branch.kind].name}已通车。`);
    return true;
  }

  deliverFish() {
    const { game, project } = this;
    const branch = project?.branch;
    const day = Math.floor(game.daynight.time);
    if (branch?.kind !== 'fish' || !branch.open || day <= (branch.deliveryDay ?? branch.openDay) ||
        game.world.name !== 'overworld' || !this.hasPost(game.player.expedition.site(branch.site))) return false;
    const camp = game.player.expedition.site(project.camp);
    const depot = this.depot(camp);
    if (!depot || game.ui.openPanelName === 'chest') return false;
    const slots = (game.world.getTileEntity(depot.x, depot.y, depot.z) ?? []).map((stack) => stack?.clone() ?? null);
    const fish = new ItemStack('reed_perch', 2);
    for (let i = 0; i < 27 && fish.count; i++) {
      const stack = slots[i];
      if (!stack?.canMerge(fish)) continue;
      const moved = Math.min(fish.count, stack.maxStack - stack.count);
      stack.count += moved;
      fish.count -= moved;
    }
    if (fish.count) {
      let free = slots.findIndex((slot) => !slot);
      if (free < 0) free = slots.length;
      if (free >= 27) return false;
      slots[free] = fish;
    }
    game.world.setTileEntity(depot.x, depot.y, depot.z, slots);
    branch.deliveryDay = day;
    game.markSaveDirty();
    if (this.atRoadSite(camp)) game.ui.toast('渔港送来两尾芦纹鲈，已放进营地储粮柜。');
    return true;
  }

  branchRepair(site, key) {
    const branch = this.project?.branch;
    const day = Math.floor(this.game.daynight.time);
    if (branch?.kind !== 'smith' || !branch.open || branch.repairDay === day || site?.id === this.project.camp ||
        !this.roadLinked(site) || !this.atRoadSite(site) || !this.hasPost(this.game.player.expedition.site(branch.site))) return false;
    if (!this.repair(key, true)) return false;
    branch.repairDay = day;
    this.game.markSaveDirty();
    return true;
  }

  hasPost(site) {
    const { world } = this.game;
    for (const p of this.facilities.values()) {
      if (p.name !== 'overworld' || p.id !== B.trail_post || flatDistance(p, site) > 15) continue;
      const loaded = world.name === p.name && world.getChunk(p.x >> 4, p.z >> 4);
      if (!loaded || world.getBlock(p.x, p.y, p.z) === B.trail_post) return true;
    }
    return false;
  }

  depot(site) {
    if (!site) return null;
    const { world } = this.game;
    for (const p of this.facilities.values()) {
      if (p.name !== 'overworld' || p.id !== B.camp_larder || flatDistance(p, site) > 16) continue;
      if (world.getChunk(p.x >> 4, p.z >> 4) && world.getBlock(p.x, p.y, p.z) !== B.camp_larder) continue;
      return p;
    }
    return null;
  }

  roadLinked(site) {
    if (!site || !this.project?.done || this.game.world.name !== 'overworld') return false;
    if (this.project.camp === site.id) return !!this.depot(site);
    const branch = this.project.branch;
    return (this.project.posts.includes(site.id) || branch?.open && branch.site === site.id) && this.hasPost(site);
  }

  roadSupply(site) {
    if (!this.roadLinked(site) || site.id === this.project.camp || !this.atRoadSite(site)) return false;
    return this.shipSupply(this.project.camp, `road:${site.id}`, roadService(site).reserve);
  }

  atRoadSite(site) {
    const { world, player } = this.game;
    return world.name === 'overworld' && !player.dead && flatDistance(player.pos, site) <= 16 && Math.abs(player.pos.y - site.y) <= 23;
  }

  useRoadService(site, item) {
    if (!this.roadLinked(site) || site.id === this.project.camp || !this.atRoadSite(site)) return false;
    const { game } = this;
    const day = Math.floor(game.daynight.time);
    const key = `road-service:${site.id}`;
    if (this.tallies[key] === day) return false;
    const { kind } = roadService(site);
    if (kind === 'workshop') {
      if (!this.repair(item)) return false;
    } else if (kind === 'survey') {
      if (!game.player.expedition.revealNearby(site, 496).length) {
        game.ui.toast('这座驿站附近的地标已经测绘完成。');
        return false;
      }
      game.ui.toast('驿站在地图上标出了一处未探明的地标。');
    } else return false;
    this.tallies[key] = day;
    game.markSaveDirty();
    return true;
  }

  shipSupply(origin, claim, reserve = 4) {
    const { game } = this;
    const day = Math.floor(game.daynight.time);
    if (this.tallies[claim] === day) { game.ui.toast('这里今天已经领取补给。'); return false; }
    const depot = this.depot(game.player.expedition.site(origin));
    const slots = depot && game.world.getTileEntity(depot.x, depot.y, depot.z);
    const index = slots?.findIndex((s) => s?.def?.food >= 5);
    if (index === undefined || index < 0) { game.ui.toast('营地储粮柜缺少可以送出的口粮。'); return false; }
    const item = slots[index].clone(1);
    if (game.inventory.addStack(item)) { game.ui.toast('背包装不下这份驿站补给。'); return false; }
    const next = slots.map((s) => s?.clone() ?? null);
    if (--next[index].count === 0) next[index] = null;
    game.world.setTileEntity(depot.x, depot.y, depot.z, next);
    this.tallies[claim] = day;
    game.player.travelReserve = Math.min(20, game.player.travelReserve + reserve);
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.pickup();
    return true;
  }

  finishProject(site) {
    const { game, project } = this;
    if (!project || project.done || site?.id !== project.camp) return false;
    if (!project.posts.every((id) => this.hasPost(game.player.expedition.site(id)))) return false;
    const storage = [...this.facilities.values()].find((p) => p.name === 'overworld' && p.id === B.camp_larder &&
      flatDistance(p, site) <= 16 && game.world.getBlock(p.x, p.y, p.z) === B.camp_larder);
    if (!storage) { game.ui.toast('先在营地附近建一个储粮柜。'); return false; }
    const slots = game.world.getTileEntity(storage.x, storage.y, storage.z) ?? [];
    const supplies = [['bread', 4], ['torch', 4]];
    if (!supplies.every(([key, n]) => slots.reduce((sum, stack) => sum + (stack?.key === key ? stack.count : 0), 0) >= n)) {
      game.ui.toast('在储粮柜中放入 4 个面包和 4 支火把。');
      return false;
    }
    if (!this.award('road-complete', [['diamond', 2], ['bread', 8]])) return false;
    const remaining = slots.map((s) => s?.clone() ?? null);
    for (const [key, count] of supplies) {
      let left = count;
      for (const [index, stack] of remaining.entries()) {
        if (!stack || stack.key !== key || left <= 0) continue;
        const take = Math.min(stack.count, left);
        stack.count -= take;
        left -= take;
        if (!stack.count) remaining[index] = null;
      }
    }
    game.world.setTileEntity(storage.x, storage.y, storage.z, remaining);
    project.done = true;
    game.markSaveDirty();
    return true;
  }
}

export function facilityLabel(id) { return FACILITIES.get(id); }

