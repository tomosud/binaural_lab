# DeFormer-S（WebGPU 用の重み）

公式 DeFormer-S v1.0.0 の重みを、[engine.js](../engine.js)（WebGPU）でそのまま読める並びに変換したものです。

- 変更点: 16 bit 浮動小数（f16）への変換、行列の並べ替え、4 ファイルへの分割。学習のやり直しはしていません
- 中身: `deformer-s-f16-0.bin`〜`3.bin`（計 87.8 MiB）と、位置・大きさ・SHA-256 を書いた `manifest.json`
- 作り方: `tools/deformer/export_webgpu.py`

Original work: *DeFormer: Latent-Based Music Source Separation Beyond Four Stems*, Or Tal and Yossi Adi (Meta FAIR; Hebrew University of Jerusalem). Copyright Meta Platforms, Inc. and affiliates. [Original code](https://github.com/facebookresearch/DeFormer), [official checkpoint](https://huggingface.co/facebook/DeFormer), [paper](https://arxiv.org/abs/2612.27220).

Distributed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)（非営利）. See `LICENSE.txt`.
