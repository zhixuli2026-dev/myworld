import { B, BLOCKS } from './blocks.js';
import { ItemStack } from './inventory.js';
import { Mob } from './entities.js';
import { disposeObject3D } from './dispose.js';
import { landmarkPoints } from './world/frontier.js';

export const BEARINGS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
export function direction(from, to) {
  return BEARINGS[(Math.round(Math.atan2(to.x - from.x, from.z - to.z) / (Math.PI / 4)) + 8) % 8];
}
const STAGES = ['offer', 'lead', 'vault', 'return', 'done'];
const horizontal = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// 任务只改变玩家进度。已有地标与玩家的建筑保持原样。
export class Journey {
  constructor(expedition, saved) {
    this.expedition = expedition;
    this.camp = expedition.site(saved?.camp)?.type === 'camp' ? saved.camp : null;
    this.leads = (Array.isArray(saved?.leads) ? saved.leads : []).filter((id) =>
      ['tower', 'harbor'].includes(expedition.site(id)?.type));
    this.vault = expedition.site(saved?.vault)?.type === 'vault' ? saved.vault : null;
    this.stage = this.camp && this.vault && this.leads.length && STAGES.includes(saved?.stage) ? saved.stage : 'offer';
    this.guardWon = this.stage !== 'offer' && !!saved?.guardWon;
    this.lead = this.leads.includes(saved?.lead) ? saved.lead : null;
    this.lastSurvey = saved?.lastSurvey ?? null;
  }

  start(camp) {
    if (this.stage !== 'offer' || camp?.type !== 'camp') return false;
    let sites, vault;
    for (const range of [256, 512, 1024]) {
      sites = this.expedition.nearby(camp.x, camp.z, range);
      vault = sites.find((site) => site.type === 'vault');
      if (vault && sites.some((site) => site.type === 'tower') && sites.some((site) => site.type === 'harbor')) break;
    }
    const tower = sites.find((site) => site.type === 'tower');
    const harbor = sites.find((site) => site.type === 'harbor');
    if (!vault || (!tower && !harbor)) return false;
    this.camp = camp.id;
    this.vault = vault.id;
    this.leads = [tower?.id, harbor?.id].filter(Boolean);
    this.stage = 'lead';
    this.expedition.target = this.leads[0];
    return true;
  }

  signalDirection(site) {
    const vault = this.expedition.site(this.vault);
    const angle = Math.atan2(vault.x - site.x, site.z - vault.z);
    return (Math.round(angle / (Math.PI / 4)) + 8) % 8;
  }

  signalStrength(site, bearing) {
    const offset = Math.abs(this.signalDirection(site) - bearing);
    return 4 - Math.min(offset, 8 - offset);
  }

  recordLead(site) {
    if (this.stage !== 'lead' || !this.leads.includes(site?.id)) return false;
    this.lead = site.id;
    this.expedition.revealed.add(this.vault);
    this.expedition.mapRevision++;
    this.stage = 'vault';
    this.expedition.target = this.vault;
    return true;
  }

  recover(site, guardWon = false) {
    if (this.stage !== 'vault' || site?.id !== this.vault) return false;
    this.guardWon = guardWon;
    this.stage = 'return';
    this.expedition.target = this.camp;
    return true;
  }

  turnIn(site, inventory) {
    if (this.stage !== 'return' || site?.id !== this.camp) return false;
    if (inventory.add('return_compass', 1)) return false;
    this.stage = 'done';
    if (this.expedition.target === this.camp) this.expedition.target = null;
    return true;
  }

  serialize() {
    if (this.stage === 'offer') return undefined;
    return { stage: this.stage, camp: this.camp, leads: this.leads, vault: this.vault,
      guardWon: this.guardWon, lead: this.lead, lastSurvey: this.lastSurvey };
  }
}

// 临时状态只存在于这一局。中途读档可重新挑战；完成的任务与奖励随世界保存。
export class JourneyPlay {
  constructor(game) {
    this.game = game;
    this.status = document.getElementById('journey-status');
  }

  get story() { return this.game.player.expedition.journey; }

  services(site) {
    const story = this.story;
    if (!site || story.stage !== 'done') return [];
    const lead = story.expedition.site(story.lead);
    const services = [];
    if (lead?.type === 'tower' && [story.camp, story.lead].includes(site.id)) services.push('survey');
    if (lead?.type === 'harbor' && site.id === story.lead) services.push('freight');
    if (story.guardWon && site.id === story.vault) services.push('shelter');
    return services;
  }

  surveyFrom(site) {
    if (!this.services(site).includes('survey')) return false;
    const { game, story } = this;
    const day = Math.floor(game.daynight.time);
    if (story.lastSurvey === day) return false;
    const targets = story.expedition.revealNearby(site, 496, 3);
    if (!targets.length) { game.ui.toast('这座信标周围已经测绘完成。'); return false; }
    story.lastSurvey = day;
    game.markSaveDirty();
    game.ui.toast(`信号定位了 ${targets.length} 处地标。`);
    return true;
  }

  claimStationSupply(site, kind) {
    return this.services(site).includes(kind) && this.game.fieldwork.shipSupply(this.story.camp, `story:${kind}:${site.id}`);
  }

  showStatus(message = '') {
    if (this.status.textContent !== message) this.status.textContent = message;
    this.status.hidden = !message;
  }

  caughtAt(cast) {
    const { game } = this;
    if (game.dimManager.current !== 'overworld' || this.story.stage !== 'lead') return false;
    const harbor = this.story.leads.map((id) => this.story.expedition.site(id)).find((site) =>
      site.type === 'harbor' && horizontal(cast, site) <= 28 && horizontal(game.player.pos, site) <= 30);
    if (!this.story.recordLead(harbor)) return false;
    game.markSaveDirty();
    game.expeditionUI.updateHud();
    game.audio.levelup();
    game.ui.toast('钓到了漂流信筒。地窟位置已标在图册上。', 4200);
    return true;
  }

  startGuard(site) {
    const { game } = this;
    if (this.guard || this.story.stage !== 'vault' || this.story.vault !== site.id) return false;
    // 入口左右皆可生成，玩家放过方块时始终先检查可用空间。
    const spots = [[-2, 1], [2, 1], [-2, -2], [2, -2], [-3, 2], [3, 2]];
    for (const [dx, dz] of spots) {
      const x = site.x + dx + 0.5, y = site.y, z = site.z + dz + 0.5;
      if (!game.world.isSolid(x, y - 1, z) || game.world.isSolid(x, y, z) ||
          game.world.isSolid(x, y + 1, z) || game.world.isFluidAt(x, y, z)) continue;
      const mob = new Mob(game.world, 'echo_guard', x, y, z);
      game.mobs.push(mob);
      game.scene.add(mob.group);
      this.guard = { site, mob };
      this.showStatus('沿阶梯回到地面 · 石壳守卫在入口等你');
      return true;
    }
    game.ui.toast('入口平台被堵住了，先清出一处空地。');
    return false;
  }

  guardFelled(mob) {
    if (this.guard?.mob !== mob) return;
    const { game } = this;
    if (this.story.recover(this.guard.site, true)) {
      game.markSaveDirty();
      game.expeditionUI.updateHud();
      game.audio.levelup();
      game.ui.toast('守卫倒下了。记录已取回，营地会给你额外奖赏。', 4300);
    }
    this.guard = null;
    this.showStatus();
  }

  cancelGuard() {
    if (!this.guard) return;
    const { game, guard: { mob } } = this;
    this.guard = null;
    game.scene.remove(mob.group);
    disposeObject3D(mob.group);
    game.mobs = game.mobs.filter((entry) => entry !== mob);
    this.showStatus();
  }

  beginReturn() {
    const { game } = this;
    if (this.returning) return;
    const camp = this.story.expedition.site(this.story.camp);
    if (this.story.stage !== 'done' || !camp || game.dimManager.current !== 'overworld') {
      game.ui.toast('罗盘只在主世界指向与你约定的营地。');
      return;
    }
    if (horizontal(game.player.pos, camp) <= 8) {
      game.ui.toast('你已经在营地了。');
      return;
    }
    if (game.player.hunger < 4) {
      game.ui.toast('归营需要 4 点饱食度。');
      return;
    }
    if (game.player.inWater || game.player.dead) {
      game.ui.toast('找一块干燥的地面，再使用罗盘。');
      return;
    }
    this.returning = { camp, pos: game.player.pos.clone(), item: game.inventory.selectedStack, time: 2.4 };
    this.showStatus('归营罗盘 · 保持不动');
  }

  cancelReturn(message) {
    if (!this.returning) return;
    this.returning = null;
    this.showStatus();
    if (message) this.game.ui.toast(message);
  }

  tick(dt) {
    const { game } = this;
    if (this.guard && !this.guard.mob.dead) {
      const { site, mob } = this.guard;
      if (horizontal(game.player.pos, site) > 38 || mob.pos.y < site.y - 10 || game.player.dead) {
        this.cancelGuard();
        if (!game.player.dead) game.ui.toast('守卫退回地窟。下次可以重新挑战。');
      } else {
        const phase = { windup: '守卫蓄势 · 横向闪开', rush: '守卫冲刺', open: '核心外露 · 现在攻击', seek: '石壳闭合 · 等守卫出招' };
        this.showStatus(game.player.pos.y < site.y - 1 ? '沿阶梯回到地面 · 守卫在入口等你' :
          `${phase[mob.guardPhase]} · ${Math.ceil(mob.hp)} / ${mob.def.hp}`);
      }
    }
    const recall = this.returning;
    if (!recall) return;
    if (game.inventory.selectedStack !== recall.item || game.player.pos.distanceToSquared(recall.pos) > 0.65 ** 2) {
      this.cancelReturn('移动或换手中断了归营。');
      return;
    }
    recall.time -= dt;
    if (recall.time > 0) {
      this.showStatus(`归营罗盘 · 保持不动 ${Math.ceil(recall.time)} 秒`);
      return;
    }
    const { camp } = recall;
    this.cancelReturn();
    if (game.player.hunger < 4) {
      game.ui.toast('归营需要 4 点饱食度。');
      return;
    }
    if (!this.arrive(camp)) return;
    game.player.hunger -= 4;
    game.markSaveDirty();
    game.audio.levelup();
    game.ui.toast('归营罗盘已将你带回旅人营地。');
  }

  arrive(site) {
    const { game } = this;
    const [x, y, z] = landmarkPoints(site).arrival;
    game.world.preload(x, z, null, 1);
    const clear = (level) => {
      const def = BLOCKS[game.world.getBlock(x, level, z)];
      return !def?.solid && !def?.isFluid;
    };
    if (!game.world.isSolid(x, y - 1, z) || !clear(y) || !clear(y + 1)) {
      game.ui.toast('目的地落脚点已被堵住。');
      return false;
    }
    game.player.pos.set(x + 0.5, y, z + 0.5);
    game.player.vel.set(0, 0, 0);
    game.player.fallStart = null;
    game.stats?.rebasePosition();
    game.fishing.reset();
    return true;
  }

  turnIn(site) {
    const { game } = this;
    if (!this.story.turnIn(site, game.inventory)) return false;
    if (this.story.guardWon) game.returnToInventory(new ItemStack('iron_chestplate'));
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.audio.levelup();
    return true;
  }
}
