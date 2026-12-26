// 楽器・声のためのエフェクト。1 パートに 1 つ、AudioWorklet の中で動く（モノラル、44.1 kHz）。
// 入ってきた音の大きさをそろえてから処理し、出口で元の大きさに戻すので、
// 小さなパートでも大きなパートでも、効き方と音量が変わらない。
const TAU = 2 * Math.PI;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const semis = n => 2 ** (n / 12);
const coef = (ms, sr) => 1 - Math.exp(-1 / (ms / 1000 * sr)); // 追従の速さ

/* ---------------- 部品 ---------------- */
/** 2 次フィルター (RBJ) */
class Biquad {
  constructor(type, f, q = .707, db = 0, sr = 44100) { this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(type, f, q, db, sr); }
  set(type, f, q = .707, db = 0, sr = 44100) {
    const w = TAU * clamp(f, 5, sr * .49) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (db / 40), r = 2 * Math.sqrt(A) * al;
    let b0, b1, b2, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
    if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; } else if (type === 'hp') { b1 = -1 - c; b0 = b2 = -b1 / 2; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; } else if (type === 'peak') { b0 = 1 + al * A; b1 = a1; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
    else if (type === 'ls') { b0 = A * (A + 1 - (A - 1) * c + r); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - r); a0 = A + 1 + (A - 1) * c + r; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - r; }
    else { b0 = A * (A + 1 + (A - 1) * c + r); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - r); a0 = A + 1 - (A - 1) * c + r; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - r; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; return this;
  }
  run(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
}
/** 直列のフィルター */
const chain = list => { const f = list.map(a => new Biquad(...a)); return x => { for (const b of f) x = b.run(x); return x; }; };
/** 揺らせるフィルター (状態変数型)。lp / bp / hp を同時に出す */
class Svf {
  constructor() { this.a = this.b = 0; this.lp = this.bp = this.hp = 0; }
  run(x, f, q, sr) { const g = Math.tan(Math.PI * Math.min(f, sr * .45) / sr), k = 1 / q, d = 1 / (1 + g * (g + k)); this.hp = (x - (g + k) * this.a - this.b) * d; this.bp = g * this.hp + this.a; this.a = g * this.hp + this.bp; this.lp = g * this.bp + this.b; this.b = g * this.bp + this.lp; return this.lp; }
}
/** 大きさの追従 */
class Env { constructor(up, down, sr) { this.u = coef(up, sr); this.d = coef(down, sr); this.v = 0; } run(x) { const a = x < 0 ? -x : x; this.v += (a > this.v ? this.u : this.d) * (a - this.v); return this.v; } }
/** 遅延線（小数点以下は直線補間） */
class Delay {
  constructor(n) { this.n = 1 << Math.ceil(Math.log2(n + 4)); this.m = this.n - 1; this.d = new Float32Array(this.n); this.w = 0; }
  put(x) { this.d[this.w = this.w + 1 & this.m] = x; }
  get(t) { const p = this.w - t + this.n, i = Math.floor(p), f = p - i; return this.d[i & this.m] * (1 - f) + this.d[i + 1 & this.m] * f; }
}
/** のこぎり波・矩形波（折り返しを抑えたもの） */
class Osc {
  constructor(p = 0) { this.p = p; }
  blep(t, d) { if (t < d) { t /= d; return t + t - t * t - 1; } if (t > 1 - d) { t = (t - 1) / d; return t * t + t + t + 1; } return 0; }
  step(f, sr) { this.d = f / sr; this.p += this.d; if (this.p >= 1) this.p -= 1; }
  saw(f, sr) { this.step(f, sr); return 2 * this.p - 1 - this.blep(this.p, this.d); }
  square(f, sr) { this.step(f, sr); const h = (this.p + .5) % 1; return (this.p < .5 ? 1 : -1) + this.blep(this.p, this.d) - this.blep(h, this.d); }
}
/** 音の高さを変える。形の似た場所を探してつなぐので、つなぎ目が濁りにくい */
class Shifter {
  constructor(sr, max = .05) { this.max = Math.round(max * sr); this.min = 40; this.line = new Delay(this.max * 2 + 2048); this.t = this.max * .5; this.old = 0; this.fade = 0; this.len = Math.round(.009 * sr); }
  run(x, ratio) {
    this.line.put(x); this.t += 1 - ratio; if (this.fade) this.old += 1 - ratio;
    if (!this.fade && (this.t < this.min || this.t > this.max)) this.jump(ratio);
    let y = this.line.get(Math.max(1, this.t));
    if (this.fade) { const a = .5 - .5 * Math.cos(Math.PI * this.fade / this.len); y = y * (1 - a) + this.line.get(Math.max(1, this.old)) * a; this.fade--; }
    return y;
  }
  jump(ratio) {
    const { line: { d, w, m } } = this, up = ratio > 1, from = Math.round(this.t), a = up ? Math.round(this.max * .45) : this.min + 8, b = up ? this.max - 40 : Math.round(this.max * .55); let best = -2, to = (a + b) >> 1;
    for (let t = a; t < b; t += 3) { let s = 0, e = 1e-9, g = 1e-9; for (let i = 0; i < 480; i += 6) { const u = d[w - from - i & m], v = d[w - t - i & m]; s += u * v; e += v * v; g += u * u; } const c = s / Math.sqrt(e * g); if (c > best) { best = c; to = t; } }
    this.old = this.t; this.t = to; this.fade = this.len;
  }
}
/** 音の高さを調べる。1 つの音だけの声やベース向け。f が 0 なら高さのない音 */
class Pitch {
  constructor(sr, low, high) {
    this.step = high > 600 ? 4 : 8; this.sr = sr / this.step; this.aa = chain([['lp', this.sr * .36, .54], ['lp', this.sr * .36, 1.31]]);
    this.lo = Math.floor(this.sr / high); this.hi = Math.ceil(this.sr / low); this.win = Math.max(220, this.hi * 2); this.n = 1024; this.b = new Float32Array(this.n); this.w = this.c = this.h = 0; this.f = 0; this.miss = 0; this.r = new Float32Array(this.hi + 2);
  }
  run(x) {
    x = this.aa(x); if (++this.c < this.step) return this.f; this.c = 0; this.b[this.w = this.w + 1 & this.n - 1] = x; if (++this.h >= 64) { this.h = 0; this.find(); } return this.f;
  }
  find() {
    const { b, w, n, r, lo, hi } = this, m = n - 1, N = this.win; let top = 0, e0 = 0; for (let i = 0; i < N; i++) e0 += b[w - i & m] ** 2;
    if (e0 / N < 2e-5) { this.f = 0; return; }
    for (let t = lo - 1; t <= hi + 1; t++) { let s = 0, e = 0; const k = Math.min(N, n - t - 1); for (let i = 0; i < k; i++) { const u = b[w - i & m], v = b[w - i - t & m]; s += u * v; e += u * u + v * v; } r[t] = 2 * s / (e + 1e-9); if (t >= lo && t <= hi && r[t] > top) top = r[t]; }
    if (top < .6) { if (++this.miss > 4) this.f = 0; return; } this.miss = 0;
    for (let t = lo; t <= hi; t++) if (r[t] > top * .9 && r[t] >= r[t - 1] && r[t] >= r[t + 1]) { const d = r[t - 1] - 2 * r[t] + r[t + 1]; this.f = this.sr / (t + (d ? .5 * (r[t - 1] - r[t + 1]) / d : 0)); return; }
  }
}
/** 聞こえてきた高さから曲の調を見積もり、いちばん近い音階の音を返す */
class Scale {
  constructor() { this.h = new Float32Array(12); this.key = 0; this.n = 0; this.last = 0; }
  snap(f, dt) {
    const m = 69 + 12 * Math.log2(f / 440); this.h[(Math.round(m) % 12 + 12) % 12] += dt; this.n += dt;
    if (this.n > .4) { this.n = 0; let best = -1, k = 0; for (let i = 0; i < 12; i++) { this.h[i] *= .985; } for (let i = 0; i < 12; i++) { const s = [0, 2, 4, 5, 7, 9, 11].reduce((a, d) => a + this.h[(i + d) % 12], 0) + (i === this.key ? .05 : 0); if (s > best) { best = s; k = i; } } this.key = k; }
    let to = this.last, near = to ? Math.abs(m - to) - .15 : 99; // 今の音に少しとどまらせ、隣との間でふらつかせない
    for (const d of [0, 2, 4, 5, 7, 9, 11]) { const t = this.key + d + 12 * Math.round((m - this.key - d) / 12), a = Math.abs(m - t); if (a < near) { near = a; to = t; } }
    this.last = to; return 440 * 2 ** ((to - 69) / 12);
  }
}
/** 4 倍の細かさで歪ませる（折り返しの濁りを防ぐ） */
class Over {
  constructor(sr) { const w = sr * 4, f = sr * .42; this.sr = w; this.up = chain([['lp', f, .54, 0, w], ['lp', f, 1.31, 0, w]]); this.dn = chain([['lp', f, .54, 0, w], ['lp', f, 1.31, 0, w]]); }
  run(x, fn) { let y = 0; for (let i = 0; i < 4; i++) y = this.dn(fn(this.up(i ? 0 : x * 4))); return y; }
}
/** 短い響き。8 本の遅延を混ぜ合わせる */
class Room {
  constructor(sr, size, time, damp) {
    this.t = [1117, 1361, 1579, 1777, 2003, 2269, 2503, 2741].map(t => Math.round(t * size * sr / 44100)); this.l = this.t.map(t => new Delay(t)); this.g = this.t.map(t => 10 ** (-3 * t / sr / time)); this.s = new Float32Array(8); this.o = new Float32Array(8); this.damp = damp;
    this.ap = [142, 379, 107].map(t => [new Delay(t), t]);
  }
  run(x) {
    for (const [d, t] of this.ap) { const z = d.get(t - 1), v = x + z * -.65; d.put(v); x = z + v * .65; }
    const { l, o, s } = this; let sum = 0, y = 0; for (let i = 0; i < 8; i++) { const v = l[i].get(this.t[i] - 1); s[i] += this.damp * (v - s[i]); o[i] = s[i] * this.g[i]; sum += o[i]; y += i & 1 ? -v : v; }
    sum *= .25; for (let i = 0; i < 8; i++) l[i].put(o[i] - sum + x * .35); return y * .4;
  }
}
/** 声の「口の形」を、別の音に移す（ボコーダー）。帯域ごとの差は 3/4 乗に縮め、元の声の高さが透けないようにする */
class Vocoder {
  constructor(sr, n = 20) {
    this.b = Array.from({ length: n }, (_, i) => { const f = 110 * (9000 / 110) ** (i / (n - 1)), q = 3.8, two = () => [new Biquad('bp', f, q, 0, sr), new Biquad('bp', f * 1.03, q, 0, sr)]; return { a: two(), c: two(), e: new Env(5, 24, sr), s: 0, k: coef(f < 900 ? 9 : 4, sr), w: new Env(20, 60, sr), hi: f > 4200 }; });
  }
  /** voice の口の形を carrier に付ける。子音は noise で鳴らす */
  run(voice, carrier, noise, breath = 1) {
    let y = 0; for (const b of this.b) { const e = b.s += b.k * (b.e.run(b.a[1].run(b.a[0].run(voice))) - b.s), c = b.c[1].run(b.c[0].run(b.hi ? carrier * .4 + noise * breath : carrier)); y += c / (b.w.run(c) + .004) * Math.sqrt(e) * Math.sqrt(Math.sqrt(e)); }
    return y * .5;
  }
}
const soft = x => Math.tanh(x);
const tube = x => x > 0 ? 1 - Math.exp(-x) : -.8 * (1 - Math.exp(x * 1.25)); // 上下で曲がり方の違う、真空管風の歪み
// スピーカー箱の鳴り方。生の歪みから耳に痛い高域を落とし、胴鳴りと前に出る帯域を足す
const cab = (sr, bright = 1) => chain([['hp', 82, .9, 0, sr], ['peak', 118, 1.1, 3.5, sr], ['peak', 420, .8, -4, sr], ['peak', 2600, 1.1, 5 * bright, sr], ['lp', 4900, .9, 0, sr], ['lp', 5600, .7, 0, sr]]);

/* ---------------- 種類。(sr) を受け取り、1 標本ずつ処理する関数を返す ----------------
   p.a: 効き 0〜1、p.t: 味つけ -1〜1。x の大きさはおよそ RMS 0.12 にそろっている */
const amp = ({ tight, gain, low, mid, high, bright, noiseGate, sag = 0, bias = .12, out = 1 }) => sr => {
  const inp = chain([['hp', tight, .7, 0, sr], ['peak', 750, .7, 4, sr]]), over = new Over(sr), w = over.sr, mid1 = chain([['hp', 140, .7, 0, w], ['lp', 9000, .7, 0, w]]), tone = chain([['ls', 160, .7, low, sr], ['peak', 650, .8, mid, sr], ['hs', 2800, .7, high, sr]]), box = cab(sr, bright), e = new Env(1, 90, sr), s = new Env(8, 140, sr); let g = 0, dc = tube(bias);
  return (x, p) => {
    const lv = e.run(x), open = noiseGate ? clamp((lv - noiseGate) / noiseGate, 0, 1) : 1; g += (open > g ? .02 : .0009) * (open - g);
    const drive = 1 + gain * (.08 + .92 * p.a * p.a), squash = 1 / (1 + sag * s.run(x) * 6);
    const y = over.run(inp(x) * drive * squash, v => tube(mid1(tube(v + bias) - dc) * (1.2 + gain * .05 * p.a)));
    return box(tone(y)) * g * out;
  };
};
/** 声のように 1 つの音を追いかけるもの */
const follow = (sr, low, high) => { const pitch = new Pitch(sr, low, high); let f = 0; return x => { const n = pitch.run(x); if (n) f = f ? f + .02 * (n - f) * (Math.abs(n / f - 1) > .06 ? 4 : 1) : n; return { f, on: n > 0 }; }; };
const noise = () => Math.random() * 2 - 1;

export const TYPES = {
  /* --- 声 --- */
  robot: sr => { // 高さの変わらない機械の声
    const v = new Vocoder(sr), a = new Osc(), b = new Osc(.3), pre = new Biquad('hs', 2500, .7, 8, sr);
    return (x, p) => { const f = 98 * semis(p.t * 12), y = v.run(pre.run(x), a.saw(f, sr) + .5 * b.square(f * .5, sr), noise(), .8); return y * p.a + x * (1 - p.a); };
  },
  vocoder: sr => { // 歌の高さを追いかける和音のシンセ
    const v = new Vocoder(sr), o = [0, .2, .4, .6, .8].map(p => new Osc(p)), k = [.5, 1, 1.006, 1.4983, 2], track = follow(sr, 75, 900), scale = new Scale(); let to = 220, f = 220, n = 0, pre = new Biquad('hs', 2500, .7, 8, sr);
    return (x, p) => { const t = track(x); if (++n >= 128) { n = 0; if (t.on) to = scale.snap(t.f, 128 / sr); } f += .004 * (to * semis(Math.round(p.t * 12)) - f); let c = 0; for (let i = 0; i < 5; i++) c += o[i].saw(f * k[i], sr) * .4; return v.run(pre.run(x), c, noise(), .7) * p.a + x * (1 - p.a); };
  },
  kero: sr => { // 音程を音階へぴったり吸い付ける
    const s = new Shifter(sr, .03), pitch = new Pitch(sr, 75, 900), scale = new Scale(), air = new Biquad('hs', 6000, .7, 4, sr); let r = 1, to = 1, n = 0;
    return (x, p) => { const f = pitch.run(x); if (++n >= 64) { n = 0; to = f ? scale.snap(f, 64 / sr) / f : 1; to = clamp(to, .8, 1.25); } r += (.0006 + .02 * p.a * p.a) * (to - r); return air.run(s.run(x, r * semis(Math.round(p.t * 12)))); };
  },
  pitch: sr => { const s = new Shifter(sr, .045); return (x, p) => { const y = s.run(x, semis(p.t * 12)); return y * p.a + x * (1 - p.a); }; },
  harmony: sr => { // 上下に声を重ねる
    const k = [[1.4983, .8], [.5, .75], [2, .45], [1.007, .6], [.993, .6]].map(([r, g], i) => [new Shifter(sr, .04 + i * .003), r, g, new Delay(3000), 380 + i * 330]);
    return (x, p) => { let y = x; for (const [s, r, g, d, t] of k) { d.put(s.run(x, r)); y += d.get(t) * g * p.a; } return y * .6; };
  },
  whisper: sr => { const v = new Vocoder(sr), lift = new Biquad('hs', 1800, .7, 10, sr); return (x, p) => v.run(lift.run(x), noise(), noise(), 1) * p.a + x * (1 - p.a); },
  radio: sr => { // 電話・メガホン。帯域を絞り、押しつぶして割る
    const i = chain([['hp', 480, .9, 0, sr], ['hp', 420, .7, 0, sr], ['peak', 1700, 1.2, 9, sr]]), o = chain([['lp', 3200, 1.1, 0, sr], ['lp', 3600, .7, 0, sr]]), v = new Over(sr);
    return (x, p) => { const y = o(v.run(i(x) * (2 + 22 * p.a * p.a), soft)) * .2; const m = Math.min(1, p.a * 2); return y * m + x * (1 - m); };
  },
  /* --- ギター --- */
  clean: sr => { // きらびやかなクリーンアンプ。軽い圧縮と二重の揺れ
    const c = new Env(4, 160, sr), box = chain([['hp', 90, .7, 0, sr], ['peak', 380, .9, -4, sr], ['peak', 3200, .9, 7, sr], ['lp', 7800, .7, 0, sr]]), d = new Delay(2000); let l = 0;
    return (x, p) => { const y = box(soft(x * 1.6 * (.1 / (c.run(x) * .8 + .035)) ** .6)) * .7; d.put(y); l += .62 * TAU / sr; const m = .9 * p.a; return y + m * (d.get(620 + 260 * Math.sin(l)) - .7 * d.get(900 + 300 * Math.sin(l * 1.31 + 2))); };
  },
  crunch: amp({ tight: 95, gain: 26, low: 1, mid: 3, high: 2, bright: 1, noiseGate: .004, sag: .6, out: .17 }),
  metal: amp({ tight: 170, gain: 260, low: 6, mid: -7, high: 5, bright: 1.3, noiseGate: .016, out: .11 }),
  fuzz: sr => { // つぶれきった矩形に近い音。上のオクターブが混じる
    const i = chain([['hp', 70, .7, 0, sr], ['lp', 2600, .7, 0, sr]]), v = new Over(sr), o = chain([['hp', 60, .7, 0, sr], ['peak', 800, .8, -5, sr], ['lp', 3600, .9, 0, sr], ['lp', 4600, .7, 0, sr]]), e = new Env(1, 60, sr); let g = 0;
    return (x, p) => { g += .003 * ((e.run(x) > .012 ? 1 : 0) - g); const k = 12 + 420 * p.a * p.a, u = .45 * p.a; return o(v.run(i(x) * k, y => soft(y * (1 - u) + (Math.abs(y) - .4) * u * 1.6 + .25))) * .16 * g; };
  },
  wah: sr => { // 弾いた強さで口が開くワウ
    const s = new Svf(), e = new Env(6, 170, sr); let f = 400;
    return (x, p) => { const v = clamp(e.run(x) * 4.2, 0, 1); f += .01 * (320 * 2 ** (v * 3.1 + p.t * .8) - f); s.run(x * 1.4, f, 2 + 5.5 * p.a, sr); return soft((s.bp * 1.1 + s.lp * .25) * 1.5) * p.a + x * (1 - p.a) * .7; };
  },
  phaser: sr => { const z = new Float32Array(8), y1 = new Float32Array(8); let l = 0, fb = 0; return (x, p) => { l += .38 * 2 ** (p.t * 3) * TAU / sr; const f = 260 * 2 ** (2.2 + 2.1 * Math.sin(l)), t = Math.tan(Math.PI * f / sr), a = (t - 1) / (t + 1); let y = x + fb * .72 * p.a; for (let i = 0; i < 8; i++) { const o = a * y + z[i] - a * y1[i]; z[i] = y; y1[i] = o; y = o; } fb = soft(y); return (x + y * p.a) * .7; }; },
  jet: sr => { const d = new Delay(1200); let l = 0; return (x, p) => { l += .16 * 2 ** (p.t * 3) * TAU / sr; const t = 14 + 300 * (.5 - .5 * Math.cos(l)) ** 2, y = d.get(t); d.put(soft(x + y * .82 * p.a)); return (x - y * p.a) * .75; }; },
  twelve: sr => { const u = new Shifter(sr, .035), a = new Shifter(sr, .03), d = new Delay(2000), hi = new Biquad('hs', 2500, .7, 6, sr); return (x, p) => { d.put(hi.run(u.run(x, 2.004)) * .75 + a.run(x, 1.006) * .8); return x * .8 + d.get(620) * p.a; }; }, // 12 弦風
  /* --- ベース --- */
  bassamp: sr => { // 低音はそのまま、上だけを歪ませる
    const lo = chain([['lp', 210, .7, 0, sr], ['lp', 210, .7, 0, sr]]), hi = chain([['hp', 210, .7, 0, sr], ['hp', 210, .7, 0, sr], ['peak', 900, .8, 5, sr]]), v = new Over(sr), box = chain([['peak', 2100, 1, 5, sr], ['lp', 4300, .8, 0, sr]]), e = new Env(5, 120, sr);
    return (x, p) => { const l = lo(x), c = .12 / (e.run(l) + .06); return l * (.4 + c) * .5 + box(v.run(hi(x) * (3 + 70 * p.a * p.a), tube)) * (.05 + .1 * p.a); };
  },
  acid: sr => { // ベースの高さと強さで、シンセを弾き直す
    const track = follow(sr, 32, 330), o = new Osc(), u = new Osc(), s = new Svf(), s2 = new Svf(), e = new Env(2, 130, sr), k = new Env(1, 220, sr); let f = 80, was = 0, hit = 0;
    return (x, p) => { const t = track(x), v = e.run(x); if (t.on) f += .01 * (t.f - f); if (v > was * 1.25 + .02) { hit = 1; was = v; } was += .0004 * (v - was); hit *= 1 - 3.4 / sr; const c = 110 * 2 ** (p.t * 1.5 + 4.6 * hit * p.a + 1.6 * clamp(k.run(x) * 4, 0, 1)); const y = o.saw(f, sr) * .7 + u.square(f * .5, sr) * .45, z = s2.run(soft(s.run(y, c, 1 + 6 * p.a, sr) * 1.5), c * 1.4, .8, sr); return z * clamp(v * 7, 0, 1) * .55; };
  },
  octave: sr => { const track = follow(sr, 32, 500), e = new Env(4, 90, sr), lp = new Biquad('lp', 400, .7, 0, sr); let ph = 0, f = 80; return (x, p) => { const t = track(x); if (t.on) f += .01 * (t.f - f); ph += f * .5 / sr; if (ph >= 1) ph -= 1; const s = Math.sin(TAU * ph); return x * .7 + lp.run(soft(s * 2)) * e.run(x) * 2.6 * p.a; }; },
  /* --- ドラム --- */
  punch: sr => { // 打った瞬間を持ち上げ、余韻を締める
    const a = new Env(.4, 22, sr), b = new Env(14, 60, sr), t = new Env(1, 18, sr), eq = chain([['peak', 62, 1, 6, sr], ['peak', 380, .9, -4, sr], ['hs', 4500, .7, 5, sr]]);
    return (x, p) => { const r = a.run(x) / (b.run(x) + .012), g = clamp(r - 1, 0, 1.6), k = t.run(g); return soft(eq(x) * ((1 - .55 * p.a) + 4.2 * p.a * k) * 1.1); };
  },
  gated: sr => { // 80 年代の、広がってぷつりと切れるドラム
    const r = new Room(sr, .62, 2.6, .75), sc = chain([['hp', 150, .7, 0, sr]]), a = new Env(.5, 30, sr), b = new Env(25, 160, sr), out = chain([['hp', 140, .7, 0, sr], ['peak', 1800, .8, 4, sr]]); let hold = 0, g = 0;
    return (x, p) => { const s = sc(x), f = a.run(s), l = b.run(s); if (f > l * 1.7 + .03) hold = (.2 + .12 * p.t) * sr; const on = --hold > 0; g += (on ? .02 : .0035) * ((on ? 1 : 0) - g); return x * .8 + soft(out(r.run(s)) * 5.5) * g * p.a * .9; };
  },
  crush: sr => { let h = 0, c = 0; const o = new Biquad('lp', 9000, .7, 0, sr); return (x, p) => { c += 1; const n = 1 + 17 * p.a ** 1.4 * 2 ** p.t; if (c >= n) { c -= n; const q = 2 ** (7.5 - 4.2 * p.a); h = Math.round(soft(x * 2) * q) / q; } return o.run(h) * .55; }; },
  boom: sr => { // キックに合わせて、長く沈む低音を足す
    const lo = chain([['lp', 110, .7, 0, sr], ['lp', 110, .7, 0, sr]]), a = new Env(1, 40, sr), b = new Env(30, 180, sr); let ph = 0, v = 0, sw = 0, wait = 0;
    return (x, p) => { const l = lo(x), f = a.run(l); if (--wait < 0 && f > b.v * 1.8 + .035) { wait = .13 * sr; v = 1; sw = 1; ph = 0; } b.run(l); v *= 1 - (4.6 - 2 * p.a) / sr; sw *= 1 - 26 / sr; ph += (46 * semis(p.t * 7) * (1 + 2.6 * sw)) / sr; return x * .75 + soft(Math.sin(TAU * ph) * 2) * v * .42 * p.a; };
  },
  smash: sr => { const e = new Env(.6, 75, sr), v = new Over(sr), o = chain([['peak', 90, 1, 3, sr], ['hs', 5000, .7, 3, sr]]); return (x, p) => { const g = .3 / (e.run(x) + .009); return o(v.run(x * Math.min(g, 34) * 1.6, soft)) * .5 * p.a + x * (1 - p.a * .8); }; }, // 部屋ごと押しつぶす
  /* --- 鍵盤・弦・管 --- */
  rotary: sr => { // 回るスピーカー。高音と低音が別々の速さで回る
    const x1 = chain([['lp', 800, .7, 0, sr]]), h = new Delay(400), l = new Delay(400), v = new Over(sr), o = new Biquad('lp', 6500, .7, 0, sr); let a = 0, b = 0;
    return (x, p) => { const k = 2 ** (p.t * 2.6); a += 6.6 * k * TAU / sr; b += 5.6 * k * TAU / sr; const y = v.run(x * 3, tube) * .55, lo = x1(y), hi = y - lo; h.put(hi); l.put(lo); const s = Math.sin(a), q = Math.sin(b); return o.run(h.get(60 + 26 * s * p.a) * (1 + .62 * p.a * Math.cos(a)) + h.get(110 - 26 * s * p.a) * .45 + l.get(60 + 9 * q * p.a) * (1 + .4 * p.a * q)); };
  },
  trem: sr => { let l = 0; const e = new Biquad('peak', 1500, .7, 4, sr); return (x, p) => { l += 5.4 * 2 ** (p.t * 2) * TAU / sr; return e.run(x) * (1 - .94 * p.a * (.5 + .5 * soft(2.4 * Math.sin(l)) / soft(2.4))); }; },
  tape: sr => { // 伸びたカセット。音程がよれ、こもり、ときどき音がやせる
    const d = new Delay(2600), t = chain([['hp', 110, .7, 0, sr], ['peak', 700, .7, 3, sr], ['lp', 4600, .8, 0, sr]]); let a = 0, b = 0, r = 0, w = 0, s = 1, g = 1, n = 0;
    return (x, p) => { d.put(soft(x * 3) * .45); a += .7 * TAU / sr; b += 7.3 * TAU / sr; if (++n > 4000) { n = 0; r = noise(); s = Math.random() < .16 * p.a ? .35 : 1; } g += .0006 * (s - g); w += .00012 * (r - w); return t(d.get(1100 + (560 * Math.sin(a) + 9 * Math.sin(b) + 480 * w) * p.a)) * g + noise() * .0022 * p.a; };
  },
  honky: sr => { const a = new Shifter(sr, .03), b = new Shifter(sr, .034), o = chain([['hp', 170, .7, 0, sr], ['peak', 1500, .8, 6, sr], ['lp', 5200, .7, 0, sr]]); return (x, p) => o(x + (a.run(x, 2 ** (.32 * p.a / 12)) + b.run(x, 2 ** (-.26 * p.a / 12))) * .8) * .55; }, // 調律のずれた酒場のピアノ
  ensemble: sr => { const d = new Delay(2400), k = [0, 1, 2, 3].map(i => [i * 1.57, .55 + i * .13, 420 + i * 260]); let l = 0; const hi = new Biquad('hs', 3000, .7, 3, sr); return (x, p) => { d.put(x); l += TAU / sr; let y = 0; for (const [o, r, t] of k) y += d.get(t + 130 * Math.sin(l * r + o) + 7 * Math.sin(l * 5.7 + o)); return hi.run(x * (1 - .55 * p.a) + y * .5 * p.a); }; }, // 大人数で弾いたような厚み
  shimmer: sr => { // 1 オクターブ上の響きが、空へ伸びていく
    const r = new Room(sr, 1.9, 7, .5), s = new Shifter(sr, .05), hp = new Biquad('hp', 260, .7, 0, sr); let fb = 0;
    return (x, p) => { const w = r.run(hp.run(x) * .8 + soft(fb) * .55); fb = s.run(w, 2); return x * (1 - .6 * p.a) + (w * .9 + fb * .7) * p.a * 1.1; };
  },
  /* --- どのパートにも --- */
  chop: sr => { let c = 0, g = 0; return (x, p) => { c += 7.6 * 2 ** (p.t * 1.5) / sr; const s = Math.floor(c) % 16, on = c % 1 < .52 && '1011011010110110'[s] === '1'; g += .008 * ((on ? 1 : 1 - p.a) - g); return x * g; }; }, // 刻む
  reverse: sr => { const n = Math.round(.42 * sr), a = [new Float32Array(n), new Float32Array(n)]; let i = 0, k = 0; return (x, p) => { a[k][i] = x; const w = Math.sin(Math.PI * i / n) ** .35, y = a[1 - k][n - 1 - i] * w; if (++i >= n) { i = 0; k = 1 - k; } return y * p.a + x * (1 - p.a); }; }, // 短く区切って逆回し
  water: sr => { const s = new Svf(), d = new Delay(2000), s2 = new Svf(); let l = 0; return (x, p) => { l += TAU / sr; d.put(x); const f = 2600 * (420 / 2600) ** p.a * 2 ** (p.t + .75 * Math.sin(l * .9) + .4 * Math.sin(l * 2.3)); return s2.run(s.run(d.get(700 + 260 * p.a * Math.sin(l * 1.7)), f, 2.6, sr), f * 1.3, .8, sr) * 1.2; }; },
  filter: sr => { const s = new Svf(), s2 = new Svf(); let f = 0; return (x, p) => { f += .002 * (p.t - f); const m = Math.abs(f) * p.a; if (m < .02) return x; if (f < 0) return s2.run(s.run(x, 16000 * (130 / 16000) ** m, .8 + 2 * m, sr), 16000 * (130 / 16000) ** m, .7, sr); s.run(x, 25 * (3800 / 25) ** m, .8 + 2 * m, sr); s2.run(s.hp, 25 * (3800 / 25) ** m, .7, sr); return s2.hp; }; },
};

/* ---------------- 大きさをそろえる枠 ---------------- */
const TARGET = .12;
export class PartFx {
  constructor(sr) { this.sr = sr; this.type = 'none'; this.fn = null; this.p = { a: 1, t: 0 }; this.to = { a: 1, t: 0 }; this.level = 0; this.wet = 0; this.next = null; this.fade = 1; this.gain = 1; this.rush = coef(4, sr); this.up = coef(60, sr); this.down = coef(5000, sr); this.slow = coef(350, sr); }
  set({ type, a, t }) { this.to = { a, t }; if (type !== (this.next ?? this.type)) this.next = type; }
  run(x) {
    if (this.next !== null) { this.fade -= 1 / 256; if (this.fade <= 0) { this.type = this.next; this.fn = TYPES[this.type]?.(this.sr) ?? null; this.next = null; Object.assign(this.p, this.to); this.wet = this.dry = 0; this.gain = 1; this.fade = 0; } }
    else if (this.fade < 1) this.fade += 1 / 256;
    if (!this.fn) return x * clamp(this.fade, 0, 1);
    const { p, to } = this; p.a += .001 * (to.a - p.a); p.t += .001 * (to.t - p.t);
    // 入口: 鳴っている間の大きさを覚えておき、いつも同じ大きさで処理に渡す
    const e = x * x; this.level += (e > this.level * 12 ? this.rush : e > this.level ? this.up : this.down) * (e - this.level);
    const g = TARGET / (Math.sqrt(this.level) + 6e-4), v = clamp(x * g, -4, 4), y0 = this.fn(v, p), y = y0 === y0 ? clamp(y0, -8, 8) : 0;
    // 出口: 処理の前と後の大きさをならして比べ、音量をそろえる
    if (v * v > 4e-4) { this.dry += this.slow * (v * v - this.dry); this.wet += this.slow * (y * y - this.wet); this.gain += .0005 * (clamp(Math.sqrt((this.dry + 1e-4) / (this.wet + 1e-4)), .12, 5) - this.gain); }
    const z = y * this.gain, m = Math.abs(z), o = m < .7 ? z : Math.sign(z) * (.7 + .5 * Math.tanh((m - .7) / .5)); // 飛び出た山を丸める
    return o / g * clamp(this.fade, 0, 1);
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor('part-fx', class extends AudioWorkletProcessor {
    constructor() { super(); this.fx = new PartFx(sampleRate); this.idle = 0; this.port.onmessage = ({ data }) => this.fx.set(data); }
    process([input], [output]) {
      const x = input[0], y = output[0]; // 入力が止まっても、響きの余韻のあいだは動かす
      if (x) this.idle = 0; else if (++this.idle > 2600) return true;
      for (let i = 0; i < y.length; i++) y[i] = this.fx.run(x ? x[i] : 0);
      return true;
    }
  });
}
