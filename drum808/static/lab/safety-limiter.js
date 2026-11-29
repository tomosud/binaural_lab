// binaural_lab: 出力の安全リミッター（AudioWorklet）
//
// 先読み型のピークリミッター。左右共通のゲインで、サンプルピークを上限（-1 dBFS）以下に抑える。
//   必要ゲイン g_req = min(1, 上限 / |x|)
//   → 先読み幅 L の区間最小（その区間のどのサンプルにも足りるゲイン）
//   → リリース（戻りはゆっくり、下がるのは即座）
//   → 幅 L の移動平均（アタックを滑らかに。平均しても各サンプルの必要ゲインを超えない）
//   → 入力を L-1 サンプル遅らせて掛ける
// 最後に上限での硬いクリップを保険として入れる。NaN / Inf が来たら状態をリセットして無音にする。

const CEILING_DB = -1;
const LOOKAHEAD_MS = 2;
const RELEASE_MS = 80;
const REPORT_EVERY = 0.1; // 秒

class SafetyLimiter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ceiling = Math.pow(10, CEILING_DB / 20);
    const L = Math.max(2, Math.round((LOOKAHEAD_MS / 1000) * sampleRate));
    this.L = L;
    this.relCoef = 1 - Math.exp(-1 / ((RELEASE_MS / 1000) * sampleRate));

    // 区間最小: 単調キュー（環状バッファ上のインデックスと値）
    this.qIdx = new Int32Array(L + 1);
    this.qVal = new Float32Array(L + 1);
    this.qHead = 0;
    this.qLen = 0;
    this.n = 0; // 入力サンプルの通し番号

    // 移動平均
    this.box = new Float32Array(L).fill(1);
    this.boxPos = 0;
    this.boxSum = L;

    // 遅延線（左右）
    this.dl = new Float32Array(L);
    this.dr = new Float32Array(L);
    this.dPos = 0;

    this.gRel = 1;

    // 報告用
    this.peakIn = 0;
    this.peakOut = 0;
    this.minGain = 1;
    this.resets = 0;
    this.sinceReport = 0;
  }

  reset() {
    this.qHead = 0;
    this.qLen = 0;
    this.box.fill(1);
    this.boxSum = this.L;
    this.dl.fill(0);
    this.dr.fill(0);
    this.gRel = 1;
    this.resets++;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    const outL = output[0];
    const outR = output[1] || output[0];
    const frames = outL.length;
    const inL = input.length > 0 ? input[0] : null;
    const inR = input.length > 1 ? input[1] : inL;

    const L = this.L;
    const cap = L + 1;
    const ceiling = this.ceiling;
    let bad = false;

    for (let i = 0; i < frames; i++) {
      let l = inL ? inL[i] : 0;
      let r = inR ? inR[i] : 0;
      if (!Number.isFinite(l) || !Number.isFinite(r)) {
        bad = true;
        l = 0;
        r = 0;
      }
      const peak = Math.max(Math.abs(l), Math.abs(r));
      if (peak > this.peakIn) this.peakIn = peak;
      const gReq = peak > ceiling ? ceiling / peak : 1;

      // 区間最小（直近 L サンプル）
      const n = this.n++;
      while (this.qLen > 0) {
        const last = (this.qHead + this.qLen - 1) % cap;
        if (this.qVal[last] >= gReq) this.qLen--;
        else break;
      }
      const tail = (this.qHead + this.qLen) % cap;
      this.qIdx[tail] = n;
      this.qVal[tail] = gReq;
      this.qLen++;
      while (this.qIdx[this.qHead] <= n - L) {
        this.qHead = (this.qHead + 1) % cap;
        this.qLen--;
      }
      const gMin = this.qVal[this.qHead];

      // リリース（下がるのは即座、戻りはゆっくり）
      if (gMin < this.gRel) this.gRel = gMin;
      else this.gRel += (gMin - this.gRel) * this.relCoef;

      // 移動平均
      this.boxSum += this.gRel - this.box[this.boxPos];
      this.box[this.boxPos] = this.gRel;
      this.boxPos = (this.boxPos + 1) % L;
      const g = Math.min(1, this.boxSum / L);
      if (g < this.minGain) this.minGain = g;

      // 遅延（L-1 サンプル）して掛ける
      const p = this.dPos;
      const yl0 = this.dl[(p + 1) % L];
      const yr0 = this.dr[(p + 1) % L];
      this.dl[p] = l;
      this.dr[p] = r;
      this.dPos = (p + 1) % L;

      let yl = yl0 * g;
      let yr = yr0 * g;
      // 保険の硬いクリップ
      if (yl > ceiling) yl = ceiling;
      else if (yl < -ceiling) yl = -ceiling;
      if (yr > ceiling) yr = ceiling;
      else if (yr < -ceiling) yr = -ceiling;
      const po = Math.max(Math.abs(yl), Math.abs(yr));
      if (po > this.peakOut) this.peakOut = po;
      outL[i] = yl;
      if (outR !== outL) outR[i] = yr;
    }

    if (bad) {
      this.reset();
      outL.fill(0);
      if (outR !== outL) outR.fill(0);
    }

    // 箱の和の丸め誤差を時々作り直す
    if ((this.n & 0xffff) < frames) {
      let s = 0;
      for (let k = 0; k < L; k++) s += this.box[k];
      this.boxSum = s;
    }

    this.sinceReport += frames / sampleRate;
    if (this.sinceReport >= REPORT_EVERY) {
      this.port.postMessage({
        peakIn: this.peakIn,
        peakOut: this.peakOut,
        minGain: this.minGain,
        resets: this.resets
      });
      this.sinceReport = 0;
      this.peakIn = 0;
      this.peakOut = 0;
      this.minGain = 1;
    }
    return true;
  }
}

registerProcessor("lab-safety-limiter", SafetyLimiter);
