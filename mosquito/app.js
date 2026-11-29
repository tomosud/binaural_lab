// mosquito: 夜の部屋で蚊が飛び回り、ときどき耳元に来る。つくよみちゃんが入ってきて、ランダムなドラマになる。
//
// 音源（空間化の入力）: 0〜2 = 蚊（最大 3 匹）、3 = つくよみちゃんの声、4・5 = 左右の足音、6 = 手で叩く音、7 = ドア
// 蚊の羽音は OscillatorNode（倍音の多い波形）で鳴らし続け、位置と速度を 60 回/秒で空間化に送る（速度があるので、
// その間は空間化側で位置が進み、羽音の高さもドップラーで自然に揺れる）。
// 耳元（数 cm）では、近距離の計算（耳ごとの距離）で近い耳だけが大きくなる。
// 座標: x = 前, y = 左, z = 上（メートル）。聞き手は椅子に座っていて、耳は床から 1.2 m。

import { buzzWave, clap, doorOpen, doorClose } from './sounds.js';
import { line } from './lines.js';
import { initTts, synthesize, directionWord } from '../walker/speech.js';
import { SURFACES, loadRecorded, synthSurface } from '../walker/footsteps.js';
import { applyFrontCue } from '../js/front-cue.js';
import { EqChain, EQ_PRESETS, parseParametricEq, getSavedEq, saveEq } from '../js/eq.js';
import { TurnGuide, installTurnGuideCss } from '../js/turn-guide.js';
import { setCamPreview } from '../js/cam-preview.js';

void SURFACES;
const LAB_BASE = new URL('../', import.meta.url);
const WALKER_BASE = new URL('../walker/', import.meta.url);
const EAR_H = 1.2;
const MOUTH_Z = 1.55 - EAR_H;
const DEG = Math.PI / 180;
const HEAD_R = 0.0875;
const ROOM = { W: 4.5, D: 4.0, H: 2.5, lx: 1.6, ly: 2.3, lz: EAR_H, rt60: 0.35, wallRefl: 0.8, wallLp: 7000 };
const B = { x0: -ROOM.lx, x1: ROOM.W - ROOM.lx, y0: -ROOM.ly, y1: ROOM.D - ROOM.ly, z0: -ROOM.lz, z1: ROOM.H - ROOM.lz };
const DOOR = { x: B.x1 - 0.35, y: B.y0 + 0.05, z: -0.2 }; // 前の右の角
const DOOR_IN = { x: B.x1 - 0.6, y: B.y0 + 0.5 }; // ドアを入ったところ
const V = { voice: 3, footL: 4, footR: 5, clap: 6, door: 7 };
const N_SRC = 8;
const MOSQ_GAIN = 0.004; // 空間化側の音量（1 m で 1/r の前の値）

const $ = (id) => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const dbToGain = (db) => Math.pow(10, db / 20);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const S = {
  count: 2, // 蚊の数
  earRate: 4, // 耳元に来る回数（回/分）
  drama: true,
  vol: 0,
  buzzDb: 0,
  frontFix: true,
  head: { yaw: 0, pitch: 0, roll: 0 },
  running: false,
};

let A = null;
const mosq = [];
const tsu = { present: false, p: { x: DOOR_IN.x, y: DOOR_IN.y }, heading: Math.PI, v: 0, target: null, distStep: 0, foot: 0, speaking: null, busy: false };
const script = []; // 台本（表示用）
const fx = []; // 描画用（叩いた・ドア）
let ttsReady = false;
let pendingEar = null;
let repellent = 0; // 蚊取り線香（0 = なし）

// ---- 音声 ----
async function startAudio() {
  const ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
  const a = { ctx };
  a.master = ctx.createGain();
  a.master.gain.value = 0;
  a.eq = new EqChain(ctx);
  a.master.connect(a.eq.input);
  await ctx.audioWorklet.addModule(new URL('808/static/lab/safety-limiter.js', LAB_BASE).href);
  const limiter = new AudioWorkletNode(ctx, 'lab-safety-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  a.eq.output.connect(limiter).connect(ctx.destination);
  await ctx.audioWorklet.addModule(new URL('worklet/multi-binaural-processor.js', LAB_BASE).href);
  const node = new AudioWorkletNode(ctx, 'multi-binaural-processor', {
    numberOfInputs: N_SRC, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    processorOptions: { count: N_SRC },
  });
  node.port.onmessage = (e) => {
    if (e.data.type === 'stats') a.stats = e.data;
  };
  node.connect(a.master);
  a.node = node;
  a.inputs = [];
  for (let i = 0; i < N_SRC; i++) {
    const g = ctx.createGain();
    g.connect(node, 0, i);
    a.inputs.push(g);
  }
  setStatus('HRTF を準備中…');
  const loader = await import(new URL('js/hrtf-loader.js', LAB_BASE).href);
  const manifest = await loader.loadManifest(LAB_BASE);
  const item = manifest[0];
  const hrtf = await loader.loadPreparedHrtf(new URL(`hrtf/${item.file}`, LAB_BASE).href, item.file, ctx.sampleRate);
  const { meta, ...raw } = hrtf;
  a.hrtfRaw = raw;
  a.wave = buzzWave(ctx);
  a.clap = [clap(ctx), clap(ctx), clap(ctx)];
  a.doorOpen = doorOpen(ctx);
  a.doorClose = doorClose(ctx);
  const rec = await loadRecorded(ctx, WALKER_BASE);
  a.steps = rec && rec.wood ? rec.wood : synthSurface(ctx, 'wood');
  A = a;
  sendHrtf();
  node.port.postMessage({ type: 'params', room: ROOM, on: { refl: true, reverb: true, diffuse: true } });
  sendHead();
  applyEq();
  applyLevels();
  for (let k = 0; k < S.count; k++) spawnMosquito(k, false);
}

function sendHrtf() {
  if (A) A.node.port.postMessage({ type: 'hrtf', data: S.frontFix ? applyFrontCue(A.hrtfRaw) : A.hrtfRaw });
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
  A.master.gain.setTargetAtTime(S.running ? dbToGain(S.vol) : 0, A.ctx.currentTime, 0.05);
  for (const m of mosq) if (m && m.out) m.out.gain.setTargetAtTime(dbToGain(S.buzzDb), A.ctx.currentTime, 0.05);
}
function place(i, p, v = null, gain) {
  const u = { i, x: p.x, y: p.y, z: p.z, vx: v ? v.x : 0, vy: v ? v.y : 0, vz: v ? v.z : 0 };
  if (gain !== undefined) u.gain = gain;
  A.node.port.postMessage({ type: 'params', sources: [u] });
}
function playAt(i, buffer, p, { gain = 1, when = 0, rate = 1 } = {}) {
  place(i, p, null, gain);
  const s = A.ctx.createBufferSource();
  s.buffer = buffer;
  s.playbackRate.value = rate;
  s.connect(A.inputs[i]);
  s.start(A.ctx.currentTime + 0.02 + when);
  return s;
}

// ---- 蚊 ----
// 耳の位置（世界座標）。side = +1 で左耳、−1 で右耳
function earPoint(side, out = 0) {
  const yaw = S.head.yaw;
  const r = HEAD_R + 0.005 + out;
  return { x: -Math.sin(yaw) * r * side, y: Math.cos(yaw) * r * side, z: 0 };
}

function randomRoomPoint() {
  for (let k = 0; k < 20; k++) {
    const p = { x: rnd(B.x0 + 0.3, B.x1 - 0.3), y: rnd(B.y0 + 0.3, B.y1 - 0.3), z: rnd(-0.5, 1.0) };
    if (Math.hypot(p.x, p.y, p.z) > 0.6) return p;
  }
  return { x: 1.2, y: 0.5, z: 0.3 };
}

function wallPoint() {
  // 壁か天井の 1 点（止まる場所）
  const r = Math.random();
  if (r < 0.25) return { x: rnd(B.x0 + 0.3, B.x1 - 0.3), y: rnd(B.y0 + 0.3, B.y1 - 0.3), z: B.z1 - 0.01 };
  if (r < 0.5) return { x: B.x1 - 0.01, y: rnd(B.y0 + 0.3, B.y1 - 0.3), z: rnd(-0.6, 1.1) };
  if (r < 0.75) return { x: rnd(B.x0 + 0.3, B.x1 - 0.3), y: B.y1 - 0.01, z: rnd(-0.6, 1.1) };
  return { x: rnd(B.x0 + 0.3, B.x1 - 0.3), y: B.y0 + 0.01, z: rnd(-0.6, 1.1) };
}

function spawnMosquito(k, announce = true) {
  const ctx = A.ctx;
  const old = mosq[k];
  if (old && old.osc) {
    try { old.osc.stop(); old.lfo.stop(); } catch {}
  }
  const p = randomRoomPoint();
  const baseF = rnd(430, 620);
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(A.wave);
  osc.frequency.value = baseF;
  // 羽ばたきの細かい揺れ（ビブラート）
  const lfo = ctx.createOscillator();
  lfo.frequency.value = rnd(18, 30);
  const lfoG = ctx.createGain();
  lfoG.gain.value = baseF * 0.008;
  lfo.connect(lfoG).connect(osc.frequency);
  const amp = ctx.createGain();
  amp.gain.value = 0;
  const out = ctx.createGain();
  out.gain.value = dbToGain(S.buzzDb);
  osc.connect(amp).connect(out).connect(A.inputs[k]);
  osc.start();
  lfo.start();
  // 蚊は小さい音源: 1 m 先ではほとんど聞こえず（約 −50 dB）、耳から 1〜2 cm では近距離の計算で大きくなる
  place(k, p, { x: 0, y: 0, z: 0 }, MOSQ_GAIN);
  const m = { k, alive: true, mode: 'wander', p, v: { x: 0, y: 0, z: 0 }, target: randomRoomPoint(), until: performance.now() + rnd(2000, 5000), side: 1, baseF, osc, lfo, amp, out, trail: [], nextEar: performance.now() + rnd(4000, 12000) };
  amp.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
  mosq[k] = m;
  if (announce) log('ト書き', '（どこからか、また ぷーん という音）');
  return m;
}

function killMosquito(m) {
  m.alive = false;
  m.mode = 'dead';
  m.amp.gain.setTargetAtTime(0, A.ctx.currentTime, 0.003);
  m.v = { x: 0, y: 0, z: 0 };
  place(m.k, m.p, m.v);
}

function setMode(m, mode, now) {
  m.mode = mode;
  const t = A.ctx.currentTime;
  if (mode === 'landed') {
    m.target = wallPoint();
    m.until = now + 1e9; // 着地してから時間を決める
  } else if (mode === 'approach') {
    m.side = Math.random() < 0.5 ? 1 : -1;
    m.until = now + 6000;
  } else if (mode === 'hover') {
    m.until = now + rnd(1500, 3800);
    m.hoverOut = rnd(0.008, 0.022); // 耳から 1〜2.5 cm
    if (!pendingEar && tsu.present) pendingEar = { m, side: m.side };
  } else if (mode === 'flee' || mode === 'wander') {
    m.target = randomRoomPoint();
    m.until = now + (mode === 'flee' ? rnd(1500, 3000) : rnd(2500, 6000));
    m.amp.gain.setTargetAtTime(1, t, 0.04);
  }
}

function stepMosquito(m, dt, now) {
  if (!m.alive) return;
  const t = A.ctx.currentTime;
  // 線香が効いてくると、だんだん弱って落ちる
  if (repellent && now > repellent && Math.random() < dt * 0.02) {
    killMosquito(m);
    log('ト書き', '（線香が効いてきた。羽音がひとつ、ふっと消える）');
    return;
  }
  // モードの切り替え
  if (m.mode === 'wander' && now > m.until) {
    if (S.earRate > 0 && now > m.nextEar) {
      setMode(m, 'approach', now);
      m.nextEar = now + (60000 / S.earRate) * rnd(0.6, 1.4);
    } else if (Math.random() < 0.18) {
      setMode(m, 'landed', now);
    } else {
      setMode(m, 'wander', now);
    }
  } else if (m.mode === 'flee' && now > m.until) {
    setMode(m, 'wander', now);
  } else if (m.mode === 'approach' && now > m.until) {
    setMode(m, 'flee', now);
  } else if (m.mode === 'hover' && now > m.until) {
    setMode(m, 'flee', now);
  } else if (m.mode === 'landed' && m.sitting && now > m.until) {
    m.sitting = false;
    setMode(m, 'wander', now);
  }

  // 目標
  let target = m.target, speed = 0.7;
  if (m.mode === 'approach' || m.mode === 'hover') {
    const e = earPoint(m.side, m.mode === 'hover' ? m.hoverOut : 0.03);
    const wob = m.mode === 'hover' ? 0.012 : 0.01;
    target = { x: e.x + Math.sin(now / 230 + m.k) * wob, y: e.y + Math.cos(now / 170) * wob, z: e.z + Math.sin(now / 310) * wob };
    speed = m.mode === 'hover' ? 0.25 : 0.6;
    if (m.mode === 'approach' && Math.hypot(m.p.x - e.x, m.p.y - e.y, m.p.z - e.z) < 0.05) setMode(m, 'hover', now);
  } else if (m.mode === 'flee') {
    speed = 1.2;
  } else if (m.mode === 'landed') {
    speed = 0.6;
    if (m.sitting) speed = 0;
  }
  if (m.mode === 'wander' && Math.hypot(target.x - m.p.x, target.y - m.p.y, target.z - m.p.z) < 0.15) m.target = randomRoomPoint();

  // 操舵（目標への速度 + ふらつき）
  const old = { ...m.v };
  if (speed > 0) {
    const dx = target.x - m.p.x, dy = target.y - m.p.y, dz = target.z - m.p.z;
    const d = Math.max(1e-4, Math.hypot(dx, dy, dz));
    const s = Math.min(speed, d * 3);
    // 耳元では強く目標に戻り、ふらつきは小さく（耳から 1〜4 cm をうろうろする）
    const k = m.mode === 'hover' ? 9 : 4;
    const jit = m.mode === 'hover' ? 1.0 : 5;
    m.v.x += ((dx / d) * s - m.v.x) * k * dt + (Math.random() - 0.5) * jit * dt * 2;
    m.v.y += ((dy / d) * s - m.v.y) * k * dt + (Math.random() - 0.5) * jit * dt * 2;
    m.v.z += ((dz / d) * s - m.v.z) * k * dt + (Math.random() - 0.5) * jit * dt * 2;
    if (m.mode === 'landed' && d < 0.03) {
      // 着地: 羽音を止める
      m.sitting = true;
      m.v = { x: 0, y: 0, z: 0 };
      m.until = now + rnd(3000, 10000);
      m.amp.gain.setTargetAtTime(0, t, 0.02);
    }
  } else {
    m.v = { x: 0, y: 0, z: 0 };
  }
  const sp = Math.hypot(m.v.x, m.v.y, m.v.z);
  if (sp > 1.6) {
    m.v.x *= 1.6 / sp; m.v.y *= 1.6 / sp; m.v.z *= 1.6 / sp;
  }
  m.p.x = clamp(m.p.x + m.v.x * dt, B.x0 + 0.01, B.x1 - 0.01);
  m.p.y = clamp(m.p.y + m.v.y * dt, B.y0 + 0.01, B.y1 - 0.01);
  m.p.z = clamp(m.p.z + m.v.z * dt, B.z0 + 0.05, B.z1 - 0.01);
  // 頭の中には入らない
  const r = Math.hypot(m.p.x, m.p.y, m.p.z);
  if (r < HEAD_R + 0.012) {
    const k = (HEAD_R + 0.012) / Math.max(r, 1e-4);
    m.p.x *= k; m.p.y *= k; m.p.z *= k;
  }
  // 羽音の高さ: 加速すると少し上がる
  const acc = Math.hypot(m.v.x - old.x, m.v.y - old.y, m.v.z - old.z) / Math.max(dt, 1e-3);
  if (!m.sitting) {
    // 音の高さのふらつき（ゆっくりしたランダムな揺れ ±6 % + 加速での上がり）
    m.fw = clamp((m.fw || 0) * (1 - 0.8 * dt) + (Math.random() - 0.5) * 3 * dt, -1, 1);
    const f = m.baseF * (1 + 0.06 * m.fw + 0.05 * clamp(acc / 8, 0, 1)) * (repellent && now > repellent ? 0.93 : 1);
    m.osc.frequency.setTargetAtTime(f, t, 0.03);
    // 向きで大きさが変わる（羽音は向きによって強さが違う）+ 細かいゆらぎ → 「ぷ〜ん、ぷぃ〜ん」
    const r0 = Math.max(1e-3, Math.hypot(m.p.x, m.p.y, m.p.z));
    const sp0 = Math.max(1e-3, Math.hypot(m.v.x, m.v.y, m.v.z));
    const cosA = -(m.p.x * m.v.x + m.p.y * m.v.y + m.p.z * m.v.z) / (r0 * sp0);
    m.aw = clamp((m.aw || 0) * (1 - 2 * dt) + (Math.random() - 0.5) * 6 * dt, -1, 1);
    const amp = clamp(0.55 + 0.3 * cosA + 0.15 * m.aw, 0.2, 1);
    m.amp.gain.setTargetAtTime(amp, t, 0.04);
  }
  place(m.k, m.p, m.v);
  m.trail.push({ x: m.p.x, y: m.p.y });
  if (m.trail.length > 40) m.trail.shift();
}

// ---- つくよみちゃん ----
function detour(p, t) {
  const sx = t.x - p.x, sy = t.y - p.y;
  const L2 = sx * sx + sy * sy;
  if (L2 < 1e-6) return t;
  const u = -(p.x * sx + p.y * sy) / L2;
  if (u <= 0 || u >= 1) return t;
  const cx = p.x + sx * u, cy = p.y + sy * u;
  const dc = Math.hypot(cx, cy);
  if (dc >= 0.6) return t;
  const L = Math.sqrt(L2);
  const nx = dc > 1e-3 ? cx / dc : -sy / L, ny = dc > 1e-3 ? cy / dc : sx / L;
  return { x: nx * 0.8, y: ny * 0.8 };
}

function stepTsu(dt) {
  if (!tsu.present) return;
  const p = tsu.p;
  let speed = 0;
  if (tsu.target) {
    const goal = detour(p, tsu.target);
    const dx = goal.x - p.x, dy = goal.y - p.y;
    const d = Math.hypot(dx, dy);
    const dTarget = Math.hypot(tsu.target.x - p.x, tsu.target.y - p.y);
    if (dTarget < 0.08) {
      tsu.target = null;
      if (tsu.arrive) tsu.arrive();
      tsu.arrive = null;
    } else {
      const want = Math.atan2(dy, dx);
      const err = wrap(want - tsu.heading);
      tsu.heading = wrap(tsu.heading + clamp(err, -4 * dt, 4 * dt));
      speed = (tsu.fast ? 1.3 : 0.8) * clamp(Math.cos(err), 0.2, 1) * clamp(dTarget / 0.4, 0.3, 1);
      void d;
    }
  }
  tsu.v += clamp(speed - tsu.v, -3 * dt, 2.5 * dt);
  if (tsu.v < 0.02 && speed === 0) tsu.v = 0;
  const nx = clamp(p.x + Math.cos(tsu.heading) * tsu.v * dt, B.x0 + 0.3, B.x1 - 0.3);
  const ny = clamp(p.y + Math.sin(tsu.heading) * tsu.v * dt, B.y0 + 0.3, B.y1 - 0.3);
  const moved = Math.hypot(nx - p.x, ny - p.y);
  p.x = nx;
  p.y = ny;
  tsu.distStep += moved;
  if (tsu.distStep >= 0.55 || (tsu.v === 0 && tsu.distStep > 0.15)) footstep();
  // 声の位置（いつもこちらを向いて話す想定）
  place(V.voice, { x: p.x, y: p.y, z: MOUTH_Z }, { x: Math.cos(tsu.heading) * tsu.v, y: Math.sin(tsu.heading) * tsu.v, z: 0 }, 1.4);
}

function footstep() {
  const side = tsu.foot === 0 ? 1 : -1;
  const fx0 = Math.cos(tsu.heading), fy0 = Math.sin(tsu.heading);
  const pos = { x: tsu.p.x + fx0 * 0.15 - fy0 * 0.1 * side, y: tsu.p.y + fy0 * 0.15 + fx0 * 0.1 * side, z: -EAR_H };
  playAt(tsu.foot === 0 ? V.footL : V.footR, pick(A.steps), pos, { gain: 0.55 * rnd(0.8, 1.05), rate: rnd(0.96, 1.04) });
  tsu.foot ^= 1;
  tsu.distStep = 0;
}

function walkTo(pt, fast = false) {
  return new Promise((resolve) => {
    tsu.fast = fast;
    tsu.target = { x: clamp(pt.x, B.x0 + 0.35, B.x1 - 0.35), y: clamp(pt.y, B.y0 + 0.35, B.y1 - 0.35) };
    tsu.arrive = resolve;
    setTimeout(() => {
      if (tsu.arrive === resolve) {
        tsu.target = null;
        tsu.arrive = null;
        resolve();
      }
    }, 9000);
  });
}

async function say(text) {
  log('つくよみちゃん', text);
  if (!ttsReady) {
    await sleep(1500);
    return;
  }
  try {
    const buf = await synthesize(A.ctx, text);
    const s = A.ctx.createBufferSource();
    s.buffer = buf;
    s.connect(A.inputs[V.voice]);
    s.start(A.ctx.currentTime + 0.03);
    tsu.speaking = { text, until: performance.now() + buf.duration * 1000 + 60 };
    await sleep(buf.duration * 1000 + 120);
    tsu.speaking = null;
  } catch (err) {
    console.error(err);
    await sleep(1200);
  }
}

function swatAt(p) {
  const pos = { x: p.x, y: p.y, z: p.z };
  playAt(V.clap, pick(A.clap), pos, { gain: 0.9, rate: rnd(0.95, 1.08) });
  fx.push({ type: 'clap', x: p.x, y: p.y, t: performance.now() });
}

async function door(open) {
  playAt(V.door, open ? A.doorOpen : A.doorClose, DOOR, { gain: 1.2 });
  fx.push({ type: 'door', t: performance.now() });
  log('ト書き', open ? '（ドアが開く）' : '（ドアが閉まる）');
  await sleep(open ? 1100 : 900);
}

// ---- ドラマ ----
const aliveMosq = () => mosq.filter((m) => m && m.alive);
const flying = () => aliveMosq().filter((m) => !m.sitting);

function whereWord(p) {
  const az = (wrap(Math.atan2(p.y, p.x) - S.head.yaw) / DEG);
  return `あなたの${directionWord(az)}`;
}

async function checkEar() {
  if (!pendingEar || !tsu.present) return false;
  const { m, side } = pendingEar;
  pendingEar = null;
  if (!m.alive) return false;
  const sideWord = side > 0 ? '左' : '右';
  await say(line('ear', { side: sideWord }));
  // 耳の横 50 cm に駆け寄る
  const e = earPoint(side, 0);
  const stand = { x: e.x * 6 + 0.25, y: e.y * 6 };
  await walkTo(stand, true);
  await sleep(rnd(200, 600));
  log('ト書き', `（あなたの${sideWord}耳のすぐ横で、手をたたく）`);
  const hitPos = { x: m.p.x, y: m.p.y, z: m.p.z };
  const at = earPoint(side, 0.1);
  swatAt({ x: (hitPos.x + at.x) / 2, y: (hitPos.y + at.y) / 2, z: (hitPos.z + at.z) / 2 });
  const hit = m.mode === 'hover' && Math.random() < 0.45;
  if (hit) killMosquito(m);
  else setMode(m, 'flee', performance.now());
  await sleep(500);
  await say(line(hit ? 'earHit' : 'earMiss'));
  return true;
}

async function sceneHunt() {
  const targets = aliveMosq();
  if (!targets.length) return;
  const m = pick(targets);
  if (m.sitting) {
    if (Math.random() < 0.5) {
      await say(line('landedLost'));
      return;
    }
    await say(line('landedFound'));
  } else {
    await say(line('notice', { where: whereWord(m.p) }));
  }
  if (await checkEar()) return;
  await say(line('chase'));
  // 蚊を追いかける（2 回まで寄り直す）
  for (let k = 0; k < 2; k++) {
    const toward = { x: m.p.x, y: m.p.y };
    const dir = Math.atan2(toward.y - tsu.p.y, toward.x - tsu.p.x);
    await walkTo({ x: toward.x - Math.cos(dir) * 0.45, y: toward.y - Math.sin(dir) * 0.45 });
    if (!m.alive) return;
    if (await checkEar()) return;
  }
  await say(line('swat'));
  swatAt(m.p);
  const chance = m.sitting ? 0.6 : m.mode === 'hover' ? 0.35 : 0.22;
  const hit = Math.random() < chance;
  if (hit) {
    killMosquito(m);
    await sleep(300);
    await say(line('hit'));
    if (!aliveMosq().length) await say(line('allDead'));
  } else {
    if (m.sitting) {
      m.sitting = false;
      setMode(m, 'flee', performance.now());
    } else setMode(m, 'flee', performance.now());
    await sleep(300);
    await say(line('miss'));
  }
}

async function sceneTalk() {
  // 聞き手のそばに来て話す
  const ang = rnd(-70, 70) * DEG + S.head.yaw;
  await walkTo({ x: Math.cos(ang) * rnd(1.0, 1.5), y: Math.sin(ang) * rnd(1.0, 1.5) });
  if (await checkEar()) return;
  await say(line('smalltalk'));
}

async function sceneBitten() {
  await say(line('bitten'));
  // 腕をたたく（自分の近く）
  swatAt({ x: tsu.p.x, y: tsu.p.y, z: 0.0 });
}

// 待つ（「つくよみちゃんを呼ぶ」で途中で起こせる）
function waitOrCall(ms) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      wakeDrama = null;
      resolve();
    };
    const timer = setTimeout(done, ms);
    wakeDrama = done;
  });
}

async function dramaLoop() {
  await waitOrCall(rnd(5000, 9000));
  for (;;) {
    while (!S.running || !S.drama || !ttsReady) await sleep(500);
    // 登場
    tsu.p = { x: DOOR_IN.x, y: DOOR_IN.y };
    tsu.heading = Math.atan2(-tsu.p.y, -tsu.p.x);
    await door(true);
    tsu.present = true;
    await walkTo({ x: DOOR_IN.x - 0.6, y: DOOR_IN.y + 0.4 });
    await say(line('enter'));
    let rounds = Math.round(rnd(2, 5));
    let bitten = false, talked = 0;
    while (rounds-- > 0 && S.drama) {
      if (await checkEar()) continue;
      const alive = aliveMosq().length;
      const r = Math.random();
      if (!alive) break;
      // 刺されるのは 1 回の登場で 1 度まで、世間話は 2 度まで
      if (r < 0.6 || (r >= 0.82 && bitten) || (r >= 0.6 && r < 0.82 && talked >= 2)) await sceneHunt();
      else if (r < 0.82) {
        talked++;
        await sceneTalk();
      } else {
        bitten = true;
        await sceneBitten();
      }
      await sleep(rnd(800, 2500));
    }
    // 退場（線香を取りに行くこともある）
    const fetch = aliveMosq().length > 0 && !repellent && Math.random() < 0.35;
    await say(line(fetch ? 'fetch' : 'leave'));
    await walkTo(DOOR_IN);
    await door(false);
    tsu.present = false;
    pendingEar = null;
    if (fetch) {
      await sleep(rnd(8000, 14000));
      await door(true);
      tsu.present = true;
      await walkTo({ x: DOOR_IN.x - 0.5, y: DOOR_IN.y + 0.3 });
      await say(line('back'));
      log('ト書き', '（蚊取り線香の煙が、ゆっくり広がる）');
      repellent = performance.now() + rnd(20000, 40000);
      await sleep(rnd(1500, 3000));
      await say(line('leave'));
      await walkTo(DOOR_IN);
      await door(false);
      tsu.present = false;
    }
    // しばらく一人の時間。蚊が全滅していたら、また来る
    await waitOrCall(rnd(15000, 35000));
    if (!aliveMosq().length) {
      repellent = 0;
      for (let k = 0; k < S.count; k++) spawnMosquito(k, k === 0);
    }
  }
}

// ---- 進行 ----
let lastT = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (!A || !S.running) return;
  for (const m of mosq) if (m) stepMosquito(m, dt, now);
  stepTsu(dt);
}, 16);

// ---- 台本 ----
function log(who, text) {
  const t = A ? A.ctx.currentTime : 0;
  script.push({ who, text, t });
  if (script.length > 60) script.shift();
  const el = $('script');
  const row = document.createElement('div');
  row.className = who === 'ト書き' ? 'sc-stage' : 'sc-line';
  row.textContent = who === 'ト書き' ? text : `${who}「${text}」`;
  el.appendChild(row);
  while (el.children.length > 40) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}

// ---- 描画 ----
const canvas = $('view');
const g2 = canvas.getContext('2d');
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function view() {
  const W = canvas.width, H = canvas.height, pad = 24;
  const scale = Math.min((W - 2 * pad) / ROOM.D, (H - 2 * pad) / ROOM.W);
  return { W, H, scale, cx: W / 2 + (ROOM.D / 2 - ROOM.ly) * scale, cy: H / 2 + (ROOM.W / 2 - ROOM.lx) * scale };
}
const toS = (v, x, y) => [v.cx - y * v.scale, v.cy - x * v.scale];

function render() {
  const v = view();
  const now = performance.now();
  g2.clearRect(0, 0, v.W, v.H);
  // 部屋
  const [rx, ry] = toS(v, B.x1, B.y1);
  g2.fillStyle = css('--floor-in');
  g2.fillRect(rx, ry, ROOM.D * v.scale, ROOM.W * v.scale);
  g2.strokeStyle = css('--wall');
  g2.lineWidth = 4;
  g2.strokeRect(rx, ry, ROOM.D * v.scale, ROOM.W * v.scale);
  // ドア
  const [dx, dy] = toS(v, DOOR.x, DOOR.y);
  const doorFx = fx.find((f) => f.type === 'door' && now - f.t < 1200);
  g2.fillStyle = doorFx ? css('--person') : css('--muted');
  g2.fillRect(dx - 22, dy - 4, 44, 8);
  g2.font = '11px system-ui';
  g2.fillText('ドア', dx - 12, dy - 8);
  // 距離の円
  g2.strokeStyle = css('--grid');
  g2.lineWidth = 1;
  g2.setLineDash([3, 4]);
  for (const r of [0.5, 1, 2]) {
    g2.beginPath();
    g2.arc(v.cx, v.cy, r * v.scale, 0, 2 * Math.PI);
    g2.stroke();
  }
  g2.setLineDash([]);
  // 聞き手（頭と耳）
  g2.save();
  g2.translate(v.cx, v.cy);
  g2.rotate(-S.head.yaw);
  const hr = HEAD_R * v.scale * 1.6;
  g2.fillStyle = css('--panel');
  g2.strokeStyle = css('--head');
  g2.lineWidth = 2;
  g2.beginPath();
  g2.arc(0, 0, hr, 0, 2 * Math.PI);
  g2.fill();
  g2.stroke();
  g2.fillStyle = css('--head');
  g2.beginPath();
  g2.moveTo(-hr * 0.35, -hr * 0.9);
  g2.lineTo(hr * 0.35, -hr * 0.9);
  g2.lineTo(0, -hr * 1.4);
  g2.fill();
  g2.fillRect(-hr - 4, -5, 4, 10);
  g2.fillRect(hr, -5, 4, 10);
  g2.restore();
  // 叩いた所
  for (const f of fx) {
    if (f.type !== 'clap') continue;
    const age = (now - f.t) / 600;
    if (age > 1) continue;
    const [sx, sy] = toS(v, f.x, f.y);
    g2.strokeStyle = css('--person');
    g2.globalAlpha = 1 - age;
    g2.lineWidth = 3;
    g2.beginPath();
    g2.arc(sx, sy, 8 + age * 30, 0, 2 * Math.PI);
    g2.stroke();
    g2.globalAlpha = 1;
  }
  while (fx.length && now - fx[0].t > 3000) fx.shift();
  // 蚊
  for (const m of mosq) {
    if (!m) continue;
    const [sx, sy] = toS(v, m.p.x, m.p.y);
    if (!m.alive) {
      g2.fillStyle = css('--muted');
      g2.font = '12px system-ui';
      g2.fillText('×', sx - 4, sy + 4);
      continue;
    }
    g2.strokeStyle = css('--voice');
    g2.globalAlpha = 0.35;
    g2.lineWidth = 1;
    g2.beginPath();
    m.trail.forEach((q, i) => {
      const [tx, ty] = toS(v, q.x, q.y);
      if (i === 0) g2.moveTo(tx, ty);
      else g2.lineTo(tx, ty);
    });
    g2.stroke();
    g2.globalAlpha = 1;
    const near = m.mode === 'hover' || m.mode === 'approach';
    g2.fillStyle = near ? '#e03131' : css('--voice');
    g2.beginPath();
    g2.arc(sx, sy, m.sitting ? 3 : 4, 0, 2 * Math.PI);
    g2.fill();
    g2.fillStyle = css('--muted');
    g2.font = '10px system-ui';
    const label = m.sitting ? '止まっている' : near ? '耳元！' : `高さ ${(m.p.z + EAR_H).toFixed(1)} m`;
    g2.fillText(label, sx + 7, sy - 5);
  }
  // つくよみちゃん
  if (tsu.present) {
    const [px, py] = toS(v, tsu.p.x, tsu.p.y);
    g2.save();
    g2.translate(px, py);
    g2.rotate(-tsu.heading - Math.PI / 2);
    g2.fillStyle = css('--person');
    g2.beginPath();
    g2.ellipse(0, 0, 0.2 * v.scale, 0.11 * v.scale, 0, 0, 2 * Math.PI);
    g2.fill();
    g2.fillStyle = css('--panel');
    g2.strokeStyle = css('--person');
    g2.lineWidth = 2;
    g2.beginPath();
    g2.arc(0, 0, 0.09 * v.scale, 0, 2 * Math.PI);
    g2.fill();
    g2.stroke();
    g2.restore();
    g2.fillStyle = css('--fg');
    g2.font = '11px system-ui';
    g2.fillText('つくよみちゃん', px - 36, py + 0.3 * v.scale + 10);
    if (tsu.speaking && now < tsu.speaking.until) {
      const text = tsu.speaking.text;
      g2.font = '13px system-ui, "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const tw = Math.min(g2.measureText(text).width, v.W - 24);
      const bx = clamp(px - tw / 2 - 8, 6, v.W - tw - 22);
      let by = py - 0.35 * v.scale - 32;
      if (by < 6) by = py + 0.35 * v.scale + 14;
      g2.fillStyle = css('--panel');
      g2.strokeStyle = css('--voice');
      g2.lineWidth = 1.5;
      g2.beginPath();
      g2.roundRect(bx, by, tw + 16, 26, 8);
      g2.fill();
      g2.stroke();
      g2.fillStyle = css('--fg');
      g2.fillText(text, bx + 8, by + 17, v.W - 36);
    }
  }
  // 状態の 1 行
  const alive = aliveMosq();
  const nearest = alive.filter((m) => !m.sitting).sort((a, b) => Math.hypot(a.p.x, a.p.y, a.p.z) - Math.hypot(b.p.x, b.p.y, b.p.z))[0];
  $('readout').textContent = !alive.length
    ? '蚊はいません（しばらくすると、また来ます）'
    : nearest
    ? `いちばん近い蚊: ${whereWord(nearest.p)}、${Math.round(Math.hypot(nearest.p.x, nearest.p.y, nearest.p.z) * 100)} cm${nearest.mode === 'hover' ? '（耳元！）' : ''}　生きている蚊 ${alive.length} 匹`
    : `蚊は止まっています（${alive.length} 匹）`;
  if (A && A.stats) $('engineStats').textContent = `空間化の負荷 ${(A.stats.load * 100).toFixed(0)}%`;
}
function frame() {
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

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

function setCount() {
  if (!A) return;
  for (let k = 0; k < 3; k++) {
    const want = k < S.count;
    const m = mosq[k];
    if (want && (!m || !m.alive)) spawnMosquito(k, true);
    if (!want && m && m.alive) {
      killMosquito(m);
      mosq[k] = null;
    }
  }
}

function initUi() {
  bindRange('count', 'count', (v) => `${v} 匹`, setCount);
  bindRange('earRate', 'earRate', (v) => (v ? `${v} 回/分` : '来ない'));
  bindRange('vol', 'vol', (v) => `${v > 0 ? '+' : ''}${v} dB`, applyLevels);
  bindRange('buzzDb', 'buzzDb', (v) => `${v > 0 ? '+' : ''}${v} dB`, applyLevels);
  for (const [id, key, fn] of [['drama', 'drama'], ['frontFix', 'frontFix', sendHrtf]]) {
    $(id).checked = S[key];
    $(id).addEventListener('change', () => {
      S[key] = $(id).checked;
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

  $('btnEar').addEventListener('click', () => {
    const m = flying()[0] || aliveMosq()[0];
    if (!m) return;
    m.sitting = false;
    setMode(m, 'approach', performance.now());
  });
  $('btnCall').addEventListener('click', () => {
    if (!tsu.present) nextCall();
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

  $('btnStart').addEventListener('click', async () => {
    $('btnStart').disabled = true;
    try {
      if (!A) {
        setStatus('音声を準備中…');
        await startAudio();
        startTts();
        dramaLoop();
      } else {
        await A.ctx.resume();
      }
      S.running = true;
      applyLevels();
      $('btnPause').disabled = false;
      $('btnEar').disabled = false;
      $('btnCall').disabled = false;
      setStatus('夜です。蚊が飛んでいます');
      log('ト書き', '（夜。静かな部屋に、ぷーんという羽音）');
    } catch (err) {
      console.error(err);
      setStatus(`開始できませんでした: ${err.message || err}`);
      $('btnStart').disabled = false;
    }
  });
  $('btnPause').addEventListener('click', () => {
    S.running = false;
    applyLevels();
    setTimeout(() => A.ctx.suspend(), 200);
    $('btnStart').disabled = false;
    $('btnStart').textContent = '▶ 再開';
    $('btnPause').disabled = true;
    setStatus('止めています');
  });
}

// 「呼ぶ」: ドラマの待ち時間を飛ばす
let wakeDrama = null;
function nextCall() {
  if (wakeDrama) wakeDrama();
}

function startTts() {
  $('ttsMsg').textContent = 'つくよみちゃんの声を準備中…（初回はモデル約 38 MB と辞書約 60 MB を読み込みます）';
  initTts(({ stage, progress, message }) => {
    $('ttsMsg').textContent = `声を準備中: ${message || stage} ${Math.round((progress || 0) * 100)}%`;
  })
    .then(() => {
      ttsReady = true;
      $('ttsMsg').textContent = '声の準備ができました。しばらくすると、つくよみちゃんが来ます';
    })
    .catch((err) => {
      console.error(err);
      $('ttsMsg').textContent = `声を準備できませんでした: ${err.message || err}`;
    });
}

initUi();

// 動作確認用
window.__mosq = { S, mosq, tsu, script, setMode, spawnMosquito, killMosquito, render, get A() { return A; }, get ttsReady() { return ttsReady; } };
