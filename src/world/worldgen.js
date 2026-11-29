// 世界地形生成：多群系、山脉、洞穴、矿石、树木、花草
import { SimplexNoise, mulberry32 } from '../noise.js';
import { B, BLOCKS } from '../blocks.js';
import { CHUNK_SIZE, WORLD_HEIGHT, SEA_LEVEL } from './chunk.js';
import { generateLoot } from './loot.js';

export const BIOME = { PLAINS: 0, FOREST: 1, DESERT: 2, MOUNTAINS: 3, SNOW: 4 };

export class WorldGen {
  constructor(seed = 20260721) {
    this.seed = seed;
    this.continent = new SimplexNoise(seed);        // 大陆/高度
    this.hills = new SimplexNoise(seed + 1);        // 丘陵细节
    this.temperature = new SimplexNoise(seed + 2);  // 温度
    this.humidity = new SimplexNoise(seed + 3);     // 湿度
    this.caves = new SimplexNoise(seed + 4);        // 洞穴
    this.caves2 = new SimplexNoise(seed + 5);
    this.oreRand = new SimplexNoise(seed + 6);
  }

  // 群系判定（基于温度和湿度，-1..1）
  biomeAt(x, z) {
    const t = this.temperature.fbm2D(x * 0.0016, z * 0.0016, 3);
    const h = this.humidity.fbm2D(x * 0.0016 + 500, z * 0.0016 + 500, 3);
    if (t < -0.35) return BIOME.SNOW;
    if (t > 0.42 && h < 0.05) return BIOME.DESERT;
    return h > 0.08 ? BIOME.FOREST : BIOME.PLAINS;
  }

  // 地形高度
  heightAt(x, z) {
    const c = this.continent.fbm2D(x * 0.0028, z * 0.0028, 5);
    const detail = this.hills.fbm2D(x * 0.02, z * 0.02, 3);
    let h = SEA_LEVEL + c * 34 + detail * 4;
    // 山地加强
    const m = this.continent.fbm2D(x * 0.0007 + 300, z * 0.0007 + 300, 3);
    if (m > 0.25) h += (m - 0.25) * 90;
    return Math.max(4, Math.min(WORLD_HEIGHT - 30, Math.floor(h)));
  }

  isMountain(x, z) {
    return this.continent.fbm2D(x * 0.0007 + 300, z * 0.0007 + 300, 3) > 0.25;
  }

  isCave(x, y, z) {
    if (y < 5 || y > SEA_LEVEL + 20) {
      // 深层允许洞穴
      if (y > 40) return false;
    }
    const n1 = this.caves.noise3D(x * 0.018, y * 0.03, z * 0.018);
    const n2 = this.caves2.noise3D(x * 0.018 + 100, y * 0.03, z * 0.018 + 100);
    return n1 * n1 + n2 * n2 < 0.012; // 双噪声交叉形成隧道
  }

  generateChunk(chunk) {
    const { cx, cz } = chunk;
    const rand = mulberry32(this.seed ^ (cx * 341873128712) ^ (cz * 132897987541));
    const baseX = cx * CHUNK_SIZE, baseZ = cz * CHUNK_SIZE;

    // 第一遍：地形柱
    for (let x = 0; x < CHUNK_SIZE; x++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        const wx = baseX + x, wz = baseZ + z;
        const biome = this.biomeAt(wx, wz);
        const h = this.heightAt(wx, wz);

        for (let y = 0; y <= h; y++) {
          let id;
          if (y === 0) id = B.bedrock;
          else if (y < h - 4) id = B.stone;
          else if (y < h) {
            // 表层以下
            if (biome === BIOME.DESERT) id = B.sand;
            else id = B.dirt;
          } else {
            // 表层
            if (biome === BIOME.DESERT) id = B.sand;
            else if (biome === BIOME.SNOW) id = B.snow;
            else if (h < SEA_LEVEL + 1) id = B.sand; // 水边沙滩
            else if (this.isMountain(wx, wz) && h > 100) id = B.stone;
            else id = B.grass;
          }
          chunk.set(x, y, z, id);
        }
        // 水
        for (let y = h + 1; y <= SEA_LEVEL; y++) chunk.set(x, y, z, B.water);
        // 基岩层随机化
        if (rand() < 0.5) chunk.set(x, 1, z, B.bedrock);
        if (rand() < 0.25) chunk.set(x, 2, z, B.bedrock);

        // 洞穴
        for (let y = 3; y < h - 3; y++) {
          if (chunk.get(x, y, z) !== 0 && this.isCave(wx, y, wz)) {
            chunk.set(x, y, z, y < 11 ? B.lava : 0);
          }
        }

        // 矿石
        for (let y = 2; y < h - 3; y++) {
          if (chunk.get(x, y, z) !== B.stone) continue;
          const r = this.oreRand.noise3D(wx * 0.13, y * 0.13, wz * 0.13);
          if (r > 0.62 && y < 128) chunk.set(x, y, z, B.coal_ore);
          else if (r > 0.60 && y < 64) chunk.set(x, y, z, B.iron_ore);
          else if (r > 0.66 && y < 32) chunk.set(x, y, z, B.gold_ore);
          else if (r > 0.64 && y < 18) chunk.set(x, y, z, B.diamond_ore);
          else if (r > 0.65 && y < 20) chunk.set(x, y, z, B.redstone_ore);
        }

        // 沙砾补丁
        for (let y = 10; y < h; y++) {
          if (chunk.get(x, y, z) === B.stone && this.oreRand.noise3D(wx * 0.05 + 999, y * 0.05, wz * 0.05) > 0.7) {
            chunk.set(x, y, z, B.gravel);
          }
        }
      }
    }

    // 第二遍：植被与结构（树木需要向邻块写入，通过 world.setBlock 由 world 处理）
    // 此处仅标记需求，由 World 调用 decorateChunk
    chunk.generated = true;
    return chunk;
  }

  // 装饰：树、花、仙人掌（可跨区块，由 World 协调）
  * decorations(cx, cz) {
    const rand = mulberry32((this.seed + 77) ^ (cx * 341873128712) ^ (cz * 132897987541));
    const baseX = cx * CHUNK_SIZE, baseZ = cz * CHUNK_SIZE;
    const count = 6 + Math.floor(rand() * 6);
    for (let i = 0; i < count; i++) {
      const x = Math.floor(rand() * CHUNK_SIZE), z = Math.floor(rand() * CHUNK_SIZE);
      const wx = baseX + x, wz = baseZ + z;
      const biome = this.biomeAt(wx, wz);
      const h = this.heightAt(wx, wz);
      if (h <= SEA_LEVEL) continue;
      const r = rand();
      if (biome === BIOME.FOREST && r < 0.55) {
        yield { type: 'tree', x: wx, y: h + 1, z: wz, h: 4 + Math.floor(rand() * 3) };
      } else if (biome === BIOME.PLAINS && r < 0.08) {
        yield { type: 'tree', x: wx, y: h + 1, z: wz, h: 4 + Math.floor(rand() * 2) };
      } else if (biome === BIOME.DESERT && r < 0.15) {
        yield { type: 'cactus', x: wx, y: h + 1, z: wz, h: 1 + Math.floor(rand() * 3) };
      } else if ((biome === BIOME.PLAINS || biome === BIOME.FOREST) && r < 0.75) {
        yield { type: 'flower', x: wx, y: h + 1, z: wz, flower: rand() < 0.5 ? B.rose : B.dandelion };
      }
    }

    // 结构标记（种子确定性）
    const sRand = mulberry32((this.seed + 101) ^ (cx * 73856093) ^ (cz * 19349663));

    // 地牢：地下小石室
    if (sRand() < 1 / 128) {
      const ox = baseX + 4 + Math.floor(sRand() * 8);
      const oz = baseZ + 4 + Math.floor(sRand() * 8);
      const oy = 16 + Math.floor(sRand() * 30);
      yield { type: 'dungeon', x: ox, y: oy, z: oz, seed: (this.seed + 101) ^ (ox * 341873128712) ^ (oz * 132897987541) };
    }

    // 废弃矿井
    if (sRand() < 1 / 80) {
      const ox = baseX + 4 + Math.floor(sRand() * 8);
      const oz = baseZ + 4 + Math.floor(sRand() * 8);
      const oy = 24 + Math.floor(sRand() * 16);
      yield { type: 'mineshaft', x: ox, y: oy, z: oz, seed: (this.seed + 103) ^ (ox * 341873128712) ^ (oz * 132897987541) };
    }

    // 村庄：平原/森林/沙漠/雪地均生成
    const biome = this.biomeAt(baseX + 8, baseZ + 8);
    if (sRand() < 1 / 400) {
      yield { type: 'village', x: baseX + 8, z: baseZ + 8, seed: (this.seed + 107) ^ (cx * 73856093) ^ (cz * 19349663), biome };
    }
  }
}

// 把一棵树写入世界（world.setBlock 可跨区块）
export function placeTree(world, x, y, z, h) {
  // 树叶
  for (let dy = h - 2; dy <= h + 1; dy++) {
    const r = dy > h ? 1 : 2;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (dx === 0 && dz === 0 && dy <= h) continue;
        if (Math.abs(dx) === r && Math.abs(dz) === r && dy <= h && ((x + z + dy) & 1)) continue; // 去角
        const cur = world.getBlock(x + dx, y + dy, z + dz);
        if (cur === 0) world.setBlockQuiet(x + dx, y + dy, z + dz, B.oak_leaves);
      }
    }
  }
  // 树干
  for (let dy = 0; dy < h; dy++) world.setBlockQuiet(x, y + dy, z, B.oak_log);
}

// ---------- 结构放置 ----------

function wallBlock(rand) {
  return rand() < 0.4 ? B.mossy_cobblestone : B.cobblestone;
}

export function placeDungeon(world, x, y, z, seed) {
  const rand = mulberry32(seed);
  const wall = wallBlock(rand);

  // 7x7x5 外壳，5x5x4 内部
  for (let dx = -3; dx <= 3; dx++) {
    for (let dz = -3; dz <= 3; dz++) {
      for (let dy = -1; dy <= 4; dy++) {
        world.setBlockDecor(x + dx, y + dy, z + dz, wall);
      }
    }
  }
  // 挖空内部
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dy = 0; dy <= 3; dy++) {
        world.setBlockDecor(x + dx, y + dy, z + dz, 0);
      }
    }
  }
  // 地板
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      world.setBlockDecor(x + dx, y - 1, z + dz, wallBlock(rand));
    }
  }

  // 箱子
  const cx = x + (rand() < 0.5 ? -1 : 1);
  const cz = z + (rand() < 0.5 ? -1 : 1);
  world.setBlockDecor(cx, y, cz, B.chest);
  world.setTileEntity(cx, y, cz, generateLoot(rand, 'dungeon', 9));

  // 1-2 个刷怪笼
  const spawnerCount = 1 + (rand() < 0.5 ? 1 : 0);
  const mobTypes = ['zombie', 'skeleton', 'spider'];
  for (let i = 0; i < spawnerCount; i++) {
    const sx = x + (rand() < 0.5 ? -2 : 2);
    const sz = z + (rand() < 0.5 ? -2 : 2);
    world.setBlockDecor(sx, y, sz, B.mob_spawner);
    const type = mobTypes[Math.floor(rand() * mobTypes.length)];
    world.setTileEntity(sx, y, sz, [{ type, cooldown: 0 }]);
  }
}

export function placeMineshaft(world, x, y, z, seed) {
  const rand = mulberry32(seed);
  const axis = rand() < 0.5 ? 'x' : 'z';
  const length = 12 + Math.floor(rand() * 12);

  for (let i = -length; i <= length; i++) {
    const bx = axis === 'x' ? x + i : x;
    const bz = axis === 'z' ? z + i : z;

    // 3x3 隧道
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          const wx = bx + dx, wy = y + dy, wz = bz + dz;
          const inside = dx === 0 && dz === 0 && dy <= 0;
          if (inside) {
            world.setBlockDecor(wx, wy, wz, 0);
          } else {
            const cur = world.getBlock(wx, wy, wz);
            if (cur !== 0 && !BLOCKS[cur]?.isFluid) {
              world.setBlockDecor(wx, wy, wz, B.oak_planks);
            }
          }
        }
      }
    }

    // 支柱（每 4 格）
    if (i % 4 === 0) {
      for (let dy = -2; dy >= -4 && y + dy > 1; dy--) {
        const wx = bx, wz = bz;
        const cur = world.getBlock(wx, y + dy, wz);
        if (cur === 0) world.setBlockDecor(wx, y + dy, wz, B.oak_log);
        else break;
      }
    }

    // 侧室含箱子（随机）
    if (i !== 0 && Math.abs(i) % 6 === 0 && rand() < 0.4) {
      const side = rand() < 0.5 ? -1 : 1;
      const sx = axis === 'x' ? bx : x + side * 2;
      const sz = axis === 'z' ? bz : z + side * 2;
      // 小凹室 3x3x2
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dy = -1; dy <= 1; dy++) {
            world.setBlockDecor(sx + dx, y + dy, sz + dz, 0);
          }
        }
      }
      world.setBlockDecor(sx, y, sz, B.chest);
      world.setTileEntity(sx, y, sz, generateLoot(rand, 'mineshaft', 9));
    }
  }
}

export function placeVillage(world, x, z, seed, biome) {
  const rand = mulberry32(seed);

  const materials = {
    [BIOME.PLAINS]: { wall: B.oak_planks, floor: B.oak_planks, accent: B.oak_log, window: B.glass },
    [BIOME.FOREST]: { wall: B.oak_planks, floor: B.oak_planks, accent: B.oak_log, window: B.glass },
    [BIOME.DESERT]: { wall: B.sand, floor: B.sand, accent: B.oak_log, window: B.glass },
    [BIOME.SNOW]:   { wall: B.oak_planks, floor: B.snow, accent: B.oak_log, window: B.glass },
    [BIOME.MOUNTAINS]: { wall: B.oak_planks, floor: B.cobblestone, accent: B.oak_log, window: B.glass },
  };
  const mat = materials[biome] || materials[BIOME.PLAINS];

  const houseCount = 3 + Math.floor(rand() * 4);
  const positions = [];

  for (let i = 0; i < houseCount; i++) {
    const angle = (i / houseCount) * Math.PI * 2 + rand() * 0.5;
    const dist = 8 + Math.floor(rand() * 12);
    const hx = x + Math.round(Math.cos(angle) * dist);
    const hz = z + Math.round(Math.sin(angle) * dist);
    const hy = world.surfaceY(hx, hz) + 1;
    if (hy <= SEA_LEVEL) continue;

    positions.push({ x: hx, y: hy, z: hz });

    // 5x5x4 小屋，挖空 3x3x3
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dy = -1; dy <= 3; dy++) {
          const wx = hx + dx, wy = hy + dy, wz = hz + dz;
          const inside = Math.abs(dx) <= 1 && Math.abs(dz) <= 1 && dy >= 0 && dy <= 2;
          if (inside) {
            world.setBlockDecor(wx, wy, wz, 0);
          } else {
            // 门洞和窗户
            const isDoor = Math.abs(dx) <= 0 && dz === 2 && dy <= 1;
            const isWindow = Math.abs(dx) === 2 && dz === 0 && dy === 1;
            if (isDoor) world.setBlockDecor(wx, wy, wz, 0);
            else if (isWindow) world.setBlockDecor(wx, wy, wz, mat.window);
            else world.setBlockDecor(wx, wy, wz, (dx === 0 && dz === 0 && dy === -1) ? mat.floor : mat.wall);
          }
        }
      }
    }

    // 角落柱子
    for (const dx of [-2, 2]) {
      for (const dz of [-2, 2]) {
        for (let dy = -1; dy <= 3; dy++) {
          world.setBlockDecor(hx + dx, hy + dy, hz + dz, mat.accent);
        }
      }
    }

    // 内部箱子
    const cx = hx + (rand() < 0.5 ? -1 : 1);
    const cz = hz + (rand() < 0.5 ? -1 : 1);
    world.setBlockDecor(cx, hy, cz, B.chest);
    world.setTileEntity(cx, hy, cz, generateLoot(rand, 'village', 9));
  }

  // 简单路径连接房屋与中心
  for (const p of positions) {
    let px = p.x, pz = p.z;
    const steps = Math.max(Math.abs(px - x), Math.abs(pz - z));
    for (let s = 0; s <= steps; s++) {
      const t = steps === 0 ? 0 : s / steps;
      const rx = Math.round(px + (x - px) * t);
      const rz = Math.round(pz + (z - pz) * t);
      const ry = world.surfaceY(rx, rz);
      if (ry > SEA_LEVEL) {
        const cur = world.getBlock(rx, ry, rz);
        if (cur === B.grass || cur === B.dirt || cur === B.sand || cur === B.snow) {
          world.setBlockDecor(rx, ry, rz, biome === BIOME.DESERT ? B.sand : B.gravel);
        }
      }
    }
  }
}
