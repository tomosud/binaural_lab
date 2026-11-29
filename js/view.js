// 真上から見た図（上 = 前、左 = 左）。半径は平方根スケール（近距離を広く見せる）
export class TopView {
  constructor(canvas, { rMax = 8, onPick } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.rMax = rMax;
    this.onPick = onPick;
    this.dragging = false;
    const pick = (e) => {
      const rect = canvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
      const w = this.fromScreen(px, py);
      if (w && this.onPick) this.onPick(w);
    };
    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
      pick(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.dragging && !this.clickOnly) pick(e);
    });
    canvas.addEventListener('pointerup', () => {
      this.dragging = false;
    });
  }

  get R() {
    return Math.min(this.canvas.width, this.canvas.height) / 2 - 18;
  }

  // 世界座標 (x = 前, y = 左) → 画面
  toScreen(x, y) {
    const r = Math.hypot(x, y);
    const th = Math.atan2(y, x);
    const rp = this.R * Math.sqrt(Math.min(r, this.rMax) / this.rMax);
    return [this.canvas.width / 2 - rp * Math.sin(th), this.canvas.height / 2 - rp * Math.cos(th)];
  }

  fromScreen(sx, sy) {
    const dx = sx - this.canvas.width / 2;
    const dy = sy - this.canvas.height / 2;
    const rp = Math.hypot(dx, dy);
    if (rp > this.R + 10) return null;
    const th = Math.atan2(-dx, -dy);
    const r = this.rMax * Math.pow(Math.min(rp, this.R) / this.R, 2);
    return { azDeg: (th * 180) / Math.PI, dist: Math.max(0.1, r) };
  }

  draw(s) {
    const c = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const css = getComputedStyle(document.documentElement);
    const col = (n) => css.getPropertyValue(n).trim();
    c.clearRect(0, 0, W, H);

    // 部屋
    if (s.room) {
      const r = s.room;
      const x0 = -r.lx, x1 = r.W - r.lx, y0 = -r.ly, y1 = r.D - r.ly;
      c.strokeStyle = col('--room');
      c.lineWidth = 1.5;
      c.beginPath();
      const edge = (ax, ay, bx, by, first) => {
        for (let i = 0; i <= 40; i++) {
          const t = i / 40;
          const [px, py] = this.toScreen(ax + (bx - ax) * t, ay + (by - ay) * t);
          if (first && i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
      };
      edge(x0, y0, x1, y0, true);
      edge(x1, y0, x1, y1);
      edge(x1, y1, x0, y1);
      edge(x0, y1, x0, y0);
      c.stroke();
    }

    // 距離リング
    c.font = '11px system-ui, sans-serif';
    c.fillStyle = col('--muted');
    for (const r of [0.25, 0.5, 1, 2, 4, 8]) {
      if (r > this.rMax) continue;
      const rp = this.R * Math.sqrt(r / this.rMax);
      c.strokeStyle = col('--grid');
      c.lineWidth = r === 1 ? 1.5 : 1;
      c.beginPath();
      c.arc(W / 2, H / 2, rp, 0, Math.PI * 2);
      c.stroke();
      c.fillText(`${r} m`, W / 2 + 3, H / 2 - rp - 3);
    }
    // 方位線
    c.strokeStyle = col('--grid');
    for (let a = 0; a < 360; a += 45) {
      const th = (a * Math.PI) / 180;
      c.beginPath();
      c.moveTo(W / 2, H / 2);
      c.lineTo(W / 2 - this.R * Math.sin(th), H / 2 - this.R * Math.cos(th));
      c.stroke();
    }
    c.fillStyle = col('--muted');
    c.textAlign = 'center';
    c.fillText('前', W / 2, 12);
    c.fillText('後', W / 2, H - 3);
    c.textAlign = 'left';
    c.fillText('左', 3, H / 2 - 4);
    c.textAlign = 'right';
    c.fillText('右', W - 3, H / 2 - 4);
    c.textAlign = 'left';

    // 頭
    const hr = this.R * Math.sqrt(0.0875 / this.rMax);
    c.save();
    c.translate(W / 2, H / 2);
    c.rotate(-s.headYaw);
    c.fillStyle = col('--head');
    c.beginPath();
    c.arc(0, 0, hr, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(-hr * 0.35, -hr * 0.85);
    c.lineTo(0, -hr * 1.45);
    c.lineTo(hr * 0.35, -hr * 0.85);
    c.fill();
    c.fillRect(-hr * 1.15, -hr * 0.25, hr * 0.3, hr * 0.5);
    c.fillRect(hr * 0.85, -hr * 0.25, hr * 0.3, hr * 0.5);
    c.restore();

    // 音源
    if (s.source) {
      const [px, py] = this.toScreen(s.source.x, s.source.y);
      c.fillStyle = col('--accent');
      c.beginPath();
      c.arc(px, py, 8, 0, Math.PI * 2);
      c.fill();
      if (s.sourceLabel) {
        c.fillStyle = col('--fg');
        c.fillText(s.sourceLabel, px + 11, py + 4);
      }
    }
    // 回答
    if (s.response) {
      const [px, py] = this.toScreen(s.response.x, s.response.y);
      c.strokeStyle = col('--answer');
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(px - 8, py - 8);
      c.lineTo(px + 8, py + 8);
      c.moveTo(px + 8, py - 8);
      c.lineTo(px - 8, py + 8);
      c.stroke();
    }
  }
}
