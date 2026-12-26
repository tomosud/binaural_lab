// Spatial Stems: ブラウザだけで音楽を楽器に分け、立体音響で鳴らす。
// 分離は separator-worker.js、再生は stem-player.js（どちらも 44.1 kHz）が受け持つ。
import { youtubeVideoURL, captureTabAudio } from './tab-audio.js?v=ba2cda52ed';
import { loadManifest, loadPreparedHrtf } from '../js/hrtf-loader.js?v=ba2cda52ed';
import { applyFrontCue } from '../js/front-cue.js?v=ba2cda52ed';
import { EqChain, EQ_PRESETS, parseParametricEq, getSavedEq } from '../js/eq.js?v=ba2cda52ed';

const $ = id => document.getElementById(id);
const base = new URL('../', import.meta.url);
// キャッシュバスター。この app.js に付いた ?v=… を、実行時に読むファイルにも付ける（tools/deformer/stamp.mjs）
const version = new URL(import.meta.url).search;
const demoBase = 'https://facebookresearch.github.io/DeFormer/';
const RATE = 44100, BIN = 882; // 波形の 1 本 = 20 ms（separator-worker.js と同じ）
const slots = [
  ['drums', 'ドラム', '#f6a961'], ['bass', 'ベース', '#bd8cf5'], ['vocals', 'ボーカル', '#5ed6ba'],
  ['piano', 'ピアノ', '#f4d46d'], ['ac_guitar', 'アコギ', '#70b5ff'], ['e_guitar', 'エレキギター', '#ed83a9'],
  ['wind', '管楽器', '#e3b3fa'], ['pitched_perc', '音程打楽器', '#a7d36b'], ['keys', 'シンセ / 鍵盤', '#6ccad9'],
  ['sitar', 'シタール', '#f3bf93'], ['sfx', '効果音', '#a3a7bd'], ['strings', '弦楽器', '#ed9290'],
];
const tracks = slots.map(([id, name, color], i) => ({ id, name, color, i, x: 0, y: 0, z: 0, db: 0, mute: false, solo: false, heard: false, level: 0, top: 0, bars: new Uint8Array(0) }));
const byId = Object.fromEntries(tracks.map(t => [t.id, t]));
const youtubeSamples = [
  ['CUE (YMO cover) — HANA\'S SONGBOOK (ボーカル、アコギ、鍵盤)', '894mw_pG684'],
  ['Simplicity — Scott Buckley (フォーク、ギター、ピアノ、フィドル)', 'qPL5gh8OxCw'],
  ['Firefly — Scott Buckley (ポップ、ピアノ、シンセ、ドラム)', 'PiPyx9sBCi8'],
  ['Golden Hour — Scott Buckley (インストゥルメンタル)', 'CdYjmA2gc-w'],
  ['Unraveling — Scott Buckley (ネオクラシカル)', 'Fc4L4tZkF30'],
  ['In Dreams — Scott Buckley (管弦楽、シンセ)', 'grL0IeXLJlY'],
  ['Into The Unknown — Scott Buckley (管弦楽、打楽器)', '6ypSAilccyQ'],
  ['Solace — Scott Buckley (ピアノ、マリンバ、弦楽器)', 'nTtln5hekqw'],
  ['Childhood — Scott Buckley (ピアノ、弦楽器)', '0JhMDxp3LFA'],
  ['Code Monkey — Jonathan Coulton (ボーカル、ロック)', 'AEBld6I_AKs'],
  ['Skullcrusher Mountain — Jonathan Coulton (ボーカル、ギター)', 'mXLlnreBwOQ'],
  ['Re: Your Brains — Jonathan Coulton (ボーカル、ロック)', '8tmzjaN2DWc'],
];
const DEG = Math.PI / 180;
const limit = (v, min, max) => Math.max(min, Math.min(max, v));
const dbGain = d => 10 ** (d / 20);
const label = id => byId[id]?.name || id;
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const setStatus = (message, done = null) => {
  $('status').textContent = message;
  $('progress').hidden = done === null;
  if (done === null || done < 0) $('progress').removeAttribute('value'); else $('progress').value = done;
};

let examples = [], audio, initializing, worker, selected = null, drag = null;
// 1 回の読み込みの状態。avail: 分離できた長さ, total: 曲の長さ（取り込み中は 0）, expect: 分かっていれば全体の長さ
let session = null, sessionId = 0;
const play = { pos: 0, on: false, starved: false };

/* ---------------- 音の配置 ---------------- */
function layout(kind) {
  const heard = tracks.filter(t => t.heard), list = kind === 'stage' || !heard.length ? tracks : heard;
  const rotate = kind === 'random' ? Math.random() * 2 * Math.PI : 0;
  const stage = { drums: [3, 0], bass: [2, 1.5], vocals: [1.6, 0], piano: [2.5, -2], ac_guitar: [1.8, 1.7], e_guitar: [1.8, -1.7], wind: [3, 2], pitched_perc: [3, -2], keys: [2.5, -1], sitar: [2.1, 2.5], sfx: [-2, 0], strings: [2.8, 1] };
  list.forEach((t, index) => {
    if (kind === 'stage') { [t.x, t.y] = stage[t.id]; t.z = 0; return; }
    const angle = rotate + (index + (kind === 'random' ? Math.random() * 0.8 : 0)) * 2 * Math.PI / list.length;
    const r = kind === 'random' ? 0.8 + Math.random() * 2.6 : 2.7;
    t.x = Math.cos(angle) * r; t.y = Math.sin(angle) * r;
    t.z = kind === 'random' ? Math.random() * 1.8 - 0.9 : 0;
  });
  draw(); updateMix(); syncTracks();
}

/* ---------------- 楽器の一覧と波形 ---------------- */
function makeTrack(t) {
  const row = document.createElement('div'); row.className = 'track'; row.dataset.id = t.id;
  row.innerHTML = `<span class="dot" style="background:${t.color}"></span><span class="name">${t.name}</span><button class="mute" aria-label="${t.name} ミュート" aria-pressed="false">M</button><button class="solo" aria-label="${t.name} ソロ" aria-pressed="false">S</button><input class="gain" type="range" min="-40" max="12" value="0" aria-label="${t.name} 音量"><output class="db">0 dB</output><canvas class="wave" aria-label="${t.name} の波形"></canvas><label class="height">高さ <input type="range" min="-1" max="2" step="0.1" value="0" aria-label="${t.name} 高さ"><output>0 m</output><span class="position"></span></label>`;
  t.row = row; t.dot = row.querySelector('.dot'); t.canvas = row.querySelector('.wave');
  row.querySelector('.name').addEventListener('click', () => { selected = selected === t ? null : t; draw(); syncTracks(); });
  for (const field of ['mute', 'solo']) row.querySelector(`.${field}`).addEventListener('click', () => { t[field] = !t[field]; syncTracks(); updateMix(); draw(); });
  row.querySelector('.gain').addEventListener('input', e => { t.db = Number(e.target.value); syncTracks(); updateMix(); });
  row.querySelector('.height input').addEventListener('input', e => { t.z = Number(e.target.value); syncTracks(); updateMix(); draw(); });
  t.canvas.addEventListener('click', e => { if (session?.avail) seek(e.offsetX / t.canvas.clientWidth * span()); });
  $('tracks').append(row);
}
function syncTracks() {
  const hide = $('hideQuiet').checked, quiet = tracks.filter(t => !t.heard), ready = !!session?.avail;
  for (const t of tracks) {
    const { row } = t;
    row.classList.toggle('silent', !t.heard); row.classList.toggle('hidden', !t.heard && (hide || !ready));
    row.classList.toggle('selected', t === selected); row.classList.toggle('muted', !audible(t));
    row.querySelectorAll('button,input').forEach(el => { el.disabled = !t.heard; });
    for (const field of ['mute', 'solo']) row.querySelector(`.${field}`).setAttribute('aria-pressed', String(t[field]));
    row.querySelector('.gain').value = t.db; row.querySelector('.db').textContent = `${t.db} dB`;
    row.querySelector('.height input').value = t.z; row.querySelector('.height output').textContent = `${t.z.toFixed(1)} m`;
    row.querySelector('.position').textContent = `${Math.hypot(t.x, t.y).toFixed(1)} m / ${Math.round(Math.atan2(-t.y, t.x) / DEG)}°`;
  }
  $('stemCount').textContent = ready ? `${tracks.length - quiet.length} / ${tracks.length} が鳴っています` : '';
  $('quiet').hidden = !(ready && hide && quiet.length);
  $('quiet').textContent = `ほとんど鳴っていない: ${quiet.map(t => t.name).join('、')}`;
}
const audible = t => !t.mute && (!tracks.some(o => o.solo && o.heard) || t.solo);
// 波形の横幅が表す秒数。長さが分からない取り込み中は、30 秒から倍々に広げる
function span() {
  if (!session) return 30;
  if (session.total || session.expect) return session.total || session.expect;
  let s = 30; while (s < session.avail) s *= 2; return s;
}
function drawWaves() {
  // 高さの目盛りは全楽器で共通。小さい音は小さく見える
  const ratio = devicePixelRatio || 1, seconds = span(), full = Math.max(60, ...tracks.map(t => t.top));
  for (const t of tracks) {
    const { canvas } = t; if (!canvas.clientWidth) continue;
    const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const c = canvas.getContext('2d'), per = seconds * RATE / BIN / w, played = play.pos / seconds * w, mid = h / 2;
    c.clearRect(0, 0, w, h);
    const end = Math.min(w, (session?.avail || 0) / seconds * w), step = Math.max(1, Math.round(ratio)) * 2;
    c.fillStyle = '#2c3843'; c.fillRect(0, mid - ratio / 2, end, ratio);
    c.fillStyle = t.color;
    for (let x = 0; x < end; x += step) {
      let top = 0; for (let i = Math.floor(x * per), n = Math.max(i + 1, Math.floor((x + step) * per)); i < n; i++) if (t.bars[i] > top) top = t.bars[i];
      if (!top) continue;
      const a = Math.max(ratio, top / full * h * .46); c.globalAlpha = x < played ? 1 : .42;
      c.fillRect(x, mid - a, step * .7, a * 2);
    }
    c.globalAlpha = 1;
    if (session?.avail) { c.fillStyle = '#fff'; c.fillRect(Math.min(w - ratio, played), 0, ratio * 1.5, h); }
  }
}

/* ---------------- 上から見た音場 ---------------- */
const svg = $('scene'), ns = 'http://www.w3.org/2000/svg', cx = 250, cy = 225, scale = 51;
function element(tag, attributes, text) {
  const el = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}
function draw() {
  svg.replaceChildren();
  for (let r = 1; r <= 4; r++) {
    svg.append(element('circle', { cx, cy, r: r * scale, fill: 'none', stroke: '#34414c', 'stroke-dasharray': r === 4 ? 'none' : '3 5' }));
    svg.append(element('text', { x: cx + 8, y: cy - r * scale + 13, fill: '#728595', 'font-size': 10 }, `${r} m`));
  }
  svg.append(element('path', { d: `M ${cx - 204} ${cy} H ${cx + 204} M ${cx} ${cy - 204} V ${cy + 204}`, stroke: '#34414c', fill: 'none' }));
  const head = element('g', { transform: `translate(${cx} ${cy}) rotate(${$('yaw').value})` });
  head.append(element('circle', { r: 15, fill: '#283b44', stroke: '#6cdcc5', 'stroke-width': 2 }));
  head.append(element('path', { d: 'M -5 -14 L 0 -25 L 5 -14 Z', fill: '#6cdcc5' }));
  head.append(element('path', { d: 'M -17 -5 V 5 M 17 -5 V 5', stroke: '#6cdcc5', 'stroke-width': 4, 'stroke-linecap': 'round' })); svg.append(head);
  for (const t of tracks) {
    t.glow = t.marker = null; if (!t.heard) continue;
    const g = element('g', { class: 'marker', transform: `translate(${cx - t.y * scale} ${cy - t.x * scale})`, tabindex: 0, 'aria-label': `${t.name} ${Math.hypot(t.x, t.y).toFixed(1)}メートル`, 'data-track': t.id });
    t.glow = element('circle', { r: 17, fill: t.color, opacity: 0 }); g.append(t.glow);
    g.append(element('circle', { r: 17, fill: t.color, stroke: t === selected ? 'white' : '#101419', 'stroke-width': t === selected ? 3 : 2 }));
    g.append(element('text', { 'text-anchor': 'middle', y: 4, 'font-weight': 700, 'font-size': 10, fill: '#10201e' }, t.name.slice(0, 3)));
    g.append(element('text', { 'text-anchor': 'middle', y: 29, 'font-size': 10, fill: t.color, stroke: '#101419', 'stroke-width': 3, 'paint-order': 'stroke' }, t.name));
    t.marker = g; svg.append(g);
  }
  showLevels();
}
// いま鳴っている楽器を、丸の光とランプで示す
function showLevels() {
  for (const t of tracks) {
    const v = play.on && !play.starved ? Math.sqrt(t.level) : 0, on = audible(t);
    t.dot.style.opacity = .3 + .7 * Math.min(1, v * 2);
    if (!t.marker) continue;
    t.glow.setAttribute('r', 17 + 22 * v); t.glow.setAttribute('opacity', on ? .38 * Math.min(1, v * 3) : 0);
    t.marker.setAttribute('opacity', !on ? .3 : play.on && v < .06 ? .55 : 1);
  }
}
function scenePoint(e) {
  const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse());
}
svg.addEventListener('pointerdown', e => {
  const marker = e.target.closest('[data-track]'); if (!marker) return;
  drag = selected = byId[marker.dataset.track]; svg.setPointerCapture(e.pointerId); draw(); syncTracks();
});
svg.addEventListener('pointermove', e => {
  if (!drag) return; const p = scenePoint(e); let x = (cy - p.y) / scale, y = (cx - p.x) / scale; const r = Math.hypot(x, y);
  if (r > 3.9) { x *= 3.9 / r; y *= 3.9 / r; } else if (r < 0.25) { x = r ? x * .25 / r : .25; y = r ? y * .25 / r : 0; }
  drag.x = x; drag.y = y; draw(); updateMix(); syncTracks();
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) svg.addEventListener(event, () => { drag = null; });
svg.addEventListener('wheel', e => { const marker = e.target.closest('[data-track]'); if (!marker) return; e.preventDefault(); const t = byId[marker.dataset.track]; t.z = limit(t.z - Math.sign(e.deltaY) * .1, -1, 2); syncTracks(); updateMix(); draw(); }, { passive: false });
svg.addEventListener('keydown', e => {
  const marker = e.target.closest('[data-track]'); if (!marker) return;
  const t = byId[marker.dataset.track], d = { ArrowUp: [.2, 0], ArrowDown: [-.2, 0], ArrowLeft: [0, .2], ArrowRight: [0, -.2] }[e.key];
  if (!d) return;
  e.preventDefault(); t.x = limit(t.x + d[0], -3.7, 3.7); t.y = limit(t.y + d[1], -3.7, 3.7); selected = t;
  draw(); svg.querySelector(`[data-track="${t.id}"]`)?.focus(); syncTracks(); updateMix();
});

/* ---------------- 再生 ---------------- */
async function ensureAudio() {
  if (audio) { await audio.ctx.resume(); return audio; }
  if (initializing) return initializing;
  initializing = (async () => {
    const ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'playback' });
    await ctx.resume();
    ctx.onerror = () => setStatus('音の出力でエラーが起きました。イヤホンなどの接続を確かめて、ページを読み直してください。');
    try {
      const master = ctx.createGain(), wet = ctx.createGain(), dry = ctx.createGain(); wet.connect(master); dry.connect(master);
      master.gain.value = dbGain(Number($('volume').value));
      await Promise.all(['808/static/lab/safety-limiter.js', 'worklet/multi-binaural-processor.js', 'deformer/stem-player.js'].map(f => ctx.audioWorklet.addModule(new URL(f + version, base))));
      const limiter = new AudioWorkletNode(ctx, 'lab-safety-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      const eq = new EqChain(ctx), preset = EQ_PRESETS[getSavedEq()] || EQ_PRESETS.flat;
      if (preset) { eq.setProfile(parseParametricEq(preset.text)); eq.enable(preset !== EQ_PRESETS.flat); }
      master.connect(eq.input); eq.output.connect(limiter).connect(ctx.destination);
      const renderer = new AudioWorkletNode(ctx, 'multi-binaural-processor', { numberOfInputs: 12, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers', processorOptions: { count: 12 } });
      renderer.connect(wet);
      const player = new AudioWorkletNode(ctx, 'stem-player', { numberOfInputs: 0, numberOfOutputs: 12, outputChannelCount: Array(12).fill(1) });
      player.port.onmessage = onPlayer;
      const inputs = tracks.map((t, i) => { const gain = ctx.createGain(); player.connect(gain, i); gain.connect(renderer, 0, i); gain.connect(dry); return gain; });
      const [item] = await loadManifest(base), hrtf = await loadPreparedHrtf(new URL(`hrtf/${item.file}`, base).href, item.file, ctx.sampleRate);
      const { meta, ...prepared } = hrtf; renderer.port.postMessage({ type: 'hrtf', data: applyFrontCue(prepared) });
      audio = { ctx, master, wet, dry, renderer, inputs, player }; updateMix(); return audio;
    } catch (e) { await ctx.close(); throw e; }
  })();
  try { return await initializing; } finally { initializing = null; }
}
function updateMix() {
  if (!audio) return;
  const { ctx, master, wet, dry, renderer, inputs } = audio, now = ctx.currentTime;
  for (const t of tracks) inputs[t.i].gain.setTargetAtTime(audible(t) ? dbGain(t.db) : 0, now, .02);
  const spatial = $('spatial').checked, room = $('room').checked;
  wet.gain.setTargetAtTime(spatial ? 1 : 0, now, .03); dry.gain.setTargetAtTime(spatial ? 0 : 1, now, .03);
  master.gain.setTargetAtTime(dbGain(Number($('volume').value)), now, .03);
  renderer.port.postMessage({ type: 'params', head: { yaw: -Number($('yaw').value) * DEG, pitch: 0, roll: 0 }, on: { refl: room, diffuse: room, reverb: room }, sources: tracks.map(t => ({ i: t.i, x: t.x, y: t.y, z: t.z })) });
}
function onPlayer({ data: d }) {
  if (d.type === 'ended') { play.on = false; showPlay(); return; }
  play.pos = d.pos / RATE; play.starved = d.starved;
  tracks.forEach((t, i) => { t.level = Math.max(d.peak[i], t.level * .82); });
}
const send = (m, t) => audio?.player.port.postMessage(m, t);
function showPlay() { $('play').textContent = play.on ? 'Ⅱ 一時停止' : '▶ 再生'; }
async function setPlaying(on) {
  if (on && !session?.avail) return;
  if (on) { await ensureAudio(); if (session.total && play.pos >= session.total - .01) seek(0); }
  if (session) session.started = true;
  play.on = on; send({ type: on ? 'play' : 'pause' }); showPlay();
}
function seek(seconds) {
  play.pos = limit(seconds, 0, Math.max(0, session.avail - .05));
  send({ type: 'seek', pos: Math.round(play.pos * RATE) }); audio?.renderer.port.postMessage({ type: 'reset' });
}
let frame = 0;
function tick() {
  requestAnimationFrame(tick);
  if (frame++ % 3) return;
  const total = session?.total || session?.expect || session?.avail || 0;
  $('time').textContent = `${clock(play.pos)} / ${clock(total)}`;
  if (document.activeElement !== $('seek') || play.on) { $('seek').max = total || 1; $('seek').value = play.pos; }
  if (play.on && play.starved && session && !session.total) $('time').textContent += '（分離待ち）';
  showLevels(); drawWaves();
}

/* ---------------- 分離した音の受け取り ---------------- */
function newSession(title, { expect = 0, live = false } = {}) {
  endSession();
  session = { id: ++sessionId, title, expect, live, avail: 0, total: 0, started: false, loud: 0, rate: 0 };
  Object.assign(play, { pos: 0, on: false, starved: false }); showPlay();
  for (const t of tracks) Object.assign(t, { heard: false, level: 0, mute: false, solo: false, db: 0, bars: new Uint8Array(3000), top: 0, rms: 0 });
  send({ type: 'clear' }); send({ type: 'loop', loop: $('loop').checked }); audio?.renderer.port.postMessage({ type: 'reset' });
  $('title').textContent = title; $('speed').textContent = '';
  for (const id of ['play', 'stop', 'seek']) $(id).disabled = true;
  draw(); syncTracks(); updateMix(); return session;
}
function endSession() {
  if (!session) return;
  session.stopCapture?.(); worker?.postMessage({ type: 'cancel', id: session.id });
  session.reject?.(new DOMException('中止', 'AbortError')); setBusy(false);
}
function addChunk(s, { start, length, stems, peaks, rms }) {
  if (s !== session) return;
  // 曲全体の大きさに比べて十分に聞こえる楽器だけを「鳴っている」とみなす（いちばん大きいところから -25 dB まで）。
  // それより小さいものは、ほとんどが分離の漏れ。一覧から外すだけで、音は消さない
  s.loud = Math.max(s.loud, rms[12]);
  let changed = !s.avail;
  tracks.forEach((t, i) => {
    t.rms = Math.max(t.rms, rms[i]);
    // 静かな前奏のかすかな音で選ばれた楽器は、曲が大きくなったら外す（操作した楽器は残す）
    const heard = t.rms > Math.max(1e-3, s.loud * .056) || t.heard && (t.mute || t.solo || t.db !== 0);
    if (heard !== t.heard) { t.heard = heard; changed = true; if (!heard && selected === t) selected = null; }
    const at = Math.round(start / BIN), need = at + Math.ceil(length / BIN);
    if (t.bars.length < need) { const old = t.bars; t.bars = new Uint8Array(need * 2); t.bars.set(old); }
    if (peaks[i]) { t.bars.set(peaks[i], at); t.top = peaks[i].reduce((a, b) => Math.max(a, b), t.top); }
  });
  send({ type: 'chunk', start, length, stems }, stems.filter(Boolean).map(v => v.buffer));
  s.avail = (start + length) / RATE;
  for (const id of ['play', 'stop', 'seek']) $(id).disabled = false;
  if (changed) { draw(); syncTracks(); updateMix(); }
}
function finish(s, samples) { s.total = samples / RATE; send({ type: 'total', total: samples }); }
/** 途切れずに最後まで鳴らせる見込みが立ったら、自動で再生を始める */
function autoStart(s, took) {
  if (s.started) return;
  s.rate = s.rate ? s.rate * .5 + took.speed * .5 : took.speed;
  if (s.live) { s.started = true; setTimeout(() => { if (s === session && !play.on) setPlaying(true); }, 300 + took.seconds * 400); return; }
  const left = s.expect - s.avail;
  if (left <= 0 || s.rate >= 1.05 && s.avail > took.seconds * 1.1 || left / s.rate < s.expect) setPlaying(true);
}
function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL(`separator-worker.js${version}${new URLSearchParams(location.search).has('f32') ? `${version ? '&' : '?'}f32` : ''}`, import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: d }) => {
    if (d.type === 'model') { if (session?.busy && !session.avail) setStatus(d.compile ? 'GPU の準備中…' : d.cached ? 'モデルを読み込み中…' : `モデルをダウンロード中 ${Math.round(d.p * 88)} / 88 MB（初回だけ）`, d.compile ? -1 : d.p); return; }
    const s = session; if (!s || d.id !== undefined && d.id !== s.id) return;
    if (d.type === 'first') { if (!s.live) setStatus('最初の 4 秒を分離中…', d.p); }
    else if (d.type === 'chunk') {
      addChunk(s, d);
      const speed = d.seconds / d.took;
      if (speed < 50) $('speed').textContent = `${d.level} ・ 実時間の ${speed.toFixed(1)} 倍速`; // 無音の区間は計算しないので数えない
      const lag = d.have / RATE - s.avail; // まだ分離していない長さ
      if (s.live) {
        if (s.closing) setStatus(`残りを分離中… ${clock(s.avail)} / ${clock(d.have / RATE)}`, -1);
        else if (lag > 12) setStatus(`取り込み中 ${clock(d.have / RATE)} ・ この GPU では処理が追いついていません。一時停止して取り込みを続け、終わってから再生すると途切れません`, -1);
        else setStatus(`取り込み中 ${clock(d.have / RATE)} ・ 再生は約 ${Math.max(0, d.have / RATE - play.pos).toFixed(0)} 秒遅れ`, -1);
      }
      else setStatus(speed < 1 && !s.started ? `分離中 ${clock(s.avail)} / ${clock(s.expect)}（途切れない分がたまったら自動で再生します）` : `分離中 ${clock(s.avail)} / ${clock(s.expect)}`, s.avail / s.expect);
      autoStart(s, { seconds: d.took, speed });
    } else if (d.type === 'done') { finish(s, d.length); s.resolve(); }
    else if (d.type === 'error') s.reject?.(new Error(d.message)) ?? setStatus(`エラー: ${d.message}`);
  };
  worker.onerror = e => { session?.reject?.(new Error(e.message || '分離処理を開始できません。')); worker = null; };
  return worker;
}
function setBusy(value) {
  $('cancel').hidden = !value; if (!value) $('captureStop').hidden = true;
  for (const id of ['loadDemo', 'separateDemo', 'nextDemo', 'loadYoutube', 'loadFile']) $(id).disabled = value;
}
async function run(action) {
  setBusy(true); const before = sessionId;
  try { await action(); }
  catch (e) { if (e.name !== 'AbortError') setStatus(`エラー: ${e.message}`); }
  finally { if (sessionId <= before + 1) setBusy(false); if (session) session.busy = false; }
}
function separation(s) { s.busy = true; return new Promise((resolve, reject) => { s.resolve = resolve; s.reject = reject; }); }

/* ---------------- 音源ごとの入口 ---------------- */
function check(response) { if (!response.ok) throw new Error(`HTTP ${response.status} (${response.url})`); return response; }
const decode = data => new OfflineAudioContext(2, 1, RATE).decodeAudioData(data);
const fetchAudio = async url => decode(await check(await fetch(url)).arrayBuffer());

async function separateBytes(bytes, title, seconds) {
  setStatus('音声を読み込み中…', -1);
  const [buffer] = await Promise.all([decode(bytes).catch(() => { throw new Error('この形式の音声は読み込めません。'); }), ensureAudio()]);
  const n = Math.min(buffer.length, seconds ? Math.floor(seconds * RATE) : Infinity);
  const left = buffer.getChannelData(0).slice(0, n), right = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1)).slice(0, n);
  const s = newSession(title, { expect: n / RATE }); setBusy(true);
  const done = separation(s), w = getWorker();
  w.postMessage({ type: 'start', id: s.id, quality: $('quality').value });
  w.postMessage({ type: 'audio', id: s.id, left, right }, [left.buffer, right.buffer]);
  w.postMessage({ type: 'end', id: s.id });
  await done; setStatus('分離が終わりました。');
}
async function separateTab() {
  const { ctx } = await ensureAudio(), seconds = Number($('length').value);
  setStatus('YouTube のタブを選び、「タブの音声も共有する」をオンにしてください。', -1);
  const w = getWorker(); w.postMessage({ type: 'load' });
  let title = 'タブの音声'; try { title = `YouTube · ${new URL(youtubeVideoURL($('url').value)).searchParams.get('v')}`; } catch { /* URL なしでも取り込める */ }
  let s = null, got = 0; const early = [];
  const push = (left, right) => {
    if (seconds) { const room = seconds * RATE - got; if (room <= 0) return; if (left.length > room) { left = left.slice(0, room); right = right.slice(0, room); } }
    if (s.heardSound || left.some(v => Math.abs(v) > 1e-3) || right.some(v => Math.abs(v) > 1e-3)) { if (!s.heardSound) { s.heardSound = true; setStatus('取り込み中… 最初の音が出るまで数秒かかります。', -1); } got += left.length; }
    w.postMessage({ type: 'audio', id: s.id, left, right }, [left.buffer, right.buffer]);
    if (seconds && got >= seconds * RATE) s.stopCapture?.();
  };
  const stop = await captureTabAudio(ctx, {
    onAudio: (l, r) => { if (s) push(l, r); else early.push([l, r]); },
    onEnd: () => { if (!s) return; s.closing = true; $('captureStop').hidden = true; w.postMessage({ type: 'end', id: s.id }); if (s === session && s.heardSound) setStatus('残りを分離中…', -1); },
  });
  s = newSession(title, { live: true }); setBusy(true); s.stopCapture = stop;
  const done = separation(s);
  w.postMessage({ type: 'start', id: s.id, quality: $('quality').value, live: true });
  setStatus('準備できました。YouTube のタブで再生してください。', -1);
  $('captureStop').hidden = false; $('captureStop').onclick = stop;
  for (const [l, r] of early.splice(0)) push(l, r);
  await done; setStatus(s.avail ? '分離が終わりました。もう一度聴くこともできます。' : '音が入っていませんでした。YouTube のタブで再生してから終えてください。');
}
async function loadDemo() {
  const index = Number($('examples').value), e = examples[index]; if (!e) throw new Error('公式サンプルを選択してください。');
  setStatus('公式の分離済みサンプルを読み込み中…', -1);
  const [pairs] = await Promise.all([Promise.all(Object.entries(e.stems).map(async ([key, path]) => [key, await fetchAudio(new URL(path, demoBase))])), ensureAudio()]);
  const length = Math.min(...pairs.map(([, b]) => b.length)), stems = Array(12).fill(null), peaks = Array(12).fill(null), rms = new Float32Array(13), mix = new Float32Array(length);
  for (const [key, buffer] of pairs) {
    const pcm = new Int16Array(length), bars = new Uint8Array(Math.ceil(length / BIN)), ch = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)); let sum = 0;
    for (let i = 0; i < length; i++) {
      let v = 0; for (const c of ch) v += c[i] / ch.length;
      sum += v * v; mix[i] += v; pcm[i] = limit(Math.round(v * 16384), -32767, 32767); bars[i / BIN | 0] = Math.max(bars[i / BIN | 0], Math.min(255, Math.ceil(Math.sqrt(Math.abs(v)) * 220)));
    }
    const i = byId[key].i; stems[i] = pcm; peaks[i] = bars; rms[i] = Math.sqrt(sum / length);
  }
  rms[12] = Math.sqrt(mix.reduce((a, v) => a + v * v, 0) / length);
  $('loop').checked = true;
  const s = newSession(`公式 #${index + 1} · ${Object.keys(e.stems).map(label).join(' / ')}`);
  addChunk(s, { start: 0, length, stems, peaks, rms }); finish(s, length);
  setStatus('公式の分離結果を再生しています。'); await setPlaying(true);
}

/* ---------------- 画面の操作 ---------------- */
for (const t of tracks) makeTrack(t);
layout('stage');
for (const button of document.querySelectorAll('[data-tab]')) button.addEventListener('click', () => { for (const b of document.querySelectorAll('[data-tab]')) { const same = b === button; b.setAttribute('aria-selected', same); $(b.dataset.tab).hidden = !same; } });
for (const [name, id] of youtubeSamples) $('youtubeExamples').add(new Option(name, `https://www.youtube.com/watch?v=${id}`));
$('youtubeExamples').addEventListener('change', () => { $('url').value = $('youtubeExamples').value; });
$('openYoutube').onclick = () => { try { window.open(youtubeVideoURL($('url').value), '_blank', 'noopener'); setStatus('動画のタブを開きました。この画面に戻って ② を押してください。'); } catch { setStatus('YouTube 動画の URL を入力してください。'); } };
$('loadYoutube').onclick = () => run(separateTab);
$('loadFile').onclick = () => run(async () => { const file = $('audioFile').files[0]; if (!file) throw new Error('音声ファイルを選択してください。'); await separateBytes(await file.arrayBuffer(), file.name, Number($('length').value)); });
$('loadDemo').onclick = () => run(loadDemo);
$('nextDemo').onclick = () => { if (examples.length) { $('examples').value = (Number($('examples').value) + 1) % examples.length; run(loadDemo); } };
$('separateDemo').onclick = () => run(async () => {
  const index = Number($('examples').value), e = examples[index]; if (!e) throw new Error('公式サンプルを選択してください。');
  $('loop').checked = true; setStatus('公式のミックス音源を取得中…', -1);
  await separateBytes(await check(await fetch(new URL(e.mixture, demoBase))).arrayBuffer(), `この PC で分離 · 公式 #${index + 1}`);
});
$('cancel').onclick = () => { const s = session; endSession(); if (s?.avail) finish(s, Math.round(s.avail * RATE)); setStatus(s?.avail ? '中止しました。分離できたところまで再生できます。' : '中止しました。'); };
$('play').onclick = () => setPlaying(!play.on).catch(e => setStatus(`再生エラー: ${e.message}`));
$('stop').onclick = () => { setPlaying(false); seek(0); };
$('seek').addEventListener('input', () => seek(Number($('seek').value)));
$('loop').onchange = () => send({ type: 'loop', loop: $('loop').checked });
$('hideQuiet').onchange = syncTracks;
$('stageLayout').onclick = () => layout('stage'); $('circleLayout').onclick = () => layout('circle'); $('randomLayout').onclick = () => layout('random');
$('resetMix').onclick = () => { for (const t of tracks) Object.assign(t, { mute: false, solo: false, db: 0 }); syncTracks(); updateMix(); draw(); };
for (const id of ['volume', 'yaw', 'spatial', 'room']) $(id).addEventListener('input', () => { $('volumeValue').textContent = `${$('volume').value} dB`; $('yawValue').textContent = `${$('yaw').value}°`; updateMix(); draw(); });
fetch(`examples.json${version}`).then(check).then(r => r.json()).then(data => { examples = data; $('examples').replaceChildren(...data.map((e, i) => new Option(`${String(i + 1).padStart(2, '0')} · ${label(e.anchor)} / ${Object.keys(e.stems).map(label).join('・')}`, i))); }).catch(e => setStatus(e.message));
if (!navigator.gpu) setStatus('このブラウザは WebGPU に対応していません。最新の Chrome / Edge で開いてください（公式デモの試聴はできます）。');
tick();
