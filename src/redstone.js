// 红石系统：电源（拉杆/红石火把）→ 红石粉传导（15 级衰减）→ 活塞/门
import { B, BLOCKS } from './blocks.js';

const key = (x, y, z) => `${x},${y},${z}`;

const REDSTONE_BLOCKS = new Set([
  B.redstone_dust, B.redstone_torch, B.lever, B.piston, B.oak_door, B.tnt,
]);

export class Redstone {
  constructor(world) {
    this.world = world;
    world.redstone = this;
    this.levers = new Map();      // pos -> bool 拉杆状态
    this.doors = new Map();       // pos -> bool 门开状态
    this.power = new Map();       // pos -> 0-15 红石粉能量
    world.onBlockChange((x, y, z) => this.onBlockChanged(x, y, z));
  }

  isLeverOn(x, y, z) { return this.levers.get(key(x, y, z)) || false; }
  isDoorOpen(x, y, z) { return this.doors.get(key(x, y, z)) || false; }

  toggleLever(x, y, z) {
    const k = key(x, y, z);
    this.levers.set(k, !this.levers.get(k));
    this.propagate(x, y, z);
    return this.levers.get(k);
  }

  toggleDoor(x, y, z) {
    return this.setDoor(x, y, z, !this.isDoorOpen(x, y, z));
  }

  setDoor(x, y, z, open) {
    const player = this.world.game?.player;
    if (!open && player?.world === this.world && (player.intersectsBlock(x, y, z) || player.intersectsBlock(x, y + 1, z))) return true;
    if (this.isDoorOpen(x, y, z) === open) return open;
    this.doors.set(key(x, y, z), open);
    this.world.queueMesh?.(this.world.getChunk?.(x >> 4, z >> 4));
    this.world.game?.markSaveDirty();
    return open;
  }

  onBlockChanged(x, y, z) {
    const id = this.world.getBlock(x, y, z);
    if (id !== B.lever) this.levers.delete(key(x, y, z));
    if (id !== B.oak_door) this.doors.delete(key(x, y, z));
    const k = key(x, y, z);
    if (REDSTONE_BLOCKS.has(id) || this.power.has(k)) this.propagate(x, y, z);
  }

  // 从变化点重新计算附近红石网络（简单 BFS，范围限制 20 格）
  propagate(sx, sy, sz) {
    const w = this.world;
    const affected = new Set();
    const R = 18;
    // 1. 清空范围内能量
    for (const k of Array.from(this.power.keys())) {
      const [x, y, z] = k.split(',').map(Number);
      if (Math.abs(x - sx) <= R && Math.abs(y - sy) <= R && Math.abs(z - sz) <= R) {
        affected.add(k);
        this.power.delete(k);
      }
    }
    // 2. 从所有电源 BFS
    const queue = [];
    const visited = new Set();
    const sources = [];
    for (let x = sx - R; x <= sx + R; x++) {
      for (let y = Math.max(1, sy - R); y <= sy + R; y++) {
        for (let z = sz - R; z <= sz + R; z++) {
          const id = w.getBlock(x, y, z);
          if (id === B.redstone_torch || (id === B.lever && this.isLeverOn(x, y, z))) {
            sources.push([x, y, z]);
          }
        }
      }
    }
    const neighbors = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    for (const [x, y, z] of sources) {
      // 电源给相邻红石粉充能 15
      for (const [dx, dy, dz] of neighbors) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (w.getBlock(nx, ny, nz) === B.redstone_dust) {
          queue.push([nx, ny, nz, 15]);
        }
        this.applyToComponent(nx, ny, nz, 15);
      }
    }
    let head = 0;
    while (head < queue.length) {
      const [x, y, z, p] = queue[head++];
      const k = key(x, y, z);
      if (visited.has(k)) continue;
      visited.add(k);
      const cur = this.power.get(k) || 0;
      if (p <= cur) continue;
      this.power.set(k, p);
      affected.add(k);
      if (p <= 1) continue;
      for (const [dx, dy, dz] of neighbors) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (w.getBlock(nx, ny, nz) === B.redstone_dust) {
          queue.push([nx, ny, nz, p - 1]);
        }
        this.applyToComponent(nx, ny, nz, p);
      }
    }
    return affected;
  }

  applyToComponent(x, y, z, p) {
    const w = this.world;
    const id = w.getBlock(x, y, z);
    if (id === B.piston && p > 0) this.firePiston(x, y, z);
    if (id === B.oak_door) this.setDoor(x, y, z, p > 0);
  }

  firePiston(x, y, z) {
    // 简化：活塞向上推一格（经典向上活塞）
    const w = this.world;
    const above = w.getBlock(x, y + 1, z);
    const above2 = w.getBlock(x, y + 2, z);
    if (above !== 0 && above !== B.bedrock && BLOCKS[above] && !BLOCKS[above].isFluid && above2 === 0) {
      const k = key(x, y, z);
      if (this._pistonLock?.has(k)) return;
      (this._pistonLock = this._pistonLock || new Set()).add(k);
      setTimeout(() => this._pistonLock.delete(k), 500);
      w.setBlock(x, y + 2, z, above);
      w.setBlock(x, y + 1, z, 0);
    }
  }

  getPower(x, y, z) { return this.power.get(key(x, y, z)) || 0; }

  serialize() {
    return {
      levers: Object.fromEntries(this.levers),
      doors: Object.fromEntries(this.doors),
    };
  }
  deserialize(o) {
    this.levers = new Map(Object.entries(o.levers || {}));
    this.doors = new Map(Object.entries(o.doors || {}));
  }
}
