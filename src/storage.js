// 存储抽象：IndexedDB 主存 + localStorage 回退/应急
const DB_NAME = 'myworld';
const STORE_NAME = 'saves';
export const WORLD_SLOTS = ['main', 'world-2', 'world-3'];
export const SAVE_KEY = 'myworld_save_v1';
const backupKey = (slot) => slot === 'main' ? SAVE_KEY : `${SAVE_KEY}.${slot}`;

const LS_MAX = 4.5 * 1024 * 1024; // 同步应急回退阈值 4.5 MB
let lastSaveTime = 0;

export function nextSaveTime() {
  lastSaveTime = Math.max(Date.now(), lastSaveTime + 1);
  return lastSaveTime;
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(mode, action) {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = action(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function hasSave(slot = 'main') {
  return !!(await loadRaw(slot));
}

export async function loadRaw(slot = 'main') {
  let record;
  let backup;
  try { record = await withStore('readonly', (store) => store.get(slot)); } catch {}
  try {
    const raw = localStorage.getItem(backupKey(slot));
    backup = raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn('localStorage load failed', e);
  }
  lastSaveTime = Math.max(lastSaveTime, record?.updated || 0, backup?.savedAt || 0);
  if (backup && (!record?.data || backup.savedAt > (record.updated || 0))) return backup;
  return record?.data ?? null;
}

export async function saveRaw(data, updated = nextSaveTime(), slot = 'main') {
  const db = await openDB();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const previous = store.get(slot);
      previous.onsuccess = () => {
        if (!previous.result || previous.result.updated <= updated) {
          store.put({ id: slot, data, updated });
        }
      };
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    return { ok: true };
  } finally {
    db.close();
  }
}

export async function clearSave(slot = 'main') {
  try { await withStore('readwrite', (store) => store.delete(slot)); } catch {}
  try { localStorage.removeItem(backupKey(slot)); } catch {}
}

// 同步写入 localStorage，仅用于 beforeunload 应急
export function syncSaveToLocalStorage(data, savedAt = nextSaveTime(), slot = 'main') {
  try {
    const str = JSON.stringify({ ...data, savedAt });
    if (str.length > LS_MAX) {
      return { ok: false, size: str.length, reason: 'exceeds localStorage threshold' };
    }
    localStorage.setItem(backupKey(slot), str);
    return { ok: true, size: str.length };
  } catch (e) {
    return { ok: false, size: 0, reason: e.message };
  }
}
