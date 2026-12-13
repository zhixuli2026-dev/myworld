// 世界：区块管理、按需生成、网格重建、方块更新
import * as THREE from 'three';
import { Chunk, CHUNK_SIZE, WORLD_HEIGHT, SEA_LEVEL } from './chunk.js';
import { WorldGen, placeTree, placeDungeon, placeMineshaft, placeVillage } from './worldgen.js';
import { Mesher, makeChunkMaterial, makeFluidMaterial, makeCrossMaterial, buffersToGeometry } from './mesher.js';
import { meadowMesh } from '../render/meadow.js';
import { WATER_LAYER, SHADOW_LAYER } from '../render/layers.js';
import { LightEngine } from './light.js';
import { BLOCKS, B } from '../blocks.js';
import { CropGrowth } from './crop-growth.js';
import { ItemStack } from '../inventory.js';
import { FrontierGen, landmarkPoints, REGION_SIZE, SITES } from './frontier.js';
import { featureCaches } from './frontier-sites.js';
import { CACHE } from './glacier.js';
import { createStation, restoreStation, serializeStation, stationItems, stationKind } from '../workstations.js';

const RENDER_DISTANCE = 6; // 区块半径
const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const streamOffsets = [];
for (let radius = 0; radius <= 14; radius++) {
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dz = -radius; dz <= radius; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) === radius) streamOffsets.push([dx, dz, radius]);
    }
  }
}

export class World {
  constructor(scene, seed = 20260721, generator = null) {
    this.scene = scene;
    this.seed = seed;
    this.gen = generator || new WorldGen(seed);
    this.name = 'overworld';
    this.chunks = new Map(); // "cx,cz" -> Chunk
    this.decorated = new Set();
    this.mesher = new Mesher(this);
    this.light = new LightEngine(this);
    this.matSolid = makeChunkMaterial();
    this.matFluid = makeFluidMaterial();
    this.matCross = makeCrossMaterial();
    this.renderDistance = RENDER_DISTANCE;
    this.editMeshes = new Set();
    this.pendingTerrain = new Map();
    this.listeners = [];
    this.cropGrowth = new CropGrowth(this);

    // 天空亮度系数（由主循环根据昼夜同步）
    this._skyBrightness = 1;

    // 稀疏 diff：记录玩家/游戏对世界基准状态的改动
    this.diffs = new Map();      // "cx,cz" -> Map(index -> blockId)
    this.legacyFull = new Map(); // v1 旧存档的完整区块数组
    this._decorating = false;    // 装饰阶段不记录 diff

    // 方块实体：箱子内容、刷怪笼状态等
    this.tileEntities = new Map(); // "x,y,z" -> ItemStack[]
    this.stations = new Map();
    this.spawners = new Map(); // "x,y,z" -> spawner state
    this._unloadFrame = 0;
  }

  startTerrainWorker() {
    if (this.terrainWorker !== undefined || !(this.gen instanceof FrontierGen)) return;
    this.terrainWorker = null;
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' });
      this.terrainWorker = worker;
      worker.onmessage = ({ data }) => {
        const key = this.key(data.cx, data.cz);
        if (this.pendingTerrain.has(key)) this.pendingTerrain.set(key, data);
      };
      const onFailure = () => {
        worker.terminate();
        this.terrainWorker = null;
        this.pendingTerrain.clear();
      };
      worker.onerror = worker.onmessageerror = onFailure;
    } catch {
      // 部分浏览器禁止 Worker，继续使用逐帧区块预算。
    }
  }

  key(cx, cz) { return cx + ',' + cz; }
  getChunk(cx, cz) { return this.chunks.get(this.key(cx, cz)) || null; }

  getBlock(wx, wy, wz) {
    if (wy < 0 || wy >= WORLD_HEIGHT) return 0;
    const cx = Math.floor(wx / CHUNK_SIZE), cz = Math.floor(wz / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return 0;
    return chunk.get(wx - cx * CHUNK_SIZE, wy, wz - cz * CHUNK_SIZE);
  }

  getSky(wx, wy, wz) {
    if (wy < 0) return 0;
    if (wy >= WORLD_HEIGHT) return 15;
    const chunk = this.getChunk(wx >> 4, wz >> 4);
    if (!chunk) return 15;
    return chunk.getSky(wx & 15, wy, wz & 15);
  }

  getBlockLight(wx, wy, wz) {
    if (wy < 0 || wy >= WORLD_HEIGHT) return 0;
    const chunk = this.getChunk(wx >> 4, wz >> 4);
    if (!chunk) return 0;
    return chunk.getBlockLight(wx & 15, wy, wz & 15);
  }

  getTotalLight(wx, wy, wz) {
    if (wy < 0 || wy >= WORLD_HEIGHT) return 15;
    const sky = this.getSky(wx, wy, wz);
    const block = this.getBlockLight(wx, wy, wz);
    return Math.max(Math.floor(sky * (this._skyBrightness || 0)), block);
  }

  tickCrops(clock, raining) { return this.cropGrowth.advance(clock, raining); }
  restoreCropProgress(saved) { this.cropGrowth.restore(saved); }
  serializeCropProgress() { return this.cropGrowth.serialize(); }

  // 静默写入（不触发邻居重建，用于世界生成/装饰）
  setBlockQuiet(wx, wy, wz, id) {
    if (wy < 0 || wy >= WORLD_HEIGHT) return;
    const cx = Math.floor(wx / CHUNK_SIZE), cz = Math.floor(wz / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return;
    const lx = wx - cx * CHUNK_SIZE, lz = wz - cz * CHUNK_SIZE;
    const old = chunk.data[Chunk.index(lx, wy, lz)];
    if (old === 0 || BLOCKS[old]?.replaceable || BLOCKS[old]?.isFluid) {
      const idx = Chunk.index(lx, wy, lz);
      chunk.data[idx] = id;
      if (chunk.baselined && !this._decorating) {
        this._recordChangeByIndex(chunk, idx, id);
      }
    }
  }

  // 装饰阶段强制写入（支持 carve，不检查可替换性，不触发光照/网格重建）
  setBlockDecor(wx, wy, wz, id) {
    if (wy < 0 || wy >= WORLD_HEIGHT) return;
    const cx = Math.floor(wx / CHUNK_SIZE), cz = Math.floor(wz / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return;
    const lx = wx - cx * CHUNK_SIZE, lz = wz - cz * CHUNK_SIZE;
    const idx = Chunk.index(lx, wy, lz);
    chunk.data[idx] = id;
    if (chunk.baselined && !this._decorating) {
      this._recordChangeByIndex(chunk, idx, id);
    }
  }

  setBlock(wx, wy, wz, id) {
    if (wy < 0 || wy >= WORLD_HEIGHT) return false;
    const cx = Math.floor(wx / CHUNK_SIZE), cz = Math.floor(wz / CHUNK_SIZE);
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return false;
    const lx = wx - cx * CHUNK_SIZE, lz = wz - cz * CHUNK_SIZE;
    const oldId = chunk.get(lx, wy, lz);
    if (oldId === id) return true;
    chunk.set(lx, wy, lz, id);
    this.cropGrowth.note(wx, wy, wz, oldId, id);
    // 增量光照更新，受影响区块标脏
    if (chunk.lit && oldId !== id) {
      const touched = this.light.updateBlock(wx, wy, wz, oldId, id);
      for (const c of touched) this.queueMesh(c);
    }
    if (chunk.baselined && !this._decorating) {
      this._recordChange(chunk, lx, wy, lz, id);
    }
    this.queueMesh(chunk);
    this.queueEdgeMeshes(cx, cz, lx, lz);
    for (const fn of this.listeners) fn(wx, wy, wz, id);
    if (oldId === B.mob_spawner || id === B.mob_spawner) this._syncSpawnerIndex(wx, wy, wz);
    return true;
  }

  // 批量写入方块（用于爆炸等大规模同步破坏），按区块统一重算光照与重建网格
  setBlockBulk(changes) {
    const affected = new Set();
    for (const { x, y, z, id } of changes) {
      if (y < 0 || y >= WORLD_HEIGHT) continue;
      const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
      const chunk = this.getChunk(cx, cz);
      if (!chunk) continue;
      const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
      const idx = Chunk.index(lx, y, lz);
      const oldId = chunk.data[idx];
      if (oldId === id) continue;
      chunk.data[idx] = id;
      this.cropGrowth.note(x, y, z, oldId, id);
      if (chunk.baselined && !this._decorating) {
        this._recordChangeByIndex(chunk, idx, id);
      }
      affected.add(chunk);
      this.queueEdgeMeshes(cx, cz, lx, lz);
      this.game?.ecology?.noteBlock(this, x, y, z, id);
      this.game?.fieldwork?.noteBlock(this, x, y, z, id);
    }
    const chunks = [...affected];
    for (const chunk of chunks) {
      if (chunk.lit) this.light.computeChunk(chunk);
    }
    if (chunks.length) this.light.propagateAcross(chunks);
    for (const chunk of chunks) this.queueMesh(chunk);
  }

  queueMesh(chunk) {
    if (!chunk) return;
    chunk.dirty = true;
    if (chunk.lit) this.editMeshes.add(chunk);
  }

  queueEdgeMeshes(cx, cz, lx, lz) {
    const dx = lx === 0 ? -1 : lx === CHUNK_SIZE - 1 ? 1 : 0;
    const dz = lz === 0 ? -1 : lz === CHUNK_SIZE - 1 ? 1 : 0;
    if (dx) this.queueMesh(this.getChunk(cx + dx, cz));
    if (dz) this.queueMesh(this.getChunk(cx, cz + dz));
    if (dx && dz) this.queueMesh(this.getChunk(cx + dx, cz + dz));
  }

  onBlockChange(fn) { this.listeners.push(fn); }

  // ---------- Tile Entity（箱子、刷怪笼等） ----------
  teKey(x, y, z) { return `${x},${y},${z}`; }

  getStation(kind, x, y, z) {
    const key = this.teKey(x, y, z);
    if (this.stations.get(key)?.kind !== kind) this.stations.set(key, { kind, x, y, z, state: createStation(kind) });
    return this.stations.get(key).state;
  }

  takeStation(x, y, z) {
    const key = this.teKey(x, y, z);
    const station = this.stations.get(key);
    this.stations.delete(key);
    return station ? stationItems(station.state) : [];
  }

  serializeStations() {
    const data = {};
    for (const [key, { kind, state }] of this.stations) {
      if (stationItems(state).length || state.burnTime > 0 || (kind === 'brewing' && state.fuelTime > 0)) {
        data[key] = { kind, state: serializeStation(state) };
      }
    }
    return data;
  }

  applySavedStations(data) {
    for (const [key, { kind, state }] of Object.entries(data ?? {})) {
      if (!['furnace', 'brewing', 'enchanting'].includes(kind)) continue;
      const [x, y, z] = key.split(',').map(Number);
      if (![x, y, z].every(Number.isInteger)) continue;
      this.stations.set(key, { kind, x, y, z, state: restoreStation(kind, state) });
    }
  }

  * loadedStations() {
    for (const station of this.stations.values()) {
      if (stationKind(this.getBlock(station.x, station.y, station.z)) === station.kind) yield station;
    }
  }

  _syncSpawnerIndex(x, y, z) {
    const k = this.teKey(x, y, z);
    if (this.getBlock(x, y, z) === B.mob_spawner) {
      const slots = this.tileEntities.get(k);
      if (slots && slots[0] && slots[0].key === undefined) this.spawners.set(k, slots[0]);
      else this.spawners.delete(k);
    } else {
      this.spawners.delete(k);
    }
  }

  getTileEntity(x, y, z) {
    const key = this.teKey(x, y, z);
    if (this.tileEntities.has(key)) return this.tileEntities.get(key);
    const site = this.getLandmark(x, z);
    if (site && this._isLandmarkChest(site, x, y, z)) {
      return SITES[site.type].supplies.map(([item, count]) => new ItemStack(item, count));
    }
    return this._featureSupplies(x, y, z)?.map(([item, count]) => new ItemStack(item, count)) ?? null;
  }

  getLandmark(x, z) {
    return this.getChunk(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE))?.landmark ?? null;
  }

  _isLandmarkChest(site, x, y, z) {
    const [cx, cy, cz] = landmarkPoints(site).chest;
    return x === cx && y === cy && z === cz;
  }

  _featureSupplies(x, y, z) {
    if (!(this.gen instanceof FrontierGen) || this.gen.version < 3) return null;
    if(this.gen.glacier && x===CACHE.x && y===CACHE.y && z===CACHE.z)return CACHE.loot;
    const site = this.gen.siteInRegion(Math.floor(x / REGION_SIZE), Math.floor(z / REGION_SIZE));
    return featureCaches(site).find(({ point }) => point[0] === x && point[1] === y && point[2] === z)?.loot ?? null;
  }

  setTileEntity(x, y, z, slots) {
    const key = this.teKey(x, y, z);
    if (!this._decorating || !this.tileEntities.has(key)) {
      this.tileEntities.set(key, slots);
      if (!this._decorating) this.game?.markSaveDirty?.();
    }
    this._syncSpawnerIndex(x, y, z);
  }

  removeTileEntity(x, y, z) {
    const site = this.getLandmark(x, z);
    const key = this.teKey(x, y, z);
    if ((site && this._isLandmarkChest(site, x, y, z)) || this._featureSupplies(x, y, z)) this.tileEntities.set(key, []);
    else this.tileEntities.delete(key);
    this.game?.markSaveDirty?.();
    this._syncSpawnerIndex(x, y, z);
  }

  serializeTileEntities() {
    const out = {};
    for (const [k, slots] of this.tileEntities) {
      if (!slots) continue;
      out[k] = slots.map((s) => {
        if (!s) return null;
        if (typeof s.serialize === 'function') return s.serialize();
        return s;
      });
    }
    return out;
  }

  applySavedTileEntities(data) {
    this.tileEntities.clear();
    if (!data) return;
    for (const [k, arr] of Object.entries(data)) {
      this.tileEntities.set(k, arr.map((s) => {
        if (!s) return null;
        if (s.k !== undefined) return ItemStack.deserialize(s);
        return s;
      }));
    }
  }

  // 记录一个方块变更到全局 diff（仅在 chunk 已完成基线化后）
  _recordChange(chunk, lx, y, lz, id) {
    this._recordChangeByIndex(chunk, Chunk.index(lx, y, lz), id);
  }

  _recordChangeByIndex(chunk, idx, id) {
    const k = this.key(chunk.cx, chunk.cz);
    const previous = this.diffs.get(k);
    if (chunk.baselined && chunk.baseline[idx] === id) {
      if (previous?.delete(idx)) {
        if (!previous.size) this.diffs.delete(k);
        this.game?.markSaveDirty?.();
      }
      return;
    }
    if (previous?.get(idx) === id) return;
    let m = previous;
    if (!m) { m = new Map(); this.diffs.set(k, m); }
    m.set(idx, id);
    this.game?.markSaveDirty?.();
  }

  // 接收 v1 全数组或 v2 差异数组，暂存到内部结构
  applySavedChunks(savedChunks) {
    if (!savedChunks) return;
    const fullLen = CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE;
    for (const [k, arr] of Object.entries(savedChunks)) {
      if (!Array.isArray(arr)) continue;
      if (arr.length === fullLen) {
        this.legacyFull.set(k, new Uint8Array(arr));
      } else {
        const m = new Map();
        for (let i = 0; i + 1 < arr.length; i += 2) {
          m.set(arr[i], arr[i + 1]);
        }
        if (m.size) this.diffs.set(k, m);
      }
    }
  }

  // 在生成/装饰完成后调用：应用已保存的 diff，计算光照，标记基线化
  _finalizeChunk(chunk) {
    const key = this.key(chunk.cx, chunk.cz);
    const legacy = this.legacyFull.get(key);
    chunk.baseline = chunk.data.slice();
    let changed = false;
    if (legacy) {
      // v1 全数组：以当前生成+装饰结果为 baseline，生成 diff
      const base = chunk.baseline;
      chunk.data.set(legacy);
      const m = new Map();
      for (let i = 0; i < base.length; i++) {
        if (base[i] !== chunk.data[i]) m.set(i, chunk.data[i]);
      }
      if (m.size) this.diffs.set(key, m);
      this.legacyFull.delete(key);
      changed = true;
    }
    const diffMap = this.diffs.get(key);
    if (diffMap && diffMap.size) {
      for (const [idx, id] of diffMap) {
        chunk.data[idx] = id;
        if (BLOCKS[id]?.cropType) {
          const x = chunk.cx * CHUNK_SIZE + (idx & 15), z = chunk.cz * CHUNK_SIZE + ((idx >> 4) & 15);
          const key = `${x},${idx >> 8},${z}`;
          if (!this.cropGrowth.plots.has(key)) this.cropGrowth.note(x, idx >> 8, z, 0, id);
        }
      }
      changed = true;
    }
    // 无论是否有 diff 都要计算光照
    this.light.computeChunk(chunk);
    if (changed) chunk.dirty = true;
    chunk.baselined = true;
  }

  // 确保玩家周围区块已生成+网格化（时间预算制，避免卡顿）
  update(px, pz) {
    const pcx = Math.floor(px / CHUNK_SIZE), pcz = Math.floor(pz / CHUNK_SIZE);
    const R = this.renderDistance;
    const deadline = performance.now() + 6;
    let built = 0;
    const inRange = (cx, cz, radius) => Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) <= radius;

    // 先合并同一帧的方块编辑，保留挖掘和建造的响应速度。
    for (const chunk of this.editMeshes) {
      this.editMeshes.delete(chunk);
      if (!inRange(chunk.cx, chunk.cz, R) || !chunk.dirty) continue;
      this.buildMesh(chunk);
      built++;
      break;
    }
    this.startTerrainWorker();
    for (const [key, data] of this.pendingTerrain) {
      // 尚未返回的工作也留在上限内，避免快速移动时积压 Worker 队列。
      if (data && !inRange(data.cx, data.cz, R)) this.pendingTerrain.delete(key);
    }
    for (const [dx, dz, radius] of streamOffsets) {
      if (radius > R || performance.now() > deadline || built >= 2) break;
      const cx = pcx + dx, cz = pcz + dz;
      const key = this.key(cx, cz);
      let chunk = this.chunks.get(key);
      if (!chunk) {
        const ready = this.pendingTerrain.get(key);
        if (this.terrainWorker && radius > 1 && !ready) {
          if (this.pendingTerrain.size < 5 && !this.pendingTerrain.has(key)) {
            this.pendingTerrain.set(key, null);
            this.terrainWorker.postMessage({ seed: this.seed, version: this.gen.version, cx, cz });
          }
          continue;
        }
        chunk = this.loadTerrain(cx, cz, ready);
        this._finalizeChunk(chunk);
        chunk.lit = true;
        this.light.propagateAcross([chunk]);
        if (performance.now() > deadline) break;
      }
      if (chunk.dirty) {
        this.buildMesh(chunk);
        built++;
      }
    }
    // 卸载远处区块（每 10 帧一次）
    if (++this._unloadFrame % 10 === 0) {
      for (const [k, chunk] of this.chunks) {
        if (Math.max(Math.abs(chunk.cx - pcx), Math.abs(chunk.cz - pcz)) > R + 2) {
          this.disposeChunk(chunk);
          this.chunks.delete(k);
        }
      }
    }
  }

  loadTerrain(cx, cz, ready) {
    const chunk = new Chunk(cx, cz);
    const key = this.key(cx, cz);
    this.chunks.set(key, chunk);
    if (ready) {
      chunk.data = ready.blocks;
      chunk.landmark = ready.landmark;
      chunk.generated = true;
    } else {
      this.gen.generateChunk(chunk);
    }
    this.pendingTerrain.delete(key);
    this._decorating = true;
    try { this.decorate(cx, cz); } finally { this._decorating = false; }
    for (const [dx, dz] of NEIGHBORS) {
      const neighbor = this.getChunk(cx + dx, cz + dz);
      if (neighbor?.lit) neighbor.dirty = true;
    }
    return chunk;
  }

  // 立刻生成玩家周围全部区块（进入游戏时）
  preload(px, pz, savedChunks = null, radius = this.renderDistance) {
    if (savedChunks) this.applySavedChunks(savedChunks);
    const pcx = Math.floor(px / CHUNK_SIZE), pcz = Math.floor(pz / CHUNK_SIZE);
    const R = radius;
    // 生成
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        const cx = pcx + dx, cz = pcz + dz;
        let chunk = this.getChunk(cx, cz);
        if (!chunk) {
          chunk = new Chunk(cx, cz);
          this.chunks.set(this.key(cx, cz), chunk);
          this.gen.generateChunk(chunk);
          this.pendingTerrain.delete(this.key(cx, cz));
        }
      }
    }
    // 装饰（不记录 diff）
    this._decorating = true;
    try {
      for (let dx = -R; dx <= R; dx++) {
        for (let dz = -R; dz <= R; dz++) {
          this.decorate(pcx + dx, pcz + dz);
        }
      }
    } finally {
      this._decorating = false;
    }
    // 应用已保存 diff 并计算光照
    const all = [];
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        const chunk = this.getChunk(pcx + dx, pcz + dz);
        if (chunk && !chunk.lit) {
          this._finalizeChunk(chunk);
          chunk.lit = true;
          all.push(chunk);
        }
      }
    }
    this.light.propagateAcross(all);
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        const chunk = this.getChunk(pcx + dx, pcz + dz);
        if (chunk && chunk.dirty) this.buildMesh(chunk);
      }
    }
  }

  decorate(cx, cz) {
    if (this.gen.localDecorations) return;
    const k = this.key(cx, cz);
    if (this.decorated.has(k)) return;
    // 需要 3x3 邻域都生成完毕，树才能完整
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (!this.getChunk(cx + dx, cz + dz)) return;
      }
    }
    this.decorated.add(k);
    for (const d of this.gen.decorations(cx, cz)) {
      if (d.type === 'tree') placeTree(this, d.x, d.y, d.z, d.h);
      else if (d.type === 'cactus') {
        for (let i = 0; i < d.h; i++) this.setBlockQuiet(d.x, d.y + i, d.z, B.cactus);
      } else if (d.type === 'flower') {
        if (this.getBlock(d.x, d.y, d.z) === 0 && this.getBlock(d.x, d.y - 1, d.z) === B.grass) {
          this.setBlockQuiet(d.x, d.y, d.z, d.flower);
        }
      } else if (d.type === 'dungeon') {
        placeDungeon(this, d.x, d.y, d.z, d.seed);
      } else if (d.type === 'mineshaft') {
        placeMineshaft(this, d.x, d.y, d.z, d.seed);
      } else if (d.type === 'village') {
        placeVillage(this, d.x, d.z, d.seed, d.biome);
      } else if (d.type === 'block' && d.id != null) {
        if (this.getBlock(d.x, d.y, d.z) === 0 || BLOCKS[this.getBlock(d.x, d.y, d.z)]?.replaceable) {
          this.setBlockQuiet(d.x, d.y, d.z, d.id);
        }
      }
    }
    // 装饰改变了方块：重算 3x3 光照并标脏
    const affected = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const c = this.getChunk(cx + dx, cz + dz);
        if (c) {
          if (c.lit) { this.light.computeChunk(c); affected.push(c); }
          c.dirty = true;
        }
      }
    }
    if (affected.length) this.light.propagateAcross(affected);
  }

  buildMesh(chunk) {
    this.editMeshes.delete(chunk);
    const { solid, fluid, cross, grass } = this.mesher.build(chunk);
    this.disposeMesh(chunk);
    // 调试：记录建网格时的光照状态
    (this._meshLog = this._meshLog || []).push({
      cx: chunk.cx, cz: chunk.cz, lit: !!chunk.lit,
      skyAt64: chunk.getSky(8, 64, 8),
      skyAt70: chunk.getSky(8, 70, 8),
      t: performance.now() | 0,
    });
    if (this._meshLog.length > 2000) this._meshLog.splice(0, 1000);
    const add = (buf, mat) => {
      const g = buffersToGeometry(buf);
      if (!g) return null;
      const mesh = new THREE.Mesh(g, mat);
      mesh.matrixAutoUpdate = false;
      if (mat === this.matFluid) mesh.layers.set(WATER_LAYER);
      else mesh.layers.enable(SHADOW_LAYER);
      this.scene.add(mesh);
      return mesh;
    };
    chunk.meshSolid = add(solid, this.matSolid);
    chunk.meshFluid = add(fluid, this.matFluid);
    chunk.meshCross = add(cross, this.matCross);
    chunk.meshGrass = meadowMesh(grass);
    if (chunk.meshGrass) this.scene.add(chunk.meshGrass);
    chunk.dirty = false;
  }

  disposeMesh(chunk) {
    for (const key of ['meshSolid', 'meshFluid', 'meshCross', 'meshGrass']) {
      const m = chunk[key];
      if (m) {
        this.scene.remove(m);
        m.geometry.dispose();
        chunk[key] = null;
      }
    }
    chunk.dirty = true;
  }

  disposeChunk(chunk) {
    this.editMeshes.delete(chunk);
    this.disposeMesh(chunk);
    this.decorated.delete(this.key(chunk.cx, chunk.cz));
  }

  // 找到地表高度（用于出生点/怪物生成）
  surfaceY(wx, wz) {
    const chunk = this.getChunk(Math.floor(wx / CHUNK_SIZE), Math.floor(wz / CHUNK_SIZE));
    if (!chunk) return SEA_LEVEL;
    for (let y = WORLD_HEIGHT - 1; y > 0; y--) {
      const id = chunk.get(wx & 15, y, wz & 15);
      if (id !== 0 && BLOCKS[id] && BLOCKS[id].opaque) return y;
    }
    return SEA_LEVEL;
  }

  isSolid(wx, wy, wz) {
    const x = Math.floor(wx), y = Math.floor(wy), z = Math.floor(wz);
    const id = this.getBlock(x, y, z);
    if (id === B.oak_door || id === 0) {
      const base = this.doorBaseAt(x, y, z, id);
      if (base !== null) return !this.redstone?.isDoorOpen(x, base, z);
    }
    const def = BLOCKS[id];
    return def ? def.solid : false;
  }

  doorBaseAt(x, y, z, id = this.getBlock(x, y, z)) {
    if (id === B.oak_door) return y;
    if (id === 0 && this.getBlock(x, y - 1, z) === B.oak_door) return y - 1;
    return null;
  }

  isFluidAt(wx, wy, wz) {
    const id = this.getBlock(Math.floor(wx), Math.floor(wy), Math.floor(wz));
    return id !== 0 && BLOCKS[id]?.isFluid;
  }

  setSkyLight(v, fogColor) {
    for (const m of [this.matSolid, this.matFluid, this.matCross]) {
      m.uniforms.skyBrightness.value = v;
      if (fogColor) m.uniforms.fogColor.value.copy(fogColor);
    }
  }

  setFog(near, far, color) {
    for (const m of [this.matSolid, this.matFluid, this.matCross]) {
      m.uniforms.fogNear.value = near;
      m.uniforms.fogFar.value = far;
      if (color) m.uniforms.fogColor.value.copy(color);
    }
  }

  // 序列化玩家改动：只输出稀疏 diff
  serializeModified() {
    const out = {};
    for (const [k, blocks] of this.legacyFull) out[k] = Array.from(blocks);
    for (const [k, m] of this.diffs) {
      if (!m.size) continue;
      const arr = [];
      for (const [idx, id] of m) { arr.push(idx, id); }
      out[k] = arr;
    }
    return out;
  }
}
