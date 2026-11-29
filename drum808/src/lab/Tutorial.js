// binaural_lab: 画面の中で実際に操作しながら進むチュートリアル（全 9 章）。
//
// - 対象のつまみやボタンを明るい枠で囲み、まわりを少し暗くする
// - 言われた操作をすると（808 の状態が条件を満たすと）自動で次へ進む。条件のない手順は「次へ」で進む
// - 進み具合は保存され、メニューから章を選んでやり直せる
// 練習には「パターン 12」を使う（必要なら空にしてから始める）。

import React from "react";
import { useSelector, useDispatch } from "react-redux";

import { onStateLoad } from "actionCreators";
import { stepKey, patternLengthKey } from "helpers";
import {
  ACCENT,
  BASS_DRUM,
  SNARE_DRUM,
  CLSD_HIHAT,
  MODE_PATTERN_CLEAR,
  MODE_FIRST_PART,
  MODE_SECOND_PART,
  MODE_MANUAL_PLAY,
  FIRST_PART,
  SECOND_PART,
  A_VARIATION
} from "store-constants";

import { getSpatialState, subscribeSpatial } from "lab/spatialState";
import { getPref, setPref } from "lab/prefs";

const P = 11; // 練習用のパターン（ボタンの 12 番）
const has = (s, inst, step, part = FIRST_PART) => !!s.steps[stepKey(P, inst, part, A_VARIATION, step)];
const anyIn = (s, part) => Object.keys(s.steps).some(k => s.steps[k] && k.startsWith(`PATTERN_${P}-`) && k.includes(`-${part}-`));

// パネル上の位置（パネル左上からのピクセル。io-808 の固定レイアウトで測った値）
const PANEL = {
  mode: [8, 108, 110, 104],
  instrument: [168, 102, 122, 130],
  clear: [40, 236, 58, 54],
  start: [28, 724, 138, 72],
  tap: [1268, 700, 80, 96],
  bd: [404, 52, 92, 300],
  accent: [314, 52, 92, 300],
  variation: [28, 588, 116, 66],
  tempo: [0, 378, 150, 145],
  volume: [1262, 418, 116, 116]
};

// target: { panel: キー } | { steps: [ステップ番号...] } | { selector: CSS }
export const CHAPTERS = [
  {
    title: "1. まず音を聞く",
    steps: [
      {
        text: "これは 808 というリズムマシンを、ブラウザで再現したものです。まず、用意された例のパターンを鳴らしてみましょう。\n（例を読み込むと、いまの打ち込みは上書きされます。残したい場合は、左上の保存ボタンで先に保存してください）",
        action: "loadExample"
      },
      {
        text: "左下の START を押してください。",
        target: { panel: "start" },
        check: s => s.playing
      },
      {
        text: "鳴りましたか？ 下の 16 個のボタンの光が、左から右へ順に進んでいくのが「いまの位置」です。\nもう一度 START（STOP）を押して止めてください。",
        target: { panel: "start" },
        check: s => !s.playing
      }
    ]
  },
  {
    title: "2. キックを 4 つ置く",
    steps: [
      {
        text: "練習用に「パターン 12」を使います。下のボタンで、パターン 12 を空にしてから始めましょう。",
        action: "clearPractice"
      },
      {
        text: "① 左上の MODE つまみを「1st PART」に合わせてください（打ち込みのモード）。\nつまみは上下にドラッグすると回ります。",
        target: { panel: "mode" },
        check: s => s.selectedMode === MODE_FIRST_PART
      },
      {
        text: "BASIC VARIATION のスイッチを「A」にしてください（A と B の 2 種類を作れるうちの A を使います）。",
        target: { panel: "variation" },
        check: s => s.basicVariationPosition === 0
      },
      {
        text: "② 止まっている間、16 個のボタンは「どのパターンを編集するか」を選ぶボタンです。12 番を押してください。",
        target: { steps: [11] },
        check: s => !s.playing && s.selectedPattern === P
      },
      {
        text: "③ START を押してください。808 は「再生しながら」打ち込みます。再生中は、16 個のボタンが「音を置く」ボタンに変わります。",
        target: { panel: "start" },
        check: s => s.playing && s.selectedMode === MODE_FIRST_PART && s.selectedPattern === P
      },
      {
        text: "④ INSTRUMENT-SELECT つまみを「BD」（キック）に合わせてください。",
        target: { panel: "instrument" },
        check: s => s.selectedInstrumentTrack === BASS_DRUM
      },
      {
        text: "⑤ 1・5・9・13 番のボタンを押して、キックを 4 つ置いてください。拍の頭ごとに「ドン」と鳴ります。",
        target: { steps: [0, 4, 8, 12] },
        check: s => [0, 4, 8, 12].every(i => has(s, BASS_DRUM, i))
      }
    ]
  },
  {
    title: "3. スネアとハイハットを足す",
    steps: [
      {
        text: "楽器を替えるには INSTRUMENT-SELECT を回します。「SD」（スネア）に合わせてください。\n（ボタンの光は、いま選んでいる楽器の分だけになります。他の楽器は、ボタンの下の小さな色の点で分かります）",
        target: { panel: "instrument" },
        check: s => s.selectedInstrumentTrack === SNARE_DRUM
      },
      {
        text: "5 番と 13 番を押して、スネアを 2 拍目と 4 拍目に置いてください。",
        target: { steps: [4, 12] },
        check: s => has(s, SNARE_DRUM, 4) && has(s, SNARE_DRUM, 12)
      },
      {
        text: "INSTRUMENT-SELECT を「CH」（クローズドハイハット）に合わせてください。",
        target: { panel: "instrument" },
        check: s => s.selectedInstrumentTrack === CLSD_HIHAT
      },
      {
        text: "奇数番（1・3・5・7・9・11・13・15）を押して、ハイハットを刻んでください。",
        target: { steps: [0, 2, 4, 6, 8, 10, 12, 14] },
        check: s => [0, 2, 4, 6, 8, 10, 12, 14].every(i => has(s, CLSD_HIHAT, i))
      },
      {
        text: "パネルの下の「全部の楽器」には、全楽器の打ち込みが一度に出ます。ここのマスを押しても置けます（つまみを回さなくてよい近道）。",
        target: { selector: ".lab-overview" }
      }
    ]
  },
  {
    title: "4. 音色を変える",
    steps: [
      {
        text: "楽器ごとのつまみで音色が変わります。BASS DRUM の列の DECAY（余韻の長さ）を回してみてください。再生中ならすぐ変わります。",
        target: { panel: "bd" },
        check: (s, sp, start) => s.instrumentState[BASS_DRUM].decay !== start.instrumentState[BASS_DRUM].decay
      },
      {
        text: "TONE は明るさ、LEVEL は音量です。他の楽器も TUNING（音の高さ）や SNAPPY（スネアのザラつき）を変えられます。好きに回してから「次へ」。",
        target: { panel: "bd" }
      },
      {
        text: "テンポは左の TEMPO つまみ、全体の音量は右の MASTER VOLUME です。",
        target: { panel: "tempo" }
      }
    ]
  },
  {
    title: "5. アクセントで強弱を付ける",
    steps: [
      {
        text: "INSTRUMENT-SELECT を「AC」（アクセント）に合わせてください。アクセントは音が出ません。置いたステップで、他の楽器が強く鳴ります。",
        target: { panel: "instrument" },
        check: s => s.selectedInstrumentTrack === ACCENT
      },
      {
        text: "再生中に 1 番と 9 番を押して、アクセントを置いてください。",
        target: { steps: [0, 8] },
        check: s => has(s, ACCENT, 0) && has(s, ACCENT, 8)
      },
      {
        text: "ACCENT 列の LEVEL を上げるほど、アクセントのないステップが小さくなり、強弱の差が大きくなります。",
        target: { panel: "accent" }
      }
    ]
  },
  {
    title: "6. 32 ステップにする（2nd PART）",
    steps: [
      {
        text: "1 つのパターンは、前半（1st PART）と後半（2nd PART）を合わせて最大 32 ステップです。MODE つまみを「2nd PART」に合わせてください。",
        target: { panel: "mode" },
        check: s => s.selectedMode === MODE_SECOND_PART
      },
      {
        text: "MODE を回すと再生が止まります。12 番が選ばれていることを確かめて、START を押してください。",
        target: { panel: "start" },
        check: s => s.playing && s.selectedMode === MODE_SECOND_PART && s.currentPattern === P
      },
      {
        text: "後半の長さは最初 0 なので、まだ前半しか鳴りません。左の赤い CLEAR ボタンを、16 番のボタンまでドラッグしてください。後半が 16 ステップになります。",
        target: { panel: "clear" },
        check: s => (s.patternLengths[patternLengthKey(P, SECOND_PART)] || 0) > 0
      },
      {
        text: "後半に好きな楽器を置いてみてください（INSTRUMENT-SELECT で楽器を選んでからボタン）。下の 1st PART / 2nd PART のランプで、いまどちらが鳴っているか分かります。",
        target: { steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] },
        check: s => anyIn(s, SECOND_PART)
      }
    ]
  },
  {
    title: "7. 曲にする（MANUAL PLAY）",
    steps: [
      {
        text: "作ったパターンを並べて曲にします。MODE つまみを「MANUAL PLAY」に合わせてください。",
        target: { panel: "mode" },
        check: s => s.selectedMode === MODE_MANUAL_PLAY
      },
      {
        text: "このモードでは、1〜12 のボタンで流すパターン、13〜16 でフィルインを選びます。12 番を押してから START を押してください。",
        target: { panel: "start" },
        check: s => s.playing && s.selectedMode === MODE_MANUAL_PLAY
      },
      {
        text: "再生中に 1〜12 を押すと、今のパターンが終わったところで切り替わります（予約）。右の TAP を押すと、フィルインが 1 回入ります。",
        target: { panel: "tap" },
        check: s => s.fillScheduled
      }
    ]
  },
  {
    title: "8. 消す・保存する",
    steps: [
      {
        text: "パターンを消すには、MODE を「PATTERN CLEAR」にして、16 個のボタンで消すパターンを選び、赤い CLEAR ボタンを押します（BASIC VARIATION の位置の分が消えます）。いまは試さなくて大丈夫です。",
        target: { panel: "clear" }
      },
      {
        text: "打ち込みはブラウザに自動で残ります。ファイルにしたいときは左上の保存ボタン、読み込むときはその左のボタンです。",
        target: { selector: "[data-lab=panel-anchor]" }
      }
    ]
  },
  {
    title: "9. 音を空間に置く",
    steps: [
      {
        text: "ここからはイヤホンで聴いてください。パネルの下の「空間に配置」で、楽器ごとに鳴る場所を決められます。START で 808 を再生してください。\n（MODE が PATTERN CLEAR のままだと START しても鳴りません。1st PART か MANUAL PLAY にしてください）",
        target: { selector: ".lab-spatial" },
        check: s => s.playing
      },
      {
        text: "図の真ん中が自分の頭です（上が前）。BD（赤い丸）をドラッグして、左のほうへ動かしてみてください。キックが左から聞こえるようになります。",
        target: { selector: ".lab-top" },
        check: (s, sp) => sp.positions[BASS_DRUM].y > 0.6
      },
      {
        text: "配置のプリセットで「頭の周りを囲む」を押してください。11 個の楽器が、頭の周りに等間隔で並びます。",
        target: { selector: ".lab-spatial-side .lab-section" },
        check: (s, sp) => sp.preset === "circle"
      },
      {
        text: "右上の「空間化」のチェックを外すと、元の 808 と同じまん中の音に戻ります。外してから、もう一度付けて聴き比べてください。",
        target: { selector: ".lab-spatial .lab-card-head" },
        check: (s, sp, start, mem) => {
          if (!sp.enabled) mem.wasOff = true;
          return mem.wasOff && sp.enabled;
        }
      },
      {
        text: "Web カメラがあれば「カメラで頭部追跡」も試せます。頭を回しても音が部屋に留まり、頭の外で鳴っているように聞こえやすくなります。これでチュートリアルは終わりです。",
        target: { selector: ".lab-spatial-side .lab-section:last-child" }
      }
    ]
  }
];

// ---- 開閉（状態バーやフッターから呼ぶ）----
const openers = new Set();
export function openTutorial(chapter) {
  for (const f of openers) f(chapter);
}

function targetRect(target) {
  if (!target) return null;
  if (target.panel) {
    const a = document.querySelector("[data-lab=panel-anchor]");
    if (!a) return null;
    const r = a.getBoundingClientRect();
    const [x, y, w, h] = PANEL[target.panel];
    return { left: r.left + x, top: r.top + y, width: w, height: h };
  }
  if (target.steps) {
    const all = document.querySelectorAll("[data-lab=step]");
    let box = null;
    for (const i of target.steps) {
      const el = all[i];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      box = box
        ? {
            left: Math.min(box.left, r.left),
            top: Math.min(box.top, r.top),
            right: Math.max(box.right, r.right),
            bottom: Math.max(box.bottom, r.bottom)
          }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    return box && { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top };
  }
  const el = document.querySelector(target.selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function scrollToTarget(target) {
  const r = targetRect(target);
  if (!r) return;
  const margin = 80;
  if (r.top < margin || r.top + r.height > window.innerHeight - margin) {
    window.scrollTo({ top: window.scrollY + r.top - Math.max(margin, (window.innerHeight - r.height) / 2), behavior: "smooth" });
  }
}

const Tutorial = () => {
  const dispatch = useDispatch();
  const s = useSelector(st => st);
  const [open, setOpen] = React.useState(false);
  const [pos, setPos] = React.useState(() => getPref("tutorialPos", { c: 0, i: 0 }));
  const [done, setDone] = React.useState(false);
  const [menu, setMenu] = React.useState(false);
  const [busy, setBusy] = React.useState("");
  const [, force] = React.useReducer(x => x + 1, 0);
  const startState = React.useRef(s);
  const mem = React.useRef({});
  const ringRef = React.useRef(null);
  const [seen, setSeen] = React.useState(() => getPref("tutorialSeen", false));

  const chapter = CHAPTERS[pos.c];
  const step = chapter.steps[pos.i];

  React.useEffect(() => {
    const f = c => {
      setOpen(true);
      setSeen(true);
      setPref("tutorialSeen", true);
      if (typeof c === "number") go({ c, i: 0 });
    };
    openers.add(f);
    return () => openers.delete(f);
  });
  React.useEffect(() => subscribeSpatial(() => force()), []);

  const go = React.useCallback(p => {
    setPos(p);
    setPref("tutorialPos", p);
    setDone(false);
    setMenu(false);
    mem.current = {};
  }, []);

  const next = React.useCallback(() => {
    const ch = CHAPTERS[pos.c];
    if (pos.i + 1 < ch.steps.length) go({ c: pos.c, i: pos.i + 1 });
    else if (pos.c + 1 < CHAPTERS.length) go({ c: pos.c + 1, i: 0 });
    else {
      setOpen(false);
      go({ c: 0, i: 0 });
    }
  }, [pos, go]);
  const back = () => {
    if (pos.i > 0) go({ c: pos.c, i: pos.i - 1 });
    else if (pos.c > 0) go({ c: pos.c - 1, i: CHAPTERS[pos.c - 1].steps.length - 1 });
  };

  // 手順に入ったときの状態（「つまみを回した」の判定用）と、対象へのスクロール
  React.useEffect(() => {
    if (!open) return;
    startState.current = s;
    const t = setTimeout(() => scrollToTarget(step.target), 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pos]);

  // 条件を満たしたら自動で次へ
  const ok = open && step.check ? step.check(s, getSpatialState(), startState.current, mem.current) : false;
  React.useEffect(() => {
    if (ok && !done) setDone(true);
  }, [ok, done]);
  React.useEffect(() => {
    if (!done) return;
    const t = setTimeout(next, 900);
    return () => clearTimeout(t);
  }, [done, next]);

  // 枠を対象に合わせ続ける（スクロールしても追いかける）
  React.useEffect(() => {
    if (!open) return;
    let raf = 0;
    const loop = () => {
      const el = ringRef.current;
      const r = targetRect(step.target);
      if (el) {
        if (r) {
          el.style.display = "block";
          el.style.left = `${r.left - 6}px`;
          el.style.top = `${r.top - 6}px`;
          el.style.width = `${r.width + 12}px`;
          el.style.height = `${r.height + 12}px`;
        } else el.style.display = "none";
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [open, step]);

  const runAction = async () => {
    if (step.action === "loadExample") {
      setBusy("読み込み中…");
      try {
        const txt = await fetch("static/lab/example.json").then(r => r.text());
        dispatch(onStateLoad(JSON.parse(txt.replace(/^﻿/, ""))));
        setBusy("");
        next();
      } catch (e) {
        setBusy(`読み込めませんでした: ${e.message}`);
      }
    } else if (step.action === "clearPractice") {
      dispatch({ type: "LAB_CLEAR_PATTERN", payload: P });
      next();
    }
  };

  if (!open) {
    if (seen) return null;
    return (
      <div className="lab-tut-invite">
        はじめてですか？ 実際に操作しながら覚える
        <button className="lab-chip on" onClick={() => openTutorial(0)}>
          チュートリアル（約 10 分）
        </button>
        <button
          className="lab-chip"
          onClick={() => {
            setSeen(true);
            setPref("tutorialSeen", true);
          }}
        >
          あとで
        </button>
      </div>
    );
  }

  const r = targetRect(step.target);
  const placeLeft = r && r.left + r.width / 2 > window.innerWidth * 0.55;
  const total = CHAPTERS.reduce((n, c) => n + c.steps.length, 0);
  const index = CHAPTERS.slice(0, pos.c).reduce((n, c) => n + c.steps.length, 0) + pos.i + 1;

  return (
    <>
      <div ref={ringRef} className="lab-tut-ring" />
      <div className={`lab-tut${placeLeft ? " left" : ""}`}>
        <div className="lab-tut-head">
          <button className="lab-tut-title" onClick={() => setMenu(m => !m)} title="章を選ぶ">
            {chapter.title} ▾
          </button>
          <span className="lab-muted">
            {index} / {total}
          </span>
          <button className="lab-tut-close" onClick={() => setOpen(false)} title="閉じる（続きから再開できます）">
            ×
          </button>
        </div>
        {menu && (
          <div className="lab-tut-menu">
            {CHAPTERS.map((c, k) => (
              <button key={k} className={k === pos.c ? "on" : ""} onClick={() => go({ c: k, i: 0 })}>
                {c.title}
              </button>
            ))}
          </div>
        )}
        <div className="lab-tut-text">
          {step.text.split("\n").map((line, k) => (
            <p key={k}>{line}</p>
          ))}
        </div>
        {busy && <div className="lab-hint">{busy}</div>}
        <div className="lab-tut-foot">
          <button className="lab-chip" onClick={back} disabled={pos.c === 0 && pos.i === 0}>
            戻る
          </button>
          {step.action === "loadExample" && (
            <>
              <button className="lab-chip on" onClick={runAction}>
                例を読み込む
              </button>
              <button className="lab-chip" onClick={next}>
                いまの打ち込みのまま進む
              </button>
            </>
          )}
          {step.action === "clearPractice" && (
            <>
              <button className="lab-chip on" onClick={runAction}>
                パターン 12 を空にする
              </button>
              <button className="lab-chip" onClick={next}>
                空にしないで進む
              </button>
            </>
          )}
          {!step.action && step.check && (
            <span className={`lab-tut-wait${done ? " ok" : ""}`}>{done ? "✓ できました" : "操作を待っています…"}</span>
          )}
          {!step.action && (
            <button className={`lab-chip${step.check ? "" : " on"}`} onClick={next}>
              {step.check ? "とばす" : pos.c === CHAPTERS.length - 1 && pos.i === chapter.steps.length - 1 ? "終わる" : "次へ"}
            </button>
          )}
        </div>
      </div>
    </>
  );
};

export default Tutorial;
