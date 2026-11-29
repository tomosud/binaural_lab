// 小さな DSP ユーティリティ（FFT、リサンプル、最小位相化）

// 基数 2 の複素 FFT（in-place）。inverse=true で逆変換（1/N でスケール）
const twiddleCache = new Map();
function twiddles(n) {
  let t = twiddleCache.get(n);
  if (!t) {
    t = { cos: new Float64Array(n / 2), sin: new Float64Array(n / 2) };
    for (let i = 0; i < n / 2; i++) {
      t.cos[i] = Math.cos((2 * Math.PI * i) / n);
      t.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    twiddleCache.set(n, t);
  }
  return t;
}

export function fft(re, im, inverse = false) {
  const n = re.length;
  const tw = twiddles(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  const sgn = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let j = 0; j < half; j++) {
        const cr = tw.cos[j * step];
        const ci = sgn * tw.sin[j * step];
        const ar = re[i + j];
        const ai = im[i + j];
        const xr = re[i + j + half];
        const xi = im[i + j + half];
        const br = xr * cr - xi * ci;
        const bi = xr * ci + xi * cr;
        re[i + j] = ar + br;
        im[i + j] = ai + bi;
        re[i + j + half] = ar - br;
        im[i + j + half] = ai - bi;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

export function nextPow2(n) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

// 窓付き sinc による帯域制限リサンプル（短い IR 用）
export function resample(x, fsIn, fsOut) {
  if (fsIn === fsOut) return Float32Array.from(x);
  const ratio = fsOut / fsIn;
  const outLen = Math.ceil(x.length * ratio);
  const y = new Float32Array(outLen);
  const cutoff = Math.min(1, ratio) * 0.95; // 入力ナイキストに対する比
  const half = 24;
  for (let i = 0; i < outLen; i++) {
    const t = i / ratio; // 入力側の位置
    const i0 = Math.floor(t);
    let s = 0;
    for (let k = i0 - half + 1; k <= i0 + half; k++) {
      if (k < 0 || k >= x.length) continue;
      const u = t - k;
      const arg = Math.PI * cutoff * u;
      const sinc = u === 0 ? 1 : Math.sin(arg) / arg;
      const wv = 0.5 + 0.5 * Math.cos((Math.PI * u) / (half + 1)); // Hann
      s += x[k] * sinc * wv * cutoff;
    }
    y[i] = s;
  }
  return y;
}

// 実ケプストラム法による最小位相化。出力は outLen タップ、末尾 fadeLen は半 Hann で減衰
export function minimumPhase(x, outLen, fadeLen = 16) {
  const n = nextPow2(x.length) * 4;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < x.length; i++) re[i] = x[i];
  fft(re, im);
  let maxMag2 = 0;
  for (let i = 0; i < n; i++) {
    const m2 = re[i] * re[i] + im[i] * im[i];
    if (m2 > maxMag2) maxMag2 = m2;
  }
  const floor2 = maxMag2 * 1e-10; // −100 dB で下限（log の発散を防ぐ）
  for (let i = 0; i < n; i++) {
    const m2 = re[i] * re[i] + im[i] * im[i];
    re[i] = 0.5 * Math.log(m2 > floor2 ? m2 : floor2);
    im[i] = 0;
  }
  fft(re, im, true); // 実ケプストラム
  // 折り返し: c[0], 2c[1..n/2-1], c[n/2], 0...
  for (let i = 1; i < n / 2; i++) {
    re[i] *= 2;
    im[i] = 0;
  }
  for (let i = n / 2 + 1; i < n; i++) {
    re[i] = 0;
    im[i] = 0;
  }
  im[0] = 0;
  im[n / 2] = 0;
  fft(re, im);
  for (let i = 0; i < n; i++) {
    const mag = Math.exp(re[i]);
    const ph = im[i];
    re[i] = mag * Math.cos(ph);
    im[i] = mag * Math.sin(ph);
  }
  fft(re, im, true);
  const y = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) y[i] = re[i];
  return fadeOut(y, fadeLen);
}

// 末尾 fadeLen サンプルに半 Hann のフェードアウト（in-place）
export function fadeOut(y, fadeLen) {
  const n = y.length;
  const f = Math.min(fadeLen, n);
  for (let i = 0; i < f; i++) {
    y[n - f + i] *= 0.5 + 0.5 * Math.cos((Math.PI * (i + 1)) / f);
  }
  return y;
}

// 1 次ローパス（片方向、IR 解析用）
export function onePoleLP(x, fc, fs) {
  const a = Math.exp((-2 * Math.PI * fc) / fs);
  const y = new Float64Array(x.length);
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    s = (1 - a) * x[i] + a * s;
    y[i] = s;
  }
  return y;
}

// 相互相関の最大位置（放物線補間で分数）。a に対して b が遅れているラグを返す
export function xcorrLag(a, b, maxLag) {
  let best = 0;
  let bestV = -Infinity;
  const vals = new Float64Array(2 * maxLag + 1);
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      const j = i + lag;
      if (j < 0 || j >= b.length) continue;
      s += a[i] * b[j];
    }
    vals[lag + maxLag] = s;
    if (s > bestV) {
      bestV = s;
      best = lag;
    }
  }
  const k = best + maxLag;
  if (k > 0 && k < vals.length - 1) {
    const ym = vals[k - 1];
    const y0 = vals[k];
    const yp = vals[k + 1];
    const den = ym - 2 * y0 + yp;
    if (den !== 0) return best + (0.5 * (ym - yp)) / den;
  }
  return best;
}
