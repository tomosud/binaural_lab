// パートごとのエフェクト。音場に置く前の音（モノラル）にかける。
// 響きだけは共通の残響へ送り、方向のない音として重ねる。
export const PARAMS = [
  // id, 名前, 最小, 最大, 刻み, 表示
  ['low', '低音', -15, 15, 1, v => `${v > 0 ? '+' : ''}${v} dB`],
  ['high', '高音', -15, 15, 1, v => `${v > 0 ? '+' : ''}${v} dB`],
  ['filter', 'フィルター', -100, 100, 1, v => v < 0 ? `こもる ${-v}` : v > 0 ? `軽く ${v}` : 'なし'],
  ['drive', '歪み', 0, 100, 1, v => `${v}%`],
  ['mod', '揺れ', 0, 100, 1, v => `${v}%`],
  ['echo', 'エコー', 0, 100, 1, v => `${v}%`],
  ['time', 'エコー間隔', 60, 800, 10, v => `${v} ms`],
  ['room', '響き', 0, 100, 1, v => `${v}%`],
];
export const NEUTRAL = { low: 0, high: 0, filter: 0, drive: 0, mod: 0, echo: 0, time: 320, room: 0 };
export const PRESETS = {
  'なし': {}, '明るく': { low: -2, high: 7 }, '太く': { low: 7, high: -2, drive: 12 }, 'ホール': { room: 60 }, 'エコー': { echo: 45, room: 12 },
  'ラジオ': { low: -12, high: 3, filter: 62, drive: 35 }, '歪み': { drive: 75, high: -3 }, 'うねり': { mod: 80, room: 15 }, '水の中': { filter: -72, mod: 55, room: 40 }, 'ダブ': { filter: -25, echo: 65, time: 480, room: 25 },
};
export const isNeutral = p => PARAMS.every(([id]) => id === 'time' || p[id] === 0);
export const presetOf = p => Object.keys(PRESETS).find(name => PARAMS.every(([id]) => (PRESETS[name][id] ?? NEUTRAL[id]) === p[id])) ?? '';

const curves = new Map();
// 入力は -2〜2 を半分にして渡す。ふつうの大きさ（0.09）の音の音量が変わらないように揃える
function curve(drive) {
  if (!drive) return null;
  if (!curves.has(drive)) {
    const k = 1 + 40 * (drive / 100) ** 2, norm = .045 / Math.tanh(k * .045), c = new Float32Array(4097);
    for (let i = 0; i < c.length; i++) c[i] = Math.tanh(k * (i / 2048 - 1)) * norm;
    curves.set(drive, c);
  }
  return curves.get(drive);
}
export class PartEffects {
  constructor(ctx) { this.ctx = ctx; this.input = ctx.createGain(); this.output = ctx.createGain(); this.input.connect(this.output); this.nodes = null; }
  build() { // 使うパートにだけ作る
    const { ctx } = this, gain = v => new GainNode(ctx, { gain: v }), biquad = o => new BiquadFilterNode(ctx, o);
    const n = this.nodes = {
      pre: gain(.5), shape: new WaveShaperNode(ctx, { oversample: '2x' }), post: gain(2),
      low: biquad({ type: 'lowshelf', frequency: 220 }), high: biquad({ type: 'highshelf', frequency: 3200 }),
      lp: biquad({ type: 'lowpass', frequency: ctx.sampleRate / 2, Q: -3 }), hp: biquad({ type: 'highpass', frequency: 1, Q: -3 }),
      dry: gain(1), chorus: new DelayNode(ctx, { delayTime: .014, maxDelayTime: .05 }), wet: gain(0), lfo: new OscillatorNode(ctx, { frequency: .9 }), depth: gain(0),
      delay: new DelayNode(ctx, { delayTime: .32, maxDelayTime: 1 }), damp: biquad({ type: 'lowpass', frequency: 4200 }), back: gain(0), echo: gain(0),
    };
    this.input.disconnect();
    this.input.connect(n.pre).connect(n.shape).connect(n.post).connect(n.low).connect(n.high).connect(n.lp).connect(n.hp);
    n.hp.connect(n.dry).connect(this.output);
    n.hp.connect(n.chorus).connect(n.wet).connect(this.output); n.lfo.connect(n.depth).connect(n.chorus.delayTime); n.lfo.start();
    n.hp.connect(n.delay).connect(n.damp).connect(n.echo).connect(this.output); n.damp.connect(n.back).connect(n.delay);
  }
  set(p) {
    if (!this.nodes) { if (isNeutral(p)) return; this.build(); }
    const n = this.nodes, t = this.ctx.currentTime, to = (param, v, s = .03) => param.setTargetAtTime(v, t, s), f = p.filter / 100, m = p.mod / 100, e = p.echo / 100;
    if (n.drive !== p.drive) { n.shape.curve = curve(p.drive); n.drive = p.drive; }
    to(n.low.gain, p.low); to(n.high.gain, p.high);
    to(n.lp.frequency, f < 0 ? 18000 * (220 / 18000) ** -f : this.ctx.sampleRate / 2); to(n.hp.frequency, f > 0 ? 20 * (2600 / 20) ** f : 1);
    to(n.dry.gain, 1 - .35 * m); to(n.wet.gain, .75 * m); to(n.depth.gain, .0055 * m);
    to(n.echo.gain, .8 * e); to(n.back.gain, e ? .25 + .4 * e : 0); to(n.delay.delayTime, p.time / 1000, .1);
  }
}
/** 共通の残響。左右で別の減衰する雑音を使う */
export function makeReverb(ctx, seconds = 2.4) {
  const n = Math.round(seconds * ctx.sampleRate), ir = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c); let y = 0;
    for (let i = Math.round(.012 * ctx.sampleRate); i < n; i++) { const t = i / n, a = .75 - .6 * t; y += a * ((Math.random() * 2 - 1) - y); d[i] = y * 10 ** (-3 * t); }
  }
  return new ConvolverNode(ctx, { buffer: ir });
}
