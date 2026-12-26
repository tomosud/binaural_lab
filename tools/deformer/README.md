# DeFormer / Spatial Stems

[公開ページ](https://tomosud.github.io/binaural_lab/deformer/) を Chrome / Edge で開くだけで使えます。音楽を 12 種類の楽器・声に分け、それぞれを好きな位置から立体音響で鳴らします。分離はすべてブラウザの中（WebGPU）で行い、ローカルサーバーも Python も要りません。音声はどこにも送信しません。

## 使い方

- **YouTube**: 「① YouTube を開く」で動画のタブを開き、「② タブの音を取り込む」でそのタブを選んで「タブの音声も共有する」をオンにします。YouTube 側で再生すると、分離した音が数秒遅れで鳴ります。元のタブの音は自動で消えます。GitHub Pages からは YouTube の音を URL で直接取れないため、この方法を使います（取り込みは動画の実時間どおりに進みます）
- **音声ファイル**: 先頭から順に分離し、できた分からすぐ再生します
- **公式デモ**: 原著者が公開している分離済みサンプル 45 例。同じ曲をこの PC で分離し直して聴き比べることもできます

楽器ごとに波形と、いま鳴っているかを示すランプが出ます。曲の最大音量より 25 dB 以上小さい楽器は「ほとんど鳴っていない」とみなし、一覧と音場から隠します（音は消しません。「鳴っていない楽器を隠す」を外すとグレーで表示）。

## 音質と速さ

「自動」は、実際に測った速さを見て、再生に間に合う範囲で最も良い設定を選びます。

| 設定 | 計算する楽器 | 窓の重なり |
|---|---|---|
| 高音質 | 12 | 50% |
| 標準（自動の上限） | 12 | 25% |
| 軽量 | 12 | 12.5% |
| 高速 | 目立つ 8 または 6（4 窓ごとに 12 全部を調べ直す） | 12.5% |

楽器を絞ると速くなりますが、残した楽器の音も公式の結果から離れます。

RTX 5090（Windows 11、Chrome）での実測:

- 音声ファイル: 291 秒の曲を「標準」で 199 秒（モデルの読み込みを含む。実時間の約 1.5 倍速）。押してから約 6 秒で再生が始まり、途切れなし。「高速」では平均で実時間の約 2.6 倍速
- YouTube のタブ取り込み: 約 7 秒遅れで、途切れなし
- 公式の PyTorch 版との一致（4 秒の窓、12 楽器）: 34〜49 dB

自動の「高速」でも再生に間に合わない GPU では、途切れずに最後まで鳴らせる分がたまってから再生を始めます。

## 仕組み

- `deformer/engine.js`: DeFormer-S 専用の WebGPU 計算。f16 が使えない GPU では f32 で計算
- `deformer/spectral.js`: STFT と逆 STFT
- `deformer/separator-worker.js`: 4 秒の窓に切って分離し、確定した部分から順に渡す
- `deformer/stem-player.js`: 12 本を標本単位でそろえて再生。タブ音声の取り込みもここ
- `deformer/model/`: 変換済みの重み（約 88 MiB）。初回に取得し、ブラウザに保存

URL に `?f32=1` を付けると f32 での計算を試せます。

## 更新するとき

`deformer/` のコードを変えたら、コミットの前に `node tools/deformer/stamp.mjs` を実行します。中身から計算した版（`?v=…`）を読み込みの URL に付け直し、ブラウザに残った古いファイルと新しいファイルが混ざるのを防ぎます（`--check` で付け忘れの確認）。モデルのファイルには、中身のハッシュが自動で付きます。

## 重みを変換し直す

```sh
python -m venv .deformer-venv
# Windows PowerShell: .deformer-venv\Scripts\Activate.ps1   macOS / Linux: source .deformer-venv/bin/activate
python -m pip install -r tools/deformer/requirements.txt
hf download facebook/DeFormer deformer_s.pt --local-dir deformer/models
python tools/deformer/export_webgpu.py deformer/models/deformer_s.pt
```

## ライセンスと出典

重みは DeFormer の原著者 Or Tal, Yossi Adi (Meta FAIR / Hebrew University of Jerusalem) の公開モデルを変換した派生物で、オリジナルと同じ [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)（非営利）です。[コード](https://github.com/facebookresearch/DeFormer)・[重み](https://huggingface.co/facebook/DeFormer)・[論文](https://arxiv.org/abs/2612.27220)。公式デモ音源は原著者の公開ページから読み込みます。

YouTube サンプルの楽曲は Scott Buckley (CC BY 4.0, [scottbuckley.com.au](https://www.scottbuckley.com.au/)) と Jonathan Coulton ([Creative Commons について](https://www.jonathancoulton.com/2008/11/18/joco-looks-back/)) の公式ページ、および HANA'S SONGBOOK のカバー曲のページを指します。
