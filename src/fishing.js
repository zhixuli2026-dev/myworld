import * as THREE from 'three';
import { B, getDef } from './blocks.js';

export function fishingCatch(cast, roll) {
  if (cast.bait === 'field_bait' && ['river', 'marsh'].includes(cast.biome)) return roll < 0.86 ? 'reed_perch' : 'silverfish_food';
  if (cast.bait === 'wheat_seeds' && cast.night && ['ocean', 'shore'].includes(cast.biome)) return roll < 0.84 ? 'night_eel' : 'silverfish_food';
  return roll < 0.09 ? 'iron_ingot' : roll < 0.21 ? 'string' : 'silverfish_food';
}

export class Fishing {
  constructor(game) {
    this.game = game;
    this.status = document.getElementById('fishing-status');
    this.touchAttack = document.getElementById('touch-attack');
    this.mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.23, 0.2),
      new THREE.MeshBasicMaterial({ color: 0xff735b }),
    );
    this.mesh.visible = false;
    game.scene.add(this.mesh);
  }

  use() {
    const { game } = this;
    if (this.cast) {
      const cast = this.cast;
      if (cast.taut) {
        this.escape('线绷断了。夜潮鳗往外游时先放线。');
        return;
      }
      if (!cast.biting) {
        this.escape(cast.reeled ? '收线太早，鱼跑了。' : '收回钓线');
        return;
      }
      if (!cast.reeled && game.journeyPlay.caughtAt(cast)) {
        this.reset();
        game.inventory.damageSelectedTool();
        game.ui.updateHotbar();
        return;
      }
      cast.fish ??= fishingCatch(cast, Math.random());
      if (!cast.reeled && (cast.fish === 'reed_perch' || cast.fish === 'night_eel')) {
        cast.reeled = true;
        cast.biting = false;
        cast.taut = cast.fish === 'night_eel';
        cast.time = cast.taut ? 2.8 : 0.65;
        if (cast.taut) {
          this.touchAttack.textContent = '放线';
          this.touchAttack.setAttribute('aria-label', '放线');
        }
        this.status.textContent = cast.taut ? `夜潮鳗拉紧了线 · ${game.touch.active ? '点「放线」' : '点左键放线'}` : '芦纹鲈正在转身 · 等浮标横冲时提竿';
        this.mesh.material.color.setHex(0xff9c6b);
        game.audio.place();
        return;
      }
      const key = cast.fish;
      this.reset();
      if (getDef(key).food) game.fieldwork?.record('catch');
      const left = game.inventory.add(key, 1);
      const { x, y, z } = game.player.pos;
      if (left) game.spawnDrop(x, y + 0.5, z, key, left);
      game.inventory.damageSelectedTool();
      game.ui.updateHotbar();
      game.audio.pickup();
      game.ui.toast(`钓到了${getDef(key).cn}`);
      return;
    }
    const target = game.getTarget(14, true);
    if (!target || target.id !== B.water || game.world.getBlock(target.x, target.y + 1, target.z) !== 0 ||
        game.world.getBlock(target.x, target.y - 1, target.z) !== B.water) {
      game.ui.toast('对准至少两格深的开放水面抛竿');
      return;
    }
    const biome = game.world.gen.terrainAt?.(target.x, target.z).biome ?? 'river';
    const night = !game.daynight.isDay;
    const chosen = game.fieldwork?.fishingBait;
    const suitable = chosen === 'field_bait' && ['river', 'marsh'].includes(biome) ||
      chosen === 'wheat_seeds' && night && ['ocean', 'shore'].includes(biome);
    const bait = suitable && game.inventory.countOf(chosen) > 0 ? chosen : null;
    if (bait) {
      game.inventory.remove(bait, 1);
      game.markSaveDirty();
      game.ui.updateHotbar();
    }
    this.cast = {
      x: target.x, y: target.y, z: target.z,
      rod: game.inventory.selectedStack,
      time: (bait ? 1.6 : 2.4) + Math.random() * (bait ? 1.8 : 3.2),
      bait, biome, night,
      biting: false,
      elapsed: 0,
    };
    this.mesh.visible = true;
    this.mesh.material.color.setHex(0xff735b);
    this.status.hidden = false;
    this.status.textContent = bait ? `浮标入水 · 鱼饵 ${getDef(bait).cn}` : chosen ? '空钩入水 · 当前饵料不适用或已用完' : '浮标入水 · 等待咬钩';
    game.audio.place();
  }

  slacken() {
    const cast = this.cast;
    if (!cast?.taut) return;
    cast.taut = false;
    cast.time = 0.7;
    this.restoreAttack();
    this.status.textContent = '线松了 · 等浮标回正再收鱼';
    this.mesh.material.color.setHex(0x8bc7bb);
    this.game.audio.noise(0.15, 740, 'bandpass', 0.18);
  }

  restoreAttack() {
    this.touchAttack.textContent = '⛏';
    this.touchAttack.setAttribute('aria-label', '攻击');
  }

  escape(message) {
    this.reset();
    this.game.ui.toast(message);
  }

  update(dt) {
    const cast = this.cast;
    if (!cast) return;
    const { game } = this;
    const { pos, dead } = game.player;
    if (dead || game.inventory.selectedStack !== cast.rod ||
        Math.hypot(pos.x - cast.x - 0.5, pos.y - cast.y, pos.z - cast.z - 0.5) > 17 ||
        game.world.getBlock(cast.x, cast.y, cast.z) !== B.water) {
      this.reset();
      return;
    }
    cast.elapsed += dt;
    cast.time -= dt;
    const bob = Math.sin(cast.elapsed * (cast.biting ? 21 : 4)) * (cast.biting ? 0.12 : 0.035);
    const burst = cast.biting && cast.reeled && cast.fish === 'reed_perch';
    const sway = burst ? Math.sin(cast.elapsed * 10) * 0.48 : cast.taut ? 0.42 : 0;
    this.mesh.position.set(cast.x + 0.5 + sway, cast.y + (cast.biting ? 0.89 : 1) + bob, cast.z + 0.5);
    this.mesh.rotation.z = cast.taut ? -0.85 : burst ? sway : 0;
    if (cast.time > 0) return;
    if (cast.taut) {
      this.escape('夜潮鳗拖断了线。下次在线绷紧时放线。');
      return;
    }
    if (cast.biting) {
      this.reset();
      game.ui.toast('鱼跑掉了，再抛一次');
      return;
    }
    cast.biting = true;
    cast.time = cast.reeled ? (cast.fish === 'night_eel' ? 1.3 : 1.6) : 1.75;
    this.mesh.material.color.setHex(0xffe6a0);
    const reel = game.touch.active ? '点使用' : '点右键';
    this.status.textContent = !cast.reeled ? `咬钩了 · ${reel}收线` : cast.fish === 'reed_perch' ?
      `浮标横冲 · ${reel}提竿` : `浮标回正 · ${reel}收鱼`;
    game.audio.pickup();
  }

  reset() {
    if (this.cast?.taut) this.restoreAttack();
    this.cast = null;
    this.mesh.visible = false;
    this.mesh.rotation.z = 0;
    this.status.hidden = true;
  }
}
