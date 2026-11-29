// binaural_lab: 「いま何をすればいいか」を 808 の状態から決める（状態バー・番号バッジ・チュートリアルで共通）
import {
  ACCENT,
  MODE_PATTERN_CLEAR,
  MODE_FIRST_PART,
  MODE_SECOND_PART,
  MODE_MANUAL_PLAY,
  MODE_RHYTHM_TRACK_PLAY,
  MODE_RHYTHM_TRACK_COMPOSE,
  SECOND_PART
} from "store-constants";
import { patternLengthKey } from "helpers";
import { instrumentName, INSTRUMENT_BY_ID } from "lab/instruments";

export const MODE_INFO = {
  [MODE_PATTERN_CLEAR]: { label: "PATTERN CLEAR", desc: "パターンを消す" },
  [MODE_FIRST_PART]: { label: "1st PART", desc: "打ち込み（前半 16 ステップ）" },
  [MODE_SECOND_PART]: { label: "2nd PART", desc: "打ち込み（後半。長さを決めると 32 ステップに）" },
  [MODE_MANUAL_PLAY]: { label: "MANUAL PLAY", desc: "曲として再生（パターンを切り替える）" },
  [MODE_RHYTHM_TRACK_PLAY]: { label: "RHYTHM TRACK PLAY", desc: "未対応" },
  [MODE_RHYTHM_TRACK_COMPOSE]: { label: "RHYTHM TRACK COMPOSE", desc: "未対応" }
};

// 番号バッジ（打ち込みの手順）
export const BADGES = [
  { n: 1, key: "mode", label: "MODE を 1st PART に", tip: "左上の MODE つまみ。1st PART（打ち込み）に合わせます。つまみを回すと再生は止まります" },
  { n: 2, key: "pattern", label: "パターンを選ぶ", tip: "止まっている間は、下の 16 個のボタンで「どのパターンを編集するか」を選びます（点滅しているのが選択中）" },
  { n: 3, key: "start", label: "START", tip: "808 は再生しながら打ち込みます。START を押すとボタンが「音を置く」役割に変わります" },
  { n: 4, key: "instrument", label: "楽器を選ぶ", tip: "INSTRUMENT-SELECT つまみで、置く楽器を選びます（下の一覧の名前を押しても同じ）" },
  { n: 5, key: "steps", label: "音を置く", tip: "再生中に 16 個のボタンを押すと、選んだ楽器がそのステップに置かれます。もう一度押すと消えます" },
  { n: 6, key: "clear", label: "CLEAR", tip: "赤い CLEAR ボタン。PATTERN CLEAR のときは押すとパターンを消します。1st / 2nd PART のときは、16 個のボタンのどれかへドラッグすると、そのパートの長さ（ステップ数）になります" }
];

const patternName = n => (n < 12 ? `パターン ${n + 1}` : `フィルイン ${n - 11}`);

export function guideFor(state) {
  const mode = state.selectedMode;
  const playing = state.playing;
  const info = MODE_INFO[mode] || { label: "?", desc: "" };
  const inst = state.selectedInstrumentTrack;
  const instName = `${INSTRUMENT_BY_ID[inst] ? INSTRUMENT_BY_ID[inst].abbr : ""} ${instrumentName(inst, state.instrumentState)}`;
  const editPattern = state.selectedPattern;

  const g = {
    mode,
    modeLabel: info.label,
    modeDesc: info.desc,
    playing,
    buttonsRole: "",
    next: "",
    active: [], // 光らせる番号バッジの key
    warn: null,
    patternLabel: "",
    instrumentLabel: instName
  };

  switch (mode) {
    case MODE_FIRST_PART:
    case MODE_SECOND_PART: {
      g.patternLabel = patternName(editPattern);
      const part = mode === MODE_SECOND_PART ? SECOND_PART : "FIRST_PART";
      const len = state.patternLengths[patternLengthKey(editPattern, part)];
      if (!playing) {
        g.buttonsRole = "パターンを選ぶ";
        g.next = `16 個のボタンで編集するパターンを選び（いまは ${patternName(editPattern)}）、START を押します。808 は再生しながら打ち込みます。`;
        g.active = ["pattern", "start"];
      } else if (mode === MODE_SECOND_PART && !len) {
        g.buttonsRole = "音を置く";
        g.warn = "2nd PART の長さが 0 なので、後半は鳴りません。左の赤い CLEAR ボタンを 16 番のボタンまでドラッグすると、16 ステップになります。";
        g.next = g.warn;
        g.active = ["clear"];
      } else {
        g.buttonsRole = "音を置く";
        if (inst === ACCENT) {
          g.next = "いまは AC（アクセント）です。アクセントは音が出ず、置いたステップで他の楽器が強く鳴ります。音を置くには INSTRUMENT-SELECT で楽器を選びます。";
        } else {
          g.next = `16 個のボタンを押して ${instName} を置きます。楽器を替えるには INSTRUMENT-SELECT を回します（下の一覧の名前を押しても同じ）。`;
        }
        g.active = ["instrument", "steps"];
      }
      break;
    }
    case MODE_PATTERN_CLEAR:
      g.patternLabel = patternName(editPattern);
      g.buttonsRole = "消すパターンを選ぶ";
      g.next = `16 個のボタンで消すパターンを選び（いまは ${patternName(editPattern)}）、左の赤い CLEAR ボタンを押します。BASIC VARIATION の位置（A / AB / B）の分が消えます。`;
      g.active = ["clear"];
      break;
    case MODE_MANUAL_PLAY:
      g.patternLabel = patternName(playing ? state.currentPattern : state.selectedPlayPattern);
      g.buttonsRole = "再生するパターンを選ぶ";
      g.next = playing
        ? "1〜12 のボタンで次に流すパターンを予約します（今のパターンが終わると切り替わる）。右の TAP でフィルインを入れます。"
        : "1〜12 のボタンで最初に流すパターン、13〜16 でフィルインを選び、START を押します。";
      g.active = ["start"];
      break;
    default:
      g.buttonsRole = "（使えません）";
      g.next = "このモードは未対応です。MODE つまみを 1st PART に戻してください。";
      g.active = ["mode"];
  }
  if (mode !== MODE_FIRST_PART && mode !== MODE_SECOND_PART && mode !== MODE_PATTERN_CLEAR && mode !== MODE_MANUAL_PLAY) {
    g.active = ["mode"];
  }
  return g;
}
