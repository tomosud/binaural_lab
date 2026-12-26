// 12 本のステムを標本単位でそろえて鳴らす。届いた分から再生でき、足りなくなったら届くまで待つ。
const N = 12, BLOCK = 44100, FADE = 1 / 256;
const MAX_BLOCKS = 14000; // 1 秒 1 楽器 = 88 KB。約 1.2 GB を超えたら、聴き終えた古い方から捨てる
class StemPlayer extends AudioWorkletProcessor {
  constructor() {
    super(); this.clear();
    this.port.onmessage = ({ data: d }) => {
      if (d.type === 'clear') this.clear();
      else if (d.type === 'chunk') this.write(d);
      else if (d.type === 'total') this.total = d.total;
      else if (d.type === 'loop') this.loop = d.loop;
      else if (d.type === 'seek') { if (this.gain > 0) this.jump = d.pos; else this.pos = d.pos; this.starved = false; }
      else if (d.type === 'play') { this.playing = true; this.starved = false; }
      else if (d.type === 'pause') this.playing = false;
    };
  }
  clear() {
    this.data = Array.from({ length: N }, () => []); this.avail = 0; this.total = 0; this.count = 0; this.from = 0; this.pos = 0; this.jump = -1;
    this.gain = 0; this.playing = false; this.starved = false; this.loop = false; this.peak = new Float32Array(N); this.tick = 0;
  }
  write({ start, length, stems }) {
    stems.forEach((s, k) => {
      if (!s) return;
      for (let i = 0; i < length;) {
        const at = start + i, b = Math.floor(at / BLOCK), o = at - b * BLOCK, n = Math.min(BLOCK - o, length - i);
        if (!this.data[k][b]) { this.data[k][b] = new Int16Array(BLOCK); this.count++; }
        this.data[k][b].set(s.subarray(i, i + n), o); i += n;
      }
    });
    this.avail = Math.max(this.avail, start + length);
    while (this.count > MAX_BLOCKS && this.from + 10 < Math.floor(this.pos / BLOCK)) {
      for (const d of this.data) if (d[this.from]) { d[this.from] = undefined; this.count--; }
      this.from++;
    }
  }
  process(_, outputs) {
    const n = outputs[0][0].length;
    // 途切れたら 0.5 秒ぶん貯まるまで待つ
    if (this.starved && (this.total || this.avail - this.pos > 22050)) this.starved = false;
    for (let i = 0; i < n; i++) {
      const near = !this.total && this.pos + 256 >= this.avail;
      if (near && this.playing) this.starved = true;
      const on = this.playing && !this.starved && this.jump < 0;
      if (on) this.gain = Math.min(1, this.gain + FADE); else if (this.gain > 0) this.gain = Math.max(0, this.gain - FADE);
      if (this.gain === 0) { if (this.jump >= 0) { this.pos = this.jump; this.jump = -1; } continue; }
      if (this.pos >= this.avail) { this.gain = 0; continue; }
      const b = Math.floor(this.pos / BLOCK), o = this.pos - b * BLOCK, g = this.gain / 16384;
      for (let k = 0; k < N; k++) {
        const d = this.data[k][b]; if (!d) continue;
        const v = d[o] * g; outputs[k][0][i] = v; const a = v < 0 ? -v : v; if (a > this.peak[k]) this.peak[k] = a;
      }
      this.pos++;
      if (this.total && this.pos >= this.total) {
        this.pos = this.from * BLOCK; if (!this.loop) { this.playing = false; this.gain = 0; this.port.postMessage({ type: 'ended' }); }
      }
    }
    this.tick += n;
    if (this.tick >= 1470) {
      this.tick = 0;
      this.port.postMessage({ type: 'state', pos: this.jump >= 0 ? this.jump : this.pos, playing: this.playing, starved: this.starved, avail: this.avail, from: this.from * BLOCK, peak: this.peak });
      this.peak = new Float32Array(N);
    }
    return true;
  }
}
// タブ音声の取り込み。約 0.1 秒ごとに左右の波形を渡す
class TabCapture extends AudioWorkletProcessor {
  constructor() { super(); this.left = new Float32Array(4096); this.right = new Float32Array(4096); this.n = 0; this.live = true; this.port.onmessage = () => { this.live = false; }; }
  process([input]) {
    const l = input[0], r = input[1] || l;
    if (l) for (let i = 0; i < l.length; i++) {
      this.left[this.n] = l[i]; this.right[this.n] = r[i];
      if (++this.n === 4096) { this.port.postMessage([this.left, this.right], [this.left.buffer, this.right.buffer]); this.left = new Float32Array(4096); this.right = new Float32Array(4096); this.n = 0; }
    }
    return this.live;
  }
}
registerProcessor('stem-player', StemPlayer);
registerProcessor('tab-capture', TabCapture);
