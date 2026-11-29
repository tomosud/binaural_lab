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
  BASS_DRUM,
  SNARE_DRUM,
  LOW_CONGA_LOW_TOM,
  MID_CONGA_MID_TOM,
  HI_CONGA_HI_TOM,
  CLAVES_RIMSHOT,
  MARACAS_HANDCLAP,
  COWBELL,
  CYMBAL,
  OPEN_HIHAT,
  CLSD_HIHAT
} from "store-constants";

export const DRUM_IDS = [
  BASS_DRUM,
  SNARE_DRUM,
  LOW_CONGA_LOW_TOM,
  MID_CONGA_MID_TOM,
  HI_CONGA_HI_TOM,
  CLAVES_RIMSHOT,
  MARACAS_HANDCLAP,
  COWBELL,
  CYMBAL,
  OPEN_HIHAT,
  CLSD_HIHAT
];

// 初期配置（メートル。x = 前, y = 左, z = 上。原点は聴く人の頭）。
// ドラムセットの前に座ったような配置を基本に、パーカッションは周りに散らす。
export const DEFAULT_POSITIONS = {
  [BASS_DRUM]: { x: 1.0, y: 0.0, z: -0.5 },
  [SNARE_DRUM]: { x: 0.7, y: 0.3, z: -0.3 },
  [LOW_CONGA_LOW_TOM]: { x: 0.8, y: -0.6, z: -0.3 },
  [MID_CONGA_MID_TOM]: { x: 1.0, y: -0.25, z: 0.0 },
  [HI_CONGA_HI_TOM]: { x: 1.0, y: 0.15, z: 0.05 },
  [CLAVES_RIMSHOT]: { x: 2.0, y: 1.8, z: 0.0 },
  [MARACAS_HANDCLAP]: { x: -2.0, y: 0.0, z: 0.3 },
  [COWBELL]: { x: 2.5, y: -2.5, z: 0.5 },
  [CYMBAL]: { x: 1.1, y: -1.0, z: 0.8 },
  [OPEN_HIHAT]: { x: 0.6, y: 0.7, z: 0.0 },
  [CLSD_HIHAT]: { x: 0.6, y: 0.75, z: -0.05 }
};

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
    limiter: null,
    stats: null,
    listeners: new Set(),
    ready: null,
    spatial: {
      node: null,
      status: "loading", // loading | ready | error
      error: null,
      enabled: true,
      hrtf: null,
      positions: { ...DEFAULT_POSITIONS },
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
      master.connect(limiter);
      limiter.connect(audioCtx.destination);
      out.limiter = limiter;
    })
    .catch(err => {
      // 読み込めなければ無音のまま（制限なしの音は出さない）
      console.error("safety limiter failed to load; output stays muted", err);
      throw err;
    });

  out.spatialReady = initSpatial(out).catch(err => {
    console.error("spatializer failed; staying with the plain (centered) sound", err);
    out.spatial.status = "error";
    out.spatial.error = String(err && err.message ? err.message : err);
  });

  current = out;
  // 動作確認と今後の可視化用
  out.api = {
    setSpatialEnabled: enabled => setSpatialEnabled(out, enabled),
    setSourcePosition: (id, pos) => setSourcePosition(out, id, pos),
    setHead: head => setHead(out, head)
  };
  window.__lab = out;
  return out;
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
  const { meta, ...data } = hrtf;
  node.port.postMessage({ type: "hrtf", data });
  out.spatial.hrtf = { label: item.label, meta };
  sendPositions(out);
  out.spatial.status = "ready";
  applySpatialMix(out);
}

function sendPositions(out) {
  const node = out.spatial.node;
  if (!node) return;
  node.port.postMessage({
    type: "params",
    sources: DRUM_IDS.map((id, i) => ({ i, ...out.spatial.positions[id] }))
  });
}

function applySpatialMix(out) {
  const useWet = out.spatial.enabled && out.spatial.status === "ready";
  const t = out.ctx.currentTime;
  const wetTarget = useWet ? Math.pow(10, WET_TRIM_DB / 20) : 0;
  out.wet.gain.setTargetAtTime(wetTarget, t, 0.02);
  out.dry.gain.setTargetAtTime(useWet ? 0 : 1, t, 0.02);
}

// 空間化のオン・オフ（オフ = 元の io-808 と同じまん中の音）
export function setSpatialEnabled(out, enabled) {
  out.spatial.enabled = enabled;
  applySpatialMix(out);
}

// 楽器の位置（メートル）
export function setSourcePosition(out, drumID, pos) {
  out.spatial.positions[drumID] = { ...out.spatial.positions[drumID], ...pos };
  sendPositions(out);
}

// 頭の向き（ラジアン。yaw は左向きが正）
export function setHead(out, head) {
  if (out.spatial.node) out.spatial.node.port.postMessage({ type: "params", head });
}

// 発音の通知（可視化用）。time は AudioContext の時刻
export function onTrigger(out, listener) {
  out.listeners.add(listener);
  return () => out.listeners.delete(listener);
}

export function notifyTrigger(out, drumID, time, gain) {
  for (const listener of out.listeners) listener(drumID, time, gain);
}
