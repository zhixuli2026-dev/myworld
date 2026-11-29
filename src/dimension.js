// 维度管理：主世界/下界/末地切换、传送门检测与创建
import { World } from './world/world.js';
import { NetherGen } from './world/nethergen.js';
import { EndGen, PLATFORM_Y } from './world/endgen.js';
import { B, BLOCKS } from './blocks.js';
import { SEA_LEVEL } from './world/chunk.js';
import { FrontierGen } from './world/frontier.js';

export class DimensionManager {
  constructor(scene, seed, worldVersion = 1) {
    this.scene = scene;
    this.seed = seed;
    this.worldVersion = worldVersion;
    this.dimensions = new Map(); // name -> World
    this.current = 'overworld';
  }

  get world() { return this.dimensions.get(this.current); }

  getOrCreate(name) {
    if (!this.dimensions.has(name)) {
      let w;
      if (name === 'nether') {
        w = new World(this.scene, this.seed + 777, new NetherGen(this.seed + 777, this.worldVersion));
      } else if (name === 'end') {
        w = new World(this.scene, this.seed + 888, new EndGen(this.seed + 888, this.worldVersion));
      } else {
        const generator = this.worldVersion >= 2 ? new FrontierGen(this.seed, this.worldVersion) : null;
        w = new World(this.scene, this.seed, generator);
      }
      w.name = name;
      w.game = this.game;
      this.game?.ecology?.watch(w);
      this.game?.fieldwork?.watch(w);
      this.dimensions.set(name, w);
    }
    return this.dimensions.get(name);
  }

  // 切换到目标维度，返回出生位置
  switchTo(name, fromPos) {
    const oldWorld = this.world;
    // 卸载当前维度的网格
    if (oldWorld) {
      for (const [, chunk] of oldWorld.chunks) oldWorld.disposeMesh(chunk);
    }
    this.current = name;
    const newWorld = this.getOrCreate(name);
    // 找安全落点
    const x = name === 'end' ? 0 : Math.floor(fromPos.x);
    const z = name === 'end' ? 0 : Math.floor(fromPos.z);
    newWorld.preload(x, z, null, 1);
    let y;
    if (name === 'nether') {
      // 下界：从岩浆海上方往上找可站立的地面（避开基岩顶盖）
      y = null;
      for (let yy = 33; yy < 108; yy++) {
        const id = newWorld.getBlock(x, yy, z);
        if (id !== 0 && BLOCKS[id]?.solid &&
            !newWorld.isSolid(x, yy + 1, z) && !newWorld.isSolid(x, yy + 2, z)) {
          y = yy + 2;
          break;
        }
      }
      if (y === null) y = 40; // 兜底：空中平台由返程门底座支撑
    } else if (name === 'end') {
      // 末地：出生在 (0,50,0) 黑曜石平台上方
      y = PLATFORM_Y + 2;
    } else {
      y = newWorld.surfaceY(x, z) + 2;
    }
    return { world: newWorld, x: x + 0.5, y, z: z + 0.5 };
  }
}

// 检测黑曜石框架并点燃（从点击位置搜索 4x5 或 5x4 框架）
export function tryIgnitePortal(world, cx, cy, cz) {
  // 搜索以点击处为底边/侧边的框架，方向 x 或 z
  for (const axis of ['x', 'z']) {
    for (let ox = -3; ox <= 0; ox++) {
      for (let oy = -4; oy <= 0; oy++) {
        const frame = checkFrame(world, cx, cy, cz, ox, oy, axis);
        if (frame) {
          for (const [px, py, pz] of frame.interior) {
            world.setBlockQuiet(px, py, pz, B.portal);
          }
          // 强制重建相关区块
          const cxs = new Set();
          for (const [px, , pz] of frame.interior) cxs.add((px >> 4) + ',' + (pz >> 4));
          for (const k of cxs) {
            const [ccx, ccz] = k.split(',').map(Number);
            const chunk = world.getChunk(ccx, ccz);
            if (chunk) { world.light.computeChunk(chunk); chunk.dirty = true; world.buildMesh(chunk); }
          }
          return true;
        }
      }
    }
  }
  return false;
}

function checkFrame(world, cx, cy, cz, ox, oy, axis) {
  // 框架原点（左下角）: 点击的 obsidian 可能属于底边
  const bx = axis === 'x' ? cx + ox : cx;
  const bz = axis === 'x' ? cz : cz + ox;
  const by = cy + oy;
  const W = 4, H = 5;
  const get = (i, j) => axis === 'x'
    ? world.getBlock(bx + i, by + j, bz)
    : world.getBlock(bx, by + j, bz + i);
  const interior = [];
  for (let i = 0; i < W; i++) {
    for (let j = 0; j < H; j++) {
      const edge = i === 0 || i === W - 1 || j === 0 || j === H - 1;
      const id = get(i, j);
      if (edge) {
        if (id !== B.obsidian) return null;
      } else {
        if (id !== 0 && id !== B.portal) return null;
        const px = axis === 'x' ? bx + i : bx;
        const pz = axis === 'x' ? bz : bz + i;
        interior.push([px, by + j, pz]);
      }
    }
  }
  return { interior };
}

// 在目标维度建造返程传送门
export function buildReturnPortal(world, x, y, z) {
  const W = 4, H = 5;
  // 清理区域 + 黑曜石框架
  for (let i = -1; i <= W; i++) {
    for (let j = 0; j <= H; j++) {
      for (let dz = -1; dz <= 1; dz++) {
        world.setBlockQuiet(x + i, y + j, z + dz, 0);
      }
    }
  }
  // 底座
  for (let i = -1; i <= W; i++) {
    for (let dz = -1; dz <= 1; dz++) {
      world.setBlockQuiet(x + i, y - 1, z + dz, world.name === 'nether' ? B.netherrack : B.stone);
    }
  }
  for (let i = 0; i < W; i++) {
    for (let j = 0; j < H; j++) {
      const edge = i === 0 || i === W - 1 || j === 0 || j === H - 1;
      world.setBlockQuiet(x + i, y + j, z, edge ? B.obsidian : B.portal);
    }
  }
  // 重建区块
  const chunk = world.getChunk(x >> 4, z >> 4);
  if (chunk) {
    world.light.computeChunk(chunk);
    chunk.dirty = true;
    world.buildMesh(chunk);
  }
  return { x: x + 2, y: y + 1, z: z + 0.5 };
}

// 玩家是否站在下界传送门中
export function isInPortal(world, pos) {
  for (const dy of [0, 1]) {
    const id = world.getBlock(Math.floor(pos.x), Math.floor(pos.y) + dy, Math.floor(pos.z));
    if (id === B.portal) return true;
  }
  return false;
}

// 玩家是否站在末地传送门中
export function isInEndPortal(world, pos) {
  for (const dy of [0, 1]) {
    const id = world.getBlock(Math.floor(pos.x), Math.floor(pos.y) + dy, Math.floor(pos.z));
    if (id === B.end_portal) return true;
  }
  return false;
}

// 检测 3×3 末地门框架环并点燃中心
export function tryIgniteEndPortal(world, cx, cy, cz) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const bx = cx + ox, by = cy, bz = cz + oz;
      // 3×3 环：中心空，边缘为 end_portal_frame
      let ok = true;
      const interior = [];
      for (let dx = -1; dx <= 1 && ok; dx++) {
        for (let dz = -1; dz <= 1 && ok; dz++) {
          const x = bx + dx, y = by, z = bz + dz;
          const edge = Math.abs(dx) === 1 || Math.abs(dz) === 1;
          const id = world.getBlock(x, y, z);
          if (edge) {
            if (id !== B.end_portal_frame) ok = false;
          } else {
            if (id !== 0 && id !== B.end_portal) ok = false;
            interior.push([x, y, z]);
          }
        }
      }
      if (!ok) continue;
      for (const [px, py, pz] of interior) world.setBlockQuiet(px, py, pz, B.end_portal);
      const cxs = new Set();
      for (const [px, , pz] of interior) cxs.add((px >> 4) + ',' + (pz >> 4));
      for (const k of cxs) {
        const [ccx, ccz] = k.split(',').map(Number);
        const chunk = world.getChunk(ccx, ccz);
        if (chunk) { world.light.computeChunk(chunk); chunk.dirty = true; world.buildMesh(chunk); }
      }
      return true;
    }
  }
  return false;
}

// 在末地中央生成返回传送门（将 3×3 框架中心填为 end_portal）
export function buildEndReturnPortal(world) {
  const protectedCore = tryIgniteEndPortal(world, 0, PLATFORM_Y - 1, 0);
  // 地表出口可以直接走入。保留旧版平台下的传送门记录，供已有世界识别。
  const candidates = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 1], [-2, -1], [3, 0], [-3, 0]];
  let entrance = null;
  for (const [x, z] of candidates) for (let y = PLATFORM_Y + 1; y <= PLATFORM_Y + 8; y++) {
    const id = world.getBlock(x, y, z);
    if (id === B.end_portal) return true;
    if (entrance || id !== 0 || !world.isSolid(x, y - 1, z) || world.getBlock(x, y + 1, z) !== 0) continue;
    entrance = [x, y, z];
  }
  return entrance ? world.setBlock(...entrance, B.end_portal) : protectedCore;
}
