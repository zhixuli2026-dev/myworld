import { B, getDef } from './blocks.js';
import { BIOMES, SITES } from './world/frontier.js';
import { START, FROST_Z } from './world/glacier.js';
import { SEA_LEVEL } from './world/chunk.js';
import { EXPEDITIONS, WAYFARER_TRADES, siteName } from './expedition.js';
import { BEARINGS } from './journey.js';
import { PATHS, ROAD_BRANCHES, STARTER_ROUTES, facilityLabel, roadService } from './fieldwork.js';
import { featureClue } from './world/frontier-sites.js';
import { planRoutes } from './route-planner.js';
import { loadRate, travelLoad } from './world-rules.js';

const $ = (id) => document.getElementById(id);
const SIZE = 128;
const LEGACY = ['meadow', 'forest', 'dunes', 'summit', 'taiga'];
const compass = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
const angleTo = (dx, dz) => Math.atan2(dx, -dz);
const bearing = (angle) => compass[(Math.round(angle / (Math.PI / 4)) + 8) % 8];
const itemName = (item) => getDef(item)?.cn || item;

function button(label, run) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.onclick = run;
  return el;
}

function row(title, description) {
  const el = document.createElement('li');
  const copy = document.createElement('div');
  const h = document.createElement('strong');
  h.textContent = title;
  const p = document.createElement('small');
  p.textContent = description;
  copy.append(h, p);
  el.append(copy);
  return el;
}

export class ExpeditionUI {
  constructor(game) {
    this.game = game;
    this.panel = $('expedition-panel');
    this.terrain = document.createElement('canvas');
    this.terrain.width = this.terrain.height = SIZE;
    this.span = 512;
    this.focusHome = false;
    this.nextHud = 0;
    $('expedition-close').onclick = () => this.close();
    $('expedition-toggle').onclick = () => this.open();
    $('expedition-home').onclick = () => {
      this.focusHome = !this.focusHome;
      this.render();
    };
    $('expedition-span').onchange = (event) => {
      this.span = +event.target.value;
      this.render();
    };
    $('expedition-map').addEventListener('click', (event) => {
      if (!this.mapKey) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      const { minX, minZ, step } = this.mapKey;
      const x = minX + ((event.clientX - bounds.left) / bounds.width) * step * SIZE;
      const z = minZ + ((event.clientY - bounds.top) / bounds.height) * step * SIZE;
      const hitRadius = (12 / bounds.width) * this.span;
      const { spawn } = game.player;
      const marker = game.fieldwork.mapMarkers().find((m) => Math.hypot(x - m.x, z - m.z) <= hitRadius / 1.5);
      const site = this.expedition.nearby(x, z, 128).map((entry) => this.expedition.mapPoint(entry))
        .find((entry) => Math.hypot(x - entry.x, z - entry.z) <= hitRadius);
      if (marker) this.trackField(marker.id);
      else if (Math.hypot(x - spawn.x, z - spawn.z) <= hitRadius) this.setTarget('home');
      else if (site) this.setTarget(site.id);
    });
    this.panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const controls = [...this.panel.querySelectorAll('button:not(:disabled), select, summary')].filter((el) => el.getClientRects().length);
      const endpoint = event.shiftKey ? controls.at(0) : controls.at(-1);
      if (document.activeElement === endpoint) {
        event.preventDefault();
        (event.shiftKey ? controls.at(-1) : controls.at(0)).focus();
      }
    });
  }

  get expedition() { return this.game.player.expedition; }
  get overworld() { return this.game.dimManager.current === 'overworld'; }

  open(site = null, facility = null) {
    const { game } = this;
    if (!game.running || !this.overworld || game.player.dead) return;
    game.ui.close();
    this.station = site;
    this.facility = facility;
    const notes = $('expedition-fieldwork');
    notes.open = !!facility || !game.fieldwork.route || site?.type === 'camp' || game.siteSurveys.hasClue(site) || game.fieldwork.roadLinked(site) ||
      game.journeyPlay.services(site).length > 0 || !!game.worldEvents.active.rescue || !!game.worldEvents.crossing.active || !!game.daily;
    this.receiverBearing = 0;
    this.focusHome = false;
    game.ui.openPanelName = 'expedition';
    game.ui.pauseForPanel();
    this.panel.style.display = 'flex';
    this.render();
    $('expedition-close').focus();
    if (facility) notes.scrollIntoView({ block: 'nearest' });
    else if (site && game.touch.active && !$('expedition-journey').hidden) {
      $('expedition-journey').scrollIntoView({ block: 'nearest' });
    }
  }

  close() {
    this.game.ui.close();
    this.station = null;
    this.facility = null;
    this.game.resumeControls();
  }

  setTarget(id) {
    this.expedition.target = this.expedition.target === id ? null : id;
    this.game.fieldwork.selectedMarker = null;
    this.game.markSaveDirty();
    this.updateHud();
    this.render();
    this.panel.querySelector(`[data-track="${id}"]`)?.focus();
  }

  trackField(id) {
    this.game.fieldwork.track(id);
    this.updateHud();
    this.render();
    document.getElementById(`field-${id}`)?.focus();
  }

  destination() {
    const target = this.expedition.target;
    if (target === 'home') return this.game.player.spawn;
    const site = this.expedition.site(target);
    return site ? this.expedition.mapPoint(site) : this.game.fieldwork.target();
  }

  navigationFor(destination) {
    if (!destination) { this.navigation = null; return null; }
    const { game } = this;
    const { pos } = game.player;
    const key = `${Math.floor(pos.x / 12)},${Math.floor(pos.z / 12)}:${destination.x},${destination.z}:${Math.floor(game.daynight.time * 25)}`;
    if (key === this.navigation?.key) return this.navigation;
    const terrain = (x, z) => game.world.gen.terrainAt?.(x, z) ?? { height: game.world.gen.heightAt(x, z) };
    const weather = (x, z) => game.frontierSky?.at(game.world, x, z, game.daynight.time + Math.hypot(pos.x - x, pos.z - z) / 2600);
    this.navigation = { key, x: destination.x, z: destination.z, paths: planRoutes(pos, destination, terrain, weather) };
    return this.navigation;
  }

  activeRoute(destination) {
    const nav = this.navigation;
    if (!destination || !nav || destination.x !== nav.x || destination.z !== nav.z) return null;
    const mode = nav.paths.find((path) => path.id === this.expedition.routeMode && !path.unavailable);
    return mode ?? nav.paths[1];
  }

  updateHud() {
    const { game } = this;
    const shown = this.overworld && !game.player.dead;
    $('expedition-toggle').hidden = !shown;
    $('expedition-hud').hidden = !shown;
    if (!shown) return;
    const { pos, spawn, yaw } = game.player;
    const gen = game.world.gen;
    const terrain = gen.terrainAt?.(pos.x, pos.z);
    const current = terrain?.biome ?? LEGACY[gen.biomeAt(pos.x, pos.z)];
    const target = this.expedition.target;
    const destination = this.destination();
    const line = $('expedition-bearing');
    const arrow = $('expedition-needle');
    arrow.hidden = !destination;
    if (destination) {
      const route = this.activeRoute(destination);
      const next = route?.points.reduce((best, point, index) => {
        const distance = Math.hypot(point.x - pos.x, point.z - pos.z);
        return distance < best.distance ? { index, distance } : best;
      }, { index: 0, distance: Infinity });
      const waypoint = next?.distance < 30 ? route.points[Math.min(next.index + 1, route.points.length - 1)] : destination;
      const dx = waypoint.x - pos.x, dz = waypoint.z - pos.z;
      const angle = angleTo(dx, dz);
      arrow.style.transform = `rotate(${angle + yaw}rad)`;
      const name = target === 'home' ? '出生点' : destination.label ?? siteName(destination);
      const distance = Math.hypot(destination.x - pos.x, destination.z - pos.z);
      if (destination.surveyId && destination.approximate && distance <= destination.range.radius) {
        arrow.hidden = true;
        line.textContent = `${name} · 已到搜索区，${destination.kind === 'ridge' ? '寻找堆石和测绘桩' : '寻找绳结漂木和红浮标'}`;
      } else line.textContent = `${name} · ${bearing(angle)} ${Math.round(distance)} 格${destination.approximate ? '（大致）' : ''}`;
    } else {
      const weather = { fog: '浓雾', rain: '降雨', snow: '降雪' }[game.frontierSky?.kind];
      line.textContent = weather ? `${BIOMES[current].name} · ${weather}` : BIOMES[current].name;
    }
  }

  tick(dt) {
    this.nextHud -= dt;
    if (this.nextHud > 0) return;
    this.nextHud = 0.16;
    if (this.overworld && this.expedition.observe(this.game.player.pos)) this.game.markSaveDirty();
    this.updateHud();
  }

  render() {
    const { game } = this;
    const { pos, spawn } = game.player;
    const center = this.focusHome ? spawn : pos;
    const step = this.span / SIZE;
    const cx = Math.floor(center.x / step) * step;
    const cz = Math.floor(center.z / step) * step;
    const minX = cx - this.span / 2, minZ = cz - this.span / 2;
    const seen = this.expedition.nearby(cx, cz, this.span / 2);
    this.expedition.observe(pos);
    this.navigationFor(this.destination());
    this.drawMap(minX, minZ, step, seen);
    $('expedition-home').textContent = this.focusHome ? '回到当前位置' : '查看出生点';
    $('expedition-location').textContent = `X ${Math.floor(pos.x)} · Z ${Math.floor(pos.z)} · 世界 ${game.dimManager.seed}`;
    $('expedition-heading').textContent = this.station ? siteName(this.station) : '远行图册';
    $('expedition-clue').textContent = this.station ? `信标已登记。长途传送消耗更多行程余力，商路可减少消耗。${featureClue(this.station)}` :
      game.world.gen.siteInRegion ? '未勘察地区只显示地貌和大致位置。接近地标后会标出准确位置。' : '旧世界保留原有地貌。可查看地形并追踪出生点。';
    this.renderJourney();
    this.renderFieldwork();

    const sites = $('expedition-sites');
    const previousScroll = sites.scrollTop;
    sites.replaceChildren();
    const home = row('出生点', `X ${Math.floor(spawn.x)} · Z ${Math.floor(spawn.z)}`);
    home.append(this.trackButton('home'));
    sites.append(home);
    const nearby = seen.slice(0, 8);
    const trackedSite = this.expedition.site(this.expedition.target);
    if (trackedSite && !nearby.some((site) => site.id === trackedSite.id)) nearby.unshift(trackedSite);
    const destinations = this.station ? [...this.expedition.visited]
      .map((id) => this.expedition.site(id))
      .filter((site) => site.id !== this.station.id)
      .sort((a, b) => Math.hypot(a.x - pos.x, a.z - pos.z) - Math.hypot(b.x - pos.x, b.z - pos.z)) : [];
    for (const site of [...destinations, ...nearby.filter((site) => !destinations.some((d) => d.id === site.id))]) {
      const point = this.expedition.mapPoint(site);
      const distance = Math.round(Math.hypot(pos.x - point.x, pos.z - point.z));
      const surveyed = this.expedition.visited.has(site.id);
      const el = row(siteName(site), `${surveyed ? '已登记' : point.approximate ? SITES[site.type].clue : this.siteClue(site)} · ${point.approximate ? '约 ' : ''}${distance} 格`);
      if (this.station && surveyed && site.id !== this.station.id) {
        el.append(button('传送', () => this.travel(site)));
        const cost = document.createElement('small');
        cost.textContent = `饱食 2 · 余力 ${this.travelCost(site)}`;
        el.firstElementChild.append(cost);
      } else {
        el.append(this.trackButton(site.id));
      }
      sites.append(el);
    }
    sites.scrollTop = previousScroll;

    const count = this.expedition.surveyedKinds;
    $('expedition-progress').textContent = `${count} / ${Object.keys(SITES).length} 类地标已登记`;
    const tasks = $('expedition-tasks');
    tasks.replaceChildren();
    for (const task of EXPEDITIONS) {
      const el = row(task.name, `登记 ${task.count} 类地标 · ${itemName(task.item)} × ${task.amount}`);
      const claimed = this.expedition.claimed.has(task.count);
      const complete = count >= task.count;
      const action = button(claimed ? '已领取' : complete ? '领取' : '未达成', () => {
        if (!this.expedition.claim(task, game.inventory)) {
          game.ui.toast('背包空间不足');
          return;
        }
        game.markSaveDirty();
        game.ui.updateHotbar();
        game.audio.levelup();
        this.render();
        $('expedition-close').focus();
      });
      action.disabled = claimed || !complete;
      el.append(action);
      tasks.append(el);
    }
    const trades = $('expedition-trades');
    trades.replaceChildren();
    $('expedition-trade-section').hidden = this.station?.type !== 'camp';
    if (this.station?.type === 'camp') {
      for (const trade of WAYFARER_TRADES) {
        const available = game.inventory.countOf(trade.item);
        const el = row(`${itemName(trade.reward)} × ${trade.quantity}`, `需要 ${itemName(trade.item)} × ${trade.amount} · 持有 ${available}`);
        const exchange = button('交换', () => this.trade(trade));
        exchange.disabled = available < trade.amount;
        el.append(exchange);
        trades.append(el);
      }
    }
  }

  siteClue(site) { return featureClue(site) || SITES[site.type].clue; }

  renderFieldwork() {
    const { game, facility, station } = this;
    const field = game.fieldwork;
    const panel = $('fieldwork-actions');
    const focused = panel.contains(document.activeElement) ? document.activeElement.id : null;
    panel.replaceChildren();
    const group = (title) => {
      const heading = document.createElement('h3');
      heading.textContent = title;
      const list = document.createElement('ul');
      panel.append(heading, list);
      return list;
    };
    const action = (id, label, run, disabled = false) => {
      const el = button(label, () => { run(); this.updateHud(); this.render(); });
      el.id = `field-${id}`;
      el.disabled = disabled;
      return el;
    };
    if (game.daily) {
      const daily = group('今日远行');
      const score = game.daily.result;
      const el = score ? row(`完成 · ${score.score} 分`, `耗时 ${score.seconds} 秒 · 死亡 ${score.deaths} 次`) :
        row(game.daily.title, game.daily.progress());
      if (!score && station?.id === game.daily.home) el.append(action('daily-complete', '交付', () => game.daily.complete(station), !game.daily.objectiveReady));
      daily.append(el);
    }
    if (this.navigation) {
      const paths = group('路线与补给');
      for (const path of this.navigation.paths) {
        const labels = [`${path.length} 格`, `爬升 ${path.climb} 格`];
        if (path.water) labels.push(`水路 ${path.water} 格`);
        if (path.weather.length) labels.push(`预计遇到${path.weather.join('、')}`);
        const cargo = loadRate(travelLoad(game.inventory, game.rules));
        const boating = path.id === 'water' ? path.water : 0;
        labels.push(`余力约 ${Math.ceil((path.length - boating) * 0.046 * cargo + boating * 0.029)}`);
        const el = row(path.label, path.unavailable ? '沿途没有足够长的连通水面' : labels.join(' · '));
        const selected = this.activeRoute(this.destination())?.id === path.id;
        el.append(action(`plan-${path.id}`, selected ? '使用中' : '采用', () => {
          this.expedition.routeMode = path.id;
          game.markSaveDirty();
        }, path.unavailable || selected));
        paths.append(el);
      }
    }
    if (field.validFacility(facility)) {
      const list = group(facilityLabel(facility.id));
      if (facility.id === B.camp_map) {
        const el = row('标记补给点', '在图册保留这面地图墙的坐标。');
        el.append(action('mark-camp', '设为营地', () => field.markCamp(facility)));
        list.append(el);
        if (game.rules.campProject) {
          const camp = row('自建补给营地', field.builtCamp ? '已完成，地点已记入地图。' : '在地图墙 12 格内绑定一张有屋顶的床，再放置储粮柜、修装台与回声警铃。');
          if (!field.builtCamp) camp.append(action('build-camp', '登记营地', () => field.campBuild(facility)));
          list.append(camp);
        }
      } else if (facility.id === B.camp_workshop) {
        if (field.skilled('farm')) {
          const kitchen = row('作物制粮', '用小麦 × 2 与胡萝卜或马铃薯 × 1 制作耐存行粮 × 2。');
          kitchen.append(action('pack-rations', '制作', () => field.packRations(facility)));
          list.append(kitchen);
        }
        if (field.canUseRoute('cave')) {
          const el = row('快速冶炼', '每天一次。用煤和铁矿石各一份，直接炼出一块铁锭。');
          el.append(action('forge', '冶炼', () => field.quickSmelt(facility), field.tallies.forgeDay === Math.floor(game.daynight.time)));
          list.append(el);
        }
        const worn = new Map([...game.inventory.slots, ...game.inventory.armor]
          .filter((item) => item?.durability > 0).map((item) => [item.key, item]));
        if (!worn.size) list.append(row('装备完好', '磨损的工具和装备可以用材料修补。'));
        for (const [key, item] of worn) {
          const el = row(itemName(key), `剩余耐久 ${item.def.durability - item.durability} / ${item.def.durability}`);
          el.append(action(`repair-${key}`, '修补', () => field.repair(key)));
          list.append(el);
        }
      } else if (facility.id === B.field_bell) {
        const el = row('警戒范围 18 格', '野兽在附近搜寻时，警铃会响，画面也会提示。');
        el.append(action('bell', '试响', () => game.audio.levelup()));
        list.append(el);
      } else {
        list.append(row('商路路标', '在手记标注的目的地 15 格内建造，作为商路交付的一部分。'));
      }
    }
    const starts = group('出发目标');
    for (const [id, route] of Object.entries(STARTER_ROUTES)) {
      const selected = field.route === id;
      const claimed = field.claimed.has(`starter:${id}`);
      const complete = field.ready(route);
      const detail = `${route.detail} ${Math.min(route.count, field.tallies[route.event] ?? 0)} / ${route.count}`;
      const el = row(`${route.name}${selected ? ' · 当前' : ''}`, detail);
      if (selected && complete && !claimed) el.append(action(`route-${id}`, '领取补给', () => field.claimRoute()));
      else el.append(action(`route-${id}`, selected ? (claimed ? '已结算' : '重新导航') : '选择', () => field.chooseRoute(id), selected && claimed));
      starts.append(el);
    }
    const progression = group('远行熟练度');
    for (const path of PATHS) {
      const level = path.thresholds.findIndex((_, i) => !field.claimed.has(`path:${path.id}:${i}`));
      const count = field.tallies[path.id] ?? 0;
      const detail = level < 0 ? '已领完全部奖励' : `${path.action} ${count} / ${path.thresholds[level]} · ${itemName(path.rewards[level][0])} × ${path.rewards[level][1]}`;
      const el = row(path.name, detail);
      if (level >= 0 && count >= path.thresholds[level]) el.append(action(`path-${path.id}`, '领取', () => field.claimPath(path, level)));
      progression.append(el);
    }
    if (field.skilled('survey')) {
      const el = row('勘察浅水渡口', '侦察附近浅水和能上岸的两侧河岸，把一处可涉水的渡口记到地图。');
      el.append(action('survey-ford', '标记渡口', () => field.surveyFord()));
      progression.append(el);
    }
    if (field.skilled('track')) progression.append(row('辨识野兽活动边界', '调查踪迹后，图册会显示野兽活动范围。可沿外缘调整路线。'));
    if (field.skilled('farm')) progression.append(row('作物制粮', '在修装台用作物制作耐存行粮。'));

    const crossing = game.worldEvents.crossing;
    if (crossing.active) {
      const list = group('途中受阻');
      const { active } = crossing;
      const remaining = Math.max(0, Math.ceil((active.readyAt - game.daynight.time) * 600));
      const el = row('雨后受阻的渡口', '水势上涨，有一批商货搁浅。修桥可带走整批，改道只取轻便物资，也可以等水势缓和。');
      for (const [id, label] of [['bridge', '修桥'], ['detour', '改道'], ['wait', '等水势缓和']]) {
        el.append(action(`crossing-${id}`, label, () => crossing.select(id)));
      }
      list.append(el);
      const info = active.plan === 'bridge' ? `补齐两岸之间的 ${active.cells.length} 格，再去对岸取货。` :
        active.plan === 'detour' ? '追踪对岸，经陆路或水路到达后取走随身能带的补给。' :
          remaining ? `离水势缓和还有约 ${remaining} 秒游戏时间。可以先去休整。` : '水势已缓和，到原来的河岸取货。';
      const status = row('当前方案', info);
      status.append(action('crossing-complete', '取货', () => crossing.complete(), !crossing.ready()));
      list.append(status);
    }
    if (station?.type === 'harbor' || game.inventory.countOf('fishing_rod') > 0) {
      const water = group('水域探索');
      const el = row('钓鱼与沉船', '野外诱饵用于湿地，小麦种子用于夜间外海。稀有鱼咬钩后先收线，再等浮标下沉起鱼。');
      if (station?.wreck) el.append(action('mark-wreck', '标记沉船', () => field.markWreck(station)));
      water.append(el);
      for (const [id, name] of [[null, '空钩'], ['field_bait', '野外诱饵'], ['wheat_seeds', '小麦种子']]) {
        const caption = id ? `库存 ${game.inventory.countOf(id)}` : '普通渔获';
        const useBait = row(name, caption);
        useBait.append(action(`bait-${id ?? 'none'}`, field.fishingBait === id ? '已选择' : '使用',
          () => { field.fishingBait = id; game.markSaveDirty(); }, field.fishingBait === id));
        water.append(useBait);
      }
    }
    const trade = game.worldEvents.demand(station);
    if (trade) {
      const traders = group('值守旅人');
      const el = row(trade.clue, `营地库存 ${trade.count} · ${itemName(trade.item)} × ${trade.amount} 换 ${itemName(trade.reward)} × ${trade.quantity}。每天一次。`);
      el.append(action('rescue-trade', trade.spent ? '今日已交换' : '交换', () => game.worldEvents.exchange(station), trade.spent));
      traders.append(el);
    }
    const escort = game.worldEvents.active.rescue;
    if (escort && ['escort', 'wait'].includes(escort.stage)) {
      const escorts = group('护送旅人');
      const el = row(escort.stage === 'wait' ? '旅人正在等候' : '旅人正在跟随',
        escort.blockedFor > 2 ? '前方没有可落脚的路。搭桥或绕行，也可以让他等候。' : '可以临时停在营地标记、安置点或已开通的驿站。');
      el.append(action('escort-toggle', escort.stage === 'wait' ? '继续跟随' : '原地等候',
        () => game.worldEvents.commandEscort(escort.stage === 'wait' ? 'resume' : 'wait')));
      el.append(action('escort-shelter', '前往安全点', () => game.worldEvents.commandEscort('shelter')));
      el.append(action('escort-cancel', '结束护送', () => game.worldEvents.commandEscort('cancel')));
      escorts.append(el);
    }
    const survey = game.siteSurveys.offer(station);
    if (survey) {
      const list = group('地标线索');
      const status = game.siteSurveys.status(survey);
      const tracked = field.selectedMarker === `survey-${survey.site}`;
      const el = row(status.label, survey.done ? '已勘察，地点已记入地图。' : `${status.trail} ${status.clue} ${status.ready ? '现在可勘察。' : status.wait}`);
      if (!survey.done) el.append(action('survey-track', tracked ? '取消追踪' : '记下并追踪', () => game.siteSurveys.track(survey)));
      list.append(el);
    }
    if (game.world.gen.siteInRegion) {
      const road = group('修复商路');
      const project = field.project;
      if (!project) {
        const el = row('旅人的商路委托', station?.type === 'camp' ? '选择两处地貌不同的地标。水运站补 8 点余力，修装站能修装备，测绘站能标出未知地标。' : '在旅人营地的信标选择两处驿站。');
        if (station?.type === 'camp') {
          if (this.roadDraft?.camp !== station.id) this.roadDraft = { camp: station.id, posts: ['', ''] };
          const choices = field.roadCandidates(station);
          const { posts } = this.roadDraft;
          if (new Set(choices.map((site) => site.biome)).size >= 2) {
            for (let index = 0; index < posts.length; index++) {
              const select = document.createElement('select');
              select.id = `field-road-stop-${index + 1}`;
              select.className = 'road-stop-choice';
              select.setAttribute('aria-label', `第 ${index + 1} 处驿站`);
              select.add(new Option(`选择第 ${index + 1} 处驿站`, ''));
              const other = choices.find((site) => site.id === posts[1 - index]);
              for (const site of choices) {
                const distance = Math.round(Math.hypot(site.x - station.x, site.z - station.z));
                const option = new Option(`${siteName(site)} · ${BIOMES[site.biome].name} · ${distance} 格 · ${roadService(site).label}`, site.id);
                option.disabled = site.biome === other?.biome;
                select.add(option);
              }
              select.value = posts[index];
              select.onchange = () => { posts[index] = select.value; this.renderFieldwork(); };
              el.append(select);
            }
            el.append(action('project-start', '确认商路', () => {
              if (!field.startProject(station, posts)) game.ui.toast('请选择两处不同地貌的驿站。');
            }, !posts.every(Boolean)));
          } else {
            el.append(document.createTextNode('附近没有两处地貌不同的地标，可到其他营地接单。'));
          }
        }
        road.append(el);
      } else {
        const camp = this.expedition.site(project.camp);
        const built = project.posts.filter((id) => field.hasPost(this.expedition.site(id))).length;
        const el = row(project.done ? '商路已开通' : `路标 ${built} / 2`, project.done ? `${siteName(camp)} 已收到首批物资。` : `回到${siteName(camp)}交付。在附近储粮柜放入面包 × 4、火把 × 4。`);
        if (!project.done && station?.id === project.camp) el.append(action('project-finish', '交付', () => field.finishProject(station), built < 2));
        road.append(el);
        for (const id of project.posts) {
          const stop = this.expedition.site(id);
          if (stop) road.append(row(`${siteName(stop)} · ${roadService(stop).label}`, `${BIOMES[stop.biome].name} · ${field.hasPost(stop) ? '已立路标' : '在地标 15 格内立路标'}`));
        }
        const branch = project.branch;
        if (project.done && !branch) {
          if (station?.id === camp.id) {
            const options = field.branchOptions(camp);
            for (const [kind, info] of Object.entries(ROAD_BRANCHES)) {
              const stop = options[kind];
              if (!stop) continue;
              const choice = row(info.name, `${siteName(stop)} · ${info.service} 两条支线只能选一条。`);
              choice.append(action(`branch-${kind}`, '选定并追踪终点', () => field.chooseBranch(camp, kind)));
              road.append(choice);
            }
          } else road.append(row('商路扩建', '回到接单营地的信标，选择渔港或山地工坊。'));
        } else if (branch) {
          const info = ROAD_BRANCHES[branch.kind], stop = this.expedition.site(branch.site);
          let detail = `${siteName(stop)} · 在终点 15 格内立路标，然后在终点信标开通。`;
          if (branch.open) {
            detail = info.service;
            if (branch.kind === 'fish') {
              const today = Math.floor(game.daynight.time);
              detail += branch.deliveryDay === today ? ' 今天的鱼已送达。' : today === branch.openDay ? ' 明天首送。' : ' 请保留终点路标，并在营地储粮柜留出空间。';
            }
          }
          const progress = row(info.name, detail);
          if (!branch.open && station?.id === stop.id) progress.append(action('branch-open', '开通支线', () => field.openBranch(stop), !field.hasPost(stop)));
          road.append(progress);
        }
        if (field.roadLinked(station) && station.id !== camp.id) {
          const service = roadService(station);
          const day = Math.floor(game.daynight.time);
          const supply = row(service.kind === 'dock' ? '水运补给' : '沿途补给', `从营地储粮柜调一份口粮，补充 ${service.reserve} 点行程余力。每日一次。`);
          supply.append(action('road-supply', '领取', () => field.roadSupply(station), field.tallies[`road:${station.id}`] === day));
          road.append(supply);
          const used = field.tallies[`road-service:${station.id}`] === day;
          if (branch?.open && branch.kind === 'smith') {
            const worn = [...new Set(field.repairable().map((stack) => stack.key))];
            const present = field.hasPost(this.expedition.site(branch.site));
            const detail = !present ? '先恢复工坊终点的路标。' : branch.repairDay === day ? '巡修匠今天已经修过一件装备。' :
              worn.length ? '选一件磨损的行装，工坊承担材料。' : '行装完好，今日的修装次数仍可使用。';
            const workshop = row('巡修匠', detail);
            for (const key of worn) workshop.append(action(`branch-repair-${key}`, itemName(key), () => field.branchRepair(station, key), !present || branch.repairDay === day));
            road.append(workshop);
          }
          if (service.kind === 'survey') {
            const survey = row('查阅驿站地图', '标出附近一处未探明的地标。每日一次。');
            survey.append(action('road-survey', '测绘', () => field.useRoadService(station), used));
            road.append(survey);
          }
          if (service.kind === 'workshop') {
            const worn = [...new Set(field.repairable().map((stack) => stack.key))];
            const workshop = row('修补行装', used ? '今天已经使用。' : '自带一份修补材料，恢复装备一半的最大耐久。每日一次。');
            for (const key of worn) workshop.append(action(`road-repair-${key}`, itemName(key), () => field.useRoadService(station, key), used));
            road.append(workshop);
          }
        }
      }
    }
    const services = game.journeyPlay.services(station);
    if (services.length) {
      const list = group('信标主线服务');
      const day = Math.floor(game.daynight.time);
      if (services.includes('survey')) {
        const el = row('信号测绘', '用修好的天线定位附近三处未知地标，每天一次。');
        el.append(action('journey-survey', '开始测绘', () => game.journeyPlay.surveyFrom(station), this.expedition.journey.lastSurvey === day));
        list.append(el);
      }
      for (const kind of services.filter((service) => service !== 'survey')) {
        const el = row(kind === 'freight' ? '港口补给运输' : '地窟巡路补给站', '向接单营地调一份口粮。每日一次。');
        el.append(action(`journey-${kind}`, '领取', () => game.journeyPlay.claimStationSupply(station, kind),
          field.tallies[`story:${kind}:${station.id}`] === day));
        list.append(el);
      }
    }
    const markers = field.mapMarkers();
    if (markers.length) {
      const list = group('地图标记');
      for (const marker of markers) {
        const coords = marker.approximate ? '' : `X ${Math.floor(marker.x)} · Z ${Math.floor(marker.z)}`;
        const radius = marker.surveyId ? '搜索半径' : '活动半径';
        const el = row(marker.label, [marker.clue, marker.range && `${radius}约 ${marker.range.radius} 格。`, coords].filter(Boolean).join(' '));
        const control = button(field.selectedMarker === marker.id ? '追踪中' : '追踪', () => this.trackField(marker.id));
        control.id = `field-${marker.id}`;
        control.setAttribute('aria-pressed', String(field.selectedMarker === marker.id));
        el.append(control);
        if (marker.surveyId && !game.siteSurveys.notes.get(marker.surveyId).done) {
          el.append(action(`precision-${marker.surveyId}`, marker.approximate ? '显示精确位置' : '只看搜索范围',
            () => game.siteSurveys.setPrecision(marker.surveyId, marker.approximate)));
        }
        list.append(el);
      }
    }
    if (focused) {
      const previous = document.getElementById(focused);
      (previous && !previous.disabled ? previous : $('expedition-fieldwork').querySelector('summary')).focus({ preventScroll: true });
    }
  }

  renderJourney() {
    const { game, station } = this;
    const story = this.expedition.journey;
    const section = $('expedition-journey');
    section.hidden = !game.world.gen.siteInRegion;
    if (section.hidden) return;
    const title = $('journey-title');
    const copy = $('journey-copy');
    const actions = $('journey-actions');
    const signal = $('journey-signal');
    actions.replaceChildren();
    signal.hidden = true;
    title.textContent = '失联的信标';
    const track = (site) => {
      if (!site) return;
      actions.append(button(`追踪${siteName(site)}`, () => {
        this.expedition.target = site.id;
        game.markSaveDirty();
        this.updateHud();
        this.render();
        $('expedition-close').focus();
      }));
    };
    const apply = (action) => {
      if (!action()) return;
      game.markSaveDirty();
      this.updateHud();
      this.render();
      $('expedition-close').focus();
    };
    if (story.stage === 'offer') {
      copy.textContent = '巡路队的信号在山里断了。营地有两条线索，想接这单，先去找旅人。';
      if (station?.type === 'camp') {
        copy.textContent = '巡路队没有回来。山上的接收器还能用，码头也有人瞧见过漂流信筒。任选一条，帮我们找回他们的记录。';
        actions.append(button('接下委托', () => apply(() => story.start(station))));
      } else {
        track(this.expedition.site('0,0'));
      }
      return;
    }
    if (story.stage === 'lead') {
      const known = story.leads.includes(station?.id);
      if (known && station.type === 'tower') {
        copy.textContent = '转动接收器。越接近信号源，亮起的格数越多。信号达到四格时便可记录。';
        signal.hidden = false;
        const meter = $('journey-strength');
        const direction = $('journey-direction');
        const record = button('记录回声', () => apply(() => story.recordLead(station)));
        const refresh = () => {
          const strength = story.signalStrength(station, this.receiverBearing);
          meter.value = strength;
          direction.textContent = `${BEARINGS[this.receiverBearing]} · 信号 ${strength} / 4`;
          record.disabled = strength < 4;
        };
        const turn = (n) => {
          this.receiverBearing = (this.receiverBearing + n + 8) % 8;
          game.audio.click();
          refresh();
        };
        actions.append(button('向左转', () => turn(-1)), button('向右转', () => turn(1)), record);
        refresh();
      } else if (known && station.type === 'harbor') {
        copy.textContent = '信筒漂到了栈桥外。码头箱子有钓竿，向两格深的水面抛竿，等咬钩提示后收线。';
      } else {
        copy.textContent = '任选一条线索。登上瞭望塔调信号，或到潮汐码头钓回漂流信筒。';
        for (const id of story.leads) track(this.expedition.site(id));
      }
      return;
    }
    if (story.stage === 'vault') {
      if (station?.id !== story.vault) {
        copy.textContent = '线索指向一座沉阶地窟。找到石门，沿台阶下行，在密室信标处取回记录。';
        track(this.expedition.site(story.vault));
      } else if (game.journeyPlay.guard) {
        copy.textContent = '守卫已在入口等你。等待它冲刺，趁核心外露时攻击。';
        actions.append(button('返回入口挑战', () => this.close()), button('撤回挑战', () => {
          game.journeyPlay.cancelGuard();
          this.render();
        }));
      } else {
        copy.textContent = '记录就在这里。可以安静带走，也可以唤醒石壳守卫，赢了额外拿一件铁胸甲。';
        actions.append(button('取回记录', () => apply(() => story.recover(station))), button('挑战守卫', () => {
          if (game.journeyPlay.startGuard(station)) this.close();
        }));
      }
      return;
    }
    if (story.stage === 'return') {
      copy.textContent = '记录已找回。回到接单的营地交付，领取归营罗盘。';
      if (station?.id === story.camp) {
        actions.append(button('交付记录', () => apply(() => {
          if (game.journeyPlay.turnIn(station)) {
            game.ui.toast('获得归营罗盘。在主世界手持右键使用。', 4200);
            return true;
          }
          game.ui.toast('背包满了，腾出一个物品格再交付。');
          return false;
        })));
      } else {
        track(this.expedition.site(story.camp));
      }
      return;
    }
    title.textContent = '失联的信标 · 已完成';
    copy.textContent = '巡路队已从后山撤回。你带回的记录让他们找到了稳妥的归路。手持罗盘右键，保持不动 2.4 秒可返回营地，消耗 4 点饱食度。受伤或移动会中断。';
    if (station?.id === story.camp && !game.inventory.countOf('return_compass')) {
      actions.append(button('补领罗盘', () => apply(() => {
        if (game.inventory.add('return_compass', 1)) {
          game.ui.toast('背包已满。');
          return false;
        }
        game.ui.updateHotbar();
        return true;
      })));
    }
  }

  trackButton(id) {
    const tracked = this.expedition.target === id;
    const el = button(tracked ? '追踪中' : '追踪', () => this.setTarget(id));
    el.dataset.track = id;
    el.setAttribute('aria-pressed', String(tracked));
    return el;
  }

  trade(trade) {
    const { game } = this;
    const { inventory } = game;
    const old = inventory.serialize();
    if (inventory.remove(trade.item, trade.amount) !== trade.amount ||
        inventory.add(trade.reward, trade.quantity)) {
      inventory.deserialize(old);
      game.ui.toast('物资或背包空间不足');
      return;
    }
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.click();
    this.render();
    $('expedition-close').focus();
  }

  travelCost(site) {
    const length = Math.hypot(this.station.x - site.x, this.station.z - site.z);
    const field = this.game.fieldwork;
    return Math.min(12, Math.max(1, Math.ceil(length / (field.roadLinked(this.station) && field.roadLinked(site) ? 190 : 92))));
  }

  travel(site) {
    const { game } = this;
    if (!this.station || !this.expedition.visited.has(site.id) || !this.overworld) return;
    if (game.player.hunger <= 2) {
      game.ui.toast('传送需要 2 点饱食度');
      return;
    }
    const cost = this.travelCost(site);
    if (game.player.travelReserve < cost) { game.ui.toast(`这次传送需要 ${cost} 点行程余力。`); return; }
    if (!game.journeyPlay.arrive(site)) return;
    game.journeyPlay.cancelReturn();
    game.player.hunger -= 2;
    game.player.travelReserve -= cost;
    game.markSaveDirty();
    game.audio.levelup();
    game.ui.toast(`抵达 ${siteName(site)}`);
    this.updateHud();
    this.close();
  }

  drawMap(minX, minZ, step, sites) {
    const gen = this.game.world.gen;
    const canvas = $('expedition-map');
    const ctx = canvas.getContext('2d');
    if (!this.mapKey || this.mapKey.gen !== gen || this.mapKey.minX !== minX ||
        this.mapKey.minZ !== minZ || this.mapKey.step !== step || this.mapKey.revision !== this.expedition.mapRevision) {
      const colors = this.terrain.getContext('2d');
      const heights = new Int16Array(SIZE * SIZE);
      for (let z = 0; z < SIZE; z++) {
        for (let x = 0; x < SIZE; x++) {
          const wx = minX + x * step, wz = minZ + z * step;
          const t = gen.terrainAt?.(wx, wz) ?? {
            height: gen.heightAt(wx, wz),
            biome: LEGACY[gen.biomeAt(wx, wz)],
          };
          const index = z * SIZE + x;
          heights[index] = t.height;
          const shaded = x && z ? t.height - heights[index - SIZE - 1] : 0;
          const charted = this.expedition.charted(wx, wz);
          colors.fillStyle = charted ? BIOMES[t.height < SEA_LEVEL - 2 && !gen.terrainAt ? 'ocean' : t.biome].color :
            t.height < SEA_LEVEL - 1 ? '#263b46' : '#344037';
          colors.fillRect(x, z, 1, 1);
          if (shaded && charted) {
            colors.fillStyle = shaded > 0 ? '#fff8d2' : '#112e27';
            colors.globalAlpha = Math.min(0.3, Math.abs(shaded) * 0.045);
            colors.fillRect(x, z, 1, 1);
            colors.globalAlpha = 1;
          }
        }
      }
      this.mapKey = { gen, minX, minZ, step, revision: this.expedition.mapRevision };
    }
    const { width, height } = canvas;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.terrain, 0, 0, width, height);
    const project = (x, z) => [((x - minX) / this.span) * width, ((z - minZ) / this.span) * height];
    ctx.strokeStyle = '#ffffff38';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(width * i / 4, 0);
      ctx.lineTo(width * i / 4, height);
      ctx.moveTo(0, height * i / 4);
      ctx.lineTo(width, height * i / 4);
      ctx.stroke();
    }
    const { pos, spawn, yaw } = this.game.player;
    const playerPoint = project(pos.x, pos.z);
    const target = this.expedition.target;
    const field = this.game.fieldwork;
    const dest = this.destination();
    if (dest) {
      const path = this.activeRoute(dest)?.points ?? [dest];
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#fff1ac';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(...playerPoint);
      for (const point of path) ctx.lineTo(...project(point.x, point.z));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const mark = (x, z, color, size = 6) => {
      const point = project(x, z);
      ctx.save();
      ctx.translate(...point);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#162826';
      ctx.lineWidth = 2;
      ctx.fillRect(-size / 2, -size / 2, size, size);
      ctx.strokeRect(-size / 2, -size / 2, size, size);
      ctx.restore();
    };
    for (const site of sites) {
      const point = this.expedition.mapPoint(site);
      mark(point.x, point.z, target === site.id ? '#ffe391' :
        this.expedition.visited.has(site.id) ? '#b2f3c7' : point.approximate ? '#a4b092' : '#faf2dc', target === site.id ? 13 : 9);
    }
    mark(spawn.x, spawn.z, '#b9d9ff', 10);
    if(gen.glacier){
      const x=START.x,z=FROST_Z+START.z;
      const [px,pz]=project(x,z);
      if(px>=0 && px<=width && pz>=0 && pz<=height){
        mark(x,z,'#69e4ff',11);
        ctx.save();
        ctx.font='bold 13px sans-serif';
        ctx.lineWidth=3;ctx.strokeStyle='#0c2b46';ctx.fillStyle='#bbfaff';
        const anchor=Math.max(4,Math.min(width-103,px+10));
        ctx.strokeText('冰刺之地 · 起点',anchor,pz+5);
        ctx.fillText('冰刺之地 · 起点',anchor,pz+5);
        ctx.restore();
      }
    }
    if (field.project) {
      const camp = this.expedition.site(field.project.camp);
      ctx.strokeStyle = field.project.done ? '#e2f69c' : '#f3b67d';
      ctx.lineWidth = 2;
      ctx.setLineDash(field.project.done ? [] : [3, 4]);
      for (const id of field.roadStops()) {
        const site = this.expedition.site(id);
        if (id === field.project.branch?.site) ctx.setLineDash(field.project.branch.open ? [] : [3, 4]);
        ctx.beginPath();
        ctx.moveTo(...project(camp.x, camp.z));
        ctx.lineTo(...project(site.x, site.z));
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    for (const marker of field.mapMarkers()) {
      if (marker.range) {
        ctx.beginPath();
        ctx.strokeStyle = marker.color;
        ctx.lineWidth = 1.5;
        ctx.arc(...project(marker.range.x, marker.range.z), marker.range.radius / this.span * width, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (!marker.surveyId || !marker.approximate) mark(marker.x, marker.z, marker.color, field.selectedMarker === marker.id ? 14 : 9);
    }
    ctx.save();
    ctx.translate(...playerPoint);
    ctx.rotate(-yaw);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fillStyle = '#fff1ac';
    ctx.strokeStyle = '#18251c';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

