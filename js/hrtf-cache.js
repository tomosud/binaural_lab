// 前処理済み HRTF を IndexedDB に保存し、2 回目以降の読み込みを速くする
// キーにはファイル名・サイズ・前処理の版を含める（前処理を変えたら PREP_VERSION を上げる）
export const PREP_VERSION = 3;
const DB = 'binaural-lab';
const STORE = 'hrtf';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheGet(key) {
  try {
    const db = await open();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function cachePut(key, value) {
  try {
    const db = await open();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
  } catch {
    /* 保存できなくても動作は続ける */
  }
}

export function cacheKey(name, byteLength, fs) {
  return `${name}|${byteLength}|${fs}|v${PREP_VERSION}`;
}
