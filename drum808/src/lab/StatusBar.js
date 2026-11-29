// binaural_lab: パネルの上の状態バー。いまのモード・16 個のボタンの役割・選択中の楽器・次にやることを 1 行で出す。
// つまずきやすい操作をしたときは、短い吹き出し（警告色）で知らせる。
import React from "react";
import { useSelector, useDispatch } from "react-redux";

import { MODE_FIRST_PART, MODE_SECOND_PART, MODE_MANUAL_PLAY } from "store-constants";
import { guideFor, MODE_INFO } from "lab/guide";
import { INSTRUMENT_BY_ID } from "lab/instruments";
import { getBadgePref, setBadgePref, subscribeBadgePref } from "lab/prefs";
import { openTutorial } from "lab/Tutorial";
import { onStateLoad, onModeChange } from "actionCreators";
import { SAMPLES, FILLS, ALL_SAMPLES_TEMPO, buildSampleState, buildAllSamplesState, hasAnySteps } from "lab/samples";

const isPart = m => m === MODE_FIRST_PART || m === MODE_SECOND_PART;

function useToast() {
  const [toast, setToast] = React.useState(null);
  const timer = React.useRef(null);
  // info = true は警告ではないお知らせ（サンプルを読み込んだ等）
  const show = React.useCallback((text, info = false) => {
    clearTimeout(timer.current);
    setToast({ text, info });
    timer.current = setTimeout(() => setToast(null), 5000);
  }, []);
  return [toast, show];
}

const StatusBar = () => {
  const state = useSelector(s => s);
  const g = guideFor(state);
  const prev = React.useRef(state);
  const [toast, showToast] = useToast();
  const [badges, setBadges] = React.useState(getBadgePref());
  const [showModes, setShowModes] = React.useState(false);
  const [showSamples, setShowSamples] = React.useState(false);
  const dispatch = useDispatch();

  // サンプルを読み込む（いまのパターンは上書きされる）
  const loadSample = async sample => {
    setShowSamples(false);
    if (hasAnySteps(state.steps) &&
      !window.confirm(`サンプル「${sample.label}」を読み込みます。いま入っているパターンは上書きされます（残したいときは、先に左上の保存ボタンでファイルに保存してください）。`)) {
      return;
    }
    let loaded;
    if (sample.key === "all") {
      dispatch(onStateLoad(buildAllSamplesState()));
      dispatch(onModeChange(MODE_MANUAL_PLAY));
      showToast(
        "パターン 1〜6 にサンプル、13〜16 にフィルインを入れ、MODE を MANUAL PLAY にしました。START を押し、鳴っている間に 1〜6 のボタンで次のパターンを予約、13〜16 でフィルインを選んで TAP で入れます。",
        true
      );
      return;
    }
    if (sample.key === "song") {
      const txt = await fetch("static/lab/example.json").then(r => r.text());
      loaded = JSON.parse(txt.replace(/^﻿/, ""));
    } else {
      loaded = buildSampleState(sample);
    }
    dispatch(onStateLoad(loaded));
    showToast(
      sample.key === "song"
        ? "曲の例を読み込みました。MODE を MANUAL PLAY にして START を押すと、パターンを切り替えながら鳴らせます（1st PART のままなら選んだパターンだけ）。"
        : `「${sample.label}」をパターン 1 に読み込みました。START を押すと鳴ります。BASIC VARIATION を AB にすると、A と B を交互に鳴らします。`,
      true
    );
  };
  React.useEffect(() => subscribeBadgePref(setBadges), []);

  // つまずきやすい操作の検出（前の状態との比較）
  React.useEffect(() => {
    const p = prev.current;
    const s = state;
    prev.current = s;
    if (p === s) return;
    if (p.selectedMode !== s.selectedMode && p.playing && !s.playing) {
      showToast("MODE つまみを回したので、再生が止まりました。");
    } else if (isPart(s.selectedMode) && !s.playing && p.selectedPattern !== s.selectedPattern && p.selectedMode === s.selectedMode) {
      showToast(
        `止まっている間、16 個のボタンは「パターン選択」です（パターン ${s.selectedPattern + 1} を選びました）。音を置くには、先に START を押します。`
      );
    } else if (s.selectedMode === MODE_MANUAL_PLAY && s.playing && p.selectedPlayPattern !== s.selectedPlayPattern) {
      showToast(`パターン ${s.selectedPlayPattern + 1} を予約しました。今のパターンが終わると切り替わります。`);
    }
  }, [state, showToast]);

  const inst = INSTRUMENT_BY_ID[state.selectedInstrumentTrack];
  const warn = (toast && !toast.info ? toast.text : null) || g.warn;
  const info = toast && toast.info ? toast.text : null;

  return (
    <div className="lab-status">
      <div className="lab-status-chips">
        <button className="lab-status-chip" onClick={() => setShowModes(v => !v)} title="MODE つまみの各位置の意味">
          MODE: <b>{g.modeLabel}</b>（{g.modeDesc}）▾
        </button>
        <span className="lab-status-chip">
          16 個のボタン = <b>{g.buttonsRole}</b>
        </span>
        {isPart(g.mode) && inst && (
          <span className="lab-status-chip" style={{ "--inst": inst.color }}>
            <span className="lab-dot" /> 楽器: <b>{g.instrumentLabel}</b>
          </span>
        )}
        {g.patternLabel && <span className="lab-status-chip">{g.patternLabel}</span>}
        <button className="lab-status-chip lab-status-sample" onClick={() => setShowSamples(v => !v)} title="すぐ鳴らせるリズムを読み込む">
          ♪ サンプル ▾
        </button>
        <button className="lab-status-chip lab-status-tut" onClick={() => openTutorial()}>
          ? チュートリアル
        </button>
        <label className="lab-status-chip" title="つまみやボタンに手順の番号を表示">
          <input type="checkbox" checked={badges} onChange={e => setBadgePref(e.target.checked)} />
          手順の番号
        </label>
      </div>
      <div className={`lab-status-next${warn ? " warn" : info ? " info" : ""}`}>
        {warn ? "⚠ " : info ? "♪ " : "次に: "}
        {warn || info || g.next}
      </div>
      {showSamples && (
        <div className="lab-status-modes lab-status-samples">
          {[
            {
              key: "all",
              label: "★ 全部入り（MANUAL PLAY 用）",
              desc: `パターン 1〜6 に下の 6 つ、フィルイン 1〜4 に「${FILLS.map(f => f.label).join("」「")}」。テンポは共通`,
              tempo: ALL_SAMPLES_TEMPO
            },
            ...SAMPLES.map((s, i) => ({ ...s, label: `${s.label}`, desc: `${s.desc}（全部入りではパターン ${i + 1}）` })),
            { key: "song", label: "曲の例（io-808 付属・12 パターン＋フィルイン）", desc: "MANUAL PLAY でパターンを切り替えながら鳴らす例", tempo: 111 }].map(s => (
            <button key={s.key} type="button" onClick={() => loadSample(s)}>
              <b>{s.label}</b>
              <span className="lab-muted">（{s.tempo} BPM）{s.desc}</span>
            </button>
          ))}
          <div className="lab-hint">読み込むと、いまのパターンは上書きされます。読み込んだら START を押すだけで鳴ります。</div>
        </div>
      )}
      {showModes && (
        <div className="lab-status-modes" onClick={() => setShowModes(false)}>
          {Object.entries(MODE_INFO).map(([m, info]) => (
            <div key={m} className={Number(m) === g.mode ? "on" : ""}>
              <b>{info.label}</b> — {info.desc}
            </div>
          ))}
          <div className="lab-hint">MODE つまみを回すと、再生は止まります。</div>
        </div>
      )}
    </div>
  );
};

export default StatusBar;
