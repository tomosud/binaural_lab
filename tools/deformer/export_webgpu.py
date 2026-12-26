#!/usr/bin/env python3
"""DeFormer-S の重みを、ブラウザの WebGPU エンジン (deformer/engine.js) 用に書き出す。

半精度 (f16) にして、行列は engine.js の計算単位 (入力 4 x 出力 64) の並びへ詰め替える。
GitHub の 1 ファイル 100 MB 制限に収まるよう分割し、manifest.json に各重みの位置を書く。

    python tools/deformer/export_webgpu.py deformer/models/deformer_s.pt
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import torch
from deformer import load_model
from deformer.model.sparse import band_padding, band_sizes, downsampled_size

ALIGN = 256          # WebGPU の minStorageBufferOffsetAlignment
SHARD = 24_000_000


class Packer:
    def __init__(self):
        self.chunks, self.tensors, self.size = [], {}, 0

    def add(self, name, array):
        data = np.asarray(array, dtype=np.float32)
        half = data.astype(np.float16)
        if not np.isfinite(half).all():
            raise ValueError(f'{name} does not fit in float16')
        raw = half.tobytes()
        self.tensors[name] = [self.size, len(raw)]
        raw += b'\0' * (-len(raw) % ALIGN)
        self.chunks.append(raw)
        self.size += len(raw)

    def matrix(self, name, weight, bias, *extra):
        """weight [kernel, out, in]。出力 64 個ごと、kernel、入力 4 個ごとの順に並べる。"""
        w = weight.detach().float().cpu().numpy()
        k, co, ci = w.shape
        assert ci % 4 == 0 and co % 4 == 0, (name, w.shape)
        tile = 64 if co % 64 == 0 else 4
        w = w.reshape(k, co // tile, tile, ci // 4, 4).transpose(1, 0, 3, 4, 2)
        self.add(name + '.w', w)
        self.add(name + '.b', np.concatenate([v.detach().float().cpu().numpy().ravel() for v in (bias, *extra)]))

    def linear(self, name, layer):
        self.matrix(name, layer.weight[None], layer.bias)

    def norm(self, name, layer):
        self.add(name, torch.cat([layer.weight, layer.bias]).detach().cpu().numpy())

    def attention(self, name, block):
        self.norm(f'{name}.norm', block.norm)
        self.linear(f'{name}.qkv', block.attn.qkv)
        self.linear(f'{name}.out', block.attn.out)
        self.add(f'{name}.qk', torch.cat([block.attn.q_norm.scale, block.attn.k_norm.scale]).detach().cpu().numpy())

    def mlp(self, name, block):
        self.norm(f'{name}.norm', block.norm)
        self.linear(f'{name}.up', block.mlp[0])
        self.linear(f'{name}.down', block.mlp[2])


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('checkpoint', type=Path)
    parser.add_argument('--output', type=Path, default=Path('deformer/model'))
    args = parser.parse_args()
    model = load_model(args.checkpoint, device='cpu')
    cfg, b, out = model.cfg, model.bottleneck, Packer()
    assert (cfg.sample_rate, cfg.segment_samples, cfg.nfft, cfg.hop_size, cfg.audio_channels) == (44100, 176400, 4096, 1024, 2)
    freq, frames = cfg.latent_shape()
    levels, n = [], cfg.nfft // 2 + 1
    for i, block in enumerate(model.encoder):
        sizes_in = band_sizes(n, cfg.band_ratios)
        sizes = [downsampled_size(m, s.stride, s.kernel) for m, s in zip(sizes_in, cfg.bands)]
        levels.append(dict(channels=cfg.dims[i + 1], freq=sum(sizes), freqIn=n, bands=[
            dict(sizeIn=a, size=c, stride=s.stride, kernel=s.kernel, pad=band_padding(a, s.stride, s.kernel)[0],
                 trim=abs(a - ((c - 1) * s.stride + s.kernel)) // 2, depth=cfg.band_depths[j],
                 hidden=int(cfg.dims[i + 1] / cfg.band_compress[j]))
            for j, (a, c, s) in enumerate(zip(sizes_in, sizes, cfg.bands))]))
        for j, (conv, mixer) in enumerate(zip(block.band_convs, block.band_mixers)):
            out.matrix(f'enc{i}.band{j}', conv.weight[:, :, :, 0].permute(2, 0, 1), conv.bias)
            for d, layer in enumerate(mixer.layers):
                name = f'enc{i}.band{j}.{d}'
                out.norm(f'{name}.norm', layer.norm_in)
                out.matrix(f'{name}.expand', layer.expand.weight.permute(2, 0, 1), layer.expand.bias)
                out.add(f'{name}.depth', torch.cat([layer.depthwise.weight[:, 0].T.reshape(-1), layer.depthwise.bias]).detach().numpy())
                out.norm(f'{name}.norm2', layer.norm_hidden)
                out.matrix(f'{name}.project', layer.project.weight.permute(2, 0, 1), layer.project.bias)
        out.matrix(f'enc{i}.merge', block.merge.weight.permute(2, 3, 0, 1).flatten(0, 1), block.merge.bias)
        n = sum(sizes)
    for k in range(model.n_slots):
        cut = slice(k * b.width, (k + 1) * b.width)
        out.matrix(f'expand{k}', b.expand.weight[None, cut], b.expand.bias[cut] + b.embed[k, 0, 0])
    for i, block in enumerate(b.blocks):
        out.attention(f'time{i}', block.time_attn)
        out.attention(f'freq{i}', block.freq_attn)
        out.mlp(f'mlp{i}', block.mlp)
    out.matrix('contract', b.contract.weight[None], b.contract.bias)
    for k in range(model.n_slots):
        scale, shift = b.affine_scale[k, 0, 0], b.affine_shift[k, 0, 0]
        out.add(f'film{k}', torch.cat([b.contract.bias * scale + shift, scale]).detach().numpy())
    for i, (fusion, up) in enumerate(zip(model.fusions, model.upsamplers)):
        out.attention(f'fusion{i}', fusion.attn)
        out.mlp(f'fusion{i}.mlp', fusion.mlp)
        half = fusion.proj.weight.shape[1] // 2
        out.matrix(f'fusion{i}.proj', torch.stack(fusion.proj.weight.split(half, dim=1)), fusion.proj.bias)
        for k, layer in enumerate(up.slots if hasattr(up, 'slots') else [up]):
            for j, conv in enumerate(layer.band_convs):
                out.matrix(f'up{i}.{k}.{j}', conv.weight[:, :, :, 0].permute(2, 1, 0), conv.bias)
    args.output.mkdir(parents=True, exist_ok=True)
    blob = b''.join(out.chunks)
    files = []
    for i, start in enumerate(range(0, len(blob), SHARD)):
        part = blob[start:start + SHARD]
        name = f'deformer-s-f16-{i}.bin'
        (args.output / name).write_bytes(part)
        files.append(dict(file=name, bytes=len(part), sha256=hashlib.sha256(part).hexdigest()))
    manifest = dict(version=1, slots=list(cfg.sources), bytes=len(blob), files=files, frames=frames, freq=freq,
                    width=b.width, blocks=len(b.blocks), levels=levels, tensors=out.tensors)
    (args.output / 'manifest.json').write_text(json.dumps(manifest, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(out.tensors)} tensors, {len(blob) / 2**20:.1f} MiB in {len(files)} files')


if __name__ == '__main__':
    main()
