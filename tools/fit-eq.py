# イヤホンの周波数特性の測定値から、目標カーブに合わせるパラメトリック EQ（AutoEq 書式）を作る。
#   python tools/fit-eq.py <測定.csv> <目標.csv> [--keep-bass] [--treble-max 6]
# CSV は AutoEq の書式（frequency,raw）。出力は js/eq.js にそのまま貼れる Preamp/Filter 行。
#
# 作り方
#   1. 誤差 = 目標 − 測定（500 Hz〜2 kHz の平均で両方の高さをそろえる）
#   2. 6 kHz 未満は 1/6 オクターブ、それより上は 1/3 オクターブで平滑化（細かい山谷は追わない）
#   3. 8 kHz より上は ±treble-max dB に制限し、14〜16 kHz で 0 へ戻す（カプラ測定の高域は個人差・装着差が大きい）。
#      制限でできた角は 1/3 オクターブでならし直す
#   4. --keep-bass: 600 Hz 未満は直さない（低音の量はそのまま）
#   5. ローシェルフ・ハイシェルフ（Web Audio と同じ傾き固定の RBJ）+ ピーキング 7 本（互いに 1/3 オクターブ以上離す）を、貪欲法で置いてから座標降下で詰める
import sys
import numpy as np

FS = 48000
N_PK = 7


def load(p):
    d = np.loadtxt(p, delimiter=',', skiprows=1)
    return d[:, 0], d[:, 1]


def smooth(f, y, frac_lo=1 / 6, frac_hi=1 / 3, split=6000):
    out = np.empty_like(y)
    lf = np.log2(f)
    for i, fi in enumerate(f):
        w = (frac_lo if fi < split else frac_hi) / 2
        m = np.abs(lf - lf[i]) <= w
        out[i] = y[m].mean()
    return out


def biquad_db(kind, fc, g, q, f):
    A = 10 ** (g / 40)
    w0 = 2 * np.pi * fc / FS
    cw, sw = np.cos(w0), np.sin(w0)
    if kind == 'PK':
        al = sw / (2 * q)
        b = [1 + al * A, -2 * cw, 1 - al * A]
        a = [1 + al / A, -2 * cw, 1 - al / A]
    else:
        al = sw / 2 * np.sqrt(2)  # S = 1（Web Audio のシェルフ）
        sA = 2 * np.sqrt(A) * al
        if kind == 'LSC':
            b = [A * ((A + 1) - (A - 1) * cw + sA), 2 * A * ((A - 1) - (A + 1) * cw), A * ((A + 1) - (A - 1) * cw - sA)]
            a = [(A + 1) + (A - 1) * cw + sA, -2 * ((A - 1) + (A + 1) * cw), (A + 1) + (A - 1) * cw - sA]
        else:
            b = [A * ((A + 1) + (A - 1) * cw + sA), -2 * A * ((A - 1) + (A + 1) * cw), A * ((A + 1) + (A - 1) * cw - sA)]
            a = [(A + 1) - (A - 1) * cw + sA, 2 * ((A - 1) - (A + 1) * cw), (A + 1) - (A - 1) * cw - sA]
    z = np.exp(-1j * 2 * np.pi * f / FS)
    H = (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)
    return 20 * np.log10(np.abs(H))


def response(filters, f):
    return sum(biquad_db(k, fc, g, q, f) for k, fc, g, q in filters)


def main():
    args = sys.argv[1:]
    keep_bass = '--keep-bass' in args
    tmax = 6.0
    if '--treble-max' in args:
        tmax = float(args[args.index('--treble-max') + 1])
    paths = [a for a in args if not a.startswith('--') and not a.replace('.', '').isdigit()]
    f, meas = load(paths[0])
    ft, targ = load(paths[1])
    targ = np.interp(f, ft, targ)
    band = (f > 500) & (f < 2000)
    err = (targ - targ[band].mean()) - (meas - meas[band].mean())
    err = smooth(f, err)
    hi = f > 8000
    err[hi] = np.clip(err[hi], -tmax, tmax)
    fade = np.clip((16000 - f) / 2000, 0, 1)
    err = np.where(f > 14000, err * fade, err)
    if keep_bass:
        e600 = np.interp(600, f, err)
        err = np.where(f < 600, e600, err)
    # 制限で角ができた所を、もう一度 1/3 オクターブでならす（角を無理に追うと打ち消し合う PK が固まる）
    err = smooth(f, err, 1 / 3, 1 / 3)
    use = (f >= 20) & (f <= 16000)
    fu, eu = f[use], err[use]
    wts = np.where(fu > 10000, 0.5, 1.0)

    def cost(fl):
        r = eu - response(fl, fu)
        c = np.sqrt(np.sum(wts * r * r) / np.sum(wts))
        # PK どうしが 1/3 オクターブより近いと罰（打ち消し合うフィルタの組を作らせない）
        pk = sorted(x[1] for x in fl if x[0] == 'PK')
        for a, b in zip(pk, pk[1:]):
            d = np.log2(b / a)
            if d < 1 / 3:
                c += 1.5 * (1 / 3 - d)
        return c

    # 初期値: シェルフ 2 本 + 残差の最大点に PK を順に置く
    fl = [['LSC', 105.0, float(np.interp(60, fu, eu)), 0.7], ['HSC', 10000.0, float(np.interp(12000, fu, eu)), 0.7]]
    for _ in range(N_PK):
        r = eu - response(fl, fu)
        i = int(np.argmax(np.abs(r) * wts))
        fl.append(['PK', float(fu[i]), float(r[i]), 1.4])
    # 座標降下（各パラメータを少しずつ動かし、良くなれば採用。歩幅を縮めていく）
    steps = {'fc': 0.1, 'g': 0.5, 'q': 0.15}
    best = cost(fl)
    for it in range(60):
        improved = False
        for flt in fl:
            for idx, key in ((1, 'fc'), (2, 'g'), (3, 'q')):
                if key == 'q' and flt[0] != 'PK':
                    continue
                for sgn in (1, -1):
                    old = flt[idx]
                    if key == 'fc':
                        flt[idx] = float(np.clip(old * 2 ** (sgn * steps['fc']), 20, 16000))
                    elif key == 'g':
                        flt[idx] = float(np.clip(old + sgn * steps['g'], -15, 12))
                    else:
                        flt[idx] = float(np.clip(old * 2 ** (sgn * steps['q']), 0.3, 6))
                    c = cost(fl)
                    if c < best - 1e-5:
                        best = c
                        improved = True
                    else:
                        flt[idx] = old
        if not improved:
            for k in steps:
                steps[k] *= 0.6
            if steps['g'] < 0.02:
                break
    # 効かないフィルタを捨てる
    fl = [x for x in fl if abs(x[2]) >= 0.3]
    dense = np.geomspace(20, 20000, 2000)
    peak = max(0.0, float(response(fl, dense).max()))
    preamp = -(peak + 0.5)
    print(f'Preamp: {preamp:.1f} dB')
    order = sorted(fl, key=lambda x: (x[0] != 'LSC', x[0] == 'HSC', x[1]))
    for n, (k, fc, g, q) in enumerate(order, 1):
        print(f'Filter {n}: ON {k} Fc {fc:.0f} Hz Gain {g:.1f} dB Q {q:.2f}')
    print(f'# RMS 誤差 {best:.2f} dB（20 Hz〜16 kHz、平滑化・制限後の目標に対して）', file=sys.stderr)
    for fr in (50, 100, 200, 500, 1000, 2000, 3000, 4000, 6000, 7000, 8000, 10000, 12000, 14000):
        print(f'#  {fr:5d} Hz  目標 {np.interp(fr, f, err):+5.1f}  EQ {float(response(fl, np.array([fr]))[0]):+5.1f}', file=sys.stderr)


main()
