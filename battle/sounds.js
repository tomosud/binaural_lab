// battle: 戦場の音をその場で合成する（素材ファイルは使わない）
// どれもモノラルの AudioBuffer。距離による減衰・遅れ・ドップラー・方向は空間化の処理側で付く。
// ここで作るのは「音源のすぐそばで鳴っている音」。

const rnd = (a, b) => a + Math.random() * (b - a);

// 1 次のローパス（係数を毎サンプル変えられる）
function lp1(x, fcAt, fs) {
  const y = new Float32Array(x.length);
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    const fc = typeof fcAt === 'function' ? fcAt(i / fs) : fcAt;
    const a = Math.exp((-2 * Math.PI * fc) / fs);
    s = (1 - a) * x[i] + a * s;
    y[i] = s;
  }
  return y;
}

// 2 次のバンドパス（中心周波数を毎サンプル変えられる、状態変数フィルタ）
function bpSvf(x, fcAt, q, fs) {
  const y = new Float32Array(x.length);
  let low = 0, band = 0;
  for (let i = 0; i < x.length; i++) {
    const fc = fcAt(i / fs);
    const f = 2 * Math.sin((Math.PI * Math.min(fc, fs / 6)) / fs);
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
  const g = m > 0 ? peak / m : 1;
  const b = ctx.createBuffer(1, x.length, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < x.length; i++) d[i] = x[i] * g;
  return b;
}

// 砲弾の飛来音（風切りの笛のような音）。音源自身の音で、ドップラーは空間化側で付く。
// 長さ dur 秒。最後は着弾で切れる（終わりの 5 ms だけフェード）
//
// 4 つの層を重ねる（実際の砲弾の飛翔音は「笛」より「空気を裂く音」が主）
//   裂く音   広い帯域のノイズ（中心 700 Hz と 2.2 kHz の 2 帯域）を、弾の回転・乱流の速いゆらぎ（20〜45 Hz の
//            ランダムな振幅変化）で揺らす → 「ゴォーッ」「バリバリ」という手ざわり
//   笛       弱い音程成分（基音と、少しずれた倍音）。音程はゆっくり揺れる
//   うなり   80〜200 Hz の低い成分（重さ）
//   息       4 kHz より上の弱いノイズ
// 空気吸収（遠いほど高域が落ちる）とドップラー（近づくと高く、遠ざかると低く）は空間化の処理側で付く。
export function whistle(ctx, dur, { tone = rnd(0.25, 0.5) } = {}) {
  const fs = ctx.sampleRate;
  const n = Math.round(dur * fs);
  const out = new Float32Array(n);

  // 乱流のゆらぎ（20〜45 Hz 付近の帯域ノイズを整流して包絡に）
  const tumbleHz = rnd(20, 45);
  const tumble = bpSvf(noise(n), () => tumbleHz, 1.5, fs);
  let tm = 0;
  for (let i = 0; i < n; i++) tm = Math.max(tm, Math.abs(tumble[i]));
  // 遅いゆらぎ（0.5〜2 Hz、音量と音色がゆっくり変わる）
  const slow = lp1(lp1(noise(n), 1.5, fs), 1.5, fs);
  let sm = 0;
  for (let i = 0; i < n; i++) sm = Math.max(sm, Math.abs(slow[i]));

  const nz = noise(n);
  const fa = rnd(550, 850), fb = rnd(1800, 2600);
  const rushA = bpSvf(nz, () => fa, 0.9, fs);
  const rushB = bpSvf(noise(n), () => fb, 1.3, fs);
  const low = lp1(lp1(noise(n), 160, fs), 200, fs);
  const hissRaw = noise(n);
  const hissLp = lp1(hissRaw, 4000, fs);

  const f0 = rnd(700, 1050);
  let ph1 = 0, ph2 = 0, ph3 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const s = slow[i] / (sm || 1); // −1..1
    const wob = 1 + 0.02 * s; // 音程のゆっくりした揺れ ±2 %
    ph1 += (2 * Math.PI * f0 * wob) / fs;
    ph2 += (2 * Math.PI * f0 * 1.51 * wob) / fs;
    ph3 += (2 * Math.PI * f0 * 2.07 * wob) / fs;
    const tum = Math.abs(tumble[i]) / (tm || 1); // 0..1
    const rip = 0.55 + 0.9 * tum; // 裂くような振幅のゆらぎ
    const bright = 0.75 + 0.25 * s;
    const fadeIn = Math.min(1, t / 0.15);
    const fadeOut = Math.min(1, (dur - t) / 0.005);
    const rush = (5.5 * rushA[i] + 3.5 * bright * rushB[i]) * rip;
    const toneSig = tone * (0.6 * Math.sin(ph1) + 0.2 * Math.sin(ph2) + 0.12 * Math.sin(ph3)) * (0.85 + 0.15 * tum);
    const lowSig = 9 * low[i] * (0.7 + 0.3 * tum);
    const hiss = 0.25 * (hissRaw[i] - hissLp[i]) * rip;
    out[i] = (rush + toneSig + lowSig + hiss) * (0.85 + 0.15 * s) * fadeIn * fadeOut;
  }
  return toBuffer(ctx, out, 0.5);
}

// 着弾の爆発: 鋭い立ち上がり + 低い「ドン」+ 中域の破裂 + 長いゴロゴロ + 土の粒
export function explosion(ctx) {
  const fs = ctx.sampleRate;
  const n = Math.round(3.2 * fs);
  const out = new Float32Array(n);
  const nz = noise(n);
  // 破裂（中高域、すぐ暗くなる）
  const body = lp1(nz, (t) => 3500 * Math.exp(-t / 0.08) + 300, fs);
  // ゴロゴロ（低域の長い尾）
  const rumble = lp1(lp1(noise(n), 180, fs), 220, fs);
  const f0 = rnd(45, 60);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const crack = t < 0.004 ? nz[i] * (1 - t / 0.004) : 0;
    ph += (2 * Math.PI * f0 * (0.55 + 0.45 * Math.exp(-t / 0.12))) / fs;
    const thump = Math.sin(ph) * Math.exp(-t / 0.28) * Math.min(1, t / 0.003);
    const b = body[i] * Math.exp(-t / rnd(0.3, 0.32)) * Math.min(1, t / 0.002);
    const r = rumble[i] * Math.min(1, t / 0.06) * Math.exp(-t / 1.1);
    out[i] = 1.0 * crack + 1.1 * thump + 2.2 * b + 6.0 * r;
  }
  // 土や石の粒（最初の 0.7 秒）
  const grains = Math.round(rnd(120, 200));
  for (let k = 0; k < grains; k++) {
    const t0 = Math.pow(Math.random(), 1.8) * 0.7;
    const p = Math.round(t0 * fs);
    const len = Math.round(rnd(0.0008, 0.004) * fs);
    const a = rnd(0.05, 0.25) * Math.exp(-t0 / 0.3);
    for (let i = 0; i < len && p + i < n; i++) out[p + i] += a * nz[(p * 7 + i) % n] * (1 - i / len);
  }
  return toBuffer(ctx, out, 0.95);
}

// 遠くの砲の発射音（遠いので低く、ぼやけた「ドーン」）
export function farBoom(ctx) {
  const fs = ctx.sampleRate;
  const n = Math.round(3.5 * fs);
  const out = new Float32Array(n);
  const r = lp1(lp1(noise(n), 260, fs), 300, fs);
  const f0 = rnd(35, 48);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    ph += (2 * Math.PI * f0) / fs;
    const env = Math.min(1, t / 0.03) * Math.exp(-t / 0.7);
    // 地形からのこだま（少し遅れた弱い山）
    const echo = t > 0.45 ? 0.35 * Math.min(1, (t - 0.45) / 0.05) * Math.exp(-(t - 0.45) / 0.9) : 0;
    out[i] = (6 * r[i] + 0.8 * Math.sin(ph) * Math.exp(-t / 0.35)) * (env + echo);
  }
  return toBuffer(ctx, out, 0.9);
}

// 着弾のあと、まわりに降ってくる土や小石（パラパラ）
export function debris(ctx) {
  const fs = ctx.sampleRate;
  const n = Math.round(2.2 * fs);
  const out = new Float32Array(n);
  const nz = noise(n);
  const hiss = lp1(noise(n), 2500, fs);
  const count = Math.round(rnd(150, 260));
  for (let k = 0; k < count; k++) {
    const t0 = Math.pow(Math.random(), 0.8) * 1.9;
    const p = Math.round(t0 * fs);
    const len = Math.round(rnd(0.001, 0.008) * fs);
    const a = rnd(0.1, 1) * (k % 17 === 0 ? 2.5 : 1); // ときどき大きめの石
    for (let i = 0; i < len && p + i < n; i++) out[p + i] += a * nz[(p + i * 3) % n] * Math.exp(-i / (len * 0.3));
  }
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    out[i] += 0.5 * hiss[i] * Math.min(1, t / 0.2) * Math.exp(-t / 0.8);
  }
  return toBuffer(ctx, lp1(out, 6000, fs), 0.7);
}

// 銃声（発射地点のすぐそばの音）
export function gunshot(ctx, kind = 'mg') {
  const fs = ctx.sampleRate;
  const n = Math.round(0.6 * fs);
  const out = new Float32Array(n);
  const nz = noise(n);
  const body = lp1(nz, (t) => 4000 * Math.exp(-t / 0.02) + 400, fs);
  const tail = lp1(noise(n), 700, fs);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const blast = t < 0.0015 ? nz[i] : 0;
    const b = body[i] * Math.exp(-t / (kind === 'rifle' ? 0.05 : 0.035));
    const thump = Math.sin(2 * Math.PI * 110 * t) * Math.exp(-t / 0.03);
    const tl = tail[i] * Math.min(1, t / 0.01) * Math.exp(-t / 0.18);
    out[i] = 1.2 * blast + 2.0 * b + 0.6 * thump + 3 * tl;
  }
  return toBuffer(ctx, out, 0.95);
}

// 弾が近くを通るときの衝撃波（N 波の「パシッ」）
export function bulletCrack(ctx) {
  const fs = ctx.sampleRate;
  const n = Math.round(0.08 * fs);
  const out = new Float32Array(n);
  const len = Math.max(8, Math.round(0.0004 * fs)); // 約 0.4 ms
  for (let i = 0; i < len; i++) out[i] = 1 - (2 * i) / (len - 1);
  const ring = lp1(noise(n), 5000, fs);
  for (let i = len; i < n; i++) out[i] = 0.25 * ring[i] * Math.exp(-(i - len) / (0.006 * fs));
  return toBuffer(ctx, out, 0.95);
}

// 何種類かずつ作っておく（毎回同じ音にならないように）
export function makeBank(ctx) {
  const many = (f, k) => Array.from({ length: k }, f);
  return {
    explosion: many(() => explosion(ctx), 5),
    farBoom: many(() => farBoom(ctx), 3),
    debris: many(() => debris(ctx), 3),
    mg: many(() => gunshot(ctx, 'mg'), 4),
    rifle: many(() => gunshot(ctx, 'rifle'), 3),
    crack: many(() => bulletCrack(ctx), 3),
  };
}
