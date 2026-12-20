#!/usr/bin/env python3
"""Export the official fixed-window spectral network for ONNX Runtime Web.

The browser computes the complex STFT/iSTFT. Export via Dynamo (fake tensors)
so conversion does not require the large activations of a full inference.
"""
import argparse
import os
from pathlib import Path

import onnx
from onnxscript import opset18 as op, values
import torch
from torch import nn
from deformer import load_model, SLOT_NAMES


class SpectralModel(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, spec):
        m = self.model
        latent, levels = m._encode(spec)
        slots = m.bottleneck(latent)
        return m._decode(slots.permute(0, 1, 4, 2, 3).flatten(0, 1), levels, m.n_slots)


def register_attention_schema():
    """ONNXScript needs a schema for ORT's existing fused contrib operator."""
    schema = onnx.defs.OpSchema
    if not onnx.defs.has('MultiHeadAttention', 1, 'com.microsoft'):
        onnx.defs.register_schema(schema(
            'MultiHeadAttention', 'com.microsoft', 1,
            inputs=[schema.FormalParameter(name, 'T') for name in ('query', 'key', 'value')],
            outputs=[schema.FormalParameter('output', 'T')],
            type_constraints=[('T', ['tensor(float)', 'tensor(float16)'], 'floating point tensors')],
            attributes=[schema.Attribute('num_heads', schema.AttrType.INT)],
        ))


def fused_attention(q, k, v, attn_mask=None, dropout_p: float=0., is_causal: bool=False,
                    scale: float | None=None, enable_gqa: bool=False):
    """SDPA as ORT MultiHeadAttention, without materializing attention scores."""
    if attn_mask is not None or dropout_p or is_causal or scale is not None or enable_gqa:
        raise ValueError('Only the unmasked DeFormer attention is supported')
    b, heads, length, width = map(int, q.shape)
    shape = op.Constant(value_ints=[b, length, heads * width])
    def pack(x):
        return op.Reshape(op.Transpose(x, perm=[0, 2, 1, 3]), shape)
    domain = values.Opset('com.microsoft', 1)
    result = domain.MultiHeadAttention(pack(q), pack(k), pack(v), num_heads=heads)
    return op.Transpose(op.Reshape(result, op.Constant(value_ints=[b, length, heads, width])), perm=[0, 2, 1, 3])


def export_model(model, inputs, output, names, output_names, *, attention=fused_attention):
    register_attention_schema()
    torch.onnx.export(model.eval(), inputs, str(output), dynamo=True, opset_version=18,
                      external_data=False, input_names=names, output_names=output_names,
                      custom_translation_table={torch.ops.aten.scaled_dot_product_attention.default: attention},
                      optimize=True)
    onnx.checker.check_model(str(output))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('checkpoint', type=Path)
    parser.add_argument('--output', type=Path, default=Path('deformer/models/deformer.onnx'))
    parser.add_argument('--threads', type=int, default=4)
    args = parser.parse_args()
    torch.set_num_threads(args.threads)
    model = load_model(args.checkpoint, device='cpu')
    cfg = model.cfg
    assert tuple(cfg.sources) == tuple(SLOT_NAMES)
    assert (cfg.sample_rate, cfg.segment_samples, cfg.nfft, cfg.hop_size, cfg.audio_channels) == (44100, 176400, 4096, 1024, 2)
    frames = (cfg.segment_samples + cfg.stft_padding()) // cfg.hop_size + 1
    spec = torch.zeros(1, 4, cfg.nfft // 2 + 1, frames)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.output.with_suffix('.tmp.onnx')
    try:
        with torch.no_grad():
            export_model(SpectralModel(model), (spec,), temporary, ['spectrogram'], ['stems'])
        graph = onnx.load(temporary)
        if not any(node.op_type == 'MultiHeadAttention' for node in graph.graph.node):
            raise RuntimeError('Fused attention is missing')
        os.replace(temporary, args.output)
        print(f'Exported {args.output} ({args.output.stat().st_size / 2**20:.1f} MiB)')
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == '__main__':
    main()
