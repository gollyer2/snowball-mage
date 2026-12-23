"""Measures the finished MP3s and draws them, because an ear is not always at hand.

python analyse.py [names...]            table
python analyse.py --draw NAME [names]   table + picture shots/audio/NAME.png
python analyse.py --music [tracks]      are the notes, chords, timing and joins what was written?
"""
import glob
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import dsp  # before numpy: it keeps every process to one thread
import numpy as np

from dsp import OUT, SHOTS, SR, decode, loudness, uniform_filter1d

BANDS = ((20, 60), (60, 200), (200, 600), (600, 2000), (2000, 5000), (5000, 16000))


def envelope(x, ms=1.0):
    w = max(1, int(SR * ms / 1000))
    p = (x ** 2).mean(1)
    return np.sqrt(np.maximum(uniform_filter1d(p, w, mode='constant'), 0))


def centroid(x):
    if len(x) < 64:
        return 0.0
    s = np.abs(np.fft.rfft(x.mean(1) * np.hanning(len(x)))) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return float((s * f).sum() / (s.sum() + 1e-20))


def bands(x):
    s = (np.abs(np.fft.rfft(x, axis=0)) ** 2).sum(1)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    tot = s.sum() + 1e-20
    return [10 * np.log10(s[(f >= a) & (f < b)].sum() / tot + 1e-9) for a, b in BANDS]


def ring(x):
    """Sharpest narrow peak between 1.5 and 8 kHz above its surroundings, dB @ Hz (loudest 0.5 s)."""
    e = uniform_filter1d((x ** 2).sum(1), 4410, mode='constant')
    i = int(np.clip(np.argmax(e) - SR // 20, 0, max(0, len(x) - SR // 2)))
    s = x[i:i + SR // 2].mean(1)
    s = np.concatenate([s, np.zeros(max(0, SR // 2 - len(s)))])
    p = np.abs(np.fft.rfft(s * np.hanning(len(s)))) ** 2
    f = np.fft.rfftfreq(len(s), 1 / SR)
    g = np.exp(np.linspace(np.log(1500), np.log(8000), 160))
    fine = np.array([p[(f > a * 0.988) & (f < a * 1.012)].mean() for a in g])
    wide = np.array([p[(f > a * 0.7) & (f < a * 1.43)].mean() for a in g])
    d = 10 * np.log10(fine / wide + 1e-12)
    k = int(np.argmax(d))
    return d[k], g[k]


def measure(name):
    x = decode(os.path.join(OUT, name + '.mp3'))
    e = envelope(x)
    pk = np.abs(x).max()
    on = int(np.argmax(np.abs(x).max(1) > pk * 0.01))
    top = int(np.argmax(e))
    a = on + int(np.argmax(e[on:] > e.max() * 0.1))
    b = on + int(np.argmax(e[on:] > e.max() * 0.9))
    c = np.corrcoef(x[:, 0], x[:, 1])[0, 1] if x[:, 0].std() > 0 and x[:, 1].std() > 0 else 1
    r, rf = ring(x)
    return dict(name=name, len=len(x) / SR, peak=20 * np.log10(pk + 1e-9), loud=loudness(x, 0.2), on=on / SR * 1000,
                atk=(b - a) / SR * 1000, top=top / SR * 1000, c1=centroid(x[on:on + 1764]), c2=centroid(x[on + 1764:on + 6600]),
                c3=centroid(x[on + 6600:on + 26000]), bands=bands(x), end=20 * np.log10(np.abs(x[-220:]).max() + 1e-6),
                dc=20 * np.log10(abs(x.mean()) + 1e-9), corr=c, ring=r, rf=rf)


def table(names):
    with ThreadPoolExecutor(2) as pool:                          # ffmpeg does the waiting
        done = dict(zip(names, pool.map(measure, names)))
    print(f"{'name':16s} {'sec':>6s} {'peak':>5s} {'LUFS':>6s} {'on ms':>5s} {'atk':>5s} {'centroid 0-40/40-150/150+':>22s}  "
          f"{'20':>4s} {'60':>4s} {'200':>4s} {'600':>4s} {'2k':>4s} {'5k':>4s}  {'end':>5s} {'corr':>5s} {'ring':>10s}")
    for n in names:
        m = done[n]
        print(f"{n:16s} {m['len']:6.2f} {m['peak']:5.1f} {m['loud']:6.1f} {m['on']:5.1f} {m['atk']:5.0f} "
              f"{m['c1']:7.0f}{m['c2']:7.0f}{m['c3']:7.0f}  " + ' '.join(f'{b:4.0f}' for b in m['bands']) +
              f"  {m['end']:5.0f} {m['corr']:5.2f} {m['ring']:4.0f}@{m['rf']:5.0f}" + ('  DC!' if m['dc'] > -60 else ''))


def picture(name, names, cols=3, t0=0.0, t1=None, size=(5.0, 3.7)):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    os.makedirs(SHOTS, exist_ok=True)
    rows = -(-len(names) // cols)
    fig, ax = plt.subplots(rows * 2, cols, figsize=(size[0] * cols, size[1] * rows), dpi=80, squeeze=False,
                           gridspec_kw=dict(height_ratios=[1, 2.6] * rows, hspace=0.24, wspace=0.08))
    for a in ax.flat:
        a.axis('off')
    for i, nm in enumerate(names):
        x = decode(os.path.join(OUT, nm + '.mp3'))
        x = x[int(t0 * SR):int(t1 * SR) if t1 else None]
        r, c = divmod(i, cols)
        up, dn = ax[2 * r][c], ax[2 * r + 1][c]
        up.axis('on'), dn.axis('on')
        t = np.arange(len(x)) / SR
        k = max(1, len(x) // 6000)
        up.plot(t[::k], x[::k, 0], lw=0.4, color='#2f5fae')
        up.set_xlim(0, t[-1]), up.set_ylim(-1, 1), up.set_xticks([]), up.set_yticks([])
        up.set_title(nm, fontsize=9, pad=2)
        draw_spec(dn, x, len(x) / SR)
        if c:
            dn.set_yticklabels([])
    p = os.path.join(SHOTS, name + '.png')
    fig.savefig(p, bbox_inches='tight', pad_inches=0.05)
    plt.close(fig)
    print(p)


def draw_spec(ax, x, d, fmin=30, floor=-84):
    """Log-frequency spectrogram, constant relative bandwidth: long windows for the low end, short for the top."""
    y = x.mean(1)
    cols = 460
    hop = max(1, len(y) // cols)
    rows = 200
    grid = np.exp(np.linspace(np.log(fmin), np.log(16000), rows))
    out = np.zeros((rows, cols))
    size = 16384
    f = np.fft.rfftfreq(size, 1 / SR)
    for win, lo, hi in ((8192, 0, 90), (4096, 90, 260), (2048, 260, 800), (1024, 800, 2200), (512, 2200, 20000)):
        pad = np.concatenate([np.zeros(win // 2), y, np.zeros(win)])
        w = np.hanning(win)
        s = np.empty((cols, len(f)), np.float32)
        for k in range(0, cols, 64):
            fr = np.stack([pad[i * hop:i * hop + win] * w for i in range(k, min(cols, k + 64))])
            s[k:k + 64] = np.abs(np.fft.rfft(fr, size, axis=1)) ** 2 / (w ** 2).sum()
        c = np.concatenate([np.zeros((cols, 1)), np.cumsum(s, 1)], 1)
        for j in np.where((grid >= lo) & (grid < hi))[0]:
            a, b = int(grid[j] * 0.96 / f[1]), int(grid[j] * 1.04 / f[1]) + 1
            out[j] = (c[:, b] - c[:, a]) / size
    z = 10 * np.log10(out + 1e-12)
    ax.imshow(z, origin='lower', aspect='auto', extent=[0, d, 0, rows], cmap='magma', vmin=z.max() - 66, vmax=z.max() - 2)
    ticks = [50, 100, 200, 500, 1000, 2000, 5000, 10000]
    ax.set_yticks([np.log(q / fmin) / np.log(16000 / fmin) * rows for q in ticks])
    ax.set_yticklabels(['50', '100', '200', '500', '1k', '2k', '5k', '10k'], fontsize=7)
    ax.tick_params(labelsize=7, length=2)


# ---------------------------------------------------------------- music: is it what was written?

TUNES = {'music_valley': 'celesta clarinet cello_tune violins1 clarinet_short horn_tune musicbox'.split(),
         'music_title': 'celesta violins1 solo_cello'.split(), 'music_boss': 'trombones horns musicbox violins1'.split(),
         'music_action': 'violas_short cellos_short horns'.split()}
PARTIALS = ((0, 1.0), (12, 0.4), (19, 0.25), (24, 0.15), (28, 0.1))
NAMES = 'C C# D Eb E F F# G G# A Bb B'.split()


def loop_of(track):
    """The loop itself, cut out of the MP3 the way the game does it."""
    import json
    with open(os.path.join(OUT, 'loops.json'), encoding='utf-8') as f:
        info = json.load(f)[track]
    return decode(os.path.join(OUT, track + '.mp3'), np.float32)[info['offsetSamples']:][:info['samples']], info


def spectrum(x, size=1 << 17):
    m = x.mean(1).astype(float)
    return np.abs(np.fft.rfft(m * np.hanning(len(m)), size)), SR / size


def heard_classes(x):
    """How strongly each of the twelve pitch classes sounds (C2 to C7)."""
    s, df = spectrum(x)
    out = np.zeros(12)
    for m in range(36, 97):
        f = 440 * 2 ** ((m - 69) / 12)
        a, b = int(f * 0.983 / df), int(f * 1.017 / df) + 1
        out[m % 12] += np.sqrt((s[a:b] ** 2).sum())
    return out / (out.max() + 1e-12)


def music(track, show=True):
    import music as play
    make, bpm, bars, levels, _ = play.TRACKS[track]
    parts, H = make()
    x, info = loop_of(track)
    q = SR * 60 / bpm / 2
    n = len(x)
    tonal = {p: v for p, v in parts.items() if p not in play.HITS and p != 'cymbal'}
    print(f'{track}: {bars} bars, {bpm} bpm, {n / SR:.6f} s')
    fit, rows = [], []
    for h in range(bars * 2):
        a, b = h * 4, h * 4 + 4
        want = np.zeros(12)
        for p, notes in tonal.items():
            for t in notes:
                lap = min(b, t[0] + max(t[1], 1)) - max(a, t[0])
                if lap > 0:
                    for up, g in PARTIALS:
                        if 36 <= t[2] + up <= 96:
                            want[(t[2] + up) % 12] += play.db(levels[p]) * t[3] ** 1.2 * g * lap ** 0.5
        got = heard_classes(x[int(a * q):int(b * q)])
        r = np.corrcoef(got, want)[0, 1]
        fit.append(r)
        c = next(c for c in H if c.at <= a < c.at + c.ln)
        top = [NAMES[i] for i in np.argsort(-got)[:4]]
        rows.append(f"{h // 2 + 1}.{1 + 2 * (h % 2)} {c.name}: {' '.join(top)} ({r:.2f})")
    if show:
        for i in range(0, len(rows), 4):
            print('   ' + '  |  '.join(f'{z:34s}' for z in rows[i:i + 4]))
    fit = np.array(fit)
    print(f'   pitch classes heard against written: median correlation {np.median(fit):.2f}, worst {fit.min():.2f} at bar {int(fit.argmin()) // 2 + 1}')
    for p in TUNES.get(track, []):
        cents, late, there = [], [], 0
        notes = [t for t in parts[p] if t[3] > 0.25][:160]
        for t in notes:
            i0 = int(t[0] * q)
            f = 440 * 2 ** ((t[2] - 69) / 12)
            ln = int(min(t[1] * q, 0.6 * SR))
            i = np.arange(i0 + int(0.03 * SR), i0 + int(0.03 * SR) + max(ln, 6000)) % n
            s, df = spectrum(x[i])
            a, b = int(f * 0.972 / df), int(f * 1.029 / df) + 1
            k = a + int(np.argmax(s[a:b]))
            around = np.median(s[int(f * 0.8 / df):int(f * 1.25 / df)]) + 1e-12
            if 20 * np.log10(s[k] / around) > 9 and a < k < b - 1:
                there += 1
                cents.append(1200 * np.log2(k * df / f))
                # when does this pitch rise? follow its level through the start of the note
                j = np.arange(i0 - int(0.12 * SR), i0 + int(0.3 * SR))
                y = x[j % n].mean(1).astype(float) * np.exp(-2j * np.pi * f * np.arange(len(j)) / SR)
                w = max(441, int(3.0 * SR / f))
                e = np.abs(np.convolve(y, np.hanning(w) / w * 2, 'same'))
                lo, hi = e[:int(0.12 * SR)].min(), e[int(0.12 * SR):].max()
                if hi > lo * 2:
                    late.append((np.argmax(e[int(0.06 * SR):] > lo + 0.5 * (hi - lo)) + int(0.06 * SR)) / SR * 1000 - 120)
        c, l = np.array(cents or [0]), np.array(late or [0])
        print(f'   {p:15s} {there}/{len(notes)} notes found, {np.median(c):+.0f} cents (spread {np.percentile(np.abs(c - np.median(c)), 90):.0f}), '
              f'half risen {np.median(l):+.0f} ms after the beat (spread {np.percentile(np.abs(l - np.median(l)), 80):.0f})')
    from loops import seam
    print('   join against the other bar lines:', seam(x, 0, n, marks=np.arange(1, bars) * 8 * q))
    return x


def balance(tracks):
    """Average level per octave (dB, power, loudest octave = 0)."""
    mid = 31.25 * 2.0 ** np.arange(10)
    print(f"{'octave around':16s}" + ' '.join(f'{f:6.0f}' for f in mid))
    for t in tracks:
        x = decode(os.path.join(OUT, t + '.mp3'), np.float32)
        s = 0
        k = range(0, max(1, len(x) - 65536), 65536 * 2)
        for i in k:
            s = s + np.abs(np.fft.rfft(x[i:i + 65536].mean(1).astype(float) * np.hanning(len(x[i:i + 65536])), 65536)) ** 2
        f = np.fft.rfftfreq(65536, 1 / SR)
        b = np.array([10 * np.log10(s[(f >= m / 1.414) & (f < m * 1.414)].sum() + 1e-12) for m in mid])
        print(f'{t:16s}' + ' '.join(f'{v:6.1f}' for v in b - b.max()))


def together(a='music_valley', b='music_action'):
    """Do the two tracks step together, and what is their sum like?"""
    x, i = loop_of(a)
    y, j = loop_of(b)
    print(f'{a} + {b}: lengths {len(x)} and {len(y)} samples, offsets {i["offsetSamples"]} and {j["offsetSamples"]}')
    q = SR * 60 / i['bpm'] / 2

    def pulse(z):
        """Where in a bar things start, averaged over all bars (10 ms steps)."""
        m = z.mean(1).astype(float)
        h = 441
        e = np.log(np.sqrt((m[:len(m) // h * h].reshape(-1, h) ** 2).mean(1)) + 1e-3)
        d = np.maximum(np.diff(e, append=e[0]), 0)
        pos = (np.arange(len(d)) * h % (8 * q)) / (8 * q)
        return np.histogram(pos, 286, (0, 1), weights=d)[0]
    p, r = pulse(x), pulse(y)
    k = np.array([np.corrcoef(p, np.roll(r, s))[0, 1] for s in range(-24, 25)])
    print(f'   onsets agree best at a shift of {(int(k.argmax()) - 24) * 10} ms (correlation {k.max():.2f})')
    s = x + y
    print(f'   peak of the plain sum {20 * np.log10(np.abs(s).max()):+.1f} dBFS')


def every():
    return sorted(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(OUT, '*.mp3')))


def pick(words):
    al = every()
    out = []
    for w in words:
        out += [n for n in al if n == w or (n.startswith(w + '_') and len(n) == len(w) + 2)] or [n for n in al if n.startswith(w)]
    return list(dict.fromkeys(out))


if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == '--music':
        tracks = a[1:] or ['music_valley', 'music_action', 'music_boss', 'music_title']
        balance(tracks)
        for t in tracks:
            music(t)
        together()
    elif a and a[0] == '--draw':
        names = pick(a[2:])
        table(names)
        picture(a[1], names)
    else:
        table(pick(a) if a else [n for n in every() if not n.startswith('music') and not n.endswith('_loop')])
