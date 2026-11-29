// 試験用の音源（モノラル AudioBuffer）

function pinkNoise(len, seed = 12345) {
  // Paul Kellet の近似ピンクノイズ + 簡易乱数（再現性のため固定シード）
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296 - 0.5;
  };
  const y = new Float32Array(len);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = rnd() * 2;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    y[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
  }
  return y;
}

function normalizeRms(y, rmsDb) {
  let e = 0;
  let n = 0;
  for (let i = 0; i < y.length; i++) {
    if (y[i] !== 0) {
      e += y[i] * y[i];
      n++;
    }
  }
  const rms = Math.sqrt(e / Math.max(1, n));
  const g = Math.pow(10, rmsDb / 20) / (rms || 1);
  for (let i = 0; i < y.length; i++) y[i] *= g;
  return y;
}

export const STIMULI = {
  bursts: 'ピンクノイズ・バースト（250 ms / 150 ms 休み）',
  noise: 'ピンクノイズ（連続）',
  clicks: 'クリック列（10 Hz）',
  file: '読み込んだ音声ファイル',
};

export function makeStimulus(ctx, kind) {
  const fs = ctx.sampleRate;
  let y;
  if (kind === 'noise') {
    y = normalizeRms(pinkNoise(fs * 4), -20);
  } else if (kind === 'clicks') {
    y = new Float32Array(fs);
    const period = Math.round(fs / 10);
    for (let i = 0; i < y.length; i += period) {
      // 短い 2 サンプルの双極パルス（DC を避ける）
      y[i] = 0.5;
      y[i + 1] = -0.5;
    }
  } else {
    // bursts
    const on = Math.round(0.25 * fs);
    const off = Math.round(0.15 * fs);
    const cycles = 10;
    y = new Float32Array((on + off) * cycles);
    const n = pinkNoise(on * cycles, 777);
    normalizeRms(n, -20);
    const ramp = Math.round(0.01 * fs);
    for (let c = 0; c < cycles; c++) {
      for (let i = 0; i < on; i++) {
        let g = 1;
        if (i < ramp) g = 0.5 - 0.5 * Math.cos((Math.PI * i) / ramp);
        else if (i > on - ramp) g = 0.5 - 0.5 * Math.cos((Math.PI * (on - i)) / ramp);
        y[c * (on + off) + i] = n[c * on + i] * g;
      }
    }
  }
  const buf = ctx.createBuffer(1, y.length, fs);
  buf.copyToChannel(y, 0);
  return buf;
}

export async function decodeFileToMono(ctx, file) {
  const ab = await file.arrayBuffer();
  const buf = await ctx.decodeAudioData(ab);
  const y = new Float32Array(buf.length);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < y.length; i++) y[i] += d[i] / buf.numberOfChannels;
  }
  normalizeRms(y, -20);
  const out = ctx.createBuffer(1, y.length, ctx.sampleRate);
  out.copyToChannel(y, 0);
  return out;
}
