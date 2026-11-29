// 首振りの案内（頭部追跡を始めたときに出す）
//
// 正面・真後ろの音が頭の外に出るかどうかは、頭を動かしたときの音の変化で決まる部分が大きい。
// 頭部追跡ありで左右に大きく（±90° 程度まで）首を振ると、正面と真後ろの外在化が約 31〜38 ポイント上がり、
// 動きを止めたあとも続いた（Hendrickx et al. 2017, JASA）。無意識の 3° 程度の揺れでは効かなかった。
// そこで追跡を始めたら「左右に 30° 以上ずつ、ゆっくり首を振る」よう案内し、届いた角度を表示する。
//
// 使い方: const g = new TurnGuide(親要素); g.start(); 姿勢が来るたびに g.update(yawラジアン)（左が正）

const GOAL = 30; // 度

export class TurnGuide {
  constructor(parent) {
    const el = document.createElement('div');
    el.className = 'turn-guide';
    el.hidden = true;
    el.innerHTML = `
      <div class="tg-title">頭を左右にゆっくり振ってください</div>
      <div class="tg-text">正面の音は、頭を動かしたときの音の変化で「前」とわかります。左右それぞれ ${GOAL}° 以上、2〜3 回ゆっくり振ると、止めたあとも前に聞こえやすくなります。</div>
      <div class="tg-bars">
        <span class="tg-side">左</span><span class="tg-bar"><span class="tg-fill tg-l"></span></span><span class="tg-deg tg-dl">0°</span>
        <span class="tg-side">右</span><span class="tg-bar"><span class="tg-fill tg-r"></span></span><span class="tg-deg tg-dr">0°</span>
      </div>
      <button type="button" class="tg-close">閉じる</button>`;
    parent.appendChild(el);
    this.el = el;
    this.$ = (s) => el.querySelector(s);
    this.$('.tg-close').addEventListener('click', () => this.hide());
    this.reset();
  }

  reset() {
    this.maxL = 0;
    this.maxR = 0;
    this.swings = 0;
    this.lastSide = 0;
    this.done = false;
  }

  start() {
    this.reset();
    this.el.hidden = false;
    this.el.classList.remove('tg-done');
    this.$('.tg-title').textContent = '頭を左右にゆっくり振ってください';
    this.render();
  }

  hide() {
    this.el.hidden = true;
  }

  update(yaw) {
    if (this.el.hidden || this.done) return;
    const d = (yaw * 180) / Math.PI;
    if (d > this.maxL) this.maxL = d;
    if (-d > this.maxR) this.maxR = -d;
    // 片側 20° を超えるたびに 1 往復の半分と数える
    const side = d > 20 ? 1 : d < -20 ? -1 : 0;
    if (side && side !== this.lastSide) {
      this.swings++;
      this.lastSide = side;
    }
    if (this.maxL >= GOAL && this.maxR >= GOAL && this.swings >= 4) {
      this.done = true;
      this.el.classList.add('tg-done');
      this.$('.tg-title').textContent = 'OK。いまの感覚で正面の音を聴いてみてください';
      setTimeout(() => this.hide(), 6000);
    }
    this.render();
  }

  render() {
    const pct = (v) => `${Math.min(100, (Math.max(0, v) / GOAL) * 100)}%`;
    this.$('.tg-l').style.width = pct(this.maxL);
    this.$('.tg-r').style.width = pct(this.maxR);
    this.$('.tg-dl').textContent = `${Math.round(Math.max(0, this.maxL))}°`;
    this.$('.tg-dr').textContent = `${Math.round(Math.max(0, this.maxR))}°`;
  }
}

// 案内の見た目（ページの CSS 変数が無くても読めるように既定値つき）
export const TURN_GUIDE_CSS = `
.turn-guide { margin: 8px 0; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--line, #ccc);
  background: var(--panel, #fff); color: var(--fg, #222); font-size: 12px; }
.turn-guide .tg-title { font-weight: 600; font-size: 13px; margin-bottom: 4px; }
.turn-guide .tg-text { color: var(--muted, #666); margin-bottom: 6px; }
.turn-guide .tg-bars { display: grid; grid-template-columns: 1.5em 1fr 3em; gap: 4px 6px; align-items: center; }
.turn-guide .tg-bar { height: 8px; background: var(--line, #ddd); border-radius: 4px; overflow: hidden; }
.turn-guide .tg-fill { display: block; height: 100%; width: 0; background: #1971c2; transition: width 0.1s; }
.turn-guide .tg-deg { text-align: right; font-variant-numeric: tabular-nums; }
.turn-guide .tg-close { margin-top: 6px; font: inherit; }
.turn-guide.tg-done { border-color: #2f9e44; }
.turn-guide.tg-done .tg-fill { background: #2f9e44; }
`;

export function installTurnGuideCss() {
  if (document.getElementById('turn-guide-css')) return;
  const s = document.createElement('style');
  s.id = 'turn-guide-css';
  s.textContent = TURN_GUIDE_CSS;
  document.head.appendChild(s);
}
