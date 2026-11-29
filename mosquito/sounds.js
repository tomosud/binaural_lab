// mosquito: 蚊の羽音・手で叩く音・ドアの音をその場で作る（素材ファイルなし）

const rnd = (a, b) => a + Math.random() * (b - a);

function lp1(x, fc, fs) {
  const a = Math.exp((-2 * Math.PI * fc) / fs);
  const y = new Float32Array(x.length);
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    s = (1 - a) * x[i] + a * s;
    y[i] = s;
  }
  return y;
}

function bp(x, fc, q, fs) {
  const y = new Float32Array(x.length);
  let low = 0, band = 0;
  const f = 2 * Math.sin((Math.PI * fc) / fs);
  for (let i = 0; i < x.length; i++) {
    const high = x[i] - low - band / q;
    band += f * high;
    low += f * band;
    y[i] = band;
  }
  return y;
}

function noise(n) {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = Math.random() * 2 - 1;
  return x;
}

function toBuffer(ctx, x, peak = 0.9) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  const b = ctx.createBuffer(1, x.length, ctx.sampleRate);
  const d = b.getChannelData(0);
  const g = m ? peak / m : 1;
  for (let i = 0; i < x.length; i++) d[i] = x[i] * g;
  return b;
}

// 蚊の羽音の波形（1 周期ぶん）。羽ばたき（基音 400〜650 Hz）は倍音が多く、鼻にかかった「プーン」になる。
// 倍音の強さは 1/n^0.55 で、基音は弱め、2.5〜5 kHz を持ち上げる（耳につく帯域）
export function buzzWave(ctx) {
  const N = 40;
  const real = new Float32Array(N + 1);
  const imag = new Float32Array(N + 1);
  for (let n = 1; n <= N; n++) {
    const f = n * 520;
    // 基音は弱め、2.5〜5 kHz を強く → 低い「ブーン」ではなく、細くて高い「プーン」
    const formant = 1 + 2.2 * Math.exp(-Math.pow(Math.log2(f / 3600), 2) / 0.6);
    const a = Math.pow(n, -0.55) * formant * (n === 1 ? 0.45 : n === 2 ? 0.7 : 1) * (n % 2 === 0 ? 0.85 : 1);
    const ph = Math.random() * 2 * Math.PI;
    real[n] = a * Math.cos(ph);
    imag[n] = a * Math.sin(ph);
  }
  return ctx.createPeriodicWave(real, imag);
}

// 手で叩く音（パチン）
export function clap(ctx) {
  const fs = ctx.sampleRate;
  const n = Math.round(0.35 * fs);
  const nz = noise(n);
  const body = bp(nz, rnd(900, 1400), 1.2, fs);
  const air = bp(noise(n), rnd(2200, 3200), 0.8, fs);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const e = Math.min(1, t / 0.0006) * Math.exp(-t / 0.012);
    const tail = Math.exp(-t / 0.05) * 0.15;
    out[i] = (6 * body[i] + 4 * air[i]) * (e + tail) + (t < 0.0015 ? nz[i] * 0.8 : 0);
  }
  return toBuffer(ctx, out, 0.95);
}

// ドアを開ける（取っ手のカチャ → きしみ）
export function doorOpen(ctx) {
  const fs = ctx.sampleRate;
  const n = Math.round(1.6 * fs);
  const out = new Float32Array(n);
  latch(out, 0.02, fs, 1);
  creak(out, 0.25, rnd(0.7, 1.0), fs);
  return toBuffer(ctx, out, 0.8);
}

// ドアを閉める（きしみ → ドン → カチャ）
export function doorClose(ctx) {
  const fs = ctx.sampleRate;
  const n = Math.round(1.6 * fs);
  const out = new Float32Array(n);
  creak(out, 0.0, rnd(0.4, 0.6), fs);
  const t0 = 0.6;
  const thump = lp1(noise(Math.round(0.4 * fs)), 300, fs);
  const s = Math.round(t0 * fs);
  for (let i = 0; i < thump.length && s + i < n; i++) {
    const t = i / fs;
    out[s + i] += 18 * thump[i] * Math.exp(-t / 0.06) + 0.6 * Math.sin(2 * Math.PI * 95 * t) * Math.exp(-t / 0.05);
  }
  latch(out, t0 + 0.02, fs, 0.8);
  return toBuffer(ctx, out, 0.85);
}

function latch(out, t0, fs, amp) {
  const s = Math.round(t0 * fs);
  const n = Math.round(0.06 * fs);
  const nz = noise(n);
  const r = bp(nz, 3800, 6, fs);
  for (let i = 0; i < n && s + i < out.length; i++) {
    const t = i / fs;
    out[s + i] += amp * (3 * r[i] * Math.exp(-t / 0.008) + (i < 30 ? nz[i] * 0.5 : 0));
    if (i > 0.025 * fs) out[s + i] += amp * 2 * r[i] * Math.exp(-(t - 0.025) / 0.006);
  }
}

// きしみ: 摩擦の「引っかかり → すべり」の繰り返し（30〜90 回/秒、回数がゆっくり変わる）を、板の共鳴に通す
function creak(out, t0, dur, fs) {
  const s = Math.round(t0 * fs);
  const n = Math.round(dur * fs);
  const pulses = new Float32Array(n);
  let ph = 0;
  const r0 = rnd(35, 55), r1 = rnd(60, 95);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const rate = r0 + (r1 - r0) * Math.sin((Math.PI * t) / dur);
    ph += rate / fs;
    if (ph >= 1) {
      ph -= 1;
      pulses[i] = rnd(0.6, 1);
    }
  }
  const a = bp(pulses, rnd(500, 700), 8, fs);
  const b = bp(pulses, rnd(1300, 1700), 10, fs);
  const c = bp(pulses, rnd(2600, 3200), 12, fs);
  for (let i = 0; i < n && s + i < out.length; i++) {
    const t = i / fs;
    const env = Math.sin((Math.PI * t) / dur) ** 0.6;
    out[s + i] += env * (1.0 * a[i] + 0.7 * b[i] + 0.4 * c[i]);
  }
}
