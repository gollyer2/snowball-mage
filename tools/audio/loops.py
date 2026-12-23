"""The six loops, built on a circle: everything that runs past the end comes in again at the start.

Each file holds a tenth of a second of the loop's end, the loop, and a tenth of its beginning. So whatever delay a
decoder adds, the game can loop from `offset` to `offset + length` (loops.json) and both points sit in matching sound.
"""
import json
import os
import sys

import dsp  # before numpy: it keeps every process to one thread
import numpy as np

from dsp import (N, OUT, SR, TAU, bp, circ, curve, db, drift, grains, hp, kweight, limit, norm, pan, sat, seeded, shaped, st, svf, when,
                 white)
from materials import FLAME, clump, ice_tick, room, squeak, thump, weight, wood_crack, wood_hit

LOOPS = {}
PAD = 4410


def loop(name, sec, push=2.0):
    """push: dB driven into the limiter at the end"""
    def keep(fn):
        LOOPS[name] = (fn, sec, push)
        return fn
    return keep


def around(buf, x, at, g=1.0, p=0.0):
    """Place a sound on the circle."""
    x = pan(x, p) if x.ndim == 1 else x * np.array([min(1, 1 - p), min(1, 1 + p)])
    np.add.at(buf, (N(at) + np.arange(len(x))) % len(buf), x * g)


def fold(x, n):
    """Wind a long sound round the circle: a sweep that fades in and out over many turns never seems to end."""
    m = -(-len(x) // n) * n
    x = np.concatenate([x, np.zeros((m - len(x),) + x.shape[1:])])
    return x.reshape((m // n, n) + x.shape[1:]).sum(0)


def lvl(x, d):
    """Average loudness over the whole circle, dB from the reference."""
    p = (circ(kweight, st(x)) ** 2).sum(1).mean()
    return st(x) * db(dsp.REF + d + 0.691 - 10 * np.log10(p + 1e-20))


def tamed(x, d, crest=11.0):
    """lvl for a spiky layer: no single snap may stand more than `crest` dB over the average and set the level of everything."""
    return lvl(limit(lvl(x, d), db(dsp.REF + d + crest), 0.0015, 0.03, True), d)


def ring_room(x, sec, wet, tilt=-1.5):
    ir = room(seeded('loop room'), [sec * 1.1, sec * 1.1, sec, sec * 0.9, sec * 0.8, sec * 0.6, sec * 0.4, sec * 0.25, sec * 0.15], pre=0.008, tilt=tilt)
    n = len(x)
    k = -(-len(ir) // n) + 1
    y = dsp.convolve(np.tile(x, (k, 1)), ir, False)[-n:]
    return x + wet * y


def turn(y, n, cycles, depth=0.75, phase=0.0):
    """Carry a sound round the head a whole number of times per loop."""
    p = np.sin(TAU * (cycles * np.arange(n) / n + phase)) * depth
    s = (y[:, 0] - y[:, 1]) * 0.5
    return pan(y.mean(1), p) + 0.6 * np.stack([s, -s], 1)


@loop('roll_loop', 4.0)
def roll_loop(n, r):
    x = np.arange(n) / n
    # one slow turn of the ball is a third of the loop; no turn sounds like the last
    bump = 1 + 0.3 * np.sin(TAU * 3 * x + 0.4) + 0.16 * np.sin(TAU * 7 * x + 2.1) + 0.22 * drift(n, r, 5, True)
    low = shaped(n, r, [(18, -14), (32, -2), (55, 0), (100, -3), (190, -12), (420, -28), (2000, -60)], 2)
    y = lvl(low * (bump ** 1.3)[:, None], 0)
    mid = shaped(n, r, [(60, -20), (150, -3), (300, 0), (650, -6), (1500, -18), (5000, -40)], 2)
    y = y + lvl(mid * (bump * (1 + 0.5 * drift(n, r, 19, True)))[:, None], -4)
    y = y + lvl(grains(n, r, 520, bump ** 2, (120, 620), (0.9, 1.9), 1.3, 9, 0.45, 0.4, -1, loop=True), -2.5)
    y = y + lvl(grains(n, r, 4600, bump ** 2.2, (520, 4300), (0.8, 2.3), 1.35, 24, 0.75, 0.9, -1.3, loop=True), -1)
    y = y + lvl(grains(n, r, 9000, bump, (2200, 7600), (0.8, 2.0), 1.7, 12, 0.95, 0, -2.4, loop=True), -11)
    z = np.zeros((n, 2))
    for at in np.sort(when(n, 15, bump ** 2, r)) / SR:
        around(z, weight(0.7, r, r.uniform(72, 98), r.uniform(38, 48), 0.05, 0.075, 1.5, 0.12, 3), at, r.uniform(0.35, 1), r.uniform(-0.3, 0.3))
    for at in r.uniform(0, 4, 12):
        around(z, clump(r, r.uniform(0.8, 2.0)), at, r.uniform(0.2, 0.5), r.uniform(-0.7, 0.7))
    y = y + lvl(z, -3)
    z = np.zeros((n, 2))
    for at in r.uniform(0, 4, 6):
        k = N(0.32)
        around(z, squeak(k, r, curve(k, [(0, r.uniform(110, 160)), (0.32, r.uniform(180, 300))], True), np.sin(np.pi * np.arange(k) / k) ** 2), at,
               r.uniform(0.4, 1), r.uniform(-0.6, 0.6))
    return ring_room(y + lvl(z, -16), 0.5, 0.12), 1.5


def sweep(n, r, f0, octaves, up=True, q=3.0, tone=0.0, spin=0.0):
    """A band of wind that climbs (or sinks) for ever: one octave per turn of the loop."""
    m = n * octaves
    u = np.arange(m) / m
    f = f0 * 2 ** (octaves * (u if up else 1 - u))
    e = np.sin(np.pi * u) ** 2
    y = np.stack([svf(svf(white(m, r), f, q, 'bp'), f, q, 'bp') for _ in range(2)], 1)
    y /= np.sqrt(np.mean(y ** 2))
    y = y * e[:, None]
    if tone:
        ph = TAU * np.cumsum(f) / SR
        for ratio, g, p in ((1, 1, -0.3), (1.5, 0.6, 0.3), (2.0, 0.3, 0)):
            y = y + tone * g * pan(np.sin(ratio * ph) * e, p)
    return fold(y, n)


@loop('charge_loop', 4.0)
def charge_loop(n, r):
    x = np.arange(n) / n
    y = lvl(turn(sweep(n, r, 90, 7, True, 2.6, 0.0), n, 3), 0)
    y = y + lvl(sweep(n, r, 62, 7, True, 5, 0.55), -7)
    # snow spiralling round
    e = 1 + 0.45 * np.sin(TAU * 6 * x) + 0.25 * np.sin(TAU * 13 * x + 1)
    y = y + lvl(turn(grains(n, r, 3000, e, (700, 4800), (0.9, 2.8), 1.4, 20, 0.5, 0.8, -1.4, loop=True), n, 3, 0.85, 0.25), -3)
    y = y + lvl(turn(grains(n, r, 14000, e, (2200, 7600), (0.8, 2.0), 1.7, 12, 0.6, 0, -2.6, loop=True), n, 6, 0.85), -7)
    hum = np.zeros(n)
    for c, g in ((220, 1.0), (221, 0.8), (330, 0.45), (440, 0.3), (441, 0.25)):                # whole cycles in 4 s: 55, 82.5, 110 Hz
        hum += g * np.sin(TAU * c * x + r.uniform(0, TAU))
    hum *= 1 + 0.4 * np.sin(TAU * 34 * x)                                                    # an 8.5 Hz tremble
    y = y + lvl(sat(hum / np.abs(hum).max(), 2.0), -7)
    z = np.zeros((n, 2))
    for at in r.uniform(0, 4, 26):
        around(z, ice_tick(r, r.uniform(1500, 3600), r.uniform(0.04, 0.12)), at, r.uniform(0.2, 1), r.uniform(-0.8, 0.8))
    return ring_room(y + lvl(z, -17), 0.6, 0.14), 1.3


@loop('well_loop', 4.0)
def well_loop(n, r):
    x = np.arange(n) / n
    y = np.zeros(n)
    for c, g in ((147, 1.0), (148, 0.9), (220, 0.55), (222, 0.4), (294, 0.35), (416, 0.13)):    # 36.75, 55, 73.5 Hz and a sour 104
        y += g * np.sin(TAU * c * x + r.uniform(0, TAU) + 0.5 * np.sin(TAU * 4 * x))
    y = lvl(sat(y / np.abs(y).max(), 2.4) * (1 + 0.22 * np.sin(TAU * 8 * x)), 0)
    y = y + lvl(turn(sweep(n, r, 48, 7, False, 3.4, 0.0), n, 4), -1.5)
    y = y + lvl(sweep(n, r, 55, 6, False, 6, 0.8), -5)
    e = 1 + 0.6 * np.sin(TAU * 4 * x + 1)
    y = y + lvl(turn(grains(n, r, 2600, e, (420, 3600), (1.0, 3.5), 1.4, 20, 0.4, 0.6, -1.8, loop=True), n, 4, 0.9, 0.3), -6)
    low = shaped(n, r, [(18, -10), (34, 0), (70, -4), (160, -16), (600, -40)], 2) * (1 + 0.4 * drift(n, r, 6, True))[:, None]
    return ring_room(y + lvl(low, -5), 1.1, 0.16), 1.5


@loop('slide_loop', 2.0)
def slide_loop(n, r):
    e = 1 + 0.25 * drift(n, r, 9, True) + 0.2 * drift(n, r, 40, True)
    snow = shaped(n, r, [(120, -30), (400, -10), (900, -2), (2200, 0), (4500, -5), (8000, -15), (14000, -36)], 2)
    y = lvl(snow * (e * (1 + 0.4 * drift(n, r, 120, True)))[:, None], 0)
    y = y + lvl(grains(n, r, 3400, e ** 2, (650, 5200), (0.8, 2.4), 1.4, 20, 0.8, 0.8, -1.4, loop=True), 0)
    low = shaped(n, r, [(30, -12), (70, 0), (160, -2), (360, -10), (1200, -34)], 2)
    y = y + lvl(low * (e ** 1.5)[:, None], -3)
    glide = np.stack([circ(lambda s: bp(s, 1080, 1260, 1), white(n, r)) + 0.7 * circ(lambda s: bp(s, 1840, 2100, 1), white(n, r)) for _ in range(2)], 1)
    return ring_room(y + lvl(glide * e[:, None], -10), 0.25, 0.1), 1.25


@loop('skate_loop', 2.0)
def skate_loop(n, r):
    """Two blades of ice on ice: a thin cut, a glassy hum, and crumbs that jump off."""
    e = 1 + 0.22 * drift(n, r, 7, True) + 0.18 * drift(n, r, 33, True)
    cut = shaped(n, r, [(300, -36), (900, -14), (2200, -3), (3800, 0), (6200, -5), (9500, -17), (15000, -40)], 2)
    y = lvl(cut * (e * (1 + 0.35 * drift(n, r, 100, True)))[:, None], 0)
    hum = np.stack([circ(lambda s: bp(s, 640, 700, 1), white(n, r)) + 0.8 * circ(lambda s: bp(s, 1270, 1370, 1), white(n, r)) + 0.45 * circ(lambda s: bp(s, 2380, 2520, 1), white(n, r)) for _ in range(2)], 1)
    y = y + lvl(hum * (e ** 1.4)[:, None], -5)
    y = y + lvl(grains(n, r, 1500, e ** 2, (1500, 6200), (2.0, 7.0), 1.35, 18, 0.8, 0.8, -1.8, loop=True), -5)
    low = shaped(n, r, [(40, -12), (90, 0), (200, -3), (420, -12), (1200, -34)], 2)
    return ring_room(y + lvl(low * (e ** 1.5)[:, None], -7), 0.3, 0.12), 1.2


@loop('wind_loop', 16.0)
def wind_loop(n, r):
    x = np.arange(n) / n
    # one long gust and a smaller one, never the same on both sides
    def gust(ph):
        g = 0.5 + 0.24 * np.sin(TAU * x + ph) + 0.17 * np.sin(TAU * 3 * x + 1.7 + ph) + 0.09 * np.sin(TAU * 5 * x + 0.6 - ph)
        return np.clip(g + 0.07 * drift(n, r, 1.6, True), 0.08, 1.1)
    gl, gr = gust(0.0), gust(0.42)
    out = np.zeros((n, 2))
    for c, g in enumerate((gl, gr)):
        a = shaped(n, r, [(30, -16), (80, -3), (180, 0), (420, -5), (900, -14), (2500, -30), (9000, -56)])
        a = svf(a, 160 + 900 * g ** 1.5, 0.75, 'lp', True) * (0.25 + g ** 1.4) * (1 + 0.16 * drift(n, r, 7, True))
        b = shaped(n, r, [(60, -20), (300, 0), (900, -1), (2600, -8), (9000, -26)])
        b = svf(b, 240 + 720 * g, 2.2, 'bp', True) * g ** 1.7 * (1 + 0.22 * drift(n, r, 11, True))
        k = np.zeros(n)
        for f0, w, q, gg in ((520, 420, 17, 1.0), (770, 520, 22, 0.6), (1180, 600, 26, 0.26)):       # hollows and branches that hum
            f = f0 + w * (g - 0.5) + 24 * drift(n, r, 1.2, True)
            k += gg * svf(svf(b * 0 + white(n, r), f, q, 'bp', True), f, q * 0.6, 'bp', True)
        k = k * np.clip(g - 0.42, 0, 1) ** 1.5
        h = shaped(n, r, [(900, -40), (2400, -10), (4600, 0), (7500, -6), (12000, -22), (16000, -40)]) * g ** 2.6 * (1 + 0.35 * drift(n, r, 24, True))
        out[:, c] = a / a.std() + 0.62 * b / b.std() + 0.2 * k / k.std() + 0.1 * h / h.std()
    m = out.mean(1, keepdims=True)
    out = m + (out - m) * 0.85
    dust = grains(n, r, 5200, ((gl + gr) / 2) ** 3, (2300, 6800), (0.9, 3), 1.6, 14, 0.95, 0.4, -2.6, loop=True)      # driven snow ticking past
    return ring_room(lvl(out, 0) + lvl(dust, -20), 1.4, 0.12), 1.05


@loop('fire_loop', 8.0, 4.0)
def fire_loop(n, r):
    fl = np.clip(1 + 0.42 * drift(n, r, 7, True) + 0.3 * drift(n, r, 17, True) + 0.18 * drift(n, r, 2, True), 0.15, 2.2)
    a = shaped(n, r, FLAME, 2)
    y = lvl(svf(a, 260 + 900 * fl, 0.7, 'lp', True) * (fl ** 1.2)[:, None], 0)
    b = shaped(n, r, [(200, -30), (600, -8), (1500, 0), (4000, -7), (9000, -22), (15000, -44)], 2)
    y = y + lvl(b * (fl ** 2 * (1 + 0.3 * drift(n, r, 60, True)))[:, None], -9)
    busy = 0.4 + np.clip(drift(n, r, 1.2, True), 0, 1) ** 1.5 * 2
    y = y + tamed(grains(n, r, 300, busy, (850, 5200), (1.2, 4.5), 1.2, 20, 0.75, 2.2, -1.5, loop=True), -4)
    y = y + tamed(grains(n, r, 1500, busy, (1800, 6500), (1.5, 5), 1.5, 14, 0.9, 0.5, -2, loop=True), -11)
    z = np.zeros((n, 2))
    for at in np.sort(when(n, 15, busy, r)) / SR:
        h = wood_crack(r, r.uniform(0.35, 0.8), 0.5) if r.random() < 0.7 else 0.8 * wood_hit(r, r.uniform(380, 700), 1.0)
        around(z, h, at, r.uniform(0.2, 1) ** 1.5, r.uniform(-0.55, 0.55))
    y = y + tamed(z, -9)
    pops = np.zeros((n, 2))
    for at in np.sort(when(n, 7, busy, r)) / SR:
        around(pops, thump(0.2, r.uniform(150, 230), 85, 0.012, 0.022, 0.0015, 1.4), at, r.uniform(0.4, 1), r.uniform(-0.4, 0.4))
    return ring_room(y + tamed(pops, -12), 0.35, 0.12), 1.2


# ================================================================ writing loops

def write_loop(name, x, kbps=160, push=0.0, work=None, **info):
    """Encode with run-in and run-out, then find where the loop really starts in the decoded file.
    push: dB driven into the limiter. work: a folder for big temporary files, for pieces of minutes."""
    n = len(x)
    c = db(-1.0)
    g = c * db(push) / max(float(np.max(x)), -float(np.min(x)))
    y = dsp.ringed(lambda s: limit(s * g, c, 0.002, 0.08), x, out=work and np.lib.format.open_memmap(os.path.join(work, name + '_out.npy'), 'w+', np.float32, (n, 2)))
    path = os.path.join(OUT, name + '.mp3')
    for _ in range(4):
        dsp.encode_loop(y, path, kbps, PAD)
        d = dsp.decode_to(path, os.path.join(work, name + '.raw')) if work else dsp.decode(path, np.float32)
        pk = max(float(d.max()), -float(d.min()))
        if pk <= db(-0.8):
            break
        k = max(float(np.max(y)), -float(np.min(y))) * c / pk
        y = dsp.ringed(lambda s: limit(s, k, 0.002, 0.08), y)
        del d
    # cross-correlate the first part of the loop with the decoded file
    m = min(n, 1 << 17)
    a = np.asarray(y[:m], float).mean(1)
    b = np.asarray(d[:m + 3 * PAD], float).mean(1)
    size = 1 << int(np.ceil(np.log2(len(b) + m)))
    k = np.fft.irfft(np.fft.rfft(b, size) * np.conj(np.fft.rfft(a, size)), size)[:3 * PAD]
    at = int(np.argmax(k))
    entry = dict(length=round(n / SR, 9), offset=round(at / SR, 9), sampleRate=SR, samples=n, offsetSamples=at, **info)
    note_down(name, entry)
    return entry, d


def note_down(name, entry):
    """loops.json, one line per loop."""
    path = os.path.join(OUT, 'loops.json')
    for _ in range(50):                                     # several workers may write at once
        try:
            lock = os.open(path + '.lock', os.O_CREAT | os.O_EXCL)
            break
        except FileExistsError:
            import time
            time.sleep(0.1)
    try:
        al = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}
        al[name] = entry
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            f.write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(al[k])}' for k in sorted(al)) + '\n}\n')
    finally:
        os.close(lock)
        os.remove(path + '.lock')


def seam(d, at, n, w=2048, marks=None):
    """How much the join stands out: level step (dB) and spectral change against the same measure elsewhere in the loop
    (for music at the other bar lines: marks)."""
    win = np.hanning(w)
    cut_ = lambda i, k: d[at + np.arange(i, i + k) % n].mean(1).astype(float)
    s = lambda i: np.log(np.abs(np.fft.rfft(cut_(i, w) * win))[2:700].reshape(-1, 2).mean(1) + 1e-5)

    def change(i):
        return np.abs(s(i) - s(i - w)).mean(), 10 * np.log10((cut_(i, w) ** 2).mean() / (cut_(i - w, w) ** 2).mean())
    j = change(n)
    rest = np.array([change(int(i)) for i in (np.linspace(w, n - 2 * w, 80) if marks is None else marks)])
    e = cut_(n - 64, 128)
    step = abs(e[64] - e[63]) / (np.abs(np.diff(np.delete(e, 64))).max() + 1e-9)          # the join against its neighbours
    return dict(spectral=round(float(j[0] / np.median(rest[:, 0])), 2), level=round(float(j[1]), 1),
                usual=round(float(np.percentile(np.abs(rest[:, 1]), 90)), 1), step=round(float(step), 2))


def render(name):
    fn, sec, push = LOOPS[name]
    n = N(sec)
    y, drive = fn(n, seeded(name))
    y = circ(lambda s: hp(s, 20, 2), y)
    y = sat(norm(y, 0.92), drive)
    entry, d = write_loop(name, y, push=push)
    return name, entry, seam(d, entry['offsetSamples'], n)


if __name__ == '__main__':
    for nm in sys.argv[1:] or LOOPS:
        print(*render(nm))
