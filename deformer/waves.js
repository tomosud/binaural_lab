// 波形の表示。再生位置は止まったままで、波形のほうが右から左へ流れる。
// 1 本 = 20 ms。上の「曲全体」は、いちばん大きいパートの色で曲の流れを見せる。
export const RATE = 44100, BIN = 882;
const PER = RATE / BIN, HEAD = .3; // 再生位置を置く場所（左から 30%）
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function fit(canvas) {
  const ratio = devicePixelRatio || 1, w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
  if (!w || !h) return null;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const c = canvas.getContext('2d'); c.clearRect(0, 0, w, h); return { c, w, h, ratio };
}
const loudest = (bars, a, b) => { let top = 0; for (let i = Math.max(0, a), n = Math.min(b, bars.length); i < n; i++) if (bars[i] > top) top = bars[i]; return top; };

export class Waves {
  constructor({ tracks, overview, ruler, onSeek }) {
    Object.assign(this, { tracks, overview, ruler, onSeek, seconds: 10, drag: null, cache: document.createElement('canvas'), key: '' });
    for (const el of [ruler, ...tracks.map(t => t.canvas)]) this.grab(el);
    const jump = e => { if (this.total) onSeek(Math.max(0, Math.min(1, e.offsetX / overview.clientWidth)) * this.total); };
    overview.addEventListener('pointerdown', e => { overview.setPointerCapture(e.pointerId); this.hold = true; jump(e); });
    overview.addEventListener('pointermove', e => { if (this.hold) jump(e); });
    for (const n of ['pointerup', 'pointercancel']) overview.addEventListener(n, () => { this.hold = false; });
  }
  /** 画面の左端の時刻と、1 秒の幅 (px) */
  view(w) {
    const all = this.seconds === 0, span = all ? Math.max(this.total, 1) : this.seconds;
    return { from: all ? 0 : this.pos - span * HEAD, scale: w / span };
  }
  // つかんで左右に動かすと曲が動き、クリックするとその位置へ飛ぶ
  grab(el) {
    el.addEventListener('pointerdown', e => { if (!this.avail) return; el.setPointerCapture(e.pointerId); this.drag = { x: e.clientX, pos: this.pos, moved: false }; });
    el.addEventListener('pointermove', e => {
      const d = this.drag; if (!d || this.seconds === 0) return;
      const dx = e.clientX - d.x; if (Math.abs(dx) > 4) d.moved = true;
      if (d.moved) d.now = Math.max(0, Math.min(this.avail, d.pos - dx / el.clientWidth * this.seconds));
    });
    el.addEventListener('pointerup', e => {
      const d = this.drag; this.drag = null; if (!d) return;
      const { from, scale } = this.view(el.clientWidth); this.onSeek(d.moved ? d.now : from + e.offsetX / scale);
    });
    el.addEventListener('pointercancel', () => { this.drag = null; });
  }
  draw({ pos, avail, total, audible, force }) {
    const moved = this.drag?.moved; Object.assign(this, { pos: moved ? this.drag.now : pos, avail, total });
    const key = [this.pos.toFixed(3), avail, total, this.seconds, innerWidth].join(); if (key === this.key && !force) return; this.key = key;
    const full = Math.max(60, ...this.tracks.map(t => t.top));
    this.drawRuler(); for (const t of this.tracks) if (t.heard || t.canvas.clientWidth) this.drawTrack(t, full, audible(t));
    this.drawOverview(avail, total);
  }
  drawRuler() {
    const f = fit(this.ruler); if (!f) return; const { c, w, h, ratio } = f, { from, scale } = this.view(w);
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(s => s * scale > 46 * ratio) || 1200;
    c.font = `${10 * ratio}px system-ui,sans-serif`; c.fillStyle = '#c3b4ea';
    for (let s = Math.max(0, Math.ceil(from / step) * step); (s - from) * scale < w; s += step) { const x = (s - from) * scale; c.fillRect(x, h * .62, ratio, h * .38); c.fillText(clock(s), x + 4 * ratio, h * .8); }
    c.fillStyle = '#fff'; const x = (this.pos - from) * scale; c.beginPath(); c.moveTo(x - 5 * ratio, 0); c.lineTo(x + 5 * ratio, 0); c.lineTo(x, 7 * ratio); c.fill();
  }
  drawTrack(t, full, on) {
    const f = fit(t.canvas); if (!f) return; const { c, w, h, ratio } = f, { from, scale } = this.view(w), mid = h / 2;
    const head = (this.pos - from) * scale, px = scale / PER; // px: 1 本の幅
    const group = Math.max(1, Math.ceil(3 * ratio / px)), gw = group * px, end = this.avail * PER;
    // 小さいパートも形が見えるよう、少しだけ引き伸ばす
    const size = h * .47 / Math.max(t.top, full * .4);
    const beat = [1, 5, 10, 30, 60, 300].find(s => s * scale > 40 * ratio) || 600;
    c.fillStyle = '#33225f'; for (let s = Math.max(0, Math.ceil(from / beat) * beat); (s - from) * scale < w; s += beat) c.fillRect((s - from) * scale, 0, ratio, h);
    // 本の区切りを曲の時刻にそろえるので、流れても形がちらつかない
    for (let k = Math.max(0, Math.floor(from * PER / group)); ; k++) {
      const x = k * gw - from * scale; if (x > w || k * group >= end) break;
      const a = Math.max(ratio * .75, loudest(t.bars, k * group, (k + 1) * group) * size);
      c.fillStyle = on ? t.color : '#8d78c9'; c.globalAlpha = x + gw < head ? .5 : on ? 1 : .5;
      c.fillRect(x, mid - a, Math.max(ratio, gw - ratio), a * 2);
    }
    c.globalAlpha = 1; c.fillStyle = '#fff'; c.fillRect(head - ratio * .75, 0, ratio * 1.5, h);
  }
  drawOverview(avail, total) {
    const f = fit(this.overview); if (!f) return; const { c, w, h, ratio } = f, key = [w, h, avail, total].join();
    if (this.cacheKey !== key) { // 長い曲でも重くならないよう、分離が進んだときだけ描き直す
      this.cacheKey = key; Object.assign(this.cache, { width: w, height: h }); const d = this.cache.getContext('2d'), step = 3 * ratio, per = total * PER / w;
      for (let x = 0; total && x < avail / total * w; x += step) {
        let top = 0, color = ''; for (const t of this.tracks) { if (!t.heard) continue; const v = loudest(t.bars, Math.floor(x * per), Math.max(Math.floor(x * per) + 1, Math.floor((x + step) * per))); if (v > top) { top = v; color = t.color; } }
        const a = Math.max(ratio, top / 220 * h * .48); d.fillStyle = color || '#55409a'; d.fillRect(x, h / 2 - a, step - ratio, a * 2);
      }
    }
    if (this.cache.width) c.drawImage(this.cache, 0, 0);
    if (!total) return;
    const x = this.pos / total * w; c.fillStyle = '#20134099'; c.fillRect(0, 0, x, h);
    if (this.seconds && this.seconds < total) { const { from } = this.view(w); c.strokeStyle = '#ffffff88'; c.lineWidth = ratio; c.strokeRect(from / total * w, ratio / 2, Math.max(4 * ratio, this.seconds / total * w), h - ratio); }
    c.fillStyle = '#fff'; c.fillRect(x - ratio, 0, ratio * 2, h);
  }
}
