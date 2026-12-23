# The birch: a pale stem that forks, arching limbs, drooping dark twigs, snow lying along the top of
# everything that is not too steep.
import sys

sys.path.insert(0, r"D:\snowball-mage\blender")
from kit_trees import *

H = 6.4
UP = np.array([0, 1.0, 0])


def curve(p, az, e0, e1, L, n, rng, wig=0.10, ease=1.15):
    """Points of a limb whose climb goes from angle e0 to e1 along its length."""
    P, q = [np.array(p, float)], np.array(p, float)
    w = rng.normal(0, wig, n)
    for k in range(n - 1):
        u = (k + 0.5) / (n - 1)
        e = e0 + (e1 - e0) * u ** ease + w[k] * 0.4
        az += w[k] * 0.6
        q = q + np.array([math.cos(az) * math.cos(e), math.sin(e), math.sin(az) * math.cos(e)]) * (L / (n - 1))
        P.append(q)
    return np.array(P)


def along(P, u):
    k = np.clip(u, 0, 1) * (len(P) - 1)
    i = min(int(k), len(P) - 2)
    return P[i] + (P[i + 1] - P[i]) * (k - i), norm(P[i + 1] - P[i])


def resample(P, m):
    return np.array([along(P, u)[0] for u in np.linspace(0, 1, m)])


def skeleton():
    rng = np.random.default_rng(4412)
    ys = np.linspace(0, 1, 24) ** 1.0 * 5.95
    X = lambda y: 0.17 * math.sin(y * 0.82) + 0.035 * y
    Z = lambda y: 0.13 * (math.sin(y * 0.66 + 1.2) - math.sin(1.2)) - 0.02 * y
    stem = np.array([(X(y), y, Z(y)) for y in ys])
    stem[0, 1] = -0.05
    rs = (0.128 * (1 - ys / 6.5) ** 0.85 + 0.010) * (1 + 0.55 * np.exp(-ys / 0.17))
    limbs = []
    # a second stem from the fork, then limbs in a loose spiral
    p, _ = along(stem, 2.15 / 5.95)
    limbs.append(dict(P=curve(p, 0.6, math.radians(66), math.radians(62), 3.1, 10, rng, 0.07), r=(0.070, 0.010), main=True))
    n, az = 13, 2.0
    for i in range(n):
        t = i / (n - 1)
        y = 1.75 + 3.95 * t ** 0.92
        az += 2.399 + rng.normal() * 0.2
        p, _ = along(stem, y / 5.95)
        L = (1.72 * (1 - t) ** 0.62 + 0.42) * rng.uniform(0.85, 1.12) * (0.80 if i == 0 else 1)
        limbs.append(dict(P=curve(p, az, math.radians(rng.uniform(44, 58) + 8 * t), math.radians(rng.uniform(-22, 4) + 22 * t), L, 8, rng), r=(0.018 + 0.020 * L, 0.007), main=False))
    p, d = along(stem, 1.0)
    limbs.append(dict(P=curve(p, 1.0, math.radians(80), math.radians(35), 0.55, 5, rng), r=(0.012, 0.005), main=False))
    twigs, fine = [], []
    for l in limbs:
        P = l["P"]
        L = np.linalg.norm(np.diff(P, axis=0), axis=1).sum()
        k = int(np.clip(round(2.2 + 2.6 * L), 3, 9))
        for j in range(k):
            u = (0.42 if l["main"] else 0.26) + (0.99 - (0.42 if l["main"] else 0.26)) * (j + rng.uniform(0.3, 0.8)) / k
            p, d = along(P, u)
            a = math.atan2(d[2], d[0]) + (1 if j % 2 else -1) * rng.uniform(0.55, 1.15)
            e = math.asin(np.clip(d[1], -1, 1)) * 0.65 + rng.uniform(-0.05, 0.25)
            L2 = np.clip((0.42 * L if not l["main"] else 0.62) * (1.25 - 0.65 * u) * rng.uniform(0.8, 1.25), 0.22, 0.85)
            twigs.append(dict(P=curve(p, a, e, math.radians(rng.uniform(-68, -35)), L2, 5, rng, 0.14), r=(0.0125, 0.004), u=u))
        # the limb itself runs out into a hanging spray
        p, d = along(P, 1.0)
        twigs.append(dict(P=curve(p, math.atan2(d[2], d[0]), math.asin(np.clip(d[1], -1, 1)), math.radians(-62), 0.34 + 0.10 * L, 5, rng, 0.12), r=(0.009, 0.004), u=1.0))
    for i, w in enumerate(twigs):
        for j in range(5):
            u = 0.22 + 0.80 * (j + rng.uniform(0.1, 0.9)) / 5
            p, d = along(w["P"], u)
            a = math.atan2(d[2], d[0]) + (1 if j % 2 else -1) * rng.uniform(0.35, 1.0)
            e = math.asin(np.clip(d[1], -1, 1)) * 0.7 - 0.15
            fine.append(curve(p, a, e, math.radians(rng.uniform(-88, -62)), rng.uniform(0.16, 0.36), 3, rng, 0.10, 0.8))
    return stem, rs, limbs, twigs, fine


def ridge(body, P, r, load, rng, four=True):
    """Snow along the upper side of a limb: a soft uneven bead, tapering out at both ends."""
    P = np.asarray(P, float)
    m = len(P)
    d = norm(np.gradient(P, axis=0))
    V, N = [], []
    for k in range(m):
        s = np.cross(d[k], UP)
        s = s / max(np.linalg.norm(s), 1e-3)
        u = np.cross(s, d[k])
        end = 0.0 if k in (0, m - 1) else 1.0
        flat = float(sstep(0.96, 0.62, abs(d[k][1])))
        wob = rng.uniform(0.7, 1.3)
        w = (r[k] * 1.02 + 0.020 * load * wob * flat) * end + 0.001
        h = (0.50 * r[k] + 0.050 * load * wob) * flat * end
        c = P[k]
        if four:
            ring = [c - s * w * 0.92 - u * r[k] * 0.05, c - s * w * 0.66 + u * (r[k] * 0.75 + h * 0.86), c + s * w * 0.66 + u * (r[k] * 0.75 + h * 0.86), c + s * w * 0.92 - u * r[k] * 0.05]
            nn = [norm(-s + u * 0.15), norm(-s * 0.55 + u), norm(s * 0.55 + u), norm(s + u * 0.15)]
        else:
            ring = [c - s * w, c + u * (r[k] * 0.9 + h), c + s * w]
            nn = [norm(-s + u * 0.35), u, norm(s + u * 0.35)]
        V += ring
        N += nn
    q = 4 if four else 3
    T = []
    for k in range(m - 1):
        for j in range(q - 1):
            a, b = k * q + j, k * q + j + 1
            T += [(a, b, b + q), (a, b + q, a + q)]
    body.add(V, orient(V, T, N), N, (0.5, 1, 1.0, 0))


def dashes(body, stem, rs, limbs, n, rng):
    """The dark marks of birch bark: flat lens shapes lying round the stem, one long under every limb."""
    spots = [(rng.uniform(0.35, 5.2), rng.uniform(0, TAU), rng.uniform(0.35, 1.25), rng.uniform(0.006, 0.013)) for _ in range(n)]
    for l in limbs[1:-1]:
        d = l["P"][1] - l["P"][0]
        spots.append((l["P"][0][1] - 0.045, math.atan2(d[2], d[0]), 1.5, 0.030))
    for y, a0, wide, tall in spots:
        c, _ = along(stem, y / 5.95)
        r = float(np.interp(y, stem[:, 1], rs)) * 1.022 + 0.002
        V, N = [], []
        tilt = rng.normal() * 0.05
        for q, h in ((-0.5, 0), (-0.18, 1), (0.22, 0.85), (0.5, 0), (0.18, -0.9), (-0.22, -1)):
            a = a0 + q * wide
            o = np.array([math.cos(a), 0, math.sin(a)])
            V.append(c + o * r + UP * (h * tall + q * tilt))
            N.append(o)
        T = [(0, 1, 5), (1, 2, 4), (1, 4, 5), (2, 3, 4)]
        body.add(V, orient(V, T, N), N, (rng.uniform(0.02, 0.12), 1, 0, 0))


def ribbon(body, P, w, col0, col1, turn=0.0):
    """A twig as a thin folded strip ending in a point."""
    P = np.asarray(P, float)
    d = norm(P[-1] - P[0])
    s = norm(np.cross(d, UP) if abs(d[1]) < 0.97 else np.cross(d, [1.0, 0, 0]))
    s = s * math.cos(turn) + np.cross(d, s) * math.sin(turn)
    V, T, C = [], [], []
    m = len(P)
    for k in range(m - 1):
        q = 1 - k / (m - 1)
        V += [P[k] - s * w * 0.5 * q, P[k] + s * w * 0.5 * q]
        C += [np.add(np.array(col0) * q, np.array(col1) * (1 - q))] * 2
    V.append(P[-1])
    C.append(np.array(col1, float))
    for k in range(m - 2):
        T += [(2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2)]
    T.append((2 * m - 4, 2 * m - 3, 2 * m - 2))
    n = norm(np.cross(s, d))
    n = n if n[1] >= 0 else -n
    N = np.tile(norm(n + UP * 0.35), (len(V), 1))
    body.add(V, orient(V, T, N), N, np.array(C))


def birch(lod):
    stem, rs, limbs, twigs, fine = skeleton()
    rng = np.random.default_rng(77 + lod)
    b = Body()
    B = 0.0
    if lod == 0:
        mark = np.random.default_rng(5)
        n = 10
        M = np.clip(0.92 - 0.14 * mark.random((len(stem), n)), 0, 1)
        M[0], M[1] = 0.10, np.where(mark.random(n) < 0.5, 0.18, 0.6)
        M[-3:] *= 0.55
        tube(b, stem, rs, n, lambda k, s: (M[k][int(round(s * n)) % n], 1, B, 0), cap=True, flute=lambda k, a: 1 + (0.12 * math.exp(-stem[k][1] / 0.3) * math.cos(3 * a + 1) + 0.03 * math.sin(a * 2 + k)))
    else:
        m = 7 if lod == 1 else 4
        P = resample(stem, m)
        R = np.interp(np.linspace(0, 1, m), np.linspace(0, 1, len(rs)), rs)
        tube(b, P, R, 5 if lod == 1 else 3, lambda k, s: (0.86 if k else 0.5, 1, B, 0), cap=False)
    if lod == 0:
        dashes(b, stem, rs, limbs, 46, np.random.default_rng(8))
    # wind-driven snow plastered up one side of the stem
    if lod < 2:
        for y0, y1, a0, wide in ((0.05, 1.05, 2.4, 0.9), (1.35, 2.0, 2.7, 0.7), (2.6, 3.3, 2.2, 0.65)):
            m = 6 if lod == 0 else 3
            V, N = [], []
            for k in range(m):
                u = k / (m - 1)
                c, _ = along(stem, (y0 + (y1 - y0) * u) / 5.95)
                r = np.interp(c[1], stem[:, 1], rs)
                half = wide * math.sin(math.pi * (0.10 + 0.82 * u)) ** 0.7 * rng.uniform(0.8, 1.15) if 0 < k < m - 1 else 0.12
                for q in (-1, -0.45, 0.45, 1) if lod == 0 else (-1, 0, 1):
                    a = a0 + q * half
                    o = np.array([math.cos(a), 0, math.sin(a)])
                    V.append(c + o * (r * 1.06 + 0.022 * (1 - q * q) * (1 if 0 < k < m - 1 else 0.3)))
                    N.append(norm(o + UP * 0.12))
            q = 4 if lod == 0 else 3
            T = []
            for k in range(m - 1):
                for j in range(q - 1):
                    p = k * q + j
                    T += [(p, p + 1, p + 1 + q), (p, p + 1 + q, p + q)]
            b.add(V, orient(V, T, N), N, (0.5, 1, 1.0, 0))
    for i, l in enumerate(limbs):
        P0, (r0, r1) = l["P"], l["r"]
        m = {0: len(P0), 1: 5 if l["main"] else 4, 2: 3}[lod]
        P = resample(P0, m)
        R = r0 + (r1 - r0) * np.linspace(0, 1, m) ** 0.8
        hi = 0.82 if l["main"] else 0.62
        col = lambda k, s: (hi * (1 - k / (m - 1)) ** 1.3 + 0.10, 1, B, 0)
        if lod == 2:
            ribbon(b, P, r0 * 2.6, (hi, 1, B, 0), (0.1, 1, B, 0), turn=0.6)
        else:
            tube(b, P, R, (6 if l["main"] else 5) if lod == 0 else 3, col, cap=False)
        # snow, often in two runs with a bare stretch between
        u0, u1 = (0.30, 0.98) if l["main"] else (0.10, 1.0)
        runs = [(u0, u1)] if (lod or rng.random() < 0.45) else [(u0, 0.55 + rng.uniform(-0.1, 0.1)), (0.66 + rng.uniform(-0.06, 0.04), u1)]
        for a, z in runs:
            k = {0: 7 if len(runs) == 1 else 5, 1: 4, 2: 3}[lod]
            u = np.linspace(a, z, k)
            Q = np.array([along(P if lod else P0, x)[0] for x in u])
            ridge(b, Q, r0 + (r1 - r0) * u ** 0.8, 1.15 * (1.1 if lod else 1), rng, four=lod == 0)
    for i, w in enumerate(twigs):
        r0, r1 = w["r"]
        if lod == 0:
            tube(b, w["P"], np.linspace(r0, r1, 5), 3, lambda k, s: (0.22 - 0.04 * k, 1, B, 0), cap=False)
            if rng.random() < 0.86:
                a, z = rng.uniform(0.0, 0.15), rng.uniform(0.62, 0.95)
                u = np.linspace(a, z, 5)
                ridge(b, [along(w["P"], x)[0] for x in u], r0 + (r1 - r0) * u, rng.uniform(0.62, 0.95), rng, four=False)
        elif lod == 1:
            P = resample(w["P"], 3)
            ribbon(b, P, r0 * 2.8, (0.2, 1, B, 0), (0.08, 1, B, 0), turn=rng.uniform(0, 1.2))
            if i % 4:
                ridge(b, resample(w["P"], 4)[:3], [r0] * 3, 1.0, rng, four=False) if i % 2 else ribbon(b, resample(w["P"], 4)[:3] + UP * 0.018, 0.055, (0.5, 1, 1, 0), (0.5, 1, 1, 0))
        elif i % 2 == 0 and i > 1:
            P = w["P"][[0, 2, 4]]
            ribbon(b, P[[0, 2]], 0.055, (0.15, 1, B, 0), (0.05, 1, B, 0), turn=rng.uniform(0, 1.5))
            if i % 4 == 0:
                ribbon(b, P[[0, 1]] + UP * 0.03, 0.10, (0.5, 1, 1, 0), (0.5, 1, 1, 0))
    if lod == 0:
        for i, P in enumerate(fine):
            ribbon(b, P, 0.0135, (0.14, 1, B, 0), (0.05, 1, B, 0), turn=rng.uniform(0, 1.5))
    elif lod == 1:
        for i, P in enumerate(fine):
            if i % 5 in (0, 3):
                ribbon(b, P[[0, 2]], 0.024, (0.14, 1, B, 0), (0.05, 1, B, 0), turn=rng.uniform(0, 1.5))
    V, T, N, C = b.arrays()
    bv = kf.Bvh(V, T)
    C[:, 1] = np.clip(0.25 + 0.85 * kf.occlusion(V, N, bv, 0.5, 64, 0.006, both=True), 0, 1)
    r = np.hypot(V[:, 0] - np.interp(V[:, 1], stem[:, 1], stem[:, 0]), V[:, 2] - np.interp(V[:, 1], stem[:, 1], stem[:, 2]))
    h = np.clip(V[:, 1] / H, 0, 1)
    C[:, 3] = np.clip((r / 1.5) ** 1.2 * (0.5 + 0.6 * h) + 0.30 * h * h, 0, 1)
    k = H / V[:, 1].max()
    V = V * np.where(V[:, 1:2] > 0, k, 1.0)
    return V, T, N, C
