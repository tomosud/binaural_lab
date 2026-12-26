// Spatial Stems: ブラウザだけで音楽を楽器に分け、立体音響で鳴らす。
// 分離は separator-worker.js、再生は stem-player.js（どちらも 44.1 kHz）が受け持つ。
import { youtubeVideoURL, captureTabAudio } from './tab-audio.js?v=849b3b40b4';
import { PlayerLink, Video } from './youtube.js?v=849b3b40b4';
import { Waves, RATE, BIN } from './waves.js?v=849b3b40b4';
import { SONGS } from './songs.js?v=849b3b40b4';
import { PARAMS, PRESETS, PICKS, TWEAKS, NEUTRAL, PartEffects, makeReverb, isNeutral, presetOf } from './effects.js?v=849b3b40b4';
import { loadManifest, loadPreparedHrtf } from '../js/hrtf-loader.js?v=849b3b40b4';
import { applyFrontCue } from '../js/front-cue.js?v=849b3b40b4';
import { EqChain, EQ_PRESETS, parseParametricEq, getSavedEq } from '../js/eq.js?v=849b3b40b4';

const $ = id => document.getElementById(id);
const base = new URL('../', import.meta.url);
// キャッシュバスター。この app.js に付いた ?v=… を、実行時に読むファイルにも付ける（tools/deformer/stamp.mjs）
const version = new URL(import.meta.url).search;
// 波形の 1 本 (BIN) = 20 ms。separator-worker.js と同じ
const slots = [
  ['drums', 'ドラム', '#ff9d4d', '🥁'], ['bass', 'ベース', '#b48cff', '𝄢'], ['vocals', 'ボーカル', '#4fe0b5', '🎤'],
  ['piano', 'ピアノ', '#ffe066', '🎹'], ['ac_guitar', 'アコギ', '#62b6ff', '🎸'], ['e_guitar', 'エレキギター', '#ff7fb0', '⚡'],
  ['wind', '管楽器', '#e6acff', '🎷'], ['pitched_perc', '音程打楽器', '#a4e05a', '🔔'], ['keys', 'シンセ / 鍵盤', '#4fd8ee', '🎛️'],
  ['sitar', 'シタール', '#ffc08a', '🪕'], ['sfx', '効果音', '#c3c7e6', '💥'], ['strings', '弦楽器', '#ff8f85', '🎻'],
];
const tracks = slots.map(([id, name, color, icon], i) => ({ id, name, color, icon, i, x: 0, y: 0, z: 0, db: 0, mute: false, heard: false, level: 0, top: 0, bars: new Uint8Array(0), fx: { ...NEUTRAL } }));
const byId = Object.fromEntries(tracks.map(t => [t.id, t]));
// 部屋。大きさ (m)、残響時間 rt60 (秒)、壁がはね返す割合、壁で高音が落ち始める高さ (Hz)、初期反射・残響・散った反射の量 (dB)
// 曲には録音のときの響きがもう入っているので、足す量は控えめにし、直接届く音がいつも主役になるようにする
const ROOMS = {
  studio: { room: { W: 12, D: 11, H: 3.6, lx: 6, ly: 5.5, lz: 1.2, rt60: .25, wallRefl: .45, wallLp: 3500 }, trim: [-6, -8, -6] },
  live: { room: { W: 16, D: 14, H: 5, lx: 7, ly: 7, lz: 1.4, rt60: .8, wallRefl: .55, wallLp: 4500 }, trim: [-5, -6, -5] },
  hall: { room: { W: 34, D: 26, H: 14, lx: 14, ly: 13, lz: 1.6, rt60: 1.9, wallRefl: .6, wallLp: 5000 }, trim: [-3, -4, -6] },
};
const DEG = Math.PI / 180;
const limit = (v, min, max) => Math.max(min, Math.min(max, v));
const dbGain = d => 10 ** (d / 20);
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const setStatus = (message, done = null) => {
  $('status').textContent = $('waitNote').textContent = message;
  if (done === null || done < 0) $('waitBar').removeAttribute('value'); else $('waitBar').value = done;
  $('progress').hidden = done === null;
  if (done === null || done < 0) $('progress').removeAttribute('value'); else $('progress').value = done;
};

let audio, initializing, worker, selected = null, drag = null;
// 1 回の読み込みの状態。avail: 分離できた長さ, total: 曲の長さ（取り込み中は 0）, expect: 分かっていれば全体の長さ
let session = null, sessionId = 0;
const play = { pos: 0, at: 0, on: false, starved: false };
// 「これだけ」「これ以外」を押す前の組み合わせ（ミュート中のパート）。もう一度押すと戻る
let before = null;
// 音が鳴り始めるまで、動画の上に「何を待っているか」を出す
let waiting = '';
let fxOpen = false; // エフェクトの欄。選んだ楽器のところにだけ開く

/* ---------------- 元に戻す・やり直す ---------------- */
const snapshot = () => ({ tracks: tracks.map(({ mute, db, x, y, z, fx }) => ({ mute, db, x, y, z, fx })), spatial: $('spatial').checked, room: $('room').value, amount: $('roomAmount').value, yaw: $('yaw').value });
const history = { undo: [], redo: [], now: null, tag: '', at: 0, depth: 0 };
/** 変更はここを通す。同じつまみを続けて動かした分 (tag) は 1 回にまとめる */
function act(tag, change) {
  history.depth++; try { change(); } finally { history.depth--; }
  if (history.depth) return;
  const next = snapshot(), t = performance.now(); if (JSON.stringify(next) === JSON.stringify(history.now)) return;
  if (!tag || tag !== history.tag || t - history.at > 1200) { history.undo.push(history.now); if (history.undo.length > 100) history.undo.shift(); }
  Object.assign(history, { now: next, redo: [], tag, at: t }); showHistory();
}
function travel(from, to, message) {
  const s = history[from].pop(); if (!s) { toast('これ以上はありません'); return; }
  history[to].push(history.now); Object.assign(history, { now: s, tag: '' }); before = null;
  tracks.forEach((t, i) => { Object.assign(t, s.tracks[i]); audio?.effects[i].set(t.fx); });
  $('spatial').checked = s.spatial; $('room').value = s.room; $('roomAmount').value = s.amount; $('yaw').value = s.yaw; showSettings();
  mixChanged(); showHistory(); toast(message);
}
const undo = () => travel('undo', 'redo', '元に戻しました'), redo = () => travel('redo', 'undo', 'やり直しました');
function forget() { Object.assign(history, { undo: [], redo: [], now: snapshot(), tag: '' }); showHistory(); }
function showHistory() { $('undo').disabled = !history.undo.length; $('redo').disabled = !history.redo.length; }
let toasting; function toast(text) { $('toast').textContent = text; $('toast').classList.add('on'); clearTimeout(toasting); toasting = setTimeout(() => $('toast').classList.remove('on'), 1400); }

/* ---------------- 音の配置 ---------------- */
function layout(kind) {
  const heard = tracks.filter(t => t.heard), list = kind === 'stage' || !heard.length ? tracks : heard;
  const rotate = kind === 'random' ? Math.random() * 2 * Math.PI : 0;
  const stage = { drums: [3, 0], strings: [3, 1.2], wind: [2.75, 2.35], pitched_perc: [3, -1.2], piano: [2.75, -2.35], bass: [1.95, 1.1], keys: [1.95, -1.1], vocals: [1.55, 0], ac_guitar: [1.3, 2.05], e_guitar: [1.3, -2.05], sitar: [1.85, 3], sfx: [-2, 0] };
  list.forEach((t, index) => {
    if (kind === 'stage') { [t.x, t.y] = stage[t.id]; t.z = 0; return; }
    const angle = rotate + (index + (kind === 'random' ? Math.random() * 0.8 : 0)) * 2 * Math.PI / list.length;
    const r = kind === 'random' ? 0.8 + Math.random() * 2.6 : 2.7;
    t.x = Math.cos(angle) * r; t.y = Math.sin(angle) * r;
    t.z = kind === 'random' ? Math.random() * 1.8 - 0.9 : 0;
  });
  draw(); updateMix(); syncTracks();
}

/* ---------------- 楽器の一覧 ---------------- */
function makeTrack(t) {
  const row = document.createElement('div'); row.className = 'track'; row.dataset.id = t.id; row.style.setProperty('--c', t.color);
  row.innerHTML = `<div class="head"><i class="dot">${t.icon}</i><span class="name">${t.name}</span>
    <button class="only" aria-pressed="false" title="このパートだけ鳴らす（もう一度押すと元の組み合わせに戻る）">これだけ</button><button class="except" aria-pressed="false" title="このパート以外を鳴らす（もう一度押すと元の組み合わせに戻る）">これ以外</button><button class="mute" aria-label="${t.name} ミュート" title="ミュート" aria-pressed="false">M</button><button class="fx" aria-expanded="false" aria-pressed="false" title="エフェクト">FX</button>
    <input class="gain" type="range" min="-40" max="12" value="0" aria-label="${t.name} 音量"><output class="db">0 dB</output></div>
    <canvas class="wave" aria-label="${t.name} の波形"></canvas>
    <label class="height">高さ <input type="range" min="-1" max="2" step="0.1" value="0" aria-label="${t.name} 高さ"><output>0 m</output><span class="position"></span></label>
    <div class="effects" hidden><div class="presets">${PICKS[t.id].split(' ').map(id => `<button data-preset="${id}" aria-pressed="false">${PRESETS[id].icon} ${PRESETS[id].name}</button>`).join('')}<select class="more" aria-label="${t.name} ほかのエフェクト"><option value="">ほか…</option>${Object.keys(PRESETS).filter(id => !PICKS[t.id].split(' ').includes(id)).map(id => `<option value="${id}">${PRESETS[id].icon} ${PRESETS[id].name}</option>`).join('')}</select><button class="clear" title="この楽器の音量とエフェクトを戻す（R）">↺ 戻す</button></div>
    <div class="params">${PARAMS.map(([id, name, min, max, step]) => `<label><span>${name}</span><input type="range" data-param="${id}" min="${min}" max="${max}" step="${step}" aria-label="${t.name} ${name}"><output></output></label>`).join('')}</div></div>`;
  t.row = row; t.dot = row.querySelector('.dot'); t.canvas = row.querySelector('.wave');
  row.addEventListener('pointerdown', () => select(t)); row.addEventListener('focusin', () => select(t));
  row.querySelector('.mute').addEventListener('click', () => toggle(t));
  for (const mode of ['only', 'except']) row.querySelector(`.${mode}`).addEventListener('click', () => isolate(mode, t));
  row.querySelector('.gain').addEventListener('input', e => act(`db ${t.id}`, () => { t.db = Number(e.target.value); syncTracks(); updateMix(); }));
  row.querySelector('.height input').addEventListener('input', e => act(`z ${t.id}`, () => { t.z = Number(e.target.value); syncTracks(); updateMix(); draw(); }));
  row.querySelector('.fx').addEventListener('click', () => { fxOpen = row.querySelector('.effects').hidden; selected = t; syncTracks(); reveal(t); });
  for (const b of row.querySelectorAll('[data-preset]')) b.addEventListener('click', () => setEffect(t, b.getAttribute('aria-pressed') === 'true' ? { ...NEUTRAL } : { ...PRESETS[b.dataset.preset].fx }));
  row.querySelector('.more').addEventListener('change', e => { setEffect(t, { ...(PRESETS[e.target.value]?.fx ?? NEUTRAL) }); e.target.blur(); });
  row.querySelector('.clear').addEventListener('click', () => resetPart(t));
  for (const i of row.querySelectorAll('[data-param]')) i.addEventListener('input', () => setEffect(t, { ...t.fx, [i.dataset.param]: Number(i.value) }, `${i.dataset.param} ${t.id}`));
  $('tracks').append(row);
  // 上に並べる押しボタン。押すたびにオン・オフし、押したままなぞると同じ状態にそろえる
  const chip = t.chip = document.createElement('button'); chip.className = 'chip'; chip.style.setProperty('--c', t.color); chip.dataset.chip = t.id;
  chip.innerHTML = `<i>${t.icon}</i><span>${t.name}</span><small></small>`; $('chips').append(chip);
}
/** 左の音場と右の一覧で、同じ楽器を選ぶ */
function select(t, show = false) { if (selected !== t) { selected = t; draw(); syncTracks(); } if (show && t) reveal(t); }
// 選んだ楽器の行が見えるところまで、一覧の中だけを動かす
function reveal(t) {
  const box = $('tracks'); if (box.scrollHeight <= box.clientHeight + 1) return;
  const a = box.getBoundingClientRect(), b = t.row.getBoundingClientRect();
  if (b.top < a.top || b.height > a.height) box.scrollBy({ top: b.top - a.top - 4, behavior: 'smooth' }); else if (b.bottom > a.bottom) box.scrollBy({ top: b.bottom - a.bottom + 4, behavior: 'smooth' });
}
const setEffect = (t, fx, tag = '') => act(tag, () => { t.fx = fx; audio?.effects[t.i].set(fx); syncTracks(); updateMix(); });
const resetPart = t => { act('', () => { t.db = 0; setEffect(t, { ...NEUTRAL }); }); toast(`${t.name} を戻しました`); };
const resetAll = () => { act('', () => { for (const t of tracks) { t.db = 0; setEffect(t, { ...NEUTRAL }); } setAll(false); }); toast('全部戻しました（Ctrl + Z で取り消し）'); };
// パートのオン・オフはすべてここを通す。muted(t) が true のパートを消す
function choose(muted, keep = false, tag = '') { act(tag, () => { if (!keep) before = null; const next = tracks.map(muted); tracks.forEach((t, i) => { t.mute = next[i]; }); mixChanged(); }); }
/** 1 つだけ切り替える。自分で選んだパートは、あとで小さな音とみなされても一覧に残す */
const toggle = (t, mute = !t.mute, tag = '') => { t.picked = true; selected = t; choose(x => x === t ? mute : x.mute, false, tag); };
const isOnly = t => tracks.every(x => x.mute === (x !== t)), isExcept = t => tracks.every(x => x.mute === (x === t));
/** 「これだけ」「これ以外」。もう一度押すと、押す前の組み合わせに戻る */
function isolate(mode, t) {
  t.picked = true; selected = t;
  if (mode === 'only' ? isOnly(t) : isExcept(t)) { const back = before; choose(x => back ? back.has(x) : false); return; }
  if (!before) before = new Set(tracks.filter(x => x.mute));
  choose(x => (x === t) === (mode === 'except'), true);
}
const setAll = muted => choose(() => muted);
{ // なぞって切り替え
  let paint = null, stroke = 0; const box = $('chips'), at = e => byId[document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-chip]')?.dataset.chip];
  const put = t => { if (t && t.heard && t.mute !== paint) { toggle(t, paint, `paint ${stroke}`); reveal(t); } };
  box.addEventListener('pointerdown', e => { const t = at(e); if (e.button || !t) return; paint = !t.mute; stroke++; box.setPointerCapture(e.pointerId); put(t); });
  box.addEventListener('pointermove', e => { if (paint !== null) put(at(e)); });
  for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => { paint = null; });
  box.addEventListener('click', e => { if (e.detail === 0) { const t = byId[e.target.closest('[data-chip]')?.dataset.chip]; if (t) { toggle(t); reveal(t); } } }); // キーボードの Enter
}
const mixChanged = () => { syncTracks(); updateMix(); draw(); waves.key = ''; };
const audible = t => !t.mute;
function syncTracks() {
  const hide = $('hideQuiet').checked, quiet = tracks.filter(t => !t.heard), ready = !!session?.avail;
  for (const t of tracks) {
    const { row } = t, q = c => row.querySelector(c);
    row.classList.toggle('silent', !t.heard); row.classList.toggle('hidden', !t.heard && (hide || !ready));
    row.classList.toggle('selected', t === selected); row.classList.toggle('muted', !audible(t));
    row.querySelectorAll('button,input').forEach(el => { el.disabled = !t.heard; });
    q('.mute').setAttribute('aria-pressed', String(t.mute));
    for (const mode of ['only', 'except']) q(`.${mode}`).setAttribute('aria-pressed', String(ready && (mode === 'only' ? isOnly(t) : isExcept(t))));
    q('.effects').hidden = !(fxOpen && t === selected && t.heard);
    q('.fx').setAttribute('aria-pressed', String(!isNeutral(t.fx))); q('.fx').textContent = PRESETS[presetOf(t.fx)]?.icon ?? 'FX'; q('.fx').setAttribute('aria-expanded', String(!q('.effects').hidden));
    q('.gain').value = t.db; q('.db').textContent = `${t.db} dB`;
    q('.height input').value = t.z; q('.height output').textContent = `${t.z.toFixed(1)} m`;
    q('.position').textContent = `${Math.hypot(t.x, t.y).toFixed(1)} m / ${Math.round(Math.atan2(-t.y, t.x) / DEG)}°`;
    if (!q('.effects').hidden) {
      const now = presetOf(t.fx), more = q('.more'), tweak = TWEAKS[t.fx.type]; for (const b of row.querySelectorAll('[data-preset]')) b.setAttribute('aria-pressed', String(b.dataset.preset === now));
      more.value = now; if (more.selectedIndex < 0) more.value = ''; more.classList.toggle('on', !!more.value);
      for (const [id, , , , , show] of PARAMS) {
        const i = q(`[data-param=${id}]`); i.value = t.fx[id]; i.nextElementSibling.textContent = (id === 'tweak' && tweak ? tweak[1] : show)(t.fx[id]);
        i.parentElement.hidden = id === 'amount' ? t.fx.type === 'none' : id === 'tweak' ? !tweak : id === 'time' && !t.fx.echo; if (id === 'tweak' && tweak) i.previousElementSibling.textContent = tweak[0];
      }
    }
  }
  $('stemCount').textContent = ready && quiet.length < tracks.length ? `${tracks.length - quiet.length} 種類の楽器` : '';
  $('quiet').hidden = !(ready && hide && quiet.length);
  $('quiet').textContent = `ほとんど鳴っていない: ${quiet.map(t => t.name).join('、')}`;
  $('timeline').hidden = !ready;
  const heard = tracks.filter(t => t.heard), on = heard.filter(t => !t.mute), off = heard.filter(t => t.mute);
  heard.forEach((t, i) => { t.chip.title = `${t.name}（${i + 1} キーでオン・オフ）`; t.chip.querySelector('small').textContent = i < 9 ? i + 1 : ''; });
  for (const t of tracks) { t.chip.hidden = !t.heard; t.chip.setAttribute('aria-pressed', String(!t.mute)); t.chip.classList.toggle('selected', t === selected); }
  $('playing').textContent = !off.length ? '全部' : !on.length ? '上から選んでください' : off.length === 1 ? `${off[0].name} 以外` : on.map(t => t.name).join('・');
  $('allOn').disabled = !tracks.some(t => t.mute); $('allOff').disabled = tracks.every(t => t.mute);
}
const length = () => session ? Math.max(session.total || session.expect, session.avail) : 0;
// 再生位置の知らせは 1 秒に 30 回なので、間は時計で補ってなめらかに流す
const position = () => play.on && !play.starved ? Math.min(play.pos + Math.min(.1, (performance.now() - play.at) / 1000), length()) : play.pos;

/* ---------------- 上から見た音場 ---------------- */
const svg = $('scene'), ns = 'http://www.w3.org/2000/svg', cx = 250, cy = 225, scale = 51;
function element(tag, attributes, text) {
  const el = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}
function draw() {
  svg.replaceChildren(); const idle = !session?.avail; // 曲が始まるまでは、全員が寝て待っている
  ['#382470', '#33206a', '#2d1b60', '#271656'].forEach((fill, i) => svg.append(element('circle', { cx, cy, r: (4 - i) * scale, fill })));
  for (let r = 1; r <= 4; r++) svg.append(element('text', { x: cx + 6, y: cy - r * scale + 13, fill: '#8d78c9', 'font-size': 10 }, `${r} m`));
  for (const [text, x, y] of [['前', cx, 16], ['後ろ', cx, 444], ['左', 16, cy + 4], ['右', 484, cy + 4]]) svg.append(element('text', { x, y, 'text-anchor': 'middle', fill: '#c3b4ea', 'font-size': 12, 'font-weight': 800 }, text));
  // 聴いている人。鼻の向きが前
  const head = element('g', { transform: `translate(${cx} ${cy}) rotate(${$('yaw').value})` });
  head.append(element('path', { d: 'M -5 -15 L 0 -24 L 5 -15 Z', fill: '#ffd9b8' }), element('circle', { r: 16, fill: '#ffd9b8' }), element('path', { d: 'M -15 -3 A 15 15 0 0 1 15 -3 Q 0 6 -15 -3 Z', fill: '#5b3a29', transform: 'rotate(180)' }));
  head.append(element('path', { d: 'M -17 0 A 17 17 0 0 1 17 0', fill: 'none', stroke: '#ffd43d', 'stroke-width': 4 }), element('path', { d: 'M -18 -5 V 6 M 18 -5 V 6', stroke: '#ff6a5b', 'stroke-width': 7, 'stroke-linecap': 'round' })); svg.append(head);
  for (const t of tracks) {
    t.marker = null; if (!t.heard && !idle) continue;
    const asleep = idle || t.mute, on = t === selected && !idle;
    const g = element('g', { class: idle ? 'marker sleeping' : 'marker', transform: `translate(${cx - t.y * scale} ${cy - t.x * scale})`, 'aria-label': `${t.name} ${Math.hypot(t.x, t.y).toFixed(1)}メートル${t.mute ? ' 休み中' : ''}`, 'data-track': t.id, ...(idle ? {} : { tabindex: 0, role: 'button' }) });
    t.glow = element('circle', { r: 20, fill: t.color, opacity: 0 });
    const body = t.body = element('g', { opacity: asleep ? .5 : 1 }); body.append(element('circle', { class: 'ring', r: 20, fill: t.color, stroke: on ? '#fff' : 'none', 'stroke-width': 3.5 }));
    // 顔。鳴っている音の大きさだけ口を開ける
    if (asleep) body.append(element('path', { d: 'M -11 -3 q 4 4 8 0 M 3 -3 q 4 4 8 0 M -3 7 h 6', stroke: '#2a1a4d', 'stroke-width': 2.2, fill: 'none', 'stroke-linecap': 'round' }));
    else body.append(element('circle', { cx: -7, cy: -4, r: 2.8, fill: '#2a1a4d' }), element('circle', { cx: 7, cy: -4, r: 2.8, fill: '#2a1a4d' }), t.mouth = element('ellipse', { cy: 6, rx: 5, ry: 1.2, fill: '#2a1a4d' }));
    if (asleep && !idle) body.append(element('text', { x: -27, y: -15, 'font-size': 13, 'font-weight': 800, fill: '#fff' }, 'z'), element('text', { x: -35, y: -25, 'font-size': 10, 'font-weight': 800, fill: '#fff' }, 'z'));
    body.append(element('text', { x: 17, y: -10, 'text-anchor': 'middle', 'font-size': 18, 'font-weight': 800, fill: '#fff' }, t.icon));
    g.append(t.glow, body, element('text', { 'text-anchor': 'middle', y: 34, 'font-size': 11, 'font-weight': 800, fill: on ? '#fff' : t.color, stroke: '#201340', 'stroke-width': 3.5, 'paint-order': 'stroke', opacity: asleep && !on ? .6 : 1 }, t.name));
    t.marker = g; t.asleep = asleep; svg.append(g);
  }
  showLevels();
}
// いま鳴っている楽器は、口を開けて弾む
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function showLevels() {
  for (const t of tracks) {
    if (!t.marker || t.asleep) continue; const v = play.on && !play.starved ? Math.min(1, Math.sqrt(t.level) * 1.25) : 0;
    t.glow.setAttribute('r', 20 + 20 * v); t.glow.setAttribute('opacity', .35 * Math.min(1, v * 2));
    t.mouth.setAttribute('ry', 1.2 + 6.5 * v); t.mouth.setAttribute('rx', 5 + 1.5 * v);
    if (!calm.matches) t.body.setAttribute('transform', `translate(0 ${-7 * v}) scale(${1 + .06 * v} ${1 + .16 * v})`);
  }
}
function scenePoint(e) {
  const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse());
}
svg.addEventListener('pointerdown', e => {
  const marker = e.target.closest('[data-track]'); if (!marker) return;
  const t = byId[marker.dataset.track]; if (!t.heard) return;
  drag = { t, x: e.clientX, y: e.clientY, was: selected === t, moved: false }; svg.setPointerCapture(e.pointerId); select(t, true);
});
svg.addEventListener('pointermove', e => {
  if (!drag || !drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; drag.moved = true; const p = scenePoint(e), t = drag.t; let x = (cy - p.y) / scale, y = (cx - p.x) / scale; const r = Math.hypot(x, y);
  if (r > 3.9) { x *= 3.9 / r; y *= 3.9 / r; } else if (r < 0.25) { x = r ? x * .25 / r : .25; y = r ? y * .25 / r : 0; }
  act(`move ${t.id}`, () => { t.x = x; t.y = y; draw(); updateMix(); syncTracks(); });
});
// 動かさずに離したとき: 寝ていれば起こし、もう選んであったものは寝かせる
svg.addEventListener('pointerup', () => { if (drag && !drag.moved) { const { t, was } = drag; if (t.mute) toggle(t, false); else if (was) toggle(t, true); } history.tag = ''; });
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) svg.addEventListener(event, () => { drag = null; });
svg.addEventListener('wheel', e => { const marker = e.target.closest('[data-track]'); if (!marker) return; e.preventDefault(); const t = byId[marker.dataset.track]; if (t.heard) act(`z ${t.id}`, () => { selected = t; t.z = limit(t.z - Math.sign(e.deltaY) * .1, -1, 2); syncTracks(); updateMix(); draw(); }); }, { passive: false });
svg.addEventListener('keydown', e => {
  const marker = e.target.closest('[data-track]'); if (!marker) return;
  const t = byId[marker.dataset.track]; if (e.key === 'Enter') { toggle(t); reveal(t); svg.querySelector(`[data-track="${t.id}"]`)?.focus(); return; }
  const d = { ArrowUp: [.2, 0], ArrowDown: [-.2, 0], ArrowLeft: [0, .2], ArrowRight: [0, -.2] }[e.key];
  if (!d) return;
  e.preventDefault(); act(`move ${t.id}`, () => { t.x = limit(t.x + d[0], -3.7, 3.7); t.y = limit(t.y + d[1], -3.7, 3.7); selected = t; });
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
      await Promise.all(['808/static/lab/safety-limiter.js', 'worklet/multi-binaural-processor.js', 'deformer/stem-player.js', 'deformer/fx-processor.js'].map(f => ctx.audioWorklet.addModule(new URL(f + version, base))));
      const limiter = new AudioWorkletNode(ctx, 'lab-safety-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      const eq = new EqChain(ctx), preset = EQ_PRESETS[getSavedEq()] || EQ_PRESETS.flat;
      if (preset) { eq.setProfile(parseParametricEq(preset.text)); eq.enable(preset !== EQ_PRESETS.flat); }
      const reverb = makeReverb(ctx); reverb.connect(master);
      master.connect(eq.input); eq.output.connect(limiter).connect(ctx.destination);
      const renderer = new AudioWorkletNode(ctx, 'multi-binaural-processor', { numberOfInputs: 12, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers', processorOptions: { count: 12 } });
      renderer.connect(wet);
      const player = new AudioWorkletNode(ctx, 'stem-player', { numberOfInputs: 0, numberOfOutputs: 12, outputChannelCount: Array(12).fill(1) });
      player.port.onmessage = onPlayer;
      // 分離した音 → エフェクト → 音量 → 音場（と、共通の残響）
      const effects = tracks.map(t => { const fx = new PartEffects(ctx); player.connect(fx.input, t.i); fx.set(t.fx); return fx; }), rooms = [];
      const inputs = tracks.map((t, i) => { const gain = ctx.createGain(); effects[i].output.connect(gain); gain.connect(renderer, 0, i); gain.connect(dry); rooms[i] = new GainNode(ctx, { gain: 0 }); gain.connect(rooms[i]).connect(reverb); return gain; });
      const [item] = await loadManifest(base), hrtf = await loadPreparedHrtf(new URL(`hrtf/${item.file}`, base).href, item.file, ctx.sampleRate);
      const { meta, ...prepared } = hrtf; renderer.port.postMessage({ type: 'hrtf', data: applyFrontCue(prepared) });
      audio = { ctx, master, wet, dry, renderer, inputs, player, effects, rooms }; updateMix(); return audio;
    } catch (e) { await ctx.close(); throw e; }
  })();
  try { return await initializing; } finally { initializing = null; }
}
function updateMix() {
  if (!audio) return;
  const { ctx, master, wet, dry, renderer, inputs } = audio, now = ctx.currentTime;
  for (const t of tracks) {
    inputs[t.i].gain.setTargetAtTime(audible(t) ? dbGain(t.db) : 0, now, .02);
    audio.rooms[t.i].gain.setTargetAtTime((t.fx.room / 100) ** 1.5 * 2.6, now, .03);
  }
  const spatial = $('spatial').checked, amount = Number($('roomAmount').value), hall = amount ? ROOMS[$('room').value] : null, room = !!hall;
  wet.gain.setTargetAtTime(spatial ? 1 : 0, now, .03); dry.gain.setTargetAtTime(spatial ? 0 : 1, now, .03);
  master.gain.setTargetAtTime(dbGain(Number($('volume').value)), now, .03);
  renderer.port.postMessage({ type: 'params', head: { yaw: -Number($('yaw').value) * DEG, pitch: 0, roll: 0 }, on: { refl: room, diffuse: room, reverb: room }, ...(hall && audio.hall !== hall ? { room: hall.room } : {}), ...(hall ? { reflTrimDb: hall.trim[0] + (amount - 50) * .3, reverbTrimDb: hall.trim[1] + (amount - 50) * .3, diffuseDb: hall.trim[2] } : {}), sources: tracks.map(t => ({ i: t.i, x: t.x, y: t.y, z: t.z })) });
  if (hall) audio.hall = hall;
}
function onPlayer({ data: d }) {
  if (d.type === 'ended') { play.on = false; showPlay(); return; }
  play.pos = d.pos / RATE; play.at = performance.now(); play.starved = d.starved; play.from = (d.from || 0) / RATE;
  tracks.forEach((t, i) => { t.level = Math.max(d.peak[i], t.level * .82); });
}
const send = (m, t) => audio?.player.port.postMessage(m, t);
function showPlay() { $('play').textContent = play.on ? 'Ⅱ 一時停止' : '▶ 再生'; }
async function setPlaying(on) {
  if (on && !session?.avail) return;
  if (on) { await ensureAudio(); if (session.total && play.pos >= session.total - .01) seek(0); }
  if (session) session.started = true;
  waiting = ''; play.on = on; send({ type: on ? 'play' : 'pause' }); showPlay();
}
function seek(seconds) {
  if (!session) return;
  play.pos = limit(seconds, play.from || 0, Math.max(0, session.avail - .05)); play.at = performance.now();
  send({ type: 'seek', pos: Math.round(play.pos * RATE) }); audio?.renderer.port.postMessage({ type: 'reset' });
}
let frame = 0;
function tick() {
  requestAnimationFrame(tick);
  const total = length(), pos = position();
  waves.draw({ pos, avail: session?.avail || 0, total, audible });
  if (frame++ % 2) return;
  $('time').textContent = `${clock(pos)} / ${clock(total)}`;
  if (document.activeElement !== $('seek') || play.on) { $('seek').max = total || 1; $('seek').value = pos; }
  if (play.on && play.starved && session && !session.total) $('time').textContent += '（分離待ち）';
  showLevels();
  const wait = play.on ? play.starved ? 'つづきを分離しています' : '' : waiting; $('wait').hidden = !wait; if (wait && $('waitTitle').textContent !== wait) $('waitTitle').textContent = wait;
}
setInterval(() => { if (session?.video && session.avail) video.sync(videoTime(session, position()), play.on && !play.starved); }, 250);

/* ---------------- 分離した音の受け取り ---------------- */
function newSession(title, { expect = 0, live = false, videoId: id = '' } = {}) {
  endSession();
  before = null; video.show(id).catch(e => setStatus(e.message));
  session = { id: ++sessionId, title, expect, live, video: id, avail: 0, total: 0, started: false, loud: 0, rate: 0 };
  Object.assign(play, { pos: 0, from: 0, on: false, starved: false }); showPlay();
  for (const t of tracks) Object.assign(t, { heard: false, picked: false, level: 0, mute: false, bars: new Uint8Array(3000), top: 0, rms: 0 });
  send({ type: 'clear' }); send({ type: 'loop', loop: $('loop').checked }); audio?.renderer.port.postMessage({ type: 'reset' });
  $('title').textContent = title; $('speed').textContent = '';
  for (const id of ['play', 'stop', 'seek']) $(id).disabled = true;
  draw(); syncTracks(); updateMix(); forget(); return session;
}
function endSession() {
  if (!session) return;
  session.stopCapture?.(); worker?.postMessage({ type: 'cancel', id: session.id });
  session.reject?.(new DOMException('中止', 'AbortError'));
}
function addChunk(s, { start, length, stems, peaks, rms }) {
  if (s !== session) return;
  // 曲全体の大きさに比べて十分に聞こえる楽器だけを「鳴っている」とみなす（いちばん大きいところから -25 dB まで）。
  // それより小さいものは、ほとんどが分離の漏れ。一覧から外すだけで、音は消さない
  s.loud = Math.max(s.loud, rms[12]);
  const first = !s.avail; let changed = first;
  tracks.forEach((t, i) => {
    t.rms = Math.max(t.rms, rms[i]);
    // 静かな前奏のかすかな音で選ばれた楽器は、曲が大きくなったら外す
    const heard = t.rms > Math.max(1e-3, s.loud * .056) || t.picked;
    if (heard !== t.heard) { t.heard = heard; changed = true; if (!heard && selected === t) selected = null; }
    const at = Math.round(start / BIN), need = at + Math.ceil(length / BIN);
    if (t.bars.length < need) { const old = t.bars; t.bars = new Uint8Array(need * 2); t.bars.set(old); }
    if (peaks[i]) { t.bars.set(peaks[i], at); t.top = peaks[i].reduce((a, b) => Math.max(a, b), t.top); }
  });
  send({ type: 'chunk', start, length, stems }, stems.filter(Boolean).map(v => v.buffer));
  s.avail = (start + length) / RATE;
  for (const id of ['play', 'stop', 'seek']) $(id).disabled = false;
  if (changed) mixChanged();
  if (first) openShelf(false);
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
    const s = session; if (!s && d.type === 'error') setStatus(`エラー: ${d.message}`);
    if (!s || d.id !== undefined && d.id !== s.id) return;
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
function setBusy(value) { $('cancel').hidden = !value; if (!value) $('captureStop').hidden = true; }
// 新しい読み込みを始めたら、前のものは途中でも打ち切る
let runs = 0;
const still = me => { if (me !== runs) throw new DOMException('中止', 'AbortError'); };
async function run(action) {
  const me = ++runs; setBusy(true);
  try { await action(me); }
  catch (e) { if (e.name !== 'AbortError' && me === runs) setStatus(`エラー: ${e.message}`); }
  finally { if (me === runs) { waiting = ''; setBusy(false); if (session) session.busy = false; } }
}
function separation(s) { s.busy = true; return new Promise((resolve, reject) => { s.resolve = resolve; s.reject = reject; }); }

/* ---------------- 音源ごとの入口 ---------------- */
function check(response) { if (!response.ok) throw new Error(`HTTP ${response.status} (${response.url})`); return response; }
const decode = data => new OfflineAudioContext(2, 1, RATE).decodeAudioData(data);

async function separateBytes(me, bytes, title, seconds) {
  waiting = '楽器に分けています'; setStatus('音声を読み込み中…', -1);
  const [buffer] = await Promise.all([decode(bytes).catch(() => { throw new Error('この形式の音声は読み込めません。'); }), ensureAudio()]);
  still(me);
  const n = Math.min(buffer.length, seconds ? Math.floor(seconds * RATE) : Infinity);
  const left = buffer.getChannelData(0).slice(0, n), right = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1)).slice(0, n);
  const s = newSession(title, { expect: n / RATE });
  const done = separation(s), w = getWorker();
  w.postMessage({ type: 'start', id: s.id, quality: $('quality').value });
  w.postMessage({ type: 'audio', id: s.id, left, right }, [left.buffer, right.buffer]);
  w.postMessage({ type: 'end', id: s.id });
  await done; setStatus('分離が終わりました。');
}
async function separateTab(me) {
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
  if (me !== runs) stop(); still(me);
  s = newSession(title, { live: true }); s.stopCapture = stop;
  const done = separation(s);
  waiting = 'YouTube のタブで再生してください';
  w.postMessage({ type: 'start', id: s.id, quality: $('quality').value, live: true });
  setStatus('準備できました。YouTube のタブで再生してください。', -1);
  $('captureStop').hidden = false; $('captureStop').onclick = stop;
  for (const [l, r] of early.splice(0)) push(l, r);
  await done; setStatus(s.avail ? '分離が終わりました。もう一度聴くこともできます。' : '音が入っていませんでした。YouTube のタブで再生してから終えてください。');
}
/* YouTube: 再生ウィンドウの音を取り込み、映像はこの画面で音に合わせて流す */
const video = new Video($('video'));
const link = new PlayerLink({
  version,
  onConnected: async () => { setPhase(''); try { localStorage.setItem(READY, '1'); } catch { /* 保存できない設定のとき */ } const { ctx } = await ensureAudio(); await link.attach(ctx); run(startVideo); },
  onAudio: feedVideo,
  onFailed: code => {
    setPhase(''); const s = session;
    if (s?.video && s.got && !s.closing) { s.cut = 'YouTube の再生が途中で止まった'; closeFeed(s); return; } // 途中までは聴けるように残す
    waiting = ''; if (s?.video) { runs++; endSession(); setBusy(false); }
    setStatus([101, 150, 153].includes(code) ? 'この動画は見つからないか、埋め込みでの再生が許可されていません。YouTube で開けるなら、「使い方」のいちばん下の方法を使ってください。' : `YouTube でこの動画を再生できません（${code}）。URL を確かめてください。`);
    if ([101, 150, 153].includes(code)) $('byTab').open = true;
  },
  onClosed: () => { const s = session; if (!s?.video || s.closing) return; if (s.got) { s.cut = '小さなウィンドウが閉じられた'; closeFeed(s); } else { runs++; endSession(); setBusy(false); setPhase('closed'); } },
  onPhase: name => setPhase(name),
});
let wanted = '';
/* 再生ウィンドウで許可してもらうまでの案内。[いまの段, 見出し, 説明, ボタン] */
const READY = 'spatial-stems-ready', PHASES = {
  open: [1, '小さなウィンドウを開いています', '見えないときは、下のボタンで前に出せます。', 'front'],
  start: [2, '開いたウィンドウで「はじめる」を押してください', '見えないときは、下のボタンで前に出せます。', 'front'],
  ask: [3, 'Chrome の「許可する」を押してください', '小さなウィンドウの中に出ています。「タブの音声も許可する」はオンのままにします。', 'front'],
  denied: [2, 'まだ許可されていません', '小さなウィンドウの「もう一度」を押し、Chrome の確認で「許可する」をえらんでください。', 'front'],
  noaudio: [2, '音がオフになっていました', '小さなウィンドウの「もう一度」を押し、「タブの音声も許可する」をオンにしてください。', 'front'],
  closed: [1, '小さなウィンドウが閉じられました', 'YouTube の音を受け取るのに使います。もう一度開いて、閉じずに置いておいてください。', 'open'],
  blocked: [1, 'ウィンドウを開くのを Chrome が止めました', 'アドレスバーの右端に出たアイコンを押して許可してから、もう一度開いてください。', 'open'],
};
let phase = '';
function setPhase(name) {
  if (name === 'failed') return; // onFailed が知らせる
  const was = phase; phase = name; $('steps').hidden = !name; if (!name) { if (was) { waiting = ''; $('cancel').hidden = true; } return; }
  const [step, title, note, button] = PHASES[name]; waiting = title; setStatus(note, -1); $('cancel').hidden = false;
  [...$('steps').children].forEach((li, i) => { li.className = i + 1 < step ? 'done' : i + 1 === step ? 'now' : ''; });
  $('waitBar').hidden = button === 'open'; $('progress').hidden = button === 'open'; $('showPlayer').textContent = button === 'open' ? 'もう一度開く' : '小さなウィンドウを前に出す'; $('showPlayer').hidden = false;
}
const canCapture = () => !!navigator.mediaDevices?.getDisplayMedia && !!navigator.mediaDevices.getSupportedConstraints().suppressLocalAudioPlayback;
const videoId = url => new URL(youtubeVideoURL(url)).searchParams.get('v');
function playUrl() {
  let id; try { id = videoId($('url').value); } catch { setStatus('YouTube 動画の URL を入力してください。'); return; }
  if (!navigator.gpu) return;
  if (!canCapture()) { setStatus('このブラウザでは YouTube の音を受け取れません。PC の Chrome か Edge で開くか、「ファイル」から音声を開いてください。'); toast('YouTube は PC の Chrome / Edge で使えます'); return; }
  wanted = id; let known = link.live; try { known ||= !!localStorage.getItem(READY); } catch { /* 読めない設定のとき */ }
  if (known) connect(); else $('guide').showModal(); // 一度もつないだことがなければ、先に流れを見せる
}
/** 再生ウィンドウを開く。クリックの直後に呼ぶ */
function connect() {
  const id = wanted; openShelf(false);
  try {
    const opened = link.open(id); if (opened) { run(startVideo); return; }
    runs++; endSession(); setBusy(false); setPlaying(false); setPhase(opened === null ? 'blocked' : 'open'); if (opened === null) return; ensureAudio().catch(e => setStatus(`エラー: ${e.message}`)); getWorker().postMessage({ type: 'load' });
  } catch (e) { setStatus(e.message); }
}
async function startVideo() {
  const s = newSession('YouTube', { live: true, videoId: wanted }), w = getWorker();
  Object.assign(s, { got: 0, limit: Number($('length').value), anchors: [], odd: 0 });
  s.stopCapture = () => { link.pause(); closeFeed(s); }; $('captureStop').hidden = false; $('captureStop').onclick = s.stopCapture;
  const done = separation(s); w.postMessage({ type: 'start', id: s.id, quality: $('quality').value });
  $('waitBar').hidden = false; $('showPlayer').textContent = '小さなウィンドウを前に出す'; waiting = 'もうすぐ鳴ります'; setStatus('YouTube の再生を待っています…', -1); link.load(s.video);
  await done; setStatus(s.cut ? `${s.cut}ので、ここまでを分離しました。「▶ 再生」で最初からやり直せます。` : s.avail ? '最後まで分離しました。どこからでも聴き直せます。別の URL を入れると次の曲に切り替わります。' : '音を取り込めませんでした。もう一度「▶ 再生」を押してください。');
}
function closeFeed(s) {
  if (s.closing) return; s.closing = true; $('captureStop').hidden = true; worker?.postMessage({ type: 'end', id: s.id });
  if (s === session && s.got) setStatus('残りを分離中…', -1);
}
function feedVideo(left, right, info) {
  const s = session; if (!s?.video || s.closing || !info.ready) return;
  if (info.state === 0) { closeFeed(s); return; }
  if (info.state !== 1) return; // 読み込み待ちや一時停止の間は取り込まない
  if (!s.expect && info.duration > 1) { s.expect = s.limit ? Math.min(s.limit, info.duration) : info.duration; if (info.title) $('title').textContent = info.title; remember(s.video, info.title || s.video); }
  // 取り込んだ音の位置と動画の時刻の対応。動画側で飛ばされたら、そこから新しい対応にする
  const at = s.got / RATE, off = info.time - at, last = s.anchors.at(-1);
  if (!last || Math.abs(off - last.off) > .6 && ++s.odd > 3) { s.anchors.push({ at, off, n: 1 }); s.odd = 0; }
  else if (Math.abs(off - last.off) <= .6) { s.odd = 0; if (last.n < 20) last.off += (off - last.off) / ++last.n; }
  if (s.limit) { const room = s.limit * RATE - s.got; if (left.length > room) { left = left.slice(0, room); right = right.slice(0, room); } }
  if (!s.got) setStatus('取り込み中… 最初の音が出るまで数秒かかります。', -1);
  s.got += left.length; worker.postMessage({ type: 'audio', id: s.id, left, right }, [left.buffer, right.buffer]);
  if (s.limit && s.got >= s.limit * RATE) s.stopCapture();
}
setInterval(() => {
  const s = session; if (phase) { if (phase !== 'closed' && phase !== 'blocked' && link.gone) setPhase('closed'); return; }
  if (!s?.video || s.closing) { $('showPlayer').hidden = true; return; }
  const i = link.info(); if (s.got && i.ready && i.state === 0) { closeFeed(s); return; }
  // YouTube の広告。飛ばすかどうかは見ている人が決めるので、知らせてウィンドウを出せるようにするだけ
  if (i.ad !== !!s.ad) { s.ad = i.ad; if (waiting) waiting = i.ad ? '広告のあとに始まります' : 'もうすぐ鳴ります'; if (i.ad) setStatus('小さなウィンドウで YouTube の広告が流れています。「スキップ」が出たら、そこで押せます。', -1); else if (!s.got) setStatus('取り込み中… 最初の音が出るまで数秒かかります。', -1); }
  $('showPlayer').hidden = !s.ad;
}, 500);
$('showPlayer').onclick = () => { if (phase === 'closed' || phase === 'blocked') connect(); else link.front(); };
$('guideOpen').onclick = () => { $('guide').close(); connect(); };
$('guideClose').onclick = () => $('guide').close();
function videoTime(s, pos) { const a = s.anchors.findLast(x => x.at <= pos + .01); return a ? Math.max(0, pos + a.off) : null; }
/* ---------------- 画面の操作 ---------------- */
for (const t of tracks) makeTrack(t);
const waves = new Waves({ tracks, overview: $('overview'), ruler: $('ruler'), onSeek: seconds => seek(seconds) });
layout('stage'); forget();
/* 曲えらび。一覧と、再生した動画の履歴（このブラウザの中だけに保存） */
const HISTORY = 'spatial-stems-history', LIMIT = 20, RECENT = '🕘 履歴'; let genre = Object.keys(SONGS)[0], removed = null;
const recent = () => { try { return JSON.parse(localStorage.getItem(HISTORY)) || []; } catch { return []; } };
const keep = list => { try { localStorage.setItem(HISTORY, JSON.stringify(list.slice(0, LIMIT))); } catch { /* 保存できない設定のとき */ } };
function remember(id, title) { keep([{ id, title }, ...recent().filter(v => v.id !== id)]); if (genre === RECENT) showShelf(); }
function erase(id) { removed = recent(); keep(id ? removed.filter(v => v.id !== id) : []); showShelf(); }
const node = (tag, more, ...inside) => { const el = Object.assign(document.createElement(tag), more); el.append(...inside); return el; };
function card(id, title, by, history) {
  const pick = node('button', { className: 'pick', title: by ? `${title} — ${by}` : title, onclick: () => { $('url').value = `https://www.youtube.com/watch?v=${id}`; playUrl(); } }, node('img', { src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, alt: '', loading: 'lazy' }), node('span', {}, node('b', { textContent: title }), node('small', { textContent: by })));
  pick.setAttribute('aria-current', String(session?.video === id)); const box = node('div', { className: 'card' }, pick); box.dataset.video = id;
  if (history) { const x = node('button', { className: 'erase', textContent: '×', title: '履歴から消す', onclick: () => erase(id) }); x.setAttribute('aria-label', `${title} を履歴から消す`); box.append(x); }
  return box;
}
function showShelf() {
  $('genres').replaceChildren(...[RECENT, ...Object.keys(SONGS)].map(name => { const b = node('button', { textContent: name, onclick: () => { genre = name; removed = null; showShelf(); openShelf(true); $('shelf').scrollLeft = 0; } }); b.setAttribute('aria-pressed', String(name === genre)); return b; }));
  if (genre !== RECENT) { $('shelf').replaceChildren(...SONGS[genre].map(([id, title, by]) => card(id, title, by))); return; }
  const list = recent(), tools = node('div', { className: 'tools' });
  if (list.length) tools.append(node('button', { id: 'eraseAll', textContent: '🗑 全部消す', onclick: () => erase() }));
  if (removed) tools.append(node('button', { id: 'eraseUndo', textContent: '↩ 消したのを戻す', onclick: () => { keep(removed); removed = null; showShelf(); } }));
  $('shelf').replaceChildren(...list.map(v => card(v.id, v.title, '', true)), ...(list.length ? [] : [node('p', { textContent: '再生した動画が、新しい順に 20 件までここに並びます。' })]), ...(tools.childElementCount ? [tools] : []));
}
function openShelf(open) { $('shelf').hidden = $('genres').hidden = !open; $('shelfToggle').setAttribute('aria-expanded', String(open)); }
$('shelfToggle').onclick = () => { const open = $('shelf').hidden; if (open) showShelf(); openShelf(open); };
showShelf();
document.addEventListener('pointerdown', e => { for (const m of document.querySelectorAll('.menu[open]')) if (!m.contains(e.target)) m.open = false; });
$('youtubeForm').addEventListener('submit', e => { e.preventDefault(); $('url').blur(); playUrl(); });
// 再生ウィンドウがつながっていれば、違う URL を入れるだけで次の曲へ移る
let typing;
$('url').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { let id; try { id = videoId($('url').value); } catch { return; } if (link.live && !(session?.video === id && !session.total)) playUrl(); }, 500); });
$('showVideo').onchange = () => { video.on = $('showVideo').checked; video.show(session?.video || ''); };
$('openYoutube').onclick = () => { try { window.open(youtubeVideoURL($('url').value), '_blank', 'noopener'); setStatus('動画のタブを開きました。この画面に戻って ② を押してください。'); } catch { setStatus('YouTube 動画の URL を入力してください。'); } };
$('loadYoutube').onclick = () => run(separateTab);
$('audioFile').onchange = () => run(async me => { const file = $('audioFile').files[0]; if (!file) return; await separateBytes(me, await file.arrayBuffer(), file.name, Number($('length').value)); $('audioFile').value = ''; });
$('cancel').onclick = () => { if (phase) { setPhase(''); if (!link.live) link.win?.close(); } const s = session; runs++; waiting = ''; endSession(); setBusy(false); if (s?.avail) finish(s, Math.round(s.avail * RATE)); setStatus(s?.avail ? '中止しました。分離できたところまで再生できます。' : '中止しました。'); };
$('play').onclick = () => setPlaying(!play.on).catch(e => setStatus(`再生エラー: ${e.message}`));
$('stop').onclick = () => { setPlaying(false); seek(0); };
$('seek').addEventListener('input', () => seek(Number($('seek').value)));
$('loop').onchange = () => send({ type: 'loop', loop: $('loop').checked });
$('hideQuiet').onchange = syncTracks;
for (const kind of ['stage', 'circle', 'random']) $(`${kind}Layout`).onclick = () => act('', () => layout(kind));
$('resetMix').onclick = resetAll; $('undo').onclick = undo; $('redo').onclick = redo;
$('allOn').onclick = () => setAll(false); $('allOff').onclick = () => setAll(true); $('invert').onclick = () => choose(t => !t.mute);
$('zoom').onchange = () => { waves.seconds = Number($('zoom').value); };
// 1〜9: その楽器のオン・オフ、Shift を足すと「これだけ」、0: 全部オン、-: 全部オフ、スペース: 再生と一時停止
// F: エフェクトを開く、R: 選んだ楽器を戻す（Shift で全部）、Ctrl+Z / Ctrl+Y: 元に戻す・やり直す
addEventListener('keydown', e => {
  if (e.altKey || e.target.closest('input:not([type=range]):not([type=checkbox]),textarea')) return;
  if (e.ctrlKey || e.metaKey) { if (e.code === 'KeyZ') (e.shiftKey ? redo : undo)(); else if (e.code === 'KeyY') redo(); else return; e.preventDefault(); return; }
  if (e.target.closest('select')) return;
  const n = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
  if (n === '0') setAll(false);
  else if (e.code === 'Minus' || e.code === 'NumpadSubtract') setAll(true);
  else if (n) { const t = tracks.filter(x => x.heard)[n - 1]; if (t) { if (e.shiftKey) isolate('only', t); else toggle(t); reveal(t); } }
  else if (e.code === 'KeyR' && !e.repeat) { if (e.shiftKey) resetAll(); else if (selected?.heard) resetPart(selected); else toast('先に楽器を選んでください'); }
  else if (e.code === 'KeyF' && !e.repeat) { if (selected?.heard) { fxOpen = !fxOpen; syncTracks(); reveal(selected); } else toast('先に楽器を選んでください'); }
  else if (e.code === 'Space' && !e.target.closest('button,summary,[type=checkbox]')) $('play').click(); else return;
  e.preventDefault();
});
const showSettings = () => { $('volumeValue').textContent = `${$('volume').value} dB`; $('yawValue').textContent = `${$('yaw').value}°`; $('roomValue').textContent = `${$('roomAmount').value}%`; $('roomSize').hidden = $('room').value === 'none'; };
for (const id of ['volume', 'yaw', 'spatial', 'room', 'roomAmount']) $(id).addEventListener('input', () => act(id, () => { showSettings(); updateMix(); draw(); }));
if (!navigator.gpu) setStatus('このブラウザは WebGPU に対応していません。最新の Chrome / Edge で開いてください。');
tick();
