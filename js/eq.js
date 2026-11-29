// イヤホン EQ（パラメトリック）
// AutoEq 形式の「ParametricEQ.txt」をそのまま貼り付けて使える:
//   Preamp: -6.2 dB
//   Filter 1: ON PK Fc 105 Hz Gain -2.1 dB Q 0.70
//   Filter 2: ON LSC Fc 105 Hz Gain 5.0 dB Q 0.70
//   Filter 3: ON HSC Fc 10000 Hz Gain -3.0 dB Q 0.70

export const EQ_PRESETS = {
  example: {
    label: '例: 控えめな補正（動作確認用・根拠のある補正ではない）',
    text: [
      'Preamp: -4.0 dB',
      'Filter 1: ON LSC Fc 120 Hz Gain -4.0 dB Q 0.70',
      'Filter 2: ON PK Fc 3000 Hz Gain 3.0 dB Q 1.20',
      'Filter 3: ON PK Fc 8000 Hz Gain -3.0 dB Q 2.00',
    ].join('\n'),
  },
  flat: { label: 'なし（フラット）', text: 'Preamp: 0 dB' },
};

export function parseParametricEq(text) {
  const filters = [];
  let preamp = 0;
  for (const line of text.split(/\r?\n/)) {
    const pm = line.match(/Preamp:\s*([-+\d.]+)\s*dB/i);
    if (pm) {
      preamp = parseFloat(pm[1]);
      continue;
    }
    const fm = line.match(/Filter\s*\d*:\s*ON\s+(PK|LSC|HSC|LS|HS|LP|HP)\s+Fc\s+([\d.]+)\s*Hz(?:\s+Gain\s+([-+\d.]+)\s*dB)?(?:\s+Q\s+([\d.]+))?/i);
    if (fm) {
      const kind = fm[1].toUpperCase();
      const type = { PK: 'peaking', LSC: 'lowshelf', LS: 'lowshelf', HSC: 'highshelf', HS: 'highshelf', LP: 'lowpass', HP: 'highpass' }[kind];
      filters.push({ type, freq: parseFloat(fm[2]), gain: fm[3] ? parseFloat(fm[3]) : 0, q: fm[4] ? parseFloat(fm[4]) : 0.707 });
    }
  }
  return { preamp, filters };
}

// 入力 → [preamp → biquads...] または素通し → 出力。enable() で切り替え
export class EqChain {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.nodes = [];
    this.pre = ctx.createGain();
    this.enabled = false;
    this.profile = { preamp: 0, filters: [] };
    this.rewire();
  }

  setProfile(profile) {
    this.profile = profile;
    this.rewire();
  }

  enable(on) {
    this.enabled = on;
    this.rewire();
  }

  rewire() {
    const ctx = this.ctx;
    this.input.disconnect();
    this.pre.disconnect();
    for (const n of this.nodes) n.disconnect();
    if (!this.enabled) {
      this.input.connect(this.output);
      return;
    }
    // WebAudio の shelf は Q を使わない（傾きは固定）。PK と LP/HP のみ Q を反映
    this.nodes = this.profile.filters.map((f) => {
      const b = ctx.createBiquadFilter();
      b.type = f.type;
      b.frequency.value = f.freq;
      b.gain.value = f.gain;
      if (f.type === 'peaking' || f.type === 'lowpass' || f.type === 'highpass') b.Q.value = f.q;
      return b;
    });
    this.pre.gain.value = Math.pow(10, this.profile.preamp / 20);
    let last = this.input;
    last.connect(this.pre);
    last = this.pre;
    for (const n of this.nodes) {
      last.connect(n);
      last = n;
    }
    last.connect(this.output);
  }
}
