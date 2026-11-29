// binaural_lab: 空間の見下ろし図と、楽器の配置の操作。
//
// 図の向き: 上 = 前、左 = 左（聴く人の頭が中心）。
// - 楽器の丸をドラッグすると方向と距離が変わる。丸の上でホイールを回すと高さが変わる
// - 鳴った瞬間に、その楽器から波紋が広がる（音が耳に届く時刻に合わせる）
// - 丸の大きさ = 高さ（上にあるほど大きい）。明るさ = いまの音量
// - 頭の向き（手動または頭部追跡）も図の頭に反映する

import React from "react";
import { useSelector } from "react-redux";

import { INSTRUMENT_BY_ID, instrumentName } from "lab/instruments";
import {
  DRUM_IDS,
  PRESETS,
  getSpatialState,
  subscribeSpatial,
  setPosition,
  applyPreset,
  setEnabled,
  setHead,
  setSelected,
  setOrbit,
  stepOrbits,
  toPolar
} from "lab/spatialState";
import { currentLabOutput, onTrigger, applyLabEq } from "lab/output";

const ROOM = { W: 10, D: 9, lx: 5, ly: 4.5 }; // worklet の既定の部屋と同じ
const SCALES = [
  { label: "3 m", r: 3 },
  { label: "6 m", r: 6 },
  { label: "12 m", r: 12 }
];
const DEG = Math.PI / 180;
const LAB_BASE = new URL("../", document.baseURI);

function useSpatial() {
  const [, force] = React.useReducer(x => x + 1, 0);
  React.useEffect(() => subscribeSpatial(() => force()), []);
  return getSpatialState();
}

// ---- 描画 ----
function drawTop(ctx, w, h, view) {
  const { st, viewR, ripples, levels, names, hover, now } = view;
  const cx = w / 2;
  const cy = h / 2;
  const scale = (Math.min(w, h) / 2 - 14) / viewR;
  const toScreen = p => [cx - p.y * scale, cy - p.x * scale];

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#15171a";
  ctx.fillRect(0, 0, w, h);

  // 部屋
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.setLineDash([4, 4]);
  const [rx0, ry0] = toScreen({ x: ROOM.W - ROOM.lx, y: ROOM.D - ROOM.ly });
  const [rx1, ry1] = toScreen({ x: -ROOM.lx, y: -ROOM.ly });
  ctx.strokeRect(rx0, ry0, rx1 - rx0, ry1 - ry0);
  ctx.setLineDash([]);

  // 距離の同心円
  ctx.font = "11px Helvetica, Arial, sans-serif";
  for (const r of [0.5, 1, 2, 3, 5, 10]) {
    if (r > viewR * 1.05) continue;
    ctx.strokeStyle = r === 1 || r === 3 || r === 10 ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.09)";
    ctx.beginPath();
    ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    ctx.fillText(`${r} m`, cx + 3, cy - r * scale - 3);
  }
  // 前後左右の目安
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.textAlign = "center";
  ctx.fillText("前", cx, 12);
  ctx.fillText("後", cx, h - 4);
  ctx.textAlign = "left";
  ctx.fillText("左", 4, cy + 4);
  ctx.textAlign = "right";
  ctx.fillText("右", w - 4, cy + 4);
  ctx.textAlign = "left";

  // 頭（yaw: 左向きが正 → 画面では反時計回り）
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-st.head.yaw);
  ctx.fillStyle = "#d9d9d9";
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath(); // 鼻
  ctx.moveTo(-5, -9);
  ctx.lineTo(0, -18);
  ctx.lineTo(5, -9);
  ctx.fill();
  ctx.fillRect(-14, -3, 3, 6); // 耳
  ctx.fillRect(11, -3, 3, 6);
  ctx.restore();

  // 波紋（音が届いた時刻から 0.6 秒）
  for (const rp of ripples) {
    const age = (now - rp.t) / 600;
    if (age < 0 || age > 1) continue;
    const p = st.positions[rp.id];
    if (!p) continue;
    const [sx, sy] = toScreen(p);
    const inst = INSTRUMENT_BY_ID[rp.id];
    ctx.strokeStyle = inst.color;
    ctx.globalAlpha = (1 - age) * (0.4 + 0.6 * rp.gain);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 10 + age * 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }

  // 楽器（遠い順に描いて、近いものを上に）
  const order = DRUM_IDS.slice().sort((a, b) => {
    const pa = st.positions[a];
    const pb = st.positions[b];
    return pb.z - pa.z;
  });
  for (const id of order.reverse()) {
    const p = st.positions[id];
    const inst = INSTRUMENT_BY_ID[id];
    const [sx, sy] = toScreen(p);
    const rad = 9 + Math.max(-1, Math.min(2, p.z)) * 3; // 高いほど大きい
    const lv = levels ? levels[id] || 0 : 0;
    // 影（高さの目安）
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.beginPath();
    ctx.ellipse(sx + 3, sy + 4, rad, rad * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    // 光（音量）
    if (lv > 0.01) {
      ctx.fillStyle = inst.color;
      ctx.globalAlpha = Math.min(0.6, lv * 1.2);
      ctx.beginPath();
      ctx.arc(sx, sy, rad + 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = inst.color;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();
    if (id === st.selected || id === hover) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = id === st.selected ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, rad + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    ctx.fillStyle = "#111";
    ctx.font = "bold 10px Helvetica, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(inst.abbr, sx, sy + 3.5);
    ctx.textAlign = "left";
    if (id === hover || id === st.selected) {
      ctx.fillStyle = "#fff";
      ctx.font = "12px Helvetica, Arial, sans-serif";
      ctx.fillText(names[id], sx + rad + 6, sy - rad);
    }
  }
}

// 横から見た図: 横 = 水平距離、縦 = 高さ
function drawSide(ctx, w, h, { st, viewR }) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#15171a";
  ctx.fillRect(0, 0, w, h);
  const zMin = -1.5;
  const zMax = 2.5;
  const x0 = 26;
  const sx = r => x0 + (r / viewR) * (w - x0 - 10);
  const sy = z => h - 14 - ((z - zMin) / (zMax - zMin)) * (h - 24);
  ctx.strokeStyle = "rgba(255,255,255,0.15)";
  ctx.beginPath();
  ctx.moveTo(x0, sy(0));
  ctx.lineTo(w - 6, sy(0));
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = "10px Helvetica, Arial, sans-serif";
  ctx.fillText("耳", 4, sy(0) + 3);
  ctx.fillText("+2m", 2, sy(2) + 3);
  ctx.fillText("-1m", 2, sy(-1) + 3);
  ctx.fillStyle = "#d9d9d9";
  ctx.beginPath();
  ctx.arc(x0, sy(0), 6, 0, Math.PI * 2);
  ctx.fill();
  for (const id of DRUM_IDS) {
    const p = st.positions[id];
    const inst = INSTRUMENT_BY_ID[id];
    const r = Math.hypot(p.x, p.y);
    ctx.fillStyle = inst.color;
    ctx.beginPath();
    ctx.arc(sx(Math.min(r, viewR)), sy(Math.max(zMin, Math.min(zMax, p.z))), id === st.selected ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
    if (id === st.selected) {
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    }
  }
}

// ---- 部品 ----
const Slider = ({ label, value, min, max, step, unit, onChange, format }) => (
  <label className="lab-slider">
    <span className="lab-slider-label">{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={e => onChange(Number(e.target.value))}
    />
    <span className="lab-slider-value">
      {format ? format(value) : value}
      {unit}
    </span>
  </label>
);

const SpatialView = () => {
  const st = useSpatial();
  const instrumentState = useSelector(state => state.instrumentState);
  const names = React.useMemo(() => {
    const n = {};
    for (const id of DRUM_IDS) n[id] = instrumentName(id, instrumentState);
    return n;
  }, [instrumentState]);

  const [viewR, setViewR] = React.useState(3);
  const [labStatus, setLabStatus] = React.useState("idle");
  const [tracking, setTracking] = React.useState({ on: false, status: "" });

  const topRef = React.useRef(null);
  const sideRef = React.useRef(null);
  const videoRef = React.useRef(null);
  const trackerRef = React.useRef(null);
  const guideHostRef = React.useRef(null);
  const guideRef = React.useRef(null);

  // イヤホン EQ（binaural_lab 本体の js/eq.js のプリセット。選択はトップページ・Walker と共有）
  const [eqList, setEqList] = React.useState([]);
  const [eqKey, setEqKey] = React.useState("flat");
  const eqModRef = React.useRef(null);
  React.useEffect(() => {
    import(/* webpackIgnore: true */ new URL("js/eq.js", LAB_BASE).href)
      .then(mod => {
        eqModRef.current = mod;
        setEqList(Object.entries(mod.EQ_PRESETS).filter(([k]) => k !== "example"));
        const saved = mod.getSavedEq();
        setEqKey(saved && saved !== "example" ? saved : "flat");
      })
      .catch(err => console.error(err));
  }, []);
  const changeEq = key => {
    setEqKey(key);
    if (eqModRef.current) eqModRef.current.saveEq(key);
    applyLabEq(currentLabOutput(), key);
  };
  const live = React.useRef({ ripples: [], levels: {}, hover: null, drag: null, viewR, names });
  live.current.viewR = viewR;
  live.current.names = names;

  // 発音 → 波紋（音が耳に届く時刻に出す）
  React.useEffect(() => {
    let unsub = null;
    let hooked = null;
    const iv = setInterval(() => {
      const out = currentLabOutput();
      if (out && out !== hooked) {
        if (unsub) unsub();
        hooked = out;
        unsub = onTrigger(out, (id, time, gain) => {
          const lat = (out.ctx.outputLatency || out.ctx.baseLatency || 0) * 1000;
          const t = performance.now() + (time - out.ctx.currentTime) * 1000 + lat;
          const rp = live.current.ripples;
          rp.push({ id, t, gain });
          if (rp.length > 64) rp.splice(0, rp.length - 64);
        });
      }
      if (out) setLabStatus(out.spatial.status);
    }, 250);
    return () => {
      clearInterval(iv);
      if (unsub) unsub();
    };
  }, []);

  // 描画ループ
  React.useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = now => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      stepOrbits(dt);
      const out = currentLabOutput();
      const lv = live.current.levels;
      if (out && out.spatial.levels) {
        DRUM_IDS.forEach((id, i) => {
          const v = out.spatial.levels[i] || 0;
          lv[id] = Math.max(v, (lv[id] || 0) * 0.85);
        });
      }
      const st2 = getSpatialState();
      for (const [ref, fn] of [
        [topRef, drawTop],
        [sideRef, drawSide]
      ]) {
        const c = ref.current;
        if (!c) continue;
        const dpr = window.devicePixelRatio || 1;
        const w = c.clientWidth;
        const h = c.clientHeight;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const g = c.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        fn(g, w, h, {
          st: st2,
          viewR: live.current.viewR,
          ripples: live.current.ripples,
          levels: lv,
          names: live.current.names,
          hover: live.current.hover,
          now
        });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // 図の操作
  const pick = e => {
    const c = topRef.current;
    const rect = c.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const w = rect.width;
    const h = rect.height;
    const scale = (Math.min(w, h) / 2 - 14) / live.current.viewR;
    const world = { x: (h / 2 - py) / scale, y: (w / 2 - px) / scale };
    const s = getSpatialState();
    let best = null;
    let bestD = 18;
    for (const id of DRUM_IDS) {
      const p = s.positions[id];
      const sx = w / 2 - p.y * scale;
      const sy = h / 2 - p.x * scale;
      const d = Math.hypot(sx - px, sy - py);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return { id: best, world };
  };

  const onPointerDown = e => {
    const { id } = pick(e);
    if (id == null) return;
    setSelected(id);
    live.current.drag = id;
    topRef.current.setPointerCapture(e.pointerId);
  };
  const onPointerMove = e => {
    const { id, world } = pick(e);
    live.current.hover = id;
    const drag = live.current.drag;
    if (drag != null) {
      const lim = live.current.viewR;
      setPosition(drag, {
        x: Math.max(-lim, Math.min(lim, world.x)),
        y: Math.max(-lim, Math.min(lim, world.y))
      });
      if (getSpatialState().orbit[drag]) setOrbit(drag, 0);
    }
  };
  const onPointerUp = () => {
    live.current.drag = null;
  };
  const onWheel = e => {
    const { id } = pick(e);
    const target = id != null ? id : null;
    if (target == null) return;
    e.preventDefault();
    const p = getSpatialState().positions[target];
    setSelected(target);
    setPosition(target, { z: Math.max(-1.5, Math.min(2.5, p.z - Math.sign(e.deltaY) * 0.1)) });
  };
  React.useEffect(() => {
    const c = topRef.current;
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  });

  // 頭部追跡（binaural_lab 本体の headtracker.js をそのまま使う）
  const toggleTracking = async () => {
    if (tracking.on) {
      if (trackerRef.current) trackerRef.current.stop();
      trackerRef.current = null;
      if (guideRef.current) guideRef.current.hide();
      if (videoRef.current) videoRef.current.classList.remove("cam-float");
      setTracking({ on: false, status: "" });
      setHead({ yaw: 0, pitch: 0, roll: 0 }, "manual");
      return;
    }
    try {
      const mod = await import(
        /* webpackIgnore: true */ new URL("js/headtracker.js", LAB_BASE).href
      );
      const tracker = new mod.HeadTracker({
        video: videoRef.current,
        onStatus: s => setTracking(t => ({ ...t, status: s })),
        onPose: pose => {
          if (guideRef.current) guideRef.current.update(pose.yaw);
          setHead(pose, "tracking");
        }
      });
      trackerRef.current = tracker;
      setTracking({ on: true, status: "準備中…" });
      await tracker.start();
      // カメラの映像を右下に小さく出す
      import(/* webpackIgnore: true */ new URL("js/cam-preview.js", LAB_BASE).href)
        .then(m => m.setCamPreview(videoRef.current, true))
        .catch(err => console.error(err));
      // 首振りの案内（頭を左右に大きく振ると、正面・真後ろの音が頭の外に出やすくなる）
      if (!guideRef.current && guideHostRef.current) {
        const tg = await import(
          /* webpackIgnore: true */ new URL("js/turn-guide.js", LAB_BASE).href
        );
        tg.installTurnGuideCss();
        guideRef.current = new tg.TurnGuide(guideHostRef.current);
      }
      if (guideRef.current) guideRef.current.start();
    } catch (err) {
      console.error(err);
      trackerRef.current = null;
      setTracking({ on: false, status: `開始できませんでした: ${err.message}` });
    }
  };
  React.useEffect(() => () => trackerRef.current && trackerRef.current.stop(), []);

  const sel = st.selected;
  const selPos = st.positions[sel];
  const pol = toPolar(selPos);
  const inst = INSTRUMENT_BY_ID[sel];
  const setPolar = ({ az = pol.az, dist = Math.hypot(selPos.x, selPos.y) }) => {
    setPosition(sel, { x: dist * Math.cos(az * DEG), y: dist * Math.sin(az * DEG) });
  };
  const horiz = Math.hypot(selPos.x, selPos.y);
  const preset = PRESETS.find(p => p.key === st.preset);

  const statusText = {
    idle: "START を押すと音が出ます（配置は先に決めておけます）",
    loading: "HRTF を準備中…（その間はまん中の音で鳴ります）",
    ready: st.enabled ? "空間化して再生中" : "空間化オフ（元の 808 と同じまん中の音）",
    error: "空間化を準備できませんでした（まん中の音で鳴っています）"
  }[labStatus];

  return (
    <div className="lab-card lab-spatial">
      <div className="lab-card-head">
        <h2>空間に配置</h2>
        <span className="lab-muted">{statusText}</span>
        <label className="lab-toggle">
          <input type="checkbox" checked={st.enabled} onChange={e => setEnabled(e.target.checked)} />
          空間化
        </label>
      </div>
      <div className="lab-spatial-body">
        <div className="lab-spatial-views">
          <canvas
            ref={topRef}
            className="lab-top"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => (live.current.hover = null)}
          />
          <div className="lab-row lab-scale">
            表示範囲:
            {SCALES.map(s => (
              <button
                key={s.r}
                className={`lab-chip${viewR === s.r ? " on" : ""}`}
                onClick={() => setViewR(s.r)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <canvas ref={sideRef} className="lab-side" />
          <div className="lab-hint">横から見た図（横 = 水平距離、縦 = 高さ）</div>
        </div>

        <div className="lab-spatial-side">
          <div className="lab-section">
            <div className="lab-section-title">配置のプリセット</div>
            <div className="lab-chips">
              {PRESETS.map(p => (
                <button
                  key={p.key}
                  className={`lab-chip${st.preset === p.key ? " on" : ""}`}
                  onClick={() => applyPreset(p.key)}
                  title={p.desc}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="lab-hint">{preset ? preset.desc : "手で動かした配置"}</div>
          </div>

          <div className="lab-section">
            <div className="lab-section-title">楽器を選ぶ</div>
            <div className="lab-chips">
              {DRUM_IDS.map(id => (
                <button
                  key={id}
                  className={`lab-chip lab-inst${sel === id ? " on" : ""}`}
                  style={{ "--inst": INSTRUMENT_BY_ID[id].color }}
                  onClick={() => setSelected(id)}
                  title={names[id]}
                >
                  {INSTRUMENT_BY_ID[id].abbr}
                </button>
              ))}
            </div>
          </div>

          <div className="lab-section lab-selected" style={{ "--inst": inst.color }}>
            <div className="lab-section-title">
              <span className="lab-dot" /> {inst.abbr} {names[sel]}
            </div>
            <div className="lab-hint">{inst.desc}</div>
            <Slider
              label="方向"
              value={Math.round(pol.az)}
              min={-180}
              max={180}
              step={1}
              unit="°"
              format={v => (v === 0 ? "正面 0" : v > 0 ? `左 ${v}` : `右 ${-v}`)}
              onChange={v => setPolar({ az: v })}
            />
            <Slider
              label="距離"
              value={Number(horiz.toFixed(2))}
              min={0.3}
              max={10}
              step={0.05}
              unit=" m"
              format={v => v.toFixed(2)}
              onChange={v => setPolar({ dist: v })}
            />
            <Slider
              label="高さ"
              value={Number(selPos.z.toFixed(2))}
              min={-1.5}
              max={2.5}
              step={0.05}
              unit=" m"
              format={v => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2))}
              onChange={v => setPosition(sel, { z: v })}
            />
            <label className="lab-toggle">
              <input
                type="checkbox"
                checked={!!st.orbit[sel]}
                onChange={e => setOrbit(sel, e.target.checked ? 45 : 0)}
              />
              頭の周りを回る（自動で移動すると方向が分かりやすい）
            </label>
          </div>

          <div className="lab-section">
            <div className="lab-section-title">頭の向き</div>
            <Slider
              label="向き"
              value={Math.round(st.head.yaw / DEG)}
              min={-90}
              max={90}
              step={1}
              unit="°"
              format={v => (v === 0 ? "正面 0" : v > 0 ? `左 ${v}` : `右 ${-v}`)}
              onChange={v => setHead({ yaw: v * DEG }, "manual")}
            />
            <div className="lab-row">
              <button className="lab-chip" onClick={toggleTracking}>
                {tracking.on ? "頭部追跡を止める" : "カメラで頭部追跡"}
              </button>
              {tracking.on && (
                <button className="lab-chip" onClick={() => trackerRef.current && trackerRef.current.calibrate()}>
                  いまの向きを正面に
                </button>
              )}
            </div>
            <div className="lab-hint">
              {tracking.status ||
                "頭を回しても音が部屋に留まると、頭の外で鳴っているように聞こえやすくなります。"}
            </div>
            <div ref={guideHostRef} />
            <video ref={videoRef} className="lab-video" playsInline muted />
          </div>

          <div className="lab-section">
            <div className="lab-section-title">イヤホン EQ</div>
            <select className="lab-select" value={eqKey} onChange={e => changeEq(e.target.value)}>
              {eqList.map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <div className="lab-hint">
              イヤホンの音の癖を、同梱の HRTF に合う特性（拡散音場）へ直します。耳介の手がかりがある高い音が正しく届くと、前後や上下がわかりやすくなります。選んだ EQ はトップページと Walker でも使われます。
            </div>
          </div>
        </div>
      </div>
      <div className="lab-hint">
        丸をドラッグ = 方向と距離、丸の上でホイール = 高さ。丸が大きいほど高い位置、波紋は音が鳴った瞬間。
      </div>
    </div>
  );
};

export default SpatialView;
