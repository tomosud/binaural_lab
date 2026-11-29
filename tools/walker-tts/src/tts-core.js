// 日本語ローカルTTSコア（piper-plus + onnxruntime-web のラッパー）
// ブラウザ内（拡張の offscreen document / 通常ページ）で完結する。サーバー・APIキー不要。
// 音声モデル（つくよみちゃん）は初回に HuggingFace から取得され IndexedDB にキャッシュされる。
// このモデルで作った音声には「Piper Plus:つくよみちゃん」のクレジット表記が必要（モデル利用規約）。
import { PiperPlus } from "piper-plus";
import * as ort from "onnxruntime-web";

export class TtsEngine {
  /**
   * @param {object} options
   * @param {string} options.assetBase - dist/ を指す絶対URL（末尾スラッシュ）。
   *   ort/ と rust-wasm/ がこの下にある前提。
   * @param {(p: {stage: string, progress: number, message: string}) => void} [options.onProgress]
   * @param {string} [options.model] - 既定 "tsukuyomi"
   */
  constructor({ assetBase, onProgress, model = "tsukuyomi" }) {
    this.assetBase = assetBase;
    this.onProgress = onProgress;
    this.model = model;
    this.piper = null;
    this._queue = Promise.resolve(); // ONNXセッションを直列に使う
  }

  async init() {
    if (this.piper) return this;
    // ONNX Runtime の .wasm/.mjs をローカル配置から読む（CDNに行かせない）
    ort.env.wasm.wasmPaths = this.assetBase + "ort/";
    this.piper = await PiperPlus.initialize({
      model: this.model,
      ort,
      // 日本語G2P（jpreprocess + NAIST-JDIC入りWASM）もローカル配置から読む
      wasmG2pUrl: this.assetBase + "rust-wasm/piper_plus_wasm.js",
      onProgress: this.onProgress,
      // つくよみちゃんの利用条件の console 通知を出さない（拡張のエラー一覧に警告として
      // 溜まるため）。クレジット「Piper Plus:つくよみちゃん」はポップアップと README に表記済み
      showModelNotice: false,
    });
    return this;
  }

  /**
   * 日本語テキストを合成して WAV と長さを返す。呼び出しは内部で直列化される。
   * @param {string} text
   * @param {{lengthScale?: number}} [options] - lengthScale: 小さいほど速い（既定1.0）
   * @returns {Promise<{wav: ArrayBuffer, durationMs: number, sampleRate: number}>}
   */
  synthesize(text, { lengthScale = 1.0 } = {}) {
    const job = this._queue.then(async () => {
      const result = await this.piper.synthesize(text, { language: "ja", lengthScale });
      return {
        wav: result.toWav(),
        durationMs: Math.round(result.duration * 1000),
        sampleRate: result.sampleRate,
      };
    });
    // 失敗しても次の合成は続ける
    this._queue = job.then(() => {}, () => {});
    return job;
  }

  dispose() {
    this.piper?.dispose();
    this.piper = null;
  }
}
