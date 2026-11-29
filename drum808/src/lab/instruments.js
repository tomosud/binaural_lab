// binaural_lab: 楽器の情報（略称・日本語名・説明・色）。空間図・一覧・パネルの色はすべてここから取る。
import {
  ACCENT,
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

// names: [selector 0 の名前, selector 1 の名前]（808 の切替スイッチ。io-808 の表示と同じ並び）
export const INSTRUMENTS = [
  {
    id: ACCENT,
    abbr: "AC",
    names: ["アクセント"],
    desc: "音は出ない。置いたステップだけ、他の楽器を強く鳴らす",
    color: "#b8b8b8"
  },
  {
    id: BASS_DRUM,
    abbr: "BD",
    names: ["キック（バスドラム）"],
    desc: "低いドン。リズムの土台",
    color: "#ff4d4d"
  },
  {
    id: SNARE_DRUM,
    abbr: "SD",
    names: ["スネア"],
    desc: "パンと鳴る。2 拍目と 4 拍目によく置く",
    color: "#ff9a2e"
  },
  {
    id: LOW_CONGA_LOW_TOM,
    abbr: "LT",
    names: ["ローコンガ", "ロータム"],
    desc: "低い太鼓",
    color: "#ffd23f"
  },
  {
    id: MID_CONGA_MID_TOM,
    abbr: "MT",
    names: ["ミッドコンガ", "ミッドタム"],
    desc: "中くらいの太鼓",
    color: "#c6e94a"
  },
  {
    id: HI_CONGA_HI_TOM,
    abbr: "HT",
    names: ["ハイコンガ", "ハイタム"],
    desc: "高い太鼓",
    color: "#5fd35f"
  },
  {
    id: CLAVES_RIMSHOT,
    abbr: "RS",
    names: ["クラベス", "リムショット"],
    desc: "カッという短い木や縁の音",
    color: "#3fd6c0"
  },
  {
    id: MARACAS_HANDCLAP,
    abbr: "CP",
    names: ["マラカス", "ハンドクラップ"],
    desc: "シャカシャカ / 手拍子",
    color: "#45b7ff"
  },
  {
    id: COWBELL,
    abbr: "CB",
    names: ["カウベル"],
    desc: "カンという金属の音",
    color: "#7b8cff"
  },
  {
    id: CYMBAL,
    abbr: "CY",
    names: ["シンバル"],
    desc: "シャーンと長く響く",
    color: "#b67bff"
  },
  {
    id: OPEN_HIHAT,
    abbr: "OH",
    names: ["オープンハイハット"],
    desc: "チーッと少し伸びるハイハット",
    color: "#ff6ad5"
  },
  {
    id: CLSD_HIHAT,
    abbr: "CH",
    names: ["クローズドハイハット"],
    desc: "チッと短いハイハット。細かく刻む",
    color: "#ff8fa3"
  }
];

export const INSTRUMENT_BY_ID = {};
for (const inst of INSTRUMENTS) INSTRUMENT_BY_ID[inst.id] = inst;

// 808 の切替スイッチ（コンガ/タムなど）の状態に合わせた名前
export function instrumentName(id, instrumentState) {
  const inst = INSTRUMENT_BY_ID[id];
  if (!inst) return "";
  const sel =
    instrumentState && instrumentState[id] && instrumentState[id].selector != null
      ? instrumentState[id].selector
      : 0;
  return inst.names[Math.min(sel, inst.names.length - 1)];
}
