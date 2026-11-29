// battle: 砲弾が飛んできて、まわりに着弾する（立体音響のデモ）
//
// 1 発の流れ（時刻はすべて AudioContext の時刻）
//   tFire        遠くの砲が発射（発射音は 1.5〜3.5 km 先で鳴り、距離 / 343 秒後に届く）
//   tWhistle     最後の 1〜2.4 秒、砲弾は 215 m 以内を一定の速度で降下してくる → 飛来音（ドップラーは空間化側で付く）
//   tImpact      着弾。爆発音は着弾点で鳴り、距離 / 343 秒後に届く（地図の輪が届いた瞬間）
//   その後       近い着弾では、土や小石がまわりに降ってくる
//
// 空間化は binaural_lab 本体の multi-binaural-processor（16 音源）。音源は使い回す（ボイス）。
// 空間化の処理で扱える伝搬遅延は約 0.67 秒（≒ 230 m）なので、それより遠い音は 200 m の位置で鳴らし、
// 残りの距離ぶんの遅れ・減衰・高域の吸収をこちらで付ける。
// 座標: x = 前, y = 左, z = 上（メートル）。聞き手の耳は地面から 1.5 m。

import { makeBank, whistle } from './sounds.js';
import { applyFrontCue } from '../js/front-cue.js';
import { EqChain, EQ_PRESETS, parseParametricEq, getSavedEq, saveEq } from '../js/eq.js';
import { TurnGuide, installTurnGuideCss } from '../js/turn-guide.js';
import { setCamPreview } from '../js/cam-preview.js';
import { directionWord } from '../walker/speech.js';

const LAB_BASE = new URL('../', import.meta.url);
const C = 343;
const EAR = 1.5;
const GROUND = -EAR;
const MAX_R = 215; // 実際の位置で鳴らせる距離の上限
const FAR_R = 200; // それより遠い音を置く距離
const VOICES = 24;
const DEG = Math.PI / 180;
const VIEW_R = 225; // 地図に映す半径（m）

const $ = (id) => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const dbToGain = (db) => Math.pow(10, db / 20);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const S = {
  rate: 6, // 近くに着弾（発/分）
  flyRate: 4, // 頭上を通過（発/分）
  minR: 30,
  maxR: 180,
  dir: 'all',
  far: true,
  guns: false,
  gunRate: 6, // 連射/分
  vol: 0,
  rev: 0,
  frontFix: true,
  wind: true,
  head: { yaw: 0, pitch: 0, roll: 0 },
  running: false,
};

// 音源ごとの音量（空間化側の gain。1/r の減衰の前の値）
const GAIN = { explosion: 22, whistle: 25, debris: 1.6, farBoom: 40, mg: 6, rifle: 7, crack: 1.4 };

let A = null; // 音声まわり
const events = []; // 描画用: 砲弾・着弾・銃撃
const craters = [];
let lastInfo = null;
let lastFly = null;

// ---- 音声 ----
async function startAudio() {
  const ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
  const a = { ctx, voices: [] };
  a.master = ctx.createGain();
  a.master.gain.value = 0;
  a.eq = new EqChain(ctx);
  a.master.connect(a.eq.input);

  await ctx.audioWorklet.addModule(new URL('808/static/lab/safety-limiter.js', LAB_BASE).href);
  const limiter = new AudioWorkletNode(ctx, 'lab-safety-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  limiter.port.onmessage = (e) => (a.limiterStats = e.data);
  a.eq.output.connect(limiter).connect(ctx.destination);

  await ctx.audioWorklet.addModule(new URL('worklet/multi-binaural-processor.js', LAB_BASE).href);
  const node = new AudioWorkletNode(ctx, 'multi-binaural-processor', {
    numberOfInputs: VOICES, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    processorOptions: { count: VOICES },
  });
  node.port.onmessage = (e) => {
    if (e.data.type === 'stats') a.stats = e.data;
  };
  node.connect(a.master);
  a.node = node;
  for (let i = 0; i < VOICES; i++) {
    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 20000;
    bus.connect(lp).connect(node, 0, i);
    a.voices.push({ i, bus, lp, until: 0 });
  }

  // 風（空間化しない、左右で別のノイズ）
  a.wind = makeWind(ctx);
  a.wind.connect(a.master);

  setStatus('HRTF を準備中…');
  const loader = await import(new URL('js/hrtf-loader.js', LAB_BASE).href);
  const manifest = await loader.loadManifest(LAB_BASE);
  const item = manifest[0];
  const hrtf = await loader.loadPreparedHrtf(new URL(`hrtf/${item.file}`, LAB_BASE).href, item.file, ctx.sampleRate);
  const { meta, ...raw } = hrtf;
  a.hrtfRaw = raw;
  setStatus('音を合成中…');
  a.bank = makeBank(ctx);
  A = a;
  sendHrtf();
  node.port.postMessage({
    type: 'params',
    // 屋外: 壁の反射はなし。遠くの地形からのこだまを長い残響で表す
    room: { W: 440, D: 440, H: 120, lx: 220, ly: 220, lz: EAR, rt60: 2.2, wallRefl: 0.2, wallLp: 3000 },
    on: { refl: false, reverb: true },
    reverbTrimDb: S.rev,
  });
  sendHead();
  applyEq();
  applyLevels();
}

function makeWind(ctx) {
  const n = ctx.sampleRate * 4;
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let s = 0, s2 = 0;
    for (let i = 0; i < n; i++) {
      s = 0.985 * s + 0.015 * (Math.random() * 2 - 1);
      s2 = 0.9995 * s2 + 0.0005 * (Math.random() * 2 - 1);
      d[i] = s * (0.6 + 40 * Math.abs(s2));
    }
    // ループのつなぎ目をなめらかに
    const f = 4000;
    for (let i = 0; i < f; i++) d[n - f + i] = d[n - f + i] * (1 - i / f) + d[i] * (i / f);
  }
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.loop = true;
  src.loopStart = 4000 / ctx.sampleRate;
  const g = ctx.createGain();
  g.gain.value = 0;
  src.connect(g);
  src.start();
  return g;
}

function sendHrtf() {
  if (!A) return;
  A.node.port.postMessage({ type: 'hrtf', data: S.frontFix ? applyFrontCue(A.hrtfRaw) : A.hrtfRaw });
}
function sendHead() {
  if (A) A.node.port.postMessage({ type: 'params', head: S.head });
}
function applyEq() {
  if (!A) return;
  const key = $('eqPreset').value;
  A.eq.setProfile(parseParametricEq(EQ_PRESETS[key].text));
  A.eq.enable(key !== 'flat');
}
function applyLevels() {
  if (!A) return;
  const t = A.ctx.currentTime;
  A.master.gain.setTargetAtTime(S.running ? dbToGain(S.vol) : 0, t, 0.05);
  A.wind.gain.setTargetAtTime(S.wind ? 0.05 : 0, t, 0.3);
  A.node.port.postMessage({ type: 'params', reverbTrimDb: S.rev });
}

// 空いているボイス（音源）を借りる。from〜until は使用中
function takeVoice(from, until) {
  let v = A.voices.find((x) => x.until <= from);
  if (!v) v = A.voices.reduce((m, x) => (x.until < m.until ? x : m));
  v.until = until;
  return v;
}

// ctx の時刻 t の少し前に fn を呼ぶ（音源の位置は鳴る直前に送る）
function at(t, fn, lead = 0.12) {
  const ms = (t - lead - A.ctx.currentTime) * 1000;
  setTimeout(fn, Math.max(0, ms));
}

// 音源を鳴らす。pos は鳴り始め（when）の位置、vel があれば動かす
function play(buffer, when, { pos, vel = null, gain = 1, lpHz = 20000, rate = 1, hold = 1.5 }) {
  const ctx = A.ctx;
  const dur = buffer.duration / rate;
  const v = takeVoice(when - 0.2, when + dur + hold);
  const now = ctx.currentTime;
  const lead = Math.max(0, when - now);
  const p0 = vel ? { x: pos.x - vel.x * lead, y: pos.y - vel.y * lead, z: pos.z - vel.z * lead } : pos;
  // 位置と速度を送ってから鳴らす（伝搬遅延の分だけ、空間化側で遅れて聞こえる）
  A.node.port.postMessage({
    type: 'params',
    sources: [{ i: v.i, ...p0, vx: vel ? vel.x : 0, vy: vel ? vel.y : 0, vz: vel ? vel.z : 0, gain }],
  });
  v.lp.frequency.setValueAtTime(lpHz, Math.max(now, when - 0.05));
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  src.connect(v.bus);
  src.start(Math.max(now, when));
  if (vel) {
    // 鳴り終わったら止める（次に借りたときに位置が飛ばないように）
    at(when + dur, () => A.node.port.postMessage({ type: 'params', sources: [{ i: v.i, vx: 0, vy: 0, vz: 0 }] }), 0);
  }
  return v;
}

// 215 m より遠い音: 200 m の位置で鳴らし、残りの距離の遅れ・減衰・高域の吸収をこちらで付ける
function playFar(buffer, emitTime, dir, dist, gain, z = 0) {
  const extra = (dist - FAR_R) / C;
  const when = emitTime + extra;
  const lpHz = clamp(1.5e6 / dist, 250, 8000);
  at(when, () => play(buffer, when, { pos: { x: dir.x * FAR_R, y: dir.y * FAR_R, z }, gain: (gain * FAR_R) / dist, lpHz, hold: 2.5 }));
  return when + FAR_R / C; // 聞こえる時刻
}

// 飛んでいる砲弾: 直接音と、地面で反射した音（地面に対して鏡に映した位置の音源）の 2 つで鳴らす。
// 反射音は少し遅れて届くので、通り過ぎるときに音色がうねる（ジェット機の通過で聞こえる「シュワー」）
const GROUND_REFL = 0.55; // 地面の反射の強さ（草地を想定）
function playFlight(buffer, when, pos, vel, gain) {
  play(buffer, when, { pos, vel, gain, hold: 1.0 });
  const mz = 2 * GROUND - pos.z;
  play(buffer, when, { pos: { x: pos.x, y: pos.y, z: mz }, vel: { x: vel.x, y: vel.y, z: -vel.z }, gain: gain * GROUND_REFL, lpHz: 5000, hold: 1.0 });
}

// ---- 砲撃 ----
const DIR_CENTER = { front: 0, back: 180, left: 90, right: -90 };

function bearingForMode() {
  if (S.dir === 'all') return rnd(-180, 180) * DEG;
  return (DIR_CENTER[S.dir] + rnd(-40, 40)) * DEG;
}

function fireShell(target = null) {
  if (!A) return;
  const ctx = A.ctx;
  const tFire = ctx.currentTime + 0.15;
  // 着弾点
  let I;
  if (target) {
    I = { x: target.x, y: target.y, z: GROUND };
  } else {
    const b = bearingForMode();
    const r = rnd(S.minR, Math.max(S.minR + 5, S.maxR));
    I = { x: r * Math.cos(b), y: r * Math.sin(b), z: GROUND };
  }
  // 砲の位置（着弾点の向こう側、方向の設定に合わせる）
  const bb = S.dir === 'all' || target ? Math.atan2(I.y, I.x) + rnd(-30, 30) * DEG : bearingForMode();
  const batteryDist = rnd(1500, 3500);
  const B = { x: batteryDist * Math.cos(bb), y: batteryDist * Math.sin(bb) };
  // 最後の区間の弾道（一定の速度で降下）
  const ux0 = I.x - B.x, uy0 = I.y - B.y;
  const ul = Math.hypot(ux0, uy0);
  const ux = ux0 / ul, uy = uy0 / ul;
  const ang = rnd(35, 60) * DEG;
  const speed = rnd(140, 190);
  const vel = { x: speed * Math.cos(ang) * ux, y: speed * Math.cos(ang) * uy, z: -speed * Math.sin(ang) };
  let W = 2.4;
  const startOf = (w) => ({ x: I.x - vel.x * w, y: I.y - vel.y * w, z: I.z - vel.z * w });
  while (W > 0.8 && Math.hypot(...Object.values(startOf(W))) > MAX_R) W -= 0.1;
  const Sx = startOf(W);
  const flight = batteryDist / 250; // 砲から着弾までの時間（平均 250 m/s）
  const tImpact = tFire + flight;
  const tWhistle = tImpact - W;
  const dist = Math.hypot(I.x, I.y, I.z);

  // 発射音（遠い）
  if (S.far) {
    const heard = playFar(pick(A.bank.farBoom), tFire, { x: Math.cos(bb), y: Math.sin(bb) }, batteryDist, GAIN.farBoom, 5);
    events.push({ type: 'fire', bearing: bb, t: tFire, heard });
  }
  // 飛来音（動く音源）
  at(tWhistle, () => playFlight(whistle(ctx, W), tWhistle, Sx, vel, GAIN.whistle), 0.3);
  // 爆発
  at(tImpact, () => {
    play(pick(A.bank.explosion), tImpact, { pos: I, gain: GAIN.explosion * rnd(0.8, 1.2), rate: rnd(0.9, 1.1), hold: 2.5 });
    // 近ければ、土や小石がまわりに降ってくる
    if (dist < 90) {
      const k = (90 - dist) / 90;
      const fall = rnd(0.6, 1.3);
      const toward = clamp(12 / Math.max(dist, 1), 0.1, 0.8);
      const dpos = { x: I.x * toward + rnd(-4, 4), y: I.y * toward + rnd(-4, 4), z: GROUND };
      const tDeb = tImpact + fall - Math.hypot(dpos.x, dpos.y, dpos.z) / C + dist / C;
      at(tDeb, () => play(pick(A.bank.debris), tDeb, { pos: dpos, gain: GAIN.debris * k * 2, hold: 0.5 }));
    }
  });
  events.push({ type: 'shell', B, I, Sx, vel, tFire, tWhistle, tImpact, dist });
}

// 頭上を通り過ぎて、後ろの遠くに落ちる砲弾
function flyOver() {
  if (!A) return;
  const ctx = A.ctx;
  const tFire = ctx.currentTime + 0.15;
  const b = bearingForMode(); // 来る方向
  const from = { x: Math.cos(b), y: Math.sin(b) };
  const side = { x: -from.y, y: from.x };
  const lateral = Math.random() < 0.6 ? rnd(-12, 12) : rnd(-60, 60); // 真上か、少し横
  const height = rnd(10, 45); // 耳からの高さ
  const descent = rnd(3, 10) * DEG;
  const speed = rnd(180, 260);
  const u = { x: -from.x, y: -from.y }; // 進む向き（水平）
  const vel = { x: speed * Math.cos(descent) * u.x, y: speed * Math.cos(descent) * u.y, z: -speed * Math.sin(descent) };
  // いちばん近づく点（真上 or 横）を基準に、215 m の円に入る所から出る所まで
  const C0 = { x: side.x * lateral, y: side.y * lateral, z: height };
  const along = Math.sqrt(Math.max(0, MAX_R * MAX_R - lateral * lateral - height * height));
  const tIn = along / speed; // 最接近までの時間
  const W = 2 * tIn;
  const Sx = { x: C0.x - vel.x * tIn, y: C0.y - vel.y * tIn, z: C0.z - vel.z * tIn };
  const batteryDist = rnd(1500, 3500);
  const B = { x: from.x * batteryDist, y: from.y * batteryDist };
  const flight = batteryDist / 250;
  const tEnter = tFire + flight - tIn; // 頭上を通るのは発射の flight 秒後あたり
  const tExit = tEnter + W;
  // 抜けた先の遠い着弾
  const beyond = rnd(500, 1500);
  const tFarImpact = tExit + (beyond - MAX_R) / speed;
  const exitPos = { x: Sx.x + vel.x * W, y: Sx.y + vel.y * W };
  const farDir = { x: exitPos.x / Math.hypot(exitPos.x, exitPos.y), y: exitPos.y / Math.hypot(exitPos.x, exitPos.y) };

  if (S.far) {
    const heard = playFar(pick(A.bank.farBoom), tFire, from, batteryDist, GAIN.farBoom, 5);
    events.push({ type: 'fire', bearing: b, t: tFire, heard });
  }
  at(tEnter, () => playFlight(whistle(ctx, W, { tone: rnd(0.15, 0.4) }), tEnter, Sx, vel, GAIN.whistle), 0.3);
  const heard = playFar(pick(A.bank.explosion), tFarImpact, farDir, beyond, GAIN.explosion, -EAR);
  events.push({ type: 'fly', B, Sx, vel, tFire, tEnter, tExit, farDir, beyond, tFarImpact, heard, closest: Math.hypot(lateral, height) });
}

// ---- 銃撃 ----
const gunners = [];
function ensureGunners() {
  while (gunners.length < 2) {
    const b = bearingForMode();
    const r = rnd(70, 190);
    gunners.push({ x: r * Math.cos(b), y: r * Math.sin(b), z: GROUND + 0.6, kind: gunners.length ? 'rifle' : 'mg' });
  }
}

function burst() {
  if (!A) return;
  ensureGunners();
  const g = pick(gunners);
  const ctx = A.ctx;
  const t0 = ctx.currentTime + 0.2;
  const shots = g.kind === 'mg' ? Math.round(rnd(5, 12)) : Math.round(rnd(1, 3));
  const gap = g.kind === 'mg' ? rnd(0.08, 0.1) : rnd(0.5, 0.9);
  const gd = Math.hypot(g.x, g.y, g.z);
  // 弾がそばを通る点（聞き手から 1.5〜8 m、発射方向に直交する側へずらす）
  const ux = -g.x / gd, uy = -g.y / gd;
  const side = Math.random() < 0.5 ? 1 : -1;
  const miss = rnd(1.5, 8);
  const P = { x: -uy * side * miss + rnd(-2, 2), y: ux * side * miss + rnd(-2, 2), z: rnd(-0.5, 1.5) };
  const pd = Math.hypot(P.x - g.x, P.y - g.y, P.z - g.z);
  const aimed = Math.random() < 0.6; // 狙われて近くを通る連射
  at(t0, () => {
    const vm = takeVoice(t0 - 0.2, t0 + shots * gap + 1.5);
    A.node.port.postMessage({ type: 'params', sources: [{ i: vm.i, ...g, vx: 0, vy: 0, vz: 0, gain: g.kind === 'mg' ? GAIN.mg : GAIN.rifle }] });
    vm.lp.frequency.setValueAtTime(20000, A.ctx.currentTime);
    let vc = null;
    if (aimed) {
      vc = takeVoice(t0 - 0.2, t0 + shots * gap + 1.0);
      A.node.port.postMessage({ type: 'params', sources: [{ i: vc.i, ...P, vx: 0, vy: 0, vz: 0, gain: GAIN.crack }] });
      vc.lp.frequency.setValueAtTime(20000, A.ctx.currentTime);
    }
    for (let k = 0; k < shots; k++) {
      const ts = t0 + k * gap + rnd(-0.005, 0.005);
      const s = A.ctx.createBufferSource();
      s.buffer = pick(g.kind === 'mg' ? A.bank.mg : A.bank.rifle);
      s.playbackRate.value = rnd(0.95, 1.05);
      s.connect(vm.bus);
      s.start(ts);
      if (vc && Math.random() < 0.7) {
        const c = A.ctx.createBufferSource();
        c.buffer = pick(A.bank.crack);
        c.connect(vc.bus);
        c.start(ts + pd / 800); // 弾（800 m/s）が P に届いた時刻
      }
    }
  });
  events.push({ type: 'burst', g, P: aimed ? P : null, t0, shots, gap });
}

// 遠い戦場のざわめき（ときどき遠くで砲声）
function farAmbience() {
  if (!A || !S.far) return;
  const b = rnd(-180, 180) * DEG;
  const d = rnd(3000, 6000);
  playFar(pick(A.bank.farBoom), A.ctx.currentTime + 0.1, { x: Math.cos(b), y: Math.sin(b) }, d, GAIN.farBoom * 0.8, 10);
}

// ---- 進行 ----
let nextShell = 0, nextFly = 0, nextBurst = 0, nextFar = 0;
function tick() {
  if (!A || !S.running) return;
  const t = A.ctx.currentTime;
  if (S.flyRate > 0 && t >= nextFly) {
    flyOver();
    nextFly = t + (60 / S.flyRate) * rnd(0.4, 1.6);
  }
  if (S.rate > 0 && t >= nextShell) {
    fireShell();
    nextShell = t + (60 / S.rate) * rnd(0.4, 1.6);
  }
  if (S.guns && t >= nextBurst) {
    burst();
    nextBurst = t + (60 / S.gunRate) * rnd(0.4, 1.6);
  }
  if (S.far && t >= nextFar) {
    farAmbience();
    nextFar = t + rnd(3, 9);
  }
  // 古い描画用の記録を捨てる
  while (events.length && t - (events[0].tImpact || events[0].tFarImpact || events[0].heard || events[0].t0 || events[0].t) > 8) events.shift();
}
setInterval(tick, 50);

// ---- 描画 ----
const canvas = $('view');
const g2 = canvas.getContext('2d');
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function view() {
  const W = canvas.width, H = canvas.height;
  const scale = (Math.min(W, H) / 2 - 16) / VIEW_R;
  return { W, H, scale, cx: W / 2, cy: H / 2 };
}
// 画面の上 = 前（+x）、左 = 左（+y）
const toScreen = (v, x, y) => [v.cx - y * v.scale, v.cy - x * v.scale];

function draw() {
  render();
  requestAnimationFrame(draw);
}

function render() {
  const v = view();
  const now = A ? A.ctx.currentTime : 0;
  g2.clearRect(0, 0, v.W, v.H);
  // 距離の輪
  g2.strokeStyle = css('--ring');
  g2.fillStyle = css('--muted');
  g2.font = '11px system-ui';
  g2.lineWidth = 1;
  for (const r of [50, 100, 150, 200]) {
    g2.beginPath();
    g2.arc(v.cx, v.cy, r * v.scale, 0, 2 * Math.PI);
    g2.stroke();
    g2.fillText(`${r} m`, v.cx + 3, v.cy - r * v.scale + 12);
  }
  g2.fillText('前', v.cx - 6, 12);

  // クレーター
  for (const c of craters) {
    const age = now - c.t;
    const [sx, sy] = toScreen(v, c.x, c.y);
    g2.globalAlpha = clamp(1 - age / 90, 0.35, 0.9);
    g2.fillStyle = css('--crater');
    g2.beginPath();
    g2.arc(sx, sy, Math.max(3, 3.5 * v.scale), 0, 2 * Math.PI);
    g2.fill();
  }
  g2.globalAlpha = 1;
  while (craters.length > 60) craters.shift();

  for (const e of events) {
    if (e.type === 'fire') {
      // 発射: 地図の端に方角を示す
      const age = now - e.t;
      if (age >= 0 && age < 1.2) {
        const [sx, sy] = toScreen(v, Math.cos(e.bearing) * (VIEW_R - 4), Math.sin(e.bearing) * (VIEW_R - 4));
        g2.fillStyle = css('--flash');
        g2.globalAlpha = 1 - age / 1.2;
        g2.beginPath();
        g2.arc(sx, sy, 7, 0, 2 * Math.PI);
        g2.fill();
        g2.globalAlpha = 1;
      }
    } else if (e.type === 'shell') {
      // 飛んでくる砲弾（光で見える位置 = いまの位置）
      if (now >= e.tFire && now < e.tImpact) {
        let x, y, z;
        if (now >= e.tWhistle) {
          const dt = now - e.tWhistle;
          x = e.Sx.x + e.vel.x * dt; y = e.Sx.y + e.vel.y * dt; z = e.Sx.z + e.vel.z * dt;
        } else {
          const f = (now - e.tFire) / (e.tWhistle - e.tFire);
          x = e.B.x + (e.Sx.x - e.B.x) * f; y = e.B.y + (e.Sx.y - e.B.y) * f; z = 300;
        }
        const r = Math.hypot(x, y);
        if (r < VIEW_R) {
          const [sx, sy] = toScreen(v, x, y);
          g2.fillStyle = css('--shell');
          g2.beginPath();
          g2.arc(sx, sy, 3 + clamp(z / 60, 0, 4), 0, 2 * Math.PI);
          g2.fill();
          // 着弾予定点
          const [ix, iy] = toScreen(v, e.I.x, e.I.y);
          g2.strokeStyle = css('--shell');
          g2.globalAlpha = 0.5;
          g2.setLineDash([3, 4]);
          g2.beginPath();
          g2.moveTo(sx, sy);
          g2.lineTo(ix, iy);
          g2.stroke();
          g2.setLineDash([]);
          g2.globalAlpha = 1;
        }
      }
      if (now >= e.tImpact) {
        if (!e.cratered) {
          e.cratered = true;
          craters.push({ x: e.I.x, y: e.I.y, t: e.tImpact });
          lastInfo = e;
        }
        const age = now - e.tImpact;
        const [ix, iy] = toScreen(v, e.I.x, e.I.y);
        // 閃光
        if (age < 0.35) {
          g2.fillStyle = css('--flash');
          g2.globalAlpha = 1 - age / 0.35;
          g2.beginPath();
          g2.arc(ix, iy, (6 + 40 * age) * Math.max(0.6, v.scale), 0, 2 * Math.PI);
          g2.fill();
          g2.globalAlpha = 1;
        }
        // 音の広がり（音速）。聞き手に届くまで描く
        const rr = C * age;
        if (rr < e.dist + 30) {
          g2.strokeStyle = css('--wave');
          g2.globalAlpha = clamp(1 - rr / (e.dist + 30), 0.15, 0.9);
          g2.lineWidth = 2;
          g2.beginPath();
          g2.arc(ix, iy, rr * v.scale, 0, 2 * Math.PI);
          g2.stroke();
          g2.globalAlpha = 1;
          g2.lineWidth = 1;
        }
      }
    } else if (e.type === 'fly') {
      // 頭上を通る砲弾
      if (now >= e.tFire && now < e.tExit + 0.5) {
        let x, y, z;
        if (now >= e.tEnter) {
          const dt = now - e.tEnter;
          x = e.Sx.x + e.vel.x * dt; y = e.Sx.y + e.vel.y * dt; z = e.Sx.z + e.vel.z * dt;
        } else {
          const f = (now - e.tFire) / (e.tEnter - e.tFire);
          x = e.B.x + (e.Sx.x - e.B.x) * f; y = e.B.y + (e.Sx.y - e.B.y) * f; z = 300;
        }
        if (Math.hypot(x, y) < VIEW_R) {
          const [sx, sy] = toScreen(v, x, y);
          g2.fillStyle = css('--shell');
          g2.beginPath();
          g2.arc(sx, sy, 3 + clamp(z / 25, 0, 5), 0, 2 * Math.PI);
          g2.fill();
          // 進む向きの線
          const [ax, ay] = toScreen(v, x + e.vel.x * 0.25, y + e.vel.y * 0.25);
          g2.strokeStyle = css('--shell');
          g2.globalAlpha = 0.6;
          g2.beginPath();
          g2.moveTo(sx, sy);
          g2.lineTo(ax, ay);
          g2.stroke();
          g2.globalAlpha = 1;
          g2.fillStyle = css('--muted');
          g2.font = '10px system-ui';
          g2.fillText(`高さ ${Math.round(z + EAR)} m`, sx + 8, sy - 6);
        }
      }
      // 遠くの着弾（地図の端に閃光）
      const age = now - e.tFarImpact;
      if (age >= 0 && age < 1.2) {
        const [sx, sy] = toScreen(v, e.farDir.x * (VIEW_R - 4), e.farDir.y * (VIEW_R - 4));
        g2.fillStyle = css('--flash');
        g2.globalAlpha = 1 - age / 1.2;
        g2.beginPath();
        g2.arc(sx, sy, 9, 0, 2 * Math.PI);
        g2.fill();
        g2.globalAlpha = 1;
        g2.fillStyle = css('--muted');
        g2.font = '10px system-ui';
        g2.fillText(`${Math.round(e.beyond)} m 先に着弾`, sx - 30, sy + (sy < v.cy ? 22 : -14));
      }
      if (!e.reported && now >= e.tEnter + (e.tExit - e.tEnter) / 2) {
        e.reported = true;
        lastFly = e;
      }
    } else if (e.type === 'burst') {
      const [gx, gy] = toScreen(v, e.g.x, e.g.y);
      g2.fillStyle = css('--gun');
      g2.fillRect(gx - 3, gy - 3, 6, 6);
      for (let k = 0; k < e.shots; k++) {
        const age = now - (e.t0 + k * e.gap);
        if (age < 0 || age > 0.12) continue;
        g2.strokeStyle = css('--gun');
        g2.globalAlpha = 1 - age / 0.12;
        g2.beginPath();
        g2.moveTo(gx, gy);
        const P = e.P || { x: e.g.x * 0.3, y: e.g.y * 0.3 };
        const [px, py] = toScreen(v, P.x, P.y);
        g2.lineTo(px, py);
        g2.stroke();
        g2.globalAlpha = 1;
      }
    }
  }

  // 聞き手
  const rr = 7;
  g2.save();
  g2.translate(v.cx, v.cy);
  g2.rotate(-S.head.yaw);
  g2.fillStyle = css('--panel');
  g2.strokeStyle = css('--head');
  g2.lineWidth = 2;
  g2.beginPath();
  g2.arc(0, 0, rr, 0, 2 * Math.PI);
  g2.fill();
  g2.stroke();
  g2.fillStyle = css('--head');
  g2.beginPath();
  g2.moveTo(-3, -rr + 1);
  g2.lineTo(3, -rr + 1);
  g2.lineTo(0, -rr - 6);
  g2.fill();
  g2.restore();

  if (lastInfo) {
    const e = lastInfo;
    const az = wrap(Math.atan2(e.I.y, e.I.x) - S.head.yaw) / DEG;
    $('readout').textContent = `最後の着弾: ${directionWord(az)}、${Math.round(e.dist)} m（光ってから音が届くまで ${(e.dist / C).toFixed(2)} 秒）`;
  }
  if (lastFly) {
    $('readoutFly').textContent = `最後の通過: 頭上 ${Math.round(lastFly.closest)} m を時速 ${Math.round(Math.hypot(lastFly.vel.x, lastFly.vel.y, lastFly.vel.z) * 3.6)} km で通過 → ${Math.round(lastFly.beyond)} m 先に着弾`;
  }
  if (A && A.stats) {
    const lim = A.limiterStats && A.limiterStats.minGain !== undefined ? `、リミッター最小 ${(20 * Math.log10(Math.max(1e-6, A.limiterStats.minGain))).toFixed(1)} dB` : '';
    $('engineStats').textContent = `空間化の負荷 ${(A.stats.load * 100).toFixed(0)}%${lim}`;
  }
}
requestAnimationFrame(draw);

// ---- UI ----
function setStatus(t) {
  $('status').textContent = t;
}

function bindRange(id, key, fmt, onChange) {
  const el = $(id), out = $(`${id}Out`);
  el.value = S[key];
  const show = () => (out.textContent = fmt(S[key]));
  show();
  el.addEventListener('input', () => {
    S[key] = Number(el.value);
    show();
    onChange && onChange();
  });
}

function initUi() {
  bindRange('rate', 'rate', (v) => (v ? `${v} 発/分` : '止める'));
  bindRange('flyRate', 'flyRate', (v) => (v ? `${v} 発/分` : '止める'));
  bindRange('minR', 'minR', (v) => `${v} m`, () => {
    if (S.maxR < S.minR + 10) {
      S.maxR = Math.min(210, S.minR + 10);
      $('maxR').value = S.maxR;
      $('maxROut').textContent = `${S.maxR} m`;
    }
  });
  bindRange('maxR', 'maxR', (v) => `${v} m`);
  bindRange('gunRate', 'gunRate', (v) => `${v} 回/分`);
  bindRange('vol', 'vol', (v) => `${v > 0 ? '+' : ''}${v} dB`, applyLevels);
  bindRange('rev', 'rev', (v) => `${v > 0 ? '+' : ''}${v} dB`, applyLevels);
  $('dir').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S.dir = b.dataset.v;
    for (const x of $('dir').querySelectorAll('button')) x.classList.toggle('on', x === b);
    gunners.length = 0;
  });
  for (const [id, key, fn] of [['far', 'far'], ['guns', 'guns'], ['wind', 'wind', applyLevels], ['frontFix', 'frontFix', sendHrtf]]) {
    $(id).checked = S[key];
    $(id).addEventListener('change', () => {
      S[key] = $(id).checked;
      if (key === 'guns') gunners.length = 0;
      fn && fn();
    });
  }
  const eqSel = $('eqPreset');
  for (const [k, v] of Object.entries(EQ_PRESETS)) if (k !== 'example') eqSel.add(new Option(v.label, k));
  eqSel.value = getSavedEq() && getSavedEq() !== 'example' ? getSavedEq() : 'flat';
  eqSel.addEventListener('change', () => {
    saveEq(eqSel.value);
    applyEq();
  });

  // 頭の向き
  const yaw = $('yaw');
  const showYaw = () => {
    const d = Math.round(S.head.yaw / DEG);
    $('yawOut').textContent = `${d > 0 ? '左' : d < 0 ? '右' : '正面'} ${Math.abs(d)}°`;
  };
  showYaw();
  yaw.addEventListener('input', () => {
    S.head = { yaw: Number(yaw.value) * DEG, pitch: 0, roll: 0 };
    showYaw();
    sendHead();
  });
  let tracker = null, guide = null;
  $('btnTrack').addEventListener('click', async () => {
    if (tracker) {
      tracker.stop();
      tracker = null;
      setCamPreview($('cam'), false);
      if (guide) guide.hide();
      S.head = { yaw: Number(yaw.value) * DEG, pitch: 0, roll: 0 };
      sendHead();
      yaw.disabled = false;
      $('btnTrack').textContent = '📷 カメラで頭の向きを追う';
      $('btnCalib').disabled = true;
      return;
    }
    try {
      const mod = await import(new URL('js/headtracker.js', LAB_BASE).href);
      tracker = new mod.HeadTracker({
        video: $('cam'),
        onStatus: (s) => ($('trackStatus').textContent = s),
        onPose: (pose) => {
          if (guide) guide.update(pose.yaw);
          S.head = pose;
          sendHead();
          yaw.value = Math.round(pose.yaw / DEG);
          showYaw();
        },
      });
      yaw.disabled = true;
      $('btnTrack').textContent = '📷 カメラを止める';
      $('btnCalib').disabled = false;
      await tracker.start();
      setCamPreview($('cam'), true);
      if (!guide) {
        installTurnGuideCss();
        guide = new TurnGuide($('turnGuideHost'));
      }
      guide.start();
    } catch (err) {
      console.error(err);
      tracker = null;
      setCamPreview($('cam'), false);
      yaw.disabled = false;
      $('btnTrack').textContent = '📷 カメラで頭の向きを追う';
      $('trackStatus').textContent = `開始できませんでした: ${err.message || err}`;
    }
  });
  $('btnCalib').addEventListener('click', () => tracker && tracker.calibrate());

  // 地図をクリック → そこへ 1 発
  canvas.addEventListener('pointerdown', (e) => {
    if (!A || !S.running) return;
    const v = view();
    const rc = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rc.left) / rc.width) * canvas.width;
    const sy = ((e.clientY - rc.top) / rc.height) * canvas.height;
    let x = (v.cy - sy) / v.scale, y = (v.cx - sx) / v.scale;
    const r = Math.hypot(x, y);
    if (r > 210) { x *= 210 / r; y *= 210 / r; }
    if (r < 8) { const k = 8 / Math.max(r, 0.01); x *= k; y *= k; }
    fireShell({ x, y });
    setStatus('砲弾を発射しました。発射音が届き、飛来音が近づいてから着弾します（数秒かかります）');
  });

  $('btnOne').addEventListener('click', () => fireShell());
  $('btnStart').addEventListener('click', async () => {
    $('btnStart').disabled = true;
    try {
      if (!A) {
        setStatus('音声を準備中…');
        await startAudio();
      } else {
        await A.ctx.resume();
      }
      S.running = true;
      applyLevels();
      nextShell = A.ctx.currentTime + 0.5;
      nextFly = A.ctx.currentTime + 3;
      nextBurst = A.ctx.currentTime + 4;
      nextFar = A.ctx.currentTime + 1;
      $('btnPause').disabled = false;
      $('btnOne').disabled = false;
      setStatus('砲撃中。発射音（遠くのドーン）→ 飛来音（ヒュー）→ 着弾、の順に聞こえます');
    } catch (err) {
      console.error(err);
      setStatus(`開始できませんでした: ${err.message || err}`);
      $('btnStart').disabled = false;
    }
  });
  $('btnPause').addEventListener('click', async () => {
    S.running = false;
    applyLevels();
    setTimeout(() => A.ctx.suspend(), 200);
    $('btnStart').disabled = false;
    $('btnStart').textContent = '▶ 再開';
    $('btnPause').disabled = true;
    $('btnOne').disabled = true;
    setStatus('止めています');
  });
}

initUi();

// 動作確認用
window.__battle = { S, events, craters, GAIN, fireShell, flyOver, burst, render, get A() { return A; } };
