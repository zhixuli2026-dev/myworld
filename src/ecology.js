import * as THREE from 'three';
import { B, BLOCKS, getDef } from './blocks.js';
import { Mob } from './entities.js';
import { disposeObject3D } from './dispose.js';
import { clearSight, habitatType, WILDLIFE } from './fauna.js';
import { getIconMaterial } from './textures.js';
import { SEA_LEVEL } from './world/chunk.js';
import { sitePoint } from './world/frontier-sites.js';
import { direction } from './journey.js';

const BANK_STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const legacyBiomes = ['meadow', 'forest', 'dunes', 'summit', 'taiga'];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const keyAt = (name, x, y, z) => `${name}/${x},${y},${z}`;

export class Ecology {
  constructor(game) {
    this.game = game;
    this.status = document.getElementById('ecology-status');
    this.traces = new Map();
    this.traceAreas = new Set();
    this.bells = new Map();
    this.lures = [];
    this.refresh = 0;
    this.callCooldown = 0;
    this.groupDays = {};
  }

  restore(saved) {
    for (const trace of saved?.traces ?? []) {
      if (WILDLIFE[trace.type]) this.traces.set(keyAt(trace.name, trace.x, trace.y, trace.z), trace);
    }
    this.traceAreas = new Set(saved?.areas ?? []);
    this.groupDays = { ...saved?.groupDays };
    for (const bell of saved?.bells ?? []) this.bells.set(keyAt(bell.name, bell.x, bell.y, bell.z), bell);
  }

  serialize() {
    return { traces: [...this.traces.values()], areas: [...this.traceAreas], bells: [...this.bells.values()], groupDays: this.groupDays };
  }

  watch(world) {
    world.onBlockChange((x, y, z, id) => this.noteBlock(world, x, y, z, id));
  }

  noteBlock(world, x, y, z, id) {
    const key = keyAt(world.name, x, y, z);
    if (id === B.field_bell) this.bells.set(key, { name: world.name, x, y, z });
    else this.bells.delete(key);
    if (id !== B.wild_trace) this.traces.delete(key);
  }

  biome(world, x, z) {
    return world.gen.terrainAt?.(x, z).biome ?? legacyBiomes[world.gen.biomeAt?.(x, z)];
  }

  spawn(isDay, limit = 6) {
    const { game } = this;
    const { world, player } = game;
    if (world.name !== 'overworld' || limit === 0 || player.dead) return false;
    const wild = game.mobs.filter((mob) => mob.def.fauna && !mob.dead && dist(mob.pos, player.pos) < 58);
    if (wild.length >= limit) return false;
    if (wild.length + 2 <= limit && this.spawnSiteGroup(wild)) return true;
    const underground = player.pos.y < world.gen.heightAt(Math.floor(player.pos.x), Math.floor(player.pos.z)) - 7;
    for (let attempt = 0; attempt < 6; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = (underground ? 13 : 18) + Math.random() * 18;
      let x = Math.floor(player.pos.x + Math.cos(angle) * radius);
      let z = Math.floor(player.pos.z + Math.sin(angle) * radius);
      if (!world.getChunk(x >> 4, z >> 4)) continue;
      const type = habitatType(this.biome(world, x, z), underground, isDay, Math.random());
      if (!type || wild.some((mob) => mob.type === type && Math.hypot(mob.pos.x - x, mob.pos.z - z) < 24)) continue;
      let y = world.surfaceY(x, z) + 1;
      if (underground) {
        y = this.caveFloor(x, z, Math.floor(player.pos.y));
        if (y === null || world.getTotalLight(x, y, z) > 8) continue;
      } else if (type === 'reed_shell') {
        const bank = this.bankFloor(x, z);
        if (!bank) continue;
        ({ x, y, z } = bank);
      } else if (y < SEA_LEVEL || BLOCKS[world.getBlock(x, y - 1, z)]?.name.includes('leaves')) continue;
      if (!this.clearFloor(x, y, z)) continue;
      // 这里的位置同时用于生成实体与示踪点。
      return !!this.appear(type, x, y, z);
    }
    return false;
  }

  groupPlan(site) {
    if (site.type === 'ruins' && site.layout === 1) return {
      clue: '南侧断桥可以修补。壳兽能被诱饵引开，替你挡住回声飞矢时也会短暂露出弱点。',
      members: [[-2, 0, 3, 'reed_shell'], [-1, 0, 7, 'cave_resonator']],
    };
    if (site.type === 'tower' && ['summit', 'taiga', 'badlands'].includes(site.biome)) return {
      clue: '岩羊守着塔前开阔地，棘影兽沿外侧巡游。可贴石墙绕行，火光能驱开棘影兽。',
      members: [[3, 0, 2, 'ridge_ram'], [-3, 0, 1, 'bramble_pouncer']],
    };
    return null;
  }

  spawnSiteGroup(wild = []) {
    const { game } = this;
    const pos = game.player.pos;
    const day = Math.floor(game.daynight.time);
    if (this.encounterDay !== day) {
      this.encounterDay = day;
      for (const id of Object.keys(this.groupDays)) if (this.groupDays[id] !== day) delete this.groupDays[id];
    }
    for (const site of game.player.expedition.nearby(pos.x, pos.z, 46)) {
      const plan = this.groupPlan(site);
      const gap = Math.hypot(site.x - pos.x, site.z - pos.z);
      if (!plan || gap < 14 || gap > 46 || Math.abs(site.y - pos.y) > 17 ||
          wild.some((mob) => mob.encounter === site.id) || this.groupDays[site.id] === day) continue;
      const floor = plan.members.map(([x, y, z, type]) => {
        const [wx, wy, wz] = sitePoint(site, x, y, z);
        return [wx, wy, wz, type];
      });
      if (floor.some(([x, y, z]) => !this.clearFloor(x, y, z))) continue;
      for (const [x, y, z, type] of floor) this.appear(type, x, y, z).encounter = site.id;
      this.groupDays[site.id] = day;
      game.markSaveDirty();
      game.ui.toast(plan.clue, 4300);
      return true;
    }
    return false;
  }

  clearFloor(x, y, z) {
    const { world } = this.game;
    return world.isSolid(x, y - 1, z) && !world.isSolid(x, y, z) && !world.isSolid(x, y + 1, z) &&
      !world.isFluidAt(x, y, z) && !world.isFluidAt(x, y + 1, z);
  }

  bankFloor(x, z) {
    const { world } = this.game;
    const candidates = [[x, z]];
    for (let radius = 1; radius <= 4; radius++) {
      for (const [dx, dz] of BANK_STEPS) candidates.push([x + dx * radius, z + dz * radius]);
    }
    for (const [px, pz] of candidates) {
      if (!world.getChunk(px >> 4, pz >> 4)) continue;
      const y = world.surfaceY(px, pz) + 1;
      if (!this.clearFloor(px, y, pz)) continue;
      const banks = [B.peat, B.clay, B.sand, B.gravel, B.grass];
      if (!banks.includes(world.getBlock(px, y - 1, pz))) continue;
      const nearWater = BANK_STEPS.some(([dx, dz]) =>
        world.getBlock(px + dx, y - 1, pz + dz) === B.water || world.getBlock(px + dx, y - 2, pz + dz) === B.water);
      if (nearWater) return { x: px, y, z: pz };
    }
    return null;
  }

  caveFloor(x, z, nearY) {
    for (let delta = 0; delta <= 5; delta++) {
      for (const sign of delta ? [-1, 1] : [1]) {
        const y = nearY + delta * sign;
        if (y > 2 && this.clearFloor(x, y, z)) return y;
      }
    }
    return null;
  }

  appear(type, x, y, z) {
    const { game } = this;
    if (!WILDLIFE[type] || !this.clearFloor(x, y, z)) return null;
    const mob = new Mob(game.world, type, x + 0.5, y, z + 0.5);
    const offset = (x * 31 + z * 17 + game.world.seed) & 7;
    const points = [mob.pos.clone()];
    for (let i = 0; i < BANK_STEPS.length; i++) {
      const [dx, dz] = BANK_STEPS[(i + offset) % BANK_STEPS.length];
      const sx = x + dx * 5, sz = z + dz * 5;
      const level = [y, y + 1, y - 1].find((sy) => this.clearFloor(sx, sy, sz));
      if (level === undefined) continue;
      const target = new THREE.Vector3(sx + 0.5, level, sz + 0.5);
      if (!clearSight(game.world, mob.pos, target, 0.8, 0.8)) continue;
      points.unshift(target);
      if (points.length === 3) break;
    }
    mob.wildPatrol = points;
    game.mobs.push(mob);
    game.scene.add(mob.group);
    this.placeTrace(type, x, y, z, mob);
    return mob;
  }

  placeTrace(type, x, y, z, mob) {
    const { game } = this;
    const { world } = game;
    const area = `${world.name}/${Math.floor(x / 24)},${Math.floor(y / 16)},${Math.floor(z / 24)}/${type}`;
    if (this.traceAreas.has(area)) return false;
    for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const tx = x + dx, tz = z + dz;
      if (world.getBlock(tx, y, tz) !== 0 || !this.clearFloor(tx, y, tz)) continue;
      if (!world.setBlock(tx, y, tz, B.wild_trace)) continue;
      const target = mob?.wildPatrol[0] ?? { x: tx, y, z: tz };
      this.traces.set(keyAt(world.name, tx, y, tz), {
        name: world.name, type, x: tx, y, z: tz, next: [target.x, target.y, target.z],
        home: [x + 0.5, y, z + 0.5], time: game.daynight?.time ?? 0,
      });
      this.traceAreas.add(area);
      game.markSaveDirty();
      return true;
    }
    return false;
  }

  study({ x, y, z }) {
    const { game } = this;
    const trace = this.traces.get(keyAt(game.world.name, x, y, z));
    if (!trace) {
      game.ui.toast('这里只剩下浅浅的足印。');
      return;
    }
    const spec = WILDLIFE[trace.type];
    const freshness = (game.daynight.time - (trace.time ?? game.daynight.time)) < 0.12 ? '新鲜' : '较旧';
    const [nx, ny, nz] = trace.next ?? [x, y, z];
    const clue = `${freshness} · 朝${direction(trace, { x: nx, z: nz })} · ${spec.habitat}`;
    const range = spec.territory ?? 10;
    game.fieldwork.sighting = { name: game.world.name, x: nx, y: ny, z: nz, label: `${spec.name}活动区`, clue,
      range: trace.home ? { x: trace.home[0], z: trace.home[2], radius: range } : null };
    if (trace.trail) {
      game.world.setBlock(x, y, z, 0);
      game.markSaveDirty();
      game.ui.toast(`${clue} · 已记入远行手记`);
      return;
    }
    if (game.inventory.add(spec.material, 1)) {
      game.ui.toast('先腾出一个物品格。');
      return;
    }
    game.world.setBlock(x, y, z, 0);
    game.fieldwork?.record('track', 1, trace.type);
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.pickup();
    game.ui.toast(`${spec.traceName} · ${clue} · 获得${getDef(spec.material).cn}`);
  }

  throwBait(hit) {
    const { game } = this;
    const { world, player } = game;
    let x, y, z;
    if (hit) {
      x = hit.x + (hit.nx || 0); y = hit.y + (hit.ny || 0); z = hit.z + (hit.nz || 0);
    } else {
      const forward = player.forwardDir();
      x = Math.floor(player.pos.x + forward.x * 5); z = Math.floor(player.pos.z + forward.z * 5);
      y = Math.floor(player.pos.y) + 1;
    }
    for (let drop = 0; drop < 4 && !world.isSolid(x, y - 1, z); drop++) y--;
    if (!this.clearFloor(x, y, z)) {
      game.ui.toast('将诱饵扔到可到达的地面。');
      return;
    }
    if (this.lures.length >= 6) this.removeLure(this.lures[0]);
    const sprite = new THREE.Sprite(getIconMaterial('field_bait'));
    sprite.scale.set(0.34, 0.34, 1);
    sprite.position.set(x + 0.5, y + 0.18, z + 0.5);
    game.scene.add(sprite);
    this.lures.push({ point: sprite.position, sprite, name: world.name, seconds: 28 });
    game.inventory.removeSelected(1);
    game.ui.updateHotbar();
    game.audio.place();
    game.ui.toast('已投放诱饵 · 原地安静观察');
  }

  removeLure(lure) {
    this.game.scene.remove(lure.sprite);
    this.lures.splice(this.lures.indexOf(lure), 1);
  }

  perceive(mob) {
    const { game } = this;
    const pos = mob.pos;
    let bait = null;
    let closest = 10;
    for (const lure of this.lures) {
      if (lure.name !== mob.world.name) continue;
      const near = dist(lure.point, pos);
      if (near < closest) { bait = lure.point; closest = near; }
    }
    const gear = game.player.fieldGear;
    const gap = dist(pos, game.player.pos);
    const range = gear?.lantern ? 9 : game.inventory.selectedStack?.key === 'torch' ? 5 : 0;
    const heldLight = gap < range && clearSight(mob.world, pos, game.player.pos);
    const light = Math.max(heldLight ? (gap < range * 0.85 ? 14 : 8) : 0,
      mob.world.getTotalLight(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)));
    return { bait, light };
  }

  tick(dt) {
    const { game } = this;
    this.callCooldown = Math.max(0, this.callCooldown - dt);
    for (const lure of [...this.lures]) {
      lure.seconds -= dt;
      if (lure.seconds <= 0 || lure.name !== game.world.name) this.removeLure(lure);
    }
    this.refresh -= dt;
    if (this.refresh > 0) return;
    this.refresh = 0.24;
    const weather = game.frontierSky?.kind;
    if (game.daynight.time >= (this.cleanTrailsAfter ?? 0)) {
      this.cleanTrailsAfter = game.daynight.time + 0.02;
      for (const trace of this.traces.values()) {
        const { x, y, z } = trace;
        if (trace.name !== game.world.name || !trace.trail || game.daynight.time - trace.time < 0.22 ||
            !game.world.getChunk(x >> 4, z >> 4)) continue;
        if (game.world.getBlock(x, y, z) === B.wild_trace) game.world.setBlock(x, y, z, 0);
        else this.traces.delete(keyAt(trace.name, x, y, z));
      }
    }
    let nearby = null, nearest = weather === 'rain' ? 19 : 28;
    const far = new Set();
    for (const mob of game.mobs) {
      if (mob.dead || !mob.def.fauna) continue;
      const gap = dist(mob.pos, game.player.pos);
      if (gap > 82 || mob.pos.y < mob.wildHome.y - 20) { far.add(mob); continue; }
      this.leaveFootprint(mob);
      if (gap < nearest) { nearby = mob; nearest = gap; }
    }
    if (far.size) {
      for (const mob of far) {
        game.scene.remove(mob.group);
        disposeObject3D(mob.group);
      }
      game.mobs = game.mobs.filter((mob) => !far.has(mob));
    }
    this.updateHint(nearby, nearest);
  }

  leaveFootprint(mob) {
    const { game } = this;
    const { world } = game;
    if (!mob.wildPatrol?.length || game.daynight.time < (mob.footprintAfter ?? 0)) return;
    mob.footprintAfter = game.daynight.time + 0.007;
    if (Math.hypot(mob.vel.x, mob.vel.z) < 0.7) return;
    const x = Math.floor(mob.pos.x - Math.sign(mob.vel.x)), y = Math.floor(mob.pos.y), z = Math.floor(mob.pos.z - Math.sign(mob.vel.z));
    if (world.getBlock(x, y, z) !== 0 || !this.clearFloor(x, y, z)) return;
    const prints = mob.footprints ??= [];
    const previous = prints.at(-1);
    if (previous && Math.hypot(x - previous.x, z - previous.z) < 2) return;
    if (!world.setBlock(x, y, z, B.wild_trace)) return;
    if (previous) previous.next = [x, y, z];
    const trace = {
      name: world.name, type: mob.type, x, y, z, time: game.daynight.time, trail: true,
      next: mob.pos.toArray(), home: mob.wildHome.toArray(),
    };
    this.traces.set(keyAt(world.name, x, y, z), trace);
    prints.push(trace);
    if (prints.length > 4) {
      const oldest = prints.shift();
      if (this.traces.get(keyAt(world.name, oldest.x, oldest.y, oldest.z)) === oldest && world.getBlock(oldest.x, oldest.y, oldest.z) === B.wild_trace) {
        world.setBlock(oldest.x, oldest.y, oldest.z, 0);
      }
    }
    game.markSaveDirty();
  }

  updateHint(mob, nearest) {
    const { game } = this;
    const { world, player } = game;
    let text = '';
    if (mob && !player.dead) {
      const spec = mob.def.fauna;
      const side = direction(player.pos, mob.pos);
      if (nearest < 12 && mob.guardPhase !== 'seek') {
        const windups = { ranged: '正在瞄准，找掩体', ambush: '俯身准备扑击，退到遮蔽物后', shell: '正面护壳，绕向侧面', ram: '正在对准冲撞，可引它撞墙' };
        const phase = { windup: windups[spec.tactic], rush: '正在出招', open: '露出弱点，可以反击' };
        text = `${side} · ${spec.name} · ${phase[mob.guardPhase]}`;
      } else {
        const weather = game.frontierSky?.kind;
        const sight = weather === 'fog' ? (player.fieldGear?.lantern ? 23 : 10) : weather === 'rain' ? 13 : weather === 'snow' ? 24 : 18;
        const dx = mob.pos.x - player.pos.x, dz = mob.pos.z - player.pos.z;
        const facing = -Math.sin(player.yaw) * dx - Math.cos(player.yaw) * dz;
        const seen = nearest < sight && facing > Math.hypot(dx, dz) * 0.65 && clearSight(world, player.pos, mob.pos, 1.5, 0.8);
        text = `${side} · ${seen ? spec.name + ' · ' : ''}${spec.call}`;
      }
    }
    let bellAlert = false;
    if (mob?.guardPhase === 'seek' && nearest < 18 && !player.dead) {
      for (const [key, bell] of this.bells) {
        if (bell.name !== world.name || dist(bell, player.pos) > 12 || dist(bell, mob.pos) > 18) continue;
        if (world.getBlock(bell.x, bell.y, bell.z) !== B.field_bell) {
          if (world.getChunk(bell.x >> 4, bell.z >> 4)) this.bells.delete(key);
          continue;
        }
        text = `回声警铃 · ${direction(bell, mob.pos)}有${mob.def.cn}`;
        bellAlert = true;
        break;
      }
    }
    if (text !== this.status.textContent) this.status.textContent = text;
    if (bellAlert && !this.bellAlert) game.audio.tone(660, 0.18, 'triangle', 0.12);
    if (text && !bellAlert && !this.callCooldown) {
      game.audio.wildlife(mob.type, nearest);
      this.callCooldown = 6;
    }
    this.bellAlert = bellAlert;
    this.status.hidden = !text;
  }
}
