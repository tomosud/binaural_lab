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

## GitHub Pages で ONNX / WebGPU

[公開ページ](https://tomosud.github.io/binaural_lab/deformer/) を Chrome / Edge の WebGPU 対応環境で開きます。「音声ファイル」で音源を選び「分離する」を押すと、同じGitHub Pagesから30個のONNXグラフ（計約181 MiB）を自動取得して分離します。モデルの手動ダウンロードは不要です。公式デモ画面の「この曲をONNXで再分離」でも、4秒の公式ミックスを実際に解析できます。YouTubeは、公開ページの「YouTubeを開く」で別タブを再生し、「タブ音声を取得・分離」でChromeの音声共有を許可するとブラウザ内だけで処理できます。URLからの直接取得は上記のローカルサーバーを使用します。

ブラウザ版では、DeFormer-SのAttentionを独立した時間・周波数行とヘッド単位で分割し、デコーダーをステムごとに実行します。STFT、逆STFTと窓の重ね合わせもブラウザ内で行います。メモリ使用量を抑えますが、重い処理のためGPU性能に応じて時間がかかります。

[公開リリース](https://github.com/tomosud/binaural_lab/releases/tag/deformer-onnx-v1) の一括版 `deformer.onnx` を任意のモデルとして選択することも可能です。一括モデルの中間テンソルは非常に大きいため、通常は自動取得する分割版を使用してください。

自分で変換する場合は次を実行します。

```sh
# GitHub Pages向け分割版
python tools/deformer/export_browser.py deformer/models/deformer_s.pt
# 一括版
python tools/deformer/export_onnx.py deformer/models/deformer_s.pt
```

ONNXモデルは DeFormer の原著者 Or Tal, Yossi Adi (Meta FAIR / Hebrew University of Jerusalem) の公開モデルを変換した派生物です。オリジナルの実装・重みと同じ [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) で公開します。[コード](https://github.com/facebookresearch/DeFormer)・[重み](https://huggingface.co/facebook/DeFormer)・[論文](https://arxiv.org/abs/2612.27220)。公式デモ音源は原著者の公開ページから読み込んでいます。

YouTubeサンプルの楽曲は Scott Buckley (CC BY 4.0, [scottbuckley.com.au](https://www.scottbuckley.com.au/)) のもの、および Jonathan Coulton ([Creative Commons について](https://www.jonathancoulton.com/2008/11/18/joco-looks-back/)) のボーカル曲です。各URLは楽曲の公式YouTubeページを指します。
