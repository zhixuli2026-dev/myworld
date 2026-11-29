import * as THREE from 'three';
import { B } from './blocks.js';
import { clearSight } from './fauna.js';
import { landmarkPoints } from './world/frontier.js';
import { TrailCrossing } from './trail-crossings.js';

const EVENTS = {
  storm: { label: '雨后露出的补给袋', clue: '沿路找被雨冲出的帆布包。', color: '#d7be8c', lifetime: 0.34, loot: [['prism_fragment', 1], ['field_bait', 2]] },
  rescue: { label: '夜里求救的旅人', clue: '带一块面包去救助，再沿可通行的路护送旅人。', color: '#efab77', lifetime: 0.48 },
  migration: { label: '山野迁徙的羊群', clue: '潜行观察并跟到觅食地，或靠近用剪刀取一份羊毛。', color: '#b9d3ac', lifetime: 0.25, loot: [['wool_item', 2], ['briar_fiber', 1]] },
};
const DEMANDS = [
  { item: 'bread', amount: 2, reward: 'reed_carapace', quantity: 2, clue: '短缺口粮', target: 6, daily: 1 },
  { item: 'torch', amount: 4, reward: 'prism_fragment', quantity: 1, clue: '夜路照明不足', target: 9, daily: 2 },
  { item: 'wheat', amount: 5, reward: 'briar_fiber', quantity: 3, clue: '要补牲口的饲料', target: 10, daily: 2 },
];
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const GAP = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export class WorldEvents {
  constructor(game) {
    this.game = game;
    this.crossing = new TrailCrossing(game);
    this.clock = 0;
    this.lastCycle = {};
    this.active = {};
    this.services = {};
    this.visuals = new Map();
    this.geometry = new THREE.BoxGeometry();
    this.light = new THREE.MeshLambertMaterial({ color: 0xffdca1, emissive: 0x432110 });
    this.brown = new THREE.MeshLambertMaterial({ color: 0x806447 });
    this.wool = new THREE.MeshLambertMaterial({ color: 0xece5cf });
    this.coat = new THREE.MeshLambertMaterial({ color: 0x496e66 });
  }

  restore(saved) {
    this.active = saved?.active ?? {};
    this.services = saved?.services ?? {};
    this.lastCycle = saved?.lastCycle ?? {};
    this.previousWeather = saved?.previousWeather ?? null;
    this.crossing.active = saved?.crossing ?? null;
    this.crossing.lastDay = saved?.crossingDay;
  }

  serialize() {
    return { active: this.active, services: this.services, lastCycle: this.lastCycle, previousWeather: this.previousWeather,
      crossing: this.crossing.active, crossingDay: this.crossing.lastDay };
  }

  standing(x, z, nearY = null) {
    const { world, fieldwork } = this.game;
    if (!world.getChunk(x >> 4, z >> 4)) return null;
    const ground = nearY === null ? world.surfaceY(x, z) + 1 : Math.floor(nearY);
    for (const dy of nearY === null ? [0] : [0, 1, -1]) {
      const y = ground + dy;
      if (fieldwork.standing(world, x, y, z)) return { x: x + 0.5, y, z: z + 0.5 };
    }
    return null;
  }

  grazingSpot(start) {
    let best = null, longest = 7;
    for (const [dx, dz] of DIRECTIONS) {
      let previous = start;
      for (let n = 1; n <= 16; n++) {
        const spot = this.standing(Math.floor(start.x) + dx * n, Math.floor(start.z) + dz * n, previous.y);
        if (!spot || (spot.y > previous.y && this.game.world.isSolid(previous.x, previous.y + 2, previous.z))) break;
        previous = spot;
        if (n > longest) { best = spot; longest = n; }
      }
    }
    return best;
  }

  create(kind) {
    const { game } = this;
    const { pos, expedition } = game.player;
    const time = game.daynight.time;
    const cycle = Math.floor(time);
    if (this.active[kind] || this.lastCycle[kind] === cycle) return false;
    const start = ((game.world.seed ^ cycle * 1559) >>> 0) % 32;
    for (let i = 0; i < 24; i++) {
      const angle = (start + i * 7) * Math.PI / 16;
      const r = 13 + (i * 7) % 17;
      const spot = this.standing(Math.floor(pos.x + Math.cos(angle) * r), Math.floor(pos.z + Math.sin(angle) * r));
      if (!spot || Math.abs(spot.y - pos.y) > 9 || game.world.getSky(Math.floor(spot.x), spot.y + 1, Math.floor(spot.z)) < 13) continue;
      const dailyEscort = game.daily?.variant === 'escort' && !game.daily.escorted;
      const camp = kind === 'rescue' ?
        (dailyEscort ? expedition.site(game.daily.home) : expedition.nearby(spot.x, spot.z, 144).find((site) => site.type === 'camp') ?? expedition.site('0,0')) : null;
      if (kind === 'rescue' && !camp) return false;
      const trail = kind === 'migration' ? this.grazingSpot(spot) : null;
      if (kind === 'migration' && !trail) continue;
      this.active[kind] = { kind, ...spot, cycle, camp: camp?.id, trail, started: time, stage: 'found' };
      this.lastCycle[kind] = cycle;
      game.markSaveDirty();
      game.ui.toast(`${EVENTS[kind].label} · 打开图册追踪`);
      game.audio.tone(kind === 'rescue' ? 470 : 235, 0.28, 'triangle', 0.1);
      return true;
    }
    return false;
  }

  tick(dt) {
    const { game } = this;
    const { player, daynight, world } = game;
    if (world.name !== 'overworld' || player.dead || !world.gen.siteInRegion) {
      for (const mesh of this.visuals.values()) mesh.visible = false;
      return;
    }
    this.clock -= dt;
    const scan = this.clock <= 0;
    if (scan) {
      this.clock = 0.55;
      game.fieldwork.deliverFish();
      const { x, y, z } = player.pos;
      const region = `${Math.floor(x / 48)},${Math.floor(z / 48)}`;
      const weather = game.frontierSky?.at(world, x, z, daynight.time);
      const exposed = world.getSky(Math.floor(x), Math.floor(y + 1.5), Math.floor(z)) === 15 && world.surfaceY(Math.floor(x), Math.floor(z)) < y + 1;
      if (this.previousWeather?.region === region && this.previousWeather.kind === 'rain' && weather !== 'rain' && exposed) {
        this.create('storm');
        this.crossing.start();
      }
      if (weather === 'rain' || exposed || this.previousWeather?.region !== region) this.previousWeather = { region, kind: weather };
      const phase = daynight.time % 1;
      if (exposed && phase > 0.77 && phase < 0.99) this.create('rescue');
      if (exposed && phase > 0.3 && phase < 0.66 && weather !== 'rain') this.create('migration');
    }
    for (const [kind, event] of Object.entries(this.active)) {
      if ((event.stage === 'found' || kind === 'migration') && daynight.time > event.started + EVENTS[kind].lifetime) {
        this.remove(kind);
        continue;
      }
      if (GAP(event, player.pos) > 46) {
        if (this.visuals.has(kind)) this.visuals.get(kind).visible = false;
        continue;
      }
      if (kind === 'migration' && event.stage === 'following' && GAP(event, player.pos) <= 14) {
        const spooked = !player.sneaking && GAP(event, player.pos) < (player.sprinting ? 9 : 4);
        if (spooked && !event.spooked) game.ui.toast('羊群停下张望。退开几步或放轻脚步，它们就会继续走。');
        event.spooked = spooked;
        if (!spooked) this.move(event, event.trail, dt, scan, 1.35);
        if (GAP(event, event.trail) <= 2.3) {
          event.stage = 'grazing';
          event.next = null;
          game.markSaveDirty();
          game.ui.toast('羊群开始低头觅食。靠近观察，可以记下迁徙路线。');
        }
      }
      if (event.stage === 'escort') {
        const gap = GAP(event, player.pos);
        const before = { x: event.x, y: event.y, z: event.z };
        if (!game.boat.riding) this.move(event, player.pos, dt, scan, 3.05);
        if (gap > 3.2 && GAP(event, before) < dt * 0.22) event.blockedFor = (event.blockedFor ?? 0) + dt;
        else event.blockedFor = 0;
        const camp = player.expedition.site(event.camp);
        const [x, y, z] = landmarkPoints(camp).arrival;
        const goal = event.safeStop ?? { x: x + 0.5, y, z: z + 0.5 };
        if (scan && GAP(event, goal) < 8 && GAP(player.pos, goal) < 10) {
          if (event.safeStop) {
            event.stage = 'wait';
            event.safeStop = null;
            event.next = null;
            game.fieldwork.selectedMarker = 'event-rescue';
            game.markSaveDirty();
            game.ui.toast('旅人会在这个安全点等候。可以稍后继续护送。');
            continue;
          }
          const left = game.inventory.add('bread', 3);
          if (left) game.spawnDrop(goal.x, goal.y + 0.6, goal.z, 'bread', left);
          const posts = game.inventory.add('trail_post', 2);
          if (posts) game.spawnDrop(goal.x, goal.y + 0.6, goal.z, 'trail_post', posts);
          game.ui.updateHotbar();
          this.services[camp.id] ??= { traded: null, stock: {}, day: Math.floor(daynight.time) };
          game.daily?.escort(camp);
          this.remove(kind);
          if (game.fieldwork.selectedMarker === 'event-camp') game.fieldwork.selectedMarker = null;
          game.ui.toast('旅人平安抵达。营地的信标旁开放了补给交换。');
          continue;
        }
      }
      const shape = this.display(kind);
      shape.visible = true;
      shape.position.set(event.x, event.y, event.z);
    }
    if (this.crossing.active) {
      const bank = this.crossing.cargoBank();
      const cargo = this.display('cargo');
      cargo.position.set(bank.x, bank.y, bank.z);
      cargo.visible = GAP(bank, player.pos) < 46;
    } else if (this.visuals.has('cargo')) this.visuals.get('cargo').visible = false;
  }

  move(event, dest, dt, scan, speed) {
    if (scan) {
      const gap = GAP(event, dest);
      event.next = gap > 2.2 && gap < 36 ? this.nextStep(event, dest) : null;
    }
    const next = event.next;
    if (!next) return;
    const dx = next.x - event.x, dz = next.z - event.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= speed * dt) {
      Object.assign(event, next);
      event.next = null;
    } else {
      event.x += dx / distance * speed * dt;
      event.z += dz / distance * speed * dt;
      if (Math.floor(event.x) === Math.floor(next.x) && Math.floor(event.z) === Math.floor(next.z)) event.y = next.y;
    }
  }

  nextStep(start, dest) {
    const ox = Math.floor(start.x), oz = Math.floor(start.z);
    const queue = [{ ...start, step: null }];
    const visited = new Set([`${ox},${oz}`]);
    let best = queue[0], cost = GAP(start, dest);
    for (let index = 0; index < queue.length; index++) {
      const node = queue[index];
      for (const [dx, dz] of DIRECTIONS) {
        const x = Math.floor(node.x) + dx, z = Math.floor(node.z) + dz;
        const key = `${x},${z}`;
        if (Math.abs(x - ox) + Math.abs(z - oz) > (start.blockedFor > 1.5 ? 8 : 5) || visited.has(key)) continue;
        const spot = this.standing(x, z, node.y);
        if (!spot || spot.y > node.y && this.game.world.isSolid(node.x, node.y + 2, node.z)) continue;
        visited.add(key);
        const next = { ...spot, step: node.step ?? spot };
        queue.push(next);
        const gap = GAP(next, dest);
        if (gap < cost) { cost = gap; best = next; }
        if (gap < 1.2) return best.step;
      }
    }
    return best.step;
  }

  display(kind) {
    if (this.visuals.has(kind)) return this.visuals.get(kind);
    const group = new THREE.Group();
    const box = (x, y, z, w, h, l, material) => {
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.position.set(x, y, z);
      mesh.scale.set(w, h, l);
      group.add(mesh);
    };
    if (kind === 'cargo') {
      box(0, 0.27, 0, 0.8, 0.54, 0.6, this.brown);
      for (const x of [-0.23, 0.23]) box(x, 0.28, 0, 0.09, 0.56, 0.62, this.wool);
    } else if (kind === 'storm') {
      box(0, 0.18, 0, 0.57, 0.36, 0.39, this.brown);
      box(0, 0.35, 0, 0.38, 0.1, 0.15, this.light);
    } else if (kind === 'rescue') {
      box(0, 1.55, 0, 0.35, 0.36, 0.35, this.light);
      box(0, 1.07, 0, 0.52, 0.61, 0.36, this.coat);
      for (const side of [-1, 1]) box(side * 0.15, 0.42, 0, 0.2, 0.67, 0.23, this.brown);
      box(0.38, 0.76, 0, 0.17, 0.23, 0.18, this.light);
    } else {
      for (const [x, z] of [[0, 0], [0.61, 1.3], [-0.54, 1.05]]) {
        box(x, 0.63, z, 0.38, 0.43, 0.66, this.wool);
        box(x, 0.66, z - 0.33, 0.22, 0.22, 0.22, this.brown);
        for (const side of [-1, 1]) box(x + side * 0.13, 0.22, z, 0.09, 0.44, 0.11, this.brown);
      }
    }
    this.game.scene.add(group);
    this.visuals.set(kind, group);
    return group;
  }

  remove(kind) {
    delete this.active[kind];
    const visual = this.visuals.get(kind);
    if (visual) visual.visible = false;
    if (this.game.fieldwork.selectedMarker === `event-${kind}`) this.game.fieldwork.selectedMarker = null;
    this.game.markSaveDirty();
  }

  interaction() {
    const { game } = this;
    if (!game.running || game.world.name !== 'overworld' || (!this.crossing.active && !Object.keys(this.active).length)) return null;
    const origin = game.camera.position;
    const facing = game.camera.getWorldDirection(new THREE.Vector3());
    const events = Object.values(this.active);
    if (this.crossing.active) events.push({ ...this.crossing.cargoBank(), kind: 'cargo' });
    for (const event of events) {
      const height = event.kind === 'cargo' ? 0.28 : event.kind === 'rescue' ? 1.1 : event.kind === 'storm' ? 0.2 : 0.65;
      const delta = new THREE.Vector3(event.x - origin.x, event.y + height - origin.y, event.z - origin.z);
      const reach = event.kind === 'migration' && event.stage !== 'grazing' && game.player.sneaking ? 8 : 4.2;
      if (delta.length() > reach || delta.normalize().dot(facing) < 0.94 || !clearSight(game.world, origin, event, 0, height)) continue;
      return event;
    }
    return null;
  }

  hint(event) {
    if (event.kind === 'cargo') return this.crossing.ready() ? '取回商货' : '查看搁浅的商货';
    if (event.kind === 'storm') return '拾取被冲出的补给';
    if (event.kind === 'migration') {
      if (event.stage === 'grazing') return '记录觅食地';
      if (event.stage === 'following') return '查看羊群动向';
      return this.canShear(event) ? '剪取一份羊毛' : '潜行观察迁徙羊群';
    }
    if (event.stage === 'wait') return '让等候的旅人继续跟随';
    if (event.stage === 'escort') return event.blockedFor > 2 ? '旅人前方无路 · 调整路线或让他等候' : '查看护送状态';
    return '给旅人面包 × 1';
  }

  interact(event) {
    const { game } = this;
    const { kind, cycle } = event;
    if (kind === 'cargo') {
      if (this.crossing.ready()) this.crossing.complete();
      else game.ui.toast('这批商货还没运上岸。图册里可以选择修桥、改道或等待。');
    } else if (kind === 'rescue') {
      if (event.stage === 'escort') game.ui.toast(event.blockedFor > 2 ? '旅人前方无路。可搭桥或在手记里让他等候。' : '旅人正在跟随。可在远行手记里指挥他。');
      else if (event.stage === 'wait') this.commandEscort('resume');
      else if (game.inventory.remove('bread', 1) !== 1) game.ui.toast('旅人需要 1 块面包。');
      else {
        event.stage = 'escort';
        game.fieldwork.track('event-camp');
        game.ui.updateHotbar();
        game.ui.toast('旅人可以走了。沿图册指针护送他回营，离得太远他会停下。');
      }
    } else if (kind === 'migration') this.observeHerd(event);
    else if (game.fieldwork.award(`${kind}:${cycle}`, EVENTS[kind].loot)) {
      this.remove(kind);
      game.ui.toast('取出了被雨冲出的补给。');
    }
  }

  canShear(event) {
    return this.game.inventory.selectedStack?.key === 'shears' && GAP(event, this.game.player.pos) <= 3.5;
  }

  observeHerd(event) {
    const { game } = this;
    const rewardKey = `migration:${event.cycle}`;
    if (event.stage === 'found' && this.canShear(event)) {
      if (!game.fieldwork.award(rewardKey, [['wool_item', 1]])) return;
      game.inventory.damageSelectedTool();
      game.ui.updateHotbar();
      this.remove('migration');
      game.ui.toast('剪下一份羊毛，羊群散开了。');
    } else if (!game.player.sneaking) game.ui.toast('放轻脚步，潜行观察羊群。');
    else if (event.stage === 'found') {
      const trail = this.grazingSpot(event);
      if (!trail) { game.ui.toast('羊群前面的路被挡住了。可清出通路或靠近剪毛。'); return; }
      event.trail = trail;
      event.stage = 'following';
      event.started = game.daynight.time;
      game.markSaveDirty();
      game.ui.toast('领头羊动身了。跟到觅食地，再靠近观察。');
    } else if (event.stage === 'following') game.ui.toast('羊群还在途中。保持在附近，让开它们前进的路。');
    else if (event.stage === 'grazing' && game.fieldwork.award(rewardKey, EVENTS.migration.loot)) {
      game.fieldwork.record('track');
      this.remove('migration');
      game.ui.toast('记下了迁徙路线，从觅食地的灌木上收集到羊毛和纤维。');
    }
  }

  markers() {
    const { game } = this;
    const points = Object.values(this.active).map((e) => ({ ...e, id: `event-${e.kind}`, ...EVENTS[e.kind] }));
    if (this.active.rescue?.stage === 'escort' || this.active.rescue?.stage === 'wait') {
      const camp = game.player.expedition.site(this.active.rescue.camp);
      const stop = this.active.rescue.safeStop;
      points.push({ ...(stop ?? camp), id: 'event-camp', label: stop ? '旅人避风点' : '护送目的地', color: '#f3ce82',
        clue: stop ? '先带旅人到这里等候。' : '把旅人带到营地信标附近。' });
    }
    return points;
  }

  commandEscort(command) {
    const { game } = this;
    const event = this.active.rescue;
    if (!event || !['escort', 'wait'].includes(event.stage) || game.world.name !== 'overworld') return false;
    if (command === 'cancel') {
      this.remove('rescue');
      if (game.fieldwork.selectedMarker === 'event-camp') game.fieldwork.selectedMarker = null;
      game.ui.toast('护送已结束。新的求救会在之后的夜晚出现。');
      return true;
    }
    if (GAP(event, game.player.pos) > 35) { game.ui.toast('请先回到旅人附近。'); return false; }
    if (command === 'shelter') {
      const personal = [game.fieldwork.marker, game.fieldwork.bed].filter((p) => p?.name === 'overworld' && GAP(event, p) <= 55);
      const stations = game.player.expedition.nearby(event.x, event.z, 72)
        .filter((p) => p.id !== event.camp && game.fieldwork.roadLinked(p));
      const choice = [...personal, ...stations].sort((a, b) => GAP(event, a) - GAP(event, b))[0];
      if (!choice) { game.ui.toast('附近没有已设置的避风点。可先设营地标记或搭好通路。'); return false; }
      event.safeStop = { x: choice.x, y: choice.y, z: choice.z };
      game.fieldwork.selectedMarker = 'event-camp';
      game.player.expedition.target = null;
    }
    event.stage = command === 'wait' ? 'wait' : 'escort';
    event.next = null;
    event.blockedFor = 0;
    game.markSaveDirty();
    game.ui.toast(event.stage === 'wait' ? '旅人将在这里等候。' : '旅人继续跟随。');
    return true;
  }

  demand(camp) {
    const { game } = this;
    if (camp?.type !== 'camp' || (!this.services[camp.id] && !game.fieldwork.canUseRoute('camp'))) return null;
    const day = Math.floor(game.daynight.time);
    const service = this.services[camp.id] ??= { traded: null, stock: {}, day };
    service.stock ??= {};
    const elapsed = Math.max(0, day - (service.day ?? day));
    if (elapsed) for (const { item, daily } of DEMANDS) service.stock[item] = Math.max(0, (service.stock[item] ?? 0) - elapsed * daily);
    service.day = day;
    const p = game.fieldwork.depot(camp);
    const stored = p ? (game.world.getTileEntity(p.x, p.y, p.z) ?? []) : [];
    const weather = game.frontierSky?.at(game.world, camp.x, camp.z, game.daynight.time);
    const offers = DEMANDS.map((offer, index) => {
      const food = offer.item === 'bread';
      const count = (service.stock[offer.item] ?? 0) + stored.reduce((sum, s) =>
        sum + (s && (s.key === offer.item || food && s.def?.food >= 5) ? s.count : 0), 0);
      const target = offer.target + (offer.item === 'torch' && ['fog', 'snow'].includes(weather) ? 5 : 0);
      return { ...offer, count, need: (target - count) / target, order: (index - day % DEMANDS.length + DEMANDS.length) % DEMANDS.length };
    });
    const need = offers.sort((a, b) => b.need - a.need || a.order - b.order)[0];
    const alternate = need.item === 'bread' && ['cooked_silverfish', 'smoked_perch', 'roasted_eel', 'cooked_mutton'].find((key) => game.inventory.countOf(key) >= need.amount);
    return { ...need, item: alternate && game.inventory.countOf('bread') < need.amount ? alternate : need.item,
      stockKey: need.item, spent: service.traded === day, day };
  }

  exchange(camp) {
    const trade = this.demand(camp);
    if (!trade || trade.spent) return false;
    const { game } = this;
    const snapshot = game.inventory.serialize();
    if (game.inventory.remove(trade.item, trade.amount) !== trade.amount || game.inventory.add(trade.reward, trade.quantity)) {
      game.inventory.deserialize(snapshot);
      game.ui.toast('物资或背包空间不足。');
      return false;
    }
    const service = this.services[camp.id];
    service.traded = trade.day;
    service.stock[trade.stockKey] = (service.stock[trade.stockKey] ?? 0) + trade.amount;
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.pickup();
    return true;
  }
}
