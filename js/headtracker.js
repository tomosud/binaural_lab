// Webカメラ + MediaPipe FaceLandmarker による頭部追跡
// - 顔の変換行列から yaw / pitch / roll を求め、One Euro フィルタで平滑化
// - 遅延の計測: requestVideoFrameCallback の captureTime（撮像時刻）→ 推定完了 → レンダラー反映 → 出力
const MP_VERSION = '1.2.3';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

class OneEuro {
  constructor(minCutoff = 1.0, beta = 0.05, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.x = null;
    this.dx = 0;
    this.t = null;
  }
  alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(x, tMs) {
    if (this.x === null) {
      this.x = x;
      this.t = tMs;
      return x;
    }
    const dt = Math.max(1e-3, (tMs - this.t) / 1000);
    this.t = tMs;
    const dx = (x - this.x) / dt;
    this.dx = this.dx + this.alpha(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x = this.x + this.alpha(cutoff, dt) * (x - this.x);
    return this.x;
  }
}

export class HeadTracker {
  constructor({ video, onPose, onStatus }) {
    this.video = video;
    this.onPose = onPose;
    this.onStatus = onStatus || (() => {});
    this.running = false;
    this.offset = { yaw: 0, pitch: 0, roll: 0 };
    this.invertYaw = false;
    this.raw = { yaw: 0, pitch: 0, roll: 0 };
    this.filters = { yaw: new OneEuro(), pitch: new OneEuro(), roll: new OneEuro() };
    this.stats = { fps: 0, detectMs: [], captureToDetectMs: [] };
    this.lastFrameT = 0;
  }

  async start() {
    this.onStatus('MediaPipe を読み込み中…');
    const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
    this.landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFacialTransformationMatrixes: true,
      outputFaceBlendshapes: false,
    });
    this.onStatus('カメラを起動中…');
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, frameRate: { ideal: 60 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    const track = this.stream.getVideoTracks()[0];
    const st = track.getSettings();
    this.onStatus(`追跡中（${st.width}×${st.height}, ${Math.round(st.frameRate || 0)} fps 設定）`);
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.onStatus('停止');
  }

  calibrate() {
    this.offset = { ...this.raw };
  }

  loop() {
    if (!this.running) return;
    const v = this.video;
    if ('requestVideoFrameCallback' in v) {
      v.requestVideoFrameCallback((now, meta) => {
        this.process(meta.captureTime ?? null, meta.mediaTime);
        this.loop();
      });
    } else {
      requestAnimationFrame(() => {
        this.process(null, v.currentTime);
        this.loop();
      });
    }
  }

  process(captureTime, mediaTime) {
    if (!this.landmarker || this.video.readyState < 2) return;
    const t0 = performance.now();
    const res = this.landmarker.detectForVideo(this.video, t0);
    const t1 = performance.now();
    if (this.lastFrameT) {
      const inst = 1000 / (t1 - this.lastFrameT);
      this.stats.fps = this.stats.fps ? 0.9 * this.stats.fps + 0.1 * inst : inst;
    }
    this.lastFrameT = t1;
    pushLimited(this.stats.detectMs, t1 - t0);
    if (captureTime) pushLimited(this.stats.captureToDetectMs, t1 - captureTime);
    const mats = res.facialTransformationMatrixes;
    if (!mats || !mats.length) return;
    const m = mats[0].data; // 4x4 列優先
    // 顔の前方向（顔の z 軸）をカメラ座標で表す: 第 3 列
    const fx = m[8];
    const fy = m[9];
    const fz = m[10];
    // 顔の上方向（y 軸）: 第 2 列
    const ux = m[4];
    const uy = m[5];
    // カメラ座標: x = 画像の右, y = 上, z = カメラ側。
    // 本人が左を向くと顔の前方向は画像の右（+x）へ傾く → yaw（左が正）= atan2(fx, fz)
    let yaw = Math.atan2(fx, fz);
    const pitch = Math.atan2(fy, Math.hypot(fx, fz));
    const roll = Math.atan2(-ux, uy);
    if (this.invertYaw) yaw = -yaw;
    this.raw = { yaw, pitch, roll };
    const out = {
      yaw: this.filters.yaw.filter(yaw - this.offset.yaw, t1),
      pitch: this.filters.pitch.filter(pitch - this.offset.pitch, t1),
      roll: this.filters.roll.filter(roll - this.offset.roll, t1),
    };
    this.onPose(out, { captureTime, detectDone: t1, mediaTime });
  }
}

function pushLimited(arr, v, n = 120) {
  arr.push(v);
  if (arr.length > n) arr.shift();
}

export function median(arr) {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
