// walker: あなたのまわりを人が歩きながら話しかける。
//
//   声（つくよみちゃん TTS）→ 向きの指向性（ハイシェルフ）→ 入力 0 ┐
//   左足の足音 ──────────────────────────────→ 入力 1 ├→ multi-binaural-processor → wet ┐
//   右足の足音 ──────────────────────────────→ 入力 2 ┘                                  ├→ master → 安全リミッター → 出力
//   （聴き比べ用）各入力 → 左右パン + 1/r ──────────────────────────────────→ dry ┘
//
// 空間化は binaural_lab 本体の worklet/multi-binaural-processor.js と同梱 HRTF をそのまま使う。
// 座標: x = 前, y = 左, z = 上（メートル、聞き手の耳が原点）。聞き手は座っている想定で耳は床から 1.2 m。

import { SURFACES, loadRecorded, synthSurface } from './footsteps.js';
import { initTts, synthesize, positionLine, chatLine, directionWord } from './speech.js';
import { applyFrontCue } from '../js/front-cue.js';
import { EqChain, EQ_PRESETS, parseParametricEq, getSavedEq, saveEq } from '../js/eq.js';
import { TurnGuide, installTurnGuideCss } from '../js/turn-guide.js';
import { setCamPreview } from '../js/cam-preview.js';

const LAB_BASE = new URL('../', import.meta.url);
const HERE = new URL('./', import.meta.url);
const EAR_H = 1.2; // 耳の高さ（床から）
const MOUTH_H = 1.55; // 歩いている人の口の高さ
const DEG = Math.PI / 180;

const ENV = {
  indoor: {
    label: '室内（6 × 5 m の部屋、残響 0.45 秒）',
    // 聴き手は左右の真ん中から 0.5 m ずらす（左右対称だと正面の音の側壁反射が両耳で同じになる）
    room: { W: 6, D: 5, H: 2.6, lx: 3, ly: 2.0, lz: EAR_H, rt60: 0.45, wallRefl: 0.8, wallLp: 7000 },
    on: { refl: true, reverb: true },
    gainDb: 0,
  },
  outdoor: {
    label: '屋外（壁も天井もないので反射と残響なし。歩くのは 12 × 12 m の範囲）',
    room: { W: 12, D: 12, H: 30, lx: 6, ly: 6, lz: EAR_H, rt60: 0.2, wallRefl: 0.3, wallLp: 5000 },
    on: { refl: false, reverb: false },
    gainDb: 5, // 反射と残響が無いぶん小さく聞こえるので持ち上げる
  },
};

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dbToGain = (db) => Math.pow(10, db / 20);

// ---- 状態 ----
const S = {
  surface: 'wood',
  footSource: 'recorded', // recorded | synth（録音が無ければ合成を使う）
  motion: 'wander', // wander | circle | stay
  speed: 1.0,
  radius: 1.8,
  talk: 'position', // position | chat | off
  interval: 5,
  faceMe: true,
  stopToTalk: false,
  voiceDb: 0,
  stepDb: -2,
  spatial: true,
  frontFix: true, // 前方の補正（7 kHz ノッチ + 拡散初期反射）
  head: { yaw: 0, pitch: 0, roll: 0 },
  headSource: 'manual',
  running: false,
};

const person = {
  x: 2.0, y: 1.2, heading: Math.PI, face: Math.PI, v: 0,
  target: null, gotoClick: false, idleUntil: 0,
  distSinceStep: 0, foot: 0, circleDir: 1,
};

const vis = { footprints: [], ripples: [], voiceRings: [], levels: [0, 0, 0] };
const speech = { busy: false, playing: null, nextAt: 0, queue: [], last: '' };

let audio = null; // AudioContext まわり
let steps = { recorded: null, synth: {} };

function env() {
  return SURFACES.find((s) => s.key === S.surface).indoor ? ENV.indoor : ENV.outdoor;
}

function bounds() {
  const r = env().room;
  const m = 0.45;
  return { x0: -r.lx + m, x1: r.W - r.lx - m, y0: -r.ly + m, y1: r.D - r.ly - m };
}

// ---- 音声 ----
async function startAudio() {
  const ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
  const a = { ctx, status: 'loading', node: null, stats: null };

  a.master = ctx.createGain();
  a.master.gain.value = 0;
  a.wet = ctx.createGain();
  a.dry = ctx.createGain();
  a.wet.connect(a.master);
  a.dry.connect(a.master);

  // 入力 0: 声、1: 左足、2: 右足
  a.inputs = [0, 1, 2].map(() => ctx.createGain());
  a.voiceIn = ctx.createGain();
  a.shelf = ctx.createBiquadFilter();
  a.shelf.type = 'highshelf';
  a.shelf.frequency.value = 2000;
  a.voiceIn.connect(a.shelf).connect(a.inputs[0]);
  a.footIn = [ctx.createGain(), ctx.createGain()];
  a.footIn[0].connect(a.inputs[1]);
  a.footIn[1].connect(a.inputs[2]);

  // 聴き比べ用: 左右パン + 距離減衰だけの音
  a.pans = a.inputs.map((inp) => {
    const pan = ctx.createStereoPanner();
    const g = ctx.createGain();
    inp.connect(pan).connect(g).connect(a.dry);
    return { pan, g };
  });

  await ctx.audioWorklet.addModule(new URL('808/static/lab/safety-limiter.js', LAB_BASE).href);
  const limiter = new AudioWorkletNode(ctx, 'lab-safety-limiter', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
  });
  // イヤホン EQ（トップページ・808 と共通の選択）→ 安全リミッター
  a.eq = new EqChain(ctx);
  a.master.connect(a.eq.input);
  a.eq.output.connect(limiter).connect(ctx.destination);
  applyEq(a);

  await ctx.audioWorklet.addModule(new URL('worklet/multi-binaural-processor.js', LAB_BASE).href);
  const node = new AudioWorkletNode(ctx, 'multi-binaural-processor', {
    numberOfInputs: 3, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    processorOptions: { count: 3 },
  });
  node.port.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'stats') a.stats = m;
    else if (m.type === 'levels') vis.levels = Array.from(m.peaks);
  };
  a.inputs.forEach((inp, i) => inp.connect(node, 0, i));
  node.connect(a.wet);
  a.node = node;

  const loader = await import(new URL('js/hrtf-loader.js', LAB_BASE).href);
  const manifest = await loader.loadManifest(LAB_BASE);
  const item = manifest[0];
  setStatus('HRTF を準備中…（初回だけ数秒かかります）');
  const hrtf = await loader.loadPreparedHrtf(new URL(`hrtf/${item.file}`, LAB_BASE).href, item.file, ctx.sampleRate);
  const { meta, ...data } = hrtf;
  a.hrtfRaw = data;
  a.status = 'ready';
  audio = a;
  sendHrtf();
  sendEnv();
  sendHead();
  applyMix();
  applyLevels();
}

function sendHrtf() {
  if (!audio || !audio.hrtfRaw) return;
  const data = S.frontFix ? applyFrontCue(audio.hrtfRaw) : audio.hrtfRaw;
  audio.node.port.postMessage({ type: 'hrtf', data });
}

function applyEq(a = audio) {
  if (!a || !a.eq) return;
  const key = $('eqPreset').value;
  a.eq.setProfile(parseParametricEq(EQ_PRESETS[key].text));
  a.eq.enable(key !== 'flat');
}

function sendEnv() {
  if (!audio) return;
  const e = env();
  audio.node.port.postMessage({ type: 'params', room: e.room, on: { ...e.on, diffuse: S.frontFix } });
  audio.master.gain.setTargetAtTime(dbToGain(e.gainDb), audio.ctx.currentTime, 0.05);
}

function sendHead() {
  if (audio) audio.node.port.postMessage({ type: 'params', head: S.head });
}

function applyMix() {
  if (!audio) return;
  const t = audio.ctx.currentTime;
  audio.wet.gain.setTargetAtTime(S.spatial ? 1 : 0, t, 0.03);
  audio.dry.gain.setTargetAtTime(S.spatial ? 0 : 1, t, 0.03);
}

function applyLevels() {
  if (!audio) return;
  const t = audio.ctx.currentTime;
  audio.voiceIn.gain.setTargetAtTime(dbToGain(S.voiceDb), t, 0.03);
  for (const f of audio.footIn) f.gain.setTargetAtTime(dbToGain(S.stepDb), t, 0.03);
}

// 聞き手の頭から見た方位（左が正、ラジアン）と距離
function relToHead(x, y, z = 0) {
  return { az: wrap(Math.atan2(y, x) - S.head.yaw), r: Math.hypot(x, y, z) };
}

// 音源 i の位置を空間化と聴き比べ用パンの両方へ
function placeSource(i, x, y, z) {
  if (!audio) return;
  audio.node.port.postMessage({ type: 'params', sources: [{ i, x, y, z }] });
  const { az, r } = relToHead(x, y, z);
  const t = audio.ctx.currentTime;
  audio.pans[i].pan.pan.setTargetAtTime(clamp(-Math.sin(az), -1, 1), t, 0.02);
  audio.pans[i].g.gain.setTargetAtTime(1 / Math.max(1, r), t, 0.02);
}

function footBuffers() {
  if (S.footSource === 'recorded' && steps.recorded && steps.recorded[S.surface]) return steps.recorded[S.surface];
  if (!steps.synth[S.surface]) steps.synth[S.surface] = synthSurface(audio.ctx, S.surface);
  return steps.synth[S.surface];
}

let lastStepIdx = -1;
function playStep() {
  const p = person;
  const side = p.foot === 0 ? 1 : -1; // 左足は進行方向の左（+）
  const fx = Math.cos(p.heading), fy = Math.sin(p.heading);
  const x = p.x + fx * 0.2 - fy * 0.1 * side;
  const y = p.y + fy * 0.2 + fx * 0.1 * side;
  const z = -EAR_H;
  vis.footprints.push({ x, y, h: p.heading, side, t: performance.now() });
  if (vis.footprints.length > 40) vis.footprints.shift();
  vis.ripples.push({ x, y, t: performance.now() });
  if (audio) {
    placeSource(1 + p.foot, x, y, z);
    const bufs = footBuffers();
    let k = Math.floor(Math.random() * bufs.length);
    if (k === lastStepIdx && bufs.length > 1) k = (k + 1) % bufs.length;
    lastStepIdx = k;
    const src = audio.ctx.createBufferSource();
    src.buffer = bufs[k];
    src.playbackRate.value = rnd(0.96, 1.04);
    const g = audio.ctx.createGain();
    // 速く歩くほど強く踏む
    g.gain.value = rnd(0.8, 1.05) * clamp(0.65 + 0.35 * (p.v / 1.0), 0.6, 1.3);
    src.connect(g).connect(audio.footIn[p.foot]);
    src.start(audio.ctx.currentTime + 0.025); // 位置のメッセージが先に届くように少し待つ
  }
  p.foot ^= 1;
  p.distSinceStep = 0;
}

// ---- 歩く ----
function pickWanderTarget() {
  const b = bounds();
  for (let k = 0; k < 30; k++) {
    const x = rnd(b.x0, b.x1);
    const y = rnd(b.y0, b.y1);
    if (Math.hypot(x, y) < 1.1) continue;
    if (Math.hypot(x - person.x, y - person.y) < 1.5) continue;
    return { x, y };
  }
  return { x: b.x1 * 0.6, y: 0 };
}

// p から t への直線が聞き手（原点）の 1.1 m 以内を通るなら、回り込むための経由点を返す
function detour(p, t) {
  const sx = t.x - p.x, sy = t.y - p.y;
  const L2 = sx * sx + sy * sy;
  if (L2 < 1e-6) return t;
  const u = -(p.x * sx + p.y * sy) / L2;
  if (u <= 0 || u >= 1) return t;
  const cx = p.x + sx * u, cy = p.y + sy * u;
  const dc = Math.hypot(cx, cy);
  if (dc >= 1.1) return t;
  const L = Math.sqrt(L2);
  const nx = dc > 1e-3 ? cx / dc : -sy / L;
  const ny = dc > 1e-3 ? cy / dc : sx / L;
  return { x: nx * 1.45, y: ny * 1.45 };
}

function updatePerson(dt, now) {
  const p = person;
  const speaking = speech.playing && now < speech.playing.until;
  // 「いる場所を言う」ときは、言った場所と聞こえる場所がずれないように立ち止まって話す
  const holdForSpeech = S.stopToTalk || S.talk === 'position';
  let stopped = S.motion === 'stay' || now < p.idleUntil || ((speaking || speech.busy) && holdForSpeech);

  let desired = p.heading;
  let targetSpeed = 0;
  if (!stopped) {
    if (S.motion === 'circle' && !p.gotoClick) {
      const r = S.radius;
      const ang = Math.atan2(p.y, p.x) + p.circleDir * 0.5;
      p.target = { x: r * Math.cos(ang), y: r * Math.sin(ang) };
    } else if (!p.target) {
      p.target = pickWanderTarget();
    }
    const circling = S.motion === 'circle' && !p.gotoClick;
    const d = Math.hypot(p.target.x - p.x, p.target.y - p.y);
    if (d < 0.15 && !circling) {
      // 着いた
      p.target = null;
      if (p.gotoClick) {
        p.gotoClick = false;
        p.idleUntil = now + 1500;
      } else {
        p.idleUntil = now + rnd(500, 2500);
      }
      stopped = true;
    } else {
      // まっすぐ行くと聞き手のすぐそばを通るなら、横の点を経由して回り込む
      const goal = circling ? p.target : detour(p, p.target);
      const gx = goal.x - p.x, gy = goal.y - p.y;
      const gd = Math.max(1e-6, Math.hypot(gx, gy));
      let vx = gx / gd, vy = gy / gd;
      // それでも近づきすぎたら押し返す
      const rl = Math.hypot(p.x, p.y);
      if (rl < 0.9) {
        const k = (0.9 - rl) / 0.3;
        vx += (p.x / rl) * k;
        vy += (p.y / rl) * k;
      }
      desired = Math.atan2(vy, vx);
      const err = wrap(desired - p.heading);
      targetSpeed = S.speed * clamp(Math.cos(err), 0.3, 1) * (circling ? 1 : clamp(d / 0.7, 0.35, 1));
    }
  }

  // 向きと速さをなめらかに
  const err = wrap(desired - p.heading);
  const maxTurn = 3.2 * dt;
  p.heading = wrap(p.heading + clamp(err, -maxTurn, maxTurn));
  const acc = targetSpeed > p.v ? 2.0 : 3.0;
  p.v += clamp(targetSpeed - p.v, -acc * dt, acc * dt);
  if (p.v < 0.02 && targetSpeed === 0) p.v = 0;

  const b = bounds();
  const nx = clamp(p.x + Math.cos(p.heading) * p.v * dt, b.x0, b.x1);
  const ny = clamp(p.y + Math.sin(p.heading) * p.v * dt, b.y0, b.y1);
  const moved = Math.hypot(nx - p.x, ny - p.y);
  p.x = nx;
  p.y = ny;
  if (S.motion === 'wander' && moved < p.v * dt * 0.3 && p.v > 0.3) p.target = null; // 壁につかえたら目的地を変える

  // 足音: 歩幅ぶん進むごとに 1 歩。止まるときは足をそろえる 1 歩
  const stepLen = clamp(0.35 + 0.3 * p.v, 0.45, 0.8);
  p.distSinceStep += moved;
  if (p.distSinceStep >= stepLen) playStep();
  else if (p.v === 0 && p.distSinceStep > 0.2) playStep();

  // 顔の向き: 話している間はこちらを向く
  const toMe = Math.atan2(-p.y, -p.x);
  const faceTarget = S.faceMe && (speaking || speech.busy) ? toMe : p.heading;
  const fe = wrap(faceTarget - p.face);
  p.face = wrap(p.face + clamp(fe, -4 * dt, 4 * dt));
}

// 口の位置と指向性（後ろを向くと高い音が落ちる）
function updateVoice() {
  if (!audio) return;
  const p = person;
  const mx = p.x + Math.cos(p.face) * 0.1;
  const my = p.y + Math.sin(p.face) * 0.1;
  const mz = MOUTH_H - EAR_H;
  placeSource(0, mx, my, mz);
  const toMe = Math.atan2(-my, -mx);
  const off = Math.abs(wrap(toMe - p.face)); // 0 = こちら向き、π = 背中
  const back = (1 - Math.cos(off)) / 2;
  const t = audio.ctx.currentTime;
  audio.shelf.gain.setTargetAtTime(-14 * back, t, 0.05);
  audio.inputs[0].gain.setTargetAtTime(dbToGain(-4 * back), t, 0.05);
}

// ---- 話す ----
async function speakNow(text) {
  if (!audio) return;
  speech.busy = true;
  try {
    const t0 = performance.now();
    const buf = await synthesize(audio.ctx, text);
    const src = audio.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(audio.voiceIn);
    const start = audio.ctx.currentTime + 0.03;
    src.start(start);
    const now = performance.now();
    speech.playing = { text, until: now + buf.duration * 1000 + 30, started: now, synthMs: now - t0 };
    vis.voiceRings.push({ t: now });
    src.onended = () => {
      speech.playing = null;
      speech.nextAt = performance.now() + S.interval * 1000 * rnd(0.7, 1.3);
    };
  } catch (err) {
    console.error(err);
    setTts(`合成できませんでした: ${err.message || err}`);
    speech.nextAt = performance.now() + 5000;
  } finally {
    speech.busy = false;
  }
}

function autoTalk(now) {
  if (!ttsReady || speech.busy || speech.playing) return;
  if (speech.queue.length) {
    speakNow(speech.queue.shift());
    return;
  }
  if (S.talk === 'off' || now < speech.nextAt) return;
  // おしゃべりは歩きながらなので、話し始めるころの位置を見込む（いる場所を言うときは立ち止まる）
  const p = person;
  const ahead = S.talk === 'position' ? p.v * p.v / 6 : p.v * 0.6;
  const px = p.x + Math.cos(p.heading) * ahead;
  const py = p.y + Math.sin(p.heading) * ahead;
  const { az, r } = relToHead(px, py);
  const text = S.talk === 'position' ? positionLine(az / DEG, r) : chatLine(az / DEG, r, speech.last);
  speech.last = text;
  speakNow(text);
}

let ttsReady = false;
function startTts() {
  $('ttsProgress').hidden = false;
  setTts('つくよみちゃんの声を準備中…（初回はモデル約 38 MB と辞書約 60 MB を読み込みます）');
  const t0 = performance.now();
  initTts(({ stage, progress, message }) => {
    $('ttsBar').style.width = `${Math.round((progress || 0) * 100)}%`;
    setTts(`声を準備中: ${message || stage} ${Math.round((progress || 0) * 100)}%`);
  })
    .then(() => {
      ttsReady = true;
      $('ttsBar').style.width = '100%';
      setTts(`声の準備ができました（${((performance.now() - t0) / 1000).toFixed(1)} 秒）`);
      setTimeout(() => ($('ttsProgress').hidden = true), 2500);
      speech.nextAt = performance.now() + 800;
    })
    .catch((err) => {
      console.error(err);
      setTts(`声を準備できませんでした: ${err.message || err}（足音だけで動きます）`);
    });
}

// ---- 描画 ----
const canvas = $('view');
const g2 = canvas.getContext('2d');
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let view = null;

function layout() {
  const r = env().room;
  const W = canvas.width, H = canvas.height, pad = 26;
  const scale = Math.min((W - 2 * pad) / r.D, (H - 2 * pad) / r.W);
  // 画面の上 = 前（+x）、画面の左 = 左（+y）。部屋の中心を画面の中心に
  view = {
    scale,
    r,
    cx: W / 2 + (r.D / 2 - r.ly) * scale,
    cy: H / 2 + (r.W / 2 - r.lx) * scale,
  };
}
const toScreen = (x, y) => [view.cx - y * view.scale, view.cy - x * view.scale];
const fromScreen = (sx, sy) => ({ x: (view.cy - sy) / view.scale, y: (view.cx - sx) / view.scale });

function draw(now) {
  layout();
  const { scale, r } = view;
  const W = canvas.width, H = canvas.height;
  g2.clearRect(0, 0, W, H);
  const indoor = env() === ENV.indoor;
  // 床
  const [fx0, fy0] = toScreen(r.W - r.lx, r.D - r.ly);
  g2.fillStyle = css(indoor ? '--floor-in' : '--floor-out');
  g2.fillRect(fx0, fy0, r.D * scale, r.W * scale);
  // 1 m のグリッド
  g2.strokeStyle = css('--grid');
  g2.lineWidth = 1;
  g2.beginPath();
  for (let x = Math.ceil(-r.lx); x <= r.W - r.lx; x++) {
    const [a, b] = toScreen(x, r.D - r.ly), [c, d] = toScreen(x, -r.ly);
    g2.moveTo(a, b); g2.lineTo(c, d);
  }
  for (let y = Math.ceil(-r.ly); y <= r.D - r.ly + 1e-9; y++) {
    const [a, b] = toScreen(r.W - r.lx, y), [c, d] = toScreen(-r.lx, y);
    g2.moveTo(a, b); g2.lineTo(c, d);
  }
  g2.stroke();
  if (indoor) {
    g2.strokeStyle = css('--wall');
    g2.lineWidth = 4;
    g2.strokeRect(fx0, fy0, r.D * scale, r.W * scale);
  }
  // 距離の円（1, 2, 3 m）
  const [hx, hy] = toScreen(0, 0);
  g2.strokeStyle = css('--grid');
  g2.setLineDash([3, 4]);
  g2.fillStyle = css('--muted');
  g2.font = '10px system-ui';
  for (const m of indoor ? [1, 2, 3] : [1, 2, 3, 4, 5, 6]) {
    g2.beginPath();
    g2.arc(hx, hy, m * scale, 0, 2 * Math.PI);
    g2.stroke();
    g2.fillText(`${m} m`, hx + 3, hy - m * scale + 11);
  }
  g2.setLineDash([]);

  // 足あと
  const stepCol = css('--step');
  for (const f of vis.footprints) {
    const age = (now - f.t) / 7000;
    if (age > 1) continue;
    const [sx, sy] = toScreen(f.x, f.y);
    g2.save();
    g2.translate(sx, sy);
    g2.rotate(-f.h - Math.PI / 2 + Math.PI); // 画面上の進行方向
    g2.globalAlpha = 0.7 * (1 - age);
    g2.fillStyle = stepCol;
    g2.beginPath();
    g2.ellipse(0, 0, 0.045 * scale, 0.11 * scale, 0, 0, 2 * Math.PI);
    g2.fill();
    g2.restore();
  }
  // 足音の波紋
  vis.ripples = vis.ripples.filter((rp) => now - rp.t < 700);
  for (const rp of vis.ripples) {
    const a = (now - rp.t) / 700;
    const [sx, sy] = toScreen(rp.x, rp.y);
    g2.strokeStyle = stepCol;
    g2.globalAlpha = 0.6 * (1 - a);
    g2.lineWidth = 2;
    g2.beginPath();
    g2.arc(sx, sy, (0.1 + a * 0.6) * scale, 0, 2 * Math.PI);
    g2.stroke();
  }
  g2.globalAlpha = 1;

  // 目的地
  if (person.target && (S.motion !== 'circle' || person.gotoClick)) {
    const t = person.target;
    {
      const [sx, sy] = toScreen(t.x, t.y);
      g2.strokeStyle = css('--person');
      g2.globalAlpha = 0.5;
      g2.lineWidth = 1.5;
      g2.beginPath();
      g2.moveTo(sx - 6, sy - 6); g2.lineTo(sx + 6, sy + 6);
      g2.moveTo(sx + 6, sy - 6); g2.lineTo(sx - 6, sy + 6);
      g2.stroke();
      g2.globalAlpha = 1;
    }
  }

  // 聞き手（頭）
  drawHead(hx, hy, scale);

  // 歩いている人
  const p = person;
  const [px, py] = toScreen(p.x, p.y);
  const speaking = speech.playing && now < speech.playing.until;
  const voiceCol = css('--voice');
  if (speaking) {
    // 声の波（顔の向きへ強く）
    const lvl = clamp((vis.levels[0] || 0) * 4, 0, 1);
    for (let k = 0; k < 3; k++) {
      const ph = ((now / 600 + k / 3) % 1);
      g2.strokeStyle = voiceCol;
      g2.globalAlpha = (1 - ph) * (0.25 + 0.6 * lvl);
      g2.lineWidth = 2;
      g2.beginPath();
      const a0 = -p.face - Math.PI / 2;
      g2.arc(px, py, (0.25 + ph * 0.9) * scale, a0 - 0.9, a0 + 0.9);
      g2.stroke();
    }
    g2.globalAlpha = 1;
  }
  g2.save();
  g2.translate(px, py);
  // 体（進行方向）
  g2.rotate(-p.heading - Math.PI / 2);
  g2.fillStyle = css('--person');
  g2.beginPath();
  g2.ellipse(0, 0, 0.22 * scale, 0.12 * scale, 0, 0, 2 * Math.PI);
  g2.fill();
  g2.restore();
  // 頭と顔の向き
  g2.save();
  g2.translate(px, py);
  g2.rotate(-p.face - Math.PI / 2);
  g2.fillStyle = css('--panel');
  g2.strokeStyle = css('--person');
  g2.lineWidth = 2;
  g2.beginPath();
  g2.arc(0, 0, 0.1 * scale, 0, 2 * Math.PI);
  g2.fill();
  g2.stroke();
  g2.fillStyle = css('--person');
  g2.beginPath();
  g2.moveTo(-0.05 * scale, -0.08 * scale);
  g2.lineTo(0.05 * scale, -0.08 * scale);
  g2.lineTo(0, -0.17 * scale);
  g2.fill();
  g2.restore();

  // 吹き出し
  if (speaking) {
    const text = speech.playing.text;
    g2.font = '13px system-ui, "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = Math.min(g2.measureText(text).width, W - 20);
    let bx = clamp(px - tw / 2 - 8, 6, W - tw - 22);
    let by = py - 0.45 * scale - 30;
    if (by < 6) by = py + 0.4 * scale;
    g2.fillStyle = css('--panel');
    g2.strokeStyle = voiceCol;
    g2.lineWidth = 1.5;
    roundRect(bx, by, tw + 16, 26, 8);
    g2.fill();
    g2.stroke();
    g2.fillStyle = css('--fg');
    g2.fillText(text, bx + 8, by + 17, W - 36);
  } else if (speech.busy) {
    g2.fillStyle = css('--muted');
    g2.font = '12px system-ui';
    g2.fillText('…', px + 0.25 * scale, py - 0.25 * scale);
  }
}

function drawHead(x, y, scale) {
  const rr = 0.13 * scale;
  g2.save();
  g2.translate(x, y);
  g2.rotate(-S.head.yaw);
  g2.fillStyle = css('--panel');
  g2.strokeStyle = css('--head');
  g2.lineWidth = 2;
  g2.beginPath();
  g2.arc(0, 0, rr, 0, 2 * Math.PI);
  g2.fill();
  g2.stroke();
  // 鼻（前）と耳
  g2.fillStyle = css('--head');
  g2.beginPath();
  g2.moveTo(-rr * 0.35, -rr * 0.9);
  g2.lineTo(rr * 0.35, -rr * 0.9);
  g2.lineTo(0, -rr * 1.45);
  g2.fill();
  g2.fillRect(-rr - 4, -4, 4, 8);
  g2.fillRect(rr, -4, 4, 8);
  g2.restore();
  g2.fillStyle = css('--muted');
  g2.font = '11px system-ui';
  g2.fillText('あなた', x - 16, y + rr + 16);
}

function roundRect(x, y, w, h, r) {
  g2.beginPath();
  g2.moveTo(x + r, y);
  g2.arcTo(x + w, y, x + w, y + h, r);
  g2.arcTo(x + w, y + h, x, y + h, r);
  g2.arcTo(x, y + h, x, y, r);
  g2.arcTo(x, y, x + w, y, r);
  g2.closePath();
}

function updateReadout() {
  const p = person;
  const { az, r } = relToHead(p.x, p.y);
  const deg = Math.round(az / DEG);
  const facing = Math.abs(wrap(Math.atan2(-p.y, -p.x) - p.face)) < 0.6 ? '・こちらを向いている' : Math.abs(wrap(Math.atan2(-p.y, -p.x) - p.face)) > 2.3 ? '・背中を向けている' : '';
  $('readout').textContent = `${directionWord(deg)}（${deg > 0 ? '左' : deg < 0 ? '右' : ''}${Math.abs(deg)}°）・${r.toFixed(1)} m${p.v > 0.05 ? `・歩いている ${p.v.toFixed(1)} m/s` : '・止まっている'}${facing}`;
  if (audio && audio.stats) {
    $('engineStats').textContent = `空間化の負荷 ${(audio.stats.load * 100).toFixed(0)}%（音声処理の時間に対する割合）`;
  }
}

// ---- ループ ----
let lastT = performance.now();
let readoutAt = 0;
function tick() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (S.running) {
    updatePerson(dt, now);
    updateVoice();
    autoTalk(now);
  }
  if (now > readoutAt) {
    updateReadout();
    readoutAt = now + 150;
  }
}
// 描画が止まる（タブが裏にある）ときも歩き続けられるよう、動きはタイマーで進める
setInterval(tick, 16);
function frame() {
  draw(performance.now());
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- UI ----
function setStatus(t) {
  $('status').textContent = t;
}
function setTts(t) {
  $('ttsMsg').textContent = t;
}

function bindSeg(id, key, onChange) {
  const el = $(id);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S[key] = b.dataset.v;
    for (const x of el.querySelectorAll('button')) x.classList.toggle('on', x === b);
    onChange && onChange(S[key]);
    save();
  });
}

function bindRange(id, key, fmt, onChange) {
  const el = $(id);
  const out = $(`${id}Out`);
  const show = () => (out.textContent = fmt(S[key]));
  el.value = S[key];
  show();
  el.addEventListener('input', () => {
    S[key] = Number(el.value);
    show();
    onChange && onChange();
    save();
  });
}

function setSegOn(id, v) {
  for (const b of $(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === v);
}

const SAVE_KEY = 'binaural-lab-walker';
const SAVED = ['surface', 'footSource', 'motion', 'speed', 'radius', 'talk', 'interval', 'faceMe', 'stopToTalk', 'voiceDb', 'stepDb', 'spatial', 'frontFix'];
function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(Object.fromEntries(SAVED.map((k) => [k, S[k]]))));
  } catch {}
}
function load() {
  try {
    const v = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
    for (const k of SAVED) if (v[k] !== undefined) S[k] = v[k];
  } catch {}
}

function onSurface() {
  $('envNote').textContent = env().label;
  sendEnv();
  // 部屋の外にいたら中へ
  const b = bounds();
  person.x = clamp(person.x, b.x0, b.x1);
  person.y = clamp(person.y, b.y0, b.y1);
  person.target = null;
  person.gotoClick = false;
}

function initUi() {
  load();
  const seg = $('surface');
  for (const s of SURFACES) {
    const b = document.createElement('button');
    b.dataset.v = s.key;
    b.textContent = s.label;
    seg.appendChild(b);
  }
  setSegOn('surface', S.surface);
  setSegOn('motion', S.motion);
  setSegOn('talk', S.talk);
  document.body.classList.toggle('mode-circle', S.motion === 'circle');
  bindSeg('surface', 'surface', onSurface);
  bindSeg('motion', 'motion', (v) => {
    document.body.classList.toggle('mode-circle', v === 'circle');
    person.target = null;
    person.gotoClick = false;
    person.idleUntil = 0;
    person.circleDir = Math.random() < 0.5 ? 1 : -1;
  });
  bindSeg('talk', 'talk', () => (speech.nextAt = performance.now() + 500));
  bindRange('speed', 'speed', (v) => `${v.toFixed(2)} m/s`);
  bindRange('radius', 'radius', (v) => `${v.toFixed(1)} m`);
  bindRange('interval', 'interval', (v) => `${v} 秒`);
  bindRange('voiceDb', 'voiceDb', (v) => `${v > 0 ? '+' : ''}${v} dB`, applyLevels);
  bindRange('stepDb', 'stepDb', (v) => `${v > 0 ? '+' : ''}${v} dB`, applyLevels);
  const onFrontFix = () => {
    sendHrtf();
    sendEnv();
  };
  for (const [id, key, fn] of [['faceMe', 'faceMe'], ['stopToTalk', 'stopToTalk'], ['spatial', 'spatial', applyMix], ['frontFix', 'frontFix', onFrontFix]]) {
    $(id).checked = S[key];
    $(id).addEventListener('change', () => {
      S[key] = $(id).checked;
      fn && fn();
      save();
    });
  }
  for (const el of document.querySelectorAll('input[name=footSrc]')) {
    el.addEventListener('change', () => {
      S.footSource = el.value;
      save();
    });
  }
  onSurface();

  // イヤホン EQ（選択はトップページ・808 と共有）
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
    if (S.headSource === 'tracking') return;
    S.head = { yaw: Number(yaw.value) * DEG, pitch: 0, roll: 0 };
    showYaw();
    sendHead();
  });
  let tracker = null;
  let guide = null;
  $('btnTrack').addEventListener('click', async () => {
    if (tracker) {
      tracker.stop();
      tracker = null;
      setCamPreview($('cam'), false);
      if (guide) guide.hide();
      S.headSource = 'manual';
      S.head = { yaw: Number(yaw.value) * DEG, pitch: 0, roll: 0 };
      sendHead();
      showYaw();
      $('btnTrack').textContent = '📷 カメラで頭の向きを追う';
      $('btnCalib').disabled = true;
      yaw.disabled = false;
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
      S.headSource = 'tracking';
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
      S.headSource = 'manual';
      yaw.disabled = false;
      $('btnTrack').textContent = '📷 カメラで頭の向きを追う';
      $('trackStatus').textContent = `開始できませんでした: ${err.message || err}`;
    }
  });
  $('btnCalib').addEventListener('click', () => tracker && tracker.calibrate());

  // 床をクリック → そこへ歩く
  canvas.addEventListener('pointerdown', (e) => {
    const rc = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rc.left) / rc.width) * canvas.width;
    const sy = ((e.clientY - rc.top) / rc.height) * canvas.height;
    const p = fromScreen(sx, sy);
    const b = bounds();
    let x = clamp(p.x, b.x0, b.x1), y = clamp(p.y, b.y0, b.y1);
    const rl = Math.hypot(x, y);
    if (rl < 0.95) {
      // 頭の上は避けて、すぐ前に
      const k = 0.95 / Math.max(rl, 1e-3);
      x *= k; y *= k;
      if (rl < 1e-3) x = 0.95;
    }
    person.target = { x, y };
    person.gotoClick = true;
    person.idleUntil = 0;
  });

  // 言わせる
  const say = () => {
    const t = $('sayText').value.trim();
    if (!t) return;
    speech.queue.push(t);
    if (!ttsReady && S.running) setTts('声の準備ができたら話します');
  };
  $('btnSay').addEventListener('click', say);
  $('sayText').addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && say());

  $('btnStart').addEventListener('click', async () => {
    if (audio) {
      await audio.ctx.resume();
      S.running = true;
      $('btnStart').disabled = true;
      $('btnPause').disabled = false;
      setStatus('歩いています');
      return;
    }
    $('btnStart').disabled = true;
    setStatus('音声を準備中…');
    try {
      await startAudio();
      steps.recorded = await loadRecorded(audio.ctx, HERE);
      setupFootSource();
      S.running = true;
      $('btnPause').disabled = false;
      setStatus('歩いています');
      startTts();
    } catch (err) {
      console.error(err);
      setStatus(`開始できませんでした: ${err.message || err}`);
      $('btnStart').disabled = false;
    }
  });
  $('btnPause').addEventListener('click', async () => {
    S.running = false;
    person.v = 0;
    await audio.ctx.suspend();
    $('btnStart').disabled = false;
    $('btnStart').textContent = '▶ つづける';
    $('btnPause').disabled = true;
    setStatus('止めています');
  });
}

function setupFootSource() {
  const has = !!steps.recorded;
  $('footRec').disabled = !has;
  if (!has) S.footSource = 'synth';
  $('footRec').checked = S.footSource === 'recorded';
  $('footSyn').checked = S.footSource === 'synth';
  $('footCredit').textContent = has
    ? '足音: 効果音ラボの素材を 1 歩ずつ切り出したもの、および合成'
    : '足音: その場で合成（録音から切り出した足音はこの環境にありません）';
}

initUi();
$('footRec').checked = S.footSource === 'recorded';
$('footSyn').checked = S.footSource === 'synth';

// 動作確認用
window.__walker = { S, person, speech, vis, steps, get audio() { return audio; }, get ttsReady() { return ttsReady; } };
