// binaural_lab: 808 のパネルの下に置く追加の画面（空間の配置など）
import React from "react";

import SpatialView from "lab/SpatialView";
import Overview from "lab/Overview";
import * as spatial from "lab/spatialState";

// 動作確認用
window.__labSpatial = spatial;

// 文字の選択を始めさせない（つまみをドラッグしたときなどに、パネルの文字が青く選択されるのを防ぐ）。
// CSS の user-select: none だけだと、選択できる所から始めたドラッグがパネルまで伸びることがある
document.addEventListener("selectstart", e => {
  const t = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement;
  if (t && t.closest("input, textarea, [contenteditable]")) return;
  e.preventDefault();
});

const LabDock = () => (
  <div className="lab-dock">
    <Overview />
    <SpatialView />
  </div>
);

export default LabDock;
