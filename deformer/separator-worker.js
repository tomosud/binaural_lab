// 音を 4 秒の窓に切って順に分離し、確定した部分から送り返す。
// 録音済みのファイルでも、取り込み中のタブ音声でも、同じ流れで処理する。
import { DeFormerEngine, loadModel, requestDevice } from './engine.js?v=a98e2c0f5d';
import { stft, istft, SEGMENT, RATE, BINS, FRAMES } from './spectral.js?v=a98e2c0f5d';

const SLOTS = 12, BIN = 882;           // 波形表示の 1 本 = 20 ms
const PROBE = 4;                       // 楽器を絞っているとき、何窓ごとに全部を調べ直すか
// 上ほど高音質。overlap: 窓の重なり、keep: 計算する楽器の数
const LEVELS = [
  { name: '標準（12 楽器）', overlap: .25, keep: 12 },
  { name: '軽量（12 楽器）', overlap: .125, keep: 12 },
  { name: '高速（目立つ 8 楽器）', overlap: .125, keep: 8 },
  { name: '高速（目立つ 6 楽器）', overlap: .125, keep: 6 },
];
const HIGH = { name: '高音質（12 楽器・重なり 50%）', overlap: .5, keep: 12 };
// 楽器の数と計算量の関係（注意は 2 乗、ほかは比例）。12 楽器を 1 とする
const cost = k => .02 + .59 * k / 12 + .39 * (k / 12) ** 2;

let engine, loading, job = null, known = 0; // known: 前の曲で測った速さ。次の曲は最初から合った設定で始める
const post = (m, t) => self.postMessage(m, t);

async function prepare() {
  if (engine && !engine.lost) return engine;
  engine = null;
  loading ??= (async () => {
    const gpu = await requestDevice({ f32: new URLSearchParams(self.location.search).has('f32') });
    const { manifest, bytes } = await loadModel(new URL('model/', import.meta.url), (p, cached) => post({ type: 'model', p, cached }));
    post({ type: 'model', p: 1, compile: true });
    const e = new DeFormerEngine(gpu, manifest, bytes);
    if (e.maxSlots < 6) throw new Error('GPU のメモリが足りません。');
    await e.program([...Array(e.maxSlots).keys()]);
    post({ type: 'ready', gpu: [gpu.info.vendor, gpu.info.architecture].filter(Boolean).join(' '), half: gpu.half });
    return e;
  })().finally(() => { loading = null; });
  return engine = await loading;
}

class Job {
  constructor({ id, quality, live }) {
    Object.assign(this, { id, quality, live, ended: false, have: 0, parts: [], base: 0, wake: null });
    this.abort = new AbortController();
    this.energy = new Float32Array(SLOTS); this.speed = known; this.level = 0; this.count = 0;
  }
  push(left, right) {
    // 先頭の無音は捨てる（再生ボタンを押すまでの待ち時間）
    if (this.live && !this.have) {
      let i = 0; while (i < left.length && Math.abs(left[i]) < 1e-3 && Math.abs(right[i]) < 1e-3) i++;
      if (i === left.length) return;
      left = left.subarray(i); right = right.subarray(i);
    }
    this.parts.push([left, right]); this.have += left.length; this.wake?.();
  }
  end() { this.ended = true; this.wake?.(); }
  async waitFor(n) {
    while (this.have < n && !this.ended && !this.abort.signal.aborted) await new Promise(r => { this.wake = r; });
    if (this.abort.signal.aborted) throw new DOMException('中止', 'AbortError');
  }
  /** [start, start+SEGMENT) の音。前へは戻らないので、使い終わった分は捨てる */
  window(start) {
    const L = new Float32Array(SEGMENT), R = new Float32Array(SEGMENT);
    while (this.parts.length && this.base + this.parts[0][0].length <= start) this.base += this.parts.shift()[0].length;
    let at = this.base;
    for (const [l, r] of this.parts) {
      const a = Math.max(start, at), b = Math.min(start + SEGMENT, at + l.length);
      if (b > a) { L.set(l.subarray(a - at, b - at), a - start); R.set(r.subarray(a - at, b - at), a - start); }
      at += l.length; if (at >= start + SEGMENT) break;
    }
    return [L, R];
  }
  choose() {
    if (this.quality === 'high') return HIGH;
    if (this.quality === 'fast') return LEVELS[3];
    if (this.speed) {
      const fits = (l, margin) => {
        const mean = l.keep < SLOTS ? ((PROBE - 1) * cost(l.keep) + cost(SLOTS)) / PROBE : cost(SLOTS);
        return mean / this.speed * margin < SEGMENT / RATE * (1 - l.overlap);
      };
      // 余裕がなくなったら下げ、十分に余ったときだけ上げる
      while (this.level < LEVELS.length - 1 && !fits(LEVELS[this.level], 1.1)) this.level++;
      while (this.level > 0 && fits(LEVELS[this.level - 1], 1.35)) this.level--;
    }
    return LEVELS[this.level];
  }
  async run(e) {
    let emit = 0, tail = Array(SLOTS).fill(null), tailLen = 0, sinceProbe = PROBE;
    const all = [...Array(e.maxSlots).keys()];
    for (;;) {
      await this.waitFor(emit + SEGMENT);
      if (this.ended && emit >= this.have) break;
      const began = performance.now();
      const last = this.ended && emit + SEGMENT >= this.have;
      // 最後の窓は、曲の終わりにそろえて前の音も見せる
      const start = last ? Math.max(0, Math.min(emit, this.have - SEGMENT)) : emit, skip = emit - start;
      const [L, R] = this.window(start);
      const level = this.choose();
      let peak = 0; for (let i = 0; i < SEGMENT; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      let slots = all;
      if (level.keep < all.length && this.count && sinceProbe < PROBE - 1) {
        slots = all.slice().sort((a, b) => this.energy[b] - this.energy[a]).slice(0, level.keep).sort((a, b) => a - b);
        sinceProbe++;
      } else sinceProbe = 0;
      const waves = Array(SLOTS).fill(null);
      if (peak > 1e-4) {
        const out = await e.separate(stft(L, R), slots, { signal: this.abort.signal,
          onProgress: this.count ? null : p => post({ type: 'first', id: this.id, p }) });
        const n = BINS * FRAMES * 2;
        slots.forEach((k, s) => {
          const spec = out.subarray(s * n, (s + 1) * n);
          let q = 0; for (let i = 0; i < n; i++) q += spec[i] * spec[i];
          this.energy[k] = slots === all ? q : Math.max(q, this.energy[k] * .5);
          if (q > 1e-3) waves[k] = istft(spec); // ほぼ無音なら逆変換も省く
        });
      }
      const hop = last ? this.have - emit : Math.round(SEGMENT * (1 - level.overlap) / BIN) * BIN;
      const stems = [], peaks = [], rms = new Float32Array(SLOTS + 1), send = [];
      let mix = 0;
      for (let i = skip; i < skip + hop; i++) mix += ((L[i] + R[i]) / 2) ** 2;
      rms[SLOTS] = Math.sqrt(mix / hop);
      for (let k = 0; k < SLOTS; k++) {
        const w = waves[k], t = tail[k], nextTail = w ? w.slice(skip + hop) : null;
        if (!w && !t) { stems.push(null); peaks.push(null); tail[k] = null; continue; }
        const pcm = new Int16Array(hop), bars = new Uint8Array(Math.ceil(hop / BIN));
        let sum = 0, top = 0;
        for (let b = 0, i = 0; i < hop; b++) {
          let max = 0;
          for (const stop = Math.min(hop, i + BIN); i < stop; i++) {
            let v = w ? w[skip + i] : 0;
            if (i < tailLen) { const r = (i + .5) / tailLen; v = v * r + (t ? t[i] : 0) * (1 - r); }
            sum += v * v; const a = Math.abs(v); if (a > max) max = a;
            pcm[i] = Math.max(-32767, Math.min(32767, Math.round(v * 16384))); // ±2.0 まで入る
          }
          if (max > top) top = max;
          bars[b] = Math.min(255, Math.ceil(Math.sqrt(max) * 220)); // 小さい音も見えるよう平方根で持つ
        }
        rms[k] = Math.sqrt(sum / hop); tail[k] = nextTail;
        if (top < 1e-3) { stems.push(null); peaks.push(null); }
        else { stems.push(pcm); peaks.push(bars); send.push(pcm.buffer, bars.buffer); }
      }
      tailLen = SEGMENT - skip - hop;
      const took = (performance.now() - began) / 1000;
      if (peak > 1e-4 && this.count) { // 1 窓目は準備の時間を含むので速さに数えない
        const v = cost(slots.length) / took; known = this.speed = this.speed ? this.speed * .6 + v * .4 : v;
      }
      this.count++;
      post({ type: 'chunk', id: this.id, start: emit, length: hop, stems, peaks, rms, took, seconds: hop / RATE,
        level: level.name, slots: slots.length, have: this.have, last }, send);
      emit += hop;
      if (last) break;
    }
    post({ type: 'done', id: this.id, length: this.have });
  }
}

self.onmessage = async ({ data }) => {
  if (data.type === 'start') {
    job?.abort.abort(); job?.wake?.();
    const mine = job = new Job(data);
    try { await mine.run(await prepare()); }
    catch (e) { if (e.name !== 'AbortError') post({ type: 'error', id: mine.id, message: String(e.message || e) }); }
  } else if (data.type === 'load') prepare().catch(e => post({ type: 'error', message: String(e.message || e) }));
  else if (!job || data.id !== job.id) return;
  else if (data.type === 'audio') job.push(data.left, data.right);
  else if (data.type === 'end') job.end();
  else if (data.type === 'cancel') { job.abort.abort(); job.wake?.(); }
};
