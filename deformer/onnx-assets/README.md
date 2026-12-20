# DeFormer-S browser models

These 30 ONNX files are converted from the official DeFormer-S v1.0.0 checkpoint. They contain model weights only. The exporter `tools/deformer/export_browser.py` changes the inference interface and partitions the computation while preserving attention over all twelve streams. The browser loads the graphs as needed using `manifest.json`.

Original work: *DeFormer: Latent-Based Music Source Separation Beyond Four Stems*, Or Tal and Yossi Adi (Meta FAIR; Hebrew University of Jerusalem). Copyright Meta Platforms, Inc. and affiliates. [Original code](https://github.com/facebookresearch/DeFormer), [official checkpoint](https://huggingface.co/facebook/DeFormer), [paper](https://arxiv.org/abs/2612.27220).

Distributed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). See `LICENSE.txt`.
