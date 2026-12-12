// 实体系统：掉落物 + 生物（僵尸/骷髅/苦力怕/猪/牛/羊/鸡）
import * as THREE from 'three';
import { SHADOW_LAYER } from './render/layers.js';
import { getIconCanvas, getIconMaterial } from './textures.js';
import { getDef, B } from './blocks.js';
import { WILDLIFE, wildIntent, clearSight } from './fauna.js';

const GRAVITY = 25;

// ============ 掉落物 ============
export class ItemDrop {
  constructor(world, x, y, z, key, count = 1, durability = 0, ench = []) {
    this.world = world;
    this.key = key;
    this.count = count;
    this.durability = durability;
    this.ench = ench;
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3((Math.random() - 0.5) * 2, 4, (Math.random() - 0.5) * 2);
    this.age = 0;
    this.dead = false;
    this._magDir = new THREE.Vector3();

    const iconName = getDef(key) ? (getDef(key).icon || key) : 'stone';
    const mat = getIconMaterial(iconName);
    this.sprite = new THREE.Sprite(mat);
    this.sprite.scale.set(0.35, 0.35, 1);
    this.sprite.position.copy(this.pos);
  }

  update(dt, playerPos) {
    if (!this.world.getChunk(Math.floor(this.pos.x / 16), Math.floor(this.pos.z / 16))) return;
    this.age += dt;
    if (this.cacheId) {
      this.sprite.position.copy(this.pos);
      this.sprite.position.y += Math.sin(this.age * 3) * 0.065;
      return;
    }
    if (this.age > 300) { this.dead = true; return; }
    this.vel.y -= GRAVITY * dt;
    this.pos.addScaledVector(this.vel, dt);
    // 简单地面碰撞
    if (this.world.isSolid(this.pos.x, this.pos.y - 0.1, this.pos.z)) {
      this.pos.y = Math.floor(this.pos.y - 0.1) + 1.15;
      this.vel.y = 0;
      this.vel.x *= 0.8; this.vel.z *= 0.8;
    }
    // 磁吸
    const d = this.pos.distanceToSquared(playerPos);
    if (this.age > 0.5 && d < 4.84) {
      const dir = this._magDir.copy(playerPos).sub(this.pos).normalize();
      this.pos.addScaledVector(dir, dt * (3 / Math.max(0.3, Math.sqrt(d))));
    }
    this.sprite.position.copy(this.pos);
    this.sprite.position.y += Math.sin(this.age * 3) * 0.05;
  }
}

// ============ 生物 ============
function bodyPart(w, h, d, color, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.MeshLambertMaterial({ color });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  return mesh;
}

const MOB_DEFS = {
  echo_guard: {
    cn: '石壳守卫', hostile: true, echoGuard: true, hp: 22, damage: 6, speed: 2, w: 0.7, h: 1.7, drops: [],
    build() {
      const group = new THREE.Group();
      const legs = [-0.23, 0.23].map((x) => bodyPart(0.27, 0.57, 0.36, 0x444b50, x, 0.3, 0));
      const arms = [-0.42, 0.42].map((x) => bodyPart(0.26, 0.57, 0.40, 0x69736d, x, 1.03, 0));
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.29, 0.08),
        new THREE.MeshBasicMaterial({ color: 0x677975 }),
      );
      core.position.set(0, 1.04, 0.29);
      group.add(...legs, ...arms, bodyPart(0.7, 0.7, 0.53, 0x566059, 0, 0.98, 0),
        bodyPart(0.46, 0.32, 0.4, 0x998866, 0, 1.5, 0), core);
      return { group, arms, legs, core };
    },
  },
  zombie: {
    cn: '僵尸', hostile: true, hp: 20, damage: 3, speed: 2.2, w: 0.6, h: 1.95,
    drops: [['rotten_flesh', 0, 2]], nightOnly: true, burnInSun: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.5, 0.75, 0.28, 0x2a9d8f, 0, 1.2, 0)); // 躯干
      g.add(bodyPart(0.45, 0.45, 0.45, 0x52b788, 0, 1.78, 0)); // 头
      const la = bodyPart(0.2, 0.7, 0.2, 0x52b788, -0.36, 1.25, 0);
      const ra = bodyPart(0.2, 0.7, 0.2, 0x52b788, 0.36, 1.25, 0);
      la.geometry.translate(0, -0.25, 0); ra.geometry.translate(0, -0.25, 0);
      la.position.y = 1.55; ra.position.y = 1.55;
      const ll = bodyPart(0.22, 0.8, 0.22, 0x3a5a80, -0.14, 0.4, 0);
      const rl = bodyPart(0.22, 0.8, 0.22, 0x3a5a80, 0.14, 0.4, 0);
      g.add(la, ra, ll, rl);
      return { group: g, arms: [la, ra], legs: [ll, rl] };
    },
  },
  skeleton: {
    cn: '骷髅', hostile: true, hp: 20, damage: 2, speed: 2.4, w: 0.6, h: 1.95,
    drops: [['bone', 1, 3], ['arrow_item', 0, 2]], nightOnly: true, burnInSun: true, ranged: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.4, 0.7, 0.22, 0xd8d8d8, 0, 1.2, 0));
      g.add(bodyPart(0.42, 0.42, 0.42, 0xe8e8e8, 0, 1.78, 0));
      const la = bodyPart(0.14, 0.65, 0.14, 0xd0d0d0, -0.3, 1.3, 0);
      const ra = bodyPart(0.14, 0.65, 0.14, 0xd0d0d0, 0.3, 1.3, 0);
      const ll = bodyPart(0.15, 0.8, 0.15, 0xc8c8c8, -0.12, 0.4, 0);
      const rl = bodyPart(0.15, 0.8, 0.15, 0xc8c8c8, 0.12, 0.4, 0);
      g.add(la, ra, ll, rl);
      return { group: g, arms: [la, ra], legs: [ll, rl] };
    },
  },
  creeper: {
    cn: '苦力怕', hostile: true, hp: 20, damage: 0, speed: 2.0, w: 0.6, h: 1.7,
    drops: [['gunpowder', 0, 2]], nightOnly: false, explodes: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.45, 0.85, 0.3, 0x4caf50, 0, 1.05, 0));
      g.add(bodyPart(0.42, 0.42, 0.42, 0x43a047, 0, 1.68, 0));
      // 脸
      const face = bodyPart(0.3, 0.25, 0.02, 0x1b3a1d, 0, 1.66, 0.21);
      g.add(face);
      const legs = [];
      for (const [x, z] of [[-0.12, 0.12], [0.12, 0.12], [-0.12, -0.12], [0.12, -0.12]]) {
        const l = bodyPart(0.18, 0.55, 0.18, 0x388e3c, x, 0.28, z);
        legs.push(l); g.add(l);
      }
      return { group: g, arms: [], legs };
    },
  },
  pig: {
    cn: '猪', hostile: false, hp: 10, damage: 0, speed: 1.6, w: 0.9, h: 0.9,
    drops: [['raw_pork', 1, 3]], foods: ['carrot', 'potato', 'beetroot'],
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.8, 0.55, 0.5, 0xf0a5b8, 0, 0.7, 0));
      g.add(bodyPart(0.4, 0.4, 0.35, 0xf0a5b8, 0, 0.8, 0.5));
      g.add(bodyPart(0.18, 0.12, 0.06, 0xd4809a, 0, 0.75, 0.7)); // 鼻子
      const legs = [];
      for (const [x, z] of [[-0.25, 0.18], [0.25, 0.18], [-0.25, -0.18], [0.25, -0.18]]) {
        const l = bodyPart(0.16, 0.45, 0.16, 0xe08ba2, x, 0.22, z);
        legs.push(l); g.add(l);
      }
      return { group: g, arms: [], legs };
    },
  },
  cow: {
    cn: '牛', hostile: false, hp: 10, damage: 0, speed: 1.4, w: 0.9, h: 1.3,
    drops: [['beef_raw', 1, 3], ['leather', 0, 2]], foods: ['wheat'],
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.85, 0.7, 0.55, 0x5d4037, 0, 0.9, 0));
      g.add(bodyPart(0.45, 0.45, 0.4, 0x6d4c41, 0, 1.05, 0.55));
      g.add(bodyPart(0.5, 0.1, 0.1, 0xd7ccc8, 0, 1.32, 0.5)); // 角横杆
      const legs = [];
      for (const [x, z] of [[-0.28, 0.2], [0.28, 0.2], [-0.28, -0.2], [0.28, -0.2]]) {
        const l = bodyPart(0.18, 0.55, 0.18, 0x4e342e, x, 0.27, z);
        legs.push(l); g.add(l);
      }
      return { group: g, arms: [], legs };
    },
  },
  sheep: {
    cn: '羊', hostile: false, hp: 8, damage: 0, speed: 1.5, w: 0.9, h: 1.2,
    drops: [['raw_mutton', 1, 2]], foods: ['wheat'],
    build() {
      const g = new THREE.Group();
      // 皮肤身体（剪毛后可见）
      const skin = bodyPart(0.7, 0.55, 0.45, 0xd7c9b8, 0, 0.85, 0);
      // 羊毛外层
      const wool = bodyPart(0.85, 0.65, 0.55, 0xeceff1, 0, 0.85, 0);
      g.add(skin, wool);
      g.add(bodyPart(0.38, 0.38, 0.34, 0xd7c9b8, 0, 0.95, 0.55));
      const legs = [];
      for (const [x, z] of [[-0.26, 0.18], [0.26, 0.18], [-0.26, -0.18], [0.26, -0.18]]) {
        const l = bodyPart(0.16, 0.5, 0.16, 0xb0a593, x, 0.25, z);
        legs.push(l); g.add(l);
      }
      return { group: g, arms: [], legs, wool };
    },
  },
  chicken: {
    cn: '鸡', hostile: false, hp: 4, damage: 0, speed: 1.8, w: 0.4, h: 0.7,
    drops: [['feather', 0, 2], ['egg', 0, 1], ['raw_chicken', 1, 1]], foods: ['wheat_seeds'],
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.35, 0.35, 0.4, 0xfafafa, 0, 0.45, 0));
      g.add(bodyPart(0.25, 0.28, 0.25, 0xffffff, 0, 0.75, 0.25));
      g.add(bodyPart(0.08, 0.08, 0.12, 0xff9800, 0, 0.72, 0.42)); // 喙
      const ll = bodyPart(0.06, 0.3, 0.06, 0xff9800, -0.08, 0.15, 0);
      const rl = bodyPart(0.06, 0.3, 0.06, 0xff9800, 0.08, 0.15, 0);
      g.add(ll, rl);
      return { group: g, arms: [], legs: [ll, rl] };
    },
  },
  // ---- 新增主世界生物 ----
  spider: {
    cn: '蜘蛛', hostile: true, hp: 16, damage: 2, speed: 3.2, w: 1.4, h: 0.9,
    drops: [['string', 0, 2], ['spider_eye', 0, 1]], nightOnly: true, climbs: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(1.1, 0.5, 0.9, 0x3b2f2f, 0, 0.7, 0));
      g.add(bodyPart(0.5, 0.4, 0.45, 0x2d2424, 0, 0.72, 0.65));
      // 红眼
      g.add(bodyPart(0.34, 0.12, 0.02, 0xdd2222, 0, 0.78, 0.88));
      const legs = [];
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const l = bodyPart(0.5, 0.08, 0.08, 0x241c1c, side * 0.75, 0.75, -0.3 + i * 0.22);
          l.rotation.z = side * 0.5;
          legs.push(l); g.add(l);
        }
      }
      return { group: g, arms: [], legs };
    },
  },
  enderman: {
    cn: '末影人', hostile: false, neutral: true, hp: 40, damage: 7, speed: 3.0, w: 0.6, h: 2.9,
    drops: [['ender_pearl', 0, 1]], nightOnly: true, teleports: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.45, 1.1, 0.25, 0x101010, 0, 1.6, 0));
      g.add(bodyPart(0.45, 0.45, 0.45, 0x161616, 0, 2.5, 0));
      // 紫眼
      g.add(bodyPart(0.36, 0.06, 0.02, 0xcc66ff, 0, 2.52, 0.23));
      const la = bodyPart(0.12, 1.3, 0.12, 0x101010, -0.32, 1.7, 0);
      const ra = bodyPart(0.12, 1.3, 0.12, 0x101010, 0.32, 1.7, 0);
      const ll = bodyPart(0.14, 1.1, 0.14, 0x0c0c0c, -0.13, 0.55, 0);
      const rl = bodyPart(0.14, 1.1, 0.14, 0x0c0c0c, 0.13, 0.55, 0);
      g.add(la, ra, ll, rl);
      return { group: g, arms: [la, ra], legs: [ll, rl] };
    },
  },
  // ---- 末地 BOSS ----
  ender_dragon: {
    cn: '末影龙', hostile: true, boss: true, hp: 200, damage: 10, speed: 8, w: 3.0, h: 2.0,
    drops: [['dragon_egg', 1, 1]], flies: true,
    build() {
      const g = new THREE.Group();
      // 身体（长条状）
      g.add(bodyPart(1.2, 1.0, 2.8, 0x101015, 0, 0, 0));
      // 头
      const head = bodyPart(0.8, 0.8, 1.0, 0x15151a, 0, 0.2, 2.0);
      g.add(head);
      // 紫眼
      g.add(bodyPart(0.5, 0.1, 0.05, 0xcc33ff, 0, 0.35, 2.52));
      // 尾巴段
      const tail1 = bodyPart(0.9, 0.8, 1.4, 0x101015, 0, -0.1, -2.0);
      const tail2 = bodyPart(0.6, 0.5, 1.2, 0x101015, 0, -0.2, -3.4);
      g.add(tail1, tail2);
      // 翅膀
      const lw = bodyPart(2.4, 0.15, 1.2, 0x1a0a1a, -1.8, 0.4, -0.2);
      const rw = bodyPart(2.4, 0.15, 1.2, 0x1a0a1a, 1.8, 0.4, -0.2);
      g.add(lw, rw);
      return { group: g, arms: [lw, rw], legs: [], head, tail1, tail2 };
    },
  },
  slime: {
    cn: '史莱姆', hostile: true, hp: 16, damage: 3, speed: 1.5, w: 1.2, h: 1.2,
    drops: [['slime_ball', 0, 2]], hops: true, size: 2,
    build() {
      const g = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({ color: 0x6fc25a, transparent: true, opacity: 0.75 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), mat);
      body.position.y = 0.55;
      g.add(body);
      const face = bodyPart(0.5, 0.25, 0.02, 0x2d5a22, 0, 0.6, 0.56);
      g.add(face);
      return { group: g, arms: [], legs: [] };
    },
  },
  bat: {
    cn: '蝙蝠', hostile: false, hp: 6, damage: 0, speed: 2.5, w: 0.5, h: 0.5,
    drops: [], flies: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.3, 0.3, 0.25, 0x4a3626, 0, 0.3, 0));
      g.add(bodyPart(0.22, 0.2, 0.18, 0x5a4230, 0, 0.5, 0.15));
      const lw = bodyPart(0.5, 0.02, 0.3, 0x3a2a1e, -0.35, 0.35, 0);
      const rw = bodyPart(0.5, 0.02, 0.3, 0x3a2a1e, 0.35, 0.35, 0);
      g.add(lw, rw);
      return { group: g, arms: [lw, rw], legs: [] };
    },
  },
  wolf: {
    cn: '狼', hostile: false, neutral: true, hp: 8, damage: 3, speed: 3.0, w: 0.7, h: 0.85,
    drops: [], tameable: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.55, 0.45, 0.85, 0xb8b8b8, 0, 0.55, 0));
      g.add(bodyPart(0.35, 0.35, 0.3, 0xc8c8c8, 0, 0.72, 0.55));
      g.add(bodyPart(0.12, 0.1, 0.14, 0x888888, 0, 0.66, 0.75)); // 鼻子
      const tail = bodyPart(0.1, 0.1, 0.35, 0xa0a0a0, 0, 0.65, -0.55);
      tail.rotation.x = -0.5;
      g.add(tail);
      const legs = [];
      for (const [x, z] of [[-0.18, 0.28], [0.18, 0.28], [-0.18, -0.28], [0.18, -0.28]]) {
        const l = bodyPart(0.12, 0.35, 0.12, 0x989898, x, 0.17, z);
        legs.push(l); g.add(l);
      }
      return { group: g, arms: [], legs, tail };
    },
  },
  // ---- 下界生物 ----
  zombie_piglin: {
    cn: '僵尸猪人', hostile: false, neutral: true, hp: 20, damage: 5, speed: 2.3, w: 0.6, h: 1.95,
    drops: [['rotten_flesh', 0, 1], ['gold_nugget', 0, 1]], nether: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(0.5, 0.75, 0.28, 0x7da05c, 0, 1.2, 0));
      g.add(bodyPart(0.45, 0.45, 0.45, 0xe09aa8, 0, 1.78, 0)); // 猪头
      g.add(bodyPart(0.16, 0.1, 0.08, 0xc07888, 0, 1.7, 0.26)); // 猪鼻
      const la = bodyPart(0.2, 0.7, 0.2, 0x7da05c, -0.36, 1.25, 0);
      const ra = bodyPart(0.2, 0.7, 0.2, 0x7da05c, 0.36, 1.25, 0);
      const ll = bodyPart(0.22, 0.8, 0.22, 0x5a7040, -0.14, 0.4, 0);
      const rl = bodyPart(0.22, 0.8, 0.22, 0x5a7040, 0.14, 0.4, 0);
      g.add(la, ra, ll, rl);
      return { group: g, arms: [la, ra], legs: [ll, rl] };
    },
  },
  ghast: {
    cn: '恶魂', hostile: true, hp: 10, damage: 0, speed: 1.2, w: 2.5, h: 2.5,
    drops: [['ghast_tear', 0, 1], ['gunpowder', 0, 2]], nether: true, flies: true, shootsFireball: true,
    build() {
      const g = new THREE.Group();
      g.add(bodyPart(2.2, 2.2, 2.2, 0xe8e8e8, 0, 1.4, 0));
      // 眼和嘴
      g.add(bodyPart(0.25, 0.4, 0.05, 0x333333, -0.5, 1.5, 1.12));
      g.add(bodyPart(0.25, 0.4, 0.05, 0x333333, 0.5, 1.5, 1.12));
      g.add(bodyPart(0.5, 0.6, 0.05, 0x442222, 0, 0.9, 1.12));
      // 触手
      for (const [x, z] of [[-0.7, 0.5], [0, 0.6], [0.7, 0.5], [-0.5, -0.4], [0.4, -0.5]]) {
        g.add(bodyPart(0.25, 1.0, 0.25, 0xd8d8d8, x, 0.0, z));
      }
      return { group: g, arms: [], legs: [] };
    },
  },
  magma_cube: {
    cn: '岩浆怪', hostile: true, hp: 16, damage: 4, speed: 1.6, w: 1.2, h: 1.2,
    drops: [['magma_cream', 0, 1]], nether: true, hops: true, size: 2,
    build() {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 1.1, 1.1),
        new THREE.MeshLambertMaterial({ color: 0x3a1a10, emissive: 0xaa3300, emissiveIntensity: 0.5 })
      );
      body.position.y = 0.55;
      g.add(body);
      const face = bodyPart(0.5, 0.25, 0.02, 0xffcc66, 0, 0.6, 0.56);
      g.add(face);
      return { group: g, arms: [], legs: [] };
    },
  },
};

let mobIdCounter = 1;

// ---------- 轻量局部路径探测（敌对/被动生物共用）----------
function groundY(world, x, y, z, maxDrop = 3) {
  const fx = Math.floor(x), fz = Math.floor(z);
  const start = Math.floor(y) + 2;
  const end = Math.floor(y) - maxDrop;
  for (let gy = start; gy >= end; gy--) {
    if (world.isSolid(fx, gy, fz)) return gy + 1;
  }
  return null;
}

function bodyClear(world, x, y, z, h) {
  const fx = Math.floor(x), fz = Math.floor(z);
  for (let by = Math.floor(y); by < y + h; by++) {
    if (world.isSolid(fx, by, fz)) return false;
  }
  return true;
}

function probeDir(world, mob, dir, lookDist = 1.5) {
  let lastY = mob.pos.y;
  for (let s = 0.2; s <= lookDist; s += 0.2) {
    const px = mob.pos.x + dir.x * s;
    const pz = mob.pos.z + dir.z * s;
    const gy = groundY(world, px, lastY, pz, 3);
    if (gy === null) return { ok: false };
    const dy = gy - lastY;
    if (dy > 1.05) return { ok: false };
    if (lastY - gy > 2.0) return { ok: false };
    if (!bodyClear(world, px, gy, pz, mob.effH)) return { ok: false };
    lastY = gy;
  }
  return { ok: true };
}

function bestMoveDir(mob, targetDir) {
  const candidates = [0, -0.55, 0.55, -1.1, 1.1];
  let best = null, bestScore = -Infinity;
  for (const off of candidates) {
    const yaw = mob.yaw + off;
    const dir = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    if (!probeDir(mob.world, mob, dir, 1.5).ok) continue;
    const score = dir.dot(targetDir);
    if (score > bestScore) { bestScore = score; best = dir; }
  }
  return best;
}

function canReachInMelee(mob, player, yDifference) {
  return Math.abs(yDifference) < Math.max(1.15, mob.effH * 0.72) &&
    clearSight(mob.world, mob.pos, player.pos, Math.min(mob.effH * 0.62, 1.22), 0.82);
}

function openSide(mob) {
  const left  = new THREE.Vector3(-Math.sin(mob.yaw - Math.PI / 2), 0, -Math.cos(mob.yaw - Math.PI / 2));
  const right = new THREE.Vector3(-Math.sin(mob.yaw + Math.PI / 2), 0, -Math.cos(mob.yaw + Math.PI / 2));
  const lOk = probeDir(mob.world, mob, left, 1.0).ok;
  const rOk = probeDir(mob.world, mob, right, 1.0).ok;
  if (lOk && !rOk) return -1;
  if (rOk && !lOk) return 1;
  return Math.random() < 0.5 ? -1 : 1;
}

for (const [type, profile] of Object.entries(WILDLIFE)) {
  MOB_DEFS[type] = {
    cn: profile.name, fauna: profile, hostile: !profile.territory, neutral: !!profile.territory,
    hp: profile.hp, damage: profile.damage, speed: profile.speed, w: 0.72, h: 1.18,
    drops: [[profile.material, 1, 2]],
    build() {
      const group = new THREE.Group();
      const legs = [];
      for (const x of [-0.28, 0.28]) {
        for (const z of [-0.36, 0.29]) legs.push(bodyPart(0.2, 0.4, 0.22, profile.color, x, 0.22, z));
      }
      const body = bodyPart(0.68, 0.57, 0.94, profile.color, 0, 0.65, 0);
      const head = bodyPart(0.49, 0.32, 0.31, profile.color, 0, 0.74, 0.54);
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.06),
        new THREE.MeshBasicMaterial({ color: profile.accent }));
      core.position.set(0, 0.8, 0.712);
      group.add(body, head, core, ...legs);
      if (profile.armor) {
        group.add(bodyPart(0.75, 0.27, 0.84, 0x939170, 0, 1.01, -0.05));
      } else if (type === 'ridge_ram') {
        for (const x of [-0.23, 0.23]) group.add(bodyPart(0.15, 0.44, 0.16, 0xdcccac, x, 1.08, 0.48));
      } else {
        for (const x of [-0.28, 0.28]) group.add(bodyPart(0.13, 0.31, 0.3, profile.accent, x, 0.98, 0.24));
      }
      return { group, arms: [], legs, core };
    },
  };
}

export class Mob {
  constructor(world, type, x, y, z, opts = {}) {
    this.id = mobIdCounter++;
    this.world = world;
    this.type = type;
    this.def = MOB_DEFS[type];
    this.size = opts.size || this.def.size || 1; // 史莱姆/岩浆怪尺寸
    this.pos = new THREE.Vector3(x, y, z);
    this.vel = new THREE.Vector3();
    this.yaw = Math.random() * Math.PI * 2;
    this.hp = this.def.hp * (this.def.hops ? this.size : 1);
    this.dead = false;
    this.aggro = false;      // 中立生物被激怒
    this.tamed = false;      // 狼被驯服
    this.attackCooldown = 0;
    this.wanderTimer = 0;
    this.wanderDir = 0;
    this.animPhase = Math.random() * 10;
    this.fuse = -1; // 苦力怕引信
    this.shootCooldown = 2;
    this.hurtFlash = 0;
    this.teleportTimer = 3;
    this.flyDir = new THREE.Vector3();
    this.flyTimer = 0;

    // BOSS 状态
    this.phase = 'circle';
    this.phaseTimer = 0;
    this.breathCooldown = 0;
    this.chargeCooldown = 0;
    this.crystalHealTimer = 0;
    this.flyCenter = new THREE.Vector3();
    this.flyRadius = 40;
    this.flyAngle = 0;
    this.perchY = 55;

    // 成长 / 繁殖 / 恐慌 / 剪毛状态
    this.scale = (this.def.hops ? this.size / (this.def.size || 1) : 1) * (opts.baby ? 0.5 : 1);
    this.baby = !!opts.baby;
    this.growAge = 0;
    this.speedMul = this.baby ? 0.5 : 1;
    this.loveTimer = 0;
    this.breedCooldown = 0;
    this.loveSearchTimer = 0;
    this._loveNearest = null;
    this.sheared = false;
    this.regrowTimer = 0;
    this.panicTimer = 0;
    this.panicDir = new THREE.Vector3();
    this.pathTimer = 0;
    this.currentMoveDir = new THREE.Vector3();
    this.avoidSide = 0;
    this._t = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._lastPos = new THREE.Vector3();

    const built = this.def.build();
    this.group = built.group;
    this.group.traverse(part => { if (part.isMesh) part.layers.enable(SHADOW_LAYER); });
    this.arms = built.arms;
    this.legs = built.legs;
    this.wool = built.wool || null;
    if (this.def.echoGuard || this.def.fauna) {
      this.guardCore = built.core;
      this.guardPhase = 'seek';
      this.guardTimer = 0;
      this.guardAim = new THREE.Vector3();
    }
    if (this.def.fauna) this.wildHome = this.pos.clone();
    this.group.scale.setScalar(this.scale);
    this.group.position.copy(this.pos);
  }

  // 实际碰撞/逻辑尺寸
  get effW() { return this.def.w * this.scale; }
  get effH() { return this.def.h * this.scale; }

  setShearedVisual() {
    if (this.wool) this.wool.visible = !this.sheared;
  }

  shear() {
    if (this.type !== 'sheep' || this.sheared) return 0;
    this.sheared = true;
    this.regrowTimer = 120;
    this.setShearedVisual();
    return 1 + Math.floor(Math.random() * 3);
  }

  feed(foodKey) {
    if (!this.def.foods || !this.def.foods.includes(foodKey)) return false;
    if (this.baby) return false;
    if (this.breedCooldown > 0) return false;
    if (this.loveTimer > 0) return false;
    this.loveTimer = 60;
    return true;
  }

  damage(amount, fromPos) {
    if (this.def.echoGuard && this.guardPhase !== 'open') return false;
    if (this.def.fauna) {
      this.wildProvoked = true;
      if (this.def.fauna.armor && this.guardPhase !== 'open') {
        const dx = (fromPos?.x ?? this.pos.x) - this.pos.x, dz = (fromPos?.z ?? this.pos.z) - this.pos.z;
        const dot = (dx * Math.sin(this.yaw + Math.PI) + dz * Math.cos(this.yaw + Math.PI)) / Math.max(0.01, Math.hypot(dx, dz));
        if (!fromPos || dot > 0.38) return false;
      }
    }
    this.hp -= amount;
    this.hurtFlash = 0.25;
    for (const child of this.group.children) child.material.emissive?.setHex(0x881111);
    // 中立生物被激怒
    if (this.def.neutral && !this.tamed) this.aggro = true;
    // 被动生物恐慌逃跑
    if (!this.def.hostile && !this.def.neutral) {
      this.panicTimer = 3;
      if (fromPos) {
        const dir = this._t[0].copy(this.pos).sub(fromPos).setY(0);
        if (dir.lengthSq() > 0.0001) this.panicDir.copy(dir.normalize());
        else this.panicDir.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
      } else {
        this.panicDir.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
      }
    }
    // 末影人受击瞬移
    if (this.def.teleports && Math.random() < 0.5) this.teleport();
    // 击退
    if (fromPos) {
      const dir = this._t[0].copy(this.pos).sub(fromPos).setY(0).normalize();
      this.vel.addScaledVector(dir, 5);
      this.vel.y = 4;
    }
    if (this.hp <= 0) this.dead = true;
  }

  guardMovement(dt, player, toPlayer, distXZ, onAttackPlayer) {
    const phase = this.guardPhase;
    if (phase === 'seek') {
      if (player.dead || Math.abs(toPlayer.y) > 1.7 || distXZ > 18) return null;
      const aim = this._t[1].copy(toPlayer).setY(0).normalize();
      this.yaw = Math.atan2(aim.x, aim.z) - Math.PI;
      if (distXZ > 4.5) return bestMoveDir(this, aim) || aim;
      this.guardAim.copy(aim);
      this.setGuardPhase('windup', 0.95, 0xffac49);
      this.vel.x = this.vel.z = 0;
      return null;
    }
    this.guardTimer -= dt;
    if (phase === 'windup' && this.guardTimer <= 0) {
      this.guardHit = false;
      this.setGuardPhase('rush', 0.54, 0xff6052);
    } else if (phase === 'rush') {
      if (!this.guardHit && !player.dead && distXZ < 1.25 && Math.abs(toPlayer.y) < 1.5 &&
          clearSight(this.world, this.pos, player.pos)) {
        this.guardHit = true;
        onAttackPlayer(this.def.damage, this.def.cn);
      }
      if (this.guardTimer <= 0) {
        this.vel.x = this.vel.z = 0;
        this.setGuardPhase('open', 2.35, 0x75f9ce);
        return null;
      }
      return this.guardAim;
    } else if (phase === 'open' && this.guardTimer <= 0) {
      this.setGuardPhase('seek', 0, 0x677975);
    }
    return null;
  }

  setGuardPhase(phase, time, color) {
    this.guardPhase = phase;
    this.guardTimer = time;
    this.guardCore.material.color.setHex(color);
  }

  wildMovement(dt, player, toPlayer, distXZ, onAttackPlayer, shoot) {
    const profile = this.def.fauna;
    const { bait, light } = this.world.game?.ecology?.perceive(this) ?? { bait: null, light: 0 };
    const homeDistance = this.pos.distanceTo(this.wildHome);
    const intent = wildIntent(profile, {
      distance: distXZ, homeDistance, playerHomeDistance: player.pos.distanceTo(this.wildHome), light,
      quiet: (player.sneaking || player.fieldGear?.hood) && !player.sprinting, provoked: this.wildProvoked, bait,
      patrol: this.wildPatrol?.length > 1,
    });
    this.wildIntent = intent;
    const moveToward = (point, away = false) => {
      const aim = this._t[1].copy(point).sub(this.pos).setY(0).normalize();
      if (away) aim.negate();
      this.yaw = Math.atan2(aim.x, aim.z) - Math.PI;
      return bestMoveDir(this, aim) || aim;
    };
    if (player.dead || (intent !== 'attack' && this.guardPhase === 'seek')) {
      if (this.guardPhase !== 'seek') this.setGuardPhase('seek', 0, profile.accent);
      if (intent === 'avoid' && distXZ < 9) return moveToward(player.pos, true);
      if (intent === 'home' && homeDistance > 1.2) {
        this.wildProvoked = false;
        return moveToward(this.wildHome);
      }
      if (intent === 'bait' && this.pos.distanceTo(bait) > 1.2) return moveToward(bait);
      if (intent === 'watch' && this.wildPatrol && distXZ > 5) {
        const target = this.wildPatrol[this.wildPatrolIndex ?? 0];
        if (this.pos.distanceTo(target) < 1.3) this.wildPatrolIndex = ((this.wildPatrolIndex ?? 0) + 1) % this.wildPatrol.length;
        else return moveToward(target);
      }
      return null;
    }
    if (profile.tactic !== 'ranged') return this.wildMelee(profile.tactic, dt, player, toPlayer, distXZ, onAttackPlayer);

    if (this.guardPhase === 'seek') {
      if (!clearSight(this.world, this.pos, player.pos, 0.8, 1.1) || distXZ < 2.5) {
        const side = (this.wildPatrolIndex ?? 0) % 2 ? -1 : 1;
        const flank = this._t[2].set(-toPlayer.z * side, 0, toPlayer.x * side).normalize();
        const move = bestMoveDir(this, flank);
        if (!move) this.wildPatrolIndex = side === 1 ? 1 : 0;
        return move ?? flank;
      }
      if (distXZ > 9) return moveToward(player.pos);
      this.aimPoint = player.pos.clone().add(new THREE.Vector3(0, 1.05, 0));
      this.setGuardPhase('windup', 0.85, 0xffba64);
    } else {
      this.guardTimer -= dt;
      if (this.guardTimer <= 0) {
        if (this.guardPhase === 'windup') {
          // 朝蓄势前的位置射击，躲到掩体后可以让飞矢撞墙。
          const from = this._t[1].copy(this.pos).add(this._t[2].set(0, 0.84, 0));
          shoot(from, this.aimPoint);
          this.setGuardPhase('open', 1.6, 0x84e2cc);
        } else this.setGuardPhase('seek', 0, profile.accent);
      }
    }
    return null;
  }

  wildMelee(tactic, dt, player, toPlayer, distance, hit) {
    const phase = this.guardPhase;
    if (phase === 'seek') {
      if (Math.abs(toPlayer.y) > 1.5) return null;
      const aim = this._t[1].copy(toPlayer).setY(0).normalize();
      const visible = clearSight(this.world, this.pos, player.pos);
      const range = tactic === 'ram' ? 6.2 : tactic === 'shell' ? 3.1 : 3.7;
      if (distance > range || !visible) {
        if (tactic === 'ambush') {
          const sign = this.avoidSide || 1;
          const side = this._t[2].set(aim.x - aim.z * 0.95 * sign, 0, aim.z + aim.x * 0.95 * sign).normalize();
          const path = bestMoveDir(this, side);
          if (path) return path;
          this.avoidSide = -sign;
        }
        return bestMoveDir(this, aim) ?? aim;
      }
      this.yaw = Math.atan2(aim.x, aim.z) - Math.PI;
      this.guardAim.copy(aim);
      this.vel.x = this.vel.z = 0;
      this.setGuardPhase('windup', tactic === 'ambush' ? 0.57 : tactic === 'shell' ? 0.83 : 1.16, 0xffb054);
      return null;
    }
    this.guardTimer -= dt;
    if (phase === 'windup' && this.guardTimer <= 0) {
      this.guardHit = false;
      this.setGuardPhase('rush', tactic === 'ram' ? 0.78 : tactic === 'shell' ? 0.5 : 0.48, 0xff6052);
    } else if (phase === 'rush') {
      const nx = this.pos.x + this.guardAim.x * 0.67, nz = this.pos.z + this.guardAim.z * 0.67;
      const rock = tactic === 'ram' && this.world.isSolid(nx, this.pos.y + 0.62, nz);
      if (rock || this.guardTimer <= 0) {
        this.vel.x = this.vel.z = 0;
        this.setGuardPhase('open', rock ? 2.65 : tactic === 'shell' ? 2 : 0.76, 0x75f9ce);
        return null;
      }
      if (!this.guardHit && distance < 1.25 && canReachInMelee(this, player, toPlayer.y)) {
        this.guardHit = true;
        hit(this.def.damage, this.def.cn);
      }
      return this.guardAim;
    } else if (phase === 'open' && this.guardTimer <= 0) {
      this.setGuardPhase('seek', 0, this.def.fauna.accent);
    }
    return null;
  }

  teleport(nearPos = null) {
    for (let i = 0; i < 10; i++) {
      const cx = nearPos ? nearPos.x : this.pos.x;
      const cz = nearPos ? nearPos.z : this.pos.z;
      const x = cx + (Math.random() - 0.5) * 16;
      const z = cz + (Math.random() - 0.5) * 16;
      const y = this.world.surfaceY(Math.floor(x), Math.floor(z)) + 1;
      if (!this.world.isSolid(x, y, z) && !this.world.isSolid(x, y + 1, z) && !this.world.isFluidAt(x, y, z)) {
        this.pos.set(x, y, z);
        return;
      }
    }
  }

  update(dt, player, isDay, onAttackPlayer, onExplode, spawnArrow, spawnFireball, allMobs = null, spawnDragonBreath = null) {
    if (this.dead) return;
    this.spawnDragonBreath = spawnDragonBreath;
    if (this.hurtFlash > 0) {
      this.hurtFlash -= dt;
      if (this.hurtFlash <= 0) for (const c of this.group.children) c.material.emissive?.setHex(0x000000);
    }

    const toPlayer = this._t[0].copy(player.pos).sub(this.pos);
    const distXZ = Math.hypot(toPlayer.x, toPlayer.z);
    const def = this.def;

    // ============ BOSS（末影龙） ============
    if (def.boss) {
      this.phaseTimer -= dt;
      this.breathCooldown -= dt;
      this.chargeCooldown -= dt;
      this.crystalHealTimer -= dt;
      const dist3 = toPlayer.length();

      // 水晶治疗：每 1 秒扫描一次
      if (this.crystalHealTimer <= 0) {
        this.crystalHealTimer = 1;
        let crystals = 0;
        const cx = Math.floor(this.pos.x), cy = Math.floor(this.pos.y), cz = Math.floor(this.pos.z);
        for (let x = cx - 60; x <= cx + 60 && crystals < 10; x += 4) {
          for (let y = cy - 30; y <= cy + 30 && crystals < 10; y += 4) {
            for (let z = cz - 60; z <= cz + 60 && crystals < 10; z += 4) {
              if (this.world.getBlock(x, y, z) === B.end_crystal) crystals++;
            }
          }
        }
        if (crystals > 0 && this.hp < def.hp) this.hp = Math.min(def.hp, this.hp + 1);
      }

      // 阶段切换
      if (this.phaseTimer <= 0) {
        const roll = Math.random();
        if (roll < 0.4) { this.phase = 'circle'; this.phaseTimer = 4 + Math.random() * 3; }
        else if (roll < 0.7) { this.phase = 'strafe'; this.phaseTimer = 4 + Math.random() * 3; }
        else if (roll < 0.9) { this.phase = 'charge'; this.phaseTimer = 3; this.chargeTarget = player.pos.clone(); }
        else { this.phase = 'perch'; this.phaseTimer = 5; }
      }

      let targetPos = null;
      if (this.phase === 'circle') {
        this.flyAngle += dt * 0.4;
        const fx = this.flyCenter.x + Math.cos(this.flyAngle) * this.flyRadius;
        const fz = this.flyCenter.z + Math.sin(this.flyAngle) * this.flyRadius;
        const fy = 65 + Math.sin(this.flyAngle * 2) * 8;
        targetPos = this._t[1].set(fx, fy, fz);
      } else if (this.phase === 'strafe') {
        // 保持与玩家水平距离 25-40，y 接近玩家
        const desired = 28 + Math.sin(performance.now() * 0.001) * 8;
        const dir = this._t[2].copy(toPlayer).setY(0).normalize();
        const side = this._t[3].set(-dir.z, 0, dir.x).multiplyScalar(12);
        targetPos = this._t[1].copy(player.pos).add(dir.multiplyScalar(-desired)).add(side).setY(player.pos.y + 8 + Math.sin(this.flyAngle) * 5);
        // 发射龙息
        if (this.breathCooldown <= 0 && dist3 < 60) {
          this.breathCooldown = 2;
          const from = this._t[2].copy(this.pos).add(this._t[3].set(0, 0.5, 0));
          const to = this._t[3].copy(player.pos).add(this._t[3].set(0, 1, 0));
          if (this.spawnDragonBreath) this.spawnDragonBreath(from, to);
        }
      } else if (this.phase === 'charge') {
        targetPos = this._t[1].copy(this.chargeTarget || player.pos);
      } else if (this.phase === 'perch') {
        targetPos = this._t[1].set(this.flyCenter.x, this.perchY, this.flyCenter.z);
      }

      if (targetPos) {
        const moveDir = this._t[2].copy(targetPos).sub(this.pos);
        const dist = moveDir.length();
        moveDir.normalize();
        const speed = this.phase === 'charge' ? def.speed * 1.6 : def.speed;
        this.vel.copy(moveDir).multiplyScalar(speed);
        const step = speed * dt;
        if (dist > step) {
          this.pos.addScaledVector(moveDir, step);
        } else {
          this.pos.copy(targetPos);
          // 冲撞结束切回盘旋
          if (this.phase === 'charge') { this.phase = 'circle'; this.phaseTimer = 3; }
        }
      }

      // 朝向
      this.group.position.copy(this.pos);
      this.group.lookAt(player.pos.x, this.pos.y, player.pos.z);
      // 翅膀扇动
      this.animPhase += dt * 8;
      const flap = Math.sin(this.animPhase) * 0.6;
      for (let i = 0; i < this.arms.length; i++) this.arms[i].rotation.z = flap * (i === 0 ? 1 : -1);

      // 碰撞玩家
      if (dist3 < 2.8 && this.attackCooldown <= 0 && !player.dead) {
        this.attackCooldown = 1;
        onAttackPlayer(def.damage, def.cn);
      }
      this.attackCooldown -= dt;
      return;
    }

    // 阳光下燃烧
    if (def.burnInSun && isDay && !this.world.isSolid(this.pos.x, this.pos.y + this.effH + 1, this.pos.z)) {
      this.burnTimer = (this.burnTimer || 0) + dt;
      if (this.burnTimer > 1.5) { this.damage(2 * dt * 2); for (const c of this.group.children) c.material.emissive?.setHex(0xcc4400); }
    } else this.burnTimer = 0;

    // 苦力怕引信
    if (def.explodes) {
      if (this.fuse >= 0) {
        this.fuse += dt;
        const s = 1 + Math.sin(this.fuse * 20) * 0.08 + this.fuse * 0.15;
        this.group.scale.setScalar(s * this.scale);
        if (this.fuse > 1.5) {
          onExplode(this.pos, 3);
          this.dead = true;
          return;
        }
        if (distXZ > 5 || !canReachInMelee(this, player, toPlayer.y)) { this.fuse = -1; this.group.scale.setScalar(this.scale); }
      } else if (distXZ < 2.2 && !player.dead && canReachInMelee(this, player, toPlayer.y)) {
        this.fuse = 0;
      }
    }

    // ============ 飞行生物（蝙蝠/恶魂） ============
    if (def.flies) {
      this.flyTimer -= dt;
      if (def.shootsFireball && !player.dead) {
        // 恶魂：悬停在高处，朝玩家射火球
        const dist3 = toPlayer.length();
        if (this.flyTimer <= 0) {
          this.flyTimer = 3 + Math.random() * 3;
          this.flyDir.set((Math.random() - 0.5), (Math.random() - 0.3) * 0.5, (Math.random() - 0.5)).normalize();
        }
        // 保持与玩家距离 15-25
        if (dist3 < 15) {
          this._t[1].copy(toPlayer).normalize().negate();
          this.flyDir.copy(this._t[1]);
        }
        this.vel.copy(this.flyDir).multiplyScalar(def.speed);
        this.shootCooldown -= dt;
        if (dist3 < 32 && this.shootCooldown <= 0) {
          this.shootCooldown = 4;
          const from = this._t[1].copy(this.pos).add(this._t[2].set(0, 1, 0));
          const to = this._t[3].copy(player.pos).add(this._t[2].set(0, 1, 0));
          spawnFireball(from, to);
        }
      } else {
        // 蝙蝠：随机乱飞
        if (this.flyTimer <= 0) {
          this.flyTimer = 1 + Math.random() * 2;
          this.flyDir.set((Math.random() - 0.5), (Math.random() - 0.5) * 0.7, (Math.random() - 0.5)).normalize();
        }
        this.vel.copy(this.flyDir).multiplyScalar(def.speed);
      }
      // 飞行移动（无重力，撞墙反弹）
      const nx = this.pos.x + this.vel.x * dt;
      const ny = this.pos.y + this.vel.y * dt;
      const nz = this.pos.z + this.vel.z * dt;
      if (!this.world.isSolid(nx, ny, nz) && !this.world.isSolid(nx, ny + this.effH * 0.5, nz)) {
        this.pos.set(nx, ny, nz);
      } else {
        this.flyDir.multiplyScalar(-1);
        this.vel.multiplyScalar(-1);
      }
      if (this.pos.y < 5) this.pos.y = 5;
      this.group.position.copy(this.pos);
      this.group.rotation.y = Math.atan2(-this.vel.x, -this.vel.z) + Math.PI;
      this.animPhase += dt * 15;
      const flap = Math.sin(this.animPhase) * 0.7;
      for (let i = 0; i < this.arms.length; i++) this.arms[i].rotation.z = flap * (i === 0 ? 1 : -1);
      return;
    }

    // ============ 地面生物 ============
    const isHostileNow = def.hostile || (def.neutral && this.aggro);
    let moveDir = null;
    const rushSpeed = def.fauna?.tactic === 'shell' ? 4.8 : def.fauna?.tactic === 'ram' ? 10.5 : 9;
    const moveSpeed = (def.echoGuard || def.fauna) && this.guardPhase === 'rush' ? rushSpeed :
      def.speed * this.speedMul * (this.panicTimer > 0 ? 1.3 : 1);

    if (def.fauna) {
      moveDir = this.wildMovement(dt, player, toPlayer, distXZ, onAttackPlayer, spawnArrow);
    } else if (def.echoGuard) {
      moveDir = this.guardMovement(dt, player, toPlayer, distXZ, onAttackPlayer);
    } else if (this.panicTimer > 0) {
      this.panicTimer -= dt;
      moveDir = this._t[1].copy(this.panicDir);
      this.yaw = Math.atan2(-moveDir.x, -moveDir.z) + Math.PI;
    } else if (this.tamed) {
      // 驯服的狼：跟随玩家
      if (!this.waiting && distXZ > 3) {
        const targetDir = this._t[1].copy(toPlayer).setY(0).normalize();
        this.pathTimer -= dt;
        if (this.pathTimer <= 0) {
          this.pathTimer = 0.2;
          this.currentMoveDir = bestMoveDir(this, targetDir) || targetDir;
        }
        moveDir = this.currentMoveDir;
        this.yaw = Math.atan2(-moveDir.x, -moveDir.z) + Math.PI;
        if (distXZ > 15) this.teleport(player.pos);
      }
    } else if (isHostileNow && !player.dead && distXZ < 16) {
      const targetDir = this._t[1].copy(toPlayer).setY(0).normalize();
      this.pathTimer -= dt;
      if (this.pathTimer <= 0) {
        this.pathTimer = 0.2;
        this.currentMoveDir = bestMoveDir(this, targetDir) || targetDir;
      }
      moveDir = this.currentMoveDir;
      this.yaw = Math.atan2(-moveDir.x, -moveDir.z) + Math.PI;
      if (distXZ <= (def.explodes ? 1.6 : 1.4)) moveDir = null;
      // 近战攻击
      if (distXZ < 1.6 && this.attackCooldown <= 0 && def.damage > 0 && canReachInMelee(this, player, toPlayer.y)) {
        this.attackCooldown = 1;
        onAttackPlayer(def.damage, def.cn);
      }
      // 骷髅射箭
      if (def.ranged && distXZ > 4 && distXZ < 15 && clearSight(this.world, this.pos, player.pos, 1.6, 1.2)) {
        this.shootCooldown -= dt;
        if (this.shootCooldown <= 0) {
          this.shootCooldown = 2.5;
          const from = this._t[1].copy(this.pos).add(this._t[2].set(0, 1.6, 0));
          const to = this._t[3].copy(player.pos).add(this._t[2].set(0, 1.2, 0));
          spawnArrow(from, to);
        }
      }
      // 末影人瞬移接近
      if (def.teleports) {
        this.teleportTimer -= dt;
        if (this.teleportTimer <= 0) {
          this.teleportTimer = 2 + Math.random() * 2;
          if (distXZ > 5) this.teleport(player.pos);
        }
      }
    } else {
      // 爱心模式优先寻找伴侣
      if (this.loveTimer > 0 && allMobs) {
        this.loveSearchTimer -= dt;
        if (this.loveSearchTimer <= 0) {
          this.loveSearchTimer = 0.5;
          let nearest = null, bestD = Infinity;
          for (const m of allMobs) {
            if (m !== this && m.type === this.type && m.loveTimer > 0 && !m.baby && m.breedCooldown <= 0) {
              const dx = m.pos.x - this.pos.x, dy = m.pos.y - this.pos.y, dz = m.pos.z - this.pos.z;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 > 64) continue;
              const d = Math.sqrt(d2);
              if (d < bestD) { bestD = d; nearest = m; }
            }
          }
          this._loveNearest = nearest;
        }
        const nearest = this._loveNearest;
        if (nearest) {
          const targetDir = this._t[2].copy(nearest.pos).sub(this.pos).setY(0).normalize();
          this.pathTimer -= dt;
          if (this.pathTimer <= 0) {
            this.pathTimer = 0.2;
            this.currentMoveDir = bestMoveDir(this, targetDir) || targetDir;
          }
          moveDir = this.currentMoveDir;
          this.yaw = Math.atan2(-moveDir.x, -moveDir.z) + Math.PI;
        }
      }
      // 游荡
      if (!moveDir) {
        this.wanderTimer -= dt;
        if (this.wanderTimer <= 0) {
          this.wanderTimer = 2 + Math.random() * 4;
          this.wanderDir = Math.random() < 0.4 ? -1 : Math.random() * Math.PI * 2;
        }
        if (this.wanderDir >= 0) {
          this.yaw = this.wanderDir;
          const targetDir = this._t[2].set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
          this.pathTimer -= dt;
          if (this.pathTimer <= 0) {
            this.pathTimer = 0.2;
            this.currentMoveDir = bestMoveDir(this, targetDir) || targetDir;
          }
          moveDir = this.currentMoveDir;
        }
      }
    }
    this.attackCooldown -= dt;

    // 卡死检测：想动却动不了 → 按更通畅侧绕行
    if (this.avoidTimer > 0) {
      this.avoidTimer -= dt;
      moveDir = this._t[1].set(-Math.sin(this.avoidYaw), 0, -Math.cos(this.avoidYaw));
      this.yaw = this.avoidYaw;
    }
    if (moveDir !== null && !def.echoGuard && !def.fauna) {
      this._stuckCheck = (this._stuckCheck ?? 0) - dt;
      if (this._stuckCheck <= 0) {
        if (this._lastPos) {
          const moved = Math.hypot(this.pos.x - this._lastPos.x, this.pos.z - this._lastPos.z);
          if (moved < moveSpeed * 0.3 * 0.25) {
            this.stuckTime = (this.stuckTime || 0) + 0.3;
            if (this.stuckTime > 0.4) {
              this.stuckTime = 0;
              this.avoidSide = openSide(this);
              this.avoidTimer = 1.0;
              this.avoidYaw = this.yaw + this.avoidSide * Math.PI / 2;
              this.vel.y = 8;
            }
          } else {
            this.stuckTime = 0;
          }
        }
        this._lastPos.copy(this.pos);
        this._stuckCheck = 0.3;
      }
    }

    // 物理
    const onGroundPrev = this._onGround;
    if (moveDir) {
      this.vel.x = moveDir.x * moveSpeed;
      this.vel.z = moveDir.z * moveSpeed;
      this.animPhase += dt * 8;
    } else {
      this.vel.x *= 0.7; this.vel.z *= 0.7;
    }
    // 跳跃移动（史莱姆/岩浆怪）：落地即跳
    if (def.hops && onGroundPrev) {
      this.vel.y = 6.5;
      if (!moveDir) {
        // 朝玩家方向跳
        if (!player.dead && distXZ < 12) {
          const d = this._t[1].copy(toPlayer).setY(0).normalize();
          this.vel.x = d.x * moveSpeed;
          this.vel.z = d.z * moveSpeed;
        }
      }
    }
    this.vel.y -= GRAVITY * dt;
    if (this.vel.y < -40) this.vel.y = -40;

    // 分轴碰撞
    const hw = this.effW / 2;
    const move = (dx, dy, dz) => {
      this.pos.x += dx; this.pos.y += dy; this.pos.z += dz;
      const minX = Math.floor(this.pos.x - hw), maxX = Math.floor(this.pos.x + hw);
      const minY = Math.floor(this.pos.y), maxY = Math.floor(this.pos.y + this.effH - 0.01);
      const minZ = Math.floor(this.pos.z - hw), maxZ = Math.floor(this.pos.z + hw);
      for (let bx = minX; bx <= maxX; bx++) for (let by = minY; by <= maxY; by++) for (let bz = minZ; bz <= maxZ; bz++) {
        if (!this.world.isSolid(bx, by, bz)) continue;
        if (dx > 0) this.pos.x = bx - hw - 0.001;
        else if (dx < 0) this.pos.x = bx + 1 + hw + 0.001;
        else if (dz > 0) this.pos.z = bz - hw - 0.001;
        else if (dz < 0) this.pos.z = bz + 1 + hw + 0.001;
        else if (dy > 0) { this.pos.y = by - this.effH - 0.001; this.vel.y = 0; }
        else if (dy < 0) { this.pos.y = by + 1; this.vel.y = 0; return true; }
        return false;
      }
      return false;
    };
    const stepMove = (dx, dy, dz) => {
      const maxD = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
      const n = Math.max(1, Math.ceil(maxD / 0.4));
      let ground = false;
      for (let i = 0; i < n; i++) {
        if (move(dx / n, dy / n, dz / n)) { ground = true; break; }
      }
      return ground;
    };
    stepMove(this.vel.x * dt, 0, 0);
    stepMove(0, 0, this.vel.z * dt);
    const ground = stepMove(0, this.vel.y * dt, 0);
    this._onGround = ground;
    // 自动上台阶 / 跳缺口
    if (ground || this.vel.y === 0) {
      const ahead = this._t[1].copy(this.vel).setY(0).normalize();
      const aheadX = this.pos.x + ahead.x * 0.6;
      const aheadZ = this.pos.z + ahead.z * 0.6;
      const g1 = groundY(this.world, aheadX, this.pos.y, aheadZ, 3);
      const g2 = groundY(this.world, this.pos.x + ahead.x * 1.4, this.pos.y, this.pos.z + ahead.z * 1.4, 3);
      if (g1 === null && g2 !== null && this.pos.y - g2 <= 1.2 && (Math.abs(this.vel.x) > 0.1 || Math.abs(this.vel.z) > 0.1)) {
        this.vel.y = 8;
      } else if (this.world.isSolid(this.pos.x + ahead.x * 0.6, this.pos.y, this.pos.z + ahead.z * 0.6)) {
        // 1 格高障碍：攀爬 / 跳
        if (def.climbs) {
          this.vel.y = 6;
        } else if (!this.world.isSolid(this.pos.x + ahead.x * 0.6, this.pos.y + 1, this.pos.z + ahead.z * 0.6) &&
                   !this.world.isSolid(this.pos.x + ahead.x * 0.6, this.pos.y + 2, this.pos.z + ahead.z * 0.6)) {
          this.vel.y = 8;
        }
      }
    }
    // 史莱姆接触伤害
    if (def.hops && distXZ < this.effW * 0.7 + 0.4 && this.attackCooldown <= 0 && !player.dead && canReachInMelee(this, player, toPlayer.y)) {
      this.attackCooldown = 0.8;
      onAttackPlayer(def.damage * this.size / (def.size || 1), def.cn);
    }

    // 动画
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw + Math.PI;
    const swing = Math.sin(this.animPhase) * 0.5;
    for (let i = 0; i < this.legs.length; i++) {
      this.legs[i].rotation.x = swing * (i % 2 === 0 ? 1 : -1);
    }
    for (let i = 0; i < this.arms.length; i++) {
      this.arms[i].rotation.x = this.def.hostile && this.type === 'zombie' ? -1.4 : swing * (i % 2 === 0 ? -1 : 1);
    }
    // 史莱姆落地挤压动画
    if (def.hops) {
      const squash = this._onGround ? 0.8 : 1.1;
      const base = this.scale;
      this.group.scale.set(base * (2 - squash) * 0.9 + base * 0.1, base * squash, base * (2 - squash) * 0.9 + base * 0.1);
    }

    // 状态 tick
    if (this.baby) {
      this.growAge += dt;
      const t = Math.min(this.growAge / 120, 1);
      this.scale = 0.5 + t * 0.5;
      this.group.scale.setScalar(this.scale);
      if (this.growAge >= 120) {
        this.baby = false;
        this.speedMul = 1;
      }
    }
    if (this.sheared) {
      this.regrowTimer -= dt;
      if (this.regrowTimer <= 0) {
        this.sheared = false;
        this.setShearedVisual();
      }
    }
    if (this.loveTimer > 0) this.loveTimer -= dt;
    else this._loveNearest = null;
    if (this.breedCooldown > 0) this.breedCooldown -= dt;

    // 掉出世界
    if (this.pos.y < -20) this.dead = true;
  }
}

// 恶魂火球
export class Fireball {
  constructor(world, from, to) {
    this.world = world;
    this.pos = from.clone();
    this.vel = new THREE.Vector3().copy(to).sub(from).normalize().multiplyScalar(10);
    this.dead = false;
    this.life = 8;
    this._t = [new THREE.Vector3(), new THREE.Vector3()];
    const g = new THREE.SphereGeometry(0.35, 8, 8);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff7722 }));
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffaa44, transparent: true, opacity: 0.4 }));
    this.mesh.add(glow);
    this.mesh.position.copy(this.pos);
  }
  update(dt, player, onExplode) {
    this.life -= dt;
    if (this.life <= 0) { this.dead = true; return; }
    this.pos.addScaledVector(this.vel, dt);
    this.mesh.position.copy(this.pos);
    if (this.world.isSolid(this.pos.x, this.pos.y, this.pos.z)) {
      onExplode(this.pos, 2);
      this.dead = true;
      return;
    }
    const playerCenter = this._t[0].copy(player.pos).add(this._t[1].set(0, 1, 0));
    if (this.pos.distanceTo(playerCenter) < 1.0) {
      onExplode(this.pos, 2);
      this.dead = true;
    }
  }
}

// 骷髅箭
export class Arrow {
  constructor(world, from, to, fromPlayer = false, aimed = false) {
    this.world = world;
    this.pos = from.clone();
    this.vel = new THREE.Vector3().copy(to).sub(from).normalize().multiplyScalar(fromPlayer ? (aimed ? 29 : 18) : 14);
    this.damage = aimed ? 7 : 4;
    this.dead = false;
    this.life = 5;
    this.fromPlayer = fromPlayer;
    this._t = [new THREE.Vector3(), new THREE.Vector3()];
    const g = new THREE.BoxGeometry(0.05, 0.05, 0.5);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: fromPlayer ? 0xccffcc : 0xcccccc }));
    this.mesh.position.copy(this.pos);
  }

  hitShell(mobs, player) {
    for (const mob of mobs) {
      if (mob.dead || !mob.def.fauna?.armor) continue;
      const height = this.pos.y - mob.pos.y;
      const dx = this.pos.x - mob.pos.x, dz = this.pos.z - mob.pos.z;
      if (height < 0 || height > mob.effH || dx * dx + dz * dz > (mob.effW / 2 + 0.07) ** 2) continue;
      if (mob.guardPhase !== 'open') {
        mob.vel.x = mob.vel.z = 0;
        mob.setGuardPhase('open', 1.8, 0x75f9ce);
        if (player.pos.distanceToSquared(mob.pos) < 18 * 18) this.world.game?.audio?.tone(285, 0.16, 'triangle', 0.14);
      }
      return true;
    }
    return false;
  }

  update(dt, player, onHit, mobs = []) {
    this.life -= dt;
    if (this.life <= 0) { this.dead = true; return; }
    this.vel.y -= 8 * dt;
    const steps = Math.max(1, Math.ceil(this.vel.length() * dt / 0.24));
    const playerCenter = this._t[1].copy(player.pos);
    playerCenter.y += 1;
    for (let i = 0; i < steps; i++) {
      this.pos.addScaledVector(this.vel, dt / steps);
      if (this.world.isSolid(this.pos.x, this.pos.y, this.pos.z)) { this.dead = true; return; }
      if (!this.fromPlayer) {
        if (this.hitShell(mobs, player)) { this.dead = true; return; }
        if (this.pos.distanceToSquared(playerCenter) < 0.8 ** 2) {
          onHit(3, '箭');
          this.dead = true;
          return;
        }
      }
    }
    this.mesh.position.copy(this.pos);
    this.mesh.lookAt(this._t[0].copy(this.pos).add(this.vel));
    if (this.fromPlayer) {
      for (const mob of mobs) {
        if (mob.dead || mob.type === 'ender_dragon') continue;
        if (this.pos.distanceTo(mob.pos) < mob.effW * 0.6 + 0.4) {
          mob.damage(this.damage, player.pos);
          this.dead = true;
          return;
        }
      }
      // 末影龙碰撞（龙更大）
      for (const mob of mobs) {
        if (mob.dead || mob.type !== 'ender_dragon') continue;
        if (this.pos.distanceTo(mob.pos) < 2.5) {
          mob.damage(this.damage, player.pos);
          this.dead = true;
          return;
        }
      }
    }
  }
}

// 末影龙龙息弹
export class DragonBreath {
  constructor(world, from, to) {
    this.world = world;
    this.pos = from.clone();
    this.vel = new THREE.Vector3().copy(to).sub(from).normalize().multiplyScalar(7);
    this.dead = false;
    this.life = 6;
    this._t = [new THREE.Vector3(), new THREE.Vector3()];
    const g = new THREE.SphereGeometry(0.4, 8, 8);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xaa33cc, transparent: true, opacity: 0.85 }));
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 8), new THREE.MeshBasicMaterial({ color: 0xcc66ff, transparent: true, opacity: 0.35 }));
    this.mesh.add(glow);
    this.mesh.position.copy(this.pos);
  }
  update(dt, player, onHit) {
    this.life -= dt;
    if (this.life <= 0) { this.dead = true; return; }
    this.pos.addScaledVector(this.vel, dt);
    this.mesh.position.copy(this.pos);
    if (this.world.isSolid(this.pos.x, this.pos.y, this.pos.z)) { this.dead = true; return; }
    const playerCenter = this._t[0].copy(player.pos).add(this._t[1].set(0, 1, 0));
    if (this.pos.distanceTo(playerCenter) < 1.2) {
      onHit(4, '龙息');
      this.dead = true;
    }
  }
}

export { MOB_DEFS };
