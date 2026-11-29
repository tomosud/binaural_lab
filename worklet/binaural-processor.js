// binaural_lab — バイノーラル・レンダラー（AudioWorklet）
//
// 入力: モノラル 1ch / 出力: ステレオ 2ch
// 経路:
//   直接音   : 伝搬遅延 + 分数遅延 ITD → 最小位相 HRIR（3 点補間）→ 距離減衰 / 近距離 ILD（耳ごとの距離と視差）
//   初期反射 : シューボックス部屋の 1 次鏡像 6 本。各経路に遅延・ITD・HRIR（短縮版、最近傍）・壁の吸収
//   後期残響 : 8 本の FDN。左右の出力は直交（低い両耳間相関）、低域だけ M/S で相関を戻す
//   空気吸収 : 経路長に応じた 1 次ローパス（15 m 以上で効く）
//
// 座標系（世界・頭部とも）: x = 前, y = 左, z = 上（メートル）。SOFA の方位角（反時計回り = 左が正）と同じ向き。
// 頭部の向き: yaw（左向きが正）、pitch（上向きが正）、roll。

const C_SOUND = 343;
const BLOCK = 128;
const RING_BITS = 16; // 65536 サンプル（48 kHz で約 1.37 s ≒ 経路長 470 m まで）
const RING = 1 << RING_BITS;
const RMASK = RING - 1;
const HEAD_RADIUS = 0.0875;

// 分数遅延: 16 タップの窓付き sinc（256 位相の表）。3 次補間と違い、遅延の端数で高域の量が変わらない
const FD_TAPS = 16; // x[i-7] .. x[i+8]
const FD_PHASES = 256;
const D0 = FD_TAPS / 2 + 1; // 必要な最小遅延（サンプル）
const FD_TABLE = (() => {
  const tbl = new Float32Array((FD_PHASES + 1) * FD_TAPS);
  const fc = 0.92; // カットオフ = 0.46 fs
  const half = FD_TAPS / 2;
  for (let p = 0; p <= FD_PHASES; p++) {
    const t = p / FD_PHASES;
    let sum = 0;
    for (let k = 0; k < FD_TAPS; k++) {
      const u = k - (half - 1) - t; // タップ位置と読み出し位置の差
      const s = u === 0 ? 1 : Math.sin(Math.PI * fc * u) / (Math.PI * fc * u);
      // Blackman 窓（幅 ±half）
      const z = (u + half) / (2 * half);
      const w = z <= 0 || z >= 1 ? 0 : 0.42 - 0.5 * Math.cos(2 * Math.PI * z) + 0.08 * Math.cos(4 * Math.PI * z);
      tbl[p * FD_TAPS + k] = s * w;
      sum += s * w;
    }
    for (let k = 0; k < FD_TAPS; k++) tbl[p * FD_TAPS + k] /= sum; // 直流ゲイン 1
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

// 1 本の「耳への経路」: 遅延読み出し → ローパス → ゲイン → FIR（フィルタ切替時はブロック内でクロスフェード）
class EarPath {
  constructor(taps) {
    this.taps = taps;
    this.x = new Float32Array(taps - 1 + BLOCK); // 先頭 taps-1 は前ブロックの末尾
    this.hCur = new Float32Array(taps); // 逆順に格納した FIR
    this.hNew = new Float32Array(taps);
    this.changed = false;
    this.delay = -1; // 前ブロック末の遅延（サンプル）
    this.gain = 0;
    this.lpState = 0;
    this.lpA = 0; // y = (1-a) x + a y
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

class BinauralProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.ring = new Float32Array(RING);
    this.w = 0; // 次に書き込むリング位置（絶対カウンタ、マスクして使う）
    this.hrtf = null;
    this.p = {
      src: { x: 1, y: 0, z: 0 },
      head: { yaw: 0, pitch: 0, roll: 0 },
      on: { direct: true, refl: true, reverb: true, diffuse: true, distAtt: true, nearField: true, air: true },
      room: { W: 10, D: 9, H: 3.2, lx: 5, ly: 3.7, lz: 1.2, rt60: 0.5, wallRefl: 0.8, wallLp: 7000 },
      reverbTrimDb: 0,
      reflTrimDb: 0,
      diffuseDb: 0, // 拡散初期反射（10〜80 ms）のレベル。後期残響に対する dB
      frontElevCorr: 0, // 度。負で前方の音像を下げる
    };
    this.pendingAck = [];
    this.loadAcc = 0;
    this.loadBlocks = 0;
    this.diffuse = new DiffuseEarly(sampleRate);
    this.port.onmessage = (e) => this.onMessage(e.data);
    // OfflineAudioContext での自己診断用: 生成時に HRTF と初期パラメータを受け取れる
    const po = options && options.processorOptions;
    if (po && po.params) this.onMessage({ type: 'params', ...po.params });
    if (po && po.hrtf) this.setHrtf(po.hrtf);
  }

  onMessage(msg) {
    if (msg.type === 'hrtf') {
      this.setHrtf(msg.data);
    } else if (msg.type === 'params') {
      const p = this.p;
      if (msg.src) Object.assign(p.src, msg.src);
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
        for (const pth of this.paths || []) pth.key = pth.key && 'stale'; // フィルタを作り直させる
      }
      if (msg.ackId !== undefined) this.pendingAck.push(msg.ackId);
    } else if (msg.type === 'reset') {
      this.diffuse.reset();
      this.ring.fill(0);
      if (this.fdn) for (const l of this.fdn.lines) l.buf.fill(0);
      for (const ep of this.allEarPaths()) {
        ep.x.fill(0);
        ep.lpState = 0;
      }
    }
  }

  allEarPaths() {
    if (!this.paths) return [];
    const out = [];
    for (const pth of this.paths) out.push(pth.L, pth.R);
    return out;
  }

  setHrtf(d) {
    // d: { M, N, Nr, dirs(M*3), irL, irR (M*N 逆順でない通常順), irLs, irRs (M*Nr), delayL, delayR (M), grid }
    this.hrtf = d;
    this.paths = [];
    // 0 = 直接音, 1..6 = 1 次反射
    for (let i = 0; i < 7; i++) {
      const taps = i === 0 ? d.N : d.Nr;
      this.paths.push({ L: new EarPath(taps), R: new EarPath(taps), key: '' });
    }
    this.rebuildReverb();
  }

  // ---- HRTF 参照 ----
  // 頭部座標の単位ベクトル → 格子セル → (idx[3], w[3])
  lookup(x, y, z) {
    const g = this.hrtf.grid;
    let az = (Math.atan2(y, x) * 180) / Math.PI;
    if (az < 0) az += 360;
    let el = (Math.asin(clamp(z, -1, 1)) * 180) / Math.PI;
    // 前方の仰角補正: 正面で最大、真横で 0、後方には効かない（cos 重み）。HRTF の参照だけを動かす
    const corr = this.p.frontElevCorr;
    if (corr) {
      const cosAz = x / Math.max(1e-9, Math.hypot(x, y));
      if (cosAz > 0) el = clamp(el + corr * cosAz, -90, 90);
    }
    const ia = Math.round(az / g.azStep) % g.nAz;
    const ie = clamp(Math.round((el + 90) / g.elStep), 0, g.nEl - 1);
    return (ie * g.nAz + ia) * 3;
  }

  // 補間した FIR（逆順）を dst に作る
  buildFilter(cell, ear, dst, short) {
    const d = this.hrtf;
    const g = d.grid;
    const taps = short ? d.Nr : d.N;
    const src = short ? (ear === 0 ? d.irLs : d.irRs) : ear === 0 ? d.irL : d.irR;
    dst.fill(0);
    const kmax = short ? 1 : 3; // 反射は最近傍のみ
    let wsum = 0;
    for (let k = 0; k < kmax; k++) wsum += g.w[cell + k];
    for (let k = 0; k < kmax; k++) {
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

  // ---- 後期残響（FDN）----
  rebuildReverb() {
    const r = this.p.room;
    const fs = sampleRate;
    const scale = Math.cbrt((r.W * r.D * r.H) / 288); // 中部屋（288 m³）を基準に遅延長をスケール
    const baseMs = [29.7, 37.1, 41.1, 43.7, 53.1, 59.3, 67.9, 73.3];
    const lines = baseMs.map((ms) => {
      const len = Math.max(64, Math.round(((ms * clamp(scale, 0.5, 3)) / 1000) * fs));
      const g = Math.pow(10, (-3 * len) / (Math.max(0.05, r.rt60) * fs));
      return { len, buf: new Float32Array(len), pos: 0, g, lp: 0 };
    });
    // 臨界距離 rc = 0.057 sqrt(V / RT)。直接音（1 m で 1）に対する残響のレベル ≒ 1 / rc
    const V = r.W * r.D * r.H;
    const rc = 0.057 * Math.sqrt(V / Math.max(0.05, r.rt60));
    // 遅延線の出力 RMS ≒ 入力 RMS × b / sqrt(1-g²)。b = sqrt(1-g²) として正規化
    for (const l of lines) l.b = Math.sqrt(Math.max(1e-6, 1 - l.g * l.g));
    // 初期反射より後に始まるよう、平均自由行程程度のプリディレイ
    const S = 2 * (r.W * r.D + r.W * r.H + r.D * r.H);
    const mfp = (4 * V) / S;
    this.fdn = {
      lines,
      level: 1 / rc,
      predelay: clamp((mfp / C_SOUND) * fs, 64, 0.2 * fs),
      damp: 0.25, // 線ごとの 1 次ローパス（高域ほど早く減衰）
      sHp: 0, // S 成分のハイパス状態
      sHpA: Math.exp((-2 * Math.PI * 250) / fs),
      y: new Float64Array(lines.length),
      gain: this.fdn ? this.fdn.gain : 0,
    };
  }

  // ---- 1 ブロックの描画 ----
  process(inputs, outputs) {
    const t0 = Date.now();
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const inp = inputs[0] && inputs[0][0];

    // 入力をリングへ
    const w0 = this.w;
    for (let n = 0; n < BLOCK; n++) this.ring[(w0 + n) & RMASK] = inp ? inp[n] : 0;
    this.w = w0 + BLOCK;

    outL.fill(0);
    if (outR !== outL) outR.fill(0);
    if (!this.hrtf) return true;

    const p = this.p;
    const fs = sampleRate;

    // 頭部回転: 世界 → 頭部 = R^T
    const cy = Math.cos(p.head.yaw), sy = Math.sin(p.head.yaw);
    const cp = Math.cos(-p.head.pitch), spp = Math.sin(-p.head.pitch);
    const cr = Math.cos(p.head.roll), sr = Math.sin(p.head.roll);
    // R = Rz(yaw) * Ry(-pitch) * Rx(roll)
    const R00 = cy * cp, R01 = cy * spp * sr - sy * cr, R02 = cy * spp * cr + sy * sr;
    const R10 = sy * cp, R11 = sy * spp * sr + cy * cr, R12 = sy * spp * cr - cy * sr;
    const R20 = -spp, R21 = cp * sr, R22 = cp * cr;
    const toHead = (x, y, z) => [
      R00 * x + R10 * y + R20 * z,
      R01 * x + R11 * y + R21 * z,
      R02 * x + R12 * y + R22 * z,
    ];

    const room = p.room;
    let sx = p.src.x, syy = p.src.y, sz = p.src.z;

    // 経路のリスト（世界座標の相対ベクトル、追加ゲイン、追加ローパス）
    const paths = [];
    paths.push({ v: [sx, syy, sz], g: 1, wallLp: 0, direct: true });
    if (p.on.refl) {
      // 聴取位置を原点とした部屋の壁位置
      const x0 = -room.lx, x1 = room.W - room.lx;
      const y0 = -room.ly, y1 = room.D - room.ly;
      const z0 = -room.lz, z1 = room.H - room.lz;
      // 音源を部屋の内側に収める（外にあると鏡像が意味を持たない）
      const m = 0.05;
      sx = clamp(sx, x0 + m, x1 - m);
      syy = clamp(syy, y0 + m, y1 - m);
      sz = clamp(sz, z0 + m, z1 - m);
      const gr = room.wallRefl * Math.pow(10, p.reflTrimDb / 20);
      paths.push({ v: [2 * x0 - sx, syy, sz], g: gr });
      paths.push({ v: [2 * x1 - sx, syy, sz], g: gr });
      paths.push({ v: [sx, 2 * y0 - syy, sz], g: gr });
      paths.push({ v: [sx, 2 * y1 - syy, sz], g: gr });
      paths.push({ v: [sx, syy, 2 * z0 - sz], g: gr });
      paths.push({ v: [sx, syy, 2 * z1 - sz], g: gr });
    }

    const d = this.hrtf;
    for (let pi = 0; pi < 7; pi++) {
      const P = this.paths[pi];
      const spec = paths[pi];
      if (!spec || (pi === 0 && !p.on.direct)) {
        // 無効化された経路はゲイン 0 へフェードアウト
        this.renderPath(P, null, outL, outR, pi === 0);
        continue;
      }
      const [hx, hy, hz] = toHead(spec.v[0], spec.v[1], spec.v[2]);
      const r = Math.max(0.05, Math.hypot(hx, hy, hz));
      const ux = hx / r, uy = hy / r, uz = hz / r;

      // 距離減衰（1 m で 1）
      let g = spec.g;
      if (p.on.distAtt) g *= 1 / Math.max(r, 0.1);

      const cellC = this.lookup(ux, uy, uz);
      let cellL = cellC, cellR = cellC;
      let gL = g, gR = g;

      if (pi === 0 && p.on.nearField && r < d.measDist) {
        // 近距離: 耳ごとの距離（頭を回り込む経路）と視差（耳から見た方向を測定球へ投影）
        const R0 = d.measDist;
        const ear = (side) => {
          const ey = side * HEAD_RADIUS;
          // 耳→音源の経路長（球頭モデル: 見通し外なら接線 + 弧）
          const pathLen = (rx, ry, rz) => {
            const rr = Math.hypot(rx, ry, rz);
            const cosT = (ry * side) / rr; // 耳軸方向との角度
            const theta = Math.acos(clamp(cosT, -1, 1));
            const lim = Math.acos(clamp(HEAD_RADIUS / rr, -1, 1));
            if (theta <= lim) return Math.hypot(rx, ry - ey, rz);
            return Math.sqrt(Math.max(0, rr * rr - HEAD_RADIUS * HEAD_RADIUS)) + HEAD_RADIUS * (theta - lim);
          };
          const dNear = pathLen(hx, hy, hz);
          const dRef = pathLen(ux * R0, uy * R0, uz * R0);
          // 測定距離の HRIR に含まれる耳間の距離比を打ち消し、現在の距離比に置き換える
          const corr = (dRef / R0) / (dNear / r);
          // 視差: 耳から音源への光線が半径 R0 の球と交わる点の方向
          const vx = hx, vy = hy - ey, vz = hz;
          const vl = Math.hypot(vx, vy, vz);
          const dx = vx / vl, dy = vy / vl, dz = vz / vl;
          const b = ey * dy; // E·u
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

      // 遅延（サンプル）: 伝搬 + ITD（測定時の両耳遅延をそのまま使用）
      const prop = (r / C_SOUND) * fs;
      const dl = D0 + prop + this.interpDelay(cellC, 0);
      const dr = D0 + prop + this.interpDelay(cellC, 1);

      // 空気吸収（8 kHz で 0.1 dB/m 相当）と壁の吸収
      let fc = 0.45 * fs;
      if (p.on.air) {
        const e = Math.pow(10, 0.01 * r) - 1;
        if (e > 1e-6) fc = Math.min(fc, 8000 / Math.sqrt(e));
      }
      if (pi > 0 && room.wallLp > 0) fc = Math.min(fc, room.wallLp);
      const lpA = fc >= 0.45 * fs ? 0 : Math.exp((-2 * Math.PI * fc) / fs);

      const key = `${cellL}|${cellR}`;
      this.renderPath(P, { key, cellL, cellR, gL, gR, dl, dr, lpA, short: pi > 0 }, outL, outR, pi === 0);
    }

    // 後期残響
    if (this.fdn) this.renderReverb(outL, outR, p.on.reverb);
    if (this.fdn) {
      const on = p.on.refl && p.on.diffuse;
      const tgt = on ? this.fdn.level * Math.pow(10, (p.diffuseDb + p.reverbTrimDb) / 20) : 0;
      this.diffuse.render(this.ring, RMASK, this.w - BLOCK, outL, outR, tgt);
    }

    // ack（頭部追跡の遅延測定用）: このブロックの先頭フレームを返す
    if (this.pendingAck.length) {
      this.port.postMessage({ type: 'ack', ids: this.pendingAck, frame: currentFrame });
      this.pendingAck = [];
    }

    // 処理負荷（Date.now の分解能は 1 ms なので長時間平均）
    this.loadAcc += Date.now() - t0;
    this.loadBlocks++;
    if (this.loadBlocks >= 375) {
      const budgetMs = (this.loadBlocks * BLOCK * 1000) / fs;
      this.port.postMessage({ type: 'stats', load: this.loadAcc / budgetMs });
      this.loadAcc = 0;
      this.loadBlocks = 0;
    }
    return true;
  }

  renderPath(P, s, outL, outR, isDirect) {
    const d = this.hrtf;
    if (s && s.key !== P.key) {
      if (P.key === '') {
        // 最初の 1 回はクロスフェードせず、そのまま設定する
        this.buildFilter(s.cellL, 0, P.L.hCur, s.short);
        this.buildFilter(s.cellR, 1, P.R.hCur, s.short);
      } else {
        this.buildFilter(s.cellL, 0, P.L.hNew, s.short);
        this.buildFilter(s.cellR, 1, P.R.hNew, s.short);
        P.L.changed = true;
        P.R.changed = true;
      }
      P.key = s.key;
    }
    this.renderEar(P.L, s ? s.dl : null, s ? s.gL : 0, s ? s.lpA : 0, outL);
    this.renderEar(P.R, s ? s.dr : null, s ? s.gR : 0, s ? s.lpA : 0, outR);
    void d;
    void isDirect;
  }

  renderEar(E, delayTarget, gainTarget, lpA, out) {
    const taps = E.taps;
    const x = E.x;
    // 前ブロックの末尾 taps-1 サンプルを先頭へ
    x.copyWithin(0, BLOCK, BLOCK + taps - 1);
    const off = taps - 1;

    if (gainTarget === 0 && E.gain === 0) {
      for (let n = 0; n < BLOCK; n++) x[off + n] = 0;
      if (delayTarget !== null) E.delay = delayTarget;
      E.lpState = 0;
      // FIR の尾は残す（下で畳み込み）
    } else {
      const first = E.delay < 0;
      const dStart = first ? delayTarget ?? D0 : E.delay;
      const dEnd = delayTarget ?? dStart;
      const gStart = first ? gainTarget : E.gain; // 初回はランプしない
      const gEnd = gainTarget;
      const w0 = this.w - BLOCK;
      let lp = E.lpState;
      for (let n = 0; n < BLOCK; n++) {
        const a = (n + 1) / BLOCK;
        const dly = dStart + (dEnd - dStart) * a;
        let v = readFrac(this.ring, w0 + n - dly);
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

    // 畳み込み（フィルタ切替時は旧・新をブロック内で線形クロスフェード）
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

  renderReverb(outL, outR, enabled) {
    const F = this.fdn;
    const target = enabled ? F.level * Math.pow(10, this.p.reverbTrimDb / 20) : 0;
    if (F.gain === undefined) F.gain = 0;
    if (target === 0 && F.gain === 0 && F.silent) return;
    const lines = F.lines;
    const L = lines.length;
    const w0 = this.w - BLOCK;
    const y = F.y;
    const inv = 1 / Math.sqrt(L);
    let energy = 0;
    for (let n = 0; n < BLOCK; n++) {
      const a = (n + 1) / BLOCK;
      const g = F.gain + (target - F.gain) * a;
      const xin = this.ring[(w0 + n - Math.round(F.predelay)) & RMASK] * g;
      // 各線の出力（ローパス付き）
      for (let i = 0; i < L; i++) {
        const l = lines[i];
        const v = l.buf[l.pos];
        l.lp = (1 - F.damp) * v + F.damp * l.lp;
        y[i] = l.lp;
      }
      // 出力: 左右で直交する符号パターン → 両耳間相関が低い
      let oL = 0;
      let oR = 0;
      for (let i = 0; i < L; i++) {
        oL += y[i];
        oR += i & 1 ? -y[i] : y[i];
      }
      oL *= inv;
      oR *= inv;
      // 低域（< 約 250 Hz）は相関を戻す: S 成分をハイパス
      const M = 0.5 * (oL + oR);
      const S = 0.5 * (oL - oR);
      const sLow = (1 - F.sHpA) * S + F.sHpA * F.sHp;
      F.sHp = sLow;
      const sHi = S - sLow;
      outL[n] += M + sHi;
      outR[n] += M - sHi;
      energy += Math.abs(M) + Math.abs(sHi);
      // 帰還: アダマール行列（高速ワルシュ変換）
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
    F.silent = target === 0 && energy < 1e-9;
  }
}

registerProcessor('binaural-processor', BinauralProcessor);
