// binaural_lab: すぐ鳴らせるサンプル（チュートリアルを通らなくても選べる）
//
// どのサンプルも「パターン 1」に入れる。A（BASIC VARIATION が A のとき）と B（B のとき。AB なら交互）の 2 通り。
// 1 文字 = 1 ステップ（16 ステップ）。x = 鳴らす、. = 休み。AC はアクセント（そのステップの全楽器が強く鳴る）。
// 楽器名は 808 のパネルの略号。LC/MC/HC/CL/MA はコンガ・クラベス・マラカス（selector 0）、
// LT/MT/HT/RS/CP はタム・リムショット・クラップ（selector 1）で、同じつまみを共有する。
import initialState from "initialState";
import { stepKey } from "helpers";
import { FIRST_PART, A_VARIATION, B_VARIATION } from "store-constants";

const INDEX = {
  AC: 0, BD: 1, SD: 2,
  LT: 3, LC: 3, MT: 4, MC: 4, HT: 5, HC: 5,
  RS: 6, CL: 6, CP: 7, MA: 7,
  CB: 8, CY: 9, OH: 10, CH: 11
};
// コンガ・クラベス・マラカスを使う名前（その楽器の selector を 0 にする）
const SELECTOR0 = new Set(["LC", "MC", "HC", "CL", "MA"]);

export const SAMPLES = [
  {
    key: "rock",
    label: "8 ビート（ロック）",
    desc: "いちばん基本のリズム。キックは 1 拍目と 3 拍目、スネアは 2 拍目と 4 拍目",
    tempo: 118,
    inst: { 0: { level: 55 }, 1: { tone: 40, decay: 45 }, 2: { tone: 45, snappy: 60 }, 9: { level: 60 } },
    A: {
      AC: "x...x...x...x...",
      BD: "x.......x.x.....",
      SD: "....x.......x...",
      CH: "x.x.x.x.x.x.x.x."
    },
    B: {
      AC: "x...x...x...x...",
      BD: "x.......x.x..x..",
      SD: "....x.......x.xx",
      CH: "..x.x.x.x.x.x.x.",
      CY: "x..............."
    }
  },
  {
    key: "house",
    label: "4 つ打ち（ハウス）",
    desc: "キックが 4 つ並び、裏拍でオープンハイハット、2・4 拍目にクラップ",
    tempo: 124,
    inst: { 0: { level: 45 }, 1: { tone: 30, decay: 70 }, 7: { selector: 1, level: 70 }, 10: { decay: 35, level: 65 }, 11: { level: 55 } },
    A: {
      AC: "x...x...x...x...",
      BD: "x...x...x...x...",
      CP: "....x.......x...",
      OH: "..x...x...x...x.",
      CH: ".x.x.x.x.x.x.x.x"
    },
    B: {
      AC: "x...x...x...x...",
      BD: "x...x...x...x..x",
      CP: "....x.......x.x.",
      OH: "..x...x...x...x.",
      CH: ".x.x.x.x.x.x.x.x",
      RS: "...x.......x...."
    }
  },
  {
    key: "hiphop",
    label: "ヒップホップ",
    desc: "ゆっくりめ。キックがずれて入り、スネアは 2・4 拍目。808 のキックを長く伸ばしています",
    tempo: 90,
    inst: { 0: { level: 50 }, 1: { tone: 20, decay: 90, level: 85 }, 2: { tone: 60, snappy: 40 }, 11: { level: 60 } },
    A: {
      AC: "x.......x.......",
      BD: "x......x..x.....",
      SD: "....x.......x...",
      CH: "x.x.x.x.x.x.x.xx"
    },
    B: {
      AC: "x.......x.......",
      BD: "x......x..x.x...",
      SD: "....x.......x...",
      CH: "x.x.x.x.x.x.x...",
      OH: "..............x."
    }
  },
  {
    key: "electro",
    label: "エレクトロ",
    desc: "808 らしい跳ねたキックとクラップ、カウベルとタムの合いの手",
    tempo: 112,
    inst: { 0: { level: 50 }, 1: { tone: 35, decay: 75 }, 3: { selector: 1, tuning: 40 }, 4: { selector: 1, tuning: 50 }, 5: { selector: 1, tuning: 65 }, 7: { selector: 1 }, 8: { level: 55 } },
    A: {
      AC: "x.....x...x.....",
      BD: "x.....x...x.....",
      CP: "....x.......x...",
      CH: "x.xxx.xxx.xxx.xx",
      CB: "..x.....x..x...."
    },
    B: {
      AC: "x.....x...x.....",
      BD: "x.....x...x..x..",
      CP: "....x.......x...",
      CH: "x.xxx.xxx.xx....",
      HT: "............x...",
      MT: ".............x..",
      LT: "..............x."
    }
  },
  {
    key: "bossa",
    label: "ボサノバ",
    desc: "クラベスのリズム（3-2）とマラカスの細かい刻み、コンガ",
    tempo: 128,
    inst: { 0: { level: 40 }, 1: { tone: 50, decay: 40, level: 70 }, 3: { selector: 0, tuning: 45, level: 60 }, 5: { selector: 0, tuning: 55, level: 60 }, 6: { selector: 0, level: 65 }, 7: { selector: 0, level: 45 } },
    A: {
      AC: "x...x...x...x...",
      BD: "x..xx..xx..xx..x",
      CL: "x..x..x...x.x...",
      MA: "xxxxxxxxxxxxxxxx",
      HC: "..x...x.....x.x.",
      LC: "........x......."
    },
    B: {
      AC: "x...x...x...x...",
      BD: "x..xx..xx..xx..x",
      CL: "..x.x...x..x..x.",
      MA: "xxxxxxxxxxxxxxxx",
      HC: "..x...x...x.x...",
      LC: "....x.......x..."
    }
  },
  {
    key: "conga",
    label: "コンガとカウベル（ラテン）",
    desc: "3 つのコンガが左右に分かれて鳴ります。立体音響で位置がわかりやすい例",
    tempo: 108,
    inst: { 0: { level: 45 }, 1: { level: 65, decay: 35 }, 3: { selector: 0, tuning: 35 }, 4: { selector: 0, tuning: 50 }, 5: { selector: 0, tuning: 70 }, 8: { level: 60 }, 7: { selector: 0, level: 40 } },
    A: {
      AC: "x.......x.......",
      BD: "x.......x.......",
      HC: "..x.x.....x.x...",
      MC: "...x..x....x..x.",
      LC: "x.......x......x",
      CB: "x.x.x.x.x.x.x.x.",
      MA: "x.x.x.x.x.x.x.x."
    },
    B: {
      AC: "x.......x.......",
      BD: "x.......x.....x.",
      HC: "..x.x.x...x.x.x.",
      MC: "...x...x...x...x",
      LC: "x.....x.x.......",
      CB: "x.xx.xx.x.xx.xx.",
      MA: "x.x.x.x.x.x.x.x."
    }
  }
];

// サンプルを 808 の保存形式（STATE_LOAD で読める形）にする
export function buildSampleState(sample) {
  const steps = { ...initialState.steps };
  for (const k of Object.keys(steps)) steps[k] = false;
  const instrumentState = JSON.parse(JSON.stringify(initialState.instrumentState));
  const selectors = {};
  for (const [variation, rows] of [[A_VARIATION, sample.A], [B_VARIATION, sample.B]]) {
    for (const [name, pattern] of Object.entries(rows)) {
      const idx = INDEX[name];
      if (idx >= 3 && idx <= 7) selectors[idx] = SELECTOR0.has(name) ? 0 : 1;
      for (let s = 0; s < 16; s++) {
        steps[stepKey(0, idx, FIRST_PART, variation, s)] = pattern[s] === "x";
      }
    }
  }
  for (const [idx, sel] of Object.entries(selectors)) instrumentState[idx].selector = sel;
  for (const [idx, v] of Object.entries(sample.inst || {})) Object.assign(instrumentState[idx], v);
  return {
    instrumentState,
    patternLengths: { ...initialState.patternLengths },
    steps,
    masterVolume: 85,
    tempo: sample.tempo,
    fineTempo: 0
  };
}

// いまのパターンに何か入っているか（上書きの確認用）
export function hasAnySteps(steps) {
  for (const k in steps) if (steps[k]) return true;
  return false;
}

// ---- 全部入り（MANUAL PLAY 用）----
// パターン 1〜6 に上のサンプルを 1 つずつ、フィルイン 1〜4（パターン 13〜16）にフィルインを入れる。
// テンポと楽器のつまみ（音色・コンガ/タムなどの切り替え）は全パターン共通なので、
// コンガ・リムショット・クラップに統一し、タム → コンガ、クラベス → リムショット、マラカス → クローズドハイハットに置き換える。
const ALL_REMAP = { LT: "LC", MT: "MC", HT: "HC", CL: "RS", MA: "CH" };

export const FILLS = [
  {
    label: "スネアのロール",
    rows: {
      AC: "x...x...x...xxxx",
      BD: "x...............",
      SD: "....x.x.xxxxxxxx"
    }
  },
  {
    label: "コンガの駆け下り",
    rows: {
      AC: "x.......x.......",
      BD: "x...............",
      HC: "x.x.x.x.........",
      MC: "........x.x.....",
      LC: "............x.x.",
      CH: "x.x.x.x.x.x.x.x."
    }
  },
  {
    label: "シンバルとブレイク",
    rows: {
      AC: "x...............",
      CY: "x...............",
      BD: "x.....x...x.....",
      CP: "....x.......x...",
      OH: "..x...x...x...x."
    }
  },
  {
    label: "クラップの盛り上げ",
    rows: {
      AC: "x...x...x...xxxx",
      BD: "x...x...x...x...",
      CP: "x.x.x.x.xxxxxxxx"
    }
  }
];

export const ALL_SAMPLES_TEMPO = 118;

export function buildAllSamplesState() {
  const steps = { ...initialState.steps };
  for (const k of Object.keys(steps)) steps[k] = false;
  const put = (pattern, variation, rows) => {
    for (const [rawName, line] of Object.entries(rows)) {
      const idx = INDEX[ALL_REMAP[rawName] || rawName];
      for (let s = 0; s < 16; s++) {
        const key = stepKey(pattern, idx, FIRST_PART, variation, s);
        if (line[s] === "x") steps[key] = true; // 置き換えで重なった楽器（マラカス → ハイハット）は OR
      }
    }
  };
  SAMPLES.forEach((sample, i) => {
    put(i, A_VARIATION, sample.A);
    put(i, B_VARIATION, sample.B);
  });
  FILLS.forEach((fill, i) => {
    put(12 + i, A_VARIATION, fill.rows);
    put(12 + i, B_VARIATION, fill.rows);
  });
  const instrumentState = JSON.parse(JSON.stringify(initialState.instrumentState));
  Object.assign(instrumentState[0], { level: 50 });
  Object.assign(instrumentState[1], { tone: 35, decay: 60 });
  Object.assign(instrumentState[2], { tone: 50, snappy: 50 });
  Object.assign(instrumentState[3], { selector: 0, tuning: 40, level: 65 });
  Object.assign(instrumentState[4], { selector: 0, tuning: 50, level: 65 });
  Object.assign(instrumentState[5], { selector: 0, tuning: 65, level: 65 });
  Object.assign(instrumentState[6], { selector: 1, level: 65 });
  Object.assign(instrumentState[7], { selector: 1, level: 70 });
  Object.assign(instrumentState[8], { level: 55 });
  Object.assign(instrumentState[9], { level: 60 });
  Object.assign(instrumentState[10], { level: 65, decay: 40 });
  Object.assign(instrumentState[11], { level: 60 });
  return {
    instrumentState,
    patternLengths: { ...initialState.patternLengths },
    steps,
    masterVolume: 85,
    tempo: ALL_SAMPLES_TEMPO,
    fineTempo: 0
  };
}
