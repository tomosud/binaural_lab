// binaural_lab: 空間化の設定（楽器の位置・空間化のオン/オフ・頭の向き・選択中の楽器・自動移動）。
// 音声（lab/output.js）と画面（空間図など）の両方がここを見る。音声が始まる前でも配置できる。
// 位置と配置名は localStorage に保存する（読めなくても既定値で動く）。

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

const polar = (azDeg, dist, z = 0) => {
  const a = (azDeg * Math.PI) / 180;
  return { x: dist * Math.cos(a), y: dist * Math.sin(a), z };
};

// 配置のプリセット（メートル。x = 前, y = 左, z = 上。原点は聴く人の頭。方位は左が正）
export const PRESETS = [
  {
    key: "drummer",
    label: "ドラムを叩く人の位置",
    desc: "ドラムセットの前に座ったとき。キックは正面の下、ハイハットは左、シンバルは右上。パーカッションは周り",
    positions: {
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
    }
  },
  {
    key: "audience",
    label: "客席から聞く",
    desc: "4 m 先のステージ。左右が反転し、全部が前方の少し遠くにまとまる",
    positions: {
      [BASS_DRUM]: { x: 4.0, y: 0.0, z: -0.5 },
      [SNARE_DRUM]: { x: 3.7, y: -0.3, z: -0.3 },
      [LOW_CONGA_LOW_TOM]: { x: 3.8, y: 0.6, z: -0.3 },
      [MID_CONGA_MID_TOM]: { x: 4.0, y: 0.25, z: 0.0 },
      [HI_CONGA_HI_TOM]: { x: 4.0, y: -0.15, z: 0.05 },
      [CLAVES_RIMSHOT]: { x: 4.3, y: -1.8, z: 0.0 },
      [MARACAS_HANDCLAP]: { x: 4.3, y: 1.8, z: 0.3 },
      [COWBELL]: { x: 4.3, y: 1.2, z: 0.5 },
      [CYMBAL]: { x: 4.1, y: 1.0, z: 0.8 },
      [OPEN_HIHAT]: { x: 3.6, y: -0.7, z: 0.0 },
      [CLSD_HIHAT]: { x: 3.6, y: -0.75, z: -0.05 }
    }
  },
  {
    key: "circle",
    label: "頭の周りを囲む",
    desc: "11 個を 2 m の円に等間隔で並べる。方向の違いがいちばん分かりやすい",
    positions: Object.fromEntries(
      DRUM_IDS.map((id, i) => [id, polar((360 / DRUM_IDS.length) * i, 2)])
    )
  },
  {
    key: "depth",
    label: "近い・遠い",
    desc: "正面と左右に、0.5 m から 8 m まで距離を変えて並べる。距離の聞き分け用",
    positions: {
      [BASS_DRUM]: polar(0, 1),
      [SNARE_DRUM]: polar(0, 3),
      [LOW_CONGA_LOW_TOM]: polar(-60, 0.5),
      [MID_CONGA_MID_TOM]: polar(-60, 2),
      [HI_CONGA_HI_TOM]: polar(-60, 6),
      [CLAVES_RIMSHOT]: polar(60, 0.5),
      [MARACAS_HANDCLAP]: polar(60, 2),
      [COWBELL]: polar(60, 6),
      [CYMBAL]: polar(0, 8, 1),
      [OPEN_HIHAT]: polar(150, 1.5),
      [CLSD_HIHAT]: polar(-150, 1.5)
    }
  },
  {
    key: "center",
    label: "全部まん中（比較用）",
    desc: "全部を正面 1 m に重ねる。空間に散らしたときとの違いを聴く",
    positions: Object.fromEntries(DRUM_IDS.map(id => [id, { x: 1, y: 0, z: 0 }]))
  }
];

const STORAGE_KEY = "binaural-lab-808-spatial";

function loadSaved() {
  try {
    const s = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    if (s && s.positions) return s;
  } catch (e) {
    /* 保存なし */
  }
  return null;
}

const saved = loadSaved();

const state = {
  positions: { ...PRESETS[0].positions, ...(saved ? saved.positions : {}) },
  preset: saved ? saved.preset || null : PRESETS[0].key,
  enabled: saved && saved.enabled === false ? false : true,
  head: { yaw: 0, pitch: 0, roll: 0 },
  headSource: "manual", // manual | tracking
  selected: BASS_DRUM,
  orbit: {} // id → 角速度（度/秒）
};

const listeners = new Set();
let saveTimer = null;

function emit(what) {
  for (const l of listeners) l(state, what);
  if (what === "positions" || what === "enabled") {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ positions: state.positions, preset: state.preset, enabled: state.enabled })
        );
      } catch (e) {
        /* 保存できなくても動作は続ける */
      }
    }, 300);
  }
}

export function getSpatialState() {
  return state;
}

export function subscribeSpatial(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setPosition(id, pos, { keepPreset = false } = {}) {
  state.positions = { ...state.positions, [id]: { ...state.positions[id], ...pos } };
  if (!keepPreset) state.preset = null;
  emit("positions");
}

export function applyPreset(key) {
  const p = PRESETS.find(x => x.key === key);
  if (!p) return;
  state.positions = { ...p.positions };
  state.preset = key;
  state.orbit = {};
  emit("positions");
  emit("orbit");
}

export function setEnabled(enabled) {
  state.enabled = enabled;
  emit("enabled");
}

export function setHead(head, source = "manual") {
  state.head = { ...state.head, ...head };
  state.headSource = source;
  emit("head");
}

export function setSelected(id) {
  state.selected = id;
  emit("selected");
}

export function setOrbit(id, degPerSec) {
  const orbit = { ...state.orbit };
  if (degPerSec) orbit[id] = degPerSec;
  else delete orbit[id];
  state.orbit = orbit;
  emit("orbit");
}

// 自動移動（周回）: 画面の描画ループから毎フレーム呼ぶ
export function stepOrbits(dt) {
  const ids = Object.keys(state.orbit);
  if (!ids.length) return;
  const next = { ...state.positions };
  for (const k of ids) {
    const id = Number(k);
    const p = next[id];
    const r = Math.hypot(p.x, p.y) || 1.5;
    const a = Math.atan2(p.y, p.x) + (state.orbit[k] * Math.PI * dt) / 180;
    next[id] = { x: r * Math.cos(a), y: r * Math.sin(a), z: p.z };
  }
  state.positions = next;
  state.preset = null;
  emit("positions");
}

// 極座標（方位: 左が正、度）
export function toPolar(p) {
  const dist = Math.hypot(p.x, p.y, p.z);
  const az = (Math.atan2(p.y, p.x) * 180) / Math.PI;
  const el = dist > 0 ? (Math.asin(p.z / dist) * 180) / Math.PI : 0;
  return { az, el, dist };
}
