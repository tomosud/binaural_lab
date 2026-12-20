# DeFormer / Spatial Stems

[Binaural Lab の DeFormer ページ](https://tomosud.github.io/binaural_lab/deformer/) で、公式サンプル45本の分離済みステムを立体音響で試聴できます。各音源をドラッグ、ホイールで高さを変更、ステージ／円周／ランダム配置、個別のミュート・ソロ・音量、シークとループに対応します。既存の SADIE II KU100 HRTF と multi-binaural-processor を使用します。

## YouTube・任意の音声を分離する

Python 3.12 と Git のある環境でリポジトリのルートから実行してください。任意の音源の分離には公式 DeFormer のウェイトを使用します。GPU搭載PCを推奨します。YouTube音声の取得には yt-dlp、デコードには FFmpeg（imageio-ffmpeg が同梱）を使用します。利用可能な音源のみ指定してください。

```sh
python -m venv .deformer-venv
# macOS / Linux
source .deformer-venv/bin/activate
# Windows PowerShell: .deformer-venv\Scripts\Activate.ps1
python -m pip install -r tools/deformer/requirements.txt
hf download facebook/DeFormer deformer_s.pt --local-dir deformer/models
python tools/deformer/server.py
```

Hugging Face のアクセス承認を求められた場合は公式の [モデルページ](https://huggingface.co/facebook/DeFormer) で承認し、`hf auth login` を実行してください。Windowsではコマンドプロンプトで `.deformer-venv\Scripts\activate.bat` を使用できます。

[http://127.0.0.1:8090/deformer/](http://127.0.0.1:8090/deformer/) を開き、YouTube URL または音声ファイルを指定します。4秒／15秒／30秒／60秒／全曲を選択できます。最初の分離は4秒で試すと待ち時間を抑えられます。MacBook Neo（A18 Pro、8GB）では4秒窓1回の分割推論に約180秒かかりました。YouTube URLの音声取得はローカルサーバーが必要です。Node.js があると最新の YouTube 取得方式も利用できます。

`--device auto` は CUDA、Apple MPS、CPU の順に選びます。必要に応じて `--device cpu` や `--device cuda` を指定できます。CPU/MPS はAttentionと各ステムのデコーダーを分割し、メモリ使用量を抑えます。入力は44.1kHzステレオ、モデルは4秒窓・50%重複で処理され、ステムの音量と位置を独立に操作できるモノラル音源へ変換します。

## ONNX / WebGPU (試験的)

[公開リリース](https://github.com/tomosud/binaural_lab/releases/tag/deformer-onnx-v1) から `deformer.onnx` を取得し、ページの「ブラウザ ONNX / WebGPU」で選択するか、ローカルで `deformer/models/deformer.onnx` に保存します。Chrome / Edge の WebGPU が必要です。音声ファイルからの分離はブラウザ内で行います。YouTube の音声取得は上記のローカルサーバーが必要です。

ONNXはDeFormer-Sの公式重みをスペクトログラム入力／出力へ変換したものです。入力 `[1,4,2049,174]`、出力 `[12,4,2049,174]`。周波数変換、複素数の処理、窓の重ね合わせはブラウザ側で行います。フルモデルの中間テンソルは大きく、メモリ8GBのMacBook Neoなどでは分離が失敗する可能性があります。ローカルサーバーの分割推論を使用してください。ブラウザでのONNX経路は実験的です。

自分で変換する場合は次を実行します。

```sh
python tools/deformer/export_onnx.py deformer/models/deformer_s.pt
```

ONNXモデルは DeFormer の原著者 Or Tal, Yossi Adi (Meta FAIR / Hebrew University of Jerusalem) の公開モデルを変換した派生物です。オリジナルの実装・重みと同じ [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) で公開します。[コード](https://github.com/facebookresearch/DeFormer)・[重み](https://huggingface.co/facebook/DeFormer)・[論文](https://arxiv.org/abs/2612.27220)。公式デモ音源は原著者の公開ページから読み込んでいます。

YouTubeサンプルの楽曲は Scott Buckley (CC BY 4.0, [scottbuckley.com.au](https://www.scottbuckley.com.au/)) のもの、および Jonathan Coulton ([Creative Commons について](https://www.jonathancoulton.com/2008/11/18/joco-looks-back/)) のボーカル曲です。各URLは楽曲の公式YouTubeページを指します。
