// binaural_lab: 全楽器の一覧（12 行 × 16 ステップ）。
//
// 808 は INSTRUMENT-SELECT のつまみで選んだ楽器の分しか 16 個のボタンに出ない。
// ここでは全楽器を一度に見せ、どれがどこで鳴るかを一目で分かるようにする。
// - 行の名前を押す → INSTRUMENT-SELECT のつまみがその楽器へ回る（808 の操作と同じ結果）
// - マスを押す → その楽器・そのステップを直接オン/オフ（つまみを回さずに打ち込める近道）
// - 再生中は今のステップの列が光り、鳴った楽器の行が光る

import React from "react";
import { useSelector, useDispatch } from "react-redux";

import { onInstrumentTrackChange } from "actionCreators";
import { getSteps } from "selectors/common";
import { MODE_MANUAL_PLAY, FIRST_PART, A_VARIATION } from "store-constants";

import { INSTRUMENTS, instrumentName } from "lab/instruments";
import { viewSelector, keyFor } from "lab/selectors";
import { useTriggerFlash } from "lab/flash";

const PATTERN_NAMES = n => (n < 12 ? `ベーシック・リズム ${n + 1}` : `イントロ/フィルイン ${n - 11}`);

const Row = React.memo(({ inst, name, cells, length, selected, playStep, onPickRow, onToggle }) => {
  const flashRef = useTriggerFlash(inst.id, gain => [
    { backgroundColor: `${inst.color}${gain > 0.9 ? "66" : "44"}` },
    { backgroundColor: "transparent" }
  ]);
  return (
    <div ref={flashRef} className={`lab-ov-row${selected ? " selected" : ""}`} style={{ "--inst": inst.color }}>
      <button className="lab-ov-name" onClick={() => onPickRow(inst.id)} title={`${inst.desc}（押すと INSTRUMENT-SELECT がこの楽器になります）`}>
        <span className="lab-dot" />
        <span className="lab-ov-abbr">{inst.abbr}</span>
        <span className="lab-ov-full">{name}</span>
      </button>
      {cells.map((on, s) => (
        <button
          key={s}
          className={`lab-ov-cell${on ? " on" : ""}${s >= length ? " out" : ""}${s === playStep ? " now" : ""}${s % 4 === 0 ? " beat" : ""}`}
          onClick={() => onToggle(inst.id, s)}
          aria-label={`${name} ステップ ${s + 1}${on ? "（オン）" : ""}`}
        />
      ))}
    </div>
  );
});

const Overview = () => {
  const view = useSelector(viewSelector);
  const steps = useSelector(getSteps);
  const instrumentState = useSelector(state => state.instrumentState);
  const dispatch = useDispatch();
  const [msg, setMsg] = React.useState("");

  const onPickRow = React.useCallback(id => dispatch(onInstrumentTrackChange(id)), [dispatch]);
  const onToggle = React.useCallback(
    (id, s) => {
      if (view.mode === MODE_MANUAL_PLAY) {
        setMsg("MANUAL PLAY（曲の再生）中は打ち込めません。MODE つまみを 1st PART か 2nd PART にしてください。");
        return;
      }
      if (s >= view.length) {
        setMsg(`このパートの長さは ${view.length} ステップです。長くするには CLEAR ボタンを 16 番のボタンへドラッグします。`);
        return;
      }
      setMsg("");
      dispatch({ type: "LAB_TOGGLE_STEP", payload: keyFor(view, id, s) });
    },
    [dispatch, view]
  );

  const playStep = view.showPlayhead ? view.currentStep : -1;
  const partLabel = view.part === FIRST_PART ? "1st PART" : "2nd PART";
  const varLabel = view.variation === A_VARIATION ? "A" : "B";

  return (
    <div className="lab-card lab-overview">
      <div className="lab-card-head">
        <h2>全部の楽器</h2>
        <span className="lab-muted">
          {PATTERN_NAMES(view.pattern)} ／ {partLabel} ／ バリエーション {varLabel} ／ 長さ {view.length}
          {view.playing ? " ／ 再生中" : ""}
        </span>
      </div>
      <div className="lab-ov-grid">
        <div className="lab-ov-row lab-ov-header">
          <span className="lab-ov-name" />
          {Array.from({ length: 16 }, (_, s) => (
            <span key={s} className={`lab-ov-num${s % 4 === 0 ? " beat" : ""}${s === playStep ? " now" : ""}`}>
              {s % 4 === 0 ? `${s / 4 + 1}拍` : s + 1}
            </span>
          ))}
        </div>
        {INSTRUMENTS.map(inst => {
          const cells = [];
          for (let s = 0; s < 16; s++) cells.push(!!steps[keyFor(view, inst.id, s)]);
          return (
            <Row
              key={inst.id}
              inst={inst}
              name={instrumentName(inst.id, instrumentState)}
              cells={cells}
              length={view.length}
              selected={inst.id === view.selectedInstrument}
              playStep={playStep}
              onPickRow={onPickRow}
              onToggle={onToggle}
            />
          );
        })}
      </div>
      <div className="lab-hint">
        {msg ||
          "名前を押すと 808 の INSTRUMENT-SELECT がその楽器に回ります。マスを押すと、つまみを回さずにその楽器を直接置けます（止まっていても置けます）。太線の列が拍の頭です。"}
      </div>
    </div>
  );
};

export default Overview;
