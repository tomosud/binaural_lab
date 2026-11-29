// binaural_lab: 楽器ごとの出口（バス）、空間化、出力の安全リミッター。
//
//   各楽器 → bus[楽器 ID] ─┬→ sum ─────────────→ dry ─┐
//                          └→ 空間化（楽器ごとに 1 入力）→ wet ─┴→ master（MASTER VOLUME）→ 安全リミッター → 出力
//
// 空間化は binaural_lab 本体の worklet/multi-binaural-processor.js と HRTF をそのまま使う（808/ の 1 つ上の階層）。
// HRTF の準備ができるまでは dry（元の io-808 と同じ、まん中の音）で鳴らし、準備ができたら wet に切り替える。
// 「空間化オフ」で dry に戻せる（聴き比べ用）。
//
// リミッターのワークレットが読み込まれるまでは master を出力につながない。
// 制限のかかっていない音が一瞬でも出ることはない。

import {
  DRUM_IDS,
  getSpatialState,
  subscribeSpatial
} from "lab/spatialState";

export { DRUM_IDS };

// 空間化したときの音量の補正（dB）。距離減衰で全体が小さくなる分を戻す（実測で決めた値）
const WET_TRIM_DB = 0;

// ドキュメント（808/index.html）からの相対 URL
const LIMITER_URL = "static/lab/safety-limiter.js";
const LAB_BASE = new URL("../", document.baseURI);

let current = null;

export function getLabOutput(audioCtx) {
  if (current != null && current.ctx === audioCtx) return current;

  const sum = audioCtx.createGain();
  const buses = {};
  for (const id of DRUM_IDS) {
    const bus = audioCtx.createGain();
    bus.connect(sum);
    buses[id] = bus;
  }

  const dry = audioCtx.createGain();
  dry.gain.value = 1;
  const wet = audioCtx.createGain();
  wet.gain.value = 0;

  const master = audioCtx.createGain();
  master.gain.value = 0;
  // イヤホン EQ の差し込み口（EQ を読み込むまでは素通し）
  const eqIn = audioCtx.createGain();
  const eqOut = audioCtx.createGain();
  master.connect(eqIn);
  eqIn.connect(eqOut);
  sum.connect(dry);
  dry.connect(master);
  wet.connect(master);

  const out = {
    ctx: audioCtx,
    buses,
    sum,
    dry,
    wet,
    master,
    eqIn,
    eqOut,
    eq: null,
    limiter: null,
    stats: null,
    listeners: new Set(),
    ready: null,
    spatial: {
      node: null,
      status: "loading", // loading | ready | error
      error: null,
      hrtf: null,
      stats: null,
      levels: null
    }
  };

  out.ready = audioCtx.audioWorklet
    .addModule(LIMITER_URL)
    .then(() => {
      const limiter = new AudioWorkletNode(audioCtx, "lab-safety-limiter", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2]
      });
      limiter.port.onmessage = e => {
        out.stats = e.data;
      };
      eqOut.connect(limiter);
      limiter.connect(audioCtx.destination);
      out.limiter = limiter;
    })
    .catch(err => {
      // 読み込めなければ無音のまま（制限なしの音は出さない）
      console.error("safety limiter failed to load; output stays muted", err);
      throw err;
    });

  initEq(out).catch(err => console.error("earphone EQ failed to load; playing without it", err));

  out.spatialReady = initSpatial(out).catch(err => {
    console.error("spatializer failed; staying with the plain (centered) sound", err);
    out.spatial.status = "error";
    out.spatial.error = String(err && err.message ? err.message : err);
  });

  current = out;
  // 動作確認と今後の可視化用
  window.__lab = out;
  return out;
}

// イヤホン EQ（binaural_lab 本体の js/eq.js。選んだプリセットはトップページ・Walker と共有）
let eqModule = null;
async function initEq(out) {
  eqModule = await import(
    /* webpackIgnore: true */ new URL("js/eq.js", LAB_BASE).href
  );
  const eq = new eqModule.EqChain(out.ctx);
  out.eqIn.disconnect();
  out.eqIn.connect(eq.input);
  eq.output.connect(out.eqOut);
  out.eq = eq;
  applyLabEq(out, eqModule.getSavedEq());
}

export function applyLabEq(out, key) {
  if (!out || !out.eq || !eqModule) return;
  const preset = key && key !== "example" ? eqModule.EQ_PRESETS[key] : null;
  if (!preset || key === "flat") {
    out.eq.enable(false);
    return;
  }
  out.eq.setProfile(eqModule.parseParametricEq(preset.text));
  out.eq.enable(true);
}

async function initSpatial(out) {
  const { ctx } = out;
  await ctx.audioWorklet.addModule(
    new URL("worklet/multi-binaural-processor.js", LAB_BASE).href
  );
  const node = new AudioWorkletNode(ctx, "multi-binaural-processor", {
    numberOfInputs: DRUM_IDS.length,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 1,
    channelCountMode: "explicit",
    channelInterpretation: "speakers",
    processorOptions: { count: DRUM_IDS.length }
  });
  node.port.onmessage = e => {
    const m = e.data;
    if (m.type === "stats") out.spatial.stats = m;
    else if (m.type === "levels") out.spatial.levels = m.peaks;
  };
  DRUM_IDS.forEach((id, i) => out.buses[id].connect(node, 0, i));
  node.connect(out.wet);
  out.spatial.node = node;

  // HRTF（binaural_lab と同じ読み込み・同じキャッシュ）
  const loader = await import(
    /* webpackIgnore: true */ new URL("js/hrtf-loader.js", LAB_BASE).href
  );
  const manifest = await loader.loadManifest(LAB_BASE);
  const item = manifest[0];
  const hrtf = await loader.loadPreparedHrtf(
    new URL(`hrtf/${item.file}`, LAB_BASE).href,
    item.file,
    ctx.sampleRate
  );
  const { meta, ...raw } = hrtf;
  // 前方の補正: 正面ほど深く 7 kHz を下げる（正面の音が上に聞こえるのを抑える）。
  // 10〜80 ms の拡散初期反射と、聴き手を部屋の真ん中からずらす配置は、空間化の処理側の既定値で入っている
  const frontCue = await import(
    /* webpackIgnore: true */ new URL("js/front-cue.js", LAB_BASE).href
  );
  const data = frontCue.applyFrontCue(raw);
  node.port.postMessage({ type: "hrtf", data });
  out.spatial.hrtf = { label: item.label, meta };
  sendPositions(out);
  sendHead(out);
  out.spatial.status = "ready";
  applySpatialMix(out);
  subscribeSpatial((st, what) => {
    if (what === "positions") sendPositions(out);
    else if (what === "head") sendHead(out);
    else if (what === "enabled") applySpatialMix(out);
  });
}

function sendPositions(out) {
  const node = out.spatial.node;
  if (!node) return;
  const { positions } = getSpatialState();
  node.port.postMessage({
    type: "params",
    sources: DRUM_IDS.map((id, i) => ({ i, ...positions[id] }))
  });
}

function sendHead(out) {
  const node = out.spatial.node;
  if (!node) return;
  const { head } = getSpatialState();
  node.port.postMessage({ type: "params", head });
}

function applySpatialMix(out) {
  const useWet = getSpatialState().enabled && out.spatial.status === "ready";
  const t = out.ctx.currentTime;
  const wetTarget = useWet ? Math.pow(10, WET_TRIM_DB / 20) : 0;
  out.wet.gain.setTargetAtTime(wetTarget, t, 0.02);
  out.dry.gain.setTargetAtTime(useWet ? 0 : 1, t, 0.02);
}

// 発音の通知（可視化用）。time は AudioContext の時刻
export function onTrigger(out, listener) {
  out.listeners.add(listener);
  return () => out.listeners.delete(listener);
}

export function notifyTrigger(out, drumID, time, gain) {
  for (const listener of out.listeners) listener(drumID, time, gain);
  for (const listener of globalTriggerListeners) listener(drumID, time, gain, out);
}

// 音声の開始前から登録できる発音の通知。listener(id, time, gain, out)
const globalTriggerListeners = new Set();
export function subscribeTriggers(listener) {
  globalTriggerListeners.add(listener);
  return () => globalTriggerListeners.delete(listener);
}

// 発音した音が耳に届く時刻（performance.now() の基準、ミリ秒）
export function audibleAt(out, time) {
  const lat = (out.ctx.outputLatency || out.ctx.baseLatency || 0) * 1000;
  return performance.now() + (time - out.ctx.currentTime) * 1000 + lat;
}

// いま使っている出力（音声が始まる前は null）
export function currentLabOutput() {
  return current;
}
