#!/usr/bin/env python3
"""Export independent stages of DeFormer-S for memory-limited WebGPU inference.

Attention is still joint across all twelve stems. Only independent rows and
attention heads are processed in smaller batches. Every ONNX graph is served
as a normal static asset, below GitHub's single-file size limit.
"""
import argparse
import hashlib
import json
from pathlib import Path

import torch
from torch import nn
from onnxscript import opset18 as op, values
from deformer import load_model, SLOT_NAMES
from deformer.model.sparse import band_sizes, downsampled_size
from export_onnx import export_model


EXPAND_TILE = 4
FUSION_TILE = 8


def grouped_attention(q, k, v, attn_mask=None, dropout_p: float=0., is_causal: bool=False,
                      scale: float | None=None, enable_gqa: bool=False):
    if attn_mask is not None or dropout_p or is_causal or scale is not None or enable_gqa:
        raise ValueError('Unexpected attention arguments')
    batch, heads, length, width = map(int, q.shape)
    domain = values.Opset('com.microsoft', 1)
    # Limit the score buffer even on WebGPU adapters without flash attention.
    head_tile = max(1, min(4, 64 * 2**20 // (batch * length * length * 4)))
    results = []
    for first in range(0, heads, head_tile):
        count = min(head_tile, heads-first)
        def pack(x):
            sliced = op.Slice(x, op.Constant(value_ints=[first]),
                              op.Constant(value_ints=[first+count]), op.Constant(value_ints=[1]))
            return op.Reshape(op.Transpose(sliced, perm=[0, 2, 1, 3]),
                              op.Constant(value_ints=[batch, length, count*width]))
        result = domain.MultiHeadAttention(pack(q), pack(k), pack(v), num_heads=count)
        results.append(op.Transpose(op.Reshape(result, op.Constant(value_ints=[batch, length, count, width])), perm=[0, 2, 1, 3]))
    return results[0] if len(results) == 1 else op.Concat(*results, axis=1)


class Encoder(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.encoder = model.encoder

    def forward(self, spec):
        skips = []
        x = spec
        for block in self.encoder:
            x, skip, _, _ = block(x)
            skips.append(skip)
        return (x.permute(0, 2, 3, 1).contiguous(), *skips)


class Expand(nn.Module):
    def __init__(self, bottleneck):
        super().__init__()
        self.proj = bottleneck.expand
        self.embed = bottleneck.embed
        self.slots = bottleneck.n_slots
        self.width = bottleneck.width

    def forward(self, rows):
        result = self.proj(rows).view(rows.shape[0], rows.shape[1], self.slots, self.width)
        return result.permute(0, 2, 1, 3) + self.embed[:, 0, 0][None, :, None]


class FrequencyBlock(nn.Module):
    def __init__(self, block):
        super().__init__()
        self.attention = block.freq_attn
        self.mlp = block.mlp

    def forward(self, rows):
        return self.mlp(self.attention(rows))


class Contract(nn.Module):
    def __init__(self, bottleneck):
        super().__init__()
        self.proj = bottleneck.contract
        self.scale = bottleneck.affine_scale
        self.shift = bottleneck.affine_shift

    def forward(self, rows, slot):
        scale = self.scale.index_select(0, slot)[0]
        shift = self.shift.index_select(0, slot)[0]
        return self.proj(rows) * scale + shift


class Upsampler(nn.Module):
    def __init__(self, layer, sizes, sizes_in):
        super().__init__()
        self.layer = layer
        self.sizes = sizes
        self.sizes_in = sizes_in

    def forward(self, x):
        return self.layer(x, self.sizes, self.sizes_in)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('checkpoint', type=Path)
    parser.add_argument('--output', type=Path, default=Path('deformer/onnx-assets'))
    args = parser.parse_args()
    torch.set_num_threads(2)
    model = load_model(args.checkpoint, device='cpu')
    cfg = model.cfg
    assert tuple(cfg.sources) == tuple(SLOT_NAMES)
    assert (cfg.sample_rate, cfg.segment_samples, cfg.nfft, cfg.hop_size, cfg.audio_channels) == (44100, 176400, 4096, 1024, 2)
    fr, frames = cfg.latent_shape()
    k, width, channels = model.n_slots, model.bottleneck.width, cfg.dims[-1]
    bins = cfg.nfft // 2 + 1
    args.output.mkdir(parents=True, exist_ok=True)
    files = {}

    def emit(name, module, inputs, input_names, output_names=('output',)):
        path = args.output / f'{name}.onnx'
        export_model(module, tuple(inputs), path, list(input_names), list(output_names), attention=grouped_attention)
        if path.stat().st_size >= 95_000_000:
            raise RuntimeError(f'{path} is too large for GitHub Pages source')
        files[name] = dict(file=path.name, bytes=path.stat().st_size,
                           sha256=hashlib.file_digest(path.open('rb'), 'sha256').hexdigest())
        print(f'{name}: {files[name]["bytes"]:,} bytes', flush=True)

    levels = []
    previous = bins
    for index, dim in enumerate(cfg.dims[1:]):
        sizes_in = band_sizes(previous, cfg.band_ratios)
        sizes = [downsampled_size(n, b.stride, b.kernel) for n, b in zip(sizes_in, cfg.bands)]
        levels.append(dict(channels=dim, freq=sum(sizes), sizes=sizes, sizes_in=sizes_in))
        previous = sum(sizes)
    assert previous == fr

    with torch.no_grad():
        emit('encoder', Encoder(model), [torch.zeros(1,4,bins,frames)], ['spectrogram'],
             ['latent', *[f'skip{i}' for i in range(len(levels))]])
        emit('expand', Expand(model.bottleneck), [torch.zeros(EXPAND_TILE,frames,channels)], ['rows'])
        for i, block in enumerate(model.bottleneck.blocks):
            emit(f'time{i}', block.time_attn, [torch.zeros(1,k*frames,width)], ['rows'])
            emit(f'frequency{i}', FrequencyBlock(block), [torch.zeros(1,k*fr,width)], ['rows'])
        emit('contract', Contract(model.bottleneck), [torch.zeros(EXPAND_TILE,frames,width),torch.zeros(1,dtype=torch.long)], ['rows','slot'])
        for i, (level, fusion, up) in enumerate(zip(reversed(levels), model.fusions, model.upsamplers)):
            dim, freq = level['channels'], level['freq']
            x = torch.zeros(1,dim,FUSION_TILE,frames)
            emit(f'fusion{i}', fusion, [x,x.clone()], ['x','skip'])
            full = torch.zeros(1,dim,freq,frames)
            if i == len(levels)-1:
                for j, layer in enumerate(up.slots):
                    emit(f'readout{j}', Upsampler(layer,level['sizes'],level['sizes_in']), [full], ['x'])
            else:
                emit(f'up{i}', Upsampler(up,level['sizes'],level['sizes_in']), [full], ['x'])

    manifest = dict(version=1, slots=list(cfg.sources), frames=frames, bins=bins, freq=fr, width=width,
                    channels=channels, expandTile=EXPAND_TILE, fusionTile=FUSION_TILE,
                    blocks=len(model.bottleneck.blocks), levels=levels, files=files)
    (args.output/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    print(f'Exported {len(files)} graphs, {sum(f["bytes"] for f in files.values()) / 2**20:.1f} MiB',flush=True)


if __name__ == '__main__':
    main()
