// DeFormer の入出力に使う STFT / 逆 STFT。矩形窓・中央そろえ・正規化あり（torch.stft と同じ値）。
// 実数の信号を 2 本ずつ複素数にまとめて FFT し、計算を半分にしている。
export const RATE = 44100, SEGMENT = 176400, FFT = 4096, HOP = 1024, BINS = FFT / 2 + 1;
const pad = HOP - SEGMENT % HOP, PADDED = SEGMENT + pad + (((SEGMENT + pad) / HOP) % 2 === 0 ? HOP : 0);
export const FRAMES = PADDED / HOP + 1;
const root = Math.sqrt(FFT), HALF = FFT / 2;
const re = new Float64Array(FFT), im = new Float64Array(FFT);
const rev = new Uint16Array(FFT), cos = new Float64Array(HALF), sin = new Float64Array(HALF);
for (let i = 0, bits = Math.log2(FFT); i < FFT; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; }
for (let i = 0; i < HALF; i++) { cos[i] = Math.cos(2 * Math.PI * i / FFT); sin[i] = -Math.sin(2 * Math.PI * i / FFT); }
// re, im はビット反転の順に入れておく。順変換のみ（逆変換は実部と虚部を入れ替えて使う）
function fft(re, im) {
  for (let i = 0; i < FFT; i += 2) { const a = re[i], b = im[i], c = re[i + 1], d = im[i + 1]; re[i] = a + c; im[i] = b + d; re[i + 1] = a - c; im[i + 1] = b - d; }
  for (let half = 2, step = FFT / 4; half < FFT; half <<= 1, step >>= 1) {
    for (let j = 0, k = 0; j < half; j++, k += step) {
      const wr = cos[k], wi = sin[k];
      for (let i = j; i < FFT; i += half << 1) {
        const h = i + half, a = re[h], b = im[h], xr = a * wr - b * wi, xi = a * wi + b * wr, ar = re[i], ai = im[i];
        re[i] = ar + xr; im[i] = ai + xi; re[h] = ar - xr; im[h] = ai - xi;
      }
    }
  }
}
/** 左右の音 → [周波数][時間][左実, 左虚, 右実, 右虚] */
export function stft(left, right, start = 0) {
  const out = new Float32Array(BINS * FRAMES * 4), k = 0.5 / root;
  for (let t = 0; t < FRAMES; t++) {
    const origin = t * HOP - HALF;
    for (let j = 0; j < FFT; j++) {
      let i = origin + j; i = i < 0 ? -i : i >= PADDED ? 2 * PADDED - 2 - i : i;
      const r = rev[j], on = i < SEGMENT;
      re[r] = on ? left[start + i] || 0 : 0; im[r] = on ? right[start + i] || 0 : 0;
    }
    fft(re, im);
    for (let f = 0; f < BINS; f++) {
      const g = (FFT - f) % FFT, at = (f * FRAMES + t) * 4, a = re[f], b = im[f], c = re[g], d = im[g];
      out[at] = (a + c) * k; out[at + 1] = (b - d) * k; out[at + 2] = (b + d) * k; out[at + 3] = (c - a) * k;
    }
  }
  return out;
}
const overlap = new Float32Array(SEGMENT);
for (let t = 0; t < FRAMES; t++) for (let j = 0, o = t * HOP - HALF; j < FFT; j++) if (o + j >= 0 && o + j < SEGMENT) overlap[o + j]++;
for (let i = 0; i < SEGMENT; i++) overlap[i] = root / FFT / overlap[i];
/** spec: [時間][周波数][実, 虚] → 4 秒の波形 */
export function istft(spec) {
  const wave = new Float32Array(SEGMENT);
  for (let t = 0; t < FRAMES; t += 2) {
    const a = t * BINS * 2, two = t + 1 < FRAMES, b = two ? a + BINS * 2 : a;
    for (let f = 0; f < BINS; f++) {
      const edge = f === 0 || f === HALF, ar = spec[a + 2 * f], ai = edge ? 0 : spec[a + 2 * f + 1];
      const br = two ? spec[b + 2 * f] : 0, bi = two && !edge ? spec[b + 2 * f + 1] : 0;
      // Z = A + iB。実部と虚部を入れ替えて順変換すると逆変換になる
      let r = rev[f]; im[r] = ar - bi; re[r] = ai + br;
      if (!edge) { r = rev[FFT - f]; im[r] = ar + bi; re[r] = br - ai; }
    }
    fft(re, im);
    for (let s = 0; s < (two ? 2 : 1); s++) {
      const o = (t + s) * HOP - HALF, src = s ? re : im;
      for (let j = Math.max(0, -o), n = Math.min(FFT, SEGMENT - o); j < n; j++) wave[o + j] += src[j];
    }
  }
  for (let i = 0; i < SEGMENT; i++) wave[i] *= overlap[i];
  return wave;
}
