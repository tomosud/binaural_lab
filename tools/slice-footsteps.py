# 連続した足音の録音を 1 歩ずつに切り分けて walker/steps/ に書き出す。
#   python tools/slice-footsteps.py <録音のあるフォルダ>
# 出力: walker/steps/<surface>.wav（48 kHz モノラル 16 bit。切り出した歩を 0.05 s の無音をはさんで並べたもの）
#       walker/steps/steps.json（各歩の開始・長さ（秒））
# 必要なもの: ffmpeg（PATH 上）、numpy
#
# 切り方
#   - 歩と歩の間が静かな録音（じゅうたん・フローリング・アスファルト・土）: 10 ms ごとの音量（dB）が
#     直前 100 ms の最小値から 10 dB 以上立ち上がった所を歩の始まりとし、次の歩の手前で切る（最大 0.6 s）
#   - ずっと鳴っている録音（草むら）: 音量の山と谷から 1 歩ぶんの「ガサッ」を切り出し、立ち上がりと減衰の形を付ける
#   どちらも最後の 60 ms をフェードアウト、40 Hz 以下を除き、面ごとに音量（RMS）をそろえる
import json, os, subprocess, sys, wave
import numpy as np

FS = 48000
HOP = 480  # 10 ms
SURFACES = [
    # key, 表示名, ファイル名, 切り方
    ("wood", "フローリング", "フローリングの上を歩く2.mp3", "gated"),
    ("carpet", "じゅうたん", "じゅうたんの上を歩く.mp3", "gated"),
    ("asphalt", "アスファルト", "アスファルトの上を歩く1.mp3", "gated"),
    ("soil", "土", "土の上を歩く.mp3", "gated"),
    ("grass", "草むら", "草むらを歩く.mp3", "continuous"),
]
TARGET_RMS_DB = -20.0
PEAK_CAP = 10 ** (-1 / 20)
GAP = int(0.05 * FS)


def load(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(FS), "-"],
        capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    # 40 Hz の 1 次ハイパス（DC と床鳴りの超低域を除く）
    a = np.exp(-2 * np.pi * 40 / FS)
    y = np.empty_like(x)
    prev_x = prev_y = 0.0
    for i, v in enumerate(x):
        prev_y = a * (prev_y + v - prev_x)
        prev_x = v
        y[i] = prev_y
    return y


def env_db(x):
    n = len(x) // HOP
    e = np.sqrt((x[: n * HOP].reshape(n, HOP) ** 2).mean(1))
    return 20 * np.log10(e + 1e-9)


def onsets_gated(db):
    floor = np.percentile(db, 20)
    out = []
    for i in range(10, len(db)):
        rise = db[i] - db[i - 10 : i].min()
        if rise > 10 and db[i] > floor + 12 and (not out or i - out[-1] >= 30):
            # 立ち上がりの最初の点まで戻る
            j = i
            while j > 0 and db[j - 1] < db[j] - 1 and db[j - 1] > db[i] - 20:
                j -= 1
            out.append(j)
    return out


def cut_gated(x, db):
    ons = onsets_gated(db)
    steps = []
    for k, o in enumerate(ons):
        s = max(0, o * HOP - int(0.008 * FS))
        nxt = ons[k + 1] * HOP - int(0.015 * FS) if k + 1 < len(ons) else len(x)
        e = min(nxt, s + int(0.6 * FS), len(x))
        seg = x[s:e].copy()
        # 末尾の静かな部分を落とす（ピークから 45 dB 下まで）
        segdb = env_db(seg) if len(seg) >= HOP else np.array([0.0])
        if len(segdb) > 3:
            thr = segdb.max() - 45
            last = np.nonzero(segdb > thr)[0][-1]
            seg = seg[: min(len(seg), (last + 2) * HOP)]
        if len(seg) < int(0.08 * FS):
            continue
        steps.append(seg)
    return steps


def cut_continuous(x, db):
    # 50 ms で平滑化した音量の谷で区切る（谷どうしは 0.4〜0.9 s）
    k = 5
    sm = np.convolve(db, np.ones(k) / k, mode="same")
    valleys = []
    i = 0
    while i < len(sm):
        lo = i + 40
        hi = min(len(sm), i + 90)
        if lo >= len(sm):
            break
        j = lo + int(np.argmin(sm[lo:hi]))
        valleys.append(j)
        i = j
    steps = []
    for a, b in zip(valleys, valleys[1:]):
        seg = x[a * HOP : b * HOP].copy()
        n = len(seg)
        # 山の位置を中心に「ガサッ」の形を付ける: 30 ms で立ち上がり、山から指数的に減衰
        segdb = env_db(seg)
        pk = int(np.argmax(segdb)) * HOP
        start = max(0, pk - int(0.12 * FS))
        seg = seg[start:]
        n = len(seg)
        t = np.arange(n) / FS
        att = np.minimum(1, t / 0.03)
        dec = np.exp(-np.maximum(0, t - (pk - start) / FS) / 0.16)
        seg = seg * att * dec
        seg = seg[: min(n, int(0.6 * FS))]
        steps.append(seg)
    return steps


def finish(seg):
    n = len(seg)
    f = min(n, int(0.06 * FS))
    seg[n - f :] *= np.linspace(1, 0, f)
    f0 = min(n, int(0.002 * FS))
    seg[:f0] *= np.linspace(0, 1, f0)
    return seg


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/Downloads")
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "walker", "steps")
    os.makedirs(root, exist_ok=True)
    manifest = {"sampleRate": FS, "surfaces": {}}
    for key, label, fname, mode in SURFACES:
        path = os.path.join(src, fname)
        if not os.path.exists(path):
            print("skip (not found):", path)
            continue
        x = load(path)
        db = env_db(x)
        steps = cut_gated(x, db) if mode == "gated" else cut_continuous(x, db)
        steps = [finish(s) for s in steps]
        # 面ごとに RMS（各歩の最初の 150 ms）をそろえる。外れ値（小さすぎ・大きすぎ）は落とす
        rms = np.array([20 * np.log10(np.sqrt((s[: int(0.15 * FS)] ** 2).mean()) + 1e-9) for s in steps])
        med = np.median(rms)
        keep = [s for s, r in zip(steps, rms) if abs(r - med) < 6]
        gain = 10 ** ((TARGET_RMS_DB - med) / 20)
        keep = [s * gain for s in keep]
        peak = max(np.abs(s).max() for s in keep)
        if peak > PEAK_CAP:
            keep = [s * PEAK_CAP / peak for s in keep]
        out = []
        offsets = []
        pos = 0
        for s in keep:
            offsets.append([round(pos / FS, 5), round(len(s) / FS, 5)])
            out.append(s)
            out.append(np.zeros(GAP))
            pos += len(s) + GAP
        y = np.concatenate(out)
        pcm = (np.clip(y, -1, 1) * 32767).astype("<i2")
        with wave.open(os.path.join(root, f"{key}.wav"), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(FS)
            w.writeframes(pcm.tobytes())
        manifest["surfaces"][key] = {"label": label, "file": f"{key}.wav", "steps": offsets}
        lens = [o[1] for o in offsets]
        print(f"{key}: {len(keep)}/{len(steps)} steps, len {min(lens):.2f}-{max(lens):.2f}s, gain {20*np.log10(gain):+.1f} dB")
    with open(os.path.join(root, "steps.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)


main()
