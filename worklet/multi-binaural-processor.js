// binaural_lab — 複数音源のバイノーラル・レンダラー（AudioWorklet）
//
// 入力: モノラル × count 本（音源ごとに 1 入力） / 出力: ステレオ 2ch
// 1 音源版（binaural-processor.js）と同じ考え方で、音源が増えても軽く済むように共有できるものは共有する。
//
//   直接音   : 音源ごと。伝搬遅延 + 分数遅延 ITD（16 タップ窓付き sinc）→ 最小位相 HRIR（3 点補間、切替はクロスフェード）
//              → 距離減衰 / 近距離 ILD（耳ごとの距離と視差）/ 空気吸収。1 音源版と同じ計算
//   初期反射 : 音源ごとにシューボックス部屋の 1 次鏡像 6 本（遅延・壁の吸収・距離減衰）を計算し、
//              頭部に固定した 6 方向（前後左右上下）の仮想スピーカーへ振り分ける（VBAP、八面体）。
//              仮想スピーカーの HRIR（短縮版 + ITD）は全音源で共有するので、音源 1 つあたりの反射の負荷は小さい
//   後期残響 : 全音源の和を 1 つの FDN へ（1 音源版と同じ FDN）。送りは距離によらず一定 → 遠いほど DRR が下がる
//   無音の音源: 入力が無音になって経路の尾が消えたら計算を止める（その間の出力は厳密に 0 なので結果は変わらない）
//
// 座標系（世界・頭部とも）: x = 前, y = 左, z = 上（メートル）。頭部の向き: yaw（左向きが正）、pitch（上向きが正）、roll。

const C_SOUND = 343;
const BLOCK = 128;
const RING_BITS = 15; // 32768 サンプル（48 kHz で約 0.68 s ≒ 経路長 230 m まで）
const RING = 1 << RING_BITS;
const RMASK = RING - 1;
const MAX_DELAY = RING - 4 * BLOCK; // 読み出し遅延の上限（サンプル）
const HEAD_RADIUS = 0.0875;
const SILENT = 1e-7; // これ未満の入力は無音とみなす（-140 dB）

// 分数遅延: 16 タップの窓付き sinc（256 位相の表）。1 音源版と同じ
const FD_TAPS = 16;
const FD_PHASES = 256;
const D0 = FD_TAPS / 2 + 1;
const FD_TABLE = (() => {
  const tbl = new Float32Array((FD_PHASES + 1) * FD_TAPS);
  const fc = 0.92;
  const half = FD_TAPS / 2;
  for (let p = 0; p <= FD_PHASES; p++) {
    const t = p / FD_PHASES;
    let sum = 0;
    for (let k = 0; k < FD_TAPS; k++) {
      const u = k - (half - 1) - t;
      const s = u === 0 ? 1 : Math.sin(Math.PI * fc * u) / (Math.PI * fc * u);
      const z = (u + half) / (2 * half);
      const w = z <= 0 || z >= 1 ? 0 : 0.42 - 0.5 * Math.cos(2 * Math.PI * z) + 0.08 * Math.cos(4 * Math.PI * z);
      tbl[p * FD_TAPS + k] = s * w;
      sum += s * w;
    }
    for (let k = 0; k < FD_TAPS; k++) tbl[p * FD_TAPS + k] /= sum;
  }
  return tbl;
})();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function readFrac(ring, pos) {
  const i = Math.floor(pos);
  const p = Math.round((pos - i) * FD_PHASES);
  const base = p * FD_TAPS;
  const start = i - (FD_TAPS / 2 - 1);
  let s = 0;
  for (let k = 0; k < FD_TAPS; k++) s += FD_TABLE[base + k] * ring[(start + k) & RMASK];
  return s;
}

// 反射用の軽い分数遅延（4 点 Lagrange）
function readLagrange(ring, pos) {
  const i = Math.floor(pos);
  const f = pos - i;
  const xm1 = ring[(i - 1) & RMASK];
  const x0 = ring[i & RMASK];
  const x1 = ring[(i + 1) & RMASK];
  const x2 = ring[(i + 2) & RMASK];
  const c0 = (-f * (f - 1) * (f - 2)) / 6;
  const c1 = ((f + 1) * (f - 1) * (f - 2)) / 2;
  const c2 = (-(f + 1) * f * (f - 2)) / 2;
  const c3 = ((f + 1) * f * (f - 1)) / 6;
  return c0 * xm1 + c1 * x0 + c2 * x1 + c3 * x2;
}

// 1 本の耳への経路（1 音源版と同じ）: 遅延読み出し → ローパス → ゲイン → FIR
class EarPath {
  constructor(taps) {
    this.taps = taps;
    this.x = new Float32Array(taps - 1 + BLOCK);
    this.hCur = new Float32Array(taps);
    this.hNew = new Float32Array(taps);
    this.changed = false;
    this.delay = -1;
    this.gain = 0;
    this.lpState = 0;
  }
  clear() {
    this.x.fill(0);
    this.changed = false;
    this.delay = -1;
    this.gain = 0;
    this.lpState = 0;
  }
}

// 仮想スピーカー（頭部固定）: 前, 後, 左, 右, 上, 下
const SPK_DIRS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const NSPK = SPK_DIRS.length;

function panOcta(ux, uy, uz, dst) {
  // 八面体 VBAP: 各成分の正負で 3 つのスピーカーに振る。|u| = 1 なので二乗和は 1（パワー一定）
  dst[0] = ux > 0 ? ux : 0;
  dst[1] = ux < 0 ? -ux : 0;
  dst[2] = uy > 0 ? uy : 0;
  dst[3] = uy < 0 ? -uy : 0;
  dst[4] = uz > 0 ? uz : 0;
  dst[5] = uz < 0 ? -uz : 0;
}

class Source {
  constructor(N) {
    this.ring = new Float32Array(RING);
    this.pos = { x: 1, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 }; // m/s。動く音源はここで位置を進める（ブロックごと）→ 伝搬遅延が滑らかに変わり、ドップラーが自然に出る
    this.gain = 1;
    this.direct = { L: new EarPath(N), R: new EarPath(N), key: '' };
    this.refl = [];
    for (let i = 0; i < 6; i++) {
      this.refl.push({ delay: -1, gain: 0, lp: 0, lpA: 0, pan: new Float32Array(NSPK), panNew: new Float32Array(NSPK) });
    }
    this.quiet = RING; // 無音が続いたサンプル数（最初は無音扱い）
    this.active = false;
    this.tail = 0; // 尾が消えるまでのサンプル数（経路の最大遅延 + フィルタ長）
    this.peak = 0;
  }
  resetPaths() {
    this.direct.L.clear();
    this.direct.R.clear();
    this.direct.key = '';
    for (const r of this.refl) {
      r.delay = -1;
      r.gain = 0;
      r.lp = 0;
      r.pan.fill(0);
    }
  }
}

// 10〜80 ms の拡散した初期反射（両耳で独立な velvet noise。binaural-processor.js と multi-binaural-processor.js で同じもの）
// 1 次反射と FDN の立ち上がりの間を埋め、正面の音にも両耳差を足す（正面の音は直接音にも左右対称な部屋の
// 1 次反射にも両耳差がほとんどなく、頭の中に崩れやすい）。250 Hz 以下は両耳で共通にする（FDN と同じ扱い）。
// 送り（全音源の和、距離によらない）に掛ける。レベルは後期残響の level に対する dB（diffuseDb）。
const DE_START = 0.010;
const DE_END = 0.080;
const DE_DENSITY = 1500; // 1 秒あたりのインパルス数
const DE_TAU = 0.035; // 減衰の時定数（秒）

class DiffuseEarly {
  constructor(fs) {
    let seed = 12345;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const cell = fs / DE_DENSITY;
    const n0 = Math.round(DE_START * fs);
    const n1 = Math.round(DE_END * fs);
    this.ears = [0, 1].map(() => {
      const d = [];
      const a = [];
      for (let c = n0; c < n1; c += cell) {
        const pos = Math.floor(c + rand() * cell);
        if (pos >= n1) break;
        const t = pos / fs - DE_START;
        d.push(pos);
        a.push((rand() < 0.5 ? -1 : 1) * Math.exp(-t / DE_TAU) * (0.6 + 0.4 * rand()));
      }
      // 各耳のエネルギーを 1 に
      let e = 0;
      for (const v of a) e += v * v;
      const k = 1 / Math.sqrt(e);
      return { d: Int32Array.from(d), a: Float32Array.from(a, (v) => v * k) };
    });
    this.maxDelay = n1;
    this.gain = 0;
    this.quiet = 1e9;
    this.sHp = 0;
    this.sHpA = Math.exp((-2 * Math.PI * 250) / fs);
    this.lpA = Math.exp((-2 * Math.PI * 6000) / fs); // 壁の吸収相当
    this.lpL = 0;
    this.lpR = 0;
  }

  // ring: 送りのリング、w0: このブロックの先頭の書き込み位置
  render(ring, mask, w0, outL, outR, target) {
    let anyIn = false;
    for (let n = 0; n < outL.length; n++) {
      if (ring[(w0 + n) & mask] !== 0) {
        anyIn = true;
        break;
      }
    }
    this.quiet = anyIn ? 0 : this.quiet + outL.length;
    if (this.quiet > this.maxDelay + outL.length && this.gain === target) return;
    const [EL, ER] = this.ears;
    const nL = EL.d.length, nR = ER.d.length;
    const B = outL.length;
    for (let n = 0; n < B; n++) {
      const g = this.gain + (target - this.gain) * ((n + 1) / B);
      const base = w0 + n;
      let l = 0, r = 0;
      for (let k = 0; k < nL; k++) l += EL.a[k] * ring[(base - EL.d[k]) & mask];
      for (let k = 0; k < nR; k++) r += ER.a[k] * ring[(base - ER.d[k]) & mask];
      l *= g;
      r *= g;
      this.lpL = (1 - this.lpA) * l + this.lpA * this.lpL;
      this.lpR = (1 - this.lpA) * r + this.lpA * this.lpR;
      const M = 0.5 * (this.lpL + this.lpR);
      const S = 0.5 * (this.lpL - this.lpR);
      this.sHp = (1 - this.sHpA) * S + this.sHpA * this.sHp;
      const sHi = S - this.sHp;
      outL[n] += M + sHi;
      outR[n] += M - sHi;
    }
    this.gain = target;
  }

  reset() {
    this.gain = 0;
    this.lpL = this.lpR = this.sHp = 0;
  }
}

class MultiBinauralProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const po = (options && options.processorOptions) || {};
    this.count = po.count || (options && options.numberOfInputs) || 1;
    this.w = 0;
    this.hrtf = null;
    this.sources = [];
    this.sendRing = new Float32Array(RING); // 残響への送り（全音源の和）
    this.p = {
      head: { yaw: 0, pitch: 0, roll: 0 },
      on: { direct: true, refl: true, reverb: true, diffuse: true, distAtt: true, nearField: true, air: true },
      room: { W: 10, D: 9, H: 3.2, lx: 5, ly: 3.7, lz: 1.2, rt60: 0.5, wallRefl: 0.8, wallLp: 7000 },
      reverbTrimDb: 0,
      reflTrimDb: 0,
      diffuseDb: 0, // 拡散初期反射（10〜80 ms）のレベル。後期残響に対する dB
      frontElevCorr: 0,
    };
    this.spkBus = [];
    for (let k = 0; k < NSPK; k++) this.spkBus.push(new Float32Array(BLOCK));
    this.spkEars = null;
    this.reflWork = new Float32Array(BLOCK);
    this.loadAcc = 0;
    this.loadBlocks = 0;
    this.activeAcc = 0;
    this.levelBlocks = 0;
    this.diffuse = new DiffuseEarly(sampleRate);
    this.port.onmessage = (e) => this.onMessage(e.data);
    // HRTF を先に（音源はそこで作られるので、params の sources がその後で効くように）
    if (po.hrtf) this.setHrtf(po.hrtf);
    if (po.params) this.onMessage({ type: 'params', ...po.params });
  }

  onMessage(msg) {
    if (msg.type === 'hrtf') {
      this.setHrtf(msg.data);
    } else if (msg.type === 'params') {
      const p = this.p;
      if (msg.head) Object.assign(p.head, msg.head);
      if (msg.on) Object.assign(p.on, msg.on);
      if (msg.room) {
        Object.assign(p.room, msg.room);
        this.rebuildReverb();
      }
      if (msg.reverbTrimDb !== undefined) p.reverbTrimDb = msg.reverbTrimDb;
      if (msg.reflTrimDb !== undefined) p.reflTrimDb = msg.reflTrimDb;
      if (msg.diffuseDb !== undefined) p.diffuseDb = msg.diffuseDb;
      if (msg.frontElevCorr !== undefined && msg.frontElevCorr !== p.frontElevCorr) {
        p.frontElevCorr = msg.frontElevCorr;
        for (const s of this.sources) s.direct.key = s.direct.key && 'stale';
        this.buildSpeakers();
      }
      if (msg.sources) {
        // [{ i, x, y, z, gain, vx, vy, vz }]（速度は省略すると今のまま）
        for (const u of msg.sources) {
          const s = this.sources[u.i];
          if (!s) continue;
          if (u.x !== undefined) s.pos.x = u.x;
          if (u.y !== undefined) s.pos.y = u.y;
          if (u.z !== undefined) s.pos.z = u.z;
          if (u.vx !== undefined) s.vel.x = u.vx;
          if (u.vy !== undefined) s.vel.y = u.vy;
          if (u.vz !== undefined) s.vel.z = u.vz;
          if (u.gain !== undefined) s.gain = u.gain;
        }
      }
    } else if (msg.type === 'reset') {
      this.diffuse.reset();
      for (const s of this.sources) {
        s.ring.fill(0);
        s.resetPaths();
        s.quiet = RING;
        s.active = false;
      }
      this.sendRing.fill(0);
      if (this.fdn) for (const l of this.fdn.lines) l.buf.fill(0);
      if (this.spkEars) for (const e of this.spkEars) e.x.fill(0);
    }
  }

  setHrtf(d) {
    this.hrtf = d;
    const old = this.sources;
    this.sources = [];
    for (let i = 0; i < this.count; i++) {
      const s = new Source(d.N);
      if (old[i]) {
        s.pos = old[i].pos;
        s.vel = old[i].vel;
        s.gain = old[i].gain;
        s.ring = old[i].ring;
      }
      this.sources.push(s);
    }
    this.buildSpeakers();
    this.rebuildReverb();
  }

  // ---- HRTF 参照（1 音源版と同じ）----
  lookup(x, y, z) {
    const g = this.hrtf.grid;
    let az = (Math.atan2(y, x) * 180) / Math.PI;
    if (az < 0) az += 360;
    let el = (Math.asin(clamp(z, -1, 1)) * 180) / Math.PI;
    const corr = this.p.frontElevCorr;
    if (corr) {
      const cosAz = x / Math.max(1e-9, Math.hypot(x, y));
      if (cosAz > 0) el = clamp(el + corr * cosAz, -90, 90);
    }
    const ia = Math.round(az / g.azStep) % g.nAz;
    const ie = clamp(Math.round((el + 90) / g.elStep), 0, g.nEl - 1);
    return (ie * g.nAz + ia) * 3;
  }

  buildFilter(cell, ear, dst) {
    const d = this.hrtf;
    const g = d.grid;
    const taps = d.N;
    const src = ear === 0 ? d.irL : d.irR;
    dst.fill(0);
    let wsum = 0;
    for (let k = 0; k < 3; k++) wsum += g.w[cell + k];
    for (let k = 0; k < 3; k++) {
      const w = g.w[cell + k] / wsum;
      if (w === 0) continue;
      const base = g.idx[cell + k] * taps;
      for (let t = 0; t < taps; t++) dst[taps - 1 - t] += w * src[base + t];
    }
  }

  interpDelay(cell, ear) {
    const d = this.hrtf;
    const g = d.grid;
    const arr = ear === 0 ? d.delayL : d.delayR;
    let s = 0;
    let ws = 0;
    for (let k = 0; k < 3; k++) {
      s += g.w[cell + k] * arr[g.idx[cell + k]];
      ws += g.w[cell + k];
    }
    return s / ws;
  }

  // 仮想スピーカーの FIR: 短縮版 HRIR（最近傍）を ITD ぶん遅らせて置く（逆順に格納）
  buildSpeakers() {
    const d = this.hrtf;
    if (!d) return;
    const specs = SPK_DIRS.map(([x, y, z]) => {
      const cell = this.lookup(x, y, z);
      const idx = d.grid.idx[cell]; // 最近傍
      return { idx, dl: this.interpDelay(cell, 0), dr: this.interpDelay(cell, 1) };
    });
    let dMin = Infinity;
    let dMax = 0;
    for (const s of specs) {
      dMin = Math.min(dMin, s.dl, s.dr);
      dMax = Math.max(dMax, s.dl, s.dr);
    }
    const taps = d.Nr + Math.ceil(dMax - dMin) + 1;
    const prev = this.spkEars;
    this.spkEars = [];
    for (let k = 0; k < NSPK; k++) {
      for (let ear = 0; ear < 2; ear++) {
        const E = { taps, h: new Float32Array(taps), x: new Float32Array(taps - 1 + BLOCK) };
        const off = Math.round((ear === 0 ? specs[k].dl : specs[k].dr) - dMin);
        const src = ear === 0 ? d.irLs : d.irRs;
        const base = specs[k].idx * d.Nr;
        for (let t = 0; t < d.Nr; t++) E.h[taps - 1 - (t + off)] = src[base + t];
        if (prev && prev[k * 2 + ear] && prev[k * 2 + ear].taps === taps) E.x = prev[k * 2 + ear].x;
        this.spkEars.push(E);
      }
    }
    // 反射の遅延から仮想スピーカーの共通遅延を差し引く（直接音との時間関係を保つ）
    this.spkDelayBase = dMin;
  }

  // ---- 後期残響（1 音源版と同じ FDN）----
  rebuildReverb() {
    const r = this.p.room;
    const fs = sampleRate;
    const scale = Math.cbrt((r.W * r.D * r.H) / 288);
    const baseMs = [29.7, 37.1, 41.1, 43.7, 53.1, 59.3, 67.9, 73.3];
    const lines = baseMs.map((ms) => {
      const len = Math.max(64, Math.round(((ms * clamp(scale, 0.5, 3)) / 1000) * fs));
      const g = Math.pow(10, (-3 * len) / (Math.max(0.05, r.rt60) * fs));
      return { len, buf: new Float32Array(len), pos: 0, g, lp: 0 };
    });
    const V = r.W * r.D * r.H;
    const rc = 0.057 * Math.sqrt(V / Math.max(0.05, r.rt60));
    for (const l of lines) l.b = Math.sqrt(Math.max(1e-6, 1 - l.g * l.g));
    const S = 2 * (r.W * r.D + r.W * r.H + r.D * r.H);
    const mfp = (4 * V) / S;
    this.fdn = {
      lines,
      level: 1 / rc,
      predelay: clamp((mfp / C_SOUND) * fs, 64, 0.2 * fs),
      damp: 0.25,
      sHp: 0,
      sHpA: Math.exp((-2 * Math.PI * 250) / fs),
      y: new Float64Array(lines.length),
      gain: this.fdn ? this.fdn.gain : 0,
    };
  }

  process(inputs, outputs) {
    const t0 = Date.now();
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const w0 = this.w;
    const n = this.count;

    // 入力をリングへ（無音の判定と、残響への送りもここで）
    const send = this.sendRing;
    for (let k = 0; k < BLOCK; k++) send[(w0 + k) & RMASK] = 0;
    for (let i = 0; i < n; i++) {
      const s = this.sources[i];
      const inp = inputs[i] && inputs[i][0];
      const ring = s ? s.ring : null;
      let peak = 0;
      if (inp) {
        const g = s ? s.gain : 1;
        for (let k = 0; k < BLOCK; k++) {
          const v = inp[k];
          const a = v < 0 ? -v : v;
          if (a > peak) peak = a;
          if (ring) ring[(w0 + k) & RMASK] = v;
          send[(w0 + k) & RMASK] += v * g;
        }
      } else if (ring) {
        for (let k = 0; k < BLOCK; k++) ring[(w0 + k) & RMASK] = 0;
      }
      if (!s) continue;
      if (!Number.isFinite(peak)) {
        // 異常な入力: この音源を止めて消す
        s.ring.fill(0);
        s.resetPaths();
        s.quiet = RING;
        s.active = false;
        continue;
      }
      if (peak > s.peak) s.peak = peak;
      if (peak >= SILENT) s.quiet = 0;
      else s.quiet = Math.min(RING, s.quiet + BLOCK);
    }
    this.w = w0 + BLOCK;

    outL.fill(0);
    if (outR !== outL) outR.fill(0);
    if (!this.hrtf) return true;

    const p = this.p;
    const fs = sampleRate;

    // 頭部回転: 世界 → 頭部 = R^T（1 音源版と同じ）
    const cy = Math.cos(p.head.yaw), sy = Math.sin(p.head.yaw);
    const cp = Math.cos(-p.head.pitch), spp = Math.sin(-p.head.pitch);
    const cr = Math.cos(p.head.roll), sr = Math.sin(p.head.roll);
    const R00 = cy * cp, R01 = cy * spp * sr - sy * cr, R02 = cy * spp * cr + sy * sr;
    const R10 = sy * cp, R11 = sy * spp * sr + cy * cr, R12 = sy * spp * cr - cy * sr;
    const R20 = -spp, R21 = cp * sr, R22 = cp * cr;
    const toHead = (x, y, z) => [
      R00 * x + R10 * y + R20 * z,
      R01 * x + R11 * y + R21 * z,
      R02 * x + R12 * y + R22 * z,
    ];

    for (let k = 0; k < NSPK; k++) this.spkBus[k].fill(0);
    let active = 0;

    const dtBlock = BLOCK / fs;
    for (let i = 0; i < n; i++) {
      const s = this.sources[i];
      if (s.vel.x || s.vel.y || s.vel.z) {
        s.pos.x += s.vel.x * dtBlock;
        s.pos.y += s.vel.y * dtBlock;
        s.pos.z += s.vel.z * dtBlock;
      }
      if (s.quiet >= s.tail && s.tail > 0) {
        // 無音で、経路の尾も消えた: 計算しない（出力は 0）
        if (s.active) {
          s.active = false;
          s.resetPaths();
        }
        continue;
      }
      s.active = true;
      active++;
      if (s.vel.x || s.vel.y || s.vel.z) {
        // 動く音源: いま耳に届く音は、伝搬時間 τ だけ前の位置で出た音（τ = |p − vτ| / c を解く）。
        // その位置で計算すると、音源が動くときのドップラー f0 / (1 − v_r / c) と方向の遅れが正しくなる
        const p0 = s.pos, v = s.vel;
        const pv = p0.x * v.x + p0.y * v.y + p0.z * v.z;
        const pp = p0.x * p0.x + p0.y * p0.y + p0.z * p0.z;
        const vv = v.x * v.x + v.y * v.y + v.z * v.z;
        const c2 = C_SOUND * C_SOUND;
        const tau = vv < c2 ? (-pv + Math.sqrt(pv * pv + (c2 - vv) * pp)) / (c2 - vv) : Math.sqrt(pp) / C_SOUND;
        s.pos = { x: p0.x - v.x * tau, y: p0.y - v.y * tau, z: p0.z - v.z * tau };
        this.renderSource(s, toHead, outL, outR, fs);
        s.pos = p0;
      } else {
        this.renderSource(s, toHead, outL, outR, fs);
      }
    }
    this.activeAcc += active;

    // 仮想スピーカー → 両耳
    if (this.spkEars) {
      for (let k = 0; k < NSPK; k++) {
        const bus = this.spkBus[k];
        this.convolveShared(this.spkEars[k * 2], bus, outL);
        this.convolveShared(this.spkEars[k * 2 + 1], bus, outR);
      }
    }

    // 後期残響
    if (this.fdn) this.renderReverb(outL, outR, p.on.reverb);
    if (this.fdn) {
      const on = p.on.refl && p.on.diffuse;
      const tgt = on ? this.fdn.level * Math.pow(10, (p.diffuseDb + p.reverbTrimDb) / 20) : 0;
      this.diffuse.render(this.sendRing, RMASK, this.w - BLOCK, outL, outR, tgt);
    }

    // 処理負荷（Date.now の分解能は 1 ms なので長時間平均）と、音源ごとのピーク
    this.loadAcc += Date.now() - t0;
    this.loadBlocks++;
    if (this.loadBlocks >= 375) {
      const budgetMs = (this.loadBlocks * BLOCK * 1000) / fs;
      this.port.postMessage({
        type: 'stats',
        load: this.loadAcc / budgetMs,
        activeAvg: this.activeAcc / this.loadBlocks,
      });
      this.loadAcc = 0;
      this.loadBlocks = 0;
      this.activeAcc = 0;
    }
    this.levelBlocks++;
    if (this.levelBlocks >= 8) {
      // 約 21 ms ごと（可視化用）
      const peaks = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        peaks[i] = this.sources[i].peak;
        this.sources[i].peak = 0;
      }
      this.port.postMessage({ type: 'levels', peaks }, [peaks.buffer]);
      this.levelBlocks = 0;
    }
    return true;
  }

  renderSource(s, toHead, outL, outR, fs) {
    const p = this.p;
    const room = p.room;
    const d = this.hrtf;
    let sx = s.pos.x, syy = s.pos.y, sz = s.pos.z;
    let maxDelay = 0;

    // ---- 直接音（1 音源版と同じ計算）----
    {
      const [hx, hy, hz] = toHead(sx, syy, sz);
      const r = Math.max(0.05, Math.hypot(hx, hy, hz));
      const ux = hx / r, uy = hy / r, uz = hz / r;
      let g = s.gain;
      if (p.on.distAtt) g *= 1 / Math.max(r, 0.1);
      if (!p.on.direct) g = 0;

      const cellC = this.lookup(ux, uy, uz);
      let cellL = cellC, cellR = cellC;
      let gL = g, gR = g;
      if (p.on.nearField && r < d.measDist) {
        const R0 = d.measDist;
        const ear = (side) => {
          const ey = side * HEAD_RADIUS;
          const pathLen = (rx, ry, rz) => {
            const rr = Math.hypot(rx, ry, rz);
            const cosT = (ry * side) / rr;
            const theta = Math.acos(clamp(cosT, -1, 1));
            const lim = Math.acos(clamp(HEAD_RADIUS / rr, -1, 1));
            if (theta <= lim) return Math.hypot(rx, ry - ey, rz);
            return Math.sqrt(Math.max(0, rr * rr - HEAD_RADIUS * HEAD_RADIUS)) + HEAD_RADIUS * (theta - lim);
          };
          const dNear = pathLen(hx, hy, hz);
          const dRef = pathLen(ux * R0, uy * R0, uz * R0);
          const corr = (dRef / R0) / (dNear / r);
          const vx = hx, vy = hy - ey, vz = hz;
          const vl = Math.hypot(vx, vy, vz);
          const dx = vx / vl, dy = vy / vl, dz = vz / vl;
          const b = ey * dy;
          const c = ey * ey - R0 * R0;
          const t = -b + Math.sqrt(b * b - c);
          const px = dx * t, py = ey + dy * t, pz = dz * t;
          const pl = Math.hypot(px, py, pz);
          return { corr, cell: this.lookup(px / pl, py / pl, pz / pl) };
        };
        const eL = ear(1);
        const eR = ear(-1);
        gL *= eL.corr;
        gR *= eR.corr;
        cellL = eL.cell;
        cellR = eR.cell;
      }
      const prop = (r / C_SOUND) * fs;
      const dl = Math.min(MAX_DELAY, D0 + prop + this.interpDelay(cellC, 0));
      const dr = Math.min(MAX_DELAY, D0 + prop + this.interpDelay(cellC, 1));
      maxDelay = Math.max(maxDelay, dl, dr);
      let fc = 0.45 * fs;
      if (p.on.air) {
        const e = Math.pow(10, 0.01 * r) - 1;
        if (e > 1e-6) fc = Math.min(fc, 8000 / Math.sqrt(e));
      }
      const lpA = fc >= 0.45 * fs ? 0 : Math.exp((-2 * Math.PI * fc) / fs);
      const key = `${cellL}|${cellR}`;
      const P = s.direct;
      if (key !== P.key) {
        if (P.key === '') {
          this.buildFilter(cellL, 0, P.L.hCur);
          this.buildFilter(cellR, 1, P.R.hCur);
        } else {
          this.buildFilter(cellL, 0, P.L.hNew);
          this.buildFilter(cellR, 1, P.R.hNew);
          P.L.changed = true;
          P.R.changed = true;
        }
        P.key = key;
      }
      this.renderEar(s.ring, P.L, dl, gL, lpA, outL);
      this.renderEar(s.ring, P.R, dr, gR, lpA, outR);
    }

    // ---- 初期反射 → 仮想スピーカー ----
    const reflOn = p.on.refl;
    const x0 = -room.lx, x1 = room.W - room.lx;
    const y0 = -room.ly, y1 = room.D - room.ly;
    const z0 = -room.lz, z1 = room.H - room.lz;
    const m = 0.05;
    sx = clamp(sx, x0 + m, x1 - m);
    syy = clamp(syy, y0 + m, y1 - m);
    sz = clamp(sz, z0 + m, z1 - m);
    const gr = room.wallRefl * Math.pow(10, p.reflTrimDb / 20) * s.gain;
    const images = [
      [2 * x0 - sx, syy, sz],
      [2 * x1 - sx, syy, sz],
      [sx, 2 * y0 - syy, sz],
      [sx, 2 * y1 - syy, sz],
      [sx, syy, 2 * z0 - sz],
      [sx, syy, 2 * z1 - sz],
    ];
    const w0 = this.w - BLOCK;
    const ring = s.ring;
    const work = this.reflWork;
    for (let j = 0; j < 6; j++) {
      const R = s.refl[j];
      const v = images[j];
      const [hx, hy, hz] = toHead(v[0], v[1], v[2]);
      const r = Math.max(0.05, Math.hypot(hx, hy, hz));
      let g = reflOn ? gr : 0;
      if (p.on.distAtt) g *= 1 / Math.max(r, 0.1);
      // 仮想スピーカーの HRIR に含まれる ITD の分は差し引く（直接音と同じ時間基準）
      const dTarget = Math.min(MAX_DELAY, D0 + (r / C_SOUND) * fs + (this.spkDelayBase || 0));
      maxDelay = Math.max(maxDelay, dTarget);
      let fc = room.wallLp > 0 ? Math.min(0.45 * fs, room.wallLp) : 0.45 * fs;
      if (p.on.air) {
        const e = Math.pow(10, 0.01 * r) - 1;
        if (e > 1e-6) fc = Math.min(fc, 8000 / Math.sqrt(e));
      }
      const lpA = fc >= 0.45 * fs ? 0 : Math.exp((-2 * Math.PI * fc) / fs);
      panOcta(hx / r, hy / r, hz / r, R.panNew);

      if (g === 0 && R.gain === 0) {
        R.delay = dTarget;
        R.lp = 0;
        R.pan.set(R.panNew);
        continue;
      }
      const first = R.delay < 0;
      const dStart = first ? dTarget : R.delay;
      const gStart = first ? g : R.gain;
      if (first) R.pan.set(R.panNew);
      let lp = R.lp;
      for (let k = 0; k < BLOCK; k++) {
        const a = (k + 1) / BLOCK;
        const dly = dStart + (dTarget - dStart) * a;
        let x = readLagrange(ring, w0 + k - dly);
        if (lpA > 0) {
          lp = (1 - lpA) * x + lpA * lp;
          x = lp;
        } else lp = x;
        work[k] = x * (gStart + (g - gStart) * a);
      }
      R.lp = lp;
      R.delay = dTarget;
      R.gain = g;
      // 振り分け（ブロック内でパン係数を補間）
      for (let q = 0; q < NSPK; q++) {
        const p0 = R.pan[q];
        const p1 = R.panNew[q];
        if (p0 === 0 && p1 === 0) continue;
        const bus = this.spkBus[q];
        const dp = (p1 - p0) / BLOCK;
        for (let k = 0; k < BLOCK; k++) bus[k] += work[k] * (p0 + dp * (k + 1));
      }
      R.pan.set(R.panNew);
    }

    // 尾が消えるまで: 最大遅延 + 直接音の FIR 長 + 仮想スピーカーの FIR 長 + 余裕 1 ブロック
    const spkTaps = this.spkEars ? this.spkEars[0].taps : 0;
    s.tail = Math.ceil(maxDelay) + d.N + spkTaps + BLOCK;
  }

  renderEar(ring, E, delayTarget, gainTarget, lpA, out) {
    const taps = E.taps;
    const x = E.x;
    x.copyWithin(0, BLOCK, BLOCK + taps - 1);
    const off = taps - 1;
    if (gainTarget === 0 && E.gain === 0) {
      for (let n = 0; n < BLOCK; n++) x[off + n] = 0;
      E.delay = delayTarget;
      E.lpState = 0;
    } else {
      const first = E.delay < 0;
      const dStart = first ? delayTarget : E.delay;
      const dEnd = delayTarget;
      const gStart = first ? gainTarget : E.gain;
      const gEnd = gainTarget;
      const w0 = this.w - BLOCK;
      let lp = E.lpState;
      for (let n = 0; n < BLOCK; n++) {
        const a = (n + 1) / BLOCK;
        const dly = dStart + (dEnd - dStart) * a;
        let v = readFrac(ring, w0 + n - dly);
        if (lpA > 0) {
          lp = (1 - lpA) * v + lpA * lp;
          v = lp;
        } else lp = v;
        x[off + n] = v * (gStart + (gEnd - gStart) * a);
      }
      E.lpState = lp;
      E.delay = dEnd;
      E.gain = gEnd;
    }
    const h = E.hCur;
    if (E.changed) {
      const hn = E.hNew;
      for (let n = 0; n < BLOCK; n++) {
        let s0 = 0;
        let s1 = 0;
        for (let k = 0; k < taps; k++) {
          const xv = x[n + k];
          s0 += h[k] * xv;
          s1 += hn[k] * xv;
        }
        const a = (n + 1) / BLOCK;
        out[n] += s0 + (s1 - s0) * a;
      }
      E.hCur = hn;
      E.hNew = h;
      E.changed = false;
    } else {
      for (let n = 0; n < BLOCK; n++) {
        let s = 0;
        for (let k = 0; k < taps; k++) s += h[k] * x[n + k];
        out[n] += s;
      }
    }
  }

  // 仮想スピーカー用（固定 FIR）
  convolveShared(E, input, out) {
    const taps = E.taps;
    const x = E.x;
    x.copyWithin(0, BLOCK, BLOCK + taps - 1);
    const off = taps - 1;
    let any = false;
    for (let n = 0; n < BLOCK; n++) {
      const v = input[n];
      x[off + n] = v;
      if (v !== 0) any = true;
    }
    // 入力が FIR 長より長く 0 なら、履歴もすべて 0 で出力も 0（省略しても結果は同じ）
    E.zeroRun = any ? 0 : (E.zeroRun || 0) + BLOCK;
    if (E.zeroRun > taps + BLOCK) return;
    const h = E.h;
    for (let n = 0; n < BLOCK; n++) {
      let s = 0;
      for (let k = 0; k < taps; k++) s += h[k] * x[n + k];
      out[n] += s;
    }
  }

  renderReverb(outL, outR, enabled) {
    const F = this.fdn;
    const target = enabled ? F.level * Math.pow(10, this.p.reverbTrimDb / 20) : 0;
    if (F.gain === undefined) F.gain = 0;
    const w0 = this.w - BLOCK;
    const pd = Math.round(F.predelay);
    // 送りが無音で、残響も消えていれば省略
    let anyIn = false;
    for (let n = 0; n < BLOCK; n++) {
      if (this.sendRing[(w0 + n - pd) & RMASK] !== 0) {
        anyIn = true;
        break;
      }
    }
    // 送りが 2.4 × RT60（-140 dB）以上途切れたら、残響は消えたとみなして状態を 0 にし、計算を省略する
    F.quiet = anyIn ? 0 : (F.quiet || 0) + BLOCK;
    const quietLimit = (2.4 * Math.max(0.05, this.p.room.rt60) + 0.1) * sampleRate;
    if (F.quiet > quietLimit && F.gain === target) {
      if (!F.cleared) {
        for (const l of F.lines) {
          l.buf.fill(0);
          l.lp = 0;
        }
        F.sHp = 0;
        F.cleared = true;
      }
      return;
    }
    F.cleared = false;
    const lines = F.lines;
    const L = lines.length;
    const y = F.y;
    const inv = 1 / Math.sqrt(L);
    for (let n = 0; n < BLOCK; n++) {
      const a = (n + 1) / BLOCK;
      const g = F.gain + (target - F.gain) * a;
      const xin = this.sendRing[(w0 + n - pd) & RMASK] * g;
      for (let i = 0; i < L; i++) {
        const l = lines[i];
        const v = l.buf[l.pos];
        l.lp = (1 - F.damp) * v + F.damp * l.lp;
        y[i] = l.lp;
      }
      let oL = 0;
      let oR = 0;
      for (let i = 0; i < L; i++) {
        oL += y[i];
        oR += i & 1 ? -y[i] : y[i];
      }
      oL *= inv;
      oR *= inv;
      const M = 0.5 * (oL + oR);
      const S = 0.5 * (oL - oR);
      const sLow = (1 - F.sHpA) * S + F.sHpA * F.sHp;
      F.sHp = sLow;
      const sHi = S - sLow;
      outL[n] += M + sHi;
      outR[n] += M - sHi;
      const h = y;
      for (let len = 1; len < L; len <<= 1) {
        for (let i = 0; i < L; i += len << 1) {
          for (let j = i; j < i + len; j++) {
            const u = h[j];
            const v = h[j + len];
            h[j] = u + v;
            h[j + len] = u - v;
          }
        }
      }
      for (let i = 0; i < L; i++) {
        const l = lines[i];
        const inSign = i & 2 ? -1 : 1;
        l.buf[l.pos] = l.g * h[i] * inv + l.b * inSign * xin;
        l.pos = l.pos + 1 === l.len ? 0 : l.pos + 1;
      }
    }
    F.gain = target;
  }
}

registerProcessor('multi-binaural-processor', MultiBinauralProcessor);
