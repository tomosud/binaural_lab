// 自己診断: OfflineAudioContext でインパルスを描画し、各スイッチが期待どおり効くかを数値で確かめる
import { EqChain, parseParametricEq, EQ_PRESETS } from './eq.js';
import { onePoleLP, xcorrLag, fft, nextPow2 } from './dsp-util.js';

const FS = 48000;
const LEN = FS; // 1 秒

const db = (x) => 10 * Math.log10(Math.max(1e-20, x));
const energy = (a, s = 0, e = a.length) => {
  let v = 0;
  for (let i = Math.max(0, s); i < Math.min(a.length, e); i++) v += a[i] * a[i];
  return v;
};

function worldVec(azDeg, dist, elDeg = 0) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  return { x: dist * Math.cos(el) * Math.cos(az), y: dist * Math.cos(el) * Math.sin(az), z: dist * Math.sin(el) };
}

async function renderLab(hrtf, params, { eqText = null, panner = false } = {}) {
  const ctx = new OfflineAudioContext(2, LEN, FS);
  const imp = ctx.createBuffer(1, LEN, FS);
  imp.getChannelData(0)[0] = 1;
  const src = ctx.createBufferSource();
  src.buffer = imp;
  let node;
  if (panner) {
    node = ctx.createPanner();
    node.panningModel = 'HRTF';
    node.distanceModel = 'inverse';
    const v = params.src;
    node.positionX.value = -v.y;
    node.positionY.value = v.z;
    node.positionZ.value = -v.x;
  } else {
    await ctx.audioWorklet.addModule(new URL('../worklet/binaural-processor.js', import.meta.url));
    node = new AudioWorkletNode(ctx, 'binaural-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: { hrtf, params },
    });
  }
  src.connect(node);
  let last = node;
  if (eqText !== null) {
    const eq = new EqChain(ctx);
    eq.setProfile(parseParametricEq(eqText));
    eq.enable(true);
    node.connect(eq.input);
    last = eq.output;
  }
  last.connect(ctx.destination);
  src.start(0);
  const buf = await ctx.startRendering();
  return [buf.getChannelData(0), buf.getChannelData(1)];
}

function analyse([L, R]) {
  // 直接音の到達: 左右合計の最大値の位置
  let pk = 0, pv = 0;
  for (let i = 0; i < L.length; i++) {
    const v = L[i] * L[i] + R[i] * R[i];
    if (v > pv) {
      pv = v;
      pk = i;
    }
  }
  const w0 = pk - Math.round(0.001 * FS);
  const w1 = pk + Math.round(0.0025 * FS);
  const dirE = energy(L, w0, w1) + energy(R, w0, w1);
  const lateE = energy(L, w1) + energy(R, w1);
  const ild = db(energy(L, w0, w1) / energy(R, w0, w1));
  const lw = onePoleLP(onePoleLP(L.subarray(Math.max(0, w0 - 64), w1 + 64), 1500, FS), 1500, FS);
  const rw = onePoleLP(onePoleLP(R.subarray(Math.max(0, w0 - 64), w1 + 64), 1500, FS), 1500, FS);
  const itdUs = (xcorrLag(lw, rw, Math.round(0.0012 * FS)) / FS) * 1e6;
  const totalDb = db(energy(L) + energy(R));
  return { peakMs: (pk / FS) * 1000, ild, itdUs, drr: db(dirE / Math.max(1e-20, lateE)), totalDb, lateDb: db(lateE) };
}

function bandEnergyDb([L, R], f0, f1) {
  const n = nextPow2(L.length);
  let e = 0;
  for (const ch of [L, R]) {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    re.set(ch);
    fft(re, im);
    const k0 = Math.floor((f0 / FS) * n);
    const k1 = Math.ceil((f1 / FS) * n);
    for (let k = k0; k <= k1; k++) e += re[k] * re[k] + im[k] * im[k];
  }
  return db(e);
}

const BASE_ON = { direct: true, refl: false, reverb: false, distAtt: true, nearField: false, air: false };
const ROOM = { W: 10, D: 9, H: 3.2, lx: 5, ly: 4.5, lz: 1.2, rt60: 0.5, wallRefl: 0.8, wallLp: 7000 };

export async function runSelfTest(hrtf, log) {
  const P = (az, dist, on = {}, head = {}) => ({
    src: worldVec(az, dist),
    head: { yaw: 0, pitch: 0, roll: 0, ...head },
    on: { ...BASE_ON, ...on },
    room: ROOM,
  });
  const rows = [];
  const add = (name, value, expect, pass) => {
    rows.push({ name, value, expect, pass });
    log(`${pass ? 'OK ' : 'NG '} ${name}: ${value}（期待: ${expect}）`);
  };

  const left = analyse(await renderLab(hrtf, P(90, 1)));
  const right = analyse(await renderLab(hrtf, P(-90, 1)));
  add('直接音 左 90° の ILD', `${left.ild.toFixed(1)} dB`, '左が大きい（> +6 dB）', left.ild > 6);
  add('直接音 左 90° の ITD', `${left.itdUs.toFixed(0)} µs`, '右耳が遅れる（+500〜+900 µs）', left.itdUs > 500 && left.itdUs < 900);
  add('直接音 右 90° の ILD / ITD', `${right.ild.toFixed(1)} dB / ${right.itdUs.toFixed(0)} µs`, '左右反転', right.ild < -6 && right.itdUs < -500);

  const yawed = analyse(await renderLab(hrtf, P(0, 1, {}, { yaw: Math.PI / 2 })));
  add('頭を左へ 90° 回して正面の音源', `ILD ${yawed.ild.toFixed(1)} dB`, '右耳側に聞こえる（< −6 dB）', yawed.ild < -6);

  const far = analyse(await renderLab(hrtf, P(90, 1, { nearField: true })));
  const nfOff = analyse(await renderLab(hrtf, P(90, 0.25, { nearField: false })));
  const nfOn = analyse(await renderLab(hrtf, P(90, 0.25, { nearField: true })));
  add('近距離 ILD（左 90°, 0.25 m）', `オフ ${nfOff.ild.toFixed(1)} dB → オン ${nfOn.ild.toFixed(1)} dB（1 m: ${far.ild.toFixed(1)} dB）`, 'オンで ILD が増える（+3 dB 以上）', nfOn.ild - nfOff.ild > 3);

  const d1 = analyse(await renderLab(hrtf, P(30, 1)));
  const d4 = analyse(await renderLab(hrtf, P(30, 4)));
  add('距離減衰（1 m → 4 m）', `${(d4.totalDb - d1.totalDb).toFixed(2)} dB`, '−12.04 dB ± 0.5', Math.abs(d4.totalDb - d1.totalDb + 12.04) < 0.5);

  const reflOff = analyse(await renderLab(hrtf, P(30, 2)));
  const reflOn = analyse(await renderLab(hrtf, P(30, 2, { refl: true })));
  add('初期反射オン（2 m）', `直接音後のエネルギー ${reflOff.lateDb.toFixed(1)} → ${reflOn.lateDb.toFixed(1)} dB`, '+10 dB 以上増える', reflOn.lateDb - reflOff.lateDb > 10);

  const r1 = analyse(await renderLab(hrtf, P(30, 1, { refl: true, reverb: true })));
  const r4 = analyse(await renderLab(hrtf, P(30, 4, { refl: true, reverb: true })));
  add('DRR（反射＋残響、1 m / 4 m）', `${r1.drr.toFixed(1)} dB / ${r4.drr.toFixed(1)} dB`, '遠いほど DRR が下がる（差 > 6 dB）', r1.drr - r4.drr > 6);
  const revOff = analyse(await renderLab(hrtf, P(30, 2, { refl: true })));
  const revOn = analyse(await renderLab(hrtf, P(30, 2, { refl: true, reverb: true })));
  add('後期残響オン（2 m）', `後続エネルギー ${revOff.lateDb.toFixed(1)} → ${revOn.lateDb.toFixed(1)} dB`, '増える（+3 dB 以上）', revOn.lateDb - revOff.lateDb > 3);

  const airOff = await renderLab(hrtf, P(0, 30, { distAtt: false }));
  const airOn = await renderLab(hrtf, P(0, 30, { distAtt: false, air: true }));
  const hfOff = bandEnergyDb(airOff, 8000, 12000);
  const hfOn = bandEnergyDb(airOn, 8000, 12000);
  add('空気吸収（30 m, 8–12 kHz 帯）', `${(hfOn - hfOff).toFixed(1)} dB`, '下がる（< −2 dB）', hfOn - hfOff < -2);

  const eqOff = await renderLab(hrtf, P(0, 1));
  const eqOn = await renderLab(hrtf, P(0, 1), { eqText: EQ_PRESETS.example.text });
  const b8Off = bandEnergyDb(eqOff, 7000, 9000);
  const b8On = bandEnergyDb(eqOn, 7000, 9000);
  add('EQ（例）オン, 7–9 kHz 帯', `${(b8On - b8Off).toFixed(1)} dB`, '下がる（例のプリセットは 8 kHz −3 dB・プリアンプ −4 dB）', b8On - b8Off < -3);

  // 前方の仰角補正: 正面の音源では高域スペクトル（耳介の手がかり）が変わり、真後ろでは変わらない
  const spec = async (az, corr) => {
    const out = await renderLab(hrtf, { ...P(az, 1), frontElevCorr: corr });
    return [bandEnergyDb(out, 5000, 8000), bandEnergyDb(out, 8000, 12000)];
  };
  const f0 = await spec(0, 0);
  const f1 = await spec(0, -20);
  const b0 = await spec(180, 0);
  const b1 = await spec(180, -20);
  const dFront = Math.max(Math.abs(f1[0] - f0[0]), Math.abs(f1[1] - f0[1]));
  const dBack = Math.max(Math.abs(b1[0] - b0[0]), Math.abs(b1[1] - b0[1]));
  add('前方の仰角補正 −20°（5–8 / 8–12 kHz 帯の変化）', `正面 ${dFront.toFixed(2)} dB / 真後ろ ${dBack.toFixed(2)} dB`, '正面だけ変わる（正面 > 0.5 dB、真後ろ < 0.05 dB）', dFront > 0.5 && dBack < 0.05);

  const pan = analyse(await renderLab(hrtf, P(90, 1), { panner: true }));
  add('比較: PannerNode（HRTF）左 90°', `ILD ${pan.ild.toFixed(1)} dB / ITD ${pan.itdUs.toFixed(0)} µs`, '左が大きい', pan.ild > 3);

  return rows;
}
