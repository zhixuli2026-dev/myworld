// 区块：16 × WORLD_HEIGHT × 16 的方块数据
export const CHUNK_SIZE = 16;
export const WORLD_HEIGHT = 256;
export const SEA_LEVEL = 62;

export class Chunk {
  constructor(cx, cz) {
    this.cx = cx;
    this.cz = cz;
    this.data = new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE);
    this.sky = new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE);   // 天光 0-15
    this.blight = new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE); // 方块光 0-15
    this.dirty = true;        // 需要重新生成网格
    this.generated = false;   // 地形是否已生成
    this.lit = false;         // 光照是否已计算
    this.baselined = false;   // 是否已完成基线化（开始记录 diff）
    this.mesh = null;
    this.fluidMesh = null;
  }

  static index(x, y, z) {
    return (y << 8) | (z << 4) | x; // y*256 + z*16 + x
  }

  topY() {
    let index = this.data.length - 1;
    while (index > 0 && this.data[index] === 0) index--;
    return index >> 8;
  }

  get(x, y, z) {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    return this.data[Chunk.index(x, y, z)];
  }

  set(x, y, z, id) {
    if (y < 0 || y >= WORLD_HEIGHT) return;
    this.data[Chunk.index(x, y, z)] = id;
    this.dirty = true;
  }

  getSky(x, y, z) {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    return this.sky[Chunk.index(x, y, z)];
  }

  getBlockLight(x, y, z) {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    return this.blight[Chunk.index(x, y, z)];
  }
}
