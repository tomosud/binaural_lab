// Spatial Stems: ブラウザだけで音楽を楽器に分け、立体音響で鳴らす。
// 分離は separator-worker.js、再生は stem-player.js（どちらも 44.1 kHz）が受け持つ。
import { youtubeVideoURL, captureTabAudio } from './tab-audio.js?v=15adb6728f';
import { PlayerLink, Video } from './youtube.js?v=15adb6728f';
import { Waves, RATE, BIN } from './waves.js?v=15adb6728f';
import { PARAMS, PRESETS, NEUTRAL, PartEffects, makeReverb, isNeutral, presetOf } from './effects.js?v=15adb6728f';
import { loadManifest, loadPreparedHrtf } from '../js/hrtf-loader.js?v=15adb6728f';
import { applyFrontCue } from '../js/front-cue.js?v=15adb6728f';
import { EqChain, EQ_PRESETS, parseParametricEq, getSavedEq } from '../js/eq.js?v=15adb6728f';

const $ = id => document.getElementById(id);
const base = new URL('../', import.meta.url);
// キャッシュバスター。この app.js に付いた ?v=… を、実行時に読むファイルにも付ける（tools/deformer/stamp.mjs）
const version = new URL(import.meta.url).search;
const demoBase = 'https://facebookresearch.github.io/DeFormer/';
// 波形の 1 本 (BIN) = 20 ms。separator-worker.js と同じ
const slots = [
  ['drums', 'ドラム', '#f6a961'], ['bass', 'ベース', '#bd8cf5'], ['vocals', 'ボーカル', '#5ed6ba'],
  ['piano', 'ピアノ', '#f4d46d'], ['ac_guitar', 'アコギ', '#70b5ff'], ['e_guitar', 'エレキギター', '#ed83a9'],
  ['wind', '管楽器', '#e3b3fa'], ['pitched_perc', '音程打楽器', '#a7d36b'], ['keys', 'シンセ / 鍵盤', '#6ccad9'],
  ['sitar', 'シタール', '#f3bf93'], ['sfx', '効果音', '#a3a7bd'], ['strings', '弦楽器', '#ed9290'],
];
const tracks = slots.map(([id, name, color], i) => ({ id, name, color, i, x: 0, y: 0, z: 0, db: 0, mute: false, heard: false, level: 0, top: 0, bars: new Uint8Array(0), fx: { ...NEUTRAL } }));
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
const play = { pos: 0, at: 0, on: false, starved: false };
// 「これだけ」「これ以外」を押す前の組み合わせ（ミュート中のパート）。もう一度押すと戻る
let before = null;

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

/* ---------------- パートの一覧 ---------------- */
function makeTrack(t) {
  const row = document.createElement('div'); row.className = 'track'; row.dataset.id = t.id; row.style.setProperty('--c', t.color);
  row.innerHTML = `<div class="head"><span class="dot"></span><span class="name">${t.name}</span>
    <button class="only" aria-pressed="false" title="このパートだけ鳴らす（もう一度押すと元の組み合わせに戻る）">これだけ</button><button class="except" aria-pressed="false" title="このパート以外を鳴らす（もう一度押すと元の組み合わせに戻る）">これ以外</button><button class="mute" aria-label="${t.name} ミュート" title="ミュート" aria-pressed="false">M</button><button class="fx" aria-expanded="false" aria-pressed="false" title="エフェクト">FX</button>
    <input class="gain" type="range" min="-40" max="12" value="0" aria-label="${t.name} 音量"><output class="db">0 dB</output></div>
    <canvas class="wave" aria-label="${t.name} の波形"></canvas>
    <label class="height">高さ <input type="range" min="-1" max="2" step="0.1" value="0" aria-label="${t.name} 高さ"><output>0 m</output><span class="position"></span></label>
    <div class="effects" hidden><div class="presets">${Object.keys(PRESETS).map(n => `<button data-preset="${n}" aria-pressed="false">${n}</button>`).join('')}</div>
    <div class="params">${PARAMS.map(([id, name, min, max, step]) => `<label>${name}<input type="range" data-param="${id}" min="${min}" max="${max}" step="${step}" aria-label="${t.name} ${name}"><output></output></label>`).join('')}</div></div>`;
  t.row = row; t.dot = row.querySelector('.dot'); t.canvas = row.querySelector('.wave');
  row.querySelector('.name').addEventListener('click', () => { selected = selected === t ? null : t; draw(); syncTracks(); });
  row.querySelector('.mute').addEventListener('click', () => toggle(t));
  for (const mode of ['only', 'except']) row.querySelector(`.${mode}`).addEventListener('click', () => isolate(mode, t));
  row.querySelector('.gain').addEventListener('input', e => { t.db = Number(e.target.value); syncTracks(); updateMix(); });
  row.querySelector('.height input').addEventListener('input', e => { t.z = Number(e.target.value); syncTracks(); updateMix(); draw(); });
  row.querySelector('.fx').addEventListener('click', () => { const box = row.querySelector('.effects'); box.hidden = !box.hidden; syncTracks(); });
  for (const b of row.querySelectorAll('[data-preset]')) b.addEventListener('click', () => setEffect(t, { ...NEUTRAL, ...PRESETS[b.dataset.preset] }));
  for (const i of row.querySelectorAll('[data-param]')) i.addEventListener('input', () => setEffect(t, { ...t.fx, [i.dataset.param]: Number(i.value) }));
  $('tracks').append(row);
  // 上に並べる押しボタン。押すたびにオン・オフし、押したままなぞると同じ状態にそろえる
  const chip = t.chip = document.createElement('button'); chip.className = 'chip'; chip.style.setProperty('--c', t.color); chip.dataset.chip = t.id;
  chip.innerHTML = `<i></i><span>${t.name}</span>`; $('chips').append(chip);
}
function setEffect(t, fx) { t.fx = fx; audio?.effects[t.i].set(fx); syncTracks(); updateMix(); }
// パートのオン・オフはすべてここを通す。muted(t) が true のパートを消す
function choose(muted, keep = false) { if (!keep) before = null; const next = tracks.map(muted); tracks.forEach((t, i) => { t.mute = next[i]; }); mixChanged(); }
/** 1 つだけ切り替える。自分で選んだパートは、あとで小さな音とみなされても一覧に残す */
const toggle = (t, mute = !t.mute) => { t.picked = true; choose(x => x === t ? mute : x.mute); };
const isOnly = t => tracks.every(x => x.mute === (x !== t)), isExcept = t => tracks.every(x => x.mute === (x === t));
/** 「これだけ」「これ以外」。もう一度押すと、押す前の組み合わせに戻る */
function isolate(mode, t) {
  t.picked = true;
  if (mode === 'only' ? isOnly(t) : isExcept(t)) { const back = before; choose(x => back ? back.has(x) : false); return; }
  if (!before) before = new Set(tracks.filter(x => x.mute));
  choose(x => (x === t) === (mode === 'except'), true);
}
const setAll = muted => choose(() => muted);
{ // なぞって切り替え
  let paint = null; const box = $('chips'), at = e => byId[document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-chip]')?.dataset.chip];
  const put = t => { if (t && t.heard && t.mute !== paint) toggle(t, paint); };
  box.addEventListener('pointerdown', e => { const t = at(e); if (e.button || !t) return; paint = !t.mute; box.setPointerCapture(e.pointerId); put(t); });
  box.addEventListener('pointermove', e => { if (paint !== null) put(at(e)); });
  for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => { paint = null; });
  box.addEventListener('click', e => { if (e.detail === 0) { const t = byId[e.target.closest('[data-chip]')?.dataset.chip]; if (t) toggle(t); } }); // キーボードの Enter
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
    q('.fx').setAttribute('aria-pressed', String(!isNeutral(t.fx))); q('.fx').setAttribute('aria-expanded', String(!q('.effects').hidden));
    q('.gain').value = t.db; q('.db').textContent = `${t.db} dB`;
    q('.height input').value = t.z; q('.height output').textContent = `${t.z.toFixed(1)} m`;
    q('.position').textContent = `${Math.hypot(t.x, t.y).toFixed(1)} m / ${Math.round(Math.atan2(-t.y, t.x) / DEG)}°`;
    if (!q('.effects').hidden) {
      const name = presetOf(t.fx); for (const b of row.querySelectorAll('[data-preset]')) b.setAttribute('aria-pressed', String(b.dataset.preset === name));
      for (const [id, , , , , show] of PARAMS) { const i = q(`[data-param=${id}]`); i.value = t.fx[id]; i.nextElementSibling.textContent = show(t.fx[id]); }
    }
  }
  $('stemCount').textContent = ready && quiet.length < tracks.length ? `${tracks.length - quiet.length} / ${tracks.length} が鳴っています` : '';
  $('quiet').hidden = !(ready && hide && quiet.length);
  $('quiet').textContent = `ほとんど鳴っていない: ${quiet.map(t => t.name).join('、')}`;
  $('timeline').hidden = !ready;
  const heard = tracks.filter(t => t.heard), on = heard.filter(t => !t.mute), off = heard.filter(t => t.mute);
  heard.forEach((t, i) => { t.chip.title = `${t.name}（${i + 1} キーでオン・オフ）`; t.chip.querySelector('i').textContent = i < 9 ? i + 1 : ''; });
  for (const t of tracks) { t.chip.hidden = !t.heard; t.chip.setAttribute('aria-pressed', String(!t.mute)); }
  $('playing').textContent = !off.length ? '全部' : !on.length ? '下から選んでください' : off.length === 1 ? `${off[0].name} 以外` : on.map(t => t.name).join('・');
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
  const spatial = $('spatial').checked, room = $('room').checked;
  wet.gain.setTargetAtTime(spatial ? 1 : 0, now, .03); dry.gain.setTargetAtTime(spatial ? 0 : 1, now, .03);
  master.gain.setTargetAtTime(dbGain(Number($('volume').value)), now, .03);
  renderer.port.postMessage({ type: 'params', head: { yaw: -Number($('yaw').value) * DEG, pitch: 0, roll: 0 }, on: { refl: room, diffuse: room, reverb: room }, sources: tracks.map(t => ({ i: t.i, x: t.x, y: t.y, z: t.z })) });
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
  play.on = on; send({ type: on ? 'play' : 'pause' }); showPlay();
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
  if (frame++ % 3) return;
  $('time').textContent = `${clock(pos)} / ${clock(total)}`;
  if (document.activeElement !== $('seek') || play.on) { $('seek').max = total || 1; $('seek').value = pos; }
  if (play.on && play.starved && session && !session.total) $('time').textContent += '（分離待ち）';
  showLevels();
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
  draw(); syncTracks(); updateMix(); return session;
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
  let changed = !s.avail;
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
  finally { if (me === runs) { setBusy(false); if (session) session.busy = false; } }
}
function separation(s) { s.busy = true; return new Promise((resolve, reject) => { s.resolve = resolve; s.reject = reject; }); }

/* ---------------- 音源ごとの入口 ---------------- */
function check(response) { if (!response.ok) throw new Error(`HTTP ${response.status} (${response.url})`); return response; }
const decode = data => new OfflineAudioContext(2, 1, RATE).decodeAudioData(data);
const fetchAudio = async url => decode(await check(await fetch(url)).arrayBuffer());

async function separateBytes(me, bytes, title, seconds) {
  setStatus('音声を読み込み中…', -1);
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
  onConnected: async () => { const { ctx } = await ensureAudio(); await link.attach(ctx); run(startVideo); },
  onAudio: feedVideo,
  onFailed: code => {
    const s = session; if (s?.video) { runs++; endSession(); setBusy(false); }
    setStatus([101, 150, 153].includes(code) ? 'この動画は見つからないか、埋め込みでの再生が許可されていません。YouTube で開けるなら、下の「別のタブから取り込む」を使ってください。' : `YouTube でこの動画を再生できません（${code}）。URL を確かめてください。`);
    if ([101, 150, 153].includes(code)) $('byTab').open = true;
  },
  onClosed: () => { if (session?.video && !session.closing) closeFeed(session); },
});
let wanted = '';
const videoId = url => new URL(youtubeVideoURL(url)).searchParams.get('v');
function playUrl() {
  let id; try { id = videoId($('url').value); } catch { setStatus('YouTube 動画の URL を入力してください。'); return; }
  if (!navigator.gpu) return;
  wanted = id;
  try {
    if (link.open(id)) { run(startVideo); return; }
    runs++; endSession(); setBusy(false); ensureAudio().catch(e => setStatus(`エラー: ${e.message}`)); getWorker().postMessage({ type: 'load' });
    setStatus('小さな再生ウィンドウが開きました。その中の「許可して再生」を押し、続く Chrome の確認で「許可する」を押してください。', -1);
  } catch (e) { setStatus(e.message); }
}
async function startVideo() {
  const s = newSession('YouTube', { live: true, videoId: wanted }), w = getWorker();
  Object.assign(s, { got: 0, limit: Number($('length').value), anchors: [], odd: 0 });
  s.stopCapture = () => { link.pause(); closeFeed(s); }; $('captureStop').hidden = false; $('captureStop').onclick = s.stopCapture;
  const done = separation(s); w.postMessage({ type: 'start', id: s.id, quality: $('quality').value });
  setStatus('YouTube の再生を待っています…', -1); link.load(s.video);
  await done; setStatus(s.avail ? '最後まで分離しました。どこからでも聴き直せます。別の URL を入れると次の曲に切り替わります。' : '音を取り込めませんでした。もう一度「▶ 再生」を押してください。');
}
function closeFeed(s) {
  if (s.closing) return; s.closing = true; $('captureStop').hidden = true; worker?.postMessage({ type: 'end', id: s.id });
  if (s === session && s.got) setStatus('残りを分離中…', -1);
}
function feedVideo(left, right, info) {
  const s = session; if (!s?.video || s.closing || !info.ready) return;
  if (info.state === 0) { closeFeed(s); return; }
  if (info.state !== 1) return; // 読み込み待ちや一時停止の間は取り込まない
  if (!s.expect && info.duration > 1) { s.expect = s.limit ? Math.min(s.limit, info.duration) : info.duration; if (info.title) $('title').textContent = info.title; }
  // 取り込んだ音の位置と動画の時刻の対応。動画側で飛ばされたら、そこから新しい対応にする
  const at = s.got / RATE, off = info.time - at, last = s.anchors.at(-1);
  if (!last || Math.abs(off - last.off) > .6 && ++s.odd > 3) { s.anchors.push({ at, off, n: 1 }); s.odd = 0; }
  else if (Math.abs(off - last.off) <= .6) { s.odd = 0; if (last.n < 20) last.off += (off - last.off) / ++last.n; }
  if (s.limit) { const room = s.limit * RATE - s.got; if (left.length > room) { left = left.slice(0, room); right = right.slice(0, room); } }
  if (!s.got) setStatus('取り込み中… 最初の音が出るまで数秒かかります。', -1);
  s.got += left.length; worker.postMessage({ type: 'audio', id: s.id, left, right }, [left.buffer, right.buffer]);
  if (s.limit && s.got >= s.limit * RATE) s.stopCapture();
}
setInterval(() => { const s = session; if (s?.video && !s.closing && s.got) { const i = link.info(); if (i.ready && i.state === 0) closeFeed(s); } }, 500);
function videoTime(s, pos) { const a = s.anchors.findLast(x => x.at <= pos + .01); return a ? Math.max(0, pos + a.off) : null; }
async function loadDemo(me) {
  const index = Number($('examples').value), e = examples[index]; if (!e) throw new Error('公式サンプルを選択してください。');
  setStatus('公式の分離済みサンプルを読み込み中…', -1);
  const [pairs] = await Promise.all([Promise.all(Object.entries(e.stems).map(async ([key, path]) => [key, await fetchAudio(new URL(path, demoBase))])), ensureAudio()]);
  still(me);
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
const waves = new Waves({ tracks, overview: $('overview'), ruler: $('ruler'), onSeek: seconds => seek(seconds) });
layout('stage');
for (const button of document.querySelectorAll('[data-tab]')) button.addEventListener('click', () => { for (const b of document.querySelectorAll('[data-tab]')) { const same = b === button; b.setAttribute('aria-selected', same); $(b.dataset.tab).hidden = !same; } $('showVideo').parentElement.hidden = button.dataset.tab !== 'youtube'; });
for (const [name, id] of youtubeSamples) $('youtubeExamples').add(new Option(name, `https://www.youtube.com/watch?v=${id}`));
$('youtubeExamples').addEventListener('change', () => { $('url').value = $('youtubeExamples').value; $('url').dispatchEvent(new Event('input')); });
$('youtubeForm').addEventListener('submit', e => { e.preventDefault(); playUrl(); });
// 再生ウィンドウがつながっていれば、違う URL を入れるだけで次の曲へ移る
let typing;
$('url').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { let id; try { id = videoId($('url').value); } catch { return; } if (link.live && !(session?.video === id && !session.total)) playUrl(); }, 500); });
$('showVideo').onchange = () => { video.on = $('showVideo').checked; video.show(session?.video || ''); };
$('openYoutube').onclick = () => { try { window.open(youtubeVideoURL($('url').value), '_blank', 'noopener'); setStatus('動画のタブを開きました。この画面に戻って ② を押してください。'); } catch { setStatus('YouTube 動画の URL を入力してください。'); } };
$('loadYoutube').onclick = () => run(separateTab);
$('loadFile').onclick = () => run(async me => { const file = $('audioFile').files[0]; if (!file) throw new Error('音声ファイルを選択してください。'); await separateBytes(me, await file.arrayBuffer(), file.name, Number($('length').value)); });
$('loadDemo').onclick = () => run(loadDemo);
$('nextDemo').onclick = () => { if (examples.length) { $('examples').value = (Number($('examples').value) + 1) % examples.length; run(loadDemo); } };
$('separateDemo').onclick = () => run(async me => {
  const index = Number($('examples').value), e = examples[index]; if (!e) throw new Error('公式サンプルを選択してください。');
  $('loop').checked = true; setStatus('公式のミックス音源を取得中…', -1);
  await separateBytes(me, await check(await fetch(new URL(e.mixture, demoBase))).arrayBuffer(), `この PC で分離 · 公式 #${index + 1}`);
});
$('cancel').onclick = () => { const s = session; runs++; endSession(); setBusy(false); if (s?.avail) finish(s, Math.round(s.avail * RATE)); setStatus(s?.avail ? '中止しました。分離できたところまで再生できます。' : '中止しました。'); };
$('play').onclick = () => setPlaying(!play.on).catch(e => setStatus(`再生エラー: ${e.message}`));
$('stop').onclick = () => { setPlaying(false); seek(0); };
$('seek').addEventListener('input', () => seek(Number($('seek').value)));
$('loop').onchange = () => send({ type: 'loop', loop: $('loop').checked });
$('hideQuiet').onchange = syncTracks;
$('stageLayout').onclick = () => layout('stage'); $('circleLayout').onclick = () => layout('circle'); $('randomLayout').onclick = () => layout('random');
$('resetMix').onclick = () => { for (const t of tracks) Object.assign(t, { mute: false, db: 0 }), setEffect(t, { ...NEUTRAL }); setAll(false); };
$('allOn').onclick = () => setAll(false); $('allOff').onclick = () => setAll(true); $('invert').onclick = () => choose(t => !t.mute);
$('zoom').onchange = () => { waves.seconds = Number($('zoom').value); };
// 1〜9: そのパートのオン・オフ、Shift を足すと「これだけ」、0: 全部オン、-: 全部オフ、スペース: 再生と一時停止
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input:not([type=range]):not([type=checkbox]),select,textarea')) return;
  const n = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
  if (n === '0') setAll(false);
  else if (e.code === 'Minus' || e.code === 'NumpadSubtract') setAll(true);
  else if (n) { const t = tracks.filter(x => x.heard)[n - 1]; if (t) { if (e.shiftKey) isolate('only', t); else toggle(t); } }
  else if (e.code === 'Space' && !e.target.closest('button,summary,[type=checkbox]')) $('play').click(); else return;
  e.preventDefault();
});
for (const id of ['volume', 'yaw', 'spatial', 'room']) $(id).addEventListener('input', () => { $('volumeValue').textContent = `${$('volume').value} dB`; $('yawValue').textContent = `${$('yaw').value}°`; updateMix(); draw(); });
fetch(`examples.json${version}`).then(check).then(r => r.json()).then(data => { examples = data; $('examples').replaceChildren(...data.map((e, i) => new Option(`${String(i + 1).padStart(2, '0')} · ${label(e.anchor)} / ${Object.keys(e.stems).map(label).join('・')}`, i))); }).catch(e => setStatus(e.message));
if (!navigator.gpu) setStatus('このブラウザは WebGPU に対応していません。最新の Chrome / Edge で開いてください（公式デモの試聴はできます）。');
tick();
