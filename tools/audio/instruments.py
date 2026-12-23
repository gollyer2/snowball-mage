"""The little orchestra: every instrument is a function that plays a list of notes into a stereo stem.

A note is (start_sample, length_samples, midi, velocity 0..1[, options]). Stems are float32 (n, 2).
"""
import math

import dsp  # before numpy: it keeps every process to one thread
import numpy as np

from dsp import (N, SR, T, TAU, biquad, bp, contact, drift, eq, hit_env, lp, modal, norm, note, pan, kweight, resonate, sat, seeded,
                 shaped, signal, white)
from kernels import _bowed, _short, _blown, _pluck, _bars

NYQ = 15500.0


# ---------------------------------------------------------------- oscillators

def saw_table(f0, cut, slope=1.0, order=2.0, size=2048, odd=0.0, r=None, kind=None):
    """One cycle of a bowed string: every harmonic, rolled off above `cut`. With a body named, notes that the box
    would swallow are bowed harder and notes it shouts are held back, as players do."""
    K = max(1, min(int(NYQ / f0), 90))
    k = np.arange(1, K + 1)
    a = k ** -slope / (1 + (k * f0 / cut) ** 2) ** (order / 2)
    if odd:
        a[1::2] *= 1 - odd
    ph = np.zeros(K) if r is None else r.uniform(-0.6, 0.6, K)
    x = np.arange(size) / size
    y = (a[:, None] * np.sin(TAU * k[:, None] * x + ph[:, None])).sum(0)
    y /= np.sqrt(np.mean(y ** 2)) + 1e-9
    if kind:
        p = a ** 2 / (a ** 2).sum()
        y *= float((p * answer(kind, k * f0)).sum()) ** -0.4
    return np.append(y, y[0])


# ---------------------------------------------------------------- bodies

_bodies = {}


def body(kind, which):
    """A wooden box: a few strong low resonances, then dozens of narrow ones. Vibrato moves the harmonics
    across these, which is most of what makes a string sound alive."""
    key = (kind, which)
    if key in _bodies:
        return _bodies[key]
    scale = {'violin': 1.0, 'viola': 0.76, 'cello': 0.42, 'bass': 0.27, 'harp': 0.62}[kind]
    r = seeded(f'body {kind} {which}')
    f = [275, 405, 462, 548, 700]
    a = [0.7, 0.4, 0.72, 0.74, 0.55]
    q = [16, 22, 26, 28, 30]
    x = 780.0
    while x < 11000:
        f.append(x)
        hill = 1.35 * math.exp(-0.5 * (math.log(x / 2350) / 0.33) ** 2)
        base = 0.8 if x < 1400 else 0.68
        a.append((base + hill) / (1 + (x / 5200) ** 2.8) * r.uniform(0.45, 1.3))
        q.append(r.uniform(24, 48))
        x += r.uniform(45, 150) * (1 + x / 6000)
    f = np.array(f) * scale ** (0.85 if kind != 'violin' else 1) * r.uniform(0.985, 1.015, len(f))
    a, q = np.array(a), np.array(q)
    n = N(0.11 / scale ** 0.5)
    ir = np.zeros(n)
    t = T(n)
    for fm, am, qm in zip(f, a, q):
        if fm < 16000:
            ir += am * fm / 500 * np.exp(-np.pi * fm / qm * t) * np.sin(TAU * fm * t + r.uniform(-0.5, 0.5))
    ir[0] += 0.0
    ir *= 0.5 + 0.5 * np.cos(np.pi * np.arange(n) / n)
    s = np.abs(np.fft.rfft(ir, 1 << 15))
    fr = np.fft.rfftfreq(1 << 15, 1 / SR)
    ir /= np.sqrt(np.mean(s[(fr > 200 * scale) & (fr < 4000)] ** 2))
    d = np.zeros(n)
    d[0] = 1.0
    ir = 0.8 * ir + 0.46 * lp(d, 6000, 1)
    _bodies[key] = ir
    return ir


_answer = {}


def answer(kind, f):
    """How loudly this box answers at the frequencies f, a little blurred the way vibrato blurs it (K-weighted)."""
    if kind not in _answer:
        m = 1 << 15
        s = np.mean([np.abs(np.fft.rfft(body(kind, g), m)) ** 2 for g in range(4)], 0)
        d = np.zeros(m)
        d[0] = 1
        s = s * np.abs(np.fft.rfft(kweight(d)[:, 0])) ** 2
        c = np.concatenate([[0], np.cumsum(s)])
        i = np.arange(len(s))
        w = np.maximum(3, (i * 0.012).astype(int))
        a, b = np.maximum(i - w, 0), np.minimum(i + w + 1, len(s))
        _answer[kind] = (c[b] - c[a]) / (b - a)
    s = _answer[kind]
    return np.interp(f, np.arange(len(s)) * SR / (1 << 15), s)


SECTIONS = {
    # kind, players, pan centre, spread, brightness Hz, vibrato cents, gain
    'violins1': ('violin', 8, -0.46, 0.34, 5200, 13, 1.0),
    'violins2': ('violin', 7, -0.12, 0.34, 4300, 12, 1.0),
    'violas': ('viola', 6, 0.26, 0.28, 3400, 11, 1.0),
    'cellos': ('cello', 6, 0.46, 0.26, 2700, 10, 1.0),
    'basses': ('bass', 4, 0.3, 0.2, 1000, 5, 1.0),
    'solo_violin': ('violin', 1, -0.2, 0.0, 3600, 16, 1.0),
    'solo_cello': ('cello', 1, 0.2, 0.0, 3200, 13, 1.0),
}


def strings(n, name, notes, style='long', seed='', bow=0.05, attack=None, release=None):
    """A section. style: long (sustained, connected), short (spiccato), trem (tremolo)."""
    kind, players, centre, spread, cut, vib, _ = SECTIONS[name]
    r = seeded('strings ' + name + style + seed)
    groups = min(4, players)
    out = np.zeros((n, 2), np.float32)
    lanes = [np.zeros(n) for _ in range(groups)]
    who = [(p % groups, r.normal(0, 4.2), r.uniform(4.9, 6.1), r.uniform(0.75, 1.25)) for p in range(players)]
    noise_env = np.zeros(n) if bow else None
    last = {}
    for nt in notes:
        i0, ln, m, v = nt[:4]
        o = nt[4] if len(nt) > 4 else {}
        f0 = note(m)
        bright = cut * (0.45 + 0.85 * v) * (f0 / 440) ** 0.28
        tab = saw_table(f0, bright, 0.92, 2.2, kind=kind)
        amp = v ** 1.25 / math.sqrt(players)
        slide = 0.0
        if o.get('slide') and 'prev' in last and abs(last['prev'] - m) <= 9:
            slide = (last['prev'] - m) * 100.0
        for g, cents, vr, vd in who:
            j0 = i0 + int(r.uniform(0, 0.022 if style == 'long' else 0.009) * SR)
            if style == 'short':
                _short(lanes[g], j0, f0, amp * r.uniform(0.85, 1.15) * 1.25, r.uniform(0.005, 0.011), o.get('ring', 0.075) * (220 / f0) ** 0.2,
                       min(ln / SR, 0.05), cents + r.normal(0, 3), tab, r.random(), r.uniform(4, 16))
            else:
                a = attack or o.get('attack') or 0.085 + 0.13 * (1 - v)
                rel = release or o.get('release') or 0.16 + 0.1 * (1 - v)
                _bowed(lanes[g], j0, ln, f0, amp * r.uniform(0.85, 1.15), a * r.uniform(0.75, 1.3), rel * r.uniform(0.8, 1.25), vr,
                       vib * vd * (0.6 + 0.5 * v), r.uniform(0.12, 0.34), r.uniform(0, TAU), cents + r.normal(0, 2.4), r.uniform(0.3, 1.1),
                       r.uniform(0.9, 2.3), r.uniform(0, TAU), r.uniform(0, TAU), tab, r.random(), o.get('swell', 0.12),
                       slide * (r.random() < 0.7) if slide else r.uniform(-9, 3), r.uniform(0.035, 0.06) if slide else 0.03)
        if bow:
            a, b = max(0, i0), min(n, i0 + ln)
            if b > a:
                k = b - a
                env = np.minimum(1, np.arange(k) / (0.03 * SR)) * np.minimum(1, np.arange(k, 0, -1) / (0.05 * SR)) if style != 'short' else \
                    np.exp(-np.arange(k) / (0.03 * SR))
                noise_env[a:b] += env * v
        last['prev'] = m
    if style == 'trem':
        for g in range(groups):
            lanes[g] *= 0.42 + 0.58 * np.clip(0.55 + 0.9 * drift(n, r, 13.5), 0, 1.3)
    for g in range(groups):
        x = lanes[g]
        if bow:
            x = x + bow * noise_env * bow_noise(n, r, kind)
        y = signal.oaconvolve(x, body(kind, g))[:n]
        p = centre + spread * ((g + 0.5) / groups * 2 - 1) if players > 1 else centre
        out += pan(y, p).astype(np.float32)
    return out / math.sqrt(groups) * 0.3


def bow_noise(n, r, kind):
    lo = {'violin': 900, 'viola': 700, 'cello': 420, 'bass': 260}.get(kind, 700)
    m = 1 << 17
    x = shaped(m, r, [(lo * 0.3, -30), (lo, -6), (lo * 2.4, 0), (lo * 7, -5), (15000, -26)])
    return np.resize(x, n)


def pizz(n, name, notes, seed=''):
    """Plucked section: a few strings that do not quite agree on when."""
    kind, players, centre, spread, *_ = SECTIONS[name]
    r = seeded('pizz ' + name + seed)
    x = np.zeros((n, 2))
    for nt in notes:
        i0, _, m, v = nt[:4]
        f0 = note(m)
        for _ in range(min(4, players)):
            _pluck(x, i0 + int(abs(r.normal(0, 0.004)) * SR), f0 * 2 ** (r.normal(0, 4) / 1200), v ** 1.2 * 0.5 * r.uniform(0.8, 1.2),
                   float(np.clip(0.75 * (196 / f0) ** 0.45, 0.22, 1.1)), 0.5, r.uniform(0.17, 0.24),
                   min(0.95, 0.3 + 0.4 * v), 10 ** 9, centre + spread * r.uniform(-1, 1), math.exp(-TAU * 1.3 * f0 / SR))
    y = np.stack([signal.oaconvolve(x[:, c], body(kind, c))[:n] for c in range(2)], 1)
    return y.astype(np.float32)


def harp(n, notes, seed=''):
    """Gut strings over a spruce belly; low strings to the left. They ring until the harmony changes, then a hand stops them."""
    r = seeded('harp' + seed)
    x = np.zeros((n, 2))
    for nt in notes:
        i0, ln, m, v = nt[:4]
        f0 = note(m)
        t60 = float(np.clip(3.6 * (220 / f0) ** 0.62, 0.7, 5.5))
        p = np.clip((m - 64) / 36, -0.75, 0.75) * 0.62
        _pluck(x, i0 + int(r.uniform(0, 0.004) * SR), f0 * 2 ** (r.normal(0, 1.8) / 1200), v ** 1.25 * 0.6, t60, 0.28 if m < 72 else 0.2,
               r.uniform(0.23, 0.33), min(0.95, 0.24 + 0.45 * v), max(ln, N(0.2)), float(p), math.exp(-TAU * 0.35 * f0 / SR))
        k = contact(400, 5, r, 0.8) * v ** 1.5 * 1.2                                     # flesh on the string
        j = max(0, i0)
        k = k[:max(0, n - j)]
        x[j:j + len(k)] += pan(k, float(p))
    y = np.stack([signal.oaconvolve(x[:, c], body('harp', c))[:n] for c in range(2)], 1)
    return (0.62 * y + 0.5 * lp(x, 5200, 1)).astype(np.float32)


def celesta(n, notes, seed='', soft=0.0):
    """Felt hammers on steel plates over wooden boxes: round fundamental, a short silver edge."""
    r = seeded('celesta' + seed)
    out = np.zeros((n, 2))
    for nt in notes:
        i0, ln, m, v = nt[:4]
        f0 = note(m)
        t0 = 3.0 * (523 / f0) ** 0.55
        b = (0.35 + 0.9 * v) * (1 - soft)
        rat = np.array([1.0, 1.0016, 2.0, 3.997, 2.756, 5.404, 8.93])
        a = np.array([0.7, 0.34, 0.1, 0.24 * b, 0.07 * b, 0.09 * b, 0.035 * b])
        a = a / np.sqrt(1 + (f0 * rat / 6500) ** 4)
        tau = t0 * np.array([1, 0.9, 0.55, 0.26, 0.2, 0.09, 0.04]) / 6.908
        p = float(np.clip((m - 84) / 40, -0.5, 0.5))
        j = i0 + int(r.normal(0, 0.003) * SR)
        _bars(out, j, f0 * rat * 2 ** (r.normal(0, 1.2) / 1200), a, tau, v ** 1.2 * 0.5 * float(np.clip((f0 / 880) ** 0.3, 0.7, 1.25)), math.cos((p + 1) * math.pi / 4) * 1.414,
              math.sin((p + 1) * math.pi / 4) * 1.414, ln + int(0.45 * SR) if ln else 10 ** 9, 26.0)
        k = N(0.05)
        x = bp(white(k, r), 300, 3800, 1) * hit_env(k, 0.0006, 0.006) * 0.034 * v
        place_at(out, pan(x, p), j)
    return out.astype(np.float32)


def musicbox(n, notes, seed='', wow=3.0):
    """A steel comb on a small wooden box, not quite steady."""
    r = seeded('musicbox' + seed)
    out = np.zeros((n, 2))
    for nt in notes:
        i0, _, m, v = nt[:4]
        f0 = note(m) * 2 ** (r.normal(0, wow) / 1200)
        rat = np.array([1.0, 1.0024, 2.003, 3.01, 4.02, 6.27, 9.6])
        a = np.array([0.6, 0.42, 0.13, 0.07, 0.05, 0.12, 0.035]) / np.sqrt(1 + (f0 * rat / 7000) ** 4)
        tau = 2.5 * (700 / f0) ** 0.5 * np.array([1, 0.85, 0.5, 0.3, 0.2, 0.11, 0.05]) / 6.908
        j = i0 + int(r.normal(0, 0.006) * SR)
        p = r.uniform(-0.25, 0.25)
        _bars(out, j, f0 * rat, a, tau, v ** 1.2 * 0.5, math.cos((p + 1) * math.pi / 4) * 1.414, math.sin((p + 1) * math.pi / 4) * 1.414, 10 ** 9, 14.0)
        k = N(0.05)
        x = resonate(contact(k, 0.25, r, 0.6), [1180, 2350, 3900], [0.5, 0.35, 0.2], [0.02, 0.012, 0.008]) * 0.05 * v
        place_at(out, pan(x, p), j)
    box = signal.sosfilt(biquad('peak', 640, 3.5, 1.3), out, axis=0)
    return signal.sosfilt(biquad('peak', 1650, 2.0, 1.5), box, axis=0).astype(np.float32)


def glock(n, notes, seed='', hard=0.6):
    r = seeded('glock' + seed)
    out = np.zeros((n, 2))
    for nt in notes:
        i0, _, m, v = nt[:4]
        f0 = note(m)
        rat = np.array([1.0, 1.0009, 2.756, 5.404])
        a = np.array([0.7, 0.35, 0.16 * hard, 0.05 * hard]) / np.sqrt(1 + (f0 * rat / 7000) ** 4)
        tau = 3.2 * (1000 / f0) ** 0.45 * np.array([1, 0.9, 0.16, 0.05]) / 6.908
        p = float(np.clip((m - 90) / 30, -0.4, 0.4)) + 0.25
        _bars(out, i0 + int(r.normal(0, 0.002) * SR), f0 * rat, a, tau, v ** 1.2 * 0.5, math.cos((p + 1) * math.pi / 4) * 1.414,
              math.sin((p + 1) * math.pi / 4) * 1.414, 10 ** 9, 12.0)
    return out.astype(np.float32)


def tubular(n, notes, seed=''):
    """Tubular bells: the ear hears a pitch an octave below the fourth partial."""
    r = seeded('tubular' + seed)
    out = np.zeros((n, 2))
    for nt in notes:
        i0, _, m, v = nt[:4]
        f = note(m)
        rat = np.array([0.5, 1.0, 1.0013, 1.504, 2.0, 2.0017, 2.99, 4.17, 5.43, 6.8])
        a = np.array([0.16, 0.6, 0.3, 0.34, 0.7, 0.35, 0.34, 0.2, 0.11, 0.05]) / np.sqrt(1 + (f * rat / 4200) ** 3)
        tau = np.array([5.5, 5.0, 4.6, 3.6, 3.4, 3.2, 2.0, 1.2, 0.7, 0.4]) / 6.908 * 1.2
        p = r.uniform(-0.2, 0.2)
        _bars(out, i0, f * rat, a, tau, v ** 1.2 * 0.4, math.cos((p + 1) * math.pi / 4) * 1.414, math.sin((p + 1) * math.pi / 4) * 1.414, 10 ** 9, 22.0)
    return out.astype(np.float32)


# ---------------------------------------------------------------- wind

def _breath(n, r, notes, lo, hi, level):
    e = np.zeros(n)
    for nt in notes:
        a, b = max(0, nt[0]), min(n, nt[0] + nt[1])
        if b > a:
            k = b - a
            e[a:b] += np.minimum(1, np.arange(k) / (0.02 * SR)) * np.minimum(1, np.arange(k, 0, -1) / (0.04 * SR)) * nt[3] * \
                (1 + 1.6 * np.exp(-np.arange(k) / (0.025 * SR)))
    x = np.resize(bp(white(1 << 17, r), lo, hi, 1), n)
    return x / (np.sqrt(np.mean(x ** 2)) + 1e-9) * e * level


REED = np.array([1, 0.035, 0.5, 0.05, 0.3, 0.09, 0.17, 0.09, 0.1, 0.07, 0.06, 0.045, 0.035, 0.025, 0.018])
REED_HIGH = np.array([1, 0.13, 0.3, 0.1, 0.13, 0.07, 0.05, 0.035, 0.022, 0.014])
FLUTE = np.array([1, 0.42, 0.18, 0.07, 0.035, 0.018, 0.01])
HORN = np.array([0.8, 1.0, 0.8, 0.56, 0.4, 0.27, 0.18, 0.12, 0.08, 0.055, 0.038, 0.026, 0.018, 0.012])
BRASS = np.array([0.62, 0.86, 1.0, 0.95, 0.82, 0.7, 0.58, 0.48, 0.4, 0.33, 0.27, 0.22, 0.18, 0.15, 0.12, 0.1, 0.08, 0.065, 0.05, 0.04, 0.03, 0.024])
BASSOON = np.array([0.35, 0.7, 1.0, 0.85, 0.5, 0.32, 0.22, 0.2, 0.17, 0.1, 0.07, 0.05, 0.035, 0.025])


def winds(n, notes, kind='clarinet', players=1, centre=0.0, seed='', spread=0.25):
    r = seeded(kind + seed)
    jit = white(1 << 16, r)
    out = np.zeros((n, 2), np.float32)
    for p in range(players):
        x = np.zeros(n)
        off = r.normal(0, 3.5) if players > 1 else 0.0
        for nt in notes:
            i0, ln, m, v = nt[:4]
            o = nt[4] if len(nt) > 4 else {}
            f0 = note(m)
            if kind == 'clarinet':
                u = np.clip((m - 62) / 12, 0, 1)
                co = np.zeros(15)
                co += REED * (1 - u)
                co[:10] += REED_HIGH * u
                a = (0.028, 0.055, 0.5 + 0.2 * v, 0.72 + 0.24 * v, 4.8, 2.0, 0.02, 0.5, 5, 0.012)
            elif kind == 'flute':
                co = FLUTE
                a = (0.05, 0.08, 0.62, 0.8 + 0.2 * v, 5.1, 9.0, 0.09, 0.22, 8, 0.02)
            elif kind == 'bassoon':
                co = BASSOON
                a = (0.025, 0.05, 0.6, 0.72 + 0.24 * v, 4.6, 3.0, 0.02, 0.4, 6, 0.012)
            elif kind == 'horn':
                co = HORN
                a = (0.07, 0.13, 0.4, 0.56 + 0.4 * v, 4.4, 3.5, 0.03, 0.6, 28, 0.03)
            else:
                co = BRASS
                a = (0.035, 0.08, 0.5, 0.66 + 0.33 * v, 4.8, 4.5, 0.03, 0.5, 22, 0.018)
            K = max(1, min(len(co), int(NYQ / f0)))
            co = co[:K] / np.sqrt((co[:K] ** 2).sum())
            atk, rel, dark, bright, vr, vd, vam, vdel, scoop, st_ = a
            atk = o.get('attack', atk * (1.35 - 0.6 * v)) * r.uniform(0.85, 1.2)
            _blown(x, i0 + int(r.uniform(0, 0.014 if players > 1 else 0.003) * SR), ln, f0, v ** 1.3 * r.uniform(0.9, 1.1), atk, o.get('release', rel),
                   co.astype(float), dark, min(bright, 0.985), vr * r.uniform(0.93, 1.07), vd, vam, vdel, r.uniform(0, TAU), off + r.normal(0, 1.5),
                   scoop * r.uniform(0.6, 1.2), st_, r.uniform(0.3, 0.9), r.uniform(0, TAU), o.get('swell', 0.1), r.random(), jit)
        if kind in ('clarinet', 'flute', 'bassoon'):
            x += _breath(n, r, notes, *{'clarinet': (900, 4200, 0.006), 'flute': (700, 5200, 0.02), 'bassoon': (500, 2600, 0.006)}[kind])
        if kind == 'clarinet':
            x = eq(x, ('peak', 1500, 2.5, 1.2), ('high', 5000, -5, 0.7))
        elif kind == 'horn':
            x = eq(lp(x, 2600, 1), ('peak', 420, 3.0, 1.0))
        elif kind == 'brass':
            x = eq(x, ('peak', 560, 2.5, 1.0), ('peak', 1250, 2.0, 1.2), ('high', 5200, -5, 0.7))
        c = centre + (spread * (p / (players - 1) * 2 - 1) if players > 1 else 0)
        out += pan(x, c).astype(np.float32)
    return out / math.sqrt(players) * 0.35


VOWELS = {'oo': ((330, 90, 1.0), (760, 110, 0.32), (2500, 200, 0.05), (3300, 250, 0.03)),
          'ah': ((700, 130, 1.0), (1150, 150, 0.62), (2750, 220, 0.2), (3500, 280, 0.12)),
          'oh': ((470, 110, 1.0), (880, 120, 0.45), (2600, 220, 0.09), (3300, 260, 0.06))}


def choir(n, notes, vowel='ah', singers=9, seed=''):
    """Many throats, one breath: each singer has a slightly different mouth and vibrato."""
    r = seeded('choir' + vowel + seed)
    L = [np.zeros(n) for _ in range(5)]
    for nt in notes:
        i0, ln, m, v = nt[:4]
        f0 = note(m)
        for s in range(singers):
            sh = r.uniform(0.94, 1.08) * (1.0 if m < 60 else 1.12)
            K = max(1, min(48, int(9000 / f0)))
            k = np.arange(1, K + 1)
            fk = k * f0
            env = sum(g / np.sqrt(1 + ((fk - f * sh) / (b * 0.9)) ** 2) for f, b, g in VOWELS[vowel]) + 0.05 * (fk < 600 * sh)
            a = env / k ** 0.75 / (1 + (fk / 5200) ** 4)
            x = np.arange(1024) / 1024
            tab = (a[:, None] * np.sin(TAU * k[:, None] * x + r.uniform(0, TAU, K)[:, None])).sum(0)
            tab /= np.sqrt(np.mean(tab ** 2))
            tab = np.append(tab, tab[0])
            _bowed(L[s % 5], i0 + int(r.uniform(0, 0.07) * SR), ln, f0, v ** 1.2 / math.sqrt(singers), r.uniform(0.16, 0.3), r.uniform(0.25, 0.45),
                   r.uniform(4.8, 5.9), r.uniform(14, 26), r.uniform(0.15, 0.4), r.uniform(0, TAU), r.normal(0, 8), r.uniform(0.3, 1.0), r.uniform(0.9, 2),
                   r.uniform(0, TAU), r.uniform(0, TAU), tab, r.random(), 0.12, r.uniform(-30, 0), 0.05)
    out = np.zeros((n, 2), np.float32)
    for g in range(5):
        out += pan(L[g], -0.7 + 0.35 * g).astype(np.float32)
    return out / math.sqrt(5) * 0.35


# ---------------------------------------------------------------- drums and bells

def place_at(out, x, i):
    if i < 0:
        x, i = x[-i:], 0
    k = min(len(x), len(out) - i)
    if k > 0:
        out[i:i + k] += x[:k]


def one(kind, r, m=None, v=0.8):
    """A single stroke. v changes the tone, not only the level."""
    if kind == 'timpani':
        f = note(m)
        n = N(2.6)
        rat = np.array([1.0, 1.504, 1.99, 2.44, 2.9, 0.62, 3.4])
        a = np.array([1.0, 0.55 * v + 0.12, 0.42 * v, 0.24 * v, 0.14 * v, 0.24, 0.07 * v])
        x = modal(n, f * rat * (1 + 0.004), a, np.array([2.3, 1.9, 1.5, 1.1, 0.8, 0.28, 0.6]), r, phase=0)
        x += 0.5 * lp(white(n, r), 260 + 500 * v, 2) * hit_env(n, 0.002, 0.016) * v
        return pan(x, 0.15) * 0.5
    if kind == 'bass':
        n = N(2.0)
        t = T(n)
        ph = TAU * np.cumsum(36.7 + 32 * np.exp(-t / 0.05)) / SR
        x = np.sin(ph) * hit_env(n, 0.004, 0.24, 0.55, 0.3)
        x += 0.2 * modal(n, [92, 131, 168], [1, 0.6, 0.4], [0.5, 0.36, 0.28], r, attack=0.004)
        x += 0.34 * lp(white(n, r), 210 + 380 * v, 2) * hit_env(n, 0.003, 0.022)
        return pan(sat(x, 1.2), 0.0)
    if kind == 'taiko':
        n = N(1.2)
        t = T(n)
        f = m or 73.42
        k = (73.42 / f) ** 0.6                                          # the smaller drum speaks and dies faster
        ph = TAU * np.cumsum(f * (0.92 + 0.08 * np.exp(-t / 0.11) + 0.44 * np.exp(-t / (0.026 * k)))) / SR      # the skin sags as it rings
        x = np.sin(ph) * hit_env(n, 0.0025, 0.095 * k, 0.17 * k, 0.25)
        x += 0.36 * modal(n, f * np.array([1.59, 2.14, 2.65, 3.16, 3.6]), [1, 0.8, 0.5, 0.4, 0.3], np.array([0.3, 0.24, 0.19, 0.15, 0.12]) * k, r)
        x += (0.18 + 0.42 * v) * bp(white(n, r), 260, 2300, 1) * hit_env(n, 0.0008, 0.011)
        return pan(sat(x * 0.9, 1.4), 0.0)
    if kind == 'frame':
        n = N(0.7)
        t = T(n)
        ph = TAU * np.cumsum((m or 146.8) * (1 + 0.2 * np.exp(-t / 0.02))) / SR
        x = np.sin(ph) * hit_env(n, 0.002, 0.07, 0.14, 0.25)
        x += 0.3 * modal(n, (m or 146.8) * np.array([1.6, 2.2, 2.9, 3.7]), [1, 0.8, 0.5, 0.4], [0.17, 0.13, 0.1, 0.08], r)
        x += (0.15 + 0.4 * v) * bp(white(n, r), 700, 4200, 1) * hit_env(n, 0.0006, 0.007)
        return pan(x * 0.8, 0.0)
    if kind == 'rim':
        n = N(0.16)
        x = resonate(contact(n, 0.5, r, 0.4), [430, 820, 1490, 2250], [1, 0.8, 0.5, 0.25], [0.07, 0.05, 0.035, 0.025])
        return pan(norm(x) * 0.6, 0.0)
    if kind == 'snare':
        n = N(0.5)
        x = modal(n, [168, 236, 331], [1, 0.6, 0.3], [0.16, 0.12, 0.09], r)
        w = bp(white(n, r), 900, 6500, 1) * hit_env(n, 0.001, 0.045, 0.09, 0.3)
        return pan(sat(0.7 * x + 0.5 * v * w / np.abs(w).max(), 1.3), 0.0)
    if kind == 'anvil':
        n = N(1.5)
        f = (m or 1174.66) * r.uniform(0.998, 1.002)                     # D, A, D, F and harder iron above
        rat = np.array([1, 1.0031, 1.494, 2.016, 2.39, 3.39, 4.08, 5.1])
        a = np.array([1, 0.6, 0.55, 0.62, 0.34, 0.22, 0.13, 0.07]) * (0.6 + 0.4 * v)
        x = resonate(contact(n, 0.35, r, 0.3), f * rat, a / np.sqrt(1 + (f * rat / 3300) ** 3), np.array([1.1, 1.0, 0.7, 0.55, 0.42, 0.3, 0.2, 0.14]))
        x = norm(x) + 0.35 * norm(resonate(contact(n, 1.0, r, 0.3), [220, 349.2, 587.3], [1, 0.7, 0.4], [0.16, 0.12, 0.08]))
        return pan(x * 0.6, 0.0)
    if kind == 'triangle':
        n = N(2.0)
        f = np.array([2210, 3480, 4120, 5230, 6480, 7650.0])
        x = modal(n, np.concatenate([f, f * 1.0013]), np.tile([0.6, 0.8, 0.5, 0.45, 0.25, 0.14], 2), np.tile([1.8, 1.6, 1.4, 1.1, 0.8, 0.6], 2), r, attack=0.0008)
        return pan(x * 0.12, 0.3)
    raise ValueError(kind)


def drums(n, kind, hits, seed='', centre=0.0, bank=6):
    """hits: (sample, velocity[, pitch]). A few different strokes per dynamic, never the same twice in a row."""
    r = seeded('drum ' + kind + seed)
    out = np.zeros((n, 2))
    made = {}
    last = {}
    for h in hits:
        i0, v = h[0], h[1]
        m = h[2] if len(h) > 2 else None
        lv = round(min(1, max(0.2, v)) * 4) / 4
        key = (m, lv)
        if key not in made:
            made[key] = [one(kind, r, m, lv) for _ in range(bank)]
        k = (last.get(key, 0) + 1 + r.integers(0, bank - 1)) % bank
        last[key] = k
        p = centre + (h[3] if len(h) > 3 else 0)
        x = made[key][k] * v ** 1.35 * r.uniform(0.93, 1.07)
        if p:
            x = x * np.array([min(1, 1 - p), min(1, 1 + p)])
        place_at(out, x, i0 + int(r.normal(0, 0.0025) * SR))
    return out.astype(np.float32)


def sleigh(n, hits, seed=''):
    from materials import jingle
    r = seeded('sleigh' + seed)
    bank = [jingle(r) for _ in range(9)]
    out = np.zeros((n, 2))
    for i0, v in hits:
        place_at(out, bank[r.integers(9)] * v ** 1.2 * r.uniform(0.85, 1.1), i0 + int(r.normal(0, 0.004) * SR))
    return lp(out, 9000, 1).astype(np.float32)


def cymbal(n, swells, seed=''):
    """Soft mallets rolling up a cymbal: (start, peak, end, level)."""
    r = seeded('cymbal' + seed)
    x = shaped(1 << 18, r, [(200, -34), (500, -16), (1200, -8), (3000, 0), (6000, -2), (10000, -8), (16000, -26)], 2)
    f = np.exp(r.uniform(np.log(380), np.log(7500), 90))
    m = np.zeros((1 << 18, 2))
    t = np.arange(1 << 18) / (1 << 18)
    for k in f:
        c = round(k * (1 << 18) / SR)
        m += pan(np.sin(TAU * c * t + r.uniform(0, TAU)) * (1200 / (1200 + k)), r.uniform(-0.6, 0.6)) * r.uniform(0.3, 1)
    x = x + 0.6 * m / np.sqrt(np.mean(m ** 2))
    out = np.zeros((n, 2))
    for a, b, c, g in swells:
        k = c - a
        u = np.arange(k)
        e = np.where(u < b - a, (u / max(1, b - a)) ** 2.4, np.exp(-(u - (b - a)) / (0.55 * SR)))
        e *= np.minimum(1, (k - u) / (0.1 * SR))
        s = np.roll(x, int(r.integers(1 << 18)), 0)[:k] if k <= (1 << 18) else np.resize(x, (k, 2))
        o = lp(s, 900, 1) * (1 - e[:, None]) + s * e[:, None]                  # it brightens as it opens
        place_at(out, o * (e * g)[:, None], a)
    return (out * 0.12).astype(np.float32)
