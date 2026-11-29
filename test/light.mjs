// 光照引擎单元测试
import { makeAssert } from './assert.mjs';
const { ok, summary } = makeAssert();
import { LightEngine, opacity } from '../src/world/light.js';
import { Chunk, CHUNK_SIZE, WORLD_HEIGHT } from '../src/world/chunk.js';
import { B, BLOCKS } from '../src/blocks.js';

// 构造一个只有石头平台 + 空气的微型世界
function makeWorld(fillGround = true) {
  const chunks = new Map();
  const world = {
    chunks,
    getChunk(cx, cz) { return chunks.get(cx + ',' + cz) || null; },
    getBlock(x, y, z) {
      if (y < 0 || y >= WORLD_HEIGHT) return 0;
      const c = this.getChunk(x >> 4, z >> 4);
      return c ? c.get(x & 15, y, z & 15) : 0;
    },
    setBlockRaw(x, y, z, id) {
      const c = this.getChunk(x >> 4, z >> 4);
      c.set(x & 15, y, z & 15, id);
    },
  };
  for (let cx = -1; cx <= 1; cx++) {
    for (let cz = -1; cz <= 1; cz++) {
      const c = new Chunk(cx, cz);
      if (fillGround) {
        for (let x = 0; x < CHUNK_SIZE; x++)
          for (let z = 0; z < CHUNK_SIZE; z++)
            for (let y = 0; y < 10; y++) c.set(x, y, z, B.stone);
      }
      chunks.set(cx + ',' + cz, c);
    }
  }
  return world;
}

const sky = (w, x, y, z) => w.getChunk(x >> 4, z >> 4).getSky(x & 15, y, z & 15);
const blk = (w, x, y, z) => w.getChunk(x >> 4, z >> 4).getBlockLight(x & 15, y, z & 15);

// 1. 露天：地表上方的空气格天光为 15
{
  const w = makeWorld();
  const le = new LightEngine(w);
  for (const [, c] of w.chunks) le.computeChunk(c);
  ok(sky(w, 8, 11, 8) === 15, `露天空气天光=15 (实际 ${sky(w, 8, 11, 8)})`);
  ok(sky(w, 8, 100, 8) === 15, '高空天光=15');
  ok(sky(w, 8, 5, 8) === 0, '石头内部天光=0');
}

// 2. 遮挡：盖一个 9x9 石头顶棚，中心下方明显变暗
{
  const w = makeWorld();
  for (let x = 4; x <= 12; x++)
    for (let z = 4; z <= 12; z++) w.setBlockRaw(x, 20, z, B.stone);
  const le = new LightEngine(w);
  for (const [, c] of w.chunks) le.computeChunk(c);
  le.propagateAcross([...w.chunks.values()]);
  const under = sky(w, 8, 19, 8);
  const open = sky(w, 0, 19, 0);
  ok(under < 11, `顶棚中心下方天光变暗 (实际 ${under})`);
  ok(open === 15, `顶棚外天光正常 (实际 ${open})`);
}

// 3. 火把：光源 14，逐格衰减
{
  const w = makeWorld();
  w.setBlockRaw(8, 11, 8, B.torch);
  const le = new LightEngine(w);
  for (const [, c] of w.chunks) le.computeChunk(c);
  const at = blk(w, 8, 11, 8);
  const d3 = blk(w, 11, 11, 8);
  ok(at === 14, `火把处方块光=14 (实际 ${at})`);
  ok(d3 === 11, `距离3衰减到11 (实际 ${d3})`);
  ok(blk(w, 8, 11, 8 + 13) <= 1, '距离13几乎无光');
}

// 4. 跨区块传播
{
  const w = makeWorld();
  w.setBlockRaw(15, 11, 8, B.torch); // 放在区块边界
  const le = new LightEngine(w);
  for (const [, c] of w.chunks) le.computeChunk(c);
  le.propagateAcross([...w.chunks.values()]);
  const across = blk(w, 18, 11, 8); // 相邻区块内 3 格
  ok(across >= 10, `方块光跨区块传播 (实际 ${across})`);
}

// 5. 增量更新：放置方块产生阴影，移除后恢复
{
  const w = makeWorld();
  const le = new LightEngine(w);
  for (const [, c] of w.chunks) le.computeChunk(c);
  // 搭一根柱子挡住天光
  const col = [];
  for (let y = 11; y <= 30; y++) {
    const old = w.getBlock(8, y, 8);
    w.setBlockRaw(8, y, 8, B.stone);
    le.updateBlock(8, y, 8, old, B.stone);
    col.push(y);
  }
  const shadowed = sky(w, 8, 10 + 1, 8); // 柱底的空气格
  ok(shadowed < 15, `柱子遮挡产生阴影 (实际 ${shadowed})`);
  // 拆掉柱子
  for (const y of col) {
    w.setBlockRaw(8, y, 8, 0);
    le.updateBlock(8, y, 8, B.stone, 0);
  }
  ok(sky(w, 8, 11, 8) === 15, `拆柱后天光恢复 (实际 ${sky(w, 8, 11, 8)})`);
  // 放/拆火把
  w.setBlockRaw(8, 11, 8, B.torch);
  le.updateBlock(8, 11, 8, 0, B.torch);
  ok(blk(w, 8, 11, 8) === 14 && blk(w, 10, 11, 8) === 12, `火把增量点亮 (${blk(w, 8, 11, 8)}/${blk(w, 10, 11, 8)})`);
  w.setBlockRaw(8, 11, 8, 0);
  le.updateBlock(8, 11, 8, B.torch, 0);
  ok(blk(w, 8, 11, 8) === 0 && blk(w, 10, 11, 8) === 0, `拆火把光消失 (${blk(w, 8, 11, 8)}/${blk(w, 10, 11, 8)})`);
}

// 6. opacity
ok(opacity(0) === 0, '空气不挡光');
ok(opacity(B.stone) === 15, '石头全挡光');
ok(opacity(B.water) === 2, '水衰减2');

summary();
