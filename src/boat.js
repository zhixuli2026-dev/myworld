import * as THREE from 'three';
import { SHADOW_LAYER } from './render/layers.js';
import { B } from './blocks.js';
import { ItemStack } from './inventory.js';

const KEY = 'river_skiff';
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Boat {
  constructor(game) {
    this.game = game;
    this.worldName = null;
    this.mesh = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x875236 });
    const trim = new THREE.MeshLambertMaterial({ color: 0xb07d49 });
    const plank = (x, y, z, w, h, l, material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), material);
      mesh.position.set(x, y, z);
      mesh.layers.enable(SHADOW_LAYER);
      this.mesh.add(mesh);
    };
    plank(0, 0.04, 0, 1.12, 0.16, 1.8, wood);
    for (const side of [-1, 1]) {
      plank(side * 0.56, 0.23, 0, 0.12, 0.35, 1.8, trim);
      plank(0, 0.23, side * 0.84, 1.25, 0.35, 0.14, trim);
    }
    plank(0, 0.19, 0.13, 1.05, 0.12, 0.23, wood);
    game.scene.add(this.mesh);
    this.mesh.visible = false;
  }

  get riding() { return this.worldName !== null; }
  serialize() { return this.worldName; }

  isSurface(x, y, z) {
    const world = this.game.world;
    return world.getBlock(x, y, z) === B.water && !world.getBlock(x, y + 1, z) && !world.isSolid(x, y + 2, z);
  }

  restore(name) {
    if (!name) return;
    const { player, world } = this.game;
    this.worldName = name;
    if (player.dead || world.name !== name || !this.isSurface(Math.floor(player.pos.x), Math.floor(player.pos.y) - 1, Math.floor(player.pos.z))) {
      this.pack();
    } else this.show();
  }

  board() {
    const { game } = this;
    const water = game.getTarget(4.5, true);
    if (game.world.name !== 'overworld' || !water || !this.isSurface(water.x, water.y, water.z)) {
      game.ui.toast('对准四格内无遮挡的水面下艇。');
      return;
    }
    game.inventory.removeSelected(1);
    this.worldName = game.world.name;
    game.player.pos.set(water.x + 0.5, water.y + 1.03, water.z + 0.5);
    game.player.vel.set(0, 0, 0);
    game.player.air = 18;
    game.stats?.rebasePosition();
    game.player.fallStart = null;
    this.show();
    game.markSaveDirty();
    game.ui.updateHotbar();
    game.ui.toast(`${game.touch.active ? '用摇杆' : '用 WASD'}划船，靠岸后收艇。手持钓竿可在艇上垂钓。`);
  }

  dismount() {
    const { game } = this;
    const { pos } = game.player;
    const x = Math.floor(pos.x), y = Math.floor(pos.y), z = Math.floor(pos.z);
    for (const radius of [1, 2, 3]) {
      for (const [dx, dz] of STEPS) {
        for (const dy of [0, 1, -1]) {
          const sx = x + dx * radius, sy = y + dy, sz = z + dz * radius;
          if (!game.fieldwork.standing(game.world, sx, sy, sz) || !this.clearExit(x, y, z, sx, sy, sz)) continue;
          pos.set(sx + 0.5, sy, sz + 0.5);
          game.stats?.rebasePosition();
          this.pack();
          game.audio.place();
          game.ui.toast('已靠岸并收起小艇。');
          return;
        }
      }
    }
    game.ui.toast('附近没有能站稳的岸边，再划近一点。');
  }

  clearExit(x, y, z, sx, sy, sz) {
    const steps = Math.max(Math.abs(sx - x), Math.abs(sz - z)) * 3;
    const height = Math.max(y, sy);
    for (let i = 1; i < steps; i++) {
      const tx = Math.floor(x + 0.5 + (sx - x) * (i / steps));
      const tz = Math.floor(z + 0.5 + (sz - z) * (i / steps));
      if (this.game.world.isSolid(tx, height, tz) || this.game.world.isSolid(tx, height + 1, tz)) return false;
    }
    return true;
  }

  pack() {
    if (!this.riding) return;
    const { game } = this;
    this.worldName = null;
    this.mesh.visible = false;
    game.returnToInventory(new ItemStack(KEY));
    game.ui.updateHotbar();
    game.markSaveDirty();
  }

  show() {
    const { pos, yaw } = this.game.player;
    this.mesh.visible = true;
    this.mesh.position.set(pos.x, pos.y - 0.13, pos.z);
    this.mesh.rotation.y = yaw;
  }

  update(dt) {
    if (!this.riding) return false;
    const { world, player } = this.game;
    const { pos, keys, yaw } = player;
    const waterY = Math.floor(pos.y) - 1;
    if (world.name !== this.worldName || !this.isSurface(Math.floor(pos.x), waterY, Math.floor(pos.z))) {
      this.pack();
      return false;
    }
    const forward = Number(!!keys.KeyW) - Number(!!keys.KeyS);
    const strafe = Number(!!keys.KeyD) - Number(!!keys.KeyA);
    const step = 6.5 * dt / Math.max(1, Math.hypot(forward, strafe));
    const dx = (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * step;
    const dz = (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * step;
    const canRow = (x, z) => {
      for (const [ox, oz] of [[0, 0], [-0.32, 0], [0.32, 0], [0, -0.32], [0, 0.32]]) {
        if (!this.isSurface(Math.floor(x + ox), waterY, Math.floor(z + oz))) return false;
      }
      return true;
    };
    if (dx && canRow(pos.x + dx, pos.z)) pos.x += dx;
    if (dz && canRow(pos.x, pos.z + dz)) pos.z += dz;
    player.sprinting = player.sneaking = player.inWater = player.onGround = false;
    player.updateEffects(dt);
    player.updateCamera(1.4);
    this.show();
    return true;
  }
}
