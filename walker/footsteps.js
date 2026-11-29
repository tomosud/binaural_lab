// walker: 足音の素材。
//   録音: tools/slice-footsteps.py が連続録音から 1 歩ずつ切り出した steps/*.wav（手元のみ。git には入れない）
//   合成: 録音が無いとき（GitHub Pages など）や聴き比べ用に、面ごとの足音をその場で作る
// どちらも「1 歩 = モノラルの AudioBuffer 1 本」の配列を面ごとに返す。

export const SURFACES = [
  { key: 'wood', label: 'フローリング', indoor: true },
  { key: 'carpet', label: 'じゅうたん', indoor: true },
  { key: 'asphalt', label: 'アスファルト', indoor: false },
  { key: 'soil', label: '土', indoor: false },
  { key: 'grass', label: '草むら', indoor: false },
];

// 録音から切り出した足音。無ければ null
export async function loadRecorded(ctx, baseUrl) {
  let manifest;
  try {
    const res = await fetch(new URL('steps/steps.json', baseUrl), { cache: 'no-cache' });
    if (!res.ok) return null;
    manifest = await res.json();
  } catch {
    return null;
  }
  const out = {};
  await Promise.all(
    Object.entries(manifest.surfaces).map(async ([key, s]) => {
      const res = await fetch(new URL(`steps/${s.file}`, baseUrl));
      if (!res.ok) return;
      const sprite = await ctx.decodeAudioData(await res.arrayBuffer());
      const src = sprite.getChannelData(0);
      const fs = sprite.sampleRate;
      out[key] = s.steps.map(([t, len]) => {
        const a = Math.round(t * fs);
        const n = Math.min(Math.round(len * fs), src.length - a);
        const b = ctx.createBuffer(1, n, fs);
        b.getChannelData(0).set(src.subarray(a, a + n));
        return b;
      });
    }),
  );
  return Object.keys(out).length ? out : null;
}

// ---- 合成 ----

// RBJ の 2 次フィルタ（オフライン処理用）
function biquad(x, type, f, q, fs) {
  const w = (2 * Math.PI * f) / fs;
  const cw = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lp') [b0, b1, b2] = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2];
  else if (type === 'hp') [b0, b1, b2] = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2];
  else [b0, b1, b2] = [al, 0, -al]; // bp（ピーク 0 dB）
  const a0 = 1 + al;
  const a1 = -2 * cw;
  const a2 = 1 - al;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

const rnd = (a, b) => a + Math.random() * (b - a);

function noise(n) {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = Math.random() * 2 - 1;
  return x;
}

// out の t0 秒から、減衰する低い「ドン」を足す
function addThump(out, fs, t0, f, tau, amp) {
  const s = Math.round(t0 * fs);
  for (let i = s; i < out.length; i++) {
    const t = (i - s) / fs;
    const e = Math.exp(-t / tau);
    if (e < 1e-4) break;
    // 立ち上がり 2 ms、周波数は少し下がる（床が沈む感じ）
    out[i] += amp * Math.min(1, t / 0.002) * e * Math.sin(2 * Math.PI * f * t * (1 - 0.15 * Math.min(1, t / 0.05)));
  }
}

// 指数減衰の包絡を掛けたノイズを足す（attack 秒で立ち上がり、tau で減衰）
function addNoise(out, fs, t0, filt, attack, tau, amp, grains = 0) {
  const s = Math.round(t0 * fs);
  const n = Math.min(out.length - s, Math.round((attack + tau * 7) * fs));
  if (n <= 0) return;
  let x = noise(n);
  if (grains) {
    // まばらな粒（砂利・土・枯れ草の「ザッ」）
    const g = new Float32Array(n);
    const count = Math.round(grains * (n / fs));
    for (let k = 0; k < count; k++) {
      const p = Math.floor(Math.random() * n);
      const len = Math.round(rnd(0.0005, 0.003) * fs);
      const a = rnd(0.3, 1);
      for (let i = 0; i < len && p + i < n; i++) g[p + i] += a * x[p + i] * (1 - i / len);
    }
    x = g;
  }
  for (const [type, f, q] of filt) x = biquad(x, type, f, q, fs);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const env = (attack > 0 ? Math.min(1, t / attack) : 1) * Math.exp(-Math.max(0, t - attack) / tau);
    out[s + i] += amp * env * x[i];
  }
}

// 1 歩 = かかと（heel）→ つま先（toe）。面ごとの作り方
const RECIPES = {
  wood(out, fs, heel, toe) {
    for (const [t, a] of [[heel, 1], [toe, 0.45]]) {
      addThump(out, fs, t, rnd(85, 110), 0.028, 0.9 * a);
      addNoise(out, fs, t, [['bp', rnd(250, 380), 1.2]], 0.001, 0.025, 1.6 * a);
      addNoise(out, fs, t, [['hp', 2500, 0.7]], 0, 0.004, 0.35 * a);
      addNoise(out, fs, t, [['bp', rnd(170, 210), 8]], 0.002, 0.08, 1.2 * a);
    }
  },
  carpet(out, fs, heel, toe) {
    for (const [t, a] of [[heel, 1], [toe, 0.5]]) {
      addThump(out, fs, t, rnd(60, 80), 0.04, 0.8 * a);
      addNoise(out, fs, t, [['lp', 600, 0.7], ['lp', 900, 0.7]], 0.004, 0.05, 1.0 * a);
      addNoise(out, fs, t + 0.01, [['bp', 1800, 0.7]], 0.02, 0.05, 0.12 * a);
    }
  },
  asphalt(out, fs, heel, toe) {
    for (const [t, a] of [[heel, 1], [toe, 0.6]]) {
      addThump(out, fs, t, rnd(100, 130), 0.015, 0.35 * a);
      addNoise(out, fs, t, [['bp', rnd(2600, 3600), 0.9]], 0, 0.006, 1.4 * a);
      addNoise(out, fs, t + 0.005, [['bp', 2500, 0.5]], 0.01, 0.08, 0.5 * a, 900);
    }
  },
  soil(out, fs, heel, toe) {
    for (const [t, a] of [[heel, 1], [toe, 0.55]]) {
      addThump(out, fs, t, rnd(70, 90), 0.03, 0.5 * a);
      addNoise(out, fs, t, [['bp', rnd(1400, 2200), 0.9]], 0.004, 0.06, 1.1 * a, 700);
      addNoise(out, fs, t, [['lp', 500, 0.7]], 0.003, 0.04, 0.5 * a);
    }
  },
  grass(out, fs, heel, toe) {
    addThump(out, fs, heel, rnd(65, 80), 0.035, 0.25);
    for (const [t, a] of [[heel - 0.03, 1], [toe, 0.6]]) {
      addNoise(out, fs, Math.max(0, t), [['bp', rnd(3500, 5000), 0.6], ['hp', 1200, 0.7]], 0.05, 0.12, 1.4 * a, 2500);
    }
  },
};

const TARGET_RMS = Math.pow(10, -20 / 20); // 録音から切り出した足音と同じ音量にそろえる

export function synthSurface(ctx, key, count = 10) {
  const fs = ctx.sampleRate;
  const out = [];
  for (let k = 0; k < count; k++) {
    const len = Math.round(0.45 * fs);
    const x = new Float32Array(len);
    const heel = key === 'grass' ? 0.035 : 0.004;
    RECIPES[key](x, fs, heel, heel + rnd(0.07, 0.13));
    // 最初の 150 ms の RMS をそろえ、最後をフェードアウト
    const m = Math.round(0.15 * fs);
    let ss = 0;
    for (let i = 0; i < m; i++) ss += x[i] * x[i];
    const g = TARGET_RMS / Math.max(1e-6, Math.sqrt(ss / m));
    const fade = Math.round(0.06 * fs);
    for (let i = 0; i < len; i++) {
      const f = i > len - fade ? (len - i) / fade : 1;
      x[i] = Math.max(-0.95, Math.min(0.95, x[i] * g * f));
    }
    const b = ctx.createBuffer(1, len, fs);
    b.getChannelData(0).set(x);
    out.push(b);
  }
  return out;
}
