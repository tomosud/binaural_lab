// binaural_lab: 808 のパネルの下に置く追加の画面（空間の配置など）
import React from "react";

import SpatialView from "lab/SpatialView";
import Overview from "lab/Overview";
import * as spatial from "lab/spatialState";

// 動作確認用
window.__labSpatial = spatial;

const LabDock = () => (
  <div className="lab-dock">
    <Overview />
    <SpatialView />
  </div>
);

export default LabDock;
