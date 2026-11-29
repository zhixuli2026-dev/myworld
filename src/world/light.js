// 光照引擎：天光 + 方块光双通道 flood-fill 传播
// 全量：新区块加载时 computeChunk；增量：方块变化时 updateBlock（移除/恢复 BFS）
import { BLOCKS } from '../blocks.js';
import { Chunk, CHUNK_SIZE, WORLD_HEIGHT } from './chunk.js';

// 光穿过方块的衰减（不透明完全阻挡）
export function opacity(id) {
  if (id === 0) return 0;
  const def = BLOCKS[id];
  if (!def) return 15;
  if (def.opaque) return 15;
  if (def.isFluid) return 2; // 水衰减更多
  return 0; // 树叶/玻璃/植物等微弱阻挡（由衰减1体现）
}

const DIRS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
const SKY = 0, BLIGHT = 1;

export class LightEngine {
  constructor(world) {
    this.world = world;
    this.touched = new Set(); // 光照发生变化的区块（需重建网格）
    // 内联访问器缓存
    this._ccx = null; this._ccz = null; this._cc = null;
  }

  _chunk(x, z) {
    const cx = x >> 4, cz = z >> 4;
    if (this._ccx === cx && this._ccz === cz) return this._cc;
    const c = this.world.getChunk(cx, cz);
    this._ccx = cx; this._ccz = cz; this._cc = c;
    return c;
  }

  _get(x, y, z, ch) {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    const c = this._chunk(x, z);
    if (!c) return 0;
    const i = Chunk.index(x & 15, y, z & 15);
    return ch === SKY ? c.sky[i] : c.blight[i];
  }

  _set(x, y, z, ch, v) {
    if (y < 0 || y >= WORLD_HEIGHT) return false;
    const c = this._chunk(x, z);
    if (!c) return false;
    const i = Chunk.index(x & 15, y, z & 15);
    if (ch === SKY) c.sky[i] = v; else c.blight[i] = v;
    this.touched.add(c);
    return true;
  }

  _block(x, y, z) {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    const c = this._chunk(x, z);
    return c ? c.get(x & 15, y, z & 15) : 0;
  }

  // ============ 全量：新区块 ============
  computeChunk(chunk) {
    chunk.sky.fill(0);
    chunk.blight.fill(0);
    const top = chunk.topY();
    const directSkyTop = Math.min(WORLD_HEIGHT - 1, top + 1);
    chunk.sky.fill(15, (top + 1) << 8);
    const baseX = chunk.cx * CHUNK_SIZE, baseZ = chunk.cz * CHUNK_SIZE;
    const blightQueue = [];

    // 天光：从顶部直射
    for (let x = 0; x < CHUNK_SIZE; x++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        let blocked = false;
        for (let y = top; y >= 0; y--) {
          const id = chunk.get(x, y, z);
          if (blocked) break;
          if (opacity(id) >= 15) { blocked = true; continue; }
          chunk.sky[Chunk.index(x, y, z)] = 15;
          if (opacity(id) > 0) blocked = true; // 水面/树叶：直射到此为止
        }
      }
    }

    // 发光方块
    for (let y = 0; y <= top; y++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        for (let x = 0; x < CHUNK_SIZE; x++) {
          const id = chunk.get(x, y, z);
          if (id === 0) continue;
          const def = BLOCKS[id];
          if (def && def.luminance > 0) {
            chunk.blight[Chunk.index(x, y, z)] = def.luminance;
            blightQueue.push([baseX + x, y, baseZ + z]);
          }
        }
      }
    }
    this._flood(blightQueue, BLIGHT);

    // 天光前沿传播：只播种"邻格明显更暗"的格（阴影边界）
    const skyQueue = [];
    for (let y = 0; y <= directSkyTop; y++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        for (let x = 0; x < CHUNK_SIZE; x++) {
          const v = chunk.sky[Chunk.index(x, y, z)];
          if (v <= 1) continue;
          for (const [dx, dy, dz] of DIRS) {
            const nx = x + dx, ny = y + dy, nz = z + dz;
            if (ny < 0 || ny >= WORLD_HEIGHT) continue;
            if (nx < 0 || nx >= CHUNK_SIZE || nz < 0 || nz >= CHUNK_SIZE) continue; // 边界交给 propagateAcross
            if (chunk.sky[Chunk.index(nx, ny, nz)] < v - 1 && opacity(chunk.get(nx, ny, nz)) < 15) {
              skyQueue.push([baseX + x, y, baseZ + z]);
              break;
            }
          }
        }
      }
    }
    this._flood(skyQueue, SKY);
    this.touched.add(chunk);
  }

  // BFS 增光传播（可跨区块）
  _flood(queue, ch) {
    let head = 0;
    while (head < queue.length) {
      const [x, y, z] = queue[head++];
      const v = this._get(x, y, z, ch);
      if (v <= 1) continue;
      for (const [dx, dy, dz] of DIRS) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (ny < 0 || ny >= WORLD_HEIGHT) continue;
        const op = opacity(this._block(nx, ny, nz));
        if (op >= 15) continue;
        const nv = v - 1 - (op > 0 ? op - 1 : 0);
        if (nv > this._get(nx, ny, nz, ch)) {
          if (this._set(nx, ny, nz, ch, nv)) queue.push([nx, ny, nz]);
        }
      }
    }
  }

  // BFS 减光：从 seeds([[x,y,z,oldV]...]) 清除，边界重新传播
  _unflood(seeds, ch) {
    const clearQ = seeds.map(([x, y, z, v]) => [x, y, z, v, 0]);
    const reprop = [];
    let head = 0;
    const MAX_UNFLOOD_DIST = 32;
    while (head < clearQ.length) {
      const [x, y, z, v, d] = clearQ[head++];
      if (d >= MAX_UNFLOOD_DIST) continue;
      for (const [dx, dy, dz] of DIRS) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (ny < 0 || ny >= WORLD_HEIGHT) continue;
        const nv = this._get(nx, ny, nz, ch);
        if (nv === 0) continue;
        if (nv < v) {
          // 由我们传播而来 → 一并清除
          this._set(nx, ny, nz, ch, 0);
          clearQ.push([nx, ny, nz, nv, d + 1]);
        } else {
          // 独立光源照亮 → 保留并作为重传播种子
          reprop.push([nx, ny, nz]);
        }
      }
    }
    if (reprop.length) this._flood(reprop, ch);
  }

  // ============ 增量：方块变化 ============
  updateBlock(wx, wy, wz, oldId, newId) {
    this.touched.clear();
    const oldOp = opacity(oldId), newOp = opacity(newId);
    const oldLum = BLOCKS[oldId]?.luminance || 0;
    const newLum = BLOCKS[newId]?.luminance || 0;

    // ---- 方块光 ----
    if (oldLum > 0 && oldLum !== newLum) {
      this._set(wx, wy, wz, BLIGHT, 0);
      this._unflood([[wx, wy, wz, oldLum]], BLIGHT);
    }
    if (newLum > 0 && newLum !== oldLum) {
      this._set(wx, wy, wz, BLIGHT, newLum);
      this._flood([[wx, wy, wz]], BLIGHT);
    }

    // ---- 天光（遮挡状态变化）----
    if (newOp >= 15 && oldOp < 15) {
      // 变为不透明：下方失去直达天光
      const seeds = [];
      const ownSky = this._get(wx, wy, wz, SKY);
      if (ownSky > 0) {
        this._set(wx, wy, wz, SKY, 0);
        seeds.push([wx, wy, wz, ownSky]);
      }
      for (let y = wy - 1; y >= 0; y--) {
        const id = this._block(wx, y, wz);
        if (opacity(id) >= 15) break;
        const v = this._get(wx, y, wz, SKY);
        if (v !== 15) break; // 直达柱已中断
        this._set(wx, y, wz, SKY, 0);
        seeds.push([wx, y, wz, 15]);
        if (opacity(id) > 0) break; // 水面：下方靠传播
      }
      if (seeds.length) this._unflood(seeds, SKY);
    } else if (oldOp >= 15 && newOp < 15) {
      // 变为透明：恢复直达天光
      const seeds = [];
      for (let y = wy; y >= 0; y--) {
        const id = this._block(wx, y, wz);
        if (opacity(id) >= 15) break;
        if (this._get(wx, y, wz, SKY) === 15) break; // 下方已有直达光
        this._set(wx, y, wz, SKY, 15);
        seeds.push([wx, y, wz]);
        if (opacity(id) > 0) break; // 水面
      }
      if (seeds.length) this._flood(seeds, SKY);
      else this._flood([[wx, wy, wz]], SKY);
    }
    return this.touched;
  }

  // ============ 区块边界传播（新区块加载后） ============
  propagateAcross(chunks) {
    const queueSky = [], queueBl = [];
    const seed = (source, target, from, to, x, y, z) => {
      const op = opacity(target.data[to]);
      if (op >= 15) return;
      const step = Math.max(1, op);
      if (source.sky[from] - step > target.sky[to]) queueSky.push([x, y, z]);
      if (source.blight[from] - step > target.blight[to]) queueBl.push([x, y, z]);
    };
    const updated = new Set(chunks);
    for (const c of updated) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = this.world.getChunk(c.cx + dx, c.cz + dz);
        if (!n || (updated.has(n) && (dx < 0 || dz < 0))) continue;
        const limit = Math.min(WORLD_HEIGHT - 1, Math.max(c.topY(), n.topY()) + 15);
        for (let k = 0; k < CHUNK_SIZE; k++) {
          const x = dx ? (dx > 0 ? CHUNK_SIZE - 1 : 0) : k;
          const z = dz ? (dz > 0 ? CHUNK_SIZE - 1 : 0) : k;
          const nx = (x + dx) & 15, nz = (z + dz) & 15;
          const wx = c.cx * CHUNK_SIZE + x, wz = c.cz * CHUNK_SIZE + z;
          for (let y = 0; y <= limit; y++) {
            const from = Chunk.index(x, y, z), to = Chunk.index(nx, y, nz);
            seed(c, n, from, to, wx, y, wz);
            seed(n, c, to, from, wx + dx, y, wz + dz);
          }
        }
      }
    }
    this._flood(queueSky, SKY);
    this._flood(queueBl, BLIGHT);
    for (const c of this.touched) c.dirty = true;
    this.touched.clear();
  }

  lightNewChunk(chunk) {
    this.touched.clear();
    this.computeChunk(chunk);
    this.propagateAcross([chunk]);
    chunk.dirty = true;
  }
}
