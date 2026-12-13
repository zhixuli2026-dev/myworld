// 存档：v2 格式，支持稀疏 diff、双维度、旧 v1 迁移
import { hasSave as storageHasSave, loadRaw, saveRaw, clearSave, syncSaveToLocalStorage, nextSaveTime } from './storage.js';
import { captureAnimals, captureEndBattle } from './world-life.js';

const FALLBACK_MAX = 4.5 * 1024 * 1024; // localStorage 同步回退阈值

function normalizeSave(raw) {
  if (!raw) return null;
  if (raw.version === 2) return raw;
  // v1 迁移
  if (raw.chunks) {
    return {
      version: 2,
      seed: raw.seed,
      time: raw.time ?? 0,
      player: { ...raw.player, dimension: raw.player?.dimension || 'overworld' },
      inventory: raw.inventory,
      dimensions: {
        overworld: {
          chunks: raw.chunks,
          redstone: raw.redstone || { levers: {}, doors: {} },
        },
      },
    };
  }
  return null;
}

export function buildSaveData(dimManager, player, inventory, redstoneMap, dayTime) {
  const game = dimManager.game;
  const dimensions = {};
  for (const [name, world] of dimManager.dimensions) {
    const redstone = redstoneMap?.get(name);
    dimensions[name] = {
      chunks: world.serializeModified(),
      redstone: redstone ? redstone.serialize() : { levers: {}, doors: {} },
      tileEntities: world.serializeTileEntities(),
      stations: world.serializeStations?.(),
      drops: name === dimManager.current ? game?.serializeDrops() : world.dormantDrops,
      animals: name === dimManager.current && game ? captureAnimals(game, world) : world.dormantAnimals,
      endBattle: name === 'end' && name === dimManager.current && game ? captureEndBattle(game, world) : world.endBattle,
      crops: world.serializeCropProgress?.(),
    };
  }
  return {
    version: 2,
    seed: dimManager.seed,
    worldVersion: dimManager.worldVersion,
    expedition: player.expedition?.serialize(),
    ecology: game?.ecology?.serialize(),
    fieldwork: game?.fieldwork?.serialize(),
    siteSurveys: game?.siteSurveys?.serialize(),
    boat: game?.boat?.serialize(),
    mode: game?.mode,
    daily: game?.daily?.serialize(),
    worldEvents: game?.worldEvents?.serialize(),
    realmTrials: game?.realmTrials?.state,
    iceRace: game?.iceTrial?.serialize(),
    time: dayTime,
    player: {
      pos: [player.pos.x, player.pos.y, player.pos.z],
      yaw: player.yaw,
      pitch: player.pitch,
      health: player.health,
      hunger: player.hunger,
      travelReserve: player.travelReserve,
      travelGrace: player.travelGrace,
      air: player.air,
      dead: player.dead,
      spawn: [player.spawn.x, player.spawn.y, player.spawn.z],
      dimension: dimManager.current,
    },
    inventory: inventory.serialize(),
    floatingStacks: game?.ui.floatingStacks().map((stack) => stack.serialize()),
    dimensions,
  };
}

export async function hasSave(slot) {
  return storageHasSave(slot);
}

export async function loadGame(slot) {
  const raw = await loadRaw(slot);
  return normalizeSave(raw);
}

export async function saveGame(dimManager, player, inventory, redstoneMap, dayTime) {
  const data = buildSaveData(dimManager, player, inventory, redstoneMap, dayTime);
  const slot = dimManager.game?.saveSlot;
  const savedAt = nextSaveTime();
  const str = JSON.stringify(data);
  const size = str.length;
  const isWebdriver = typeof navigator !== 'undefined' && !!navigator.webdriver;

  // 小存档或 headless 测试环境同步写入 localStorage，保证兼容旧测试路径
  let fallback = false;
  if (size <= FALLBACK_MAX || isWebdriver) {
    const sync = syncSaveToLocalStorage(data, savedAt, slot);
    fallback = sync.ok;
  }

  // 空间估算提示
  let warning = null;
  try {
    const est = await navigator.storage?.estimate?.();
    if (est && est.quota && est.usage + size > est.quota * 0.9) {
      warning = 'large';
    }
  } catch {}

  try {
    await saveRaw(data, savedAt, slot);
    return { ok: true, size, fallback, warning };
  } catch (e) {
    console.warn('IndexedDB save failed, trying localStorage fallback', e);
    if (!fallback) {
      const sync = syncSaveToLocalStorage(data, savedAt, slot);
      if (sync.ok) {
        return { ok: true, size, fallback: true, warning: warning || 'idb-fallback' };
      }
    }
    if (fallback) return { ok: true, size, fallback, warning: warning || 'idb-fallback' };
    return { ok: false, size, fallback, warning, error: e.message || 'save failed' };
  }
}

export { clearSave };
