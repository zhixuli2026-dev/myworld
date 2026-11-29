// 末地维度地形：中央浮空岛、黑曜石平台、末地门框架、黑曜石柱与末影水晶
import { mulberry32 } from '../noise.js';
import { B } from '../blocks.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from './chunk.js';
import { paintRealmChunk } from './realm-sites.js';

const ISLAND_RADIUS = 80;
const ISLAND_Y = 50;
export const PLATFORM_Y = 50;

export class EndGen {
  constructor(seed = 20260721, version = 1) {
    this.seed = seed;
    this.version = version;
  }

  heightAt(x, z) {
    const d2 = x * x + z * z;
    if (d2 > ISLAND_RADIUS * ISLAND_RADIUS) return 0;
    // 边缘向下倾斜
    const edge = Math.sqrt(d2) / ISLAND_RADIUS;
    const drop = Math.pow(edge, 3) * 18;
    return Math.max(0, Math.floor(ISLAND_Y - drop + (Math.sin(x * 0.1) + Math.cos(z * 0.1)) * 1.5));
  }

  generateChunk(chunk) {
    const { cx, cz } = chunk;
    const rand = mulberry32(this.seed ^ (cx * 341873128712) ^ (cz * 132897987541));
    const baseX = cx * CHUNK_SIZE, baseZ = cz * CHUNK_SIZE;

    for (let x = 0; x < CHUNK_SIZE; x++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        const wx = baseX + x, wz = baseZ + z;
        const top = this.heightAt(wx, wz);
        if (top <= 0) continue;
        for (let y = 0; y <= top && y < WORLD_HEIGHT; y++) {
          let id = 0;
          if (y <= 4) id = B.bedrock;
          else if (y === top) id = B.end_stone;
          else if (y > top - 4) id = (this.version >= 3 ? rand() : Math.random()) < 0.7 ? B.end_stone : B.end_stone_bricks;
          else id = B.end_stone;
          chunk.set(x, y, z, id);
        }
      }
    }

    // 中央结构（跨区块正确放置）
    this.placeCenterStructures(chunk, cx, cz);

    // 黑曜石柱（在固定位置生成，只在对应区块内放置）
    const pillars = this.getPillarPositions();
    for (const p of pillars) {
      if (Math.floor(p.x / CHUNK_SIZE) === cx && Math.floor(p.z / CHUNK_SIZE) === cz) {
        this.placePillar(chunk, p.x - baseX, p.z - baseZ, p.height, rand);
      }
    }

    paintRealmChunk('end', this, chunk);
    chunk.generated = true;
    return chunk;
  }

  placeCenterStructures(chunk, cx, cz) {
    //  helper：若世界坐标属于当前 chunk，返回本地坐标；否则 null
    const localIfCurrent = (wx, wz) => {
      const ccx = Math.floor(wx / CHUNK_SIZE), ccz = Math.floor(wz / CHUNK_SIZE);
      if (ccx !== cx || ccz !== cz) return null;
      return { lx: wx - ccx * CHUNK_SIZE, lz: wz - ccz * CHUNK_SIZE };
    };

    // 5×5 黑曜石出生平台，中心在 (0,50,0)
    for (let x = -2; x <= 2; x++) {
      for (let z = -2; z <= 2; z++) {
        const loc = localIfCurrent(x, z);
        if (!loc) continue;
        chunk.set(loc.lx, PLATFORM_Y, loc.lz, B.obsidian);
      }
    }

    // 3×3 末地传送门框架环，中心空，位于 y=49（平台下方一格）
    const py = PLATFORM_Y - 1;
    for (let x = -1; x <= 1; x++) {
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && z === 0) {
          // 中心留空，供返回门生成
          const loc = localIfCurrent(x, z);
          if (loc) chunk.set(loc.lx, py, loc.lz, 0);
          continue;
        }
        const loc = localIfCurrent(x, z);
        if (!loc) continue;
        chunk.set(loc.lx, py, loc.lz, B.end_portal_frame);
      }
    }
  }

  getPillarPositions() {
    // 8 根黑曜石柱，均匀分布在半径 ~40 的圆上
    const pillars = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const r = 38 + (i % 3) * 4;
      const x = Math.round(Math.cos(ang) * r);
      const z = Math.round(Math.sin(ang) * r);
      const height = 18 + (i % 4) * 5;
      pillars.push({ x, z, height });
    }
    return pillars;
  }

  placePillar(chunk, lx, lz, height, rand) {
    const baseY = PLATFORM_Y - 1;
    const topY = baseY + height;
    for (let y = baseY; y <= topY && y < WORLD_HEIGHT; y++) {
      chunk.set(lx, y, lz, B.obsidian);
    }
    // 顶部末影水晶（放在柱顶上方一格）
    const cx = lx, cz = lz, cy = topY + 1;
    if (cy < WORLD_HEIGHT) {
      chunk.set(cx, cy, cz, B.end_crystal);
    }
  }

  * decorations(cx, cz) {
    // 在岛屿外缘稀疏生成长条 chorus 植物
    const outer = 55;
    const rand = mulberry32(this.seed ^ 0x456e6443);
    const baseX = cx * CHUNK_SIZE, baseZ = cz * CHUNK_SIZE;
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + rand() * 0.2;
      const r = outer + rand() * 20;
      const bx = Math.round(Math.cos(ang) * r);
      const bz = Math.round(Math.sin(ang) * r);
      // 只生成本区块内的
      if (bx < baseX || bx >= baseX + CHUNK_SIZE || bz < baseZ || bz >= baseZ + CHUNK_SIZE) continue;
      const by = this.heightAt(bx, bz);
      if (by <= 0) continue;
      const h = 2 + Math.floor(rand() * 4);
      for (let j = 0; j < h; j++) {
        yield { type: 'block', x: bx, y: by + 1 + j, z: bz, id: j === h - 1 ? B.chorus_flower : B.chorus_plant };
      }
    }
  }
}
