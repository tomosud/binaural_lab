// 前処理済み HRTF の読み込み（808 ページなど、main.js 以外から使う入口）
// main.js の getHrtf と同じ手順・同じキャッシュキーなので、どちらで前処理しても IndexedDB のキャッシュを共有する。
import { readSofa, prepareHrtf } from './hrtf.js';
import { cacheGet, cachePut, cacheKey } from './hrtf-cache.js';

const memo = new Map();

// url: SOFA ファイルの URL、key: キャッシュ用の名前（manifest の file 名）、fs: 出力サンプルレート
export async function loadPreparedHrtf(url, key, fs, onProgress = () => {}) {
  const mk = `${key}|${fs}`;
  if (memo.has(mk)) return memo.get(mk);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} が見つかりません（${res.status}）`);
  const ab = await res.arrayBuffer();
  const ck = cacheKey(key, ab.byteLength, fs);
  let prepared = await cacheGet(ck);
  if (prepared) {
    prepared.fromCache = true;
  } else {
    const raw = await readSofa(ab);
    prepared = await prepareHrtf(raw, fs, { onProgress });
    prepared.meta = raw.meta;
    prepared.sourceFs = raw.fs;
    await cachePut(ck, prepared);
  }
  memo.set(mk, prepared);
  return prepared;
}

export async function loadManifest(baseUrl) {
  const res = await fetch(new URL('hrtf/manifest.json', baseUrl));
  return res.json();
}
