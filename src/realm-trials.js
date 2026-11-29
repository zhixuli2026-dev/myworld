import * as THREE from 'three';
import { B } from './blocks.js';
import { Mob } from './entities.js';
import { channel, mechanisms, ORIENT, realmPos, realmSite } from './world/realm-sites.js';

export class RealmTrials {
  constructor(game) {
    this.game = game;
    this.state = {};
    this.status = document.getElementById('realm-trial-status');
    this.clock = 0;
    this.beams = [];
  }

  restore(saved) { this.state = saved ?? {}; }

  site(x = this.game.player.pos.x, z = this.game.player.pos.z) {
    const world = this.game.world;
    return realmSite(world.name, world.gen, x, z);
  }

  stateFor(site) {
    return this.state[site.id] ??= { opened: false, cooled: false, finished: false, aligned: [0, 0], defeated: [] };
  }

  tick(dt) {
    const { game } = this;
    const site = this.site();
    this.status.hidden = !site || game.player.dead;
    if (this.status.hidden) {
      for (const beam of this.beams) beam.visible = false;
      return;
    }
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = 0.45;
    const pos = game.player.pos;
    const state = this.state[site.id];
    const gap = Math.hypot(site.x - pos.x, site.y - pos.y, site.z - pos.z);
    const status = state?.finished ? '已搜寻' : site.name === 'nether' ? '先降冷却闸，再关闭热源' : '沿光束找第二面镜和接收灯';
    const text = `${site.title} · X ${site.x} / Y ${site.y} / Z ${site.z} · ${status}`;
    if (this.status.textContent !== text) this.status.textContent = text;
    if (gap <= 15 && !state?.finished) this.spawnWard(site);
    if (site.name === 'end' && gap < 32) this.updateOptics(site, state);
    else for (const beam of this.beams) beam.visible = false;
  }

  spawnWard(site) {
    const { game } = this;
    const { world } = game;
    const state = this.stateFor(site);
    const threats = site.name === 'nether' ? ['magma_cube', 'zombie_piglin'] : ['cave_resonator', 'enderman'];
    const offsets = [[-3, -1], [3, 0]];
    for (const [index, type] of threats.entries()) {
      if (state.defeated.includes(index) || game.mobs.some((mob) => mob.trial === site.id && mob.trialIndex === index)) continue;
      const [x, y, z] = realmPos(site, offsets[index][0], 0, offsets[index][1]);
      if (!game.fieldwork.standing(world, x, y, z)) continue;
      const mob = new Mob(world, type, x + 0.5, y, z + 0.5, { size: 1 });
      mob.trial = site.id;
      mob.trialIndex = index;
      if (site.name === 'nether') mob.aggro = true;
      game.mobs.push(mob);
      game.scene.add(mob.group);
    }
  }

  defeated(mob) {
    if (!mob.trial) return;
    const state = this.state[mob.trial];
    if (state && !state.defeated.includes(mob.trialIndex)) {
      state.defeated.push(mob.trialIndex);
      this.game.markSaveDirty();
    }
  }

  use({ x, y, z }, id) {
    const { game } = this;
    const { world } = game;
    const site = this.site(x, z);
    if (!site) return;
    const index = mechanisms(site).findIndex(({ point, id: key }) => key === id && point[0] === x && point[1] === y && point[2] === z);
    if (index < 0 || world.getBlock(x, y, z) !== id) return;
    const state = this.stateFor(site);
    if (index === 3) this.shortcut(site, state);
    else if (index === 2) {
      if (state.finished) game.ui.toast('补给已取走。');
      else if (!state.opened) game.ui.toast('先完成附近的机关。');
      else {
        const nether = site.name === 'nether';
        const reward = nether ? 'basalt_scale' : 'wing_silk';
        if (game.fieldwork.award(`trial:${site.id}`, [[reward, state.shortcut ? 1 : 2]])) {
          state.finished = true;
          game.ui.toast(nether ? '暮岩鳞片可制耐寒外衣或铺上岩浆的踏板。' : '折光翼丝可制棱镜提灯或从崖缘垂下的攀降索。');
        }
      }
    } else if (site.name === 'nether') this.nether(site, state, index);
    else this.end(site, state, index);
    game.markSaveDirty();
  }

  shortcut(site, state) {
    const { game } = this;
    if (state.opened) { game.ui.toast('补给锁已经解除。'); return; }
    const [x, y, z] = mechanisms(site)[3].point;
    const pos = game.player.pos;
    if (pos.y < site.y + 1.4 || Math.hypot(pos.x - x, pos.y - y, pos.z - z) > 4) {
      game.ui.toast('需要爬到检修平台上操作。');
      return;
    }
    if (game.player.travelReserve < 4 || game.player.health < 7) {
      game.ui.toast('启动检修旁路需要 4 点余力和足够生命。');
      return;
    }
    game.player.travelReserve -= 4;
    game.player.damage(4, '检修回冲');
    state.shortcut = true;
    state.opened = true;
    game.ui.toast('检修旁路解开了补给锁，剩下一份回收材料。');
  }

  nether(site, state, index) {
    const { game } = this;
    if (index === 0 && !state.cooled) {
      this.replace(channel(site), B.lava, B.nether_brick);
      this.replace([realmPos(site, 0, 0, -3), realmPos(site, 0, 1, -3)], B.sluice_gate, 0);
      state.cooled = true;
      game.audio.place();
      game.ui.toast('冷却闸落下，岩浆结成地面。去对岸关闭热源。');
    } else if (index === 1 && state.cooled && !state.opened) {
      state.opened = true;
      game.audio.click();
      game.ui.toast('热源已断开。现在可以取出补给。');
    } else game.ui.toast(!state.cooled ? '先打开西侧的冷却闸。' : '这一道阀门已经处理过了。');
  }

  end(site, state, index) {
    const { game } = this;
    if (state.opened) {
      game.ui.toast('折光桥已经接通。');
      return;
    }
    state.aligned[index] = (state.aligned[index] + 1) % ORIENT.length;
    game.audio.click();
    this.updateOptics(site, state);
    if (state.opened) return;
    if (state.aligned.every((direction, i) => direction === site.code[i])) {
      game.ui.toast('光路中断了。沿光束检查遮挡和尽头的荧石接收灯。');
    } else game.ui.toast(`${index === 0 ? '西' : '东'}镜朝${ORIENT[state.aligned[index]]}。观察光束落在哪一面。`);
  }

  updateOptics(site, state) {
    const aligned = state?.aligned ?? [0, 0];
    const dirs = [[0,-1], [1,0], [0,1], [-1,0]];
    const origins = mechanisms(site).slice(0, 2);
    let powered = true;
    for (const [index, { point: [x, y, z] }] of origins.entries()) {
      if (!this.beams[index]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x8de7df }));
        this.beams[index] = beam;
        this.game.scene.add(beam);
      }
      const beam = this.beams[index];
      beam.visible = powered;
      const [dx, dz] = dirs[aligned[index]];
      let reach = 0.55;
      while (reach < 5.5 && !this.game.world.isSolid(x + 0.5 + dx * reach, y + 0.58, z + 0.5 + dz * reach)) reach += 0.19;
      const [tx, ty, tz] = index === 0 ? origins[1].point : realmPos(site, 2, 0, -1);
      const hitX = Math.floor(x + 0.5 + dx * reach), hitZ = Math.floor(z + 0.5 + dz * reach);
      powered = powered && hitX === tx && hitZ === tz && this.game.world.getBlock(tx, ty, tz) === (index === 0 ? B.realm_prism : B.glowstone);
      beam.position.set(x + 0.5 + dx * reach / 2, y + 0.58, z + 0.5 + dz * reach / 2);
      beam.scale.set(dx ? reach : 0.075, 0.075, dz ? reach : 0.075);
      beam.material.color.setHex(powered ? 0xffe3a1 : 0x86dcd5);
    }
    if (powered && state && !state.opened) {
      this.replace(channel(site), 0, B.survey_lantern);
      state.opened = true;
      this.game.markSaveDirty();
      this.game.ui.toast('接收灯已点亮，折光桥可以通行。');
    }
  }

  replace(points, from, to) {
    const world = this.game.world;
    world.setBlockBulk(points.filter((point) => world.getBlock(...point) === from)
      .map(([x, y, z]) => ({ x, y, z, id: to })));
  }
}
