// walker の日本語 TTS（piper-plus + つくよみちゃん）をブラウザ用にまとめる。
//   cd tools/walker-tts && npm ci && npm run build
// 出力: walker/vendor/tts/
//   tts.bundle.js  … TtsEngine（src/tts-core.js）を ESM 1 ファイルに
//   ort/           … ONNX Runtime の wasm とローダー（使う分だけ）
//   rust-wasm/     … 日本語 G2P（OpenJTalk 系、NAIST-JDIC 辞書入り。約 60 MB）
// 音声モデル（約 38 MB）は実行時に HuggingFace から取得し、ブラウザの IndexedDB にキャッシュされる。
// src/tts-core.js は youtube_lean_english/tts/src/tts-core.js と同じもの。
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, "..", "..", "walker", "vendor", "tts");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [join(root, "src/tts-core.js")],
  bundle: true,
  format: "esm",
  outfile: join(out, "tts.bundle.js"),
  minify: true,
  logLevel: "info",
});

const rustSrc = join(root, "node_modules/piper-plus/dist/rust-wasm");
mkdirSync(join(out, "rust-wasm"), { recursive: true });
for (const f of ["piper_plus_wasm.js", "piper_plus_wasm_bg.wasm"]) cpSync(join(rustSrc, f), join(out, "rust-wasm", f));

// WebGPU を使わない（wasm 実行のみ）ときに読まれるのは jsep 版のローダーと wasm
const ortSrc = join(root, "node_modules/onnxruntime-web/dist");
mkdirSync(join(out, "ort"), { recursive: true });
for (const f of (process.env.ORT_FILES || "ort-wasm-simd-threaded.jsep.mjs,ort-wasm-simd-threaded.jsep.wasm").split(",")) {
  cpSync(join(ortSrc, f), join(out, "ort", f));
}
console.log("build done ->", out);
