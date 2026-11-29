// 下界维度地形：下界岩、岩浆海、荧石、石英、灵魂沙、基岩顶底
import { SimplexNoise, mulberry32 } from '../noise.js';
import { B } from '../blocks.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from './chunk.js';
import { paintRealmChunk } from './realm-sites.js';

const LAVA_LEVEL = 31;
const CEILING = 120;

export class NetherGen {
  constructor(seed = 20260721, version = 1) {
    this.seed = seed;
    this.version = version;
    this.base = new SimplexNoise(seed + 1000);
    this.caves = new SimplexNoise(seed + 1001);
    this.caves2 = new SimplexNoise(seed + 1002);
    this.oreRand = new SimplexNoise(seed + 1003);
    this.patch = new SimplexNoise(seed + 1004);
  }

  heightAt() { return 64; }
  surfaceHeight(x, z) { return Math.floor(40 + this.base.fbm2D(x * 0.01, z * 0.01, 4) * 25); }

  isCave(x, y, z) {
    // 下界大洞穴
    const n1 = this.caves.noise3D(x * 0.02, y * 0.035, z * 0.02);
    const n2 = this.caves2.noise3D(x * 0.02 + 100, y * 0.035, z * 0.02 + 100);
    if (n1 * n1 + n2 * n2 < 0.03) return true;
    // 大空腔
    const big = this.base.noise3D(x * 0.008, y * 0.015, z * 0.008);
    return big > 0.45 && y > LAVA_LEVEL + 2 && y < CEILING - 10;
  }

  generateChunk(chunk) {
    const { cx, cz } = chunk;
    const rand = mulberry32(this.seed ^ (cx * 341873128712) ^ (cz * 132897987541));
    const baseX = cx * CHUNK_SIZE, baseZ = cz * CHUNK_SIZE;

    for (let x = 0; x < CHUNK_SIZE; x++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        const wx = baseX + x, wz = baseZ + z;
        // 地形高度（起伏的下界岩地面）
        const h = this.surfaceHeight(wx, wz);
        for (let y = 0; y <= CEILING; y++) {
          let id = 0;
          if (y <= 4) id = y === 0 || rand() < (5 - y) / 5 ? B.bedrock : B.netherrack;
          else if (y >= CEILING - 4) id = y === CEILING || rand() < (y - (CEILING - 4)) / 4 ? B.bedrock : B.netherrack;
          else if (y <= h || y > CEILING - 12) id = B.netherrack;
          if (id === B.netherrack && this.isCave(wx, y, wz)) id = 0;
          if (id === 0 && y <= LAVA_LEVEL) id = B.lava;
          chunk.set(x, y, z, id);
        }
        // 石英矿 & 灵魂沙 & 荧石
        for (let y = 5; y < CEILING - 4; y++) {
          if (chunk.get(x, y, z) !== B.netherrack) continue;
          const r = this.oreRand.noise3D(wx * 0.11, y * 0.11, wz * 0.11);
          if (r > 0.63) { chunk.set(x, y, z, B.quartz_ore); continue; }
          const p = this.patch.noise3D(wx * 0.06, y * 0.06, wz * 0.06);
          if (p > 0.55) chunk.set(x, y, z, B.soul_sand);
        }
      }
    }

    // 荧石簇（附着在洞穴顶部）
    for (let i = 0; i < 3; i++) {
      const x = Math.floor(rand() * CHUNK_SIZE), z = Math.floor(rand() * CHUNK_SIZE);
      const wx = baseX + x, wz = baseZ + z;
      for (let y = CEILING - 6; y > LAVA_LEVEL + 15; y--) {
        if (chunk.get(x, y, z) === B.netherrack && chunk.get(x, y - 1, z) === 0) {
          const size = 2 + Math.floor(rand() * 4);
          for (let dx = -size; dx <= size; dx++) {
            for (let dz = -size; dz <= size; dz++) {
              for (let dy = -2; dy <= 0; dy++) {
                if (Math.abs(dx) + Math.abs(dz) + Math.abs(dy) > size) continue;
                const lx = x + dx, lz = z + dz;
                if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) continue;
                if (chunk.get(lx, y + dy, lz) === B.netherrack || chunk.get(lx, y + dy, lz) === 0) {
                  chunk.set(lx, y + dy, lz, B.glowstone);
                }
              }
            }
          }
          break;
        }
      }
    }
    paintRealmChunk('nether', this, chunk);
    chunk.generated = true;
    return chunk;
  }

  * decorations() { /* 下界暂无装饰 */ }
}
