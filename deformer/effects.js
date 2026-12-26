// パートごとのエフェクト。音場に置く前の音（モノラル）にかける。
// 声・アンプ・ドラムなどの加工は fx-processor.js、音色とやまびこは標準の部品、響きは共通の残響で行う。
const db = v => `${v > 0 ? '+' : ''}${v} dB`, percent = v => `${v}%`, speed = v => `${v > 0 ? '+' : ''}${v}`;
const pitch = v => { const n = Math.round(v * .12); return n ? `${n > 0 ? '+' : ''}${n} 半音` : 'そのまま'; };
export const PARAMS = [
  // id, 名前, 最小, 最大, 刻み, 表示
  ['amount', '効き', 0, 100, 1, percent],
  ['tweak', '味つけ', -100, 100, 1, speed],
  ['low', '低音', -15, 15, 1, db],
  ['high', '高音', -15, 15, 1, db],
  ['echo', 'やまびこ', 0, 100, 1, percent],
  ['time', '間隔', 60, 800, 10, v => `${v} ms`],
  ['room', '響き', 0, 100, 1, percent],
];
// 「味つけ」のつまみが、その種類で何を変えるか。ない種類では出さない
export const TWEAKS = {
  robot: ['声の高さ', pitch], vocoder: ['音の高さ', pitch], kero: ['音の高さ', pitch], pitch: ['音の高さ', pitch], wah: ['口の開き', speed], acid: ['明るさ', speed], gated: ['長さ', speed], crush: ['粗さ', speed], boom: ['低音の高さ', pitch], water: ['浅さ', speed],
  filter: ['こもる ⇔ 軽い', speed], phaser: ['速さ', speed], jet: ['速さ', speed], rotary: ['速さ', speed], trem: ['速さ', speed], chop: ['速さ', speed],
};
export const NEUTRAL = { type: 'none', amount: 0, tweak: 0, low: 0, high: 0, echo: 0, time: 320, room: 0 };
const make = (icon, name, type, amount, more = {}) => ({ icon, name, fx: { ...NEUTRAL, type, amount, ...more } });
export const PRESETS = {
  robot: make('🤖', 'ロボット', 'robot', 100), synth: make('🎛️', '歌うシンセ', 'vocoder', 100, { room: 15 }), kero: make('🐸', 'ケロケロ', 'kero', 100, { high: 3, room: 12 }), high: make('🐿️', '高い声', 'pitch', 100, { tweak: 58 }), low: make('👹', '低い声', 'pitch', 100, { tweak: -50 }),
  harmony: make('👯', 'ハモリ', 'harmony', 80, { room: 20 }), whisper: make('🤫', 'ささやき', 'whisper', 100, { room: 20 }), radio: make('📢', 'メガホン', 'radio', 75),
  clean: make('✨', 'クリーン', 'clean', 80, { room: 22 }), crunch: make('🔥', 'クランチ', 'crunch', 65, { room: 8 }), metal: make('🤘', 'メタル', 'metal', 85, { room: 6 }), solo: make('🌟', 'ソロ', 'crunch', 100, { echo: 38, time: 380, room: 28, high: 2 }), fuzz: make('🐝', 'ファズ', 'fuzz', 75), wah: make('👄', 'ワウ', 'wah', 90),
  phaser: make('🌀', 'フェイザー', 'phaser', 85), jet: make('✈️', 'ジェット', 'jet', 85), twelve: make('🎶', '12 弦', 'twelve', 80, { room: 14 }),
  bassamp: make('🔊', 'ベースアンプ', 'bassamp', 75), octave: make('🐘', '1 オクターブ下', 'octave', 80), acid: make('🧪', 'アシッド', 'acid', 80),
  punch: make('🥊', 'パンチ', 'punch', 80), gated: make('🏟️', '80 年代', 'gated', 85), boom: make('💣', '重低音', 'boom', 80), smash: make('🧱', '押しつぶし', 'smash', 85), crush: make('👾', '8 ビット', 'crush', 65),
  rotary: make('🎡', '回転スピーカー', 'rotary', 85, { room: 12 }), trem: make('〰️', 'トレモロ', 'trem', 80), honky: make('🍺', '酒場のピアノ', 'honky', 85, { room: 10 }), ensemble: make('👥', '大編成', 'ensemble', 90, { room: 28 }), shimmer: make('🌌', '星空', 'shimmer', 75, { room: 25 }),
  tape: make('📼', 'カセット', 'tape', 70), chop: make('✂️', 'きざみ', 'chop', 100), reverse: make('⏪', '逆回し', 'reverse', 100, { room: 20 }), water: make('🫧', '水の中', 'water', 85, { room: 25 }), filter: make('🎚️', 'フィルター', 'filter', 100, { tweak: -60 }),
  hall: make('⛪', 'ホール', 'none', 0, { room: 75 }), echo: make('⛰️', 'やまびこ', 'none', 0, { echo: 65, time: 360, room: 15 }), dub: make('🌴', 'ダブ', 'tape', 40, { echo: 75, time: 480, low: 3, room: 30 }),
};
// 楽器ごとのおすすめ。残りは「ほか」から選べる
export const PICKS = {
  vocals: 'robot synth kero high low harmony whisper radio', e_guitar: 'clean crunch metal solo fuzz wah phaser jet', ac_guitar: 'clean twelve crunch wah phaser tape shimmer', bass: 'bassamp octave acid fuzz wah filter',
  drums: 'punch gated boom smash crush jet filter', piano: 'honky rotary tape ensemble phaser shimmer', keys: 'rotary phaser trem chop crush ensemble', strings: 'ensemble shimmer tape trem reverse', wind: 'ensemble crunch wah harmony shimmer',
  pitched_perc: 'shimmer trem tape crush reverse', sitar: 'wah fuzz phaser twelve shimmer', sfx: 'reverse water crush radio robot',
};
const same = (a, b) => PARAMS.every(([id]) => a[id] === b[id]) && a.type === b.type;
export const isNeutral = p => p.type === 'none' && !p.low && !p.high && !p.echo && !p.room;
export const presetOf = p => Object.keys(PRESETS).find(id => same(PRESETS[id].fx, p)) ?? '';

export class PartEffects {
  constructor(ctx) { this.ctx = ctx; this.input = ctx.createGain(); this.output = ctx.createGain(); this.input.connect(this.output); this.nodes = null; }
  build() { // 使うパートにだけ作る
    const { ctx } = this, gain = v => new GainNode(ctx, { gain: v }), biquad = o => new BiquadFilterNode(ctx, o);
    const n = this.nodes = {
      fx: new AudioWorkletNode(ctx, 'part-fx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' }),
      low: biquad({ type: 'lowshelf', frequency: 220 }), high: biquad({ type: 'highshelf', frequency: 3200 }),
      delay: new DelayNode(ctx, { delayTime: .32, maxDelayTime: 1 }), damp: biquad({ type: 'lowpass', frequency: 4200 }), back: gain(0), echo: gain(0),
    };
    this.input.disconnect();
    this.input.connect(n.fx).connect(n.low).connect(n.high).connect(this.output);
    n.high.connect(n.delay).connect(n.damp).connect(n.echo).connect(this.output); n.damp.connect(n.back).connect(n.delay);
  }
  set(p) {
    if (!this.nodes) { if (isNeutral(p)) return; this.build(); }
    const n = this.nodes, t = this.ctx.currentTime, to = (param, v, s = .03) => param.setTargetAtTime(v, t, s), e = p.echo / 100;
    n.fx.port.postMessage({ type: p.type, a: p.amount / 100, t: p.tweak / 100 });
    to(n.low.gain, p.low); to(n.high.gain, p.high);
    to(n.echo.gain, .85 * e); to(n.back.gain, e ? .25 + .45 * e : 0); to(n.delay.delayTime, p.time / 1000, .1);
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
