"""Every one-shot of the game. `python oneshots.py` renders all, `python oneshots.py hit_snow throw` a few.

Each recipe stacks layers in a Mix; the number after a layer is how loud it sounds (dB, K-weighted) next to
the main one, so a body, a crunch and a spray can be balanced against each other directly.
"""
import sys
from multiprocessing import Pool

import dsp
import numpy as np

from dsp import (N, SR, T, TAU, Mix, bent, bp, contact, curve, db, drift, eq, fade, grains, hit_env, hp, lp, modal, norm, note, pan,
                 place, powerlaw, resonate, sat, scurve, seeded, shaped, squash, svf, when, white)
from materials import (bell, bellow, chunks, clay_hit, cloth, creak, crunch, crystal, flame, glass_shard, hiss, ice_chirp,
                       ice_tick, iron_hit, iron_modes, lumps, pad, place_in, powder, rubble, sparks, squeak, stone_hit,
                       thump, tick, weight, whoosh, whumpf, wood_crack, wood_hit, wood_soft)

GROUPS = {}


def shot(name, count=1, **opt):
    def keep(fn):
        GROUPS[name] = (fn, count, opt)
        return fn
    return keep


def done(m, room='near', wet=0.15, tail=0.1, drive=1.25, kick=0.0, kick_t=0.03):
    """Lift the attack, let a touch of saturation make the layers one thing, add a little of the place."""
    y = m.y if isinstance(m, Mix) else m
    if kick:
        y = dsp.punch(y, kick, kick_t)
    return place_in(sat(norm(y, 0.92), drive), room, wet, tail)


# ================================================================ snow

@shot('hit_snow', 5, win=0.12)
def hit_snow(v, r):
    m = Mix(0.95)
    n = m.n
    k = [1.0, 0.92, 1.08, 0.96, 1.04][v]
    late = [1.0, 1.15, 0.88, 1.06, 0.95][v]
    again = [0.062, 0.074, 0.054, 0.068, 0.058][v]                              # when the ball falls apart
    m.add(weight(0.95, r, 126 * k, 47 * k, 0.032, 0.058, 1.9, 0.13), 0)
    m.add(whumpf(n, r, hit_env(n, 0.0004, 0.006), 4600, 1100, 0.005), -5.5, win=0.02)
    m.add(whumpf(n, r, hit_env(n, 0.0025, 0.042, 0.1, 0.22), 1900 * k, 200, 0.04), -1)
    m.add(chunks(n, r, 64, [(0, 1), (0.03, 0.8), (0.09, 0.25), (0.2, 0.03), (0.32, 0)]), -3.5)
    m.add(crunch(n, r, 460, [(0, 0.8), (0.006, 1), (again - 0.026, 0.46), (again, 0.68), (again + 0.05, 0.3), (0.24 * late, 0.07), (0.45, 0)]), -0.5)
    m.add(whumpf(N(0.2), r, hit_env(N(0.2), 0.012, 0.03), 2600 * k, 500, 0.05), -12, again - 0.012)
    m.add(powder(n, r, 2600, [(0, 0.15), (0.016, 0.8), (0.05, 1), (0.13, 0.62), (0.27 * late, 0.44), (0.52, 0.18), (0.94, 0)]), -8)
    m.add(lumps(n, r, 9, [(0, 0), (0.12, 0), (0.19, 1), (0.4, 0.6), (0.62, 0)], (0.3, 0.85)), -15)
    return done(m, 'near', 0.15, 0.12, 1.5, 2.5, 0.022)


@shot('hit_big', 3, win=0.4, max_push=3)
def hit_big(v, r):
    m = Mix(3.6)
    n = m.n
    k = [1.0, 0.9, 1.1][v]
    again = [0.19, 0.235, 0.165][v]
    m.add(weight(3.4, r, 100 * k, 31 * k, 0.08, 0.2, 2.2, 0.5, 5, 0.022), 0)
    m.add(thump(1.4, 76 * k, 34 * k, 0.05, 0.16, 0.008, 1.7), -6, again)
    low = shaped(n, r, [(18, -10), (40, 0), (85, -3), (180, -13), (500, -30), (2000, -60)], 2)
    m.add(low * (hit_env(n, 0.03, 0.42) * (1 + 0.45 * drift(n, r, 8)))[:, None], -11)
    m.add(whumpf(n, r, hit_env(n, 0.0005, 0.01), 4200, 800, 0.01), -7, win=0.02)
    m.add(whumpf(n, r, hit_env(n, 0.005, 0.12, 0.36, 0.25), 2400 * k, 135, 0.11), -0.5)
    m.add(chunks(n, r, 190, [(0, 1), (0.08, 0.8), (again, 0.7), (0.4, 0.2), (0.9, 0.03), (1.4, 0)], (90, 560)), -2.5)
    m.add(crunch(n, r, 1300, [(0, 0.8), (0.02, 1), (0.11, 0.8), (again, 0.75), (0.42, 0.27), (0.9, 0.07), (1.7, 0)], (430, 4300)), -1)
    m.add(powder(n, r, 9000, [(0, 0.2), (0.05, 0.7), (0.24, 1), (0.7, 0.8), (1.5, 0.42), (2.6, 0.13), (3.5, 0)], (1800, 7600)), -9)
    m.add(lumps(n, r, 60, [(0, 0), (0.26, 0), (0.45, 1), (1.1, 0.8), (2.1, 0.2), (3.1, 0)], (0.4, 1.7)), -13)
    return done(m, 'valley', 0.2, 0.7, 1.7, 5, 0.06)


@shot('throw', 4, win=0.08)
def throw(v, r):
    m = Mix(0.6)
    n = m.n
    k = [1.0, 1.1, 0.91, 1.04][v]
    pk = [0.026, 0.022, 0.03, 0.025][v]
    c = curve(n, [(0, 520 * k), (pk, 1420 * k), (0.09, 900 * k), (0.22, 470 * k), (0.6, 260 * k)], True)
    spin = 1 + 0.28 * np.sin(TAU * (31 * k) * T(n) + r.uniform(0, TAU)) * np.clip(T(n) / 0.06, 0, 1)
    m.add(whoosh(n, r, c, hit_env(n, pk, 0.052, 0.12, 0.25) * spin, 1.15), 0)
    m.add(thump(0.6, 215 * k, 84 * k, 0.026, 0.034, 0.0025, 1.4), -6)
    m.add(whumpf(n, r, hit_env(n, 0.0008, 0.01), 3400, 600, 0.01), -8, win=0.02)
    m.add(crunch(n, r, 130, [(0, 1), (0.014, 0.9), (0.05, 0.25), (0.12, 0.03), (0.2, 0)], (800, 4800)), -5)
    m.add(powder(n, r, 1700, [(0, 0.8), (0.012, 1), (0.05, 0.65), (0.16, 0.3), (0.36, 0.09), (0.55, 0)]), -8)
    return done(m, 'near', 0.11, 0.05, 1.25)


@shot('pack', 4, win=0.12)
def pack(v, r):
    m = Mix(0.5)
    n = m.n
    two = v in (1, 3)
    if two:
        press = [(0, 0.35), (0.03, 1), (0.085, 0.8), (0.13, 0.12), (0.165, 0.5), (0.2, 1), (0.27, 0.55), (0.36, 0.06), (0.45, 0)]
        rate = [(0, 150), (0.09, 255), (0.14, 170), (0.21, 215), (0.33, 345), (0.5, 360)]
    else:
        press = [(0, 0.3), (0.045, 0.85), (0.13, 1), (0.21, 0.6), (0.31, 0.12), (0.42, 0)]
        rate = [(0, 135), (0.1, 205), (0.2, 320), (0.32, 390), (0.5, 400)]
    k = [1.0, 1.12, 0.88, 1.05][v]
    e = scurve(n, press)
    m.add(crunch(n, r, 420, e ** 1.2, (620, 4900), (0.9, 2.6)), 0)
    m.add(chunks(n, r, 60, e ** 1.5, (170, 760)), -4)
    m.add(squeak(n, r, curve(n, rate, True) * k, e ** 1.1), -4.5)
    slow = curve(n, [(a, b * 0.27) for a, b in rate], True) * k
    m.add(squeak(n, r, slow, e, ((430, 1, 5), (760, 0.8, 6), (1240, 0.5, 7)), 0.22, 0.12), -7)
    m.add(whumpf(n, r, e ** 1.6, 800, 240, 0.4), -7)
    m.add(thump(0.5, 150 * k, 84 * k, 0.03, 0.045, 0.006, 1.3), -7)
    if two:
        m.add(thump(0.3, 160 * k, 92 * k, 0.03, 0.04, 0.008, 1.3), -8, 0.17)
    m.add(powder(n, r, 900, e), -15)
    return done(m, 'near', 0.13, 0.06, 1.35)


@shot('step_snow', 6, win=0.1)
def step_snow(v, r):
    m = Mix(0.42)
    n = m.n
    toe = [0.108, 0.094, 0.121, 0.1, 0.114, 0.09][v]
    k = [1, 1.07, 0.93, 1.03, 0.96, 1.1][v]
    w = [0.75, 0.6, 0.85, 0.7, 0.55, 0.8][v]
    e = scurve(n, [(0, 0.45), (0.012, 1), (0.04, 0.8), (toe - 0.018, 0.22), (toe + 0.012, w), (toe + 0.05, w * 0.6),
                   (toe + 0.12, 0.1), (0.36, 0)])
    m.add(crunch(n, r, 330, e ** 1.2, (560, 4300), (0.8, 2.3)), 0)
    m.add(chunks(n, r, 40, e ** 1.6, (160, 680)), -3)
    m.add(thump(0.4, 134 * k, 66 * k, 0.02, 0.034, 0.004, 1.3), -4)
    m.add(thump(0.25, 118 * k, 70 * k, 0.02, 0.026, 0.006, 1.2), -9 + 3 * w, toe)
    m.add(whumpf(n, r, e ** 1.5, 1100, 230, 0.09), -6)
    m.add(squeak(n, r, curve(n, [(0, 165), (toe, 240), (toe + 0.1, 330)], True) * k, e), -10)
    m.add(powder(n, r, 900, e ** 0.7), -14)
    return done(m, 'near', 0.12, 0.05, 1.3)


@shot('step_turf', 6, win=0.1)
def step_turf(v, r):
    """Thawed ground: a dull thud, dry grass brushing the boot, a few crumbs."""
    m = Mix(0.4)
    n = m.n
    toe = [0.102, 0.09, 0.116, 0.097, 0.11, 0.088][v]
    k = [1, 1.08, 0.92, 1.04, 0.95, 1.12][v]
    w = [0.7, 0.55, 0.8, 0.65, 0.5, 0.75][v]
    e = scurve(n, [(0, 0.5), (0.01, 1), (0.035, 0.6), (toe - 0.02, 0.15), (toe + 0.01, w), (toe + 0.045, w * 0.45), (toe + 0.11, 0.06), (0.32, 0)])
    m.add(thump(0.4, 118 * k, 58 * k, 0.022, 0.036, 0.005, 1.25), 0)
    m.add(thump(0.25, 104 * k, 62 * k, 0.02, 0.028, 0.007, 1.2), -5 + 3 * w, toe)
    m.add(whumpf(n, r, e ** 1.5, 820, 170, 0.07), -3)
    m.add(chunks(n, r, 26, e ** 1.6, (150, 520)), -6)
    m.add(cloth(n, r, e, 60, (1300, 4200)), -11)
    m.add(crunch(n, r, 70, e ** 1.1, (1500, 5200), (1.2, 3.0)), -11)
    m.add(rubble(n, r, 9, [(0, 0), (0.05, 0.3), (0.12, 1), (0.26, 0.2), (0.36, 0)], (1200, 4200)), -19)
    return done(m, 'near', 0.11, 0.05, 1.25)


@shot('land_turf', 2, win=0.12)
def land_turf(v, r):
    m = Mix(0.7)
    n = m.n
    k = [1.0, 0.92][v]
    m.add(weight(0.7, r, 112 * k, 48 * k, 0.03, 0.055, 1.7, 0.11), 0)
    m.add(whumpf(n, r, hit_env(n, 0.003, 0.045), 1100, 150, 0.04), -2.5)
    m.add(chunks(n, r, 40, [(0, 1), (0.05, 0.5), (0.085, 0.6), (0.18, 0.06), (0.28, 0)], (140, 560)), -4)
    m.add(crunch(n, r, 120, [(0, 0.8), (0.01, 1), (0.06, 0.5), (0.16, 0.12), (0.3, 0)], (1200, 4800), (1.1, 2.8)), -9)
    m.add(cloth(n, r, scurve(n, [(0, 0.3), (0.05, 1), (0.2, 0.25), (0.42, 0)]), 26, (160, 1200)), -8)
    m.add(rubble(n, r, 26, [(0, 0), (0.08, 0.2), (0.2, 1), (0.45, 0.4), (0.62, 0)], (1000, 4400)), -15)
    return done(m, 'near', 0.13, 0.08, 1.35)


@shot('jump', 2, win=0.1)
def jump(v, r):
    m = Mix(0.5)
    n = m.n
    k = [1.0, 1.1][v]
    e = scurve(n, [(0, 0.8), (0.012, 1), (0.06, 0.4), (0.15, 0.06), (0.25, 0)])
    m.add(crunch(n, r, 230, e, (600, 4200)), -2)
    m.add(chunks(n, r, 28, e ** 1.4), -6)
    m.add(thump(0.5, 92 * k, 156 * k, 0.05, 0.05, 0.004, 1.3), -3)
    c = curve(n, [(0, 320 * k), (0.11, 900 * k), (0.4, 520 * k)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.1), (0.085, 1), (0.2, 0.4), (0.4, 0)]), 1.1), -3)
    m.add(cloth(n, r, scurve(n, [(0, 0.2), (0.07, 1), (0.22, 0.4), (0.42, 0)]), 30, (170, 1300)), -5)
    m.add(powder(n, r, 1100, scurve(n, [(0, 0.5), (0.03, 1), (0.16, 0.3), (0.42, 0)])), -11)
    return done(m, 'near', 0.12, 0.05, 1.2)


@shot('land', 2, win=0.12)
def land(v, r):
    m = Mix(0.7)
    n = m.n
    k = [1.0, 0.92][v]
    m.add(weight(0.7, r, 122 * k, 54 * k, 0.028, 0.048, 1.7, 0.1), 0)
    m.add(whumpf(n, r, hit_env(n, 0.003, 0.04), 1700, 200, 0.036), -2)
    m.add(crunch(n, r, 360, [(0, 0.8), (0.01, 1), (0.05, 0.6), (0.085, 0.75), (0.14, 0.2), (0.3, 0.02), (0.4, 0)], (560, 4400)), -1)
    m.add(chunks(n, r, 48, [(0, 1), (0.05, 0.5), (0.085, 0.6), (0.18, 0.06), (0.28, 0)]), -4)
    m.add(cloth(n, r, scurve(n, [(0, 0.3), (0.05, 1), (0.2, 0.25), (0.42, 0)]), 26, (160, 1200)), -9)
    m.add(squeak(n, r, curve(n, [(0, 160), (0.2, 300)], True), hit_env(n, 0.02, 0.05)), -13)
    m.add(powder(n, r, 1900, [(0, 0.3), (0.03, 1), (0.12, 0.6), (0.32, 0.14), (0.66, 0)]), -10.5)
    m.add(lumps(n, r, 5, [(0, 0), (0.13, 0), (0.2, 1), (0.45, 0.2), (0.55, 0)], (0.3, 0.6)), -17)
    return done(m, 'near', 0.14, 0.08, 1.4)


@shot('dash', 2, win=0.12)
def dash(v, r):
    m = Mix(0.78)
    n = m.n
    k = [1.0, 1.1][v]
    c = curve(n, [(0, 400 * k), (0.055, 1500 * k), (0.17, 950 * k), (0.45, 380 * k), (0.75, 260)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.14), (0.05, 1), (0.13, 0.72), (0.27, 0.2), (0.6, 0)]), 1.0), 0)
    m.add(thump(0.6, 74 * k, 132 * k, 0.05, 0.07, 0.006, 1.4), -4)
    m.add(cloth(n, r, scurve(n, [(0, 0.2), (0.07, 1), (0.25, 0.55), (0.55, 0)]), 27, (170, 1400)), -4)
    m.add(crunch(n, r, 260, [(0, 1), (0.05, 0.6), (0.16, 0.2), (0.4, 0)], (700, 4600)), -6)
    m.add(powder(n, r, 3600, [(0, 0.5), (0.05, 1), (0.2, 0.55), (0.45, 0.14), (0.72, 0)]), -8)
    return done(m, 'near', 0.13, 0.05, 1.25)


# ================================================================ walls and roofs

@shot('stone', 6, win=0.1, extra=1.0)
def stone(v, r):
    m = Mix(0.95)
    n = m.n
    size = [1.0, 1.45, 0.75, 1.2, 2.0, 0.9][v]
    y = np.zeros((n, 2))
    place(y, stone_hit(r, size, 1.4, 0.2, 0.6), 0.0, 1.0)
    gap, g = r.uniform(0.07, 0.12), 0.5
    at = gap
    for _ in range([2, 1, 3, 2, 1, 4][v]):
        place(y, stone_hit(r, size * r.uniform(0.6, 0.95), 1.15, 0.15, 0.5), at, g, r.uniform(-0.35, 0.35))
        gap *= r.uniform(0.6, 0.85)
        g *= r.uniform(0.45, 0.7)
        at += gap
    m.add(y, 0)
    m.add(thump(0.5, 142 / size ** 0.3, 62 / size ** 0.3, 0.018, 0.04 * size ** 0.3, 0.0015, 1.5), -9)
    m.add(rubble(n, r, [180, 240, 300, 200, 280, 230][v], [(0, 1), (0.05, 0.6), (0.2, 0.3), (0.5, 0.07), (0.85, 0)]), -5.5)
    m.add(powder(n, r, 900, [(0, 0.2), (0.04, 1), (0.25, 0.3), (0.7, 0)], (1500, 6500)), -17)
    return done(m, 'near', 0.18, 0.08, 1.3, 2, 0.02)


@shot('wood', 6, win=0.1, extra=1.5)
def wood(v, r):
    m = Mix(0.85)
    y = np.zeros((m.n, 2))
    f0 = [225, 300, 180, 265, 345, 205][v]
    if v in (1, 4):
        place(y, wood_crack(r, 0.8, 0.9), 0.0, 1.0)
        place(y, wood_hit(r, f0, 1.6, 0.2), 0.012, 0.7)
    else:
        place(y, wood_hit(r, f0 * 1.15, 1.9, 0.18), 0.0, 1.0)
        place(y, wood_crack(r, 0.6, 0.6), 0.0, 0.75)
    gap, g = r.uniform(0.08, 0.13), 0.42
    at = gap
    for _ in range([2, 1, 2, 3, 1, 2][v]):
        place(y, wood_hit(r, f0 * r.uniform(1.05, 1.5), 1.5, 0.2), at, g, r.uniform(-0.35, 0.35))
        gap *= r.uniform(0.6, 0.85)
        g *= r.uniform(0.45, 0.65)
        at += gap
    m.add(y, 0)
    m.add(thump(0.5, 135, 72, 0.02, 0.04, 0.002, 1.3), -12)
    m.add(grains(m.n, r, 200, [(0, 1), (0.04, 0.5), (0.2, 0.14), (0.6, 0)], (1100, 5200), (1.5, 5), 1.3, 14, 0.7, 1.0, -1.5, follow=0.6), -9)
    return done(m, 'near', 0.18, 0.08, 1.2)


@shot('wood_break', 3, win=0.2)
def wood_break(v, r):
    m = Mix(1.5)
    n = m.n
    snap = [0.0, 0.075, 0.0][v]
    if v == 1:
        m.add(creak(0.16, r, [(0, 55), (0.16, 120)], (240, 3000), 12, 0.035, env=[(0, 0.6), (0.12, 1), (0.16, 0)]), -9)
    y = np.zeros((n, 2))
    place(y, wood_crack(r, 1.5, 1.4), snap, 1.0)
    place(y, wood_crack(r, 1.0, 1.0), snap + r.uniform(0.045, 0.07), 0.62, -0.25)
    place(y, wood_crack(r, 0.8, 1.0), snap + r.uniform(0.11, 0.16), 0.45, 0.3)
    for at in np.sort(r.uniform(0.28, 0.95, 5)):
        place(y, wood_hit(r, r.uniform(280, 620), 0.8), at, r.uniform(0.08, 0.26) * (1.15 - at), r.uniform(-0.6, 0.6))
    m.add(y, 0)
    m.add(thump(0.7, 132, 56, 0.03, 0.07, 0.002, 1.7), -6, snap + 0.012)
    if v == 2:
        m.add(creak(0.3, r, [(0, 90), (0.3, 38)], (200, 2600), 12, 0.04, env=[(0, 0), (0.05, 1), (0.3, 0)]), -8, 0.08, 0.2)
    m.add(grains(n, r, 330, [(0, 0.2), (snap + 0.02, 1), (0.2, 0.5), (0.45, 0.14), (0.9, 0.02), (1.3, 0)], (800, 5400), (1.5, 5),
                 1.15, 24, 0.8, 1.2, -1.6), -4)
    return done(m, 'near', 0.2, 0.1, 1.4, 2.5, 0.03)


@shot('glass', 4, win=0.15)
def glass(v, r):
    m = Mix(1.35)
    n = m.n
    m.add(grains(n, r, 420, [(0, 1), (0.012, 0.9), (0.04, 0.25), (0.12, 0.04), (0.2, 0)], (1500, 7200), (3, 13), 1.25, 24, 0.7, 0.8, -2.6), 0)
    pane = resonate(contact(n, 0.9, r, 0.4), r.uniform(0.9, 1.1) * np.array([410, 760, 1240, 1830]), [1, 0.8, 0.6, 0.5], [0.06, 0.05, 0.04, 0.03])
    m.add(pane, -4)
    m.add(thump(0.3, 190, 92, 0.015, 0.025, 0.001, 1.2), -9)
    y = np.zeros((n, 2))
    count = [46, 60, 38, 52][v]
    size = powerlaw(count, r, 1.3, 7)
    ats = np.sort(when(n, count, [(0, 1), (0.05, 0.75), (0.2, 0.35), (0.34, 0.5), (0.6, 0.2), (1.0, 0.02)], r)) / SR
    for at, z in zip(ats, size):
        f0 = np.exp(r.uniform(np.log(1500), np.log(4400))) * z ** -0.18
        place(y, glass_shard(r, f0, r.uniform(0.07, 0.34)), at, z ** 0.8 * (1 - 0.45 * at), r.uniform(-0.8, 0.8))
    m.add(lp(y, 7000, 1), -3)
    return done(m, 'near', 0.2, 0.1, 1.15)


@shot('tile', 4, win=0.15)
def tile(v, r):
    m = Mix(1.25)
    n = m.n
    y = np.zeros((n, 2))
    count = [9, 13, 7, 11][v]
    at = np.concatenate([[0.0], np.sort(when(n, count, [(0, 0.8), (0.12, 1), (0.35, 0.5), (0.7, 0.15), (1.0, 0)], r)) / SR])
    base = [880, 760, 1010, 830][v]
    for i, a in enumerate(at):
        g = 1.0 if i == 0 else r.uniform(0.22, 0.75) * (1 - 0.65 * a)
        place(y, clay_hit(r, base * r.uniform(0.78, 1.4), r.uniform(0.8, 1.3)), a, g, r.uniform(-0.5, 0.5) * (i > 0))
        if r.random() < 0.55:
            place(y, clay_hit(r, base * r.uniform(1.0, 1.6), 0.8), a + r.uniform(0.018, 0.045), g * 0.4, r.uniform(-0.5, 0.5))
    m.add(y, 0)
    m.add(rubble(n, r, 220, [(0, 1), (0.1, 0.6), (0.4, 0.2), (1.0, 0)], (1500, 6200)), -8)
    m.add(thump(0.5, 150, 80, 0.015, 0.03, 0.0015, 1.2), -7)
    return done(m, 'near', 0.18, 0.08, 1.15)


@shot('metal', 4, win=0.15)
def metal(v, r):
    m = Mix(1.5)
    f0 = [318, 246, 402, 280][v]
    y = np.zeros((m.n, 2))
    place(y, iron_hit(r, f0, [0.95, 1.2, 0.8, 1.05][v], 1.0, 32, slope=0.12, damp=0.32), 0, 1.0)
    gap, g = r.uniform(0.09, 0.15), 0.4
    at = gap
    for _ in range([1, 2, 3, 0][v]):
        place(y, iron_hit(r, f0 * r.uniform(0.96, 1.2), 0.4, 0.8, 22), at, g, r.uniform(-0.3, 0.3))
        gap *= r.uniform(0.6, 0.8)
        g *= 0.55
        at += gap
    m.add(eq(y, ('peak', 2900, -3, 0.8)), 0)
    m.add(thump(0.4, 170, 88, 0.014, 0.035, 0.001, 1.4), -8)
    return done(m, 'near', 0.2, 0.1, 1.2)


@shot('collapse', 3, win=0.4, max_push=3)
def collapse(v, r):
    d = [5.0, 5.4, 4.5][v]
    m = Mix(d)
    n = m.n
    s = [1.0, 1.1, 0.9][v]                                 # how slowly it goes
    stones = [stone_hit(r, r.uniform(0.6, 1.6), 1.0, 0.5, 0.45) for _ in range(12)]
    blocks = [stone_hit(r, r.uniform(1.8, 4.2), 0.9, 1.0, 0.35) for _ in range(7)]
    planks = [wood_hit(r, r.uniform(150, 420), 1.0) for _ in range(9)]
    snaps = [wood_crack(r, r.uniform(0.8, 1.8)) for _ in range(6)]
    tiles = [clay_hit(r, r.uniform(700, 1400)) for _ in range(9)]
    # it gives notice: timber takes the load, the first stones shift
    y = np.zeros((n, 2))
    place(y, snaps[0], 0.0, 0.9, -0.2)
    place(y, stones[2], 0.006, 0.8, 0.2)
    for at in np.sort(r.uniform(0.18, 1.05, 6)) * s:
        place(y, snaps[r.integers(6)], at, r.uniform(0.3, 0.9) * (0.5 + at), r.uniform(-0.6, 0.6))
    m.add(y, -6)
    m.add(creak(1.25 * s, r, [(0, 16), (0.5 * s, 30), (0.95 * s, 21), (1.25 * s, 48)], (82, 1500), 14, 0.09, 0.2,
                [(0, 0.15), (0.25, 0.8), (0.8 * s, 1), (1.25 * s, 0)]), -7, 0.03)
    # it goes: big pieces, each with its own weight
    for at, g, f in ((0.92, -1.5, 1.0), (1.3, 1.5, 0.88), (1.74, -0.5, 1.08), (2.3, -3.5, 0.95)):
        at *= s
        k = N(1.2)
        m.add(weight(1.6, r, 92 * f, 31 * f, 0.065, 0.15, 2.0, 0.35, 4, 0.02), g, at, r.uniform(-0.2, 0.2))
        m.add(whumpf(k, r, hit_env(k, 0.004, 0.11, 0.3), 2500, 150, 0.1), g - 2, at)
        m.add(crunch(k, r, 420, [(0, 1), (0.1, 0.5), (0.5, 0.05), (1, 0)], (420, 3800)), g - 5, at)
    # rubble: many hits, thinning as it settles
    dens = [(0, 0.015), (0.5 * s, 0.07), (0.88 * s, 0.45), (1.25 * s, 1), (2.1 * s, 0.8), (2.9 * s, 0.26), (3.8 * s, 0.05), (4.6 * s, 0.006), (d, 0)]
    y = np.zeros((n, 2))
    for at in when(n, 300, dens, r) / SR:
        late = np.clip((at - 1.2 * s) / (2.8 * s), 0, 1)
        u = r.random()
        bank = stones if u < 0.42 else blocks if u < 0.58 else planks if u < 0.78 else tiles if u < 0.94 else snaps
        h = bent(bank[r.integers(len(bank))], r.uniform(0.72, 1.3))
        far = r.random()
        if far > 0.5:
            h = lp(h, 5600 - 3300 * far, 1)
        place(y, h, at, powerlaw(1, r, 1.15, 14)[0] * (1 - 0.4 * late), r.uniform(-0.85, 0.85))
    m.add(y, 2.5)
    flow = curve(n, dens)
    m.add(rubble(n, r, 4200, flow ** 0.85, (480, 4800), (1.4, 5)), -7)
    low = shaped(n, r, [(18, -12), (36, -1), (70, 0), (130, -4), (300, -16), (900, -40)], 2)
    slow = lp(flow, 2.0, 1)
    m.add(low * (slow / slow.max() * (1 + 0.45 * drift(n, r, 6)))[:, None], -8)
    # dust and roof snow come down last
    m.add(powder(n, r, 12000, [(0, 0), (0.7 * s, 0.1), (1.3 * s, 0.8), (2.2 * s, 1), (3.2 * s, 0.5), (4.4 * s, 0.12), (d, 0)], (1500, 6800)), -13)
    dust = shaped(n, r, [(60, -20), (180, -4), (420, 0), (1100, -8), (3000, -20), (9000, -44)], 2)
    m.add(dust * (scurve(n, [(0, 0), (0.8 * s, 0.2), (1.7 * s, 1), (2.8 * s, 0.5), (4.6 * s, 0.05), (d, 0)]) *
                  (1 + 0.4 * drift(n, r, 9)))[:, None], -11)
    m.add(lumps(n, r, 34, [(0, 0), (1.8 * s, 0.2), (2.6 * s, 1), (4.0 * s, 0.4), (d - 0.2, 0)], (0.6, 1.8)), -13)
    return done(squash(norm(m.y), -12, 1.6, 0.02, 0.16), 'valley', 0.16, 0.5, 1.45)


@shot('bell', 1, win=0.4, names=['bell_a'])
def bell_a(v, r):
    m = Mix(8.5)
    m.add(bell(m.n, r, note('B3'), 8.5, 1.0), 0)
    m.add(iron_hit(r, 760, 0.35, 1.1, 20, 1.0), -9)
    m.add(thump(0.5, 160, 92, 0.01, 0.03, 0.001, 1.2), -12)
    return fade(place_in(eq(norm(m.y), ('high', 5000, -2, 0.7)), 'hall', 0.3, 0.3), 0, 1.6)


# ================================================================ ice

@shot('ice_grow', 3, win=0.25)
def ice_grow(v, r):
    d = [1.25, 1.45, 1.1][v]
    m = Mix(d + 0.45)
    n = m.n
    up = [(0, 0.12), (0.25 * d, 0.3), (0.7 * d, 0.85), (0.95 * d, 1), (d, 0.35), (d + 0.12, 0.02), (d + 0.4, 0)]
    rise = curve(n, [(0, 0.72), (d, 1.75)], True)
    m.add(grains(n, r, 760, up, (1100, 4800), (3, 16), 1.25, 26, 0.8, 1.4, -2.2, fcurve=rise), 0)
    y = np.zeros((n, 2))
    for at in np.sort(when(n, 30, up, r)) / SR:
        place(y, ice_tick(r, r.uniform(950, 2500) * (0.8 + 0.8 * at / d), r.uniform(0.03, 0.12)), at,
              r.uniform(0.3, 1) * (0.5 + 0.5 * at / d), r.uniform(-0.7, 0.7))
    place(y, ice_tick(r, 2100, 0.3), d - 0.015, 1.0)
    m.add(y, -2)
    y = np.zeros((n, 2))
    for at in np.sort(r.uniform(0.0, 0.92, 6)) * d:
        place(y, ice_chirp(0.16, r, r.uniform(380, 800), r.uniform(0.6, 1.5)), at, r.uniform(0.4, 1), r.uniform(-0.7, 0.7))
    m.add(y, -7)
    m.add(creak(d + 0.45, r, [(0, 60), (0.6 * d, 130), (d, 260), (d + 0.45, 260)], (380, 4200), 16, 0.03, 0.25,
                [(0, 0.3), (0.8 * d, 1), (d, 0.4), (d + 0.1, 0)]), -5)
    root = note(('D5', 'B4', 'E5')[v])
    y = np.zeros((n, 2))
    for i, (ratio, g) in enumerate(((1, 0.6), (1.5, 0.5), (2, 0.4), (3, 0.24), (4.5, 0.1))):
        place(y, crystal(n, root * ratio, 1.1, 0.7, r, 0, 0.9, 0.55 * d), 0.12 * i * d, g, (-0.5, 0.5, -0.3, 0.6, 0)[i])
    m.add(y, -7)
    air = shaped(n, r, [(800, -30), (2500, -8), (5000, 0), (8000, -4), (12000, -16)], 2) * (curve(n, up) ** 1.5)[:, None]
    m.add(air, -15)
    m.add(crystal(N(0.45), root * 4, 0.4, 0.6, r), -11, d - 0.01, 0.2)
    return done(m, 'hall', 0.1, 0.15, 1.15)


@shot('ice_break', 4, win=0.12)
def ice_break(v, r):
    m = Mix(1.15)
    n = m.n
    k = [1.0, 0.86, 1.14, 0.94][v]
    m.add(grains(n, r, 380, [(0, 1), (0.01, 1), (0.05, 0.4), (0.14, 0.1), (0.3, 0)], (900, 6000), (1.6, 7), 1.25, 24, 0.6, 1.1, -1.8), 0)
    m.add(thump(0.6, 215 * k, 86 * k, 0.018, 0.04, 0.0012, 1.6), -2)
    m.add(whumpf(n, r, hit_env(n, 0.0006, 0.018), 4200, 600, 0.018), -5, win=0.03)
    m.add(chunks(n, r, 40, [(0, 1), (0.03, 0.5), (0.12, 0.05), (0.2, 0)], (240, 900), (1.4, 4)), -5)
    m.add(ice_chirp(0.18, r, 420 * k, 0.9), -8, 0, -0.2)
    m.add(ice_chirp(0.14, r, 640 * k, 0.6), -12, 0.021, 0.35)
    count = [44, 34, 52, 40][v]
    size = powerlaw(count, r, 1.25, 8)
    y = np.zeros((n, 2))
    for at, z in zip(np.sort(when(n, count, [(0, 1), (0.05, 0.9), (0.16, 0.4), (0.32, 0.32), (0.6, 0.1), (0.9, 0)], r)) / SR, size):
        place(y, ice_tick(r, k * np.exp(r.uniform(np.log(1000), np.log(4000))) * z ** -0.2, r.uniform(0.035, 0.17)), at,
              z ** 0.7 * (1 - 0.5 * at), r.uniform(-0.8, 0.8))
    m.add(lp(y, 9500, 1), -2.5)
    m.add(powder(n, r, 1200, [(0, 0.4), (0.05, 1), (0.3, 0.3), (0.9, 0)], (2500, 8000)), -14)
    return done(m, 'near', 0.2, 0.1, 1.25)


@shot('freeze', 2, win=0.15)
def freeze(v, r):
    m = Mix(1.1)
    n = m.n
    lock = [0.33, 0.27][v]
    up = [(0, 0.25), (0.6 * lock, 0.8), (lock, 1), (lock + 0.05, 0.3), (lock + 0.2, 0.04), (0.9, 0)]
    rise = curve(n, [(0, 0.7), (lock, 1.9)], True)
    m.add(grains(n, r, 680, up, (1300, 5200), (3, 13), 1.3, 22, 0.85, 1.0, -2.4, fcurve=rise), -1)
    c = curve(n, [(0, 700), (lock, 4200), (0.7, 2800)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.15), (lock * 0.9, 1), (lock + 0.08, 0.3), (0.7, 0)]), 1.2, 1.6), -5)
    for at in r.uniform(0, lock, 4):
        m.add(ice_chirp(0.12, r, r.uniform(500, 900), 0.6), -11, at, r.uniform(-0.6, 0.6))
    m.add(ice_tick(r, 1500, 0.12), -2, lock, -0.15)
    m.add(ice_tick(r, 2250, 0.16), -5, lock + 0.012, 0.25)
    m.add(thump(0.4, 250, 100, 0.016, 0.04, 0.0015, 1.6), -2, lock)
    for i, q in enumerate([('D6', 'A6', 'E7'), ('B5', 'F#6', 'D7')][v]):
        m.add(crystal(N(0.75), note(q), 0.65, 0.6, r, 0, 0.8, 0.004), -10 - 2 * i, lock + 0.014 * i, (-0.4, 0.4, 0)[i])
    return done(m, 'hall', 0.1, 0.1, 1.15)


@shot('step_ice', 3, win=0.08)
def step_ice(v, r):
    m = Mix(0.36)
    n = m.n
    k = [1.0, 1.1, 0.9][v]
    m.add(thump(0.36, 175 * k, 92 * k, 0.012, 0.024, 0.0015, 1.3), -2)
    m.add(ice_tick(r, 1050 * k, 0.05), 0)
    m.add(ice_tick(r, 1600 * k, 0.04), -6, r.uniform(0.06, 0.09), 0.2)
    m.add(grains(n, r, 130, [(0, 1), (0.02, 0.6), (0.07, 0.5), (0.14, 0.12), (0.28, 0)], (900, 5000), (1.5, 7), 1.25, 16, 0.6, 0.8, -2), -3)
    slip = bp(white(n, r), 1500, 4400, 1) * scurve(n, [(0, 0), (0.03, 1), (0.1, 0.3), (0.2, 0)])
    m.add(slip, -15, 0, 0.1)
    if v != 1:
        m.add(ice_chirp(0.12, r, 520, 0.5), -13, 0.01, -0.3)
    return done(m, 'near', 0.14, 0.05, 1.15)


@shot('step_wood', 3, win=0.08, extra=2.5)
def step_wood(v, r):
    m = Mix(0.42)
    n = m.n
    f0 = [208, 236, 186][v]
    m.add(wood_hit(r, f0 * 1.25, 1.5, 0.22, 0.8), 0)
    m.add(wood_hit(r, f0 * 1.7, 1.2, 0.2, 0.6), -5, [0.082, 0.07, 0.093][v], 0.1)
    m.add(thump(0.42, 118, 74, 0.018, 0.032, 0.003, 1.2), -10)
    if v == 2:
        m.add(creak(0.2, r, [(0, 70), (0.2, 110)], (260, 2000), 10, 0.03, env=[(0, 0), (0.08, 1), (0.2, 0)]), -16, 0.06)
    m.add(crunch(n, r, 260, [(0, 1), (0.05, 0.4), (0.09, 0.5), (0.16, 0.1), (0.25, 0)], (900, 4000), span=12, follow=0.7), -7)
    return done(lp(m.y, 7000, 1), 'near', 0.16, 0.05, 1.2)


# ================================================================ fire

@shot('fire_whoosh', 3, win=0.25)
def fire_whoosh(v, r):
    m = Mix(1.6)
    n = m.n
    pk = [0.11, 0.16, 0.085][v]
    e = scurve(n, [(0, 0.14), (pk, 1), (pk + 0.16, 0.62), (0.62, 0.22), (1.05, 0.05), (1.5, 0)])
    m.add(flame(n, r, e, 3700), 0)
    c = curve(n, [(0, 210), (pk, 780), (0.5, 330), (1.6, 180)], True)
    m.add(whoosh(n, r, c, e ** 1.3, 0.9, 2.2), -2)
    m.add(thump(1.6, 94, 47, 0.07, 0.13, 0.02, 1.7), -3)
    m.add(sparks(n, r, 150, [(0, 0.2), (pk, 1), (0.7, 0.35), (1.3, 0)]), -5.5)
    m.add(powder(n, r, 1500, [(0, 0.2), (pk, 1), (0.4, 0.3), (1.1, 0)], (1700, 6000)), -12)                 # the snow it melts on the way
    return done(m, 'near', 0.18, 0.1, 1.35)


@shot('explode', 3, win=0.4, max_push=3)
def explode(v, r):
    m = Mix(3.0)
    n = m.n
    k = [1.0, 0.9, 1.1][v]
    m.add(weight(2.8, r, 122 * k, 33 * k, 0.065, 0.2, 2.4, 0.45, 5, 0.014), 0)
    m.add(thump(1.2, 74 * k, 38 * k, 0.05, 0.15, 0.012, 1.6), -7, 0.13)
    m.add(whumpf(n, r, hit_env(n, 0.0004, 0.007), 6500, 1400, 0.006), -5, win=0.02)
    m.add(whumpf(n, r, hit_env(n, 0.003, 0.13, 0.4, 0.28), 3900, 150, 0.13), 2)
    e = scurve(n, [(0, 0.3), (0.06, 1), (0.3, 0.62), (0.9, 0.2), (1.8, 0.03), (2.6, 0)])
    m.add(flame(n, r, e, 3200), -2)
    m.add(sparks(n, r, 260, [(0, 0.3), (0.1, 1), (0.6, 0.5), (1.6, 0.1), (2.6, 0)]), -11)
    low = shaped(n, r, [(18, -10), (38, 0), (75, -2), (160, -11), (450, -30), (2000, -60)], 2)
    m.add(low * (hit_env(n, 0.02, 0.42) * (1 + 0.45 * drift(n, r, 9)))[:, None], -10)
    m.add(crunch(n, r, 620, [(0, 1), (0.06, 0.7), (0.25, 0.25), (0.8, 0.05), (1.4, 0)], (420, 4200), (1, 3.4)), -2.5)
    bits = [stone_hit(r, r.uniform(0.4, 1.0), 1, 0.3) for _ in range(5)] + [wood_hit(r, r.uniform(260, 620)) for _ in range(5)]
    y = np.zeros((n, 2))
    for at in np.sort(when(n, 26, [(0, 0), (0.22, 0.1), (0.5, 1), (1.1, 0.7), (2.0, 0.08), (2.5, 0)], r)) / SR:
        place(y, lp(bent(bits[r.integers(10)], r.uniform(0.8, 1.4)), 4800, 1), at, r.uniform(0.3, 1), r.uniform(-0.85, 0.85))
    m.add(y, -11)
    m.add(powder(n, r, 5400, [(0, 0), (0.15, 0.4), (0.5, 1), (1.3, 0.5), (2.6, 0)], (1700, 7000)), -14)
    m.add(lumps(n, r, 20, [(0, 0), (0.4, 0.1), (0.8, 1), (1.7, 0.3), (2.6, 0)], (0.4, 1.4)), -17)
    return done(m, 'valley', 0.22, 0.7, 1.7, 4.5, 0.06)


@shot('comet', 1, win=0.4, exact=4.0)
def comet(v, r):
    d = 4.0
    m = Mix(d)
    n = m.n
    x = T(n) / d
    e = 0.05 + 0.6 * x ** 2.1 + 0.35 * x ** 9
    flut = 1 + 0.3 * drift(n, r, 15) + 0.2 * drift(n, r, 31)
    m.add(flame(n, r, e, 3600, 0, None, (9, 26), 0.6), 0, win=0.4)
    c = curve(n, [(0, 1750), (1.5, 1150), (3.0, 620), (4.0, 330)], True)
    m.add(whoosh(n, r, c, e * flut, 1.5, 1.9, 0.6), -1.5, win=0.4)
    w = np.zeros((n, 2))
    wf = curve(n, [(0, 1420), (2.0, 930), (3.4, 520), (4.0, 370)], True) * (1 + 0.006 * drift(n, r, 6))
    for ch in range(2):
        w[:, ch] = svf(svf(white(n, r), wf, 24, 'bp'), wf, 14, 'bp') + 0.3 * svf(white(n, r), wf * 2.01, 26, 'bp')
    m.add(w * scurve(n, [(0, 0.12), (1.6, 0.45), (2.8, 0.8), (4, 1)])[:, None], -11, win=0.4)
    m.add(sparks(n, r, 620, x ** 1.5 + 0.03) * (0.2 + 0.8 * x)[:, None], -9, win=0.4)
    low = shaped(n, r, [(20, -9), (45, 0), (90, -1), (190, -9), (500, -26), (2000, -52)], 2)
    m.add(low * (e ** 1.25 * (1 + 0.5 * drift(n, r, 11)))[:, None], -3, win=0.4)
    ph = TAU * np.cumsum(curve(n, [(0, 95), (3, 58), (4, 41)], True)) / SR
    m.add(np.sin(ph) * e ** 1.4, -8, win=0.4)
    return fade(sat(norm(m.y, 0.95), 1.7), 0.005, 0.0035)


@shot('steam', 2, win=0.25)
def steam(v, r):
    m = Mix(1.7)
    n = m.n
    k = [1.0, 0.85][v]
    e = hit_env(n, 0.012, 0.2 / k, 0.55, 0.3)
    m.add(hiss(n, r, e, 0.42), 0)
    c = curve(n, [(0, 900 * k), (0.05, 2400 * k), (0.5, 1400 * k), (1.7, 900 * k)], True)
    m.add(whoosh(n, r, c, e, 0.8, 2.0), -2)
    m.add(whumpf(n, r, hit_env(n, 0.004, 0.06), 1700, 280, 0.05), -4)
    m.add(thump(1.0, 122, 66, 0.03, 0.05, 0.004, 1.3), -6)
    return done(lp(m.y, 8000, 1), 'near', 0.2, 0.1, 1.2)


# ================================================================ gravity and time

def swirl(y, turns, depth=0.8):
    """Turn a stereo sound round the head; `turns` is the running number of turns."""
    p = np.sin(TAU * turns) * depth
    m = y.mean(1)
    s = (y[:, 0] - y[:, 1]) * 0.5
    return pan(m, p) + np.stack([s, -s], 1) * 0.6


@shot('gravity_open', 1, win=0.4)
def gravity_open(v, r):
    d, pk = 1.4, 1.17
    m = Mix(d)
    n = m.n
    t = T(n)
    e = np.where(t < pk, np.clip(t / pk, 0, 1) ** 2.1, np.exp(-(t - pk) / 0.055))
    e = np.maximum(e, 0.035 * (t < pk))
    ph = TAU * np.cumsum(curve(n, [(0, 150), (0.6, 88), (pk, 41), (d, 36)], True)) / SR
    m.add(sat(np.sin(ph) + 0.5 * np.sin(1.5 * ph + 0.3 * np.sin(TAU * 5.3 * t)) + 0.22 * np.sin(2.02 * ph), 1.5) * e, 0)
    c = curve(n, [(0, 3600), (0.7, 1250), (pk, 230), (d, 190)], True)
    m.add(whoosh(n, r, c, e ** 0.8, 1.5, 1.8, 0.6), -2)
    turn = np.cumsum(curve(n, [(0, 1.2), (pk, 7.5), (d, 8)])) / SR
    pulled = grains(n, r, 1200, np.clip(t / pk, 0.03, 1) ** 1.7 * (t < pk + 0.02), (600, 4800), (1.2, 4), 1.5, 18, 0.5, 0, -2,
                    fcurve=curve(n, [(0, 1.5), (pk, 0.55)], True))
    m.add(swirl(pulled, turn), -5)
    y = np.zeros((n, 2))
    for i, q in enumerate(('D4', 'G#4', 'D5', 'A5')):
        fr = note(q) * curve(n, [(0, 1.0), (0.52, 0.92), (pk, 0.5), (d, 0.47)], True) * (1 + 0.004 * np.sin(TAU * (3 + i) * t))
        y += swirl(pan(np.sin(TAU * np.cumsum(fr) / SR) * e), turn + i * 0.25)
    m.add(y, -8)
    m.add(thump(0.22, 92, 36, 0.03, 0.05, 0.003, 1.8), -2, pk - 0.004)
    return fade(done(m, 'hall', 0.12, 0.1, 1.45), 0, 0.12)


@shot('gravity_burst', 1, win=0.4)
def gravity_burst(v, r):
    d = 2.2
    m = Mix(d)
    n = m.n
    f = curve(n, [(0, 46), (0.035, 118), (0.12, 62), (0.5, 33), (d, 30)], True)
    m.add(sat(np.sin(TAU * np.cumsum(f) / SR) * hit_env(n, 0.006, 0.24, 0.5), 2.2), 0)
    m.add(whumpf(n, r, hit_env(n, 0.004, 0.12, 0.34), 3200, 140, 0.1), 0)
    c = curve(n, [(0, 260), (0.07, 1900), (0.3, 900), (1.2, 320), (d, 240)], True)
    m.add(whoosh(n, r, c, hit_env(n, 0.03, 0.16, 0.42), 1.1), -2)
    m.add(crunch(n, r, 620, [(0, 0.6), (0.02, 1), (0.15, 0.5), (0.6, 0.1), (1.2, 0)], (480, 4600), (1, 3)), -4)
    m.add(chunks(n, r, 90, [(0, 1), (0.1, 0.6), (0.5, 0.1), (0.9, 0)]), -5)
    turn = np.cumsum(curve(n, [(0, 7), (0.5, 3), (d, 1)])) / SR
    y = np.zeros((n, 2))
    for i, q in enumerate(('D4', 'A4', 'E5', 'A5', 'D6')):
        fr = note(q) * curve(n, [(0, 0.5), (0.09, 1.02), (0.4, 1.0), (d, 0.99)], True)
        s = np.sin(TAU * np.cumsum(fr) / SR + 0.8 * np.sin(TAU * np.cumsum(fr * 1.41) / SR) * hit_env(n, 0.001, 0.2))
        y += swirl(pan(s * hit_env(n, 0.03, 0.3 - 0.03 * i)), turn + 0.2 * i)
    m.add(y, -6)
    m.add(powder(n, r, 4600, [(0, 0.4), (0.08, 1), (0.6, 0.5), (1.9, 0)]), -11)
    m.add(lumps(n, r, 18, [(0, 0), (0.35, 0.2), (0.7, 1), (1.6, 0.1)], (0.4, 1.4)), -14)
    return fade(done(m, 'valley', 0.2, 0.5, 1.4), 0, 0.5)


def spun(n, r, speed, notes, bright=0.4):
    """A chord on a record whose speed is `speed` (1 = normal)."""
    y = np.zeros((n, 2))
    clock = np.cumsum(speed) / SR
    for i, q in enumerate(notes):
        for k, a in ((1, 1.0), (2, 0.35 * bright), (3, 0.22 * bright), (4.2, 0.1 * bright)):
            y += pan(np.sin(TAU * note(q) * k * clock + r.uniform(0, TAU)) * a, (-0.6, 0.6, -0.25, 0.25, 0)[i % 5])
    return norm(y) * (np.clip(speed, 0, 1) ** 0.55)[:, None]


@shot('time_stop', 1, win=0.3)
def time_stop(v, r):
    d, stop, last = 1.14, 0.74, 0.84
    m = Mix(d)
    n = m.n
    sp = np.clip(1 - T(n) / stop, 0, 1) ** 1.35
    m.add(spun(n, r, sp, ('D4', 'A4', 'E5', 'F#5', 'D6')) * hit_env(n, 0.01, 1.2)[:, None], -3)
    x = shaped(n, r, [(60, -8), (300, 0), (1500, -5), (5000, -14), (12000, -32)], 2)
    m.add(svf(x, 160 + 4300 * sp ** 1.4, 1.4) * (sp ** 0.8 * (1 + 0.5 * np.sin(TAU * 16 * np.cumsum(sp) / SR)))[:, None], -4)
    f = curve(n, [(0, 116), (stop, 26), (d, 24)], True)
    m.add(sat(np.sin(TAU * np.cumsum(f) / SR) * scurve(n, [(0, 0.2), (0.05, 1), (0.5, 0.7), (stop, 0.0), (d, 0)]), 1.6), -2)
    clock = np.cumsum(sp) / SR
    y = np.zeros((n, 2))
    k = 0
    while k * 0.052 < clock[-1] - 0.004:
        at = np.searchsorted(clock, k * 0.052) / SR
        place(y, tick(r, 1750 * (0.72 + 0.28 * sp[min(n - 1, N(at))]) * (1.0 if k % 2 else 1.12)), at, 0.8 + 0.2 * (k == 0), (-0.35, 0.35)[k % 2])
        k += 1
    m.add(y, -5)
    m.add(tick(r, 1500, 0.9), 0, last)
    for q, g, p in (('D6', -9, -0.3), ('A6', -12, 0.3), ('E7', -18, 0)):
        m.add(crystal(N(0.5), note(q), 0.7, 0.5, r, 0, 0.6, 0.002), g, last, p)
    m.add(thump(0.4, 86, 44, 0.03, 0.07, 0.003, 1.5), -4, last)
    return fade(done(m, 'hall', 0.16, 0.08, 1.2), 0, 0.24)


@shot('time_go', 1, win=0.3)
def time_go(v, r):
    d, full = 1.7, 0.46
    m = Mix(d)
    n = m.n
    sp = np.clip(T(n) / full, 0, 1) ** 1.7
    m.add(spun(n, r, np.maximum(sp, 0.02), ('D4', 'A4', 'E5', 'F#5', 'D6'), 0.6) *
          scurve(n, [(0, 0.6), (full, 1), (full + 0.35, 0.25), (1.3, 0)])[:, None], -4)
    x = shaped(n, r, [(60, -8), (300, 0), (1500, -4), (5000, -12), (12000, -30)], 2)
    m.add(svf(x, 180 + 5200 * sp ** 1.3, 1.3) * scurve(n, [(0, 0.12), (full, 1), (full + 0.16, 0.3), (1.0, 0)])[:, None], -4)
    clock = np.cumsum(sp) / SR
    y = np.zeros((n, 2))
    k = 0
    while k * 0.036 < np.interp(full * SR, np.arange(n), clock):
        at = np.searchsorted(clock, k * 0.036) / SR
        place(y, tick(r, 1500 + 700 * sp[min(n - 1, N(at))]), at, 0.8 + 0.2 * (k == 0), (-0.4, 0.4)[k % 2])
        k += 1
    m.add(y, -6)
    m.add(thump(1.0, 66, 104, 0.05, 0.13, 0.006, 1.6), -1, full)
    k = N(1.1)
    m.add(whumpf(k, r, hit_env(k, 0.003, 0.05), 2600, 260, 0.05), -4, full)
    for i, q in enumerate(('A5', 'D6', 'E6', 'F#6', 'A6')):
        m.add(crystal(N(1.0), note(q), 0.9, 0.8, r, 0, 0.8), -7 - i * 0.8, full + 0.018 * i, (-0.5, 0.5, -0.2, 0.3, 0)[i])
    m.add(powder(n, r, 1800, [(0, 0), (full, 0.2), (full + 0.03, 1), (full + 0.3, 0.3), (1.3, 0)]), -13)
    return fade(done(m, 'hall', 0.14, 0.1, 1.2), 0, 0.2)


@shot('rewind', 1, win=0.4)
def rewind(v, r):
    d = 2.5
    m = Mix(d)
    n = m.n
    y = np.zeros((n, 2))
    scale = ('D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6', 'D7')
    for at in np.sort(r.uniform(0, 1, 50)) ** 0.8 * (d - 0.25):
        up = at / d
        i = int(np.clip(r.normal(10 - 9 * (1 - up), 1.6), 0, 10))
        s = crystal(N(r.uniform(0.35, 0.8)), note(scale[i]), r.uniform(0.35, 0.8), 0.8, r, 0, 1.0)
        place(y, fade(s[::-1], 0.02, 0.004), max(0, at - 0.3), r.uniform(0.3, 1.0) * (0.5 + 0.5 * up), r.uniform(-0.8, 0.8))
    rate = np.cumsum(curve(n, [(0, 7), (2.3, 21), (d, 21)])) / SR
    m.add(y * (1 + 0.3 * np.sin(TAU * rate))[:, None], 0, win=0.2)
    k = N(1.1)
    for at, g in ((0.0, -7), (0.65, -5), (1.35, -2.5)):
        c = curve(k, [(0, 420), (0.95, 2600), (1.1, 2900)], True)
        m.add(whoosh(k, r, c, scurve(k, [(0, 0), (0.98, 1), (1.02, 0.1), (1.1, 0)]) ** 1.6, 1.3, 1.7), g, at)
    m.add(grains(n, r, 1100, curve(n, [(0, 0.15), (2.2, 1), (2.35, 0.1), (d, 0)]), (1500, 5200), (3, 12), 1.4, 16, 0.85, 0.5, -2.4), -8)
    f = curve(n, [(0, 46), (2.25, 98), (d, 104)], True)
    m.add(np.sin(TAU * np.cumsum(f) / SR) * scurve(n, [(0, 0.35), (2.2, 1), (2.32, 0.1), (d, 0)]), -11)
    m.add(tick(r, 2100, 0.7), -4, 2.27)
    m.add(crystal(N(0.23), note('D6'), 0.25, 0.7, r), -8, 2.27)
    return fade(done(m, 'hall', 0.16, None, 1.15), 0.002, 0.05)


# ================================================================ the mage's own sounds

@shot('flake', 5, win=0.15)
def flake(v, r):
    f = note(('C6', 'D6', 'E6', 'G6', 'A6')[v])
    m = Mix(0.95)
    n = m.n
    m.add(crystal(n, f, 0.62, 0.9, r, 0, 1.1, 0.0008), 0)
    m.add(crystal(n, f * 2, 0.34, 0.5, r, 0.021, 1.6, 0.0008), -10, 0, 0.45)
    m.add(crystal(n, f * 3, 0.22, 0.2, r, 0.046, 2.0, 0.0008), -17, 0, -0.5)
    m.add(grains(n, r, 30, [(0, 1), (0.02, 0.6), (0.09, 0.2), (0.2, 0)], (2600, 6800), (4, 14), 1.3, 10, 0.8, 0, -2), -12)
    m.add(ice_tick(r, 1900, 0.012), -14)
    return fade(place_in(norm(m.y), 'hall', 0.12, 0.05), 0, 0.15)


@shot('point', 1, win=0.3)
def point(v, r):
    m = Mix(2.2)
    n = m.n
    for i, (q, g) in enumerate((('B5', -5), ('D6', -4), ('E6', -3), ('F#6', 0))):
        at = 0.068 * i
        m.add(crystal(N(1.6), note(q), 1.0 + 0.2 * (i == 3), 1.0, r, 0, 0.9), g, at, (-0.45, 0.3, -0.15, 0.1)[i])
        m.add(ice_tick(r, note(q) * 2, 0.05), g - 9, at)
    for q, g, p in (('D5', -7, -0.3), ('A5', -6, 0.3), ('D6', -8, -0.5), ('A6', -6, 0.5), ('D7', -13, 0)):
        m.add(crystal(N(1.9), note(q), 1.5, 0.7, r, 0, 0.7, 0.006), g, 0.21, p)
    m.add(grains(n, r, 190, [(0, 0.3), (0.21, 1), (0.6, 0.5), (1.5, 0)], (3000, 7200), (8, 26), 1.4, 12, 0.9, 0, -2.5), -14)
    m.add(thump(0.6, 150, 98, 0.02, 0.05, 0.004, 1.2), -10)
    return fade(done(m, 'big', 0.2, 0.4, 1.08), 0, 0.5)


@shot('unlock', 1, win=0.4)
def unlock(v, r):
    bloom = 0.92
    m = Mix(3.6)
    n = m.n
    up = [(0, 0.15), (0.5, 0.5), (bloom, 1), (bloom + 0.06, 0.3), (bloom + 0.5, 0.05), (2, 0)]
    rise = curve(n, [(0, 0.75), (bloom, 1.8)], True)
    m.add(grains(n, r, 640, up, (1200, 4800), (4, 20), 1.3, 22, 0.85, 1.1, -2.4, fcurve=rise), -6)
    y = np.zeros((n, 2))
    for i, q in enumerate(('D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6', 'D7')):
        place(y, crystal(N(1.6), note(q), 0.9, 0.8, r, 0, 0.8), bloom * (1 - (1 - i / 11) ** 1.25), 0.6 + 0.04 * i, 0.7 * np.sin(i * 1.9))
    m.add(y, -4)
    for at in r.uniform(0, bloom, 4):
        m.add(ice_chirp(0.15, r, r.uniform(450, 800), 1.0), -14, at, r.uniform(-0.6, 0.6))
    m.add(pad(n, r, ('D4', 'A4', 'D5', 'E5', 'F#5', 'A5'), scurve(n, [(0, 0), (bloom, 1), (1.6, 0.75), (3.3, 0)])), -2)
    y = np.zeros((n, 2))
    for q, g, p in (('D5', 1, -0.4), ('A5', 1, 0.4), ('D6', 0.9, -0.15), ('E6', 0.6, 0.55), ('F#6', 0.85, 0.1), ('A6', 0.6, -0.5)):
        place(y, crystal(N(2.6), note(q), 2.2, 0.8, r, 0, 0.6), bloom, g, p)
    m.add(y, 0)
    m.add(thump(1.4, 110, 73.4, 0.04, 0.25, 0.006, 1.4), -5, bloom)
    m.add(powder(n, r, 2200, [(0, 0), (bloom, 0.4), (bloom + 0.04, 1), (1.6, 0.3), (2.8, 0)]), -16)
    return fade(done(m, 'big', 0.24, 0.6, 1.12), 0.001, 0.7)


@shot('ui', 3, win=0.08, names=['ui_move', 'ui_ok', 'ui_back'], match=False)
def ui(v, r):
    if v == 0:
        m = Mix(0.22)
        m.add(wood_soft(r, 720, m.n), 0)
        m.add(crunch(m.n, r, 30, [(0, 1), (0.012, 0.5), (0.05, 0)], (1400, 5200)), -7)
        m.add(crystal(m.n, note('A6'), 0.14, 0.3, r, 0, 1.2, 0.001), -9)
        return lp(m.y, 7500, 1)
    m = Mix(1.0)
    seq = (('A5', 0.0, -3), ('D6', 0.075, 0), ('F#6', 0.079, -9)) if v == 1 else (('D6', 0.0, -2), ('A5', 0.08, 0), ('D5', 0.084, -9))
    for q, at, g in seq:
        m.add(crystal(N(0.85), note(q), 0.5, 0.6, r, 0, 0.7, 0.001), g, at, 0.25 * (at > 0) - 0.1)
        m.add(wood_soft(r, note(q) * 0.5, N(0.2)), g - 4, at)
    m.add(crunch(m.n, r, 80, [(0, 1), (0.02, 0.5), (0.08, 0.7), (0.12, 0.2), (0.2, 0)], (1200, 5200)), -10 if v == 1 else -12)
    m.add(thump(0.4, 170, 105, 0.015, 0.028, 0.002, 1.2), -8)
    return fade(place_in(norm(m.y), 'hall', 0.08), 0, 0.2)


@shot('hearth_out', 1, win=0.4)
def hearth_out(v, r):
    m = Mix(5.2)
    k = N(2.2)
    m.add(hiss(k, r, hit_env(k, 0.01, 0.26, 0.6, 0.35), 0.55), 0)
    m.add(thump(1.0, 112, 50, 0.05, 0.12, 0.005, 1.7), -1)
    m.add(whumpf(k, r, hit_env(k, 0.004, 0.09, 0.2), 1900, 170, 0.08), -2)
    m.add(whoosh(k, r, curve(k, [(0, 900), (0.3, 760), (1.5, 210), (2.2, 160)], True), scurve(k, [(0, 0), (0.3, 1), (0.8, 0.6), (1.7, 0)]), 1.7, 1.8), -3, 0.12)
    m.add(flame(k, r, scurve(k, [(0, 1), (0.12, 0.7), (0.5, 0.18), (1.1, 0)]), 2000), -4)
    m.add(grains(k, r, 360, [(0, 0.2), (0.15, 1), (0.6, 0.5), (1.6, 0)], (1200, 5600), (1, 4), 1.3, 18, 0.85, 1.0, -2), -7, 0.05)
    # winter comes back
    k = N(4.2)
    m.add(pad(k, r, ('D3', 'A3', 'D4', 'F#4', 'A4', 'E5'), scurve(k, [(0, 0), (0.75, 1), (1.6, 0.8), (4.0, 0)])), -1, 0.72, win=0.3)
    y = np.zeros((k, 2))
    for i, (q, g) in enumerate((('A5', 0.7), ('F#5', 0.6), ('B5', 0.6), ('D6', 0.8), ('E6', 0.7), ('F#6', 1.0))):
        place(y, crystal(N(2.4), note(q), 1.7, 0.8, r, 0, 0.7), 0.13 * i, g, 0.6 * np.sin(2.1 * i))
    m.add(y, -4, 1.12)
    m.add(thump(1.6, 82, 73.4, 0.05, 0.3, 0.02, 1.2), -7, 1.1)
    m.add(powder(m.n, r, 4600, [(0, 0), (0.8, 0.1), (1.5, 1), (3.2, 0.5), (5, 0)]), -17)
    return fade(done(m, 'big', 0.2, 0.4, 1.15), 0, 1.1)


@shot('hurt', 2, win=0.12)
def hurt(v, r):
    m = Mix(0.75)
    n = m.n
    k = [1.0, 0.9][v]
    m.add(thump(0.75, 178 * k, 68 * k, 0.026, 0.06, 0.0015, 1.9), 0)
    m.add(whumpf(n, r, hit_env(n, 0.0012, 0.03), 2600, 280, 0.03), -2)
    m.add(cloth(n, r, hit_env(n, 0.006, 0.07), 34, (200, 1500)), -5)
    m.add(crunch(n, r, 180, [(0, 1), (0.03, 0.5), (0.12, 0.1), (0.3, 0)]), -4)
    for q, g, at in ((('F5', -5, 0.004), ('B4', -5, 0.004), ('A4', -7, 0.085)), (('E5', -5, 0.004), ('A#4', -5, 0.004), ('G#4', -7, 0.09)))[v]:
        m.add(wood_soft(r, note(q), N(0.4)), g, at)
        m.add(crystal(N(0.5), note(q), 0.28, 0.5, r), g - 8, at)
    m.add(powder(n, r, 900, [(0, 0.3), (0.03, 1), (0.2, 0.3), (0.6, 0)]), -14)
    return done(m, 'near', 0.16, 0.06, 1.35)


@shot('down', 1, win=0.25)
def down(v, r):
    m = Mix(3.0)
    k = N(0.9)
    m.add(cloth(k, r, scurve(k, [(0, 0.35), (0.2, 0.8), (0.42, 1), (0.6, 0.2), (0.85, 0)]), 20, (150, 1200)), -8)
    m.add(whoosh(k, r, curve(k, [(0, 700), (0.5, 260)], True), scurve(k, [(0, 0.3), (0.4, 1), (0.55, 0)]), 1.0), -9)
    hit = 0.5
    k = N(1.1)
    m.add(weight(1.1, r, 116, 48, 0.034, 0.066, 1.8, 0.14), 0, hit)
    m.add(whumpf(k, r, hit_env(k, 0.003, 0.05), 1700, 180, 0.045), -2, hit)
    m.add(crunch(k, r, 420, [(0, 0.8), (0.01, 1), (0.08, 0.6), (0.2, 0.15), (0.45, 0)]), -2, hit)
    m.add(powder(k, r, 2300, [(0, 0.2), (0.04, 1), (0.25, 0.4), (0.9, 0)]), -11, hit)
    m.add(wood_hit(r, 340, 0.8), -11, 0.74, 0.45)
    m.add(wood_hit(r, 390, 0.8), -16, 0.86, 0.5)
    for i, (q, at, g) in enumerate((('A5', 0.62, -7), ('F#5', 0.88, -8), ('G5', 1.2, -9), ('D5', 1.6, -8))):
        m.add(crystal(N(1.4), note(q) * (1 - 0.004 * i), 1.15, 0.7, r, 0, 0.5), g, at, 0.2 * (-1) ** i)
    m.add(pad(m.n, r, ('B2', 'F#3', 'B3', 'D4', 'G4'), scurve(m.n, [(0, 0), (0.62, 0), (1.4, 1), (2.9, 0)]), 5, 1500), -9, win=0.3)
    return fade(done(m, 'big', 0.16, 0.3, 1.2), 0, 0.8)


# ================================================================ cinderlings and the old stove

@shot('cinder_hop', 3, win=0.1)
def cinder_hop(v, r):
    m = Mix(0.5)
    n = m.n
    f0 = [520, 610, 455][v]
    y = np.zeros((n, 2))
    place(y, iron_hit(r, f0, 0.16, 1.0, 24, 0.4, 0.45, 0.5, 2400, 0.15), 0, 0.85)
    for at, g in zip(([0.055, 0.092], [0.05, 0.083, 0.12], [0.07, 0.115])[v], (0.36, 0.22, 0.13)):        # the door chatters
        place(y, iron_hit(r, f0 * r.uniform(1.9, 2.6), 0.07, 1.1, 10, 0.2, 0.4, 0.5, 3000, 0.1), at, g, r.uniform(-0.3, 0.3))
    m.add(eq(y, ('peak', 3000, -3, 0.9)), 0)
    m.add(thump(0.4, 165, 82, 0.018, 0.038, 0.002, 1.4), -2)
    m.add(crunch(n, r, 130, [(0, 1), (0.03, 0.5), (0.1, 0.1), (0.2, 0)]), -6)
    m.add(flame(n, r, hit_env(n, 0.015, 0.05), 1900), -9)
    return done(m, 'near', 0.15, 0.05, 1.25)


@shot('cinder_die', 3, win=0.2)
def cinder_die(v, r):
    m = Mix(1.3)
    n = m.n
    f0 = [470, 560, 410][v]
    y = np.zeros((n, 2))
    place(y, iron_hit(r, f0, 0.3, 1.0, 18, 0.7, 0.5, 0.55, 2600, 0.15), 0, 1.0)
    gap, at, g = [0.1, 0.085, 0.115][v], 0.16, 0.4
    for i in range(11):                                                                                 # the lid spins to rest
        place(y, iron_hit(r, f0 * 2.05 * (1 + 0.05 * (i % 2)), 0.06, 1.0, 9, 0.16, 0.4, 0.5, 3000, 0.08), at, g, 0.3 * (-1) ** i)
        gap *= 0.84
        at += max(gap, 0.018)
        g *= 0.83
    m.add(eq(y, ('peak', 3000, -3, 0.9)), 0)
    m.add(thump(0.5, 142, 64, 0.025, 0.058, 0.002, 1.5), -1.5)
    k = N(1.0)
    m.add(whoosh(k, r, curve(k, [(0, 480), (0.06, 1150), (0.6, 420), (1, 300)], True), scurve(k, [(0, 0.1), (0.05, 1), (0.2, 0.5), (0.8, 0)]), 0.8, 2.0), -3, 0.05)
    m.add(hiss(k, r, scurve(k, [(0, 0.2), (0.05, 1), (0.3, 0.4), (0.9, 0)]), 0.5), -10, 0.06)
    m.add(sparks(n, r, 40, [(0, 0.4), (0.06, 1), (0.4, 0.3), (0.9, 0)]), -11)
    return done(m, 'near', 0.17, 0.08, 1.25)


STONE_GROUND = [(18, -9), (34, 0), (65, -2), (140, -11), (400, -30)]


@shot('boss_step', 3, win=0.3)
def boss_step(v, r):
    m = Mix(2.1)
    n = m.n
    k = [1.0, 0.92, 1.07][v]
    m.add(weight(2.0, r, 88 * k, 29 * k, 0.058, 0.17, 2.4, 0.36, 4, 0.016), 0)
    m.add(iron_hit(r, 74 * k, 0.75, 0.42, 46, 2.0, 0.3, 0.42, 1700, 0.12), -2)
    m.add(whumpf(n, r, hit_env(n, 0.003, 0.08, 0.24), 2200, 130, 0.075), -2)
    m.add(crunch(n, r, 720, [(0, 1), (0.05, 0.8), (0.2, 0.3), (0.55, 0.06), (1.0, 0)], (360, 3700)), -2.5)
    m.add(chunks(n, r, 100, [(0, 1), (0.1, 0.5), (0.4, 0.08), (0.8, 0)], (95, 520)), -4)
    y = np.zeros((n, 2))
    for at in np.sort(r.uniform(0.07, 0.42, 7)):
        place(y, iron_hit(r, r.uniform(240, 620), 0.16, 0.9, 16, 0.4, 0.5, 0.5, 2300, 0.12), at, r.uniform(0.3, 1) * (1.1 - at), r.uniform(-0.6, 0.6))
    m.add(y, -9)
    m.add(shaped(n, r, STONE_GROUND, 2) * (hit_env(n, 0.03, 0.36) * (1 + 0.5 * drift(n, r, 9)))[:, None], -7)
    m.add(powder(n, r, 2800, [(0, 0.2), (0.1, 1), (0.6, 0.4), (1.7, 0)], (1500, 6500)), -14)
    return done(m, 'valley', 0.2, 0.5, 1.6, 3.5, 0.05)


@shot('boss_roar', 1, win=0.4)
def boss_roar(v, r):
    d = 2.75
    m = Mix(d)
    n = m.n
    e = scurve(n, [(0, 0.25), (0.1, 0.7), (0.3, 1), (1.3, 0.95), (1.8, 0.6), (2.25, 0.12), (2.6, 0)])
    f0 = curve(n, [(0, 44), (0.28, 82), (0.6, 74), (1.25, 86), (1.75, 60), (2.4, 34), (d, 32)], True)
    o = scurve(n, [(0, 0.05), (0.3, 1), (1.2, 0.85), (1.7, 0.45), (2.3, 0.05), (d, 0)])
    m.add(bellow(n, r, f0, e, o, 0.8, 0.4), 0, win=0.2)
    m.add(flame(n, r, e * (0.6 + 0.4 * o), 3400, 0, None, (11, 29), 0.6), -5, win=0.2)
    m.add(sparks(n, r, 220, e), -13)
    m.add(iron_hit(r, 118, 0.5, 0.7, 30, 1.2, 0.4, 0.45, 1900, 0.12), -2)                  # the door bursts open
    m.add(iron_hit(r, 205, 0.35, 0.9, 24, 0.8, 0.45, 0.5, 2200, 0.12), -8, 0.085, 0.3)
    m.add(thump(1.4, 80, 36, 0.09, 0.25, 0.008, 1.8), -4)
    y = np.zeros((n, 2))
    for at in np.arange(0.3, 1.7, 1 / 26):                                                  # loose plates chatter
        if r.random() < 0.5:
            place(y, iron_hit(r, r.uniform(380, 900), 0.05, 1.0, 8, 0.12, 0.4, 0.5, 2400, 0), at, r.uniform(0.3, 1), r.uniform(-0.7, 0.7))
    m.add(y, -13)
    return fade(done(m, 'valley', 0.2, 0.6, 1.45), 0, 0.3)


@shot('boss_slam', 1, win=0.4)
def boss_slam(v, r):
    m = Mix(3.4)
    n = m.n
    m.add(weight(3.2, r, 106, 28, 0.078, 0.22, 2.6, 0.5, 5, 0.02), 0)
    m.add(thump(1.4, 70, 33, 0.05, 0.16, 0.006, 1.7), -4, 0.07)
    m.add(iron_hit(r, 62, 1.1, 0.5, 52, 3.2, 0.3, 0.42, 1800, 0.1), -2)
    m.add(iron_hit(r, 96, 0.8, 0.6, 40, 1.4, 0.35, 0.45, 2000, 0.1), -5, 0.045, 0.25)
    m.add(whumpf(n, r, hit_env(n, 0.003, 0.12, 0.36), 3000, 125, 0.1), 0)
    m.add(crunch(n, r, 1300, [(0, 1), (0.05, 0.9), (0.25, 0.4), (0.8, 0.09), (1.6, 0)], (360, 4100), (1, 3)), -1.5)
    m.add(chunks(n, r, 170, [(0, 1), (0.12, 0.6), (0.6, 0.1), (1.2, 0)], (90, 520)), -3)
    bits = [stone_hit(r, r.uniform(0.6, 1.8), 1, 0.5) for _ in range(8)]
    y = np.zeros((n, 2))
    for at in np.sort(when(n, 36, [(0, 0), (0.15, 0.3), (0.45, 1), (1.1, 0.5), (2.2, 0)], r)) / SR:
        place(y, lp(bits[r.integers(8)], 4200, 1), at, r.uniform(0.25, 1) * (1.1 - at / 2.6), r.uniform(-0.85, 0.85))
    m.add(y, -9)
    m.add(shaped(n, r, STONE_GROUND, 2) * (hit_env(n, 0.04, 0.55) * (1 + 0.5 * drift(n, r, 8)))[:, None], -6)
    m.add(powder(n, r, 6200, [(0, 0.1), (0.2, 1), (0.9, 0.5), (2.6, 0)], (1500, 6800)), -12)
    m.add(lumps(n, r, 26, [(0, 0), (0.4, 0.2), (0.8, 1), (1.9, 0.2), (2.6, 0)], (0.6, 2.0)), -13)
    return done(m, 'valley', 0.24, 0.7, 1.75, 4.5, 0.06)


@shot('boss_spit', 2, win=0.25)
def boss_spit(v, r):
    m = Mix(1.5)
    n = m.n
    k = [1.0, 0.88][v]
    m.add(thump(1.5, 235 * k, 66 * k, 0.045, 0.075, 0.003, 2.2, 0.16), -3)
    pipe = resonate(contact(n, 6, r, 0.3) + 0.25 * contact(n, 9, r, 0.5, 0.02), k * np.array([96, 188, 292, 405, 540, 760]),
                    [1, 0.8, 0.7, 0.5, 0.35, 0.2], [0.24, 0.2, 0.16, 0.12, 0.1, 0.07])
    m.add(pipe, -1)
    e = scurve(n, [(0, 0.5), (0.03, 1), (0.16, 0.6), (0.6, 0.14), (1.2, 0)])
    m.add(flame(n, r, e, 3600), -1)
    m.add(sparks(n, r, 130, [(0, 1), (0.2, 0.6), (0.8, 0.12), (1.3, 0)]), -8)
    m.add(whoosh(n, r, curve(n, [(0, 260 * k), (0.05, 1150 * k), (0.4, 440), (1.5, 220)], True), e, 1.0, 2.0), -2)
    m.add(bellow(n, r, curve(n, [(0, 96 * k), (0.14, 62 * k), (1.5, 45)], True), scurve(n, [(0, 0.8), (0.02, 1), (0.14, 0.3), (0.26, 0)]),
                 scurve(n, [(0, 0.2), (0.04, 1), (0.2, 0.1), (1.5, 0)]), 0.6, 0.3), -3)
    return done(m, 'valley', 0.16, 0.4, 1.4)


@shot('boss_hit', 3, win=0.3)
def boss_hit(v, r):
    d = 2.9
    m = Mix(d)
    n = m.n
    f0 = [98, 82, 116][v]
    f, a, tt = iron_modes(r, f0, 44, (0.28, 0.72), 3.2, 0.12, 0.42)
    a = a / np.sqrt(1 + (f / 2100) ** 2.6)
    bloom = 0.004 + 0.05 * np.clip((f - 500) / 1500, 0, 1)                   # a gong's upper partials wake up late
    gong = np.stack([modal(n, f, a * r.uniform(0.6, 1.2, len(f)), tt, r, 0, bloom) for _ in range(2)], 1)
    m.add(gong, 1.5)
    m.add(iron_hit(r, f0 * 2.02, 0.5, 0.8, 34, 1.6, 0.4, 0.5, 2300, 0.2), 0)
    m.add(thump(1.4, 126, 50, 0.032, 0.085, 0.002, 1.9, 0.2), -4)
    m.add(whumpf(n, r, hit_env(n, 0.0008, 0.018), 3000, 320, 0.018), -5)
    m.add(crunch(n, r, 300, [(0, 1), (0.04, 0.5), (0.2, 0.1), (0.5, 0)]), -5)
    m.add(powder(n, r, 1500, [(0, 0.3), (0.04, 1), (0.3, 0.3), (1.0, 0)]), -15)
    return fade(done(eq(m.y, ('peak', 2700, -2.5, 0.8)), 'valley', 0.16, 0.4, 1.35), 0, 0.5)


@shot('boss_plate', 2, win=0.3)
def boss_plate(v, r):
    d = 2.4
    m = Mix(d)
    f0 = [150, 128][v]
    y = np.zeros((m.n, 2))
    for at, g in zip(([0, 0.045, 0.1, 0.128, 0.21], [0, 0.06, 0.088, 0.17])[v], (1.0, 0.7, 0.8, 0.5, 0.6)):       # rivets let go
        place(y, iron_hit(r, r.uniform(620, 1100), 0.13, 1.3, 14, 0.3, 0.3, 0.5, 3000, 0.4), at, g, r.uniform(-0.5, 0.5))
        place(y, thump(0.3, 210, 90, 0.012, 0.03, 0.001, 1.5), at, 0.8 * g)
    m.add(y, -4)
    m.add(creak(0.5, r, [(0, 46), (0.24, 118), (0.4, 70), (0.5, 60)], (190, 2700), 20, 0.12, 0.2,
                [(0, 0.1), (0.14, 1), (0.34, 0.7), (0.5, 0)], 0.5), -4, 0.03)
    off = [0.3, 0.27][v]
    k = N(d - off)
    t = T(k)
    f, a, tt = iron_modes(r, f0, 34, (0.25, 0.8), 1.5, 0.4, 0.5)
    a = a / np.sqrt(1 + (f / 2000) ** 2.4)
    plate = np.stack([modal(k, f, a * r.uniform(0.6, 1.2, len(f)), tt, r) for _ in range(2)], 1)
    bend = 1 + 0.42 * np.sin(TAU * np.cumsum(6.5 * np.exp(-t / 1.4) + 2.2) / SR) * np.exp(-t / 0.8)     # the sheet flexes as it flies
    m.add(plate * bend[:, None], 0, off)
    m.add(iron_hit(r, f0 * 1.9, 0.45, 0.9, 30, 1.2, 0.4, 0.5, 2300, 0.25), -2, off)
    m.add(thump(1.0, 114, 44, 0.04, 0.1, 0.002, 1.9), -1, off)
    m.add(whumpf(k, r, hit_env(k, 0.002, 0.05), 2600, 240, 0.05), -4, off)
    m.add(hiss(k, r, hit_env(k, 0.02, 0.16, 0.4), 0.4), -11, off)
    return fade(done(eq(m.y, ('peak', 2800, -3, 0.8)), 'valley', 0.18, 0.4, 1.35), 0, 0.4)


@shot('boss_death', 1, win=0.4)
def boss_death(v, r):
    d = 5.8
    m = Mix(d)
    n = m.n
    k = N(4.0)
    e = scurve(k, [(0, 0.5), (0.11, 1), (0.72, 0.8), (0.9, 0.4), (1.12, 0.85), (1.9, 0.6), (2.7, 0.38), (3.6, 0.06), (4.0, 0)])
    f0 = curve(k, [(0, 62), (0.18, 90), (0.8, 70), (0.95, 58), (1.17, 76), (2.0, 48), (2.9, 31), (4.0, 21)], True)
    o = scurve(k, [(0, 0.3), (0.18, 1), (0.8, 0.5), (1.17, 0.8), (2.2, 0.35), (4.0, 0)])
    m.add(bellow(k, r, f0, e, o, 0.8, 0.45), 0, win=0.2)
    m.add(flame(k, r, e, 2600, 0, None, (10, 26), 0.6), -7, win=0.2)
    y = np.zeros((n, 2))                                                                            # every joint shakes loose
    for at in np.sort(when(n, 70, [(0, 0.4), (0.63, 1), (1.45, 0.7), (2.35, 0.5), (3.8, 0.3), (4.7, 0.1), (5.4, 0)], r)) / SR:
        place(y, iron_hit(r, r.uniform(170, 720), r.uniform(0.08, 0.35), 0.9, 18, 0.5, 0.45, 0.5, 2300, 0.12), at, r.uniform(0.2, 1), r.uniform(-0.75, 0.75))
    m.add(y, -6)
    # the legs fold, the chimney goes, he sits down, he falls on his face
    for at, f, g, ring in ((1.35, 88, -4, 0.7), (2.2, 140, -5, 0.9), (2.45, 170, -7, 0.7), (3.1, 70, -1.5, 0.9), (4.15, 58, 2, 1.3)):
        m.add(iron_hit(r, f, ring, 0.55, 44, ring * 1.3 + 0.3, 0.35, 0.42, 1800, 0.12), g - 2, at, r.uniform(-0.25, 0.25))
        m.add(weight(1.8, r, 94, 30, 0.065, 0.18, 2.3, 0.4, 4, 0.02), g, at)
        k = N(1.6)
        m.add(whumpf(k, r, hit_env(k, 0.004, 0.12, 0.35), 2400, 130, 0.1), g - 2, at)
        m.add(crunch(k, r, 520, [(0, 1), (0.1, 0.6), (0.5, 0.1), (1.2, 0)], (380, 3800)), g - 4, at)
    m.add(creak(1.0, r, [(0, 22), (0.5, 52), (1.0, 30)], (95, 1500), 18, 0.16, 0.18, [(0, 0), (0.3, 0.8), (0.8, 1), (1, 0)]), -6, 2.2, -0.3)
    k = N(2.6)
    m.add(hiss(k, r, scurve(k, [(0, 0), (0.12, 1), (0.6, 0.5), (1.4, 0.2), (2.4, 0)]), 0.4), -8, 3.15)
    k = N(1.55)
    m.add(whoosh(k, r, curve(k, [(0, 620), (1.4, 170)], True), scurve(k, [(0, 0), (0.22, 1), (1.5, 0)]), 1.6), -8, 4.22)
    m.add(shaped(n, r, STONE_GROUND, 2) * (scurve(n, [(0, 0.3), (1.45, 0.6), (3.25, 0.7), (4.27, 1), (5.05, 0.3), (5.8, 0)]) *
                                           (1 + 0.5 * drift(n, r, 7)))[:, None], -7)
    m.add(powder(n, r, 6500, [(0, 0), (3.15, 0.2), (4.3, 1), (5.05, 0.5), (5.8, 0)], (1500, 6800)), -13)
    return fade(done(squash(norm(m.y), -14, 2.0, 0.015, 0.2), 'valley', 0.2, 0.2, 1.45), 0, 0.7)


# ================================================================ how the mage moves

@shot('step_out', 2, win=0.14)
def step_out(v, r):
    """The body falls to powder: a gasp, a crack of frost, and it is gone."""
    m = Mix(0.95)
    n = m.n
    k = [1.0, 1.08][v]
    c = curve(n, [(0, 900 * k), (0.035, 3400 * k), (0.12, 2100 * k), (0.32, 820 * k), (0.95, 380)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.1), (0.032, 1), (0.1, 0.72), (0.24, 0.3), (0.6, 0.04), (0.95, 0)]), 1.0, 1.9), 0)
    m.add(thump(0.6, 62 * k, 150 * k, 0.05, 0.075, 0.004, 1.5), -3)
    m.add(whumpf(n, r, hit_env(n, 0.0015, 0.03, 0.1, 0.2), 3600 * k, 420, 0.05), -3)
    m.add(powder(n, r, 6200, [(0, 0.5), (0.04, 1), (0.16, 0.7), (0.4, 0.3), (0.94, 0)], (2600, 9000)), -6)
    m.add(grains(n, r, 260, [(0, 1), (0.04, 0.8), (0.16, 0.3), (0.5, 0)], (1500, 6200), (3, 12), 1.3, 20, 0.85, 0.9, -2.2), -7)
    m.add(cloth(n, r, scurve(n, [(0, 0.7), (0.03, 1), (0.13, 0.4), (0.3, 0)]), 34, (200, 1700)), -8)
    for i, q in enumerate([('A5', 'E6', 'B6'), ('B5', 'F#6', 'C#7')][v]):
        m.add(crystal(N(0.7), note(q), 0.5, 0.7, r, 0, 0.9, 0.003), -13 - 1.5 * i, 0.02 + 0.022 * i, (-0.5, 0.5, 0)[i])
    return done(m, 'hall', 0.13, 0.1, 1.25, 2, 0.02)


@shot('step_in', 2, win=0.14)
def step_in(v, r):
    """Wound up out of the air, faster and faster, and there they stand."""
    m = Mix(0.8)
    n = m.n
    k = [1.0, 0.93][v]
    at = 0.075
    c = curve(n, [(0, 700 * k), (at, 2900 * k), (at + 0.08, 1100 * k), (0.5, 420 * k)], True)
    spin = 1 + 0.5 * np.sin(TAU * np.cumsum(curve(n, [(0, 16), (at, 36), (0.4, 13), (0.8, 9)])) / SR)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.1), (at, 1), (at + 0.06, 0.55), (0.35, 0.1), (0.65, 0)]) * spin, 1.1, 1.7), -1)
    j = N(0.6)
    m.add(weight(0.6, r, 122 * k, 60 * k, 0.03, 0.042, 1.6, 0.09), -3, at)
    m.add(whumpf(j, r, hit_env(j, 0.002, 0.035), 2100, 240, 0.04), -2, at)
    m.add(crunch(j, r, 220, [(0, 0.8), (0.01, 1), (0.06, 0.4), (0.2, 0)], (650, 4600)), -4, at)
    m.add(cloth(n, r, scurve(n, [(0, 0.1), (at + 0.02, 1), (at + 0.18, 0.55), (0.6, 0)]), 30, (170, 1500)), -4)
    m.add(powder(j, r, 1700, [(0, 0.6), (0.03, 1), (0.2, 0.3), (0.55, 0)]), -9, at)
    m.add(ice_tick(r, 1900 * k, 0.08), -12, at + 0.004, 0.2)
    return done(m, 'near', 0.14, 0.06, 1.25)


@shot('ghost_break', 3, win=0.12)
def ghost_break(v, r):
    """A figure of clear ice goes to pieces, and the pieces ring."""
    m = Mix(1.4)
    n = m.n
    k = [1.0, 0.9, 1.1][v]
    m.add(grains(n, r, 460, [(0, 1), (0.012, 1), (0.05, 0.45), (0.16, 0.14), (0.4, 0)], (1100, 6800), (2, 9), 1.25, 24, 0.7, 1.1, -1.9), 0)
    m.add(thump(0.5, 240 * k, 100 * k, 0.014, 0.03, 0.001, 1.6), -4)
    m.add(whumpf(n, r, hit_env(n, 0.0005, 0.012), 5200, 900, 0.014), -6, win=0.03)
    count = 70
    y = np.zeros((n, 2))
    for at, z in zip(np.sort(when(n, count, [(0, 1), (0.06, 0.9), (0.2, 0.4), (0.4, 0.3), (0.8, 0.1), (1.2, 0)], r)) / SR, powerlaw(count, r, 1.25, 8)):
        f = k * np.exp(r.uniform(np.log(1300), np.log(5000))) * z ** -0.2
        s = glass_shard(r, f, r.uniform(0.08, 0.32), 0.9) if r.random() < 0.4 else ice_tick(r, f, r.uniform(0.03, 0.14))
        place(y, s, at, z ** 0.7 * (1 - 0.5 * at), r.uniform(-0.85, 0.85))
    m.add(lp(y, 9800, 1), -1.5)
    for i, q in enumerate([('E6', 'B6', 'F#7'), ('D6', 'A6', 'E7'), ('F#6', 'C#7', 'A7')][v]):
        m.add(crystal(N(1.0), note(q), 0.8, 0.7, r, 0, 0.8, 0.001), -11 - 1.5 * i, 0.006 * i, (-0.4, 0.4, 0)[i])
    m.add(powder(n, r, 1500, [(0, 0.4), (0.05, 1), (0.3, 0.3), (0.9, 0)], (2500, 8000)), -13)
    return done(m, 'hall', 0.16, 0.15, 1.2)


@shot('skate_push', 4, win=0.1)
def skate_push(v, r):
    m = Mix(0.5)
    n = m.n
    k = [1.0, 1.1, 0.92, 1.05][v]
    d = [0.2, 0.17, 0.23, 0.19][v]
    e = scurve(n, [(0, 0), (0.014, 0.55), (d * 0.6, 1), (d, 0.3), (d + 0.12, 0)])
    f = curve(n, [(0, 1500 * k), (d, 3500 * k), (0.5, 2900)], True)
    air = np.stack([white(n, r), white(n, r)], 1)
    m.add(svf(air, f, 1.5, 'bp') * (e ** 1.3 * (1 + 0.3 * drift(n, r, 90)))[:, None], 0)
    m.add(svf(air, f * 0.42, 1.1, 'bp') * (e ** 1.6)[:, None], -5)
    m.add(grains(n, r, 300, e ** 1.4, (1300, 5600), (2, 8), 1.3, 18, 0.7, 0.9, -2), -4)
    m.add(crunch(n, r, 160, e ** 1.5, (620, 3800)), -7)
    m.add(thump(0.4, 128 * k, 70 * k, 0.02, 0.03, 0.006, 1.2), -9)
    m.add(ice_chirp(0.13, r, 560 * k, 0.4), -17, d * 0.5, 0.2)
    m.add(powder(n, r, 900, e), -13)
    return done(m, 'near', 0.13, 0.05, 1.15)


@shot('skid', 2, win=0.2)
def skid(v, r):
    """Both edges across: a long cut, and a wall of snow that rains down."""
    m = Mix(1.3)
    n = m.n
    k = [1.0, 0.92][v]
    e = scurve(n, [(0, 0.2), (0.012, 1), (0.12, 0.92), (0.3, 0.4), (0.46, 0.08), (0.62, 0)])
    f = curve(n, [(0, 3900 * k), (0.2, 2500 * k), (0.5, 1300 * k), (1.3, 900)], True)
    air = np.stack([white(n, r), white(n, r)], 1)
    m.add(svf(air, f, 0.9, 'bp') * (e * (1 + 0.35 * drift(n, r, 60)))[:, None], 0)
    m.add(crunch(n, r, 900, e ** 1.2, (560, 4700)), -1.5)
    m.add(chunks(n, r, 90, e ** 1.5, (130, 640)), -5)
    m.add(grains(n, r, 520, e ** 1.3, (1500, 6000), (2, 8), 1.3, 18, 0.8, 0.9, -2), -6)
    m.add(weight(0.6, r, 120 * k, 60 * k, 0.03, 0.05, 1.5, 0.1), -7)
    m.add(powder(n, r, 5200, [(0, 0.2), (0.06, 0.9), (0.2, 1), (0.5, 0.5), (0.9, 0.16), (1.25, 0)], (2100, 8200)), -7)
    m.add(lumps(n, r, 26, [(0, 0), (0.28, 0), (0.45, 1), (0.9, 0.4), (1.2, 0)], (0.3, 0.8)), -14)
    return done(m, 'near', 0.17, 0.12, 1.3)


@shot('perfect', 1, win=0.3)
def perfect(v, r):
    """The world holds its breath: everything falls away, one chord stays in the air."""
    m = Mix(2.3)
    n = m.n
    f = curve(n, [(0, 128), (0.12, 74), (0.7, 37), (2.3, 33)], True)
    m.add(sat(np.sin(TAU * np.cumsum(f) / SR) * scurve(n, [(0, 0), (0.008, 1), (0.25, 0.7), (0.9, 0.16), (1.6, 0)]), 1.7), -1)
    c = curve(n, [(0, 5200), (0.1, 3000), (0.55, 420), (2.3, 240)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.5), (0.02, 1), (0.2, 0.55), (0.7, 0.14), (1.2, 0)]), 1.1, 1.8), -4)
    for i, (q, g) in enumerate((('D5', -6), ('A5', -5), ('E6', -5), ('B6', -8), ('F#7', -13))):
        m.add(crystal(N(2.1), note(q), 1.9 - 0.2 * i, 0.9, r, 0, 0.7, 0.002), g, 0.014 * i, (-0.5, 0.45, -0.2, 0.3, 0)[i])
    at, gap = 0.05, 0.07
    y = np.zeros((n, 2))
    i = 0
    while at < 1.5:
        place(y, tick(r, 1700 * (0.98 ** i), 0.6), at, 0.9 ** i, (-0.4, 0.4)[i % 2])
        at += gap
        gap *= 1.42
        i += 1
    m.add(y, -10)
    m.add(thump(0.6, 70, 44, 0.03, 0.08, 0.004, 1.5), -7, 0.52)
    m.add(thump(0.6, 62, 40, 0.03, 0.09, 0.004, 1.5), -10, 0.72)
    m.add(grains(n, r, 200, [(0, 1), (0.1, 0.5), (0.8, 0.3), (1.8, 0)], (2800, 7400), (8, 26), 1.4, 12, 0.95, 0, -2.6), -14)
    return fade(done(m, 'big', 0.2, 0.3, 1.1), 0, 0.5)


@shot('wind', 5, win=0.12, names=['wind1', 'wind2', 'wind3', 'wind4', 'wind5'])
def wind_up(v, r):
    """One notch of drawing back: the higher, the more it wants to go."""
    m = Mix(0.62)
    n = m.n
    u = v / 4
    f = note(('D5', 'F#5', 'A5', 'D6', 'F#6')[v])
    m.add(tick(r, 1150 + 700 * u, 0.9), 0)
    m.add(ice_tick(r, f * 2, 0.05 + 0.04 * u), -5, 0.004, 0.2)
    m.add(creak(0.42, r, [(0, 70 + 60 * u), (0.12, 170 + 130 * u), (0.42, 90 + 60 * u)], (240, 2600), 12, 0.04, 0.2, [(0, 0.4), (0.07, 1), (0.2, 0.3), (0.4, 0)], 0.5), -4)
    m.add(crunch(n, r, 180, [(0, 0.8), (0.02, 1), (0.09, 0.4), (0.24, 0)], (600, 4200)), -4)
    m.add(thump(0.5, 78 + 30 * u, 120 + 60 * u, 0.05, 0.05 + 0.02 * u, 0.004, 1.5), -4 + 2 * u)
    c = curve(n, [(0, 300 + 200 * u), (0.16, 900 + 900 * u), (0.6, 420 + 300 * u)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.1), (0.12, 1), (0.28, 0.25), (0.55, 0)]), 1.2), -7 + 3 * u)
    m.add(crystal(N(0.55), f, 0.4 + 0.12 * u, 0.7, r, 0, 0.9, 0.002), -9 + 2 * u, 0.006, -0.2)
    return done(m, 'near', 0.12, 0.06, 1.25)


@shot('hurl', 3, win=0.25)
def hurl(v, r):
    """All of it let go at once."""
    m = Mix(1.6)
    n = m.n
    k = [1.0, 0.92, 1.08][v]
    c = curve(n, [(0, 260 * k), (0.07, 1250 * k), (0.2, 700 * k), (0.6, 300 * k), (1.6, 170)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.12), (0.062, 1), (0.16, 0.75), (0.4, 0.3), (1.0, 0.05), (1.5, 0)]), 0.85, 1.7), 0)
    low = shaped(n, r, [(20, -12), (45, 0), (95, -2), (200, -14), (600, -36)], 2)
    m.add(low * scurve(n, [(0, 0.1), (0.07, 1), (0.25, 0.5), (0.9, 0.08), (1.4, 0)])[:, None], -3)
    m.add(weight(1.2, r, 96 * k, 42 * k, 0.05, 0.1, 2.0, 0.25), -2, 0.028)
    m.add(whumpf(n, r, hit_env(n, 0.004, 0.05, 0.14, 0.3), 2700 * k, 210, 0.07), -4)
    m.add(crunch(n, r, 520, [(0, 1), (0.05, 0.8), (0.12, 0.3), (0.35, 0.03), (0.6, 0)], (560, 4600)), -5)
    m.add(cloth(n, r, scurve(n, [(0, 0.3), (0.07, 1), (0.25, 0.4), (0.6, 0)]), 28, (150, 1300)), -6)
    m.add(powder(n, r, 4600, [(0, 0.6), (0.06, 1), (0.3, 0.45), (0.8, 0.12), (1.4, 0)]), -9)
    return done(m, 'valley', 0.15, 0.25, 1.5, 3, 0.04)


@shot('poof', 2, win=0.15)
def poof(v, r):
    """A big ball let go of: it slumps to nothing."""
    m = Mix(0.95)
    n = m.n
    k = [1.0, 0.9][v]
    m.add(whumpf(n, r, hit_env(n, 0.012, 0.07, 0.2, 0.3), 1700 * k, 190, 0.09), 0)
    m.add(crunch(n, r, 420, [(0, 0.5), (0.04, 1), (0.16, 0.5), (0.4, 0.08), (0.6, 0)], (460, 3600)), -3)
    m.add(powder(n, r, 4200, [(0, 0.2), (0.06, 0.9), (0.2, 1), (0.5, 0.35), (0.94, 0)]), -5)
    m.add(lumps(n, r, 16, [(0, 0), (0.18, 0), (0.28, 1), (0.6, 0.3), (0.8, 0)], (0.3, 0.8)), -10)
    m.add(thump(0.5, 120 * k, 66 * k, 0.04, 0.05, 0.01, 1.3), -8)
    return done(m, 'near', 0.14, 0.08, 1.2)


@shot('stomp', 2, win=0.25)
def stomp(v, r):
    """Down from high up, on one knee, and the snow stands up all round."""
    m = Mix(1.7)
    n = m.n
    k = [1.0, 0.93][v]
    m.add(weight(1.4, r, 118 * k, 38 * k, 0.05, 0.11, 2.1, 0.26, 5), 0)
    m.add(whumpf(n, r, hit_env(n, 0.0006, 0.01), 4400, 800, 0.01), -7, win=0.02)
    m.add(whumpf(n, r, hit_env(n, 0.004, 0.08, 0.2, 0.25), 2200 * k, 160, 0.08), -1)
    m.add(crunch(n, r, 900, [(0, 0.9), (0.012, 1), (0.08, 0.7), (0.2, 0.25), (0.5, 0.04), (0.9, 0)], (460, 4500)), -1)
    m.add(chunks(n, r, 110, [(0, 1), (0.06, 0.7), (0.2, 0.15), (0.6, 0)]), -4)
    m.add(cloth(n, r, scurve(n, [(0, 0.4), (0.06, 1), (0.25, 0.3), (0.5, 0)]), 24, (150, 1200)), -9)
    m.add(powder(n, r, 6000, [(0, 0.3), (0.05, 0.9), (0.18, 1), (0.6, 0.45), (1.2, 0.12), (1.65, 0)]), -8)
    m.add(lumps(n, r, 34, [(0, 0), (0.25, 0), (0.45, 1), (0.9, 0.5), (1.5, 0)], (0.3, 1.0)), -13)
    return done(m, 'valley', 0.17, 0.3, 1.5, 4, 0.04)


@shot('twirl', 2, win=0.14)
def twirl(v, r):
    """Off nothing but air: a turn, a ring of flakes."""
    m = Mix(0.85)
    n = m.n
    k = [1.0, 1.1][v]
    c = curve(n, [(0, 520 * k), (0.09, 1500 * k), (0.3, 900 * k), (0.8, 480 * k)], True)
    spin = 1 + 0.55 * np.sin(TAU * np.cumsum(curve(n, [(0, 17), (0.12, 13), (0.5, 7), (0.85, 5)])) / SR)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.2), (0.05, 1), (0.25, 0.5), (0.6, 0.06), (0.8, 0)]) * spin, 1.1, 1.9), 0)
    m.add(cloth(n, r, scurve(n, [(0, 0.3), (0.05, 1), (0.3, 0.5), (0.6, 0)]), 26, (170, 1400)), -4)
    m.add(thump(0.5, 96 * k, 190 * k, 0.06, 0.055, 0.004, 1.3), -5)
    m.add(powder(n, r, 2600, [(0, 0.6), (0.05, 1), (0.3, 0.35), (0.7, 0)]), -8)
    for i, q in enumerate([('D6', 'A6', 'D7'), ('E6', 'B6', 'E7')][v]):
        m.add(crystal(N(0.6), note(q), 0.45, 0.8, r, 0, 0.9, 0.001), -12 - i, 0.03 + 0.034 * i, (-0.5, 0.5, 0)[i])
    return done(m, 'near', 0.15, 0.06, 1.15)


@shot('catch', 2, win=0.1)
def catch(v, r):
    """Something hot stops dead in a mitten full of snow."""
    m = Mix(0.9)
    n = m.n
    k = [1.0, 1.08][v]
    m.add(thump(0.5, 210 * k, 92 * k, 0.018, 0.035, 0.001, 1.7), 0)
    m.add(whumpf(n, r, hit_env(n, 0.0005, 0.012), 3800, 600, 0.014), -3, win=0.03)
    m.add(crunch(n, r, 240, [(0, 1), (0.02, 0.8), (0.08, 0.25), (0.2, 0)], (650, 4600)), -3)
    m.add(hiss(n, r, scurve(n, [(0, 0), (0.03, 0.9), (0.18, 0.5), (0.55, 0.06), (0.8, 0)])), -8)
    for i, q in enumerate([('A5', 'D6', 'A6'), ('B5', 'E6', 'B6')][v]):
        m.add(crystal(N(0.7), note(q), 0.55, 0.9, r, 0, 0.9, 0.001), -7 - i, 0.012 + 0.04 * i, (-0.3, 0.3, 0)[i])
    m.add(ice_tick(r, 2100, 0.07), -7, 0.003)
    return done(m, 'near', 0.15, 0.08, 1.25)


@shot('decoy', 1, win=0.2)
def decoy(v, r):
    """Three balls on top of each other in a third of a second, and a hat."""
    m = Mix(1.2)
    n = m.n
    for i, (at, f, g) in enumerate(((0.0, 110, 0), (0.105, 150, -1), (0.2, 205, -2))):
        j = N(0.5)
        m.add(thump(0.4, f, f * 1.75, 0.03, 0.04, 0.003, 1.5), g - 1, at)
        m.add(whumpf(j, r, hit_env(j, 0.002, 0.026), 2400 + 500 * i, 300, 0.03), g - 2, at)
        m.add(crunch(j, r, 200, [(0, 0.8), (0.02, 1), (0.07, 0.3), (0.16, 0)], (600, 4300)), g - 3, at)
        m.add(crystal(N(0.5), note(('D5', 'A5', 'D6')[i]), 0.35, 0.7, r, 0, 0.9, 0.001), -13, at + 0.01, (-0.3, 0.3, 0)[i])
    m.add(wood_hit(r, 340, 0.6, 0.5), -9, 0.33, 0.1)
    m.add(cloth(N(0.3), r, hit_env(N(0.3), 0.01, 0.05), 26, (200, 1200)), -10, 0.32)
    m.add(powder(n, r, 2600, [(0, 0.5), (0.22, 1), (0.5, 0.3), (1.0, 0)]), -10)
    return done(m, 'near', 0.15, 0.08, 1.25)


@shot('trick', 4, win=0.15, names=['trick1', 'trick2', 'trick3', 'trick4'])
def trick(v, r):
    """The longer the run of tricks, the higher it rings."""
    m = Mix(1.2)
    n = m.n
    run = ('D5', 'F#5', 'A5', 'B5', 'D6', 'F#6', 'A6', 'D7')
    for i in range(3):
        q = note(run[v + i])
        m.add(crystal(N(1.0), q, 0.6 + 0.12 * i, 0.9, r, 0, 1.0, 0.001), -4 + 1.5 * i, 0.055 * i, (-0.35, 0.35, 0)[i])
        m.add(ice_tick(r, q * 2, 0.04), -13, 0.055 * i)
    c = curve(n, [(0, 700), (0.14, 2300), (0.5, 900)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0.1), (0.1, 1), (0.25, 0.3), (0.5, 0)]), 1.2), -10)
    m.add(thump(0.4, 120, 180, 0.03, 0.04, 0.003, 1.2), -9)
    return fade(done(m, 'hall', 0.15, 0.1, 1.08), 0, 0.3)


@shot('memory', 1, win=0.4)
def memory(v, r):
    """Something you once knew comes back: a music box in another room, then right here."""
    m = Mix(3.2)
    n = m.n
    m.add(pad(n, r, (note('D4'), note('A4'), note('E5'), note('F#5')), scurve(n, [(0, 0), (0.35, 0.8), (1.1, 1), (2.2, 0.4), (3.1, 0)]), 5, 2200), -7)
    for i, (q, at, g) in enumerate((('F#5', 0.0, -6), ('A5', 0.15, -5), ('E6', 0.30, -3), ('C#6', 0.51, -3), ('D6', 0.68, 0), ('F#6', 0.68, -5), ('A6', 0.72, -8))):
        m.add(crystal(N(1.9), note(q), 1.2 + 0.1 * i, 1.0, r, 0, 0.8, 0.001), g, at, (-0.4, 0.35, -0.15, 0.3, 0, -0.5, 0.5)[i])
        m.add(ice_tick(r, note(q) * 2, 0.03), g - 11, at)
    c = curve(n, [(0, 380), (0.68, 1500), (1.6, 700), (3.2, 420)], True)
    m.add(whoosh(n, r, c, scurve(n, [(0, 0), (0.6, 0.9), (0.75, 1), (1.6, 0.2), (2.6, 0)]), 1.0, 1.6), -13)
    m.add(thump(0.9, 74, 110, 0.05, 0.1, 0.01, 1.3), -9, 0.68)
    return fade(done(m, 'big', 0.22, 0.5, 1.06), 0, 0.7)


# ================================================================ render

LETTERS = 'abcdefghij'


def names_of(name):
    fn, count, opt = GROUPS[name]
    if 'names' in opt:
        return opt['names']
    return [name] if count == 1 else [f'{name}_{LETTERS[i]}' for i in range(count)]


def render(name):
    fn, count, opt = GROUPS[name]
    raw = {}
    for i, full in enumerate(names_of(name)):
        y = np.nan_to_num(fn(i, seeded(full)))
        raw[full] = y[:N(opt['exact'])] if 'exact' in opt else dsp.trim(y, tail=opt.get('tail', -60.0))
    if opt.get('match', True):
        out = dsp.master_group(raw, opt.get('win', 0.2), opt.get('max_push', 6.0), extra=opt.get('extra', 0.0))
    else:
        out = {k: norm(hp(x, 18, 2), db(-1)) for k, x in raw.items()}
    for full, y in out.items():
        dsp.save(full, y)
    return name, {k: round(len(x) / SR, 2) for k, x in out.items()}


if __name__ == '__main__':
    want = [a for a in sys.argv[1:] if not a.startswith('-')]
    todo = [g for g in GROUPS if not want or any(g == w or w in names_of(g) for w in want)]
    if len(todo) == 1:
        print(*render(todo[0]))
    else:
        with Pool(min(2, len(todo)), maxtasksperchild=12) as pool:
            for name, got in pool.imap_unordered(render, todo):
                print(name, got, flush=True)
