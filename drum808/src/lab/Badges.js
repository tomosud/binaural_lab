// binaural_lab: 808 のパネルに重ねる手順の番号（①〜⑥）。いまやるべき番号だけが光る。
// 座標はパネル（1400 × 880、ヘッダー込み）の左上からのピクセル。io-808 の固定レイアウトに合わせて測った値
import React from "react";
import { useSelector } from "react-redux";

import { BADGES, guideFor } from "lab/guide";
import { getBadgePref, subscribeBadgePref } from "lab/prefs";

const POS = {
  mode: [6, 150],
  instrument: [172, 112],
  clear: [26, 250],
  start: [10, 742],
  pattern: [292, 716],
  steps: [1205, 716]
};

// つまみの周りは文字が詰まっているので、番号だけにする（説明は状態バーとツールチップ）
const NO_LABEL = new Set(["mode", "instrument"]);

const Badges = () => {
  const state = useSelector(s => s);
  const [on, setOn] = React.useState(getBadgePref());
  React.useEffect(() => subscribeBadgePref(setOn), []);
  // チュートリアルが位置の基準に使う目印（番号を消していても置く）
  const anchor = <div data-lab="panel-anchor" style={{ position: "absolute", left: 0, top: 0, width: 1, height: 1 }} />;
  if (!on) return anchor;
  const g = guideFor(state);
  return (
    <div className="lab-badges">
      {anchor}
      {BADGES.map(b => {
        const active = g.active.includes(b.key);
        if (b.key === "clear" && !active) return null; // CLEAR は必要なときだけ
        const [x, y] = POS[b.key];
        return (
          <div
            key={b.key}
            className={`lab-badge${active ? " active" : ""}`}
            style={{ left: x, top: y }}
            title={`${b.n}. ${b.label} — ${b.tip}`}
          >
            {b.n}
            {active && !NO_LABEL.has(b.key) && <span className="lab-badge-label">{b.label}</span>}
          </div>
        );
      })}
    </div>
  );
};

export default Badges;
