// 玩家：第一人称控制、AABB 碰撞、重力、跳跃、疾跑、游泳、掉落伤害
import * as THREE from 'three';
import { loadRate } from './world-rules.js';
import { B, BLOCKS } from './blocks.js';

const GRAVITY = 28;
const JUMP_VEL = 9.2;
const WALK_SPEED = 4.3;
const SPRINT_SPEED = 5.6;
const SWIM_SPEED = 2.6;
const TERMINAL_VEL = 60;
const EYE_HEIGHT = 1.62;
const HALF_W = 0.3;   // 半宽
const HEIGHT = 1.8;

export class Player {
  constructor(world, camera) {
    this.world = world;
    this.camera = camera;
    this.pos = new THREE.Vector3(8, 80, 8);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.inWater = false;
    this.health = 20;
    this.maxHealth = 20;
    this.hunger = 20;
    this.maxHunger = 20;
    this.travelReserve = 20;
    this.travelGrace = 48;
    this.air = 18;
    this.sprinting = false;
    this.sneaking = false;
    this.fly = false;
    this.dead = false;
    this.keys = {};
    this.locked = false;
    this.fallStart = null;
    this.hungerTimer = 0;
    this.regenTimer = 0;
    this.onDamage = null;
    this.onDeath = null;
    this.spawn = new THREE.Vector3(8, 80, 8);
    this.stepAccum = 0;
    this.sensitivity = 1;
    this.baseFov = 70;
    this.effects = new Map(); // type -> {seconds, level, tick}
    this.lastSafeGround = null;
  }

  setSpawn(x, y, z) {
    this.spawn.set(x, y, z);
    this.pos.set(x, y, z);
  }

  // Choose an unobstructed view once, without moving the spawn point.
  faceOpenGround() {
    let best = -Infinity;
    for (let k = 0; k < 16; k++) {
      const yaw = k * Math.PI/8;
      let score = 0;
      for (const a of [yaw - .47, yaw, yaw + .47]) {
        for (let d = 1; d <= 14; d++) {
          const x = Math.floor(this.pos.x - Math.sin(a)*d);
          const z = Math.floor(this.pos.z - Math.cos(a)*d);
          if (this.world.isSolid(x, Math.floor(this.pos.y + 1), z)) break;
          score += (a === yaw ? 2 : 1) * (d < 4 ? 3 : 1);
        }
      }
      if (score > best) { this.yaw = yaw; best = score; }
    }
    this.pitch = -.1;
  }

  respawn() {
    this.pos.copy(this.spawn);
    this.vel.set(0, 0, 0);
    this.health = this.maxHealth;
    this.hunger = this.maxHunger;
    this.travelReserve = 20;
    this.travelGrace = 48;
    this.air = 18;
    this.dead = false;
    this.fallStart = null;
  }

  look(dx, dy) {
    this.yaw -= dx * 0.0022 * this.sensitivity;
    this.pitch -= dy * 0.0022 * this.sensitivity;
    this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
  }

  forwardDir() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  damage(amount, cause = '') {
    if (this.dead || this.fly) return;
    const mitigation = this.getArmorMitigation ? this.getArmorMitigation() : 0;
    if (mitigation > 0) amount *= (1 - mitigation);
    this.health = Math.max(0, this.health - amount);
    if (this.onDamage) this.onDamage(amount, cause);
    if (this.health <= 0) {
      this.dead = true;
      if (this.onDeath) this.onDeath(cause);
    }
  }

  heal(amount) { this.health = Math.min(this.maxHealth, this.health + amount); }
  feed(amount) { this.hunger = Math.min(this.maxHunger, this.hunger + amount); }

  eatFieldFood(key, food, shelter) {
    const travelMeal = ['bread', 'cooked_silverfish', 'smoked_perch', 'roasted_eel', 'trail_ration'].includes(key);
    const hotMeal = /^(cooked_|baked_|beetroot_soup)/.test(key) || key === 'steak';
    if (this.hunger >= this.maxHunger && !(travelMeal && this.travelReserve < 20) &&
        !(shelter && hotMeal && this.health < this.maxHealth)) return false;
    this.feed(food);
    if (travelMeal) this.travelReserve = Math.min(20, this.travelReserve + food * (key === 'trail_ration' ? 1.8 : 0.9));
    if (shelter && hotMeal) this.addEffect('regeneration', 8, 1);
    return true;
  }

  updateTravel(dt, distance, shelter, weather, sailing, cargo = 0) {
    if (this.rules?.keepInventory || this.dead || this.fly) return;
    if (shelter) {
      this.travelGrace = 48;
      if (distance < 2 * dt) this.travelReserve = Math.min(20, this.travelReserve + 0.28 * dt);
      return;
    }
    const effort = distance * (sailing ? 0.63 : (this.sprinting ? 1.6 : 1) * loadRate(cargo)) *
      (weather === 'snow' && !this.fieldGear?.warm ? 1.45 : weather === 'rain' ? 1.16 : 1);
    const charge = Math.max(0, effort - this.travelGrace);
    this.travelGrace = Math.max(0, this.travelGrace - effort);
    this.travelReserve = Math.max(0, this.travelReserve - charge * 0.046);
  }

  addEffect(type, seconds, level = 1) {
    if (type === 'instant_health') {
      this.heal(4 * level);
      return;
    }
    const existing = this.effects.get(type);
    if (existing) {
      existing.seconds = Math.max(existing.seconds, seconds);
      existing.level = Math.max(existing.level, level);
    } else {
      this.effects.set(type, { seconds, level, tick: 0 });
    }
  }

  getEffectLevel(type) { return this.effects.get(type)?.level || 0; }

  updateEffects(dt) {
    for (const [type, e] of this.effects) {
      e.seconds -= dt;
      if (e.seconds <= 0) { this.effects.delete(type); continue; }
      if (type === 'regeneration') {
        e.tick += dt;
        if (e.tick >= 2) {
          e.tick -= 2;
          this.heal(1 * e.level);
        }
      }
    }
  }

  update(dt) {
    if (this.dead) return;
    this.updateEffects(dt);
    // 掉出世界
    if (this.pos.y < -12) {
      this.damage(1000, 'void');
      return;
    }
    const w = this.world;

    // 水中判定
    this.inWater = w.isFluidAt(this.pos.x, this.pos.y + 0.4, this.pos.z) || w.isFluidAt(this.pos.x, this.pos.y + 1.2, this.pos.z);
    const bx = Math.floor(this.pos.x), bz = Math.floor(this.pos.z);
    const ladderAt = (offset) => {
      const id = w.getBlock(bx, Math.floor(this.pos.y + offset), bz);
      return id === B.ladder || id === B.silk_rope;
    };
    const onLadder = !this.fly && (ladderAt(0.05) || ladderAt(0.95));

    // 输入
    const fwd = (this.keys['KeyW'] ? 1 : 0) - (this.keys['KeyS'] ? 1 : 0);
    const strafe = (this.keys['KeyD'] ? 1 : 0) - (this.keys['KeyA'] ? 1 : 0);
    const trial=w.game?.iceTrial;
    // A dedicated brake lets the player hold W without a browser shortcut.
    this.sneaking = !this.fly && !!(this.keys.ControlLeft || this.keys.ControlRight || (trial?.visible && this.keys.KeyX));
    const skateSprint=(trial?.visible || trial?.inGallery) && w.game.touch?.joystickVector?.y<-.83;
    this.sprinting = !this.sneaking && !!(this.keys.ShiftLeft || skateSprint) && fwd > 0 && this.travelReserve > 0.75;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let mx = (-sin * fwd + cos * strafe);
    let mz = (-cos * fwd - sin * strafe);
    const len = Math.hypot(mx, mz);
    if (len > 0) { mx /= len; mz /= len; }

    const gear = this.fieldGear;
    if (!this.fly && w.getBlock(bx, Math.floor(this.pos.y + 1.55), bz) === B.water) {
      this.air = Math.max(0, this.air - dt * (gear?.reedBoots ? 0.68 : 1));
      if (this.air === 0) {
        this.drownTick = (this.drownTick ?? 0) + dt;
        if (this.drownTick > 1) { this.drownTick = 0; this.damage(2, '缺氧'); }
        if (this.dead) return;
      }
    } else {
      this.air = Math.min(18, this.air + dt * 12);
      this.drownTick = 0;
    }
    if (!this.fly && this.inWater && [0.4, 1.2].some((dy) => w.getBlock(bx, Math.floor(this.pos.y + dy), bz) === B.lava)) {
      this.lavaTimer = (this.lavaTimer ?? 0) + dt;
      if (this.lavaTimer >= 0.75) {
        this.lavaTimer = 0;
        this.damage(gear?.warm ? 2 : 4, 'lava');
        if (this.dead) return;
      }
    } else this.lavaTimer = 0;
    const weather = w.game?.frontierSky?.kind;
    let speed = this.sprinting ? SPRINT_SPEED : WALK_SPEED;
    if (this.travelReserve < 3 && !this.fly) speed *= 0.87;
    if (gear?.heavy) speed *= 0.84;
    else if (gear?.light) speed *= 1.12;
    if (this.inWater) speed = SWIM_SPEED * (gear?.reedBoots ? 1.27 : gear?.heavy ? 0.82 : 1);
    if (this.sneaking) speed *= 0.58;
    // 速度药水
    const speedLevel = this.getEffectLevel('speed');
    if (speedLevel > 0) speed *= 1 + 0.2 * speedLevel;
    // 灵魂沙减速
    let skating=false;
    if (this.onGround) {
      const below = w.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y - 0.2), Math.floor(this.pos.z));
      skating=below===B.lake_ice && !this.sneaking;
        if(skating) speed*=trial?.storm?.slow>0 ? .75 : this.iceBoost>0 ? 2.94 : 2.02;
      if (below && BLOCKS[below]?.slow) speed *= 0.45;
      if (below === B.peat && !gear?.reedBoots) speed *= weather === 'rain' ? 0.63 : 0.82;
      if (below === B.snow && !gear?.warm) speed *= weather === 'snow' ? 0.68 : 0.84;
    }

    // 疾跑消耗饥饿
    if (this.sprinting && len > 0 && this.onGround) {
      this.hungerTimer += dt;
      if (this.hungerTimer > (this.rules?.sprintCost ?? 4)) { this.hungerTimer = 0; this.hunger = Math.max(0, this.hunger - 1); }
    }

    // 自然恢复
    if (this.hunger >= 18 && this.health < this.maxHealth) {
      this.regenTimer += dt;
      if (this.regenTimer > 4) { this.regenTimer = 0; this.heal(1); this.hunger = Math.max(0, this.hunger - 1); }
    }
    if (this.hunger <= 0) {
      this.regenTimer += dt;
      if (this.regenTimer > 4) { this.regenTimer = 0; this.damage(1, 'starve'); }
    }

    if (this.fly) {
      this.vel.x = mx * speed * 2;
      this.vel.z = mz * speed * 2;
      this.vel.y = (this.keys['Space'] ? 8 : 0) - (this.keys['ControlLeft'] ? 8 : 0);
    } else if (onLadder) {
      const climb = this.keys['Space'] || (fwd > 0 && this.pitch > 0.25);
      this.vel.x = climb ? 0 : mx * 1.8;
      this.vel.z = climb ? 0 : mz * 1.8;
      this.vel.y = climb ? 3.6 : (this.keys['ShiftLeft'] || fwd < 0 ? -2.6 : 0);
    } else if (this.inWater) {
      this.vel.x = mx * speed;
      this.vel.z = mz * speed;
      this.vel.y -= GRAVITY * 0.25 * dt;
      if (this.keys['Space']) this.vel.y = 3.5;
      this.vel.y = Math.max(-4, Math.min(4, this.vel.y));
    } else {
      // 水平：地面摩擦
      const accel = skating ? (len===0 ? .81 : 4.25) : this.onGround ? 40 : 12;
      const blend = skating ? 1-Math.exp(-accel*dt) : Math.min(1,accel*dt);
      this.vel.x += (mx * speed - this.vel.x) * blend;
      this.vel.z += (mz * speed - this.vel.z) * blend;
      if (!skating && len === 0 && this.onGround) { this.vel.x *= 0.6; this.vel.z *= 0.6; }
      this.vel.y -= GRAVITY * dt;
      if (this.vel.y < -TERMINAL_VEL) this.vel.y = -TERMINAL_VEL;
      if (this.keys['Space'] && this.onGround) {
        this.vel.y = JUMP_VEL;
        this.onGround = false;
      }
    }

    // 掉落伤害记录
    if (!this.fly && !this.inWater && !onLadder) {
      if (this.vel.y < -2 && this.fallStart === null) this.fallStart = this.pos.y;
      if (this.vel.y >= 0) this.fallStart = this.pos.y;
    } else {
      this.fallStart = null;
    }

    // 积分 + 碰撞（分轴移动，子步进防止高速穿透）
    const wasFalling = this.fallStart !== null;
    const step = (dx, dy, dz) => {
      const maxD = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
      const n = Math.max(1, Math.ceil(maxD / 0.4));
      let res = 0;
      for (let i = 0; i < n; i++) {
        const r = this.moveAxis(dx / n, dy / n, dz / n);
        if (r !== 0) { res = r; break; }
      }
      return res;
    };
    step(this.vel.x * dt, 0, 0);
    step(0, 0, this.vel.z * dt);
    const hitGround = step(0, this.vel.y * dt, 0);
    if (hitGround < 0) { // 落地
      if (wasFalling && this.fallStart !== null) {
        const dist = this.fallStart - this.pos.y;
        if (dist > 3 && !this.inWater) {
          this.damage(Math.floor(dist - 3), 'fall');
        }
      }
      this.onGround = true;
      if (!this.inWater && !this.dead) this.lastSafeGround = this.pos.toArray();
      this.vel.y = 0;
      this.fallStart = null;
    } else if (hitGround > 0) {
      this.vel.y = 0;
    } else {
      this.onGround = false;
    }

    this.updateCamera();
  }

  updateCamera(eyeHeight = EYE_HEIGHT) {
    this.camera.position.set(this.pos.x, this.pos.y + eyeHeight, this.pos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // 疾跑 FOV
    const targetFov = this.baseFov + (this.sprinting ? 8 : 0) + (this.iceBoost>0 ? 5 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.5) {
      this.camera.fov += (targetFov - this.camera.fov) * 0.2;
      this.camera.updateProjectionMatrix();
    }
  }

  // 返回碰撞方向：0 无碰撞，-1 落地，1 撞头；x/z 轴返回 0/1
  moveAxis(dx, dy, dz) {
    if (dx === 0 && dy === 0 && dz === 0) return 0;
    this.pos.x += dx; this.pos.y += dy; this.pos.z += dz;
    const minX = Math.floor(this.pos.x - HALF_W), maxX = Math.floor(this.pos.x + HALF_W);
    const minY = Math.floor(this.pos.y), maxY = Math.floor(this.pos.y + HEIGHT - 0.001);
    const minZ = Math.floor(this.pos.z - HALF_W), maxZ = Math.floor(this.pos.z + HALF_W);
    let hit = 0;
    for (let bx = minX; bx <= maxX; bx++) {
      for (let by = minY; by <= maxY; by++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          if (!this.world.isSolid(bx, by, bz)) continue;
          // 碰撞：回退该轴
          if (dx > 0) { this.pos.x = bx - HALF_W - 0.001; hit = 1; }
          else if (dx < 0) { this.pos.x = bx + 1 + HALF_W + 0.001; hit = 1; }
          else if (dz > 0) { this.pos.z = bz - HALF_W - 0.001; hit = 1; }
          else if (dz < 0) { this.pos.z = bz + 1 + HALF_W + 0.001; hit = 1; }
          else if (dy > 0) { this.pos.y = by - HEIGHT - 0.001; hit = 1; }
          else if (dy < 0) { this.pos.y = by + 1; hit = -1; }
          if (hit !== 0) return hit;
        }
      }
    }
    return 0;
  }

  // 玩家脚下/所处位置是否和方块重叠（放置方块时防卡）
  intersectsBlock(bx, by, bz) {
    return (
      bx + 1 > this.pos.x - HALF_W && bx < this.pos.x + HALF_W &&
      by + 1 > this.pos.y && by < this.pos.y + HEIGHT &&
      bz + 1 > this.pos.z - HALF_W && bz < this.pos.z + HALF_W
    );
  }
}
