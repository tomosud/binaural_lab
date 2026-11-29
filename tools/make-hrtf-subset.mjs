// SOFA (SimpleFreeFieldHRIR) の方向を間引いた軽量版を作る。
// 同梱用の既定 HRTF（SADIE II D1 / KU100）の生成に使う。
//
// usage: node tools/make-hrtf-subset.mjs <in.sofa> <out.sofa> [targetPoints=2500]
//
// - 球面上にほぼ等間隔（フィボナッチ格子）に target 点を置き、それぞれに最も近い測定点を採用（重複は除く）
// - IR は float32 で保存し、gzip 圧縮する
// - 元ファイルのグローバル属性（License, Title など）は引き継ぎ、History と Comment に間引いたことを追記する
import h5wasm from '../vendor/h5wasm/node/hdf5_hl.js';

const [, , inPath, outPath, targetArg] = process.argv;
if (!inPath || !outPath) {
  console.error('usage: node tools/make-hrtf-subset.mjs <in.sofa> <out.sofa> [targetPoints]');
  process.exit(1);
}
const target = Number(targetArg) || 2500;

await h5wasm.ready;
const f = new h5wasm.File(inPath, 'r');
const conv = f.attrs.SOFAConventions?.value;
if (conv !== 'SimpleFreeFieldHRIR') throw new Error(`SimpleFreeFieldHRIR ではありません: ${conv}`);

const spDs = f.get('SourcePosition');
const sp = spDs.value;
const spType = spDs.attrs.Type?.value ?? 'spherical';
if (spType !== 'spherical') throw new Error('このツールは spherical の SourcePosition のみ対応');
const irDs = f.get('Data.IR');
const [M, R, N] = irDs.shape;
const ir = irDs.value;
const fs = f.get('Data.SamplingRate').value[0];

const dirs = new Float64Array(M * 3);
for (let m = 0; m < M; m++) {
  const az = (sp[3 * m] * Math.PI) / 180;
  const el = (sp[3 * m + 1] * Math.PI) / 180;
  dirs[3 * m] = Math.cos(el) * Math.cos(az);
  dirs[3 * m + 1] = Math.cos(el) * Math.sin(az);
  dirs[3 * m + 2] = Math.sin(el);
}

// フィボナッチ格子 → 最近傍の測定点
const picked = new Set();
const golden = Math.PI * (3 - Math.sqrt(5));
for (let i = 0; i < target; i++) {
  const z = 1 - (2 * (i + 0.5)) / target;
  const rr = Math.sqrt(1 - z * z);
  const phi = golden * i;
  const x = rr * Math.cos(phi);
  const y = rr * Math.sin(phi);
  let best = -1;
  let bestDot = -2;
  for (let m = 0; m < M; m++) {
    const d = x * dirs[3 * m] + y * dirs[3 * m + 1] + z * dirs[3 * m + 2];
    if (d > bestDot) {
      bestDot = d;
      best = m;
    }
  }
  picked.add(best);
}
const idx = [...picked].sort((a, b) => a - b);
const K = idx.length;

const outIR = new Float32Array(K * R * N);
const outSP = new Float64Array(K * 3);
for (let k = 0; k < K; k++) {
  const m = idx[k];
  outIR.set(ir.subarray(m * R * N, (m + 1) * R * N), k * R * N);
  outSP.set(sp.subarray(3 * m, 3 * m + 3), 3 * k);
}

const out = new h5wasm.File(outPath, 'w');
const skip = new Set(['NCProperties', '_NCProperties']);
for (const [name, attr] of Object.entries(f.attrs)) {
  if (skip.has(name)) continue;
  let v = attr.value;
  if (name === 'History') v = `${v ?? ''}\nThinned to ${K} of ${M} directions, IR stored as float32 (binaural_lab tools/make-hrtf-subset.mjs, ${new Date().toISOString().slice(0, 10)}).`.trim();
  if (name === 'Comment') v = `${v ?? ''} [binaural_lab subset: ${K} of ${M} directions]`;
  if (typeof v === 'string') out.create_attribute(name, v);
}

const copyDs = (name, data, shape, dtype, extraAttrs = {}) => {
  const ds = out.create_dataset({ name, data, shape, dtype });
  const src = f.get(name);
  if (src) {
    for (const [an, av] of Object.entries(src.attrs)) {
      if (typeof av.value === 'string') ds.create_attribute(an, av.value);
    }
  }
  for (const [an, av] of Object.entries(extraAttrs)) {
    if (!(an in ds.attrs)) ds.create_attribute(an, av);
  }
  return ds;
};

copyDs('ListenerPosition', f.get('ListenerPosition').value, f.get('ListenerPosition').shape, '<d');
copyDs('ReceiverPosition', f.get('ReceiverPosition').value, f.get('ReceiverPosition').shape, '<d');
copyDs('EmitterPosition', f.get('EmitterPosition').value, f.get('EmitterPosition').shape, '<d');
copyDs('ListenerUp', f.get('ListenerUp').value, f.get('ListenerUp').shape, '<d');
copyDs('ListenerView', f.get('ListenerView').value, f.get('ListenerView').shape, '<d');
copyDs('SourcePosition', outSP, [K, 3], '<d');
const irOut = out.create_dataset({
  name: 'Data.IR',
  data: outIR,
  shape: [K, R, N],
  dtype: '<f',
  chunks: [Math.min(K, 64), R, N],
  compression: 'gzip',
  compression_opts: 6,
});
void irOut;
copyDs('Data.SamplingRate', new Float64Array([fs]), [1], '<d', { Units: 'hertz' });
copyDs('Data.Delay', f.get('Data.Delay').value, f.get('Data.Delay').shape, '<d');
out.flush();
out.close();
f.close();
console.log(`wrote ${outPath}: ${K} directions (from ${M}), R=${R}, N=${N}, fs=${fs}`);
