// Binaural Lab — 画面と音声グラフの結線
import { readSofa, prepareHrtf } from './hrtf.js';
import { cacheGet, cachePut, cacheKey } from './hrtf-cache.js';
import { makeStimulus, decodeFileToMono, STIMULI } from './signals.js';
import { EqChain, EQ_PRESETS, parseParametricEq, getSavedEq, saveEq } from './eq.js';
import { TopView } from './view.js';
import { HeadTracker, median } from './headtracker.js';
import { ListeningTest, EXT_LABELS } from './listening-test.js';
import { runSelfTest } from './selftest.js';
import { applyFrontCue } from './front-cue.js';
import { TurnGuide, installTurnGuideCss } from './turn-guide.js';
import { setCamPreview } from './cam-preview.js';

const $ = (id) => document.getElementById(id);
const FS = 48000;
const DEG = Math.PI / 180;

const ROOMS = {
  // 聴き手は左右の真ん中から少しずらす（左右対称だと、正面の音の側壁反射が両耳で同じになり、両耳差を足さない）
  small: { W: 4.5, D: 3.8, H: 2.5, lx: 2.25, ly: 1.55, lz: 1.2, rt60: 0.3 },
  medium: { W: 10, D: 9, H: 3.2, lx: 5, ly: 3.7, lz: 1.2, rt60: 0.5 },
  large: { W: 24, D: 18, H: 8, lx: 12, ly: 7.4, lz: 1.5, rt60: 1.2 },
};

const state = {
  renderer: 'lab',
  on: { direct: true, refl: true, reverb: true, diffuse: true, distAtt: true, nearField: true, air: true },
  frontNotch: true, // 前方の 7 kHz ノッチ（js/front-cue.js）
  eq: true,
  headTracking: false,
  showSource: true,
  src: { az: 30, el: 0, dist: 1.73 },
  manualHead: { yaw: 0, pitch: 0 },
  trackedHead: { yaw: 0, pitch: 0, roll: 0 },
  room: { ...ROOMS.medium, wallRefl: 0.8, wallLp: 7000 },
  reverbTrimDb: 0,
  reflTrimDb: 0,
  frontElevCorr: 0, // 前方の仰角補正（度、負で下げる）
  stimulus: 'bursts',
  volumeDb: -14,
  orbit: false,
  orbitSpeed: 30,
  hrtfKey: null,
};

let ctx = null;
let graph = null; // { srcGain, lab, panner, eq, master, ... }
let srcNode = null;
let fileBuffer = null;
const hrtfCache = new Map(); // key → prepared
const test = new ListeningTest();
let testResponse = null;
let testExt = null;
let tracker = null;
const latency = { pending: new Map(), total: [], detectToOut: [], nextId: 1 };

// ---------- HRTF ----------
async function loadManifest() {
  const res = await fetch('hrtf/manifest.json');
  return res.json();
}

async function getHrtf(key, source) {
  if (hrtfCache.has(key)) return hrtfCache.get(key);
  setStatus(`HRTF を読み込み中: ${key}`);
  let ab;
  if (source instanceof File) ab = await source.arrayBuffer();
  else {
    const res = await fetch(source);
    if (!res.ok) throw new Error(`${source} が見つかりません（${res.status}）。tools\\fetch-hrtf.ps1 で取得してください。`);
    ab = await res.arrayBuffer();
  }
  const ck = cacheKey(key, ab.byteLength, FS);
  const cached = await cacheGet(ck);
  if (cached) {
    cached.fromCache = true;
    hrtfCache.set(key, cached);
    return cached;
  }
  const raw = await readSofa(ab);
  const t0 = performance.now();
  const prepared = await prepareHrtf(raw, FS, { onProgress: setStatus });
  prepared.meta = raw.meta;
  prepared.sourceFs = raw.fs;
  prepared.prepMs = performance.now() - t0;
  hrtfCache.set(key, prepared);
  await cachePut(ck, prepared);
  return prepared;
}

async function selectHrtf(key, source) {
  try {
    const h = await getHrtf(key, source);
    state.hrtfKey = key;
    if (graph) sendHrtf(h);
    $('hrtfInfo').textContent =
      `${h.meta.database || ''} ${h.meta.listener || h.meta.title || ''}: ${h.M} 方向, 元 ${h.sourceFs} Hz → ${h.fs} Hz, ` +
      `直接音 ${h.N} タップ / 反射 ${h.Nr} タップ, 測定距離 ${h.measDist.toFixed(2)} m, 最大 ITD ${h.maxItdUs.toFixed(0)} µs ` +
      (h.fromCache ? '（前処理済みキャッシュから読み込み）' : `（前処理 ${(h.prepMs / 1000).toFixed(1)} s、次回からはキャッシュ）`);
    setStatus(ctx ? '再生中' : '準備完了');
  } catch (e) {
    console.error(e);
    setStatus(`HRTF の読み込みに失敗: ${e.message}`);
    if (state.hrtfKey) $('hrtfSelect').value = state.hrtfKey; // 表示を使用中の HRTF に戻す
  }
}

let lastHrtf = null;
function sendHrtf(h) {
  lastHrtf = h;
  const { meta, ...raw } = h;
  void meta;
  const data = state.frontNotch ? applyFrontCue(raw) : raw;
  graph.lab.port.postMessage({ type: 'hrtf', data });
}

// ---------- 音声グラフ ----------
async function startAudio() {
  if (ctx) return;
  ctx = new AudioContext({ sampleRate: FS, latencyHint: 'interactive' });
  await ctx.audioWorklet.addModule('worklet/binaural-processor.js');
  const lab = new AudioWorkletNode(ctx, 'binaural-processor', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 1,
    channelCountMode: 'explicit',
  });
  lab.port.onmessage = (e) => onWorkletMessage(e.data);
  const panner = ctx.createPanner();
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = 1;
  const srcGain = ctx.createGain();
  const eq = new EqChain(ctx);
  const master = ctx.createGain();
  // 出力保護（通常は効かない高さのしきい値）
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.1;
  const split = ctx.createChannelSplitter(2);
  const anL = ctx.createAnalyser();
  const anR = ctx.createAnalyser();
  anL.fftSize = anR.fftSize = 2048;
  lab.connect(eq.input);
  panner.connect(eq.input);
  eq.output.connect(master);
  master.connect(limiter);
  limiter.connect(ctx.destination);
  limiter.connect(split);
  split.connect(anL, 0);
  split.connect(anR, 1);
  graph = { lab, panner, srcGain, eq, master, limiter, anL, anR };
  applyRenderer();
  applyEq();
  applyVolume();
  if (state.hrtfKey && hrtfCache.has(state.hrtfKey)) sendHrtf(hrtfCache.get(state.hrtfKey));
  pushParams({ room: true });
  restartSource();
  $('btnStart').disabled = true;
  $('btnStop').disabled = false;
  setStatus(`再生中（${ctx.sampleRate} Hz, base ${(ctx.baseLatency * 1000).toFixed(1)} ms, output ${((ctx.outputLatency || 0) * 1000).toFixed(1)} ms）`);
}

async function stopAudio() {
  if (!ctx) return;
  if (srcNode) srcNode.stop();
  srcNode = null;
  await ctx.close();
  ctx = null;
  graph = null;
  $('btnStart').disabled = false;
  $('btnStop').disabled = true;
  setStatus('停止中');
}

function restartSource() {
  if (!ctx) return;
  if (srcNode) {
    try {
      srcNode.stop();
    } catch {
      /* noop */
    }
    srcNode.disconnect();
  }
  const buf = state.stimulus === 'file' && fileBuffer ? fileBuffer : makeStimulus(ctx, state.stimulus === 'file' ? 'bursts' : state.stimulus);
  srcNode = ctx.createBufferSource();
  srcNode.buffer = buf;
  srcNode.loop = true;
  srcNode.connect(graph.srcGain);
  srcNode.start();
  graph.lab.port.postMessage({ type: 'reset' });
}

function applyRenderer() {
  if (!graph) return;
  graph.srcGain.disconnect();
  graph.srcGain.connect(state.renderer === 'lab' ? graph.lab : graph.panner);
}

function applyEq() {
  if (!graph) return;
  graph.eq.setProfile(parseParametricEq($('eqText').value));
  graph.eq.enable(state.eq);
}

function applyVolume() {
  if (graph) graph.master.gain.setTargetAtTime(Math.pow(10, state.volumeDb / 20), ctx.currentTime, 0.02);
}

function currentHead() {
  return state.headTracking ? state.trackedHead : { yaw: state.manualHead.yaw * DEG, pitch: state.manualHead.pitch * DEG, roll: 0 };
}

function srcWorld() {
  const az = state.src.az * DEG;
  const el = state.src.el * DEG;
  const d = state.src.dist;
  return { x: d * Math.cos(el) * Math.cos(az), y: d * Math.cos(el) * Math.sin(az), z: d * Math.sin(el) };
}

function pushParams({ room = false, ackId } = {}) {
  if (!graph) return;
  const head = currentHead();
  const src = srcWorld();
  const msg = { type: 'params', src, head, on: state.on, reverbTrimDb: state.reverbTrimDb, reflTrimDb: state.reflTrimDb, frontElevCorr: state.frontElevCorr };
  if (room) msg.room = state.room;
  if (ackId !== undefined) msg.ackId = ackId;
  graph.lab.port.postMessage(msg);

  // PannerNode（WebAudio 座標: +X 右, +Y 上, −Z 前）
  const p = graph.panner;
  const t = ctx.currentTime;
  p.positionX.setTargetAtTime(-src.y, t, 0.01);
  p.positionY.setTargetAtTime(src.z, t, 0.01);
  p.positionZ.setTargetAtTime(-src.x, t, 0.01);
  p.rolloffFactor = state.on.distAtt ? 1 : 0;
  const cy = Math.cos(head.yaw), sy = Math.sin(head.yaw), cp = Math.cos(head.pitch), sp = Math.sin(head.pitch);
  const fwd = { x: cy * cp, y: sy * cp, z: sp }; // 世界座標の前方向
  const up = { x: -cy * sp, y: -sy * sp, z: cp };
  const L = ctx.listener;
  if (L.forwardX) {
    L.forwardX.setTargetAtTime(-fwd.y, t, 0.01);
    L.forwardY.setTargetAtTime(fwd.z, t, 0.01);
    L.forwardZ.setTargetAtTime(-fwd.x, t, 0.01);
    L.upX.setTargetAtTime(-up.y, t, 0.01);
    L.upY.setTargetAtTime(up.z, t, 0.01);
    L.upZ.setTargetAtTime(-up.x, t, 0.01);
  } else {
    L.setOrientation(-fwd.y, fwd.z, -fwd.x, -up.y, up.z, -up.x);
  }
}

function onWorkletMessage(m) {
  if (m.type === 'stats') {
    $('loadInfo').textContent = `レンダラー負荷 ${(m.load * 100).toFixed(0)}%（音声スレッドの時間予算に対する割合）`;
  } else if (m.type === 'ack' && ctx) {
    const ts = ctx.getOutputTimestamp();
    const outPerf = ts.performanceTime + (m.frame / ctx.sampleRate - ts.contextTime) * 1000;
    for (const id of m.ids) {
      const rec = latency.pending.get(id);
      if (!rec) continue;
      latency.pending.delete(id);
      push(latency.detectToOut, outPerf - rec.detectDone);
      if (rec.captureTime) push(latency.total, outPerf - rec.captureTime);
    }
  }
}

function push(arr, v, n = 120) {
  arr.push(v);
  if (arr.length > n) arr.shift();
}

// ---------- UI ----------
function setStatus(t) {
  $('status').textContent = t;
}

function distFromSlider(v) {
  return 0.1 * Math.pow(300, v / 1000);
}
function sliderFromDist(d) {
  return (1000 * Math.log(d / 0.1)) / Math.log(300);
}

function syncSourceUi() {
  $('az').value = Math.round(state.src.az);
  $('azOut').textContent = `${Math.round(state.src.az)}°`;
  $('dist').value = Math.round(sliderFromDist(state.src.dist));
  $('distOut').textContent = `${state.src.dist.toFixed(2)} m`;
  $('el').value = state.src.el;
  $('elOut').textContent = `${state.src.el}°`;
}

const view = new TopView($('view'), {
  rMax: 8,
  onPick: (p) => {
    if (test.current) {
      testResponse = p;
      $('testNext').disabled = testExt === null;
      return;
    }
    state.src.az = p.azDeg;
    state.src.dist = p.dist;
    syncSourceUi();
    pushParams();
  },
});

function bindRange(id, outId, fmt, onChange) {
  const el = $(id);
  const handler = () => {
    const v = Number(el.value);
    if (outId) $(outId).textContent = fmt(v);
    onChange(v);
  };
  el.addEventListener('input', handler);
  handler();
}

function conditionFields() {
  return {
    renderer: state.renderer,
    hrtf: state.renderer === 'lab' ? state.hrtfKey : 'browser-builtin',
    direct: state.on.direct,
    refl: state.on.refl,
    reverb: state.on.reverb,
    diffuse: state.on.diffuse,
    frontNotch: state.frontNotch,
    distAtt: state.on.distAtt,
    nearField: state.on.nearField,
    air: state.on.air,
    eq: state.eq,
    headTracking: state.headTracking,
    room: $('roomPreset').value,
    rt60: state.room.rt60,
    stimulus: state.stimulus,
    frontElevCorr: state.frontElevCorr,
  };
}

function conditionLabel() {
  const f = conditionFields();
  if (f.renderer === 'panner') return `PannerNode|HT:${f.headTracking ? 'on' : 'off'}|EQ:${f.eq ? 'on' : 'off'}`;
  const parts = ['direct', 'refl', 'reverb', 'distAtt', 'nearField', 'air'].filter((k) => f[k]);
  return `${f.hrtf}|${parts.join('+')}|HT:${f.headTracking ? 'on' : 'off'}|EQ:${f.eq ? 'on' : 'off'}`;
}

function renderSummary() {
  const box = $('testSummary');
  const conds = test.conditions();
  if (!conds.length) {
    box.innerHTML = '';
    return;
  }
  let html = '<table><tr><th>条件</th><th>N</th><th>前後誤り</th><th>|方位誤差|</th><th>外在化</th></tr>';
  for (const c of conds) {
    const s = test.summary(c);
    html += `<tr><td title="${c}">${escapeHtml(c.length > 26 ? c.slice(0, 26) + '…' : c)}</td><td>${s.n}</td><td>${isNaN(s.fbRate) ? '–' : (s.fbRate * 100).toFixed(0) + '%'}</td><td>${s.meanAbs.toFixed(0)}°</td><td>${s.ext.toFixed(2)}</td></tr>`;
    html += `<tr><td colspan="5" class="info">距離（目標→回答の中央値）: ${s.dist.map((d) => `${d.target}→${d.medianResp.toFixed(2)} m`).join(', ')}</td></tr>`;
  }
  box.innerHTML = html + '</table>';
}

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function setupUi() {
  for (const [k, v] of Object.entries(STIMULI)) $('stimulus').add(new Option(v, k));
  $('stimulus').addEventListener('change', (e) => {
    state.stimulus = e.target.value;
    restartSource();
  });
  $('audioFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!ctx) await startAudio();
    fileBuffer = await decodeFileToMono(ctx, f);
    state.stimulus = 'file';
    $('stimulus').value = 'file';
    restartSource();
  });

  $('btnStart').addEventListener('click', () => startAudio().catch((e) => setStatus(`開始に失敗: ${e.message}`)));
  $('btnStop').addEventListener('click', stopAudio);
  bindRange('volume', 'volumeOut', (v) => `${v} dB`, (v) => {
    state.volumeDb = v;
    applyVolume();
  });
  bindRange('az', 'azOut', (v) => `${v}°`, (v) => {
    state.src.az = v;
    pushParams();
  });
  bindRange('dist', 'distOut', (v) => `${distFromSlider(v).toFixed(2)} m`, (v) => {
    state.src.dist = distFromSlider(v);
    pushParams();
  });
  bindRange('el', 'elOut', (v) => `${v}°`, (v) => {
    state.src.el = v;
    pushParams();
  });
  $('orbit').addEventListener('change', (e) => (state.orbit = e.target.checked));
  bindRange('orbitSpeed', 'orbitOut', (v) => `${v}°/s`, (v) => (state.orbitSpeed = v));
  $('showSource').addEventListener('change', (e) => (state.showSource = e.target.checked));

  $('renderer').addEventListener('change', (e) => {
    state.renderer = e.target.value;
    applyRenderer();
    pushParams();
  });
  document.querySelectorAll('[data-on]').forEach((el) =>
    el.addEventListener('change', () => {
      state.on[el.dataset.on] = el.checked;
      pushParams();
    }),
  );
  $('eqOn').addEventListener('change', (e) => {
    state.eq = e.target.checked;
    applyEq();
  });
  $('htOn').addEventListener('change', (e) => toggleTracking(e.target.checked));
  $('frontNotch').addEventListener('change', (e) => {
    state.frontNotch = e.target.checked;
    if (graph && lastHrtf) sendHrtf(lastHrtf);
  });
  $('htCalib').addEventListener('click', () => tracker && tracker.calibrate());
  $('htInvert').addEventListener('change', (e) => tracker && (tracker.invertYaw = e.target.checked));

  $('roomPreset').addEventListener('change', (e) => {
    Object.assign(state.room, ROOMS[e.target.value]);
    $('rt60').value = state.room.rt60;
    $('rt60Out').textContent = `${state.room.rt60.toFixed(2)} s`;
    pushParams({ room: true });
  });
  bindRange('rt60', 'rt60Out', (v) => `${v.toFixed(2)} s`, (v) => {
    state.room.rt60 = v;
    pushParams({ room: true });
  });
  bindRange('revTrim', 'revTrimOut', (v) => `${v > 0 ? '+' : ''}${v} dB`, (v) => {
    state.reverbTrimDb = v;
    pushParams();
  });
  bindRange('frontElev', 'frontElevOut', (v) => `${v > 0 ? '+' : ''}${v}°`, (v) => {
    state.frontElevCorr = v;
    pushParams();
  });
  bindRange('reflTrim', 'reflTrimOut', (v) => `${v > 0 ? '+' : ''}${v} dB`, (v) => {
    state.reflTrimDb = v;
    pushParams();
  });
  bindRange('yaw', 'yawOut', (v) => `${v}°`, (v) => {
    state.manualHead.yaw = v;
    pushParams();
  });
  bindRange('pitch', 'pitchOut', (v) => `${v}°`, (v) => {
    state.manualHead.pitch = v;
    pushParams();
  });

  for (const [k, v] of Object.entries(EQ_PRESETS)) $('eqPreset').add(new Option(v.label, k));
  // 808・Walker で選んだ EQ も引き継ぐ（同じオリジンの localStorage で共有）
  const savedEq = getSavedEq() || 'example';
  $('eqPreset').value = savedEq;
  $('eqText').value = EQ_PRESETS[savedEq].text;
  $('eqPreset').addEventListener('change', (e) => {
    $('eqText').value = EQ_PRESETS[e.target.value].text;
    saveEq(e.target.value);
    applyEq();
  });
  $('eqApply').addEventListener('click', applyEq);

  // 聴取テスト
  EXT_LABELS.forEach((label, i) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => selectExt(i));
    $('extButtons').append(b);
  });
  $('testStart').addEventListener('click', startTest);
  $('testAbort').addEventListener('click', () => endTest(true));
  $('testNext').addEventListener('click', submitAnswer);
  document.addEventListener('keydown', (e) => {
    // [ と ] で HRTF を前後に切り替える（聴き比べ用。テスト中は無効）
    if (!test.current && (e.key === '[' || e.key === ']') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) {
      stepHrtf(e.key === ']' ? 1 : -1);
      return;
    }
    if (!test.current) return;
    if (/^[0-3]$/.test(e.key)) selectExt(Number(e.key));
    if (e.key === 'Enter' && !$('testNext').disabled) submitAnswer();
  });
  $('csvSave').addEventListener('click', () => {
    const blob = new Blob(['﻿' + test.toCsv()], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `binaural_lab_results_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('resultsClear').addEventListener('click', () => {
    if (!confirm('記録した結果をすべて消去しますか？')) return;
    test.results = [];
    renderSummary();
    $('csvSave').disabled = $('resultsClear').disabled = true;
  });

  $('selftest').addEventListener('click', async () => {
    const h = hrtfCache.get(state.hrtfKey);
    if (!h) return;
    $('selftestOut').textContent = '';
    $('selftest').disabled = true;
    const log = (s) => ($('selftestOut').textContent += s + '\n');
    try {
      const { meta, ...data } = h;
      void meta;
      const rows = await runSelfTest(data, log);
      const ng = rows.filter((r) => !r.pass).length;
      log(ng ? `\n${ng} 件が期待から外れました` : '\nすべて期待どおり');
      window.__selftest = rows;
    } catch (e) {
      log(`エラー: ${e.message}`);
      console.error(e);
    } finally {
      $('selftest').disabled = false;
    }
  });
}

function selectExt(i) {
  testExt = i;
  [...$('extButtons').children].forEach((b, j) => b.classList.toggle('sel', j === i));
  $('testNext').disabled = !testResponse;
}

async function startTest() {
  if (!ctx) await startAudio();
  const n = Number($('testAz').value);
  const azimuths = Array.from({ length: n }, (_, i) => Math.round(((i * 360) / n + 180) % 360) - 180);
  const distances = $('testDist').value.split(/[,\s]+/).map(Number).filter((d) => d > 0);
  const reps = Math.max(1, Number($('testReps').value) || 1);
  const note = $('testNote').value.trim();
  const label = conditionLabel() + (note ? `|${note}` : '');
  const first = test.start({ azimuths, distances, reps, condition: label, conditionFields: { ...conditionFields(), note } });
  $('testBox').hidden = false;
  $('testStart').disabled = true;
  $('testAbort').disabled = false;
  state.orbit = false;
  $('orbit').checked = false;
  view.clickOnly = true;
  document.body.classList.add('testing'); // 条件を固定し、音源位置の表示を隠す
  presentTrial(first);
}

function presentTrial(t) {
  if (!t) return endTest(false);
  testResponse = null;
  testExt = null;
  [...$('extButtons').children].forEach((b) => b.classList.remove('sel'));
  $('testNext').disabled = true;
  state.src.az = t.az;
  state.src.dist = t.d;
  state.src.el = 0;
  syncSourceUi();
  pushParams();
  restartSource();
  $('testProgress').textContent = `試行 ${t.index} / ${test.total}`;
}

function submitAnswer() {
  if (!testResponse || testExt === null) return;
  const next = test.answer({ respAz: testResponse.azDeg, respDist: testResponse.dist, ext: testExt });
  renderSummary();
  $('csvSave').disabled = $('resultsClear').disabled = false;
  presentTrial(next);
}

function endTest(aborted) {
  test.current = null;
  test.queue = [];
  $('testBox').hidden = true;
  $('testStart').disabled = false;
  $('testAbort').disabled = true;
  view.clickOnly = false;
  document.body.classList.remove('testing');
  testResponse = null;
  setStatus(aborted ? 'テストを中止しました（回答済みの試行は記録済み）' : 'テスト完了');
  renderSummary();
}

// 頭部姿勢の受け取り → レンダラーへ送り、反映されたブロックの時刻で遅延を測る
let turnGuide = null;
function handlePose(pose, t) {
  state.trackedHead = pose;
  if (turnGuide) turnGuide.update(pose.yaw);
  const id = latency.nextId++;
  latency.pending.set(id, t);
  if (latency.pending.size > 200) latency.pending.delete(latency.pending.keys().next().value);
  if (state.headTracking) pushParams({ ackId: id });
}

async function toggleTracking(on) {
  if (on) {
    try {
      tracker = new HeadTracker({
        video: $('video'),
        onStatus: (s) => ($('htStatus').textContent = s),
        onPose: handlePose,
      });
      tracker.invertYaw = $('htInvert').checked;
      await tracker.start();
      setCamPreview($('video'), true);
      state.headTracking = true;
      if (!turnGuide) {
        installTurnGuideCss();
        turnGuide = new TurnGuide($('turnGuideHost'));
      }
      turnGuide.start();
      $('htCalib').disabled = false;
    } catch (e) {
      console.error(e);
      $('htStatus').textContent = `開始できませんでした: ${e.message}`;
      $('htOn').checked = false;
      state.headTracking = false;
    }
  } else {
    state.headTracking = false;
    if (tracker) tracker.stop();
    tracker = null;
    setCamPreview($('video'), false);
    $('htCalib').disabled = true;
    pushParams();
  }
}

// ---------- 描画ループ ----------
let lastT = performance.now();
const meterBuf = new Float32Array(2048);
function frame(t) {
  const dt = (t - lastT) / 1000;
  lastT = t;
  if (state.orbit && !test.current) {
    state.src.az = ((state.src.az + state.orbitSpeed * dt + 180) % 360 + 360) % 360 - 180;
    syncSourceUi();
    pushParams();
  }
  const head = currentHead();
  const sw = srcWorld();
  const showSrc = state.showSource && !test.current;
  view.draw({
    headYaw: head.yaw,
    room: state.renderer === 'lab' && state.on.refl ? state.room : null,
    source: showSrc ? sw : null,
    sourceLabel: showSrc ? `${Math.round(state.src.az)}°, ${state.src.dist.toFixed(2)} m${state.src.el ? `, 仰角 ${state.src.el}°` : ''}` : '',
    response: test.current && testResponse ? { x: testResponse.dist * Math.cos(testResponse.azDeg * DEG), y: testResponse.dist * Math.sin(testResponse.azDeg * DEG) } : null,
  });
  if (graph) {
    for (const [an, id] of [[graph.anL, 'meterL'], [graph.anR, 'meterR']]) {
      an.getFloatTimeDomainData(meterBuf);
      let e = 0;
      for (let i = 0; i < meterBuf.length; i++) e += meterBuf[i] * meterBuf[i];
      $(id).value = Math.max(-60, 10 * Math.log10(e / meterBuf.length + 1e-12));
    }
  }
  if (state.headTracking && tracker) {
    $('yawOut').textContent = `${(head.yaw / DEG).toFixed(0)}°（追跡）`;
    $('pitchOut').textContent = `${(head.pitch / DEG).toFixed(0)}°（追跡）`;
    const s = tracker.stats;
    $('htLatency').textContent =
      `推定 ${s.fps.toFixed(0)} fps, 推定処理 ${median(s.detectMs).toFixed(1)} ms, ` +
      `撮像→推定完了 ${fmtMs(median(s.captureToDetectMs))}, 推定完了→出力 ${fmtMs(median(latency.detectToOut))}, ` +
      `撮像→出力 合計 ${fmtMs(median(latency.total))}（中央値・計測できる区間のみ）`;
  }
  requestAnimationFrame(frame);
}
const fmtMs = (v) => (isNaN(v) ? '–' : `${v.toFixed(0)} ms`);

// ---------- 起動 ----------
setupUi();
syncSourceUi();
requestAnimationFrame(frame);
const manifest = await loadManifest();
const fileSources = new Map(); // 「SOFA を開く」で読み込んだファイル
const sourceFor = (key) => fileSources.get(key) ?? `hrtf/${key}`;
for (const item of manifest) $('hrtfSelect').add(new Option(item.label, item.file));
// 取得していないファイルは選べないようにする（HEAD で存在確認）
await Promise.all(
  [...$('hrtfSelect').options].map(async (opt) => {
    const ok = await fetch(`hrtf/${opt.value}`, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (!ok) {
      opt.disabled = true;
      opt.text += '（未取得: tools\\fetch-hrtf.ps1 で取得）';
    }
  }),
);
$('hrtfSelect').addEventListener('change', (e) => selectHrtf(e.target.value, sourceFor(e.target.value)));
$('sofaFile').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (!f) return;
  fileSources.set(f.name, f);
  const opt = new Option(`${f.name}（読み込み）`, f.name);
  $('hrtfSelect').add(opt);
  $('hrtfSelect').value = f.name;
  selectHrtf(f.name, f);
});
function stepHrtf(dir) {
  const opts = [...$('hrtfSelect').options].filter((o) => !o.disabled);
  const i = opts.findIndex((o) => o.value === state.hrtfKey);
  const next = opts[(i + dir + opts.length) % opts.length];
  $('hrtfSelect').value = next.value;
  selectHrtf(next.value, sourceFor(next.value));
}
await selectHrtf(manifest[0].file, `hrtf/${manifest[0].file}`);
// デバッグ用（コンソールから状態を確認する）
window.__lab = { state, hrtfCache, test, latency, handlePose, get ctx() { return ctx; }, get graph() { return graph; }, pushParams, startAudio };
