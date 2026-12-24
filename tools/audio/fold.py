"""The Worldfold Snowball: a valley folded like paper, five winters inside it, and one note.

`python fold.py` makes all of them, `python fold.py rise note` a few, `python fold.py --sheet` draws them to shots/sound
(with names behind it, only those).
They keep time with the picture, so every beat stands at a fixed second after the start of its file; tails run on underneath the
next one. How loud each is against the others is decided here too: it prints the lines for levels.js.
"""
import json
import os
import sys

import dsp  # before numpy: it keeps every process to one thread
import numpy as np

from dsp import (N, SR, T, TAU, bent, bp, contact, convolve, curve, db, drift, eq, fade, grains, hit_env, hp, lev, limit, loudness, lp, modal,
                 norm, note, pan, place, resonate, room, sat, scurve, seeded, shaped, st, stick_slip, svf, white, width)
from materials import (chunks, crunch, crystal, ice_chirp, ice_tick, lumps, place_in, powder, rubble, squeak, stone_hit, thump, weight, whumpf, wood_hit)

# How loud the loudest fifth of a second is when the game plays it with v = 1 (a thrown snowball is about -12); form and leave are heard
# together with the music, everything after them in silence.
LOUD = {'form': -15.5, 'leave': -18.5, 'flake': -24.0, 'crease': -15.0, 'rise': -11.5, 'days': -12.0, 'moments': -16.0, 'strike': -8.3, 'away': -12.0, 'breath': -17.0,
        'note': -14.0, 'light': -16.0, 'open': -11.4, 'hiss': -18.4, 'fall': -11.0, 'blow': -5.5}
CREASES = (1.14, 1.276, 1.412, 1.549, 1.685, 1.821)
DAYS = (0.0, 0.72, 1.32, 1.80, 2.18)
THUDS = (0.359, 0.484, 0.608, 0.733, 0.858, 0.983)                             # fold.js, back(): when each sheet lies flat


def rms(x):
    return np.sqrt(np.mean(np.square(x))) + 1e-12


class Lay:
    """Layers, each set by how loud it is (dB against the others)."""

    def __init__(self, dur):
        self.n = N(dur)
        self.y = np.zeros((self.n, 2))

    def add(self, x, d=0.0, at=0.0, p=0.0, win=0.05):
        place(self.y, lev(x, d, win), at, 1.0, p)
        return self


# ---------------------------------------------------------------- the materials of the fold

_halls = {}


def cathedral(kind='snow'):
    """The room inside the folded valley. snow: soft and dark, six seconds. ice: the same walls, frozen over."""
    if kind not in _halls:
        r = seeded('worldfold ' + kind)
        early = [(r.uniform(0.03, 0.21), r.uniform(0.02, 0.09) * (1 if r.random() > 0.5 else -1), r.uniform(-1, 1), 3800) for _ in range(16)]
        t60 = [5.6, 6.2, 6.0, 5.4, 4.4, 3.2, 2.0, 1.0, 0.5] if kind == 'snow' else [2.0, 3.0, 4.6, 5.6, 5.8, 5.2, 3.8, 2.0, 0.9]
        _halls[kind] = room(r, t60, 6.0, 0.02, 0.07, -1.4 if kind == 'snow' else 0.0, 0.0, early)
    return _halls[kind]


def ring_in(x, wet, kind='snow', low=110):
    """x with the hall behind it; wet may be a curve: how much of each moment goes out into the room."""
    x = st(x)
    s = x * (wet[:, None] if np.ndim(wet) else wet)
    w = convolve(hp(s, low, 1), cathedral(kind), False)
    return x + w


def paper(n, r, count, dens, size=1.0, dry=0.55, spread=0.7):
    """Paper giving way: fibres snapping in crowds, heard through the sheet itself. size 1: a page; 30: a valley."""
    f = (1300 / size ** 0.45, 9500 / size ** 0.3)
    g = grains(n, r, count, dens, f, (0.6, 1.7), 1.12, 40, spread, 1.6, -0.8, 0.45, follow=0.45)
    k = 44
    fr = np.exp(r.uniform(np.log(260 / size ** 0.5), np.log(6200 / size ** 0.25), k))
    a = (fr / 1000) ** -0.3 * r.uniform(0.2, 1, k)
    t60 = 0.030 * size ** 0.45 * (fr / 1000) ** -0.4
    sheet = np.stack([resonate(g[:, c], fr * (1 + 0.013 * c), a * r.uniform(0.6, 1.2, k), t60) for c in range(2)], 1)
    return norm(dry * g / rms(g) + sheet / rms(sheet))


def bend(n, r, env, size=30.0):
    """A sheet as large as a hillside being bent: it bellies out and snaps back, slowly, and booms while it does."""
    x = shaped(n, r, [(20, -10), (45, 0), (130, -3), (420, -13), (1500, -30), (6000, -60)], 2)
    flap = np.clip(0.25 + 1.1 * drift(n, r, 9), 0, 2) ** 1.7 + 0.5 * np.clip(drift(n, r, 23), 0, 1) ** 2
    y = x * (flap * env)[:, None]
    fr = np.sort(np.exp(r.uniform(np.log(52), np.log(620), 22)))
    ring = np.stack([resonate(y[:, c], fr * (1 + 0.01 * c), (fr / 52) ** -0.6, 0.28 * (fr / 100) ** -0.5) for c in range(2)], 1)
    return norm(y / rms(y) + 0.9 * ring / rms(ring))


def nail(n, r, env, tone, rib):
    """A fingernail along a crease: hard and smooth, it hums on the fibres it runs over."""
    x = stick_slip(n, r, rib, 0.22, 0.7, 0.06, 0.0002) * env
    h = white(n, r) * env
    h = svf(h, np.minimum(tone * 1.7, 11000), 0.9, 'bp')
    a = svf(x, np.minimum(tone, 9000), 5.5, 'bp') + 0.5 * svf(x, np.minimum(tone * 2.3, 12000), 4.0, 'bp')
    return st(norm(a / rms(a) + 0.2 * h / rms(h)))


def groan(n, r, rate, env, f=(46, 700), modes=20, t60=0.16):
    """Frozen ground and old roots under more weight than they have ever borne."""
    x = stick_slip(n, r, rate, 0.2, 0.6, 0.04, 0.0014) * env * (0.55 + 0.6 * np.clip(drift(n, r, 6), -0.8, 1))
    fr = np.exp(np.linspace(np.log(f[0]), np.log(f[1]), modes)) * r.uniform(0.92, 1.08, modes)
    a = (fr / f[0]) ** -0.5 * r.uniform(0.35, 1, modes)
    y = [resonate(x, fr * r.uniform(0.985, 1.015, modes), a * r.uniform(0.6, 1.2, modes), t60 * (fr / f[0]) ** -0.35) for _ in range(2)]
    return norm(sat(norm(np.stack(y, 1)), 1.8))


def glass(n, f, r, t60=2.5, soft=0.02, bright=1.0, beat=0.8):
    """A thin bowl, touched. Each tone is a pair a hair apart, and the pair leans the other way in the other ear."""
    rat = np.array([1, 2.0, 2.76, 4.07, 5.41, 7.2])
    a = np.array([1, 0.20, 0.26, 0.10, 0.09, 0.03]) * np.array([1, 1, bright, bright, bright, bright])
    t = t60 * np.array([1, 0.6, 0.45, 0.28, 0.18, 0.1])
    out = []
    for s in (0.0, 0.5):
        y = modal(n, f * rat, a, t, None, 0, soft * rat ** -0.5, np.zeros(6))
        out.append(y + modal(n, f * rat + beat * rat ** 0.5, a * 0.72, t * 0.94, None, 0, soft * rat ** -0.5, np.full(6, TAU * s * 0.5)))
    return norm(np.stack(out, 1))


def chirp(r, f, dur=0.09, dip=0.25):
    """One syllable of a small bird."""
    n = N(dur)
    t = T(n) / dur
    p = f * (1 + dip * np.sin(np.pi * t * r.uniform(0.8, 1.6) + r.uniform(0, 1.2)) + 0.03 * np.sin(TAU * r.uniform(28, 45) * T(n)))
    return np.sin(TAU * np.cumsum(p) / SR) * np.sin(np.pi * t) ** 1.3


# ---------------------------------------------------------------- the ten sounds

def form(r):
    """Snow packing, un-happening: footprints fill again, what flew apart comes together, higher and finer, into one sheet before the
    hand; and the sheet is creased six times (the times are those of foldform.js)."""
    m = Lay(2.6)
    n, whole, d = m.n, 1.03, 1.96
    k = N(whole)
    up = curve(k, [(0, 0.40), (0.5, 0.9), (0.8, 1.6), (whole, 3.0)], True)
    fine = grains(k, r, 6000, [(0, 1), (0.12, 0.62), (0.5, 0.2), (whole, 0.015)], (900, 4200), (1.4, 4.5), 1.7, 14, 0.95, 0.4, -1.5, fcurve=up[::-1])
    m.add(fade(fine[::-1], 0.05, 0.003), -4, 0, win=0.2)
    ice = grains(k, r, 420, [(0, 1), (0.4, 0.25), (whole, 0.03)], (2300, 5200), (9, 26), 1.5, 10, 0.9, 0.2, -2.5, fcurve=up[::-1])
    m.add(fade(ice[::-1], 0.1, 0.002), -11, 0, win=0.2)
    for i, at in enumerate((0.20, 0.44, 0.66, 0.86)):                                 # his own steps, taken back
        j = N(0.24)
        e = hit_env(j, 0.002, 0.055)
        x = crunch(j, r, 300, e, (420 + 160 * i, 3000 + 700 * i), (1, 3)) + 0.6 * squeak(j, r, curve(j, [(0, 130 + 30 * i), (0.24, 80 + 20 * i)]), e)
        m.add(fade(norm(x)[::-1], 0.02, 0.002), -6 + i, at - 0.24 + 0.05, 0.4 * (-1) ** i)
    # the sheet is there: a small dry snap, as when one takes a page by its corners
    m.add(paper(N(0.10), r, 130, [(0, 1), (0.02, 0.4), (0.1, 0)], 1.3), -4, whole)
    for i, at in enumerate(CREASES):
        j = N(0.17)
        L = j / SR
        s = scurve(j, [(0, 0.1), (0.045, 0.7), (0.10, 1), (0.13, 0.4), (L, 0)])          # the thumb runs out along the edge
        y = nail(j, r, s, curve(j, [(0, 1500 + 330 * i), (L, 3400 + 560 * i)], True), curve(j, [(0, 230 + 50 * i), (L, 620 + 110 * i)]))
        y = y + 1.0 * paper(j, r, 200, s ** 1.5, 1.0 - 0.06 * i)
        m.add(fade(y, 0.004, 0.02), -2.5 + 0.5 * i, at - 0.02, 0.5 * (-1) ** (i + 1))
        e = N(0.12)
        m.add(whumpf(e, r, hit_env(e, 0.002, 0.012), 2200 + 260 * i, 400, 0.012), -6 + 0.4 * i, at + 0.10, 0.3 * (-1) ** (i + 1))        # and the leaf lies down
        m.add(glass(N(0.4), note(('D6', 'E6', 'A6', 'D7', 'E7', 'A7')[i]), r, 0.5, 0.004, 0.4), -17, at + 0.10, 0.5 * (-1) ** i)
    m.add(thump(0.3, 150, 92, 0.02, 0.035, 0.004, 1.1), -7, d)
    m.add(paper(N(0.12), r, 90, [(0, 1), (0.03, 0.3), (0.12, 0)], 0.8), -5, d)
    m.add(glass(N(0.62), note('A6'), r, 0.9, 0.002, 0.5), -11, d + 0.004)
    return fade(ring_in(m.y, scurve(n, [(0, 0.04), (whole, 0.08), (d, 0.18), (2.6, 0.18)]), 'ice', 300), 0.004, 0.45)


def leave(r, q):
    """A breath on glass; the glass answers."""
    n = N(1.5)
    f = note(q)
    e = scurve(n, [(0, 0), (0.10, 1), (0.22, 0.42), (0.5, 0.1), (0.8, 0)])
    y = Lay(1.5)
    b = np.stack([sum(g * svf(white(n, r), f * k, 16, 'bp') for k, g in ((1, 1), (2, 0.35), (2.76, 0.4))) for _ in range(2)], 1)
    y.add(b * e[:, None], -3)
    y.add(bp(np.stack([white(n, r), white(n, r)], 1), 1400, 6500, 1) * (e ** 1.8 * (0.8 + 0.4 * drift(n, r, 30)))[:, None], -11)
    y.add(glass(n, f, r, 1.5, 0.07, 0.6, 1.3), -2, 0.03)
    return fade(ring_in(y.y, 0.16, 'ice', 400), 0.012, 0.6)


def flake(r):
    """Almost nothing: air making room for one crystal. At one second it touches the snow."""
    m = Lay(4.4)
    n, t0 = m.n, 1.0
    a = np.stack([svf(white(n, r), curve(n, [(0, 2100), (t0, 5200), (4.4, 5200)], True), 1.1, 'bp') for _ in range(2)], 1)
    sway = 0.55 + 0.45 * np.sin(TAU * 1.6 * T(n) - 1.2)
    a = a * (scurve(n, [(0, 0), (0.35, 0.7), (0.85, 1), (t0 - 0.02, 0.08), (t0 + 0.05, 0), (4.4, 0)]) * sway)[:, None]
    p = 0.5 * np.sin(TAU * 0.8 * T(n))
    m.add(a * np.stack([1 - p, 1 + p], 1), -17, win=0.2)
    for at, g in ((0.22, -26), (0.51, -25), (0.74, -23)):
        m.add(ice_tick(r, r.uniform(5200, 7400), 0.05, 0.6), g, at, r.uniform(-0.5, 0.5))
    m.add(ice_tick(r, 3500, 0.07, 0.5), -11, t0)
    m.add(paper(N(0.09), r, 26, [(0, 1), (0.02, 0.4), (0.09, 0)], 0.6), -15, t0 + 0.003)
    m.add(glass(N(3.3), note('A6'), r, 3.0, 0.0012, 1.0, 0.9), 0, t0)
    m.add(glass(N(3.3), note('E7'), r, 1.9, 0.02, 0.3, 1.4), -13, t0 + 0.02)
    m.add(glass(N(3.3), note('D6'), r, 3.4, 0.10, 0.2, 0.6), -12, t0 + 0.03)
    return fade(ring_in(m.y, 0.34, 'ice', 500), 0.03, 1.1)


def crease(r):
    """Six fingernails set off from one point and run to the horizon; the ice rings behind them."""
    m, ice = Lay(2.9), Lay(2.9)
    n = m.n
    m.add(paper(N(0.1), r, 120, [(0, 1), (0.02, 0.5), (0.1, 0)], 0.9), -3)
    m.add(thump(0.35, 120, 58, 0.03, 0.05, 0.003, 1.3), -10)
    L = 0.74
    j = N(L)
    t = T(j)
    far = np.maximum(1, 1 + (t / 0.16) ** 2.2)                                       # metres, more or less: it runs off faster and faster
    for i, p in enumerate((0.0, 0.62, -0.62, 0.95, -0.95, 0.12)):
        k = 1 + 0.07 * (i - 2.5) / 2.5
        env = np.minimum(1, t / 0.012) * far ** -0.80 * np.clip((L - t) / 0.12, 0, 1) * (0.75 + 0.3 * drift(j, r, 26))
        tone = curve(j, [(0, 1500 * k), (0.15, 4300 * k), (L, 2500 * k)], True)       # up while it gathers speed, down as it leaves
        rib = curve(j, [(0, 70 * k), (0.16, 260 * k), (L, 620 * k)], True)
        y = nail(j, r, env, tone, rib) + 0.55 * paper(j, r, 300, env ** 1.4, 1.1, 0.7, 0.15)
        y = svf(norm(y), 14000 * far ** -0.30, 0.6)
        w = np.clip(t / 0.12, 0.1, 1) * p
        m.add(pan(y.mean(1), w), -3.5 if i else 0, 0.004 * i)
    for i in range(6):                                                                # and the cracks answer, one arm after another
        p = (-0.9, 0.7, -0.4, 0.95, 0.3, -0.7)[i]
        ice.add(ice_chirp(0.7, r, 300 + 70 * i, 7.0 + 3 * i, 5200), -5 - i, 0.08 + 0.085 * i, p)
    for i, q in enumerate(('A5', 'E6', 'D6', 'A6', 'E7', 'D7')):                      # the side branches spring off
        ice.add(glass(N(1.7), note(q), r, 1.8 - 0.12 * i, 0.003, 0.7, 1.1), -9 - 0.8 * i, 0.12 + 0.075 * i, 0.8 * (-1) ** i)
        for _ in range(3):
            ice.add(ice_tick(r, r.uniform(2800, 6200), 0.04), -13 - i, 0.1 + 0.09 * i + r.uniform(0, 0.07), r.uniform(-1, 1))
    return fade(ring_in(m.y, 0.07, 'ice', 400) + ring_in(ice.y, 0.36, 'ice', 260), 0.002, 1.2)


def rise(r):
    """A landscape is bent upright, sheet after sheet, and what was outdoors becomes a hall."""
    m = Lay(4.6)
    n, d = m.n, 2.4
    k = N(d)
    full = scurve(k, [(0, 0), (0.35, 0.42), (1.3, 1), (2.0, 0.85), (d, 0)])
    m.add(bend(k, r, full), -10, win=0.2)
    m.add(groan(k, r, curve(k, [(0, 7), (0.8, 15), (1.9, 27), (d, 11)], True), full), -6, win=0.2)
    m.add(groan(k, r, curve(k, [(0, 19), (1.2, 34), (d, 62)], True), full ** 1.5, (120, 1500), 16, 0.09), -10, 0.05, 0.3, win=0.2)
    f = curve(k, [(0, 31), (1.4, 40), (d, 55)], True)
    m.add(sat(np.sin(TAU * np.cumsum(f * (1 + 0.02 * drift(k, r, 4))) / SR) * full * (0.75 + 0.35 * drift(k, r, 5)), 1.6), -14, win=0.2)
    for i in range(6):                                                                # six sheets, one after another, from all sides
        at, p = 0.02 + 0.085 * i, (0.0, 0.8, -0.8, 0.45, -0.95, 0.95)[i]
        L = 1.55 - 0.06 * i
        j = N(L)
        env = scurve(j, [(0, 0), (0.03, 1), (0.22, 0.3), (0.5, 0.25), (L * 0.8, 0.8), (L, 0)]) * np.clip(0.55 + 0.7 * drift(j, r, 7), 0, 1.4)
        m.add(pan(paper(j, r, 1500, env ** 1.5, 9.0, 0.35, 0.3).mean(1), np.linspace(p, p * 0.45, j)), 0.5 - 0.3 * i, at)
        c = N(0.5)
        m.add(groan(c, r, curve(c, [(0, 60 + 9 * i), (0.5, 24)], True), hit_env(c, 0.004, 0.10), (90, 1900), 18, 0.13), -2, at, p)
        m.add(ice_chirp(0.7, r, 130 + 25 * i, 9 + 2 * i, 3200), -9, at + r.uniform(0.2, 0.5), -p)
        # its far edge comes home into the star of sky
        e = N(0.4)
        m.add(weight(0.6, r, 128 - 6 * i, 58 - 2 * i, 0.03, 0.05, 1.4, 0.10, 3), -4 + 0.3 * i, 1.79 + 0.08 * i, 0.4 * p)
        m.add(whumpf(e, r, hit_env(e, 0.004, 0.035), 2100, 160, 0.05), -4, 1.79 + 0.08 * i, 0.5 * p)
    s = N(4.0)                                                                        # loose snow leaves the sheets in thin curtains
    for p, at in ((-0.7, 0.35), (0.7, 0.7), (0.0, 1.1)):
        j = s - N(at)
        env = scurve(j, [(0, 0), (0.7, 1), (1.4, 0.7), (j / SR, 0)]) * np.clip(0.6 + 0.6 * drift(j, r, 3), 0.05, 1.4)
        w = powder(j, r, 5200, env, (1700, 7200), 0.25)
        m.add(width(w, 0.5), -12, at, p, win=0.2)
    m.add(lumps(k, r, 26, [(0, 0), (0.6, 1), (2.0, 0.6), (d, 0)], (0.4, 1.5)), -13, 0.2)
    # the room closes: the dry world goes, its echo stays; a bottle filling up with quiet
    hall = scurve(n, [(0, 0.02), (0.8, 0.07), (1.9, 0.34), (d, 0.5), (4.6, 0.5)])
    y = ring_in(m.y * scurve(n, [(0, 1), (1.3, 1), (d, 0.72), (4.6, 0.6)])[:, None], hall, 'snow', 130)
    hum = np.stack([svf(white(n, r), curve(n, [(0, 74), (2.3, 147), (4.6, 147)], True), 14, 'bp') for _ in range(2)], 1)
    y = y + lev(hum * scurve(n, [(0, 0), (1.6, 0.5), (2.35, 1), (4.4, 0), (4.6, 0)])[:, None], -10, 0.2)
    return fade(eq(y, ('low', 75, -3, 0.7), ('high', 1300, 5, 0.6))[:N(3.5)], 0.02, 1.2)


def days(r):
    """Five days, each a turn of one huge soft wheel: birds, crickets, frost. The fifth stops at noon."""
    d = 2.6
    m = Lay(d)
    n = m.n
    ends = DAYS[1:] + (2.86,)                                                         # the last one would have gone on
    for i, (at, to) in enumerate(zip(DAYS, ends)):
        L = to - at
        j = N(L * 1.35)
        k = 2 ** ((0, 2, 4.98, 7, 9.0)[i] / 12)                                       # D E G A B: a little higher every day
        w = 1 - 0.07 * i
        x = Lay(j / SR + 0.3)
        # the wheel: something as heavy as a hill, wrapped in snow, falls into its next notch
        x.add(weight(0.6, r, 88 * k, 39 * k, 0.03, 0.055 * w, 1.5, 0.10, 3), 0)
        x.add(wood_hit(r, 73.4 * 2 * k, 0.28, 0.9, 1.8), -7, 0.004)
        x.add(whumpf(N(0.4), r, hit_env(N(0.4), 0.004, 0.05 * w), 1500 * k, 220, 0.05), -7)
        x.add(wood_hit(r, 73.4 * 3 * k, 0.3, 0.7, 1.2), -15, L * 0.5, 0.3)            # and half a notch
        # morning: warm wind and birds
        q = N(L * 0.62)
        e = scurve(q, [(0, 0), (L * 0.2, 1), (L * 0.36, 0.6), (L * 0.62, 0)])
        wind = np.stack([svf(white(q, r), curve(q, [(0, 380 * k), (L * 0.25, 900 * k), (L * 0.6, 420 * k)], True), 1.5, 'bp') for _ in range(2)], 1)
        x.add(wind * (e * np.clip(1 + 0.6 * drift(q, r, 14), 0.2, 2))[:, None], -9, 0.02)
        for b in range((7, 6, 6, 5, 8)[i]):
            u = L * (0.10 + 0.34 * r.random() ** 0.8)
            f = r.choice([2900, 3500, 4300]) * r.uniform(0.94, 1.06) * k ** 0.4
            p = r.uniform(-0.95, 0.95)
            for c in range(r.integers(1, 4)):
                x.add(chirp(r, f * (1 - 0.06 * c), 0.055 * w * r.uniform(0.7, 1.5), r.uniform(-0.3, 0.35)), -17 - 2.0 * c + r.uniform(-4, 0), u + 0.07 * w * c, p)
        # evening: crickets
        q = N(L * 0.42)
        tq = T(q)
        for p, f, rate in ((-0.8, 4250, 31), (0.75, 4560, 34), (0.2, 4010, 28)):
            s = np.sin(TAU * f * k ** 0.25 * tq) * np.clip(np.sin(TAU * rate * k * tq), 0, 1) ** 1.5 * np.sin(np.pi * np.arange(q) / q) ** 0.8
            x.add(s, -21, L * 0.46, p, 0.05)
        # night: the cold comes down, and frost runs over everything
        q = N(L * 0.34)
        x.add(grains(q, r, 330, [(0, 0.1), (L * 0.25, 1), (L * 0.34, 0.2)], (2400, 6000), (5, 18), 1.4, 14, 0.9, 0.7, -2.0), -13, L * 0.68)
        x.add(glass(N(0.5), note('A6') * k ** 0.5, r, 0.6, 0.02, 0.5), -18, L * 0.74, (-0.5, 0.5, -0.3, 0.3, 0)[i])
        m.add(x.y, 0.7 * i - 2.8, at, win=0.05)
    y = ring_in(m.y, 0.13, 'snow', 160)
    since = np.interp(np.arange(n), np.array(DAYS + (2.86,)) * SR - 1, np.arange(6)) % 1
    y = y * (1 - 0.75 * np.clip((since - 0.90) / 0.09, 0, 1) ** 1.5)[:, None]                # a held breath before every notch
    # The light runs round the walls: the whole day turns once about the head, quicker each time.
    turn = np.interp(np.arange(n), np.array(DAYS + (2.86,)) * SR, np.arange(6))
    s = 0.35 * np.sin(TAU * turn)
    y = y * np.stack([1 - s, 1 + s], 1)
    x = y * scurve(n, [(0, 1), (2.32, 1), (2.592, 1.35), (d, 1.35)])[:, None]         # it leans into the stop
    return fade(x, 0.001, 0.005)


THROWS = ('throw_a', 'hurl_b', 'ice_grow_a', 'fire_whoosh_a', 'throw_c', 'freeze_a', 'hurl_a', 'gravity_open', 'throw_d', 'comet', 'ice_break_b',
          'fire_whoosh_c', 'throw_b', 'hurl_c', 'steam_a', 'ice_grow_c')


def moments(r):
    """Every throw of the fight, backwards: they leave their windows two by two, and where each of them stops, it hangs. The air between
    them grows thinner and thinner, until there is only a rim of glass left of it; one breath in, and they fall on him."""
    d, still, rush, hit = 1.32, 0.62, 1.17, 1.29                                      # seconds after 'said' (worldfold.js): the last one hangs, they start, they meet
    m = Lay(d)
    n = m.n
    for i, nm in enumerate(THROWS[:14]):
        end = 0.38 + 0.04 * (i // 2)
        x = fade(dsp.decode(os.path.join(dsp.OUT, nm + '.mp3'))[:N(0.8)], 0, 0.15)[::-1]                          # it ends where the throw began
        x = bent(x, 0.95 + 0.04 * (i // 2))
        x, t0 = (fade(x[max(0, len(x) - N(end)):], 0.10, 0), max(0, end - len(x) / SR))
        p = (0.95 - 0.12 * (i // 2)) * (-1) ** i
        m.add(fade(hp(x, 140, 2), 0, 0.012), -8 + 0.4 * (i // 2), t0, p, 0.05)
        m.add(ice_tick(r, 3000 + 260 * (i // 2) + 90 * (i % 2), 0.05, 0.4), -17, end, p)                          # and there it hangs
    q = N(rush)                                                                       # the stillness: air that narrows and climbs until it is almost a tone
    e = scurve(q, [(0, 0), (0.25, 0.5), (still, 0.8), (0.95, 0.5), (rush, 0.35)])
    air = np.stack([svf(white(q, r), curve(q, [(0, 520), (still, 2100), (rush, 4700)], True), 1.2 + 9 * T(q) / rush, 'bp') for _ in range(2)], 1)
    m.add(air * e[:, None], -12, 0, win=0.2)
    e = scurve(q, [(0, 0), (0.3, 0), (0.8, 0.7), (rush - 0.02, 1), (rush, 0.9)])
    rim = np.stack([sum(g * np.sin(TAU * np.cumsum(np.full(q, 2349.0 * k + b * s) * (1 + 0.006 * T(q))) / SR) for k, g, b in ((1, 1, 1.4), (2.76, 0.16, 2.3), (0.5, 0.25, 0.7))) for s in (0, 1)], 1)
    m.add(rim * (e * (1 + 0.25 * drift(q, r, 9)))[:, None], -15, 0, win=0.2)
    k = N(hit - 0.03)                                                                 # one breath in, and then for an instant nothing at all
    e = np.exp(np.linspace(-15.0, 0, k))
    air = np.stack([svf(white(k, r), curve(k, [(0, 420), (0.9, 900), (hit - 0.03, 3600)], True), 0.9, 'bp') for _ in range(2)], 1)
    m.add(fade(air * e[:, None], 0.01, 0.006), 0)
    m.add(fade(grains(k, r, 2600, e, (1300, 5200), (1, 4), 1.6, 12, 0.95, 0.4, -1.8), 0.01, 0.006), -5)
    y = ring_in(m.y, 0.10, 'ice', 300)[:n]
    return y * np.interp(np.arange(n), np.array([0, hit - 0.034, hit - 0.022, d]) * SR, [1, 1, 0, 0])[:, None]


def strike(r):
    """All of them in one instant: one deep clean blow, and everything that was ice is glass and bursts."""
    b = Lay(2.6)
    j = b.n
    b.add(weight(1.6, r, 112, 36, 0.05, 0.20, 1.9, 0.42, 6, 0.004), 5)
    b.add(thump(1.5, 58, 26, 0.09, 0.42, 0.003, 1.3), 1)
    b.add(whumpf(j, r, hit_env(j, 0.002, 0.045, 0.16), 2600, 170, 0.05), 0)
    g = Lay(2.6)
    g.add(contact(N(0.02), 0.25, r, 0.1), -9, 0)
    for i, q in enumerate(('D6', 'A5', 'E6', 'D7', 'A6', 'E7', 'B7')):                # the giants: seven bowls struck too hard, all in one
        g.add(glass(N(2.2), note(q) * r.uniform(0.985, 1.015), r, 1.5 - 0.12 * i, 0.0008, 1.6, 3.0), -5 - 0.9 * i, 0.0015 * i, (0, -0.7, 0.7, -0.4, 0.45, -0.95, 0.95)[i])
    g.add(grains(j, r, 420, [(0, 1), (0.03, 0.55), (0.12, 0.2), (0.5, 0.04), (1.2, 0)], (1900, 8200), (14, 60), 1.6, 10, 1.0, 0.4, -1.5), -1, 0.001)      # and the large clear splinters
    for i in range(16):
        g.add(ice_tick(r, r.uniform(2400, 7600), r.uniform(0.04, 0.12), 0.7), -11 - 0.5 * i, 0.03 + 0.5 * r.random() ** 1.6, r.uniform(-1, 1))
    y = ring_in(b.y, 0.16, 'snow', 90)
    y = y + lev(ring_in(g.y, 0.30, 'ice', 400), loudness(y, 0.05) - dsp.REF - 7.5)
    return fade(sat(norm(y, 0.95), 1.25), 0.0004, 1.1)


def breath(r):
    """The white runs together into the ball: a breath in, through the lips, and closed with a touch of glass."""
    end = 0.35
    k, n = N(end), N(0.75)
    m = Lay(0.75)
    e = scurve(k, [(0, 0), (0.06, 0.25), (0.26, 0.85), (end - 0.02, 1), (end, 0)])
    f = curve(k, [(0, 380), (0.2, 1100), (end, 5200)], True)
    air = np.stack([svf(white(k, r), f, 1.6, 'bp') + 0.5 * svf(white(k, r), np.minimum(f * 2.4, 12000), 2.0, 'bp') for _ in range(2)], 1)
    w = np.linspace(1.5, 0.0, k)[:, None]                                             # from everywhere into one point
    air = air.mean(1, keepdims=True) + (air - air.mean(1, keepdims=True)) * w
    m.add(air * e[:, None], 0)
    s = paper(k, r, 420, e ** 1.5, 1.2, 0.5, 0.9)
    m.add(s.mean(1, keepdims=True) + (s - s.mean(1, keepdims=True)) * w, -9)
    m.add(ice_tick(r, 4700, 0.03, 0.4), -13, end)
    m.add(glass(N(0.38), note('D7'), r, 0.45, 0.001, 0.4), -12, end)
    return fade(m.y, 0.004, 0.2)


def light(r):
    """A light runs out along six frozen lines: every side branch it passes answers, farther and farther off."""
    m = Lay(1.7)
    k = N(0.62)
    t = T(k)
    for i, p in enumerate((0.0, 0.62, -0.62, 0.95, -0.95, 0.12)):
        for c, d in enumerate((2.5, 4.5, 7, 10, 14, 19, 25, 33, 43, 56, 72, 92, 118)):  # metres; worldfold.js, dawn(): 1.5 + 30 s + 1500 s^3
            s = np.roots([1500, 0, 30, 1.5 - d])
            at = 0.03 + float(s[np.abs(s.imag) < 1e-6].real.max()) + 0.004 * i + r.uniform(0, 0.006)
            v = -20 * np.log10(1 + d / 16) - 6 - (0 if i == c % 6 else 3.5)
            x = glass(N(0.6), (2050 + 210 * c) * r.uniform(0.96, 1.04), r, 0.42, 0.0008, 0.9, 2.0) if (c + i) % 3 == 0 else ice_tick(r, (2300 + 330 * c) * r.uniform(0.92, 1.08), 0.045, 0.5)
            m.add(x, v, at, p * min(1, d / 12))
    e = scurve(k, [(0, 0), (0.05, 0.8), (0.18, 1), (0.42, 0.45), (0.62, 0)])
    air = np.stack([svf(white(k, r), curve(k, [(0, 1700), (0.3, 5200), (0.62, 9000)], True), 3.0, 'bp') for _ in range(2)], 1)
    m.add(width(air, 1.4) * (e * (0.7 + 0.5 * drift(k, r, 24)))[:, None], -13, 0, win=0.2)
    return fade(ring_in(m.y, 0.34, 'ice', 600)[:m.n], 0.003, 0.7)


def hiss(r):
    """The powder the sheets drove before them runs out over the valley, on all sides, and lies down."""
    n = N(4.4)
    t = T(n)
    m = Lay(4.4)
    e = scurve(n, [(0, 0), (0.10, 0.6), (0.38, 1), (1.1, 0.55), (2.3, 0.2), (3.4, 0.05), (4.4, 0)])
    far = curve(n, [(0, 11000), (0.5, 9000), (1.4, 5200), (2.6, 2900), (4.4, 1500)], True)      # the air takes the high notes, the farther the more
    x = np.stack([hp(svf(white(n, r), far, 0.6), 900, 1) for _ in range(2)], 1) * np.clip(1 + 0.35 * np.stack([drift(n, r, 7), drift(n, r, 7)], 1), 0.3, 1.8)
    m.add(x * e[:, None], 0, win=0.2)
    m.add(svf(powder(n, r, 16000, e, (1700, 8000), 0.12), far, 0.6), -2, win=0.2)
    for i in range(14):
        u = 0.3 + 3.2 * r.random()
        m.add(ice_tick(r, r.uniform(3400, 7000), 0.05, 0.4), -25 - 3 * u, u, r.uniform(-1, 1))
    w = np.interp(t, [0, 0.6, 1.8, 4.4], [0.3, 1.0, 1.9, 2.1])[:, None]               # it leaves on every side at once
    y = m.y.mean(1, keepdims=True) + (m.y - m.y.mean(1, keepdims=True)) * w
    return fade(ring_in(y, 0.05, 'snow', 500)[:n], 0.02, 1.5)


def away(r):
    """The whole world goes past your head and into one point. Not a sound after it."""
    d = 0.9
    src = N(3.4)
    w = Lay(3.4)

    def take(nm, a=0.0, ln=3.4, rate=1.0):
        x = dsp.decode(os.path.join(dsp.OUT, nm + '.mp3'))[N(a):]
        return bent(np.concatenate([x, np.zeros((max(0, N(ln * rate) - len(x)), 2))])[:N(ln * rate)], rate)
    # everything the valley is made of, all at once
    w.add(take('wind_loop', 1.0), -1, win=0.4).add(take('roll_loop', 0.5), -3, win=0.4).add(take('collapse_b'), -3, 0.4).add(take('bell_a', 0.0, 3.0), -9, 0.3)
    w.add(take('fire_loop', 1.0), -11, win=0.4)
    at = 0.1
    names = ('wood_a', 'stone_c', 'ice_break_a', 'tile_b', 'wood_break_a', 'step_snow_b', 'glass_c', 'hit_snow_a', 'metal_b', 'wood_d', 'ice_break_c', 'stone_e', 'wood_break_c')
    while at < 3.2:
        w.add(take(str(r.choice(names)), 0, 0.5), -7 + r.uniform(-4, 1), at, r.uniform(-0.9, 0.9))
        at += r.uniform(0.05, 0.12)
    w.add(paper(src, r, 5000, np.ones(src), 4.0, 0.5, 0.9), -5, win=0.2)
    w.add(powder(src, r, 9000, np.ones(src)), -8, win=0.2)
    x = w.y
    # one pass over it, faster and faster: what shrinks to a point sounds smaller and higher until it is a grain of dust
    n = N(d)
    end = 0.70
    k = N(end)
    speed = curve(k, [(0, 0.6), (0.28, 1.0), (0.46, 2.8), (0.60, 7.5), (end, 16.0)], True)
    pos = np.cumsum(speed)
    pos = np.minimum(pos * min(1, (src - 2) / pos[-1]), src - 2)
    wide = np.interp(np.arange(k), np.array([0, 0.28, 0.40, 0.56, end]) * SR, [0.6, 1.5, 1.3, 0.4, 0.0])
    y = np.zeros((k, 2))
    over = 6                                                                          # read finely, then filter, or the fast part would fold back
    soft = np.stack([x[:, c] for c in range(2)], 1)
    fine = np.interp(np.arange(k * over) / over, np.arange(k), pos)
    for c in range(2):
        z = np.interp(fine, np.arange(src), soft[:, c])
        z = dsp.signal.sosfiltfilt(dsp.signal.butter(8, 15000, 'low', fs=SR * over, output='sos'), z)
        y[:, c] = z[::over]
    y = y.mean(1, keepdims=True) + (y - y.mean(1, keepdims=True)) * wide[:, None]
    loud = curve(k, [(0, 0.05), (0.12, 0.3), (0.29, 1.0), (0.38, 0.75), (0.52, 0.42), (0.64, 0.22), (end, 0.03)], True)
    y = y / rms(y) * loud[:, None]
    low = svf(y, curve(k, [(0, 30), (0.28, 34), (0.46, 260), (0.60, 1500), (end, 4200)], True), 0.7, 'hp')
    low = svf(low, curve(k, [(0, 15000), (0.46, 15000), (0.60, 9000), (end, 5200)], True), 0.7)
    j = N(0.7)                                                                        # the pressure of it, at the moment it passes
    f = curve(j, [(0, 34), (0.31, 74), (0.7, 21)], True)
    hum = np.sin(TAU * np.cumsum(f) / SR) * scurve(j, [(0, 0), (0.29, 1), (0.44, 0.3), (0.6, 0), (0.7, 0)])
    out = np.zeros((n, 2))
    out[:k] = lev(low, 0)
    place(out, lev(hum, -10), 0)
    out = fade(out[:N(0.71)], 0.006, 0.006)
    return np.concatenate([out, np.zeros((n - len(out), 2))])


def voice(n, r, f, soft=0.16):
    """A child on one vowel, far back in the mouth: almost a flute, but it breathes and is not quite steady."""
    t = T(n)
    vib = 0.0045 * np.sin(TAU * 5.3 * t + 0.6 * np.sin(TAU * 0.4 * t)) * np.clip((t - 0.5) / 0.9, 0, 1)
    p = f * (1 + vib + 0.0016 * drift(n, r, 3) - 0.012 * np.exp(-t / 0.07))
    ph = TAU * np.cumsum(p) / SR
    y = sum(g * np.sin(k * ph + 0.7 * k) for k, g in ((1, 1.0), (2, 0.20), (3, 0.075), (4, 0.03), (5, 0.022), (6, 0.012)))
    b = svf(white(n, r), f * 2.02, 3.0, 'bp') * 0.05 + bp(white(n, r), 2600, 6500, 1) * 0.02
    e = np.where(t < soft, 0.5 - 0.5 * np.cos(np.pi * np.minimum(t / soft, 1)), 1.0)
    return (y + b) * e


def note_(r, dur=5.6):
    """D: the home of the valley's tune and of the old stove's. A bowl, a small bell and a child, and none of the three."""
    n = N(dur)
    t = T(n)
    f = note('D5')
    m = Lay(dur)
    # the bowl. In each ear the pair beats at another moment, so the note turns round your head, once in a second and a half
    rat = np.array([1, 2.756, 5.18, 8.1])
    a = np.array([1, 0.20, 0.075, 0.02])
    ear = []
    for s in (0.0, 0.25):
        y = np.zeros(n)
        for k, g, tt in zip(rat, a, (6.8, 3.2, 1.7, 0.8)):
            b = 0.66 * k ** 0.4
            e = np.exp(-6.908 * t / tt) * (1 - np.exp(-t / 0.012))
            y += g * e * (np.sin(TAU * f * k * t) + 0.42 * np.sin(TAU * (f * k + b) * t + TAU * s))
        ear.append(y)
    m.add(np.stack(ear, 1), 0, win=0.2)
    # the bell: only its pure tones, octave, twelfth, two octaves, and the one bright touch that starts it
    x = contact(n, 0.5, r, 0.15)
    b = [resonate(x, f * np.array([2.0, 3.0 + 0.002 * c, 4.01, 6.02, 8.05]), [1, 0.52, 0.34, 0.12, 0.05], [3.4, 2.6, 1.5, 0.8, 0.4]) for c in (0, 1)]
    m.add(np.stack(b, 1), -9.5, win=0.2)
    m.add(ice_tick(r, 3900, 0.03, 0.5), -24)
    # the child, arriving a moment later, and a second one a hair away
    e = scurve(n, [(0, 0), (0.05, 0.6), (0.7, 1), (1.5, 0.72), (3.3, 0.22), (4.8, 0.03), (dur, 0)])
    m.add(np.stack([voice(n, r, f) * e, voice(n, r, f * 1.0012, 0.22) * e], 1), -5.5, 0.03, win=0.2)
    m.add(voice(n, r, f / 2, 0.6) * scurve(n, [(0, 0), (0.9, 1), (2.4, 0.5), (dur, 0)]), -22, 0.02, win=0.2)
    # and then the voice turns its own overtones up one after another, as one hears it once in a life in an empty church
    y = np.zeros((n, 2))
    for i, k in enumerate((2, 3, 4, 5, 6, 8)):
        c = 0.42 + 0.21 * i
        g = np.exp(-(np.log(np.maximum(t, 1e-3) / c) / 0.30) ** 2) * (1, 1, 0.85, 0.6, 0.6, 0.4)[i]
        g = g + 0.16 * np.clip((t - c) / 0.3, 0, 1) * np.exp(-np.maximum(t - c, 0) / 0.9)
        y += pan(np.sin(TAU * f * k * t + 0.02 * np.sin(TAU * 5.3 * t)) * g, 0.7 * np.sin(1.9 * i + 0.6))
    m.add(y, -14, 0.0, win=0.2)
    y = ring_in(m.y, scurve(n, [(0, 0.16), (dur, 0.16)]), 'ice', 250)
    return fade(y, 0.0005, 1.8)


def open_(r):
    """It drops. Six sheets fall flat, each deeper than the last; the snow they push runs to the horizon, and there is weather again."""
    m = Lay(6.4)
    n = m.n
    m.add(paper(N(0.12), r, 110, [(0, 1), (0.03, 0.4), (0.12, 0)], 1.6), -9)          # a snowball falls into snow, that is all
    m.add(weight(0.5, r, 135, 56, 0.03, 0.05, 1.3, None, 3), -6)
    m.add(crunch(N(0.3), r, 160, [(0, 1), (0.04, 0.4), (0.3, 0)], (600, 3600)), -10)
    k = N(0.4)                                                                        # and in it the valley draws breath
    e = scurve(k, [(0, 0), (0.06, 0.15), (0.34, 1), (0.36, 0.2), (0.4, 0)])
    m.add(np.stack([svf(white(k, r), curve(k, [(0, 240), (0.35, 1300)], True), 1.0, 'bp') for _ in range(2)], 1) * e[:, None], -10)
    m.add(paper(k, r, 700, e ** 1.5, 6.0, 0.4, 0.9), -8)
    for i, at in enumerate(THUDS):
        g = 2 ** (-i * 1.6 / 12)
        p = (0.0, 0.7, -0.7, 0.85, -0.85, 0.0)[i]
        last = i == 5
        j = N(1.5)
        b = Lay(1.5)
        b.add(weight(1.4, r, 104 * g, 49 * g, 0.035, 0.045 + 0.13 * last, 1.8, (0.08, 0.4)[last], 4), 1)
        b.add(whumpf(j, r, hit_env(j, 0.002, 0.024 + 0.05 * last, (0.05, 0.2)[last]), 3000 * g, 190, 0.045), -1)      # the air under the sheet
        b.add(paper(N(0.3), r, 500, [(0, 1), (0.03, 0.55), (0.12, 0.12), (0.3, 0)], 10.0, 0.4, 0.5), -7)  # its edge
        b.add(crunch(j, r, 700, [(0, 1), (0.04, 0.4), (0.12, 0.08), (0.7, 0)], (380 * g, 3300 * g)), -4)
        b.add(bend(N(0.7), r, hit_env(N(0.7), 0.004, 0.05)), -8)
        q = width(b.y, 0.6)
        m.add(q * np.array([1 - 0.6 * max(p, 0), 1 - 0.6 * max(-p, 0)]), 0.35 * i + 1.5 * last, at)
    # the wave: it starts under his feet and gets wider, lower and farther
    k = N(4.6)
    e = scurve(k, [(0, 0), (0.12, 0.5), (0.45, 1), (1.3, 0.5), (2.6, 0.13), (4.6, 0)])
    roll = shaped(k, r, [(30, -6), (90, 0), (400, -3), (1600, -8), (5000, -16), (12000, -34)], 2)
    roll = svf(roll, curve(k, [(0, 900), (0.4, 5200), (1.2, 1900), (2.6, 520), (4.6, 240)], True), 0.7) * (e * np.clip(1 + 0.5 * drift(k, r, 11), 0.2, 2))[:, None]
    wide = np.interp(np.arange(k), np.array([0, 0.5, 1.5, 4.6]) * SR, [0.2, 1.0, 1.9, 2.0])[:, None]
    roll = roll.mean(1, keepdims=True) + (roll - roll.mean(1, keepdims=True)) * wide
    m.add(roll, -10, 0.85, win=0.2)
    down = curve(k, [(0, 9000), (0.5, 7000), (1.4, 2300), (2.8, 700), (4.6, 350)], True)
    m.add(svf(crunch(k, r, 5200, e ** 1.2, (420, 3400), (0.9, 2.6), spread=1.0), down, 0.6), -10, 0.91, win=0.2)          # not air: snow, tumbling over itself
    m.add(chunks(k, r, 900, e ** 1.4, (110, 640), spread=0.9), -10, 0.89, win=0.2)
    m.add(svf(powder(k, r, 15000, e ** 0.8, (1500, 7000), 0.12), down * 1.6, 0.6), -9.5, 0.97, win=0.2)
    m.add(lumps(k, r, 70, [(0, 0), (0.3, 1), (1.2, 0.5), (2.6, 0)], (0.3, 1.2), 1.0), -13, 0.8)
    # open air
    k = N(5.0)
    e = scurve(k, [(0, 0), (1.6, 1), (2.8, 0.75), (5.0, 0)])
    air = np.stack([svf(white(k, r), 620 + 230 * drift(k, r, 0.9), 0.8, 'bp') + 0.35 * svf(white(k, r), 1900 + 500 * drift(k, r, 1.3), 1.2, 'bp') for _ in range(2)], 1)
    m.add(air * e[:, None], -18.5, 1.35, win=0.4)
    for i in range(9):                                                                # single flakes sink
        m.add(glass(N(1.0), note(r.choice(['A6', 'D7', 'E7', 'A7'])), r, 0.7, 0.002, 0.4), -25 - r.uniform(0, 6), 1.5 + 2.6 * r.random(), r.uniform(-0.9, 0.9))
    wet = scurve(n, [(0, 0.05), (0.9, 0.14), (2.0, 0.06), (6.4, 0.05)])               # the hall is gone with the last sheet; only the mountains answer
    y = ring_in(m.y, wet, 'snow', 120)
    far = lp(note_(seeded('fold_note'), 4.6), 2600, 1)                                # and somewhere in it the note is still there
    y = y + lev(np.concatenate([np.zeros((n - len(far), 2)), far])[:n] * scurve(n, [(0, 0), (1.8, 0), (2.5, 1), (6.4, 1)])[:, None], -16, 0.2)
    return fade(y, 0.001, 1.6)


def fall(r):
    """The valley itself comes down out of the sky. Hardly a breath at first; then the air cannot get out of its way fast enough, and the ice
    inside it groans. At 1.34 s all of it is gone, and there is nothing until the blow, 1.45 s after the beginning."""
    cut = 1.34
    m = Lay(1.45)
    k = N(cut)
    t = T(k)
    near = db(curve(k, [(0, -58), (0.15, -43), (0.45, -30), (0.85, -17), (1.15, -7), (cut, 0)]))          # the nearer, the louder
    flap = np.clip(1 + 0.42 * drift(k, r, 11) + 0.28 * drift(k, r, 29), 0.25, 1.9)
    x = shaped(k, r, [(20, -12), (38, 0), (120, 0), (320, -5), (1000, -13), (3200, -25), (9000, -44)], 2)
    x = svf(x, curve(k, [(0, 120), (0.6, 430), (1.1, 1700), (cut, 5600)], True), 0.7)                    # the roar, and it opens
    m.add(x * (near * flap)[:, None], 0, win=0.2)
    for f, q, d in (((210, 380, 1000, 2100), 1.3, -5), ((90, 130, 230, 420), 1.6, -3)):                  # the air it pushes before it
        c = curve(k, [(0, f[0]), (0.7, f[1]), (1.15, f[2]), (cut, f[3])], True)
        a = np.stack([svf(white(k, r), c, q, 'bp') for _ in range(2)], 1)
        m.add(a * (near ** 1.12 * np.clip(1 + 0.5 * drift(k, r, 17), 0.2, 2))[:, None], d, win=0.2)
    ph = TAU * np.cumsum(curve(k, [(0, 27), (0.75, 35), (cut, 66)], True) * (1 + 0.018 * drift(k, r, 5))) / SR   # its own tone climbs, like a hill leaning over
    m.add(sat((np.sin(ph) + 0.45 * np.sin(2 * ph + 0.4) + 0.30 * np.sin(3 * ph + 1.1) + 0.16 * np.sin(5 * ph)) * near, 1.9), -4, win=0.2)
    m.add(bend(k, r, near), -9, win=0.2)
    m.add(groan(k, r, curve(k, [(0, 8), (0.7, 17), (cut, 46)], True), near ** 0.8), -6, win=0.2)          # and the ice in it
    m.add(groan(k, r, curve(k, [(0, 24), (0.8, 44), (cut, 105)], True), near ** 0.9, (130, 1500), 16, 0.09), -11, win=0.2)
    for i, (at, p) in enumerate(((0.40, -0.5), (0.70, 0.55), (0.93, -0.7), (1.10, 0.4), (1.22, -0.1))):
        m.add(ice_chirp(0.6, r, 95 + 20 * i, 15 + 2 * i, 1500 + 200 * i), (-34, -27, -21, -16, -14)[i], at, p)
    m.add(powder(k, r, 9000, near ** 1.2, (1700, 7200), 0.25), -15, win=0.2)                             # snow torn off it
    wide = np.interp(t, [0, 0.7, cut], [0.1, 0.6, 1.45])[:, None]                                         # a point in the sky, and then everything
    y = m.y[:k]
    y = y.mean(1, keepdims=True) + (y - y.mean(1, keepdims=True)) * wide
    y = fade(sat(norm(y), 1.2), 0.03, 0.007)
    return np.concatenate([y, np.zeros((m.n - k, 2))])


def blow(r):
    """And it lands. The contact: dry and hard, and under it the ground gives way. When the picture runs again (0.12 s) everything bursts;
    the wave of snow goes past, from the left ear to the right; then it rains ice, and the mountains answer twice."""
    d, go = 6.5, 0.12
    m = Lay(d)
    n = m.n
    a = Lay(0.3)                                                                      # the contact, over before the burst
    a.add(contact(N(0.03), 0.35, r, 0.1), -3)
    a.add(stone_hit(r, 4.0, 1.2, 0.2, 0.5), 0)
    a.add(thump(0.25, 230, 82, 0.012, 0.026, 0.0008, 2.0), 1)
    a.add(whumpf(N(0.2), r, hit_env(N(0.2), 0.0006, 0.014), 6500, 300, 0.012), 0)
    a.add(crunch(N(0.12), r, 260, [(0, 1), (0.012, 0.5), (0.05, 0.06), (0.12, 0)], (420, 4600)), -4)
    m.add(a.y * np.interp(T(a.n), [0, 0.05, 0.11, 0.3], [1, 0.8, 0, 0])[:, None], 3.5)
    k = N(2.3)                                                                        # the ground: 65 Hz, and in 1.3 s down to 26
    ph = TAU * np.cumsum(curve(k, [(0, 65), (1.3, 26), (2.3, 23)], True)) / SR
    e = scurve(k, [(0, 0), (0.004, 0.7), (0.11, 0.36), (0.132, 1), (0.40, 0.9), (0.8, 0.6), (1.3, 0.42), (2.3, 0)])
    sub = sat((np.sin(ph) + 0.16 * np.sin(2 * ph + 0.5) + 0.10 * np.sin(3 * ph + 0.9)) * e, 1.7)
    # the burst
    b = Lay(3.4)
    j = b.n
    b.add(stone_hit(r, 6.0, 1.2, 0.3, 0.6), 2.5)
    b.add(thump(0.5, 330, 92, 0.016, 0.06, 0.0007, 2.2), 3.5)
    b.add(weight(1.8, r, 170, 56, 0.07, 0.22, 2.0, 0.42, 7, 0.004), 3)
    b.add(weight(1.6, r, 260, 96, 0.05, 0.13, 2.0, 0.32, 6, 0.007), 2.5)
    x = shaped(j, r, [(45, -16), (85, -4), (130, 0), (270, 0), (480, -8), (1200, -21), (4000, -42)], 2) * hit_env(j, 0.0012, 0.16, 0.5, 0.3)[:, None]
    b.add(sat(norm(x), 2.6), 4.5)                                                     # the chest: 70 to 250 Hz
    f = np.exp(np.linspace(np.log(62), np.log(340), 22)) * r.uniform(0.96, 1.04, 22)
    x = contact(j, 5.0, r, 0.6) + 0.7 * contact(j, 3.0, r, 0.6, 0.011) + 0.5 * contact(j, 4.0, r, 0.6, 0.027)
    b.add(np.stack([resonate(x, f * (1 + 0.012 * c), (f / 62) ** 0.2 * r.uniform(0.5, 1, 22), 0.42 * (f / 100) ** -0.5) for c in range(2)], 1), 0)
    b.add(whumpf(j, r, hit_env(j, 0.0012, 0.10, 0.40, 0.3), 8500, 260, 0.11), 3)      # the air
    q = N(0.7)                                                                        # the ice, torn from one end to the other
    x = stick_slip(q, r, curve(q, [(0, 1000), (0.12, 380), (0.7, 55)], True), 0.5, 0.9, 0.08, 0.0004) * hit_env(q, 0.0008, 0.09, 0.22, 0.3)
    f = np.exp(r.uniform(np.log(260), np.log(4300), 34))
    g = (f / 1000) ** -0.4 * r.uniform(0.3, 1, 34)
    b.add(sat(norm(np.stack([resonate(x, f * (1 + 0.014 * c), g * r.uniform(0.6, 1.2, 34), 0.075 * (f / 1000) ** -0.5) for c in range(2)], 1)), 2.0), 1)
    b.add(grains(j, r, 2600, [(0, 1), (0.04, 0.55), (0.2, 0.2), (0.6, 0.03), (1.2, 0)], (480, 4800), (1.5, 8), 1.25, 26, 0.95, 1.0, -1.8), 0.5)
    for i in range(7):
        b.add(ice_chirp(1.1, r, 105 + 40 * i, 11 + 3 * i, 3300 + 250 * i), -6 - 0.6 * i, 0.003 + 0.034 * i, (0, 0.8, -0.8, 0.5, -0.95, 0.95, -0.4)[i])
    m.add(b.y, 10, go)
    # the wave: over him at 0.72 s
    k = N(4.0)
    t = T(k)
    e = scurve(k, [(0, 0), (0.16, 0.25), (0.44, 1), (0.74, 0.42), (1.5, 0.13), (2.6, 0.04), (4.0, 0)])
    tone = curve(k, [(0, 600), (0.38, 5400), (0.48, 5000), (0.85, 1500), (1.9, 620), (4.0, 260)], True)
    side = np.interp(t, [0, 0.18, 0.44, 0.70, 1.3, 4.0], [-0.98, -0.9, 0, 0.92, 0.6, 0.2])
    turb = np.clip(1 + 0.5 * drift(k, r, 13) + 0.28 * drift(k, r, 31), 0.2, 2)
    w = Lay(4.0)
    w.add(svf(shaped(k, r, [(30, -6), (80, 0), (300, -1), (1400, -6), (5000, -14), (12000, -32)], 2), tone, 0.8) * (e * turb)[:, None], 0, win=0.2)
    w.add(svf(crunch(k, r, 6000, e ** 1.2, (380, 3300), (0.9, 2.6)), tone * 1.3, 0.6), -2, win=0.2)
    w.add(chunks(k, r, 1100, e ** 1.3, (110, 620)), -3, win=0.2)
    w.add(svf(powder(k, r, 15000, e, (1500, 6800), 0.12), tone * 1.8, 0.6), -5, win=0.2)
    m.add(pan(w.y.mean(1), side) + 0.18 * w.y, 0.5, 0.28, win=0.2)
    f = curve(k, [(0, 38), (0.44, 92), (0.9, 30), (4.0, 26)], True)                  # the pressure of it, as it goes over
    m.add(pan(sat(np.sin(TAU * np.cumsum(f) / SR) * scurve(k, [(0, 0), (0.42, 1), (0.8, 0.2), (1.2, 0), (4.0, 0)]), 1.8), 0.5 * side), -4, 0.28)
    # it comes down again: great pieces, rubble, and fine ice that rings
    s = Lay(d)
    for i in range(16):
        u = 1.02 + 3.2 * (i / 15) ** 1.2 + r.uniform(-0.05, 0.05)
        g, p = -1.6 * (u - 1) + r.uniform(-3.5, 1), r.uniform(-0.9, 0.9)
        s.add(weight(0.8, r, r.uniform(105, 165), r.uniform(46, 70), 0.03, r.uniform(0.05, 0.09), 1.7, 0.16, 4), g, u, 0.6 * p)
        s.add(stone_hit(r, r.uniform(2.5, 8), 0.9, 0.4, 0.5), g - 6, u + 0.002, p)
        s.add(crunch(N(0.35), r, 200, [(0, 1), (0.04, 0.4), (0.35, 0)], (380, 3400)), g - 6, u + 0.004, p)
    k = N(5.2)
    e = scurve(k, [(0, 0), (0.35, 1), (1.5, 0.55), (3.4, 0.08), (5.2, 0)])
    s.add(rubble(k, r, 900, e, (420, 3800), (1.8, 5)), -5, 0.75, win=0.2)
    s.add(lumps(k, r, 90, scurve(k, [(0, 0), (0.35, 1), (1.5, 0.55), (3.5, 0), (5.2, 0)]), (0.5, 2.2)), -5, 0.8, win=0.2)
    s.add(grains(k, r, 520, scurve(k, [(0, 0), (0.6, 1), (2.2, 0.6), (3.8, 0.1), (5.2, 0)]), (2100, 6800), (14, 55), 1.5, 12, 1.0, 0.3, -2.2), -11, 0.75, win=0.2)
    s.add(svf(powder(k, r, 9000, e, (1500, 6500), 0.12), 5200, 0.6), -14, 0.9, win=0.2)
    m.add(s.y, -4.5)
    # the mountains, one after the other
    x = hp(b.y[:N(1.0)], 55, 1)
    for at, top, g, p, long in ((1.7, 1200, -5.5, -0.6, 0.9), (2.6, 750, -9.5, 0.65, 1.3)):
        h = room(r, [long * 1.2, long * 1.1, long, long * 0.8, long * 0.6, 0.3, 0.2, 0.08, 0.05], long * 1.3, 0, 0.03, -2.0, 0.2)
        m.add(fade(lp(lp(x, top, 2) + 0.9 * lev(convolve(x, h), loudness(x, 0.05) - dsp.REF)[:len(x)], top, 1), 0.004, 0.45), g, at, p)
    y = place_in(m.y, 'valley', 0.10)
    y = eq(y, ('peak', 210, 2.0, 0.8), ('peak', 460, -2.0, 0.9), ('peak', 3100, -1.0, 0.8), ('high', 9000, -2.0, 0.7))
    y = sat(y / np.percentile(np.abs(y[N(go):N(go + 0.3)]), 98), 1.5)                  # pressed without the ground, so that the ground does not swallow the ice
    y = y * scurve(n, [(0, 1), (0.40, 1), (0.62, 0.72), (d, 0.72)])[:, None]          # the burst stands above everything that follows
    place(y, sub, 0, 0.32)
    return fade(y, 0.0002, 1.9)


MAKE = {'form': form, 'flake': flake, 'crease': crease, 'rise': rise, 'days': days, 'moments': moments, 'strike': strike, 'away': away, 'breath': breath, 'note': note_,
        'light': light, 'open': open_, 'hiss': hiss, 'fall': fall, 'blow': blow}
CHORD = {'a': 'A5', 'b': 'D6', 'c': 'E6', 'd': 'A6'}
EXACT = {'days': 2.6, 'away': 0.9, 'fall': 1.45}
SILENT = {'away': 0.71, 'fall': 1.34}                                               # from here on there is nothing in it


def render(name):
    if name == 'leave':
        got = {f'fold_leave_{k}': leave(seeded('fold_leave_' + k), q) for k, q in CHORD.items()}
    else:
        got = {'fold_' + name: MAKE[name](seeded('fold_' + name))}
    lines = {}
    for full, x in got.items():
        x = np.nan_to_num(x)
        if name in EXACT:
            y = hp(x, 18, 2)
            y[len(y) - N(0.0015):] = 0
            if name == 'days':
                y = fade(y, 0, 0.004)
            else:
                y[N(SILENT[name]):] = 0
        else:
            y = hp(x, 18, 2)
            pk = np.abs(y).max(1)
            last = len(pk) - int(np.argmax(pk[::-1] > pk.max() * db(-66)))
            y = fade(y[:last + N(0.02)], 0, 0.05)
        y = norm(y, db(-1))
        push = {'rise': 5, 'moments': 2, 'strike': 7, 'hiss': 2, 'open': 7.5, 'days': 5, 'form': 5, 'crease': 5, 'away': 3, 'fall': 2, 'blow': 6.5}.get(name, 0)      # hold the few highest peaks
        if push:
            y = limit(y * db(push), db(-1), 0.002, 0.09)
        dsp.save(full, y, 192)
        z = dsp.decode(os.path.join(dsp.OUT, full + '.mp3'))
        k = db(LOUD[name] - loudness(z, 0.2))
        lines[full] = round(float(k), 2)
        print(f'{full:16s} {len(z) / SR:5.2f} s  peak {20 * np.log10(np.abs(z).max()):5.1f}  {loudness(z, 0.2):6.1f} LUFS  level {k:.2f}  peak in game {20 * np.log10(np.abs(z).max() * k):5.1f}', flush=True)
    return lines


def sheet(path=None, only=None):
    """All of them as pictures: envelope above, spectrum below, the beats marked."""
    import analyse
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    names = only or ['form', 'leave_a', 'flake', 'crease', 'rise', 'days', 'moments', 'strike', 'away', 'breath', 'note', 'light', 'open', 'hiss', 'fall', 'blow']
    beats = {'form': (1.03,) + CREASES + (1.96,), 'flake': (1.0,), 'days': DAYS + (2.6,), 'moments': (0.62, 1.17, 1.29), 'breath': (0.35,), 'away': (0.71,), 'open': THUDS, 'rise': (2.4,), 'crease': (0.7,),
             'fall': (1.34, 1.45), 'blow': (0.12, 0.72, 1.7, 2.6)}
    fig, ax = plt.subplots(12, 3, figsize=(21, 31), dpi=75, gridspec_kw=dict(height_ratios=[1, 2.7] * 6, hspace=0.22, wspace=0.09))
    for a in ax.flat:
        a.axis('off')
    for i, nm in enumerate(names):
        x = dsp.decode(os.path.join(dsp.OUT, 'fold_' + nm + '.mp3'))
        q, c = divmod(i, 3)
        up, dn = ax[2 * q][c], ax[2 * q + 1][c]
        up.axis('on'), dn.axis('on')
        t = np.arange(len(x)) / SR
        k = max(1, len(x) // 9000)
        up.plot(t[::k], x[::k, 0], lw=0.4, color='#2f5fae')
        up.plot(t[::k], x[::k, 1] , lw=0.3, color='#c46a2a', alpha=0.6)
        up.set_xlim(0, t[-1]), up.set_ylim(-1, 1), up.set_xticks([]), up.set_yticks([]), up.set_title('fold_' + nm, fontsize=12, pad=3)
        analyse.draw_spec(dn, x, len(x) / SR)
        for b in beats.get(nm, ()):
            dn.axvline(b, color='#7fe0ff', lw=0.7, alpha=0.7), up.axvline(b, color='#22aacc', lw=0.7, alpha=0.7)
    out = path or os.path.join(dsp.ROOT, 'shots', 'sound')
    os.makedirs(out, exist_ok=True)
    fig.savefig(os.path.join(out, 'fold.png'), bbox_inches='tight', pad_inches=0.05)
    print(os.path.join(out, 'fold.png'))


if __name__ == '__main__':
    want = [a for a in sys.argv[1:] if not a.startswith('-')]
    if '--sheet' in sys.argv:
        sheet(only=want)
    else:
        for w in want or ['form', 'leave', 'flake', 'crease', 'rise', 'days', 'moments', 'strike', 'away', 'breath', 'note', 'light', 'open', 'hiss', 'fall', 'blow']:
            print('LEVEL ' + json.dumps(render(w)), flush=True)
