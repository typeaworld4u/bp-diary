/**
 * 本地数据存储（IndexedDB），所有数据只保存在本机浏览器中。
 *
 * 记录结构:
 * {
 *   id, time (ms 时间戳，取照片拍摄时间),
 *   sys, dia, pulse, note,
 *   source: 'photo' | 'manual',
 *   timeSource: 'exif' | 'file' | 'now' | 'manual',
 *   thumb: dataURL 缩略图（可选）,
 *   photoKey: 照片指纹（用于重复导入提醒）,
 *   recognized: { sys, dia, pulse, confidence, score, ok, rotation, screen, appVersion, cropRerun? }
 *               首次自动识别的原始结果（框选重识别的结果另存在 cropRerun）,
 *   correction: { fields: ['dia', ...], at, updatedAt? }  识别结果被人工修改过时才有,
 *   sample: dataURL  被修正时保留的较清晰照片（长边 1280px），用于导出标注数据,
 *   createdAt, updatedAt
 * }
 */

const DB_NAME = 'bp-diary';
const DB_VERSION = 1;
const STORE = 'records';

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('time', 'time');
        s.createIndex('photoKey', 'photoKey');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const store = t.objectStore(STORE);
        let result;
        Promise.resolve(fn(store)).then((r) => (result = r));
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

const reqP = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function getAll() {
  const list = await tx('readonly', (s) => reqP(s.getAll()));
  return list.sort((a, b) => b.time - a.time);
}

export function get(id) {
  return tx('readonly', (s) => reqP(s.get(id)));
}

export function put(rec) {
  const now = Date.now();
  const r = { ...rec, id: rec.id || newId(), createdAt: rec.createdAt || now, updatedAt: now };
  return tx('readwrite', (s) => reqP(s.put(r))).then(() => r);
}

export function remove(id) {
  return tx('readwrite', (s) => reqP(s.delete(id)));
}

export function clearAll() {
  return tx('readwrite', (s) => reqP(s.clear()));
}

export async function findByPhotoKey(key) {
  if (!key) return null;
  const list = await tx('readonly', (s) => reqP(s.index('photoKey').getAll(key)));
  return list[0] || null;
}

export async function bulkPut(records) {
  return tx('readwrite', async (s) => {
    for (const r of records) s.put({ ...r, id: r.id || newId() });
    return records.length;
  });
}

/** 请求持久化存储，降低被浏览器自动清理的风险 */
export async function requestPersist() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {}
  return false;
}
