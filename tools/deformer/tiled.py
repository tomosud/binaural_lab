"""Memory-bounded inference using the exact DeFormer layers.

Only independent batch/frequency/time rows are tiled, preserving attention
across every stem and token. Large intermediates live in CPU memory.
"""
import torch
from deformer.model.blocks import PerSlotReadout


def tiled_forward(model, waveform, report=lambda _: None):
    device = next(model.parameters()).device
    cfg = model.cfg
    spec = model._stft(torch.nn.functional.pad(waveform.cpu(), (0, cfg.stft_padding())))
    latent, levels = model._encode(spec.to(device))
    latent = latent.cpu()[0].permute(1, 2, 0).contiguous()
    levels = [(skip.cpu(), sizes, sizes_in) for skip, sizes, sizes_in in levels]
    b = model.bottleneck
    fr, nt, channels = latent.shape
    k, width = b.n_slots, b.width
    h = torch.empty((fr, k, nt, width))
    # The slot dimension in the original model is also present in the tiled matrices.
    for f in range(0, fr, 4):
        chunk = latent[f:f+4].to(device)
        out = b.expand(chunk).view(-1, nt, k, width).permute(0, 2, 1, 3)
        h[f:f+4] = (out + b.embed[:, 0, 0][None, :, None]).cpu()
    del latent, spec
    for i, block in enumerate(b.blocks):
        report(f'De-Mix {i+1}/{len(b.blocks)} · time attention')
        for f in range(fr):
            rows = h[f:f+1].reshape(1, k*nt, width).to(device)
            h[f:f+1] = block.time_attn(rows).reshape(1,k,nt,width).cpu()
        report(f'De-Mix {i+1}/{len(b.blocks)} · frequency attention')
        for t in range(nt):
            rows = h[:,:,t].permute(1,0,2).reshape(1,k*fr,width).to(device)
            out = block.mlp(block.freq_attn(rows)).reshape(k,fr,width).permute(1,0,2).cpu()
            h[:,:,t] = out
    stems = []
    for slot in range(k):
        report(f'楽器を復元中 {slot+1}/{k}')
        x = torch.empty((1, channels, fr, nt))
        for f in range(0, fr, 8):
            rows = b.contract(h[f:f+8,slot].to(device))
            rows = rows * b.affine_scale[slot] + b.affine_shift[slot]
            x[0,:,f:f+8] = rows.permute(2,0,1).cpu()
        for fusion, up, (skip, sizes, sizes_in) in zip(model.fusions, model.upsamplers, reversed(levels)):
            fused = torch.empty_like(x)
            for f in range(0, x.shape[2], 8):
                fused[:,:,f:f+8] = fusion(x[:,:,f:f+8].to(device), skip[:,:,f:f+8].to(device)).cpu()
            if isinstance(up, PerSlotReadout):
                x = up.slots[slot](fused.to(device), sizes, sizes_in).cpu()
            else:
                x = up(fused.to(device), sizes, sizes_in).cpu()
        stems.append(model._istft(x, 1)[0,0,:,:cfg.segment_samples])
    return torch.stack(stems).unsqueeze(0)
