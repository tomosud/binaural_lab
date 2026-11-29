// SOFA（SimpleFreeFieldHRIR）の読み込みと、レンダラー用の前処理
//
// 前処理の内容:
//   1. 音声コンテキストのサンプルレートへリサンプル
//   2. ITD を推定（1.5 kHz 以下の相互相関、放物線補間で分数サンプル）
//   3. HRIR を最小位相化（遅延成分を取り除き、補間しても崩れないようにする）
//   4. 拡散音場の平均エネルギーが 1 になるよう正規化
//   5. 方位 2°・仰角 2° の格子ごとに「近い 3 点とその重み」を事前計算
import h5wasm from '../vendor/h5wasm/esm/hdf5_hl.js';
import { resample, minimumPhase, fadeOut, onePoleLP, xcorrLag } from './dsp-util.js';

let h5ready = null;
let fileCounter = 0;

export async function readSofa(arrayBuffer) {
  if (!h5ready) h5ready = h5wasm.ready;
  const { FS } = await h5ready;
  const name = `/sofa_${++fileCounter}.sofa`;
  FS.writeFile(name, new Uint8Array(arrayBuffer));
  const f = new h5wasm.File(name, 'r');
  try {
    const conv = f.attrs.SOFAConventions?.value;
    if (conv !== 'SimpleFreeFieldHRIR') {
      throw new Error(`対応していない SOFA 規約です: ${conv}（SimpleFreeFieldHRIR のみ対応）`);
    }
    const irDs = f.get('Data.IR');
    const [M, R, N] = irDs.shape;
    if (R !== 2) throw new Error(`受音点が 2 ではありません（R=${R}）`);
    const ir = irDs.value;
    const fs = Number(f.get('Data.SamplingRate').value[0]);
    const spDs = f.get('SourcePosition');
    const sp = spDs.value;
    const spType = String(spDs.attrs.Type?.value ?? 'spherical').toLowerCase();
    const units = String(spDs.attrs.Units?.value ?? 'degree, degree, metre').toLowerCase();
    const delayDs = f.get('Data.Delay');
    const delayVal = delayDs ? delayDs.value : new Float64Array(2);
    const delayShape = delayDs ? delayDs.shape : [1, 2];

    const dirs = new Float32Array(M * 3);
    const dist = new Float32Array(M);
    const rad = units.includes('rad') && !units.includes('degree') ? 1 : Math.PI / 180;
    for (let m = 0; m < M; m++) {
      let x, y, z, r;
      if (spType === 'cartesian') {
        x = sp[3 * m];
        y = sp[3 * m + 1];
        z = sp[3 * m + 2];
        r = Math.hypot(x, y, z);
      } else {
        const az = sp[3 * m] * rad;
        const el = sp[3 * m + 1] * rad;
        r = sp[3 * m + 2];
        x = Math.cos(el) * Math.cos(az);
        y = Math.cos(el) * Math.sin(az);
        z = Math.sin(el);
        r = r || 1;
        x *= r;
        y *= r;
        z *= r;
      }
      dirs[3 * m] = x / r;
      dirs[3 * m + 1] = y / r;
      dirs[3 * m + 2] = z / r;
      dist[m] = r;
    }

    const irL = new Float32Array(M * N);
    const irR = new Float32Array(M * N);
    for (let m = 0; m < M; m++) {
      for (let t = 0; t < N; t++) {
        irL[m * N + t] = ir[(m * 2) * N + t];
        irR[m * N + t] = ir[(m * 2 + 1) * N + t];
      }
    }
    const delayL = new Float32Array(M);
    const delayR = new Float32Array(M);
    for (let m = 0; m < M; m++) {
      const row = delayShape[0] === M ? m : 0;
      delayL[m] = delayVal[row * 2] || 0;
      delayR[m] = delayVal[row * 2 + 1] || 0;
    }
    const attr = (k) => {
      try {
        const v = f.attrs[k]?.value;
        return typeof v === 'string' ? v : '';
      } catch {
        return '';
      }
    };
    return {
      M,
      N,
      fs,
      dirs,
      dist,
      irL,
      irR,
      dataDelayL: delayL,
      dataDelayR: delayR,
      meta: {
        title: attr('Title'),
        database: attr('DatabaseName'),
        listener: attr('ListenerShortName'),
        license: attr('License'),
        comment: attr('Comment'),
      },
    };
  } finally {
    f.close();
    try {
      FS.unlink(name);
    } catch {
      /* noop */
    }
  }
}

const nextFrame = () => new Promise((r) => setTimeout(r, 0));

export async function prepareHrtf(raw, fsOut, { directTaps = 256, reflTaps = 64, onProgress = () => {} } = {}) {
  const { M } = raw;
  const ratio = fsOut / raw.fs;
  const Nres = Math.ceil(raw.N * ratio);
  const N = Math.min(directTaps, Nres);
  const Nr = Math.min(reflTaps, N);

  const irL = new Float32Array(M * N);
  const irR = new Float32Array(M * N);
  const irLs = new Float32Array(M * Nr);
  const irRs = new Float32Array(M * Nr);
  const itd = new Float32Array(M); // 右耳の到達 − 左耳の到達（サンプル、正 = 左にある音源）
  const maxLag = Math.ceil(0.0012 * fsOut);

  for (let m = 0; m < M; m++) {
    const l = resample(raw.irL.subarray(m * raw.N, (m + 1) * raw.N), raw.fs, fsOut);
    const r = resample(raw.irR.subarray(m * raw.N, (m + 1) * raw.N), raw.fs, fsOut);
    // ITD: 1.5 kHz 以下（ITD が知覚的に効く帯域）の相互相関
    const ll = onePoleLP(onePoleLP(l, 1500, fsOut), 1500, fsOut);
    const rl = onePoleLP(onePoleLP(r, 1500, fsOut), 1500, fsOut);
    itd[m] = xcorrLag(ll, rl, maxLag) + (raw.dataDelayR[m] - raw.dataDelayL[m]) * ratio;
    // 最小位相化（フェード前の長い版を作り、直接音用・反射用をそれぞれ切り出してフェード）
    const lm = minimumPhase(l, N, 0);
    const rm = minimumPhase(r, N, 0);
    // 最小位相フィルタ自身の低域の群遅延差（反対側の耳ほど遅れる）を差し引き、
    // 「遅延 + 最小位相」の合計が元の HRIR の低域 ITD と一致するようにする
    const lmLp = onePoleLP(onePoleLP(lm, 1500, fsOut), 1500, fsOut);
    const rmLp = onePoleLP(onePoleLP(rm, 1500, fsOut), 1500, fsOut);
    itd[m] -= xcorrLag(lmLp, rmLp, maxLag);
    irLs.set(fadeOut(lm.slice(0, Nr), 12), m * Nr);
    irRs.set(fadeOut(rm.slice(0, Nr), 12), m * Nr);
    irL.set(fadeOut(lm, 16), m * N);
    irR.set(fadeOut(rm, 16), m * N);
    if (m % 200 === 0) {
      onProgress(`HRIR を前処理中 ${m}/${M}`);
      await nextFrame();
    }
  }

  // 拡散音場の平均エネルギーで正規化（データセット間で音量をそろえる）
  let e = 0;
  for (let i = 0; i < irL.length; i++) e += irL[i] * irL[i] + irR[i] * irR[i];
  const norm = 1 / Math.sqrt(e / (2 * M));
  for (let i = 0; i < irL.length; i++) {
    irL[i] *= norm;
    irR[i] *= norm;
  }
  let es = 0;
  for (let i = 0; i < irLs.length; i++) es += irLs[i] * irLs[i] + irRs[i] * irRs[i];
  const norms = 1 / Math.sqrt(es / (2 * M));
  for (let i = 0; i < irLs.length; i++) {
    irLs[i] *= norms;
    irRs[i] *= norms;
  }

  // ITD → 左右の遅延（平均遅延を一定に保つため対称に配分）
  let maxAbs = 0;
  for (let m = 0; m < M; m++) maxAbs = Math.max(maxAbs, Math.abs(itd[m]));
  const base = maxAbs / 2 + 1;
  const delayL = new Float32Array(M);
  const delayR = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    delayL[m] = base - itd[m] / 2;
    delayR[m] = base + itd[m] / 2;
  }

  onProgress('補間格子を計算中');
  await nextFrame();
  const grid = buildGrid(raw.dirs, M);

  const sortedDist = Array.from(raw.dist).sort((a, b) => a - b);
  const measDist = sortedDist[Math.floor(M / 2)];

  return {
    M,
    N,
    Nr,
    fs: fsOut,
    dirs: raw.dirs,
    irL,
    irR,
    irLs,
    irRs,
    delayL,
    delayR,
    itd,
    grid,
    measDist,
    maxItdUs: (maxAbs / fsOut) * 1e6,
  };
}

// 方位 azStep°・仰角 elStep° の格子点ごとに、最も近い 3 測定点と逆二乗角距離の重み
export function buildGrid(dirs, M, azStep = 2, elStep = 2) {
  const nAz = Math.round(360 / azStep);
  const nEl = Math.round(180 / elStep) + 1;
  const cells = nAz * nEl;
  const idx = new Int32Array(cells * 3);
  const w = new Float32Array(cells * 3);
  for (let ie = 0; ie < nEl; ie++) {
    const el = ((-90 + ie * elStep) * Math.PI) / 180;
    for (let ia = 0; ia < nAz; ia++) {
      const az = (ia * azStep * Math.PI) / 180;
      const x = Math.cos(el) * Math.cos(az);
      const y = Math.cos(el) * Math.sin(az);
      const z = Math.sin(el);
      let b0 = -1, b1 = -1, b2 = -1;
      let d0 = -2, d1 = -2, d2 = -2;
      for (let m = 0; m < M; m++) {
        const d = x * dirs[3 * m] + y * dirs[3 * m + 1] + z * dirs[3 * m + 2];
        if (d > d2) {
          if (d > d1) {
            if (d > d0) {
              b2 = b1; d2 = d1; b1 = b0; d1 = d0; b0 = m; d0 = d;
            } else {
              b2 = b1; d2 = d1; b1 = m; d1 = d;
            }
          } else {
            b2 = m; d2 = d;
          }
        }
      }
      const c = (ie * nAz + ia) * 3;
      const th = [d0, d1, d2].map((d) => Math.acos(Math.min(1, Math.max(-1, d))));
      if (th[0] < 1e-4) {
        idx[c] = b0; idx[c + 1] = b0; idx[c + 2] = b0;
        w[c] = 1; w[c + 1] = 0; w[c + 2] = 0;
      } else {
        const ws = th.map((t) => 1 / (t * t));
        const s = ws[0] + ws[1] + ws[2];
        idx[c] = b0; idx[c + 1] = b1 < 0 ? b0 : b1; idx[c + 2] = b2 < 0 ? b0 : b2;
        w[c] = ws[0] / s; w[c + 1] = ws[1] / s; w[c + 2] = ws[2] / s;
      }
    }
  }
  return { azStep, elStep, nAz, nEl, idx, w };
}
