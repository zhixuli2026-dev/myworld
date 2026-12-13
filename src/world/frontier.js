import { B, BLOCKS } from '../blocks.js';
import { mulberry32, SimplexNoise } from '../noise.js';
import { CHUNK_SIZE, SEA_LEVEL, WORLD_HEIGHT } from './chunk.js';
import { WorldGen } from './worldgen.js';
import { harborWreck, placeSiteFeature } from './frontier-sites.js';
import { Glacier, FROST_Z, distToBasin } from './glacier.js';

export const FRONTIER_VERSION = 4;
export const REGION_SIZE = 128;
export const BIOMES = {
  meadow: { name: '花原', color: '#8b9e52', surface: 'grass' },
  forest: { name: '阔叶林', color: '#4c7646', surface: 'grass' },
  taiga: { name: '雪松林', color: '#b4c8c1', surface: 'snow' },
  summit: { name: '霜脊高地', color: '#e5e6d6', surface: 'snow' },
  glacier: { name: '冰刺之地', color: '#78cbe1', surface: 'snow' },
  badlands: { name: '赤岩台地', color: '#b76d43', surface: 'terracotta' },
  dunes: { name: '流沙丘', color: '#cbbb7f', surface: 'sand' },
  marsh: { name: '芦苇湿地', color: '#64744c', surface: 'peat' },
  shore: { name: '沙砾海岸', color: '#b1ab87', surface: 'sand' },
  river: { name: '蜿蜒河谷', color: '#468a93', surface: 'clay' },
  ocean: { name: '外海', color: '#345b75', surface: 'gravel' },
};

export const SITES = {
  camp: { name: '旅人营地', clue: '寻找带白色顶篷的木屋。', supplies: [['bread', 4], ['torch', 12], ['oak_planks', 10]] },
  tower: { name: '山脊瞭望塔', clue: '沿梯子到塔顶，点亮远行信标。', supplies: [['iron_ingot', 3], ['arrow_item', 12], ['apple', 4]] },
  ruins: { name: '赤石遗迹', clue: '从石拱门进入，探查祭坛背后的补给箱。', supplies: [['gold_ingot', 3], ['redstone_item', 6], ['bread', 3]] },
  harbor: { name: '潮汐码头', clue: '在灯下登记信标，再从箱中取钓竿。', supplies: [['fishing_rod', 1], ['bucket', 1], ['oak_planks', 12]] },
  grove: { name: '林冠驿站', clue: '从粗大的树干旁爬上平台。', supplies: [['carrot', 5], ['wheat_seeds', 6], ['shears', 1]] },
  vault: { name: '沉阶地窟', clue: '穿过地表石门，沿阶梯下到密室。', supplies: [['iron_ingot', 4], ['diamond', 1], ['torch', 8]] },
};

const SITE_TYPES = Object.keys(SITES);
const SHORE_DIRECTIONS = [[0, 1], [-1, 0], [0, -1], [1, 0]];
const hash = (seed, x, z) => seed ^ Math.imul(x, 73856093) ^ Math.imul(z, 19349663);
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

export class FrontierGen extends WorldGen {
  constructor(seed, version = FRONTIER_VERSION) {
    super(seed);
    this.version = version;
    this.localDecorations = true;
    this.rivers = new SimplexNoise(seed + 31);
    this.terrainWarp = new SimplexNoise(seed + 32);
    this.sites = new Map();
    if(version>=4)this.glacier=new Glacier(seed);
  }

  terrainAt(x, z) {
    const warp = this.terrainWarp.noise2D(x * 0.0022, z * 0.0022) * 52;
    const mass = this.continent.fbm2D((x + warp) * 0.0015, (z - warp) * 0.0015, 4);
    const ridge = this.hills.fbm2D(x * 0.0024 + 300, z * 0.0024 - 300, 3);
    const detail = this.hills.fbm2D(x * 0.022, z * 0.022, 3);
    const warm = this.temperature.fbm2D(x * 0.0017 + 18, z * 0.0017, 3);
    const wet = this.humidity.fbm2D(x * 0.002 + 400, z * 0.002 - 400, 3);
    const home = clamp(1 - Math.hypot(x - 8, z - 8) / 112, 0, 1);
    const relief = Math.max(0, ridge - 0.08) ** 1.4 * 187;
    let height = SEA_LEVEL + mass * 48 + relief + detail * 6 + home * 15;
    const river = Math.abs(this.rivers.noise2D(x * 0.003 + 120, z * 0.003));
    const channel = (1 - Math.min(1, river / 0.11)) * (1 - home);
    if (height > SEA_LEVEL - 4 && height < SEA_LEVEL + 27) {
      height += (SEA_LEVEL - 5 - height) * channel ** 1.15;
    }
    if (warm > 0.22 && wet < 0.02 && height > SEA_LEVEL + 7) {
      const terrace = Math.floor((height - SEA_LEVEL) / 5) * 5 + SEA_LEVEL;
      height = height * 0.32 + terrace * 0.68;
    }
    height = Math.floor(clamp(height, 14, WORLD_HEIGHT - 24));
    let biome;
    if (height < SEA_LEVEL - 2) biome = channel > 0.51 && mass > -0.19 ? 'river' : 'ocean';
    else if (height <= SEA_LEVEL + 4 && wet > 0.05 && warm > -0.26) biome = 'marsh';
    else if (height <= SEA_LEVEL + 1) biome = 'shore';
    else if (height > 108 || (height > 94 && warm < -0.17)) biome = 'summit';
    else if (warm < -0.23) biome = 'taiga';
    else if (warm > 0.23 && wet < -0.02) biome = relief > 8 || height > 77 ? 'badlands' : 'dunes';
    else biome = wet > 0.06 ? 'forest' : 'meadow';
    if(this.glacier && Math.abs(x)<150 && Math.abs(z-FROST_Z)<150) {
      return this.glacier.terrain(x,z,height,biome,detail,ridge);
    }
    return { height, biome };
  }

  heightAt(x, z) { return this.terrainAt(x, z).height; }

  spawnNear(x, z) {
    for (let radius = 0; radius <= 64; radius += 4) {
      for (let dx = -radius; dx <= radius; dx += 4) {
        for (let dz = -radius; dz <= radius; dz += 4) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
          const h = this.heightAt(x + dx, z + dz);
          if (h > SEA_LEVEL + 1 && this.heightAt(x + dx + 1, z + dz) === h) {
            return { x: x + dx, z: z + dz };
          }
        }
      }
    }
    return { x, z };
  }

  siteInRegion(rx, rz) {
    const id = `${rx},${rz}`;
    if (this.sites.has(id)) return this.sites.get(id);
    const rand = mulberry32(hash(this.seed + 879, rx, rz));
    const home = rx === 0 && rz === 0;
    const preferred = home ? 'camp' : SITE_TYPES[Math.floor(rand() * SITE_TYPES.length)];
    const start = Math.floor(rand() * 36);
    let land, harbor, fallback;
    for (let i = 0; i < 36; i++) {
      const spot = (start + i * 7) % 36;
      const x = rx * REGION_SIZE + 24 + (spot % 6) * CHUNK_SIZE;
      const z = rz * REGION_SIZE + 24 + Math.floor(spot / 6) * CHUNK_SIZE;
      if(this.glacier && distToBasin(x,z)<116)continue;
      const { height, biome } = this.terrainAt(x, z);
      const grade = Math.abs(this.heightAt(x + 4, z - 4) - height);
      let score = rand() * 6 - grade * 1.2;
      if (home) score -= Math.hypot(x - 8, z - 8) / 18;
      if (preferred === 'grove' && ['forest', 'taiga'].includes(biome)) score += 8;
      if (preferred === 'tower') score += height * 0.2;
      const candidate = { x, y: Math.max(height, SEA_LEVEL + 1) + 1, z, biome };
      if (height > SEA_LEVEL && (!land || score > land.score)) land = { candidate, score };
      if (!fallback || height > fallback.height) fallback = { candidate, height };
      if (height <= SEA_LEVEL + 2) {
        // 每个码头朝近处可抛竿的水面开出栈道。
        for (let turn = 0; turn < SHORE_DIRECTIONS.length; turn++) {
          const [dx, dz] = SHORE_DIRECTIONS[turn];
          const close = this.heightAt(x + dx * 7, z + dz * 7);
          const far = this.heightAt(x + dx * 10, z + dz * 10);
          if (Math.min(close, far) > SEA_LEVEL - 2) continue;
          const shoreScore = 7 - Math.abs(height - SEA_LEVEL) + Math.min(2, SEA_LEVEL - close);
          if (!harbor || shoreScore > harbor.score) harbor = { candidate: { ...candidate, turn }, score: shoreScore };
        }
      }
    }
    let best;
    if (harbor && (preferred === 'harbor' || (!land && !home))) {
      best = { id, type: 'harbor', ...harbor.candidate };
    } else {
      const type = preferred === 'harbor' ? 'camp' : preferred;
      best = { id, type, ...(land ?? fallback).candidate };
    }
    if (this.version >= 3) {
      best.layout = (hash(this.seed + 619, rx, rz) >>> 0) % 2;
      if (best.type === 'harbor') best.wreck = harborWreck(best, this);
    }
    if (this.sites.size >= 256) this.sites.delete(this.sites.keys().next().value);
    this.sites.set(id, best);
    return best;
  }

  landmarkForChunk(cx, cz) {
    const site = this.siteInRegion(Math.floor(cx / 8), Math.floor(cz / 8));
    return (site.x >> 4) === cx && (site.z >> 4) === cz ? site : null;
  }

  generateChunk(chunk) {
    const bx = chunk.cx * CHUNK_SIZE;
    const bz = chunk.cz * CHUNK_SIZE;
    const rand = mulberry32(hash(this.seed, chunk.cx, chunk.cz));
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const wx = bx + x, wz = bz + z;
        const { height, biome, lake } = this.terrainAt(wx, wz);
        const surface = lake ? B.lake_ice : B[BIOMES[biome].surface];
        const soft = biome === 'glacier' ? B.glacier :
          surface === B.grass || surface === B.snow ? B.dirt : surface;
        for (let y = 0; y <= height; y++) {
          let id = B.stone;
          if (y === 0 || (y < 3 && rand() < 0.45)) id = B.bedrock;
          else if (y < height - 2 && y > 3 && this.isCave(wx, y, wz)) {
            id = y < 9 ? B.lava : 0;
          } else if (y === height) id = surface;
          else if (y > height - 4) id = soft;
          else if (biome === 'badlands' && y > SEA_LEVEL && y % 7 < 2) id = B.ochre_rock;
          else if (y > 2) {
            const ore = this.oreRand.noise3D(wx * 0.13, y * 0.13, wz * 0.13);
            if (y < 18 && ore > 0.89) id = B.diamond_ore;
            else if (y < 24 && ore > 0.69) id = B.redstone_ore;
            else if (y < 40 && ore > 0.65) id = B.gold_ore;
            else if (y < 70 && ore > 0.59) id = B.iron_ore;
            else if (ore > 0.53) id = B.coal_ore;
          }
          chunk.set(x, y, z, id);
        }
        for (let y = height + 1; y <= SEA_LEVEL; y++) chunk.set(x, y, z, B.water);
      }
    }

    // 每个区块独立绘制附近的树冠，生成顺序不影响边界。
    const write = (wx, y, wz, id, force = false) => {
      const x = wx - bx, z = wz - bz;
      if (x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE) return;
      const old = chunk.get(x, y, z);
      if (force || !old || BLOCKS[old]?.replaceable) chunk.set(x, y, z, id);
    };
    for (let az = bz - 4; az < bz + 20; az += 4) {
      for (let ax = bx - 4; ax < bx + 20; ax += 4) {
        this.growAt(ax, az, write);
      }
    }
    if(this.glacier && Math.abs(bx+8)<126 && Math.abs(bz+8-FROST_Z)<126)
      this.glacier.decorate(bx,bz,write,this);
    const site = this.landmarkForChunk(chunk.cx, chunk.cz);
    if (site) {
      chunk.landmark = site;
      placeLandmark(site, this, (x, y, z, id) => write(x, y, z, id, true));
    }
    if (this.version >= 3) {
      const regional = site ?? this.siteInRegion(Math.floor(chunk.cx / 8), Math.floor(chunk.cz / 8));
      const wreck = regional.wreck;
      if (site || (wreck && Math.abs(wreck.x - bx - 7.5) <= 12 && Math.abs(wreck.z - bz - 7.5) <= 12)) {
        placeSiteFeature(regional, (x, y, z, id) => write(x, y, z, id, true));
      }
    }
    chunk.generated = true;
    return chunk;
  }

  growAt(ax, az, write) {
    const rand = mulberry32(hash(this.seed + 216, ax, az));
    const x = ax + Math.floor(rand() * 4), z = az + Math.floor(rand() * 4);
    const { height, biome } = this.terrainAt(x, z);
    const y = height + 1;
    const roll = rand();
    if (biome === 'marsh' && height >= SEA_LEVEL && roll < 0.85) {
      write(x, y, z, B.reeds);
      if (roll < 0.33) write(x, y + 1, z, B.reeds);
    } else if (height <= SEA_LEVEL) return;
    else if (biome === 'dunes' && roll < 0.22) {
      for (let i = 0; i < 2 + Number(roll < 0.08); i++) write(x, y + i, z, B.cactus);
    } else if (biome === 'badlands' && roll < 0.30) {
      for (let i = 0; i < 1 + Math.floor(rand() * 4); i++) write(x, y + i, z, B.terracotta);
    } else if ((biome === 'forest' && roll < 0.48) || (biome === 'taiga' && roll < 0.34) ||
               (biome === 'meadow' && roll < 0.045)) {
      const pine = biome === 'taiga';
      const h = (pine ? 7 : 4) + Math.floor(rand() * 4);
      const leaves = pine ? B.pine_needles : B.oak_leaves;
      for (let dy = 0; dy < h; dy++) write(x, y + dy, z, B.oak_log, true);
      for (let dy = pine ? 3 : h - 2; dy <= h; dy++) {
        const r = dy === h ? 0 : pine ? (dy % 2 ? 2 : 1) : 2;
        for (let dx = -r; dx <= r; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            if (Math.abs(dx) + Math.abs(dz) <= r + 1) write(x + dx, y + dy, z + dz, leaves);
          }
        }
      }
    } else if ((biome === 'meadow' || biome === 'forest') && roll < 0.75) {
      write(x, y, z, roll < 0.36 ? B.rose : B.dandelion);
    }
  }
}

function rotateAt({ x, z, turn = 0 }, dx, dz) {
  if (turn === 1) return [x - dz, z + dx];
  if (turn === 2) return [x - dx, z - dz];
  if (turn === 3) return [x + dz, z - dx];
  return [x + dx, z + dz];
}

export function landmarkPoints(site) {
  const { type, x, y, z } = site;
  if (type === 'tower') return { beacon: [x + 1, y + 9, z], chest: [x - 1, y + 9, z + 1], arrival: [x, y + 9, z + 1] };
  if (type === 'grove') return { beacon: [x + 2, y + 6, z], chest: [x - 2, y + 6, z], arrival: [x, y + 6, z + 1] };
  if (type === 'vault') return { beacon: [x + 2, y - 5, z - 2], chest: [x - 2, y - 5, z - 2], arrival: [x + 1, y - 5, z] };
  if (type === 'harbor') {
    const point = (dx, dy, dz) => {
      const [wx, wz] = rotateAt(site, dx, dz);
      return [wx, y + dy, wz];
    };
    return { beacon: point(0, 1, -2), chest: point(-2, 0, -2), arrival: point(0, 0, 1) };
  }
  return { beacon: [x, y + 1, z - 2], chest: [x - 2, y, z - 2], arrival: [x, y, z + 1] };
}

function placeLandmark(site, gen, write) {
  const { y, type } = site;
  const put = (dx, dy, dz, id) => {
    const [wx, wz] = rotateAt(site, dx, dz);
    write(wx, y + dy, wz, id);
  };
  const deck = type === 'harbor' || type === 'grove' || type === 'camp';
  for (let dx = -4; dx <= 4; dx++) {
    for (let dz = -4; dz <= 4; dz++) {
      for (let dy = 0; dy <= 11; dy++) put(dx, dy, dz, 0);
      const [wx, wz] = rotateAt(site, dx, dz);
      const ground = gen.heightAt(wx, wz);
      const piling = Math.abs(dx) === 3 && Math.abs(dz) === 3;
      if (type !== 'harbor' || piling) {
        for (let dy = Math.min(-1, ground - y + 1); dy < -1; dy++) {
          put(dx, dy, dz, type === 'harbor' ? B.oak_log : B.cobblestone);
        }
      }
      put(dx, -1, dz, deck ? B.oak_planks : B.stone_bricks);
    }
  }
  if (type === 'tower' || type === 'grove') {
    const top = type === 'tower' ? 8 : 5;
    const ladder = site.layout === 1 ? 2 : 0;
    for (let dy = 0; dy <= top; dy++) {
      put(ladder, dy, -1, type === 'tower' ? B.stone_bricks : B.oak_log);
      put(ladder, dy, 0, B.ladder);
      for (const dx of [-2, 2]) {
        for (const dz of [-2, 2]) put(dx, dy, dz, type === 'tower' ? B.stone_bricks : B.oak_log);
      }
    }
    put(ladder, top + 1, 0, B.ladder);
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        if (dx !== ladder || dz) put(dx, top, dz, B.oak_planks);
        if (Math.abs(dx) === 3 || Math.abs(dz) === 3) put(dx, top + 1, dz, B.oak_log);
        if (type === 'grove' && Math.abs(dx) + Math.abs(dz) <= 5) put(dx, top + 4, dz, B.oak_leaves);
      }
    }
  } else if (type === 'vault') {
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -4; dz <= 1; dz++) {
        for (let dy = -6; dy <= -2; dy++) {
          const shell = Math.abs(dx) === 3 || dz === -4 || dz === 1 || dy === -6 || dy === -2;
          put(dx, dy, dz, shell ? B.mossy_cobblestone : 0);
        }
      }
    }
    for (let step = 0; step <= 5; step++) {
      const dz = 4 - step, floor = -1 - step;
      put(0, floor, dz, B.stone_bricks);
      for (let dy = floor + 1; dy <= 1; dy++) put(0, dy, dz, 0);
    }
    for (const dx of [-1, 1]) for (let dy = 0; dy <= 3; dy++) put(dx, dy, 3, B.mossy_cobblestone);
    put(0, 3, 3, B.mossy_cobblestone);
    // 密室中的末地门在空中，留出下方空间让玩家从阶梯跳入。
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx || dz) put(dx, -4, dz - 2, B.end_portal_frame);
      }
    }
  } else if (type === 'ruins') {
    for (const dx of [-3, 3]) {
      for (let dy = 0; dy < 5; dy++) {
        put(dx, dy, 2, B.terracotta);
        if (dy < 3 + Number(dx > 0)) put(dx, dy, -3, B.ochre_rock);
      }
    }
    for (let dx = -3; dx <= 3; dx++) put(dx, 4, 2, B.stone_bricks);
    for (let dx = -2; dx <= 2; dx++) put(dx, 0, -2, B.terracotta);
  } else {
    for (const dx of [-3, 3]) {
      for (const dz of [-3, 0]) {
        for (let dy = 0; dy < 4; dy++) put(dx, dy, dz, B.oak_log);
      }
    }
    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 1; dz++) {
        put(dx, 4, dz, type === 'camp' && Math.abs(dx) < 3 ? B.wool_white : B.oak_planks);
      }
    }
    for (let dx = -3; dx <= 3; dx++) put(dx, 0, -3, B.oak_log);
    if (type === 'camp') {
      put(3, 0, -2, B.crafting_table);
      put(3, 0, -1, B.furnace);
      put(-3, 0, -2, B.bed);
    } else {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = 4; dz <= 6; dz++) {
          put(dx, -1, dz, B.oak_planks);
          put(dx, 0, dz, 0);
          put(dx, 1, dz, 0);
        }
      }
      for (let dy = 0; dy >= -4; dy--) put(0, dy, 7, B.ladder);
    }
  }
  const { beacon, chest } = landmarkPoints(site);
  if (beacon[1] === y + 1) put(0, 0, -2, B.stone_bricks);
  write(...beacon, B.survey_beacon);
  write(...chest, B.chest);
}
