// binaural_lab: パネルの上の状態バー。いまのモード・16 個のボタンの役割・選択中の楽器・次にやることを 1 行で出す。
// つまずきやすい操作をしたときは、短い吹き出し（警告色）で知らせる。
import React from "react";
import { useSelector } from "react-redux";

import { MODE_FIRST_PART, MODE_SECOND_PART, MODE_MANUAL_PLAY } from "store-constants";
import { guideFor, MODE_INFO } from "lab/guide";
import { INSTRUMENT_BY_ID } from "lab/instruments";
import { getBadgePref, setBadgePref, subscribeBadgePref } from "lab/prefs";
import { openTutorial } from "lab/Tutorial";

const isPart = m => m === MODE_FIRST_PART || m === MODE_SECOND_PART;

function useToast() {
  const [toast, setToast] = React.useState(null);
  const timer = React.useRef(null);
  const show = React.useCallback(text => {
    clearTimeout(timer.current);
    setToast(text);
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
  const warn = toast || g.warn;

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
        <button className="lab-status-chip lab-status-tut" onClick={() => openTutorial()}>
          ? チュートリアル
        </button>
        <label className="lab-status-chip" title="つまみやボタンに手順の番号を表示">
          <input type="checkbox" checked={badges} onChange={e => setBadgePref(e.target.checked)} />
          手順の番号
        </label>
      </div>
      <div className={`lab-status-next${warn ? " warn" : ""}`}>
        {warn ? "⚠ " : "次に: "}
        {warn || g.next}
      </div>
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
