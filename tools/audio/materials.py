"""What things are made of: snow, stone, timber, glass, clay, iron, ice, fire, air."""
import dsp  # before numpy: it keeps every process to one thread
import numpy as np

from dsp import (N, SR, T, TAU, bp, contact, convolve, curve, drift, grains, hit_env, hp, lp, modal, norm, note, pan, place, resonate,
                 room, sat, seeded, shaped, st, stick_slip, svf, when, white)

# ---------------------------------------------------------------- weight and air


def thump(dur, f0, f1, tf, ta, atk=0.002, drive=1.5, ta2=None, h2=0.0):
    """A body with a falling pitch: the weight under every hit. Mono, peak near 1."""
    n = N(dur)
    t = T(n)
    ph = TAU * np.cumsum(f1 + (f0 - f1) * np.exp(-t / tf)) / SR
    e = hit_env(n, atk, ta, ta2)
    y = np.sin(ph) * e
    if h2:
        y += h2 * np.sin(2 * ph + 0.4) * e ** 1.6
    return sat(y, drive)


def weight(dur, r, f0, f1, tf, ta, drive=1.6, ta2=None, parts=4, spread=0.011):
    """A soft heavy body: not one drum but several lumps landing almost together, each a little different."""
    n = N(dur)
    y = np.zeros((n, 2))
    for i in range(parts):
        k = 1 + (r.uniform(-0.13, 0.15) if i else 0)
        x = thump(dur, f0 * k, f1 * (1 + (k - 1) * 0.6), tf * r.uniform(0.8, 1.2), ta * (1 - 0.13 * i), 0.0022 + 0.001 * i, 1.0, ta2 and ta2 * (1 - 0.15 * i))
        if i:
            x = hp(x, f1 * 1.7, 2)                                       # only the first lump carries the deep end: nothing cancels it
        place(y, x, 0 if i == 0 else i * spread * r.uniform(0.7, 1.3), 1.0 if i == 0 else 0.62 * r.uniform(0.6, 1.0), r.uniform(-0.12, 0.12) * i / parts)
    x = lp(lp(white(n, r), 210, 2), 260, 1) * hit_env(n, 0.003, ta * 0.8)
    y += 0.35 * pan(x / (np.abs(x).max() + 1e-9))
    return sat(y / np.abs(y).max(), drive)


def whumpf(n, r, env, hi, lo, tf, q=0.62, side=0.55):
    """Air and snow pressed out of the way: noise whose top closes as fast as the blow dies."""
    t = T(n)
    fc = lo + (hi - lo) * np.exp(-t / tf)
    m = svf(svf(white(n, r), fc, q), fc * 1.25, 0.7)
    s = svf(svf(white(n, r), fc, q), fc * 1.25, 0.7)
    s = hp(s, 170, 1)
    y = np.stack([m + side * s, m - side * s], 1) * env[:, None]
    return hp(y, 45, 1)


def powder(n, r, count, dens, f=(2300, 8200), air=0.35, tilt=-2.6, spread=0.9):
    """Powder in the air: thousands of light specks thinning out as they come down, never plain hiss."""
    d = curve(n, dens) if isinstance(dens, (list, tuple)) else np.asarray(dens, float)
    y = grains(n, r, int(count * 1.6), d, f, (0.8, 2.2), alpha=2.0, span=8, spread=spread, tilt=tilt, bigger_lower=0.2, follow=0.3)
    y /= np.sqrt(np.mean(y ** 2)) + 1e-12
    if air:
        a = shaped(n, r, [(300, -40), (1200, -14), (2600, -2), (4200, 0), (7000, -5), (11000, -16), (17000, -34)], 2)
        a = a * (d / (d.max() + 1e-9))[:, None] ** 0.8
        flick = 0.72 + 0.5 * drift(n, r, 46)
        a = a * flick[:, None] / (np.sqrt(np.mean(a ** 2)) + 1e-12)
        y = y + air * a
    return norm(lp(y, 10500, 1))


def crunch(n, r, count, dens, f=(620, 4600), q=(0.8, 2.2), alpha=1.35, span=26, cluster=0.9, spread=0.65, tilt=-1.2, follow=0.35):
    """Packed snow giving way: hundreds of small fractures, each big one setting off a few more."""
    return norm(grains(n, r, count, dens, f, q, alpha, span, spread, cluster, tilt, follow=follow))


def chunks(n, r, count, dens, f=(150, 720), q=(0.9, 1.9), spread=0.4):
    """The lumps inside the crunch."""
    return norm(grains(n, r, count, dens, f, q, 1.2, 9, spread, 0.4, -1.0))


def rubble(n, r, count, dens, f=(900, 5600), q=(2.0, 6.0)):
    """Crumbs of mortar and stone chasing the big pieces."""
    return norm(grains(n, r, count, dens, f, q, 1.2, 22, 0.8, 0.7, -2.0))


def clump(r, size=1.0):
    """One lump of snow falling back on snow: a dull pat, no tone to it."""
    k = size ** 0.4
    n = N(0.15 * k)
    y = 0.4 * pan(thump(0.15 * k, 185 / k, 112 / k, 0.009, 0.015 * k, 0.0015, 1.2))
    y = y + 0.85 * norm(grains(n, r, int(70 * size) + 24, [(0, 1), (0.012, 0.7), (0.05, 0.08), (0.12, 0)], (380, 2600), (0.8, 2.0), 1.9, 8, 0.5, 0.3, -1.6))
    y = y + 0.65 * whumpf(n, r, hit_env(n, 0.0015, 0.013 * k), 2300, 300, 0.014)
    return norm(y)


def lumps(n, r, count, dens, size=(0.4, 1.2), spread=0.8):
    """Lumps coming back down, one soft pat each."""
    y = np.zeros((n, 2))
    for at in np.sort(when(n, count, dens, r)):
        s = r.uniform(*size)
        place(y, clump(r, s), at / SR, s * r.uniform(0.3, 1.0), r.uniform(-spread, spread))
    return y


def squeak(n, r, rate, env, formants=((880, 1.0, 7), (1560, 0.8, 9), (2480, 0.55, 10), (3650, 0.22, 10)), jitter=0.17,
           drop=0.08):
    """Cold snow under pressure: grains that stick and slip, a dry little creak with a voice to it."""
    x = stick_slip(n, r, rate, jitter, 0.55, drop)
    x = x * np.maximum(env, 0) * (0.7 + 0.5 * drift(n, r, 34))
    f = np.array([k[0] for k in formants]) * r.uniform(0.94, 1.06)
    a = np.array([k[1] for k in formants])
    t60 = np.array([k[2] for k in formants]) * 6.908 / (np.pi * f)
    y = resonate(x, f, a, t60)
    y2 = resonate(x, f * r.uniform(1.03, 1.08, len(f)), a, t60)
    return norm(np.stack([y + 0.35 * y2, y2 * 0.9 + 0.45 * y], 1))


def cloth(n, r, env, rate=24, tone=(180, 1500)):
    """Heavy wool in the wind."""
    x = bp(white(n, r), tone[0], tone[1], 1)
    x2 = bp(white(n, r), tone[0], tone[1], 1)
    flap = np.clip(0.35 + 0.9 * drift(n, r, rate), 0, 2) ** 1.6
    y = np.stack([0.8 * x + 0.4 * x2, 0.8 * x2 + 0.4 * x], 1) * (flap * env)[:, None]
    return norm(y)


def whoosh(n, r, centre, env, q=1.2, up=2.2, side=0.5):
    """Something passing through air: two moving bands, uneven like real turbulence."""
    y = np.zeros((n, 2))
    for c in range(2):
        a = svf(svf(white(n, r), centre, q, 'bp'), centre, q * 0.7, 'bp')
        b = svf(white(n, r), np.minimum(centre * up, 9000), q, 'bp')
        y[:, c] = a / rms_(a) + 0.32 * b / rms_(b)
    m = y.mean(1, keepdims=True)
    y = m + (y - m) * side * 2
    turb = np.clip(1 + 0.42 * drift(n, r, 60) + 0.25 * drift(n, r, 140), 0.1, 2)
    return norm(y * (env * turb)[:, None])


def rms_(x):
    return np.sqrt(np.mean(np.square(x))) + 1e-12


# ---------------------------------------------------------------- struck bodies

def stone_hit(r, size=1.0, hard=1.0, thud=0.3, grit=0.4):
    n = N(0.4 * size ** 0.4 + 0.05)
    k = 12
    rat = np.array([1, 1.38, 1.8, 2.3, 2.9, 3.6, 4.5, 5.6, 6.9, 8.6, 10.7, 13.4]) * r.uniform(0.95, 1.05, k)
    f = 430 / size ** 0.7 * r.uniform(0.9, 1.1) * rat
    a = rat ** -0.12 * r.uniform(0.35, 1.0, k) / np.sqrt(1 + (f / 5200) ** 4)
    t60 = 0.125 * size ** 0.45 * rat ** -0.62 * r.uniform(0.7, 1.25, k)
    x = contact(n, 0.3 * size ** 0.4 / hard, r, 0.55)
    for _ in range(r.integers(2, 5)):
        x += contact(n, 0.2 / hard, r, 0.6, r.uniform(0.0012, 0.009), r.uniform(0.12, 0.45))
    y = pan(norm(resonate(x, f, a, t60)), r.uniform(-0.12, 0.12))
    if grit:
        y = y + grit * norm(grains(n, r, int(34 * hard) + 6, [(0, 1), (0.014, 0.5), (0.06, 0.08), (0.2, 0.01)],
                                   (1500, 6500), (2.0, 6.5), 1.25, 16, 0.7, 0.5, -2.0))
    if thud:
        y = y + thud * pan(thump(n / SR, 165 / size ** 0.4, 74 / size ** 0.4, 0.016, 0.034 * size ** 0.5, 0.0012, 1.3))
    return norm(y)


def wood_hit(r, f0=260.0, hard=1.0, hollow=0.3, ring=1.0):
    n = N(0.5)
    rat = np.array([1, 1.58, 2.71, 3.36, 4.38, 5.32, 6.71, 8.6, 10.7]) * r.uniform(0.965, 1.035, 9)
    f = f0 * rat
    a = np.array([0.8, 0.55, 0.9, 0.62, 0.66, 0.52, 0.42, 0.3, 0.18]) * r.uniform(0.6, 1.1, 9)
    t60 = 0.19 * ring * (f0 / 260) ** -0.45 * rat ** -0.9
    x = contact(n, 0.62 * (f0 / 260) ** -0.3 / hard, r, 0.35)
    x += contact(n, 0.35 / hard, r, 0.5, r.uniform(0.002, 0.007), 0.3)
    y = norm(resonate(x, f, a, t60))
    if hollow:
        fh = f0 * r.uniform(0.52, 0.62)
        y = y + hollow * norm(resonate(contact(n, 3.0, r, 0.1), [fh, fh * 1.9], [1, 0.3], [0.13, 0.06]))
    y = pan(y, r.uniform(-0.1, 0.1))
    y = y + 0.13 * hard * norm(grains(n, r, 14, [(0, 1), (0.02, 0.3), (0.09, 0)], (900, 4200), (1.4, 4), 1.2, 9, 0.5))
    return norm(y)


def wood_crack(r, size=1.0, tail=1.0):
    """Fibres letting go one after another, then the snap."""
    n = N(0.55)
    main = 0.016 * size * r.uniform(0.7, 1.2)
    x = contact(n, 0.3, r, 0.7, main, 1.0)
    for at in r.uniform(0, main, r.integers(4, 9)):
        x += contact(n, r.uniform(0.15, 0.4), r, 0.7, at, r.uniform(0.08, 0.4))
    for at in main + r.exponential(0.012, r.integers(3, 7)):
        x += contact(n, r.uniform(0.15, 0.35), r, 0.7, at, r.uniform(0.08, 0.3))
    f = np.exp(r.uniform(np.log(430 / size ** 0.4), np.log(5200), 20))
    y = norm(resonate(x, f, (f / 1000) ** -0.25 * r.uniform(0.3, 1, 20), 0.052 * (f / 1000) ** -0.55))
    b = 205 / size ** 0.6 * r.uniform(0.9, 1.1)
    y = y + 0.75 * norm(resonate(contact(n, 1.4, r, 0.3, main), b * np.array([1, 1.7, 2.75, 3.9]), [1, 0.6, 0.6, 0.35],
                                 [0.17, 0.1, 0.07, 0.05]))
    y = pan(y, r.uniform(-0.15, 0.15))
    if tail:
        y = y + 0.42 * tail * norm(grains(n, r, int(46 * tail), [(0, 0.1), (main, 1), (main + 0.05, 0.35), (0.42, 0.01)],
                                          (900, 5600), (1.5, 5), 1.15, 18, 0.75, 0.8, -1.5))
    return norm(y)


def creak(dur, r, rate, f=(170, 2300), modes=12, t60=0.05, jitter=0.13, env=None, rough=0.4):
    """Timber under load: slow stick and slip through the body of a beam."""
    n = N(dur)
    x = stick_slip(n, r, curve(n, rate, True), jitter, rough, 0.03, 0.0008)
    if env is not None:
        x = x * curve(n, env)
    fr = np.exp(np.linspace(np.log(f[0]), np.log(f[1]), modes)) * r.uniform(0.9, 1.1, modes)
    a = (fr / f[0]) ** -0.55 * r.uniform(0.4, 1, modes)
    y = resonate(x, fr, a, t60 * (fr / f[0]) ** -0.45)
    y2 = resonate(x, fr * r.uniform(0.985, 1.015, modes), a[::-1] * 0.6 + a * 0.4, t60 * (fr / f[0]) ** -0.45)
    return norm(np.stack([y, 0.6 * y + 0.4 * y2], 1))


def glass_shard(r, f0, ring=0.25, hard=1.0):
    n = N(ring * 1.5 + 0.03)
    rat = np.array([1, 1.73, 2.33, 2.92, 3.9, 4.6]) * r.uniform(0.97, 1.03, 6)
    f = f0 * rat
    a = np.array([1, 0.6, 0.5, 0.32, 0.22, 0.14]) * r.uniform(0.5, 1.1, 6) * np.minimum(1, (5200 / f) ** 0.9)
    y = resonate(contact(n, 0.16 / hard, r, 0.4), f, a, ring * rat ** -0.7)
    return norm(y)


def clay_hit(r, f0=1050.0, ring=1.0, hard=1.0):
    n = N(0.32)
    rat = np.array([1, 1.56, 2.21, 2.93, 3.62, 4.7, 6.05]) * r.uniform(0.96, 1.04, 7)
    f = f0 * rat
    a = np.array([1, 0.75, 0.5, 0.42, 0.3, 0.18, 0.1]) * r.uniform(0.5, 1.1, 7)
    x = contact(n, 0.42 / hard, r, 0.45) + contact(n, 0.3, r, 0.5, r.uniform(0.0015, 0.006), 0.3)
    y = norm(resonate(x, f, a, 0.125 * ring * (f0 / 1050) ** -0.4 * rat ** -0.65))
    y = y + 0.4 * norm(resonate(contact(n, 1.6, r, 0.2), [f0 * 0.37, f0 * 0.61], [1, 0.6], [0.06, 0.045]))
    y = pan(y, 0) + 0.22 * norm(grains(n, r, 16, [(0, 1), (0.02, 0.4), (0.1, 0)], (1800, 6000), (2, 5), 1.2, 10, 0.6, 0.4, -2))
    return norm(y)


def iron_modes(r, f0, k, step=(0.22, 0.85), ring=0.9, slope=0.55, damp=0.55):
    """Modes of plate and pot: evenly spread in Hz, each split into a close pair that beats."""
    f = f0 * (1 + np.concatenate([[0], np.cumsum(r.uniform(step[0], step[1], k - 1))]))
    a = (f / f0) ** -slope * r.uniform(0.25, 1.0, k)
    t = ring * (f / f0) ** -damp * r.uniform(0.75, 1.2, k)
    f2 = f * (1 + r.uniform(0.0009, 0.0045, k))
    return np.concatenate([f, f2]), np.concatenate([a, a * r.uniform(0.3, 0.8, k)]), np.concatenate([t, t * 0.9])


def iron_hit(r, f0=330.0, ring=0.7, hard=1.0, k=26, dur=None, slope=0.3, damp=0.5, dark=3400.0, scrape=0.2):
    n = N(dur or ring * 1.25 + 0.1)
    f, a, t = iron_modes(r, f0, k, ring=ring, slope=slope, damp=damp)
    a = a / np.sqrt(1 + (f / dark) ** 2.4)
    a[[0, k]] *= 0.55                                                   # let the crowd ring, not one note
    x = contact(n, 0.22 / hard, r, 0.5) + contact(n, 0.16 / hard, r, 0.5, r.uniform(0.001, 0.005), 0.35)
    half = len(f) // 2
    y1 = resonate(x, f, a, t)
    sw = np.concatenate([np.ones(half) * 0.45, np.ones(half) * 1.5])
    y2 = resonate(x, f, a * sw, t)
    y = np.stack([y1, 0.55 * y1 + 0.55 * y2], 1)
    y = norm(y)
    if scrape:
        y = y + scrape * norm(grains(n, r, 22, [(0, 1), (0.015, 0.4), (0.08, 0)], (1600, 6500), (3, 9), 1.2, 12, 0.6, 0.4, -2.5))
    return norm(y)


def bell(n, r, prime, dur=8.0, hard=1.0, at=0.0):
    """A cast bell: hum, prime, minor third, fifth, octave and the bright partials above, each a slow-beating pair."""
    rat = np.array([0.5, 1.0, 1.197, 1.5, 2.0, 2.51, 2.67, 3.01, 4.02, 5.12, 6.31, 7.6, 9.0])
    amp = np.array([0.6, 0.7, 0.85, 0.28, 1.0, 0.42, 0.38, 0.62, 0.5, 0.36, 0.26, 0.17, 0.11])
    t60 = np.array([1.9, 1.05, 0.95, 0.62, 0.62, 0.36, 0.33, 0.33, 0.22, 0.15, 0.1, 0.075, 0.055]) * dur
    f = prime * rat
    split = np.array([0.22, 0.45, 0.62, 0.7, 0.55, 0.9, 1.1, 0.8, 1.2, 1.6, 2, 2.4, 3]) * (prime / 247)
    x = contact(n, 0.32 / hard, r, 0.25, at)
    l = resonate(x, np.concatenate([f, f + split]), np.concatenate([amp, amp * 0.55]), np.concatenate([t60, t60 * 0.92]))
    rr = resonate(x, np.concatenate([f, f + split]), np.concatenate([amp * 0.75, amp * 0.85]), np.concatenate([t60, t60 * 0.92]))
    return norm(np.stack([l, rr], 1))


def ice_tick(r, f0=2600.0, ring=0.06, hard=1.0):
    n = N(ring * 1.6 + 0.02)
    rat = np.array([1, 1.62, 2.35, 3.24, 4.1]) * r.uniform(0.95, 1.05, 5)
    f = f0 * rat
    a = np.array([1, 0.62, 0.45, 0.25, 0.14]) * r.uniform(0.5, 1.1, 5) * np.minimum(1, (5600 / f) ** 0.8)
    return norm(resonate(contact(n, 0.2 / hard, r, 0.5), f, a, ring * rat ** -0.6))


def ice_chirp(dur, r, f1=420.0, k=1.0, top=7600.0):
    """A crack running through a sheet of ice: high tones travel faster, so it lands as a falling 'pew'."""
    n = N(dur)
    t = T(n)
    t0 = 0.0042 * k
    f = np.minimum(f1 + (top - f1) * (t0 / (t + t0)) ** 2, top)
    y = np.sin(TAU * np.cumsum(f) / SR + r.uniform(0, TAU)) * hit_env(n, 0.0008, dur * 0.2, dur * 0.45, 0.2)
    return y * np.minimum(1, (f / 700) ** 0.3) * np.minimum(1, (3200 / f) ** 0.7)


def crystal(n, f, t60=0.6, bright=1.0, r=None, at=0.0, split=0.7, attack=0.0):
    """A small tuned piece of ice or glass: clean pitch, quick glint on top."""
    rat = np.array([1, 1.0, 2.004, 2.99, 4.21, 5.43])
    a = np.array([0.7, 0.45, 0.16 * bright, 0.085 * bright, 0.07 * bright, 0.035 * bright])
    fr = f * rat
    fr[1] += split
    t = t60 * np.array([1, 0.92, 0.5, 0.3, 0.16, 0.1])
    return modal(n, fr, a, t, r, at, attack)


def jingle(r, g=1.0):
    """One shake of a strap of small bells."""
    n = N(0.36)
    y = np.zeros((n, 2))
    for _ in range(r.integers(7, 12)):
        f0 = r.uniform(2300, 5200)
        k = N(0.26)
        rat = np.array([1, 1.52, 2.24, 2.9])
        x = modal(k, f0 * rat, np.array([1, 0.6, 0.3, 0.14]) * np.minimum(1, (5200 / (f0 * rat)) ** 1.2),
                  r.uniform(0.07, 0.2) * rat ** -0.5, r, attack=0.0006)
        place(y, x, abs(r.normal(0, 0.011)), r.uniform(0.25, 1), r.uniform(-0.55, 0.55))
    return norm(y) * g


def wood_soft(r, f, n):
    """A felt-tipped tap on a small block of wood."""
    return norm(resonate(contact(n, 1.0, r, 0.15), f * np.array([1, 2.72, 4.1]), [1, 0.35, 0.12], [0.075, 0.03, 0.018]))


def tick(r, f=1900.0, heavy=0.5):
    """An old clock: escapement and case."""
    n = N(0.16)
    x = contact(n, 0.2, r, 0.4) + contact(n, 0.25, r, 0.4, 0.0062, 0.55)
    y = resonate(x, f * np.array([1, 1.47, 2.09, 2.83, 3.9]), [1, 0.8, 0.6, 0.3, 0.15], [0.04, 0.034, 0.024, 0.016, 0.01])
    y = norm(y) + heavy * norm(resonate(contact(n, 1.2, r, 0.2), [f * 0.2, f * 0.34], [1, 0.6], [0.07, 0.05]))
    return norm(y)


# ---------------------------------------------------------------- voices

def pad(n, r, notes, env, voices=6, top=2600):
    """A soft bed: many slightly mistuned voices behind a warm filter."""
    t = T(n)
    y = np.zeros((n, 2))
    for q in notes:
        f = note(q)
        for _ in range(voices):
            wob = 0.0026 * np.sin(TAU * r.uniform(4.6, 5.8) * t + r.uniform(0, TAU)) * np.clip(t / 0.6, 0, 1)
            ph = TAU * np.cumsum(f * 2 ** (r.normal(0, 5) / 1200) * (1 + wob)) / SR + r.uniform(0, TAU)
            s = np.zeros(n)
            for k in range(1, int(min(12, 5200 / f)) + 1):
                s += np.sin(k * ph) / k ** 1.25 / np.sqrt(1 + (k * f / top) ** 4)
            y += pan(s, r.uniform(-0.8, 0.8)) / (f / 300) ** 0.3
    return norm(y * np.asarray(env)[:, None])


def bellow(n, r, f0, env, open_, rough=0.5, metal=0.35):
    """Something huge breathing through iron: torn low pulses, a mouth that opens, the belly ringing along."""
    f0 = np.asarray(f0) * (1 + 0.035 * drift(n, r, 9) + 0.02 * drift(n, r, 27))
    src = np.zeros((n, 2))
    for ratio, g, p in ((1.0, 1.0, 0.0), (1.012, 0.7, -0.5), (0.5, 0.75, 0.3), (1.498, 0.32, 0.5)):
        x = stick_slip(n, r, f0 * ratio, 0.045 + 0.05 * rough, 0.25 + 0.4 * rough, 0.0, 0.0016)
        src += pan(lp(x, 620, 1), p) * g
    src = norm(src)
    puff = lp(np.abs(src).max(1), 90, 1)
    air = bp(np.stack([white(n, r), white(n, r)], 1), 160, 5200, 1)
    src = src + 0.28 * rough * air / rms_(air) * (puff / (puff.max() + 1e-9))[:, None]
    o = np.clip(np.asarray(open_, float), 0, 1)
    y = np.zeros((n, 2))
    for lo, hi, q, g in ((165, 330, 3.2, 1.0), (430, 860, 4.0, 0.85), (980, 1650, 4.5, 0.62), (1900, 2700, 4.5, 0.42)):
        y += g * svf(src, lo * (hi / lo) ** o, q, 'bp')
    y = (y + 0.35 * lp(src, 150, 2)) * np.asarray(env)[:, None]
    f, a, tt = iron_modes(r, 66, 34, (0.3, 0.9), 0.34, 0.25, 0.3)
    ring = np.stack([resonate(y[:, c], f * (1 + 0.004 * c), a * 0.02, tt) for c in range(2)], 1)
    return norm(sat(norm(norm(y) + metal * norm(ring)), 2.4))


# ---------------------------------------------------------------- fire and steam

FLAME = [(28, -14), (60, -2), (120, 0), (260, -3), (600, -9), (1400, -17), (3000, -26), (7000, -38), (15000, -56)]


def flame(n, r, env, open_=2400.0, crack=0, crackle_dens=None, flutter=(8.0, 21.0), depth=0.55):
    """Burning air: a low tearing flutter that opens when it burns harder, with sparks."""
    env = np.asarray(env, float)
    x = shaped(n, r, FLAME, 2)
    fl = np.clip(1 + depth * drift(n, r, flutter[0]) + 0.6 * depth * drift(n, r, flutter[1]), 0.08, 2.4)
    e = env / (env.max() + 1e-9)
    x = svf(x, 190 + open_ * (e * np.clip(fl, 0, 1.5)) ** 1.3, 0.7)
    y = norm(x * (env * fl)[:, None])
    if crack:
        y = y + 0.5 * sparks(n, r, crack, crackle_dens if crackle_dens is not None else env)
    return norm(y)


def sparks(n, r, count, dens, loop=False):
    """Wood spitting: little bursts, each a cluster of dry snaps."""
    return norm(grains(n, r, count, dens, (750, 5200), (1.2, 4.0), 1.15, 28, 0.75, 1.6, -1.6, loop=loop))


HISS = [(250, -40), (700, -20), (1500, -7), (3000, 0), (5200, -1), (8000, -6), (12000, -16), (17000, -32)]


def hiss(n, r, env, wet=0.4, rate=70):
    """Steam: pressure through a small gap, uneven, with drops spitting in it."""
    x = shaped(n, r, HISS, 2)
    g = np.clip(1 + 0.35 * drift(n, r, rate) + 0.3 * drift(n, r, 13), 0.1, 2)
    e = np.asarray(env, float)
    x = svf(x, 1500 + 8200 * np.clip(e / (e.max() + 1e-9), 0, 1) ** 0.7, 0.7)
    y = norm(x * (e * g)[:, None])
    if wet:
        y = y + wet * norm(grains(n, r, int(260 * n / SR), e ** 0.7, (1200, 7000), (1.0, 3.5), 1.3, 18, 0.85, 1.0, -2))
    return norm(y)


# ---------------------------------------------------------------- rooms (made once per process)

_rooms = {}


def place_in(x, kind='near', wet=0.2, tail=None):
    """near: snow close by, almost dead. valley: hills answering. hall: stone and light. big: a huge soft hall."""
    if kind not in _rooms:
        r = seeded('room ' + kind)
        if kind == 'near':
            early = [(r.uniform(0.004, 0.038), r.uniform(0.12, 0.5) * (1 if r.random() > 0.5 else -1), r.uniform(-0.9, 0.9), 4200)
                     for _ in range(12)]
            ir = room(r, [0.2, 0.2, 0.19, 0.17, 0.15, 0.13, 0.1, 0.07, 0.05], 0.24, 0.004, 0.004, -1.0, 0.2, early)
        elif kind == 'valley':
            ir = np.zeros((N(2.3), 2))
            for at, g, p, len_ in ((0.105, 0.55, -0.5, 0.35), (0.19, 0.6, 0.55, 0.45), (0.31, 0.62, -0.25, 0.6),
                                   (0.47, 0.55, 0.4, 0.8), (0.72, 0.4, -0.5, 1.0)):
                e = room(r, [len_ * 1.25, len_ * 1.2, len_, len_ * 0.8, len_ * 0.6, len_ * 0.4, len_ * 0.25, 0.08, 0.05],
                         len_ * 1.3, 0, 0.02, -3.2, 0.25)
                e = e * np.array([1 - max(0, p) * 0.7, 1 + min(0, p) * 0.7])
                i = N(at)
                k = min(len(e), len(ir) - i)
                ir[i:i + k] += e[:k] * g
            ir /= np.sqrt((ir ** 2).sum(0).mean())
        elif kind == 'hall':
            early = [(r.uniform(0.007, 0.06), r.uniform(0.05, 0.22) * (1 if r.random() > 0.5 else -1), r.uniform(-0.9, 0.9), 6500)
                     for _ in range(14)]
            ir = room(r, [1.7, 1.8, 1.8, 1.7, 1.55, 1.35, 1.0, 0.62, 0.35], 1.9, 0.012, 0.018, -0.8, 0.05, early)
        else:
            early = [(r.uniform(0.012, 0.085), r.uniform(0.04, 0.17) * (1 if r.random() > 0.5 else -1), r.uniform(-0.9, 0.9), 6000)
                     for _ in range(18)]
            ir = room(r, [2.9, 3.0, 2.9, 2.7, 2.4, 2.0, 1.45, 0.85, 0.45], 3.0, 0.02, 0.03, -1.0, 0.02, early)
        _rooms[kind] = ir
    ir = _rooms[kind]
    x = st(x)
    if tail is not None:
        x = np.concatenate([x, np.zeros((N(tail), 2))])
    w = convolve(hp(x, 120, 1) if kind in ('valley', 'near') else x, ir, False)
    return x + wet * w
