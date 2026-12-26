// YouTube の再生。音は小さな再生ウィンドウ (player.html) が鳴らして取り込み、
// 映像は、この画面に埋め込んだ消音の同じ動画を、分離した音の位置に合わせて動かす。
import { tapStream } from './tab-audio.js?v=849b3b40b4';

/** 再生ウィンドウとのつなぎ役。一度許可すれば、曲を変えても使い続けられる */
export class PlayerLink {
  constructor({ version, onConnected, onAudio, onFailed, onClosed, onPhase }) {
    Object.assign(this, { version, onConnected, onAudio, onFailed, onClosed, win: null, live: false });
    window.stemsLink = { connected: s => this.connected(s), failed: code => onFailed(code), phase: name => onPhase(name) };
    window.addEventListener('pagehide', () => this.win?.close());
  }
  /** クリックの直後に呼ぶ（ブラウザがウィンドウを開くのを許すのは、そのときだけ）。true: もうつながっている、false: 開いた、null: 止められた */
  open(id) {
    if (this.live && !this.win.closed) return true;
    this.live = false; const q = new URLSearchParams(this.version); q.set('id', id);
    // Chrome の確認画面はウィンドウの中に出る。小さいと許可ボタンが隠れるので、大きく開き、許可の後で player.html が縮める
    // 元の画面の案内（左側）が隠れないよう、右に寄せて開く
    const width = Math.min(680, screen.availWidth), height = Math.min(760, screen.availHeight - 40), left = Math.round(Math.max(screenX, screenX + outerWidth - width - 24)), top = Math.round(screenY + 60);
    this.win = window.open(new URL(`player.html?${q}`, import.meta.url), 'spatial-stems-player', `popup,width=${width},height=${height},left=${left},top=${top}`);
    if (!this.win) return null;
    this.win.focus(); return false;
  }
  async connected(stream) { this.stream = stream; await this.onConnected(); }
  async attach(ctx) {
    this.live = true;
    this.stop = await tapStream(ctx, this.stream, (l, r) => this.onAudio(l, r, this.info()), () => { this.live = false; this.onClosed(); });
  }
  load(id) { this.win.stems.load(id); window.focus(); }
  /** 許可の前に閉じられたか */
  get gone() { return !this.live && !!this.win?.closed; }
  /** 再生ウィンドウを前に出す（クリックの直後に呼ぶ） */
  front() { try { this.win?.focus(); } catch { /* 閉じられた後 */ } }
  pause() { try { this.win?.stems?.pause(); } catch { /* 閉じられた後 */ } }
  info() { try { return this.win.stems.info(); } catch { return { ready: false, state: -1, time: 0, duration: 0, title: '' }; } }
}

let api; // YouTube の埋め込みプレーヤー（公式の iframe API）
const loadApi = () => api ??= new Promise((resolve, reject) => {
  window.onYouTubeIframeAPIReady = () => resolve(window.YT);
  document.head.append(Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api', onerror: () => reject(new Error('YouTube に接続できません。')) }));
});
/** 音に合わせて動く、消音の映像 */
export class Video {
  constructor(box) { Object.assign(this, { box, id: '', player: null, ready: false, lead: .25, at: 0, on: true }); }
  async show(id) {
    this.id = id; this.box.hidden = !id || !this.on; this.ready = false;
    if (!id || !this.on) { this.player?.pauseVideo?.(); return; }
    if (this.player?.cueVideoById) { this.player.cueVideoById(id); this.ready = true; return; }
    if (this.player) return;
    this.player = {}; const YT = await loadApi(), el = document.createElement('div'); this.box.append(el);
    this.player = new YT.Player(el, { videoId: this.id, playerVars: { mute: 1, rel: 0, playsinline: 1, controls: 0, disablekb: 1, fs: 0 }, events: { onReady: () => { this.player.mute(); if (this.player.getVideoData?.().video_id !== this.id) this.player.cueVideoById(this.id); this.ready = true; } } });
  }
  /** time: いま鳴っている音に当たる動画の時刻。ずれが大きいときだけ頭出しする */
  sync(time, playing) {
    if (!this.ready || !this.id || !this.on || time === null) return;
    const p = this.player, state = p.getPlayerState(), now = performance.now(), off = p.getCurrentTime() - time;
    this.box.classList.toggle('ad', playing && state === -1); // 広告の間だけ、「スキップ」を押せるようにする
    if (!playing) { if (state === 1) p.pauseVideo(); if (Math.abs(off) > .3 && now - this.at > 700 && state !== 5) { this.at = now; p.seekTo(time, true); } this.settle = false; return; }
    if (state === -1 && now - this.at < 1500) return; // 映像側の広告が終わるのを待つ
    if (state !== 1 && state !== 3) { p.seekTo(Math.max(0, time), true); p.playVideo(); this.at = now; this.settle = true; return; }
    if (state !== 1 || now - this.at < 1800) return;
    if (this.settle) { this.lead = Math.max(0, Math.min(1.5, this.lead - off)); this.settle = false; } // 頭出しにかかる時間を覚える
    if (Math.abs(off) > .2) { p.seekTo(time + this.lead, true); this.at = now; this.settle = true; }
  }
}
