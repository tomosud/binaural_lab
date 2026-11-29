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
  // Sony WF-1000XM4 → 拡散音場（GRAS KEMAR）。同梱の SADIE II は拡散音場で等化されているので、これが筋の合う目標。
  // 測定: oratory1990（AutoEq の measurements/oratory1990/data/in-ear/Sony WF-1000XM4.csv）、
  // 目標: AutoEq の targets/Diffuse field GRAS KEMAR.csv。tools/fit-eq.py で作成（8 kHz 以上の補正は ±6 dB まで）。
  // この機種は拡散音場に比べて 6〜12 kHz が 6〜14 dB 低く（耳介の手がかりの帯域）、低音が 7〜11 dB 多い。
  wf1000xm4: {
    label: 'Sony WF-1000XM4 → 拡散音場（定位用・推奨）',
    text: [
      'Preamp: -7.6 dB',
      'Filter 1: ON LSC Fc 104 Hz Gain -10.8 dB Q 0.70',
      'Filter 2: ON PK Fc 106 Hz Gain -0.9 dB Q 0.90',
      'Filter 3: ON PK Fc 170 Hz Gain -4.4 dB Q 0.80',
      'Filter 4: ON PK Fc 347 Hz Gain -2.9 dB Q 0.70',
      'Filter 5: ON PK Fc 1935 Hz Gain 2.6 dB Q 2.26',
      'Filter 6: ON PK Fc 2905 Hz Gain 3.6 dB Q 1.36',
      'Filter 7: ON PK Fc 6746 Hz Gain 5.6 dB Q 1.09',
      'Filter 8: ON PK Fc 16000 Hz Gain -6.0 dB Q 1.98',
      'Filter 9: ON HSC Fc 9606 Hz Gain 7.1 dB Q 0.70',
    ].join('\n'),
  },
  wf1000xm4Bass: {
    label: 'Sony WF-1000XM4 → 拡散音場（低音はそのまま）',
    text: [
      'Preamp: -7.7 dB',
      'Filter 1: ON LSC Fc 126 Hz Gain -2.0 dB Q 0.70',
      'Filter 2: ON PK Fc 189 Hz Gain -1.2 dB Q 0.96',
      'Filter 3: ON PK Fc 507 Hz Gain -2.0 dB Q 0.61',
      'Filter 4: ON PK Fc 1883 Hz Gain 2.0 dB Q 2.55',
      'Filter 5: ON PK Fc 2765 Hz Gain 3.9 dB Q 1.15',
      'Filter 6: ON PK Fc 7122 Hz Gain 6.2 dB Q 1.01',
      'Filter 7: ON PK Fc 12682 Hz Gain 2.0 dB Q 1.93',
      'Filter 8: ON PK Fc 16000 Hz Gain -5.4 dB Q 1.30',
      'Filter 9: ON HSC Fc 10975 Hz Gain 6.5 dB Q 0.70',
    ].join('\n'),
  },
};

// 選んだ EQ はページをまたいで共有する（トップ・808・Walker は同じオリジン）
const EQ_KEY = 'binaural-lab-eq';
export function getSavedEq() {
  try {
    const k = localStorage.getItem(EQ_KEY);
    return k && EQ_PRESETS[k] ? k : null;
  } catch {
    return null;
  }
}
export function saveEq(key) {
  try {
    localStorage.setItem(EQ_KEY, key);
  } catch {}
}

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
