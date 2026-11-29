// walker: つくよみちゃんの声（piper-plus。ブラウザ内で合成、サーバー・API キー不要）
// 合成エンジンは youtube_lean_english/tts と同じもの（tools/walker-tts でビルドして vendor/tts/ に置く）。
// 音声モデル（約 38 MB）は初回に HuggingFace から取得され、ブラウザに保存される。
// 生成した音声にはクレジット「Piper Plus:つくよみちゃん」の表記が必要（画面の下に表示）。

const ASSET_BASE = new URL('vendor/tts/', import.meta.url).href;

let enginePromise = null;
const cache = new Map(); // text -> AudioBuffer

export function initTts(onProgress) {
  if (!enginePromise) {
    enginePromise = (async () => {
      const { TtsEngine } = await import('./vendor/tts/tts.bundle.js');
      return new TtsEngine({ assetBase: ASSET_BASE, onProgress }).init();
    })();
    enginePromise.catch(() => {
      enginePromise = null; // 失敗したらもう一度試せるように
    });
  }
  return enginePromise;
}

export async function synthesize(ctx, text, { lengthScale = 1.0 } = {}) {
  const key = `${lengthScale}|${text}`;
  if (cache.has(key)) return cache.get(key);
  const engine = await initTts();
  const { wav } = await engine.synthesize(text, { lengthScale });
  const buf = await ctx.decodeAudioData(wav);
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  cache.set(key, buf);
  return buf;
}

// ---- セリフ ----

// 聞き手の頭の向きから見た方向（az: 左が正、度）を言葉に
export function directionWord(az) {
  const a = ((az % 360) + 540) % 360 - 180; // -180..180
  const abs = Math.abs(a);
  const side = a > 0 ? '左' : '右';
  if (abs < 22.5) return '正面';
  if (abs < 67.5) return `${side}ななめ前`;
  if (abs < 112.5) return `${side}`;
  if (abs < 157.5) return `${side}ななめうしろ`;
  return 'まうしろ';
}

export function distanceWord(r) {
  if (r < 1.0) return 'すぐそば';
  if (r < 1.5) return '1メートルくらい';
  if (r < 2.5) return '2メートルくらい';
  if (r < 3.5) return '3メートルくらい';
  if (r < 4.5) return '4メートルくらい';
  return `${Math.round(r)}メートルくらい`;
}

export function positionLine(az, r) {
  const dir = directionWord(az);
  const dist = distanceWord(r);
  const where = dir === '正面' ? 'あなたの正面' : dir === 'まうしろ' ? 'あなたのまうしろ' : `あなたの${dir}`;
  const forms = [
    `いま、${where}、${dist}のところにいます。`,
    `${where}です。${dist === 'すぐそば' ? 'すぐそばにいますよ。' : `${dist}離れています。`}`,
    `ここは、${where}。${dist}です。`,
  ];
  return forms[Math.floor(Math.random() * forms.length)];
}

const CHAT = [
  'ねえ、聞こえてる？',
  'ちょっと歩きながら話しますね。',
  '足音、ちゃんと聞こえますか？',
  'いい天気ですね。',
  'ここ、少し歩きにくいかも。',
  'こっちを向いてみてください。',
  'ちょっと遠くまで行ってみますね。',
  'もうすこし近くに行きます。',
  'わたし、つくよみちゃんです。よろしくね。',
  'ぐるっと回ってみましょうか。',
  'うしろから声がすると、ちょっとどきっとしますよね。',
  '目を閉じて聞くと、わかりやすいですよ。',
];

const CHAT_BY_DIR = {
  back: ['うしろから、ごめんなさい。', 'いま、うしろを通りますね。', 'うしろにいるの、わかりますか？'],
  near: ['すぐそばに来ました。', 'ちょっと近すぎましたね。'],
  far: ['ここまで声、届いてますか？', 'ちょっと離れちゃいました。'],
};

export function chatLine(az, r, last) {
  const a = Math.abs(((az % 360) + 540) % 360 - 180);
  let pool = CHAT;
  const roll = Math.random();
  if (a > 135 && roll < 0.5) pool = CHAT_BY_DIR.back;
  else if (r < 1.2 && roll < 0.5) pool = CHAT_BY_DIR.near;
  else if (r > 3.5 && roll < 0.5) pool = CHAT_BY_DIR.far;
  let t;
  for (let k = 0; k < 5; k++) {
    t = pool[Math.floor(Math.random() * pool.length)];
    if (t !== last) break;
  }
  return t;
}
