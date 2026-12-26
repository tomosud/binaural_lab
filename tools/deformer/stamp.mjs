// キャッシュバスター: deformer のコードの中身から版 (?v=…) を計算し、読み込みの URL に付ける。
// GitHub Pages とブラウザが古いファイルを持っていても、更新後は必ず新しい組み合わせで動く。
//   node tools/deformer/stamp.mjs          版を付け直す（deformer/ を変えたら、コミットの前に実行）
//   node tools/deformer/stamp.mjs --check  付け忘れを調べるだけ（古ければ終了コード 1）
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
// 版を書き込むファイルと、変わったら版を変えたいファイル
const stamped = ['deformer/index.html', 'deformer/app.js', 'deformer/separator-worker.js', 'deformer/youtube.js'];
const others = ['deformer/style.css', 'deformer/tab-audio.js', 'deformer/engine.js', 'deformer/spectral.js', 'deformer/stem-player.js', 'deformer/effects.js', 'deformer/fx-processor.js', 'deformer/songs.js', 'deformer/waves.js', 'deformer/player.html',
  'js/hrtf-loader.js', 'js/front-cue.js', 'js/eq.js', 'worklet/multi-binaural-processor.js', '808/static/lab/safety-limiter.js'];
const read = f => readFileSync(new URL(f, root), 'utf8');
const strip = s => s.replace(/\?v=[0-9a-f]{10}(?=['"])/g, '');

const hash = createHash('sha256');
for (const f of [...stamped, ...others]) hash.update(f + '\0' + strip(read(f)).replace(/\r\n/g, '\n') + '\0');
const v = hash.digest('hex').slice(0, 10);

let stale = 0;
for (const f of stamped) {
  const now = read(f), next = strip(now)
    .replace(/(from '\.{1,2}\/[^'?]+\.js)(?=')/g, `$1?v=${v}`)
    .replace(/((?:href|src)="(?:style\.css|app\.js))(?=")/g, `$1?v=${v}`);
  if (next === now) continue;
  stale++; console.log(process.argv.includes('--check') ? '古い版:' : '更新:', f);
  if (!process.argv.includes('--check')) writeFileSync(new URL(f, root), next);
}
console.log(`版 ${v}`);
if (stale && process.argv.includes('--check')) process.exit(1);
