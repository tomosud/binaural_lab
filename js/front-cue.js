// 前方の手がかりの補正（HRTF の読み込み後に 1 回だけ掛ける。再生中の処理は増えない）
//
// 自分の耳ではない HRTF（とくにダミーヘッド）では、正面の音が上や頭の中に聞こえやすい。
// 7 kHz 付近にノッチを入れると、聴き手の全員で知覚される仰角が下がった（Rajendran & Gamper 2019, JASA-EL,
// 15 名、7 kHz・Q 6・−10 dB）。ここでは正面ほど深く、横・後ろ・上下には掛けない重みで、直接音の HRIR に焼き込む。
//
//   重み w = max(0, 前方成分)^2 × 仰角の重み（水平で 1、±45° 以上で 0）
//   正面 = 1、30° = 0.75、60° = 0.25、真横・後ろ = 0
//
// 反射用の短い HRIR（irLs/irRs）は変えない（仮想スピーカーの前方向だけ音色が変わるのを避ける）。

export const FRONT_CUE_DEFAULT = { notchDb: -8, fc: 7000, q: 5 };

function peaking(fs, f, q, gainDb) {
  const A = Math.pow(10, gainDb / 40);
  const w = (2 * Math.PI * f) / fs;
  const cw = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  const a0 = 1 + al / A;
  return {
    b0: (1 + al * A) / a0,
    b1: (-2 * cw) / a0,
    b2: (1 - al * A) / a0,
    a1: (-2 * cw) / a0,
    a2: (1 - al / A) / a0,
  };
}

function filterInPlace(x, off, n, c) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const v = x[off + i];
    const y = c.b0 * v + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[off + i] = y;
  }
}

export function frontWeight(x, y, z) {
  const el = Math.asin(Math.max(-1, Math.min(1, z)));
  const elW = Math.max(0, 1 - Math.abs(el) / (Math.PI / 4));
  const f = Math.max(0, x);
  return f * f * elW;
}

// hrtf: prepareHrtf() の結果。notchDb = 0 ならそのまま返す。元の配列は変えずに複製を返す
export function applyFrontCue(hrtf, { notchDb = FRONT_CUE_DEFAULT.notchDb, fc = FRONT_CUE_DEFAULT.fc, q = FRONT_CUE_DEFAULT.q } = {}) {
  if (!notchDb) return hrtf;
  const { M, N, fs, dirs } = hrtf;
  const irL = new Float32Array(hrtf.irL);
  const irR = new Float32Array(hrtf.irR);
  for (let m = 0; m < M; m++) {
    const w = frontWeight(dirs[3 * m], dirs[3 * m + 1], dirs[3 * m + 2]);
    if (w < 0.01) continue;
    const c = peaking(fs, fc, q, notchDb * w);
    filterInPlace(irL, m * N, N, c);
    filterInPlace(irR, m * N, N, c);
  }
  return { ...hrtf, irL, irR, frontCue: { notchDb, fc, q } };
}
