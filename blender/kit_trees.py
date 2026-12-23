# The trees and boulders of the valley. Plain Python, no Blender needed:
#   python kit_trees.py            builds everything and writes public/models/trees.glb
#   python kit_trees.py pine_a ... builds only those, for looking at (kit_treeview.py)
#
# A pine is a trunk and a list of boughs. Every bough is one drooping leaf-shaped surface; the needle
# blade is that surface with a toothed rim, and the snow is a swollen, lobed pillow lying on the same
# surface, all pillows of a tree fused in one distance field. So nothing can float.
import math
import os
import pickle
import sys
import time

sys.path.insert(0, r"D:\snowball-mage\blender")
import kit_fast as kf
from kit_treefield import *
from kit_treefield import _lowest, _snowfield

exec(compile(open(r"D:\snowball-mage\blender\kit_lib.py", encoding="utf-8").read(), "kit_lib.py", "exec"))

TAU = math.pi * 2
STORE = r"D:\snowball-mage\shots\kit\_trees.pkl"
OUT = r"D:\snowball-mage\public\models\trees.glb"


class Body:
    """Triangles with normals and the four colour channels, gathered part by part."""

    def __init__(self):
        self.V, self.T, self.N, self.C, self.n = [], [], [], [], 0

    def add(self, V, T, N, C):
        V, T = np.asarray(V, float), np.asarray(T, int)
        C = np.broadcast_to(np.asarray(C, float), (len(V), 4)).copy()
        self.V.append(V)
        self.T.append(T + self.n)
        self.N.append(np.broadcast_to(np.asarray(N, float), V.shape).copy())
        self.C.append(C)
        self.n += len(V)

    def arrays(self):
        V, T, N, C = (np.concatenate(q) for q in (self.V, self.T, self.N, self.C))
        return clean(V, T, norm(N), C)


# ------------------------------------------------------------------------------------------- pines

class Pine:
    def __init__(self, seed, height, axis, trunk, boughs, extras=(), sticks=(), core=(), fuse=0.09, lump=0.016, dense=1.0):
        self.seed, self.H, self.axis, self.trunk = seed, height, axis, trunk
        self.B = np.array(boughs, float)
        self.E = np.array(extras, float).reshape(-1, 6)
        self.sticks, self.core, self.fuse, self.lump = sticks, core, fuse, lump
        self.R = max(float((self.B[:, LL]).max()), 0.5)
        self.dense = dense

    def at(self, b, u, v, dy=0.0):
        L = b[LL]
        al, la = u * L, v + b[BEND] * L * u * u
        return np.array([b[BX] + b[CA] * al - b[SA] * la, surf(b, u, v) + dy, b[BZ] + b[SA] * al + b[CA] * la])

    def up(self, b, u, v):
        e = 0.02
        a, c = self.at(b, u + e, v) - self.at(b, u - e, v), self.at(b, u, v + e) - self.at(b, u, v - e)
        n = np.cross(c, a)
        n = n if n[1] > 0 else -n
        return n / np.linalg.norm(n)

    def sway(self, V):
        ax = np.array([self.axis(y) for y in V[:, 1]])
        r = np.hypot(V[:, 0] - ax[:, 0], V[:, 2] - ax[:, 1])
        h = np.clip(V[:, 1] / self.H, 0, 1)
        return np.clip((r / (0.8 * self.R)) ** 1.25 * (0.45 + 0.75 * h) + 0.22 * h * h, 0, 1)


def tube(body, pts, rad, n, col, cap=True, phase=0.0, flute=None):
    """A tapering limb through pts; col(k, share round) or a constant gives the colour."""
    pts, m = np.asarray(pts, float), len(pts)
    d = norm(np.gradient(pts, axis=0))
    ref = np.array([0, 1.0, 0]) if abs(d[0][1]) < 0.8 else np.array([1.0, 0, 0])
    V, N, C = [], [], []
    s = norm(np.cross(d[0], ref))
    for k in range(m):
        s = norm(s - d[k] * (s @ d[k]))
        t = np.cross(d[k], s)
        a = np.arange(n) / n * TAU + phase
        o = np.cos(a)[:, None] * s + np.sin(a)[:, None] * t
        f = 1.0 if flute is None else np.array([flute(k, x) for x in a])[:, None]
        V.append(pts[k] + o * rad[k] * f)
        N.append(o)
        C.append(np.array([col(k, j / n) if callable(col) else col for j in range(n)], float))
    T = []
    for k in range(m - 1):
        for j in range(n):
            j2 = (j + 1) % n
            a, b, c, e = k * n + j, k * n + j2, (k + 1) * n + j2, (k + 1) * n + j
            T += [(a, b, c), (a, c, e)]
    V, N, C = np.concatenate(V), np.concatenate(N), np.concatenate(C)
    if cap and rad[-1] > 1e-3:
        k = len(V)
        V, N, C = np.vstack([V, pts[-1] + d[-1] * rad[-1] * 0.4]), np.vstack([N, d[-1]]), np.vstack([C, C[-1]])
        T += [((m - 1) * n + j, (m - 1) * n + (j + 1) % n, k) for j in range(n)]
    body.add(V, orient(V, T, N), N, C)


def bough_rows(rng, tiers, axis, prof, Rmax, h0, H, count, **kw):
    """Boughs in loose whorls. prof(t) 0..1 gives their reach up the tree."""
    out, spin = [], rng.uniform(0, TAU)
    for i, h in enumerate(tiers):
        t = (h - h0) / (H - h0)
        n = count(t)
        spin += 2.399 + rng.normal() * 0.12
        for j in range(n):
            az = spin + (j + rng.uniform(-0.17, 0.17)) / n * TAU
            hh = h + rng.uniform(-0.17, 0.17) * (1 - 0.25 * t)
            L = Rmax * prof(t) * rng.uniform(0.84, 1.14)
            out.append(make_bough(rng, axis, hh, az, L, t, n, **kw))
    return out


def make_bough(rng, axis, h, az, L, t, n=6, heavy=1.0, rise=(0.10, 0.42), droop=(0.52, 0.66), wide=1.0):
    b = np.zeros(18)
    x, z = axis(h)
    b[BX], b[BZ], b[HH], b[CA], b[SA], b[LL] = x, z, h, math.cos(az), math.sin(az), L
    b[RISE] = rise[0] + (rise[1] - rise[0]) * t + rng.normal() * 0.05
    b[DROOP] = droop[0] + (droop[1] - droop[0]) * (1 - t) + rng.normal() * 0.05
    w = min(0.30 * L * 6 / n, 0.42 * L) * wide * rng.uniform(0.88, 1.12)
    b[WW] = max(w, 0.055)
    b[SIDE] = rng.uniform(0.30, 0.48)
    full = rng.uniform(0.82, 1.15) if rng.random() > 0.14 else rng.uniform(0.45, 0.65)
    b[TT] = (0.105 + 0.115 * min(L, 1.7)) * heavy * full
    b[DROOP] = min(b[DROOP], b[RISE] + (h - 0.44) / L)     # the lowest tips stay clear of the ground
    b[BEND] = rng.normal() * 0.07
    b[LOB] = np.clip(L * 2.4, 1.6, 4.2)
    b[PH1], b[PH2] = rng.uniform(0, 1, 2)
    b[AMP] = rng.uniform(0.09, 0.17)
    b[U0] = 0.06 + 0.10 * (full < 0.7)
    b[SNOWW] = 0.93 if full > 0.7 else 0.74
    return b


def pine_a():
    """Tall and slim: many short boughs held close, a long pointed crown."""
    rng = np.random.default_rng(1207)
    axis = lambda y: (0.05 * math.sin(y * 0.55), 0.045 * math.sin(y * 0.43 + 1))
    H, h0 = 8.2, 0.70
    tiers, h = [], h0 + 0.30
    while h < 7.80:
        tiers.append(h)
        h += 0.62 - 0.034 * (h - h0)
    prof = lambda t: (1 - t) ** 0.80 * (0.86 + 0.14 * min(1, t / 0.10)) + 0.055
    B = bough_rows(rng, tiers, axis, prof, 1.34, h0, H, lambda t: 5 if t < 0.62 else 4 if t < 0.86 else 3, heavy=1.0, droop=(0.60, 0.86), rise=(0.16, 0.50))
    x, z = axis(7.7)
    E = [(x, 7.78, z, 0.075, 0.17, 0.075), (x + 0.012, 7.98, z, 0.050, 0.215, 0.050)]
    return Pine(1207, H, axis, (0.185, 0.022, 0.42), B, E, core=[(h_, 0.42) for h_ in np.arange(1.15, 6.6, 0.62)], sticks=dead_sticks(rng, axis, 5, (0.32, 0.8)))


def pine_b():
    """Full and heavy: broad tiers bowed to the ground under their load."""
    rng = np.random.default_rng(2719)
    axis = lambda y: (0.07 * math.sin(y * 0.5 + 0.7), 0.06 * math.sin(y * 0.38 + 2))
    H, h0 = 8.2, 0.62
    tiers, h = [], h0 + 0.42
    while h < 7.80:
        tiers.append(h)
        h += 0.80 - 0.055 * (h - h0)
    prof = lambda t: (1 - t) ** 0.88 * (0.90 + 0.10 * min(1, t / 0.12)) + 0.05
    B = bough_rows(rng, tiers, axis, prof, 2.15, h0, H, lambda t: 7 if t < 0.34 else 6 if t < 0.55 else 5 if t < 0.8 else 4 if t < 0.9 else 3, heavy=1.18, droop=(0.56, 0.70), rise=(0.14, 0.46))
    x, z = axis(7.7)
    E = [(x, 7.72, z, 0.115, 0.19, 0.115), (x + 0.015, 7.96, z - 0.01, 0.066, 0.235, 0.066)]
    return Pine(2719, H, axis, (0.235, 0.026, 0.40), B, E, core=[(h_, 0.40) for h_ in np.arange(1.25, 6.6, 0.76)], fuse=0.11, lump=0.020, sticks=dead_sticks(rng, axis, 4, (0.35, 0.7)))


def pine_c():
    """Storm-bent: a crooked trunk leaning away from the wind, boughs streaming to one side, bare wood."""
    rng = np.random.default_rng(3331)

    def axis(y):
        q = max(y - 0.6, 0) / 7.6
        return 1.55 * q ** 1.7 - 0.42 * math.sin(q * math.pi * 1.15) + 0.10 * math.sin(y * 1.9) * min(1, y), 0.22 * math.sin(y * 0.8) * q + 0.10 * q
    H, h0 = 8.2, 1.35
    B = []
    # (height, compass in turns: 0 is down wind, reach, load)
    plan = [(1.75, 0.04, 1.75, 1.15), (1.95, 0.33, 1.00, 0.9), (2.10, 0.74, 1.30, 1.0), (2.75, -0.10, 1.85, 1.2), (2.90, 0.20, 1.45, 1.05), (3.05, 0.55, 0.62, 0.6),
            (3.55, 0.06, 1.95, 1.25), (3.62, 0.80, 1.05, 0.95), (3.85, 0.36, 0.80, 0.8), (4.35, -0.04, 1.70, 1.2), (4.45, 0.17, 1.25, 1.0), (4.60, 0.66, 0.70, 0.75),
            (5.15, 0.05, 1.55, 1.2), (5.22, 0.84, 1.00, 1.0), (5.40, 0.30, 0.78, 0.8), (5.85, -0.03, 1.28, 1.1), (5.95, 0.19, 0.92, 0.95), (6.10, 0.62, 0.46, 0.6),
            (6.45, 0.03, 1.02, 1.05), (6.55, 0.82, 0.66, 0.8), (6.95, 0.10, 0.74, 0.95), (7.02, 0.88, 0.52, 0.8), (7.10, 0.42, 0.34, 0.6), (7.38, 0.02, 0.52, 0.9), (7.44, 0.35, 0.30, 0.6), (7.48, 0.72, 0.30, 0.6), (7.70, 0.06, 0.32, 0.8), (7.74, 0.42, 0.18, 0.6), (7.76, 0.74, 0.20, 0.6),
            (2.42, 0.13, 1.20, 0.8), (3.25, -0.02, 1.35, 0.8), (4.02, 0.11, 1.30, 0.85), (4.82, 0.00, 1.20, 0.8), (5.55, 0.12, 0.95, 0.8), (6.20, 0.00, 0.80, 0.8)]
    for h, a, L, load in plan:
        t = (h - h0) / (H - h0)
        b = make_bough(rng, axis, h, a * TAU + rng.normal() * 0.08, L, t, n=5, heavy=1.12 * load, rise=(0.05, 0.40), droop=(0.50, 0.60), wide=0.92)
        b[BEND] += -0.10 * math.sin(a * TAU)               # swept round with the wind
        B.append(b)
    x, z = axis(7.75)
    E = [(x + 0.02, 7.74, z, 0.085, 0.17, 0.080), (x + 0.07, 7.97, z + 0.01, 0.056, 0.225, 0.052)]
    sticks = []
    for h, a, L, up_ in ((1.20, 0.52, 0.55, 0.05), (1.45, 0.12, 0.42, -0.10), (2.45, 0.48, 0.85, 0.12), (3.30, 0.57, 0.50, 0.20), (4.05, 0.52, 0.95, 0.10), (4.95, 0.47, 0.55, 0.22), (5.62, 0.50, 0.62, 0.15), (6.30, 0.44, 0.40, 0.3)):
        sticks.append(stick(rng, axis, h, a * TAU, L, up_))
    return Pine(3331, H, axis, (0.225, 0.030, 0.45), B, E, sticks=sticks, fuse=0.09, lump=0.018, dense=1.3)


def stick(rng, axis, h, az, L, up_):
    x, z = axis(h)
    d = np.array([math.cos(az), up_, math.sin(az)])
    s = np.array([-math.sin(az), 0, math.cos(az)])
    P = [np.array([x, h, z]) + d * L * u + s * (0.10 * L * math.sin(u * 4 + h)) + np.array([0, -0.25 * L * u * u, 0]) for u in (0, 0.35, 0.7, 1.0)]
    return P, 0.024 + 0.014 * L


def dead_sticks(rng, axis, n, span):
    return [stick(rng, axis, rng.uniform(*span), rng.uniform(0, TAU), rng.uniform(0.22, 0.5), rng.uniform(-0.1, 0.25)) for _ in range(n)]


def grow_pine(p, lod, snow_target, high=None):
    """One level of one pine."""
    rng = np.random.default_rng(p.seed + 9)
    body = Body()
    bark, green = 0.0, 0.5
    # trunk
    r0, r1, flare = p.trunk
    top = p.H - 0.55
    ys = {0: [-0.05, 0.10, 0.35, 0.9, 1.7, 2.8, 4.0, 5.2, 6.3, top], 1: [-0.05, 0.5, 2.6, 5.2, top], 2: [-0.05, 1.6 if p.seed != 3331 else 2.6, top] if p.seed == 3331 else [-0.05, 1.6]}[lod]
    n = {0: 9, 1: 5, 2: 3}[lod]
    pts, rad = [], []
    for y in ys:
        x, z = p.axis(max(y, 0))
        pts.append((x, y, z))
        rad.append((r0 + (r1 - r0) * (max(y, 0) / top) ** 0.85) * (1 + flare * math.exp(-max(y, 0) / 0.16)))
    k5 = rng.uniform(0, TAU)
    tube(body, pts, rad, n, lambda k, s: (0.35 + 0.3 * math.sin(s * 40 + k), 1, bark, 0), cap=False,
         flute=(lambda k, a: 1 + 0.16 * math.exp(-max(ys[k], 0) / 0.25) * math.cos(a * 4 + k5) + 0.05 * math.sin(a * 3 + k * 1.3)) if lod == 0 else None)
    if lod < 2:
        for P, r in p.sticks:
            P = P if lod == 0 else [P[0], P[-1]]
            m = len(P)
            tube(body, P, [r * (1 - 0.72 * k / (m - 1)) for k in range(m)], 4 if lod == 0 else 3, (0.4, 1, bark, 0), cap=lod == 0)
    if lod == 2:
        tiers_far(p, body)
        return finish(p, body, lod)
    # dark heart round the trunk, so that no light comes through the middle
    for h, share in (p.core if lod == 0 else p.core[::2]):
        x, z = p.axis(h)
        near = np.abs(p.B[:, HH] - h) < 0.6
        rr = share * float(np.median(p.B[near, LL])) if near.any() else 0.3
        m = 6 if lod == 0 else 5
        a = np.arange(m) / m * TAU + h * 3
        rj = rr * rng.uniform(0.8, 1.2, m)
        V = np.vstack([[x, h + 0.22, z], np.stack([x + np.cos(a) * rj, h - 0.35 * rr - rng.uniform(0.05, 0.2, m), z + np.sin(a) * rj], 1)])
        N = np.vstack([[0, 1, 0], np.stack([np.cos(a), np.full(m, 0.5), np.sin(a)], 1)])
        body.add(V, orient(V, [(0, 1 + (j + 1) % m, 1 + j) for j in range(m)], N), N, (0.0, 0.5, green, 0))
    # needles
    for i, b in enumerate(p.B):
        blade(p, body, b, lod, np.random.default_rng(p.seed * 31 + i))
    # crown: a last tuft of upright shoots
    x, z = p.axis(p.H - 0.4)
    for j in range(8 if lod == 0 else 4):
        a = j * 2.4
        d = np.array([math.cos(a), 0, math.sin(a)])
        base = np.array([x, p.H - 0.52 + 0.035 * j, z])
        tip = base + d * (0.20 - 0.012 * j) + [0, -0.03 + 0.022 * j, 0]
        s = np.cross(d, [0, 1, 0]) * 0.042
        V, N = [base + s + [0, 0.03, 0], base - s + [0, 0.03, 0], tip], np.tile(norm(d + [0, 0.8, 0]), (3, 1))
        body.add(V, orient(V, [(0, 1, 2)], N), N, [(0.2, 1, green, 0), (0.2, 1, green, 0), (0.95, 1, green, 0)])
    # snow
    V, T = high if high is not None else snow_mesh(p)
    V2, T2 = kf.simplify(V, T, snow_target, weight=1 + (3 if lod == 0 else 14) * sstep(p.H - 1.5, p.H - 0.8, V[:, 1]), border=6.0, reg=2e-6)
    body.add(V2, T2, snow_normals(p, V2), (0.5, 1, 1.0, 0))
    return finish(p, body, lod)


def blade(p, body, b, lod, rng):
    """The needles of one bough: a drooping blade with a toothed rim and hanging twigs beneath."""
    green = 0.5
    W, L = b[WW], b[LL]
    st = [0.03, 0.42, 0.72, 0.93] if lod == 0 else [0.03, 0.50, 0.92]
    rim = lambda u: W * outline(u) * 1.05 + 0.035
    V, N, C = [], [], []
    for u in st:
        w = rim(u)
        for v, r in ((-w, 0.42), (0.0, 0.10), (w, 0.42)):
            V.append(p.at(b, u, v, -0.012 if v == 0 else -0.004))
            N.append(p.up(b, u, v * 0.8))
            C.append((r * (0.5 + 0.5 * u), 1, green, 0))
    T = []
    for k in range(len(st) - 1):
        a = k * 3
        T += [(a, a + 1, a + 4), (a, a + 4, a + 3), (a + 1, a + 2, a + 5), (a + 1, a + 5, a + 4)]
    body.add(V, orient(V, T, N), N, C)
    # teeth: folded shoots pointing out and forward, long and short in turn, tips hanging
    nt = int(np.clip(round((5.0 + 5.2 * L) * p.dense), 6, 15)) if lod == 0 else 3
    du = 0.82 / nt
    along = np.array([b[CA], 0, b[SA]])
    for s in (-1, 1):
        out = np.array([-b[SA] * s, 0, b[CA] * s])
        odd = rng.integers(0, 2)
        for j in range(nt):
            u = 0.12 + (j + 0.5 + rng.uniform(-0.18, 0.18)) * du
            w = rim(u)
            e = p.at(b, u, s * w)
            fw = norm((p.at(b, min(u + 0.05, 1), s * w) - e) * [1, 0, 1])
            th = math.radians(np.interp(u, [0.1, 0.95], [66, 30])) + rng.normal() * 0.12
            d = norm(fw * math.cos(th) + out * math.sin(th))
            long_ = lod == 1 or (j + odd) % 2 == 0
            ln = (0.120 + 0.105 * min(L, 1.8)) * (rng.uniform(1.0, 1.45) if long_ else rng.uniform(0.6, 0.95)) * (1.0 if lod == 0 else 1.15)
            slope = -(b[RISE] - 2 * b[DROOP] * u) * math.cos(th) * 0.8 + 2 * b[SIDE] * math.sin(th) * outline(u) * 0.6
            tip = e + d * ln + [0, -ln * (0.20 + 0.55 * max(slope, 0)) - rng.uniform(0, 0.03) - (0 if long_ else 0.025), 0]
            hw = du * ((0.70 if long_ else 0.56) if lod == 0 else 0.55)
            u1, u2 = max(u - hw, 0.02), min(u + hw * 0.8, 0.97)
            a, c = p.at(b, u1, s * rim(u1) * 0.88, -0.008), p.at(b, u2, s * rim(u2) * 0.88, -0.008)
            n0 = p.up(b, u, s * w * 0.8)
            n1 = norm(n0 + d * 0.8)
            tone = rng.uniform(0.72, 1.0) if long_ else rng.uniform(0.45, 0.7)
            if lod == 0:
                m = p.at(b, u, s * w * 0.78, 0.004) * 0.55 + tip * 0.45 + [0, 0.022, 0]
                V = [a, m, c, tip]
                N = [norm(n0 - fw * 0.6), n0, norm(n0 + fw * 0.6), n1]
                body.add(V, orient(V, [(0, 1, 3), (1, 2, 3)], N), N, [(0.18, 1, green, 0), (0.42, 1, green, 0), (0.18, 1, green, 0), (tone, 1, green, 0)])
            else:
                V, N = [a, c, tip], [n0, n0, n1]
                body.add(V, orient(V, [(0, 1, 2)], N), N, [(0.25, 1, green, 0), (0.25, 1, green, 0), (0.85, 1, green, 0)])
    # the tip itself: a fan of narrow shoots, long and short in turn
    fw = norm(p.at(b, 1.0, 0) - p.at(b, 0.93, 0.0))
    sd = np.array([-b[SA], 0, b[CA]])
    w = rim(0.93)
    n0 = p.up(b, 0.93, 0)
    fan = ((-0.95, 0.75), (-0.58, 1.05), (-0.22, 0.80), (0.12, 1.25), (0.48, 0.78), (0.82, 1.05)) if lod == 0 else ((0.0, 1.2),)
    for q, k in fan:
        d = norm(fw * math.cos(q * 1.05) + sd * math.sin(q * 1.05))
        side = norm(np.cross(n0, d))
        ln = (0.15 + 0.11 * min(L, 1.8)) * k * rng.uniform(0.88, 1.12)
        hw = w * 0.34 if lod == 0 else w * 0.9
        base = p.at(b, 0.95 - 0.10 * q * q, w * 0.72 * q, -0.006)
        A, B_ = base - side * hw - d * 0.05, base + side * hw - d * 0.05
        tip = base + d * (ln + 0.04) + [0, -(0.20 + 0.10 * abs(q)) * ln, 0]
        n1 = norm(n0 + d)
        if lod == 0 and k > 1:
            V, N = [A, base * 0.55 + tip * 0.45 + [0, 0.022, 0], B_, tip], [norm(n0 - side * 0.5), n0, norm(n0 + side * 0.5), n1]
            body.add(V, orient(V, [(0, 1, 3), (1, 2, 3)], N), N, [(0.2, 1, green, 0), (0.45, 1, green, 0), (0.2, 1, green, 0), (1.0, 1, green, 0)])
        else:
            V, N = [A, B_, tip], [n0, n0, n1]
            body.add(V, orient(V, [(0, 1, 2)], N), N, [(0.2, 1, green, 0), (0.2, 1, green, 0), (0.7 if lod == 0 else 1.0, 1, green, 0)])
    # hanging twigs under the blade, darker
    for s in (-1, 1):
        out = np.array([-b[SA] * s, 0, b[CA] * s])
        nh = int(np.clip(round((2.0 + 2.8 * L) * p.dense), 3, 9)) if lod == 0 else 1
        for j in range(nh):
            u = 0.18 + 0.74 * (j + rng.uniform(0.2, 0.8)) / nh
            q = p.at(b, u, s * rim(u) * rng.uniform(0.45, 0.8), -0.02)
            d = norm(out * rng.uniform(0.5, 1.0) + along * rng.uniform(0.3, 0.8) + [0, -rng.uniform(0.75, 1.25), 0])
            ln = (0.17 + 0.13 * min(L, 1.8)) * rng.uniform(0.7, 1.25) * (1 if lod == 0 else 1.3)
            hw = along * (0.042 + 0.024 * min(L, 1.8)) * (1 if lod == 0 else 2.3)
            V = [q - hw, q + hw, q + d * ln + [0, -0.03, 0]]
            n0 = norm(out + [0, 0.35, 0])
            body.add(V, orient(V, [(0, 1, 2)], [n0] * 3), [n0, n0, norm(n0 + d * 0.5)], [(0.05, 1, green, 0), (0.05, 1, green, 0), (0.5, 1, green, 0)])


def orient(V, T, N):
    """Turn triangles so their front is the side their normals point to."""
    V, T, N = np.asarray(V, float), np.array(T, int), np.asarray(N, float)
    f = face_normals(V, T)
    bad = (f * N[T].sum(1)).sum(1) < 0
    T[bad] = T[bad][:, ::-1]
    return T


def snow_field(p):
    return lambda P: _snowfield(np.ascontiguousarray(P, dtype=np.float64), p.B, p.E, p.seed, p.fuse, p.lump)


def snow_mesh(p, cell=0.042):
    """All the snow of a tree as one fine surface, without the parts that lie on the needles."""
    B = p.B
    r = np.stack([B[:, BX] + B[:, CA] * B[:, LL], B[:, BZ] + B[:, SA] * B[:, LL]], 1)
    m = 0.45
    lo = np.array([min(r[:, 0].min(), 0) - m, B[:, HH].min() - 1.9, min(r[:, 1].min(), 0) - m])
    hi = np.array([max(r[:, 0].max(), 0) + m, p.H + 0.12, max(r[:, 1].max(), 0) + m])
    f = snow_field(p)
    P, Q = surface_nets(f, lo, hi, cell)
    T = quads_to_tris(Q)
    for _ in range(2):                                     # settle the lattice on the true surface
        g = f(P)
        n = np.stack([f(P + d) - f(P - d) for d in np.eye(3) * 0.01], 1)
        P = P - norm(n) * np.clip(g, -0.02, 0.02)[:, None] * 0.8
    n = norm(face_normals(P, T))
    c = P[T].mean(1)
    under = (n[:, 1] < -0.45) & (_lowest(np.ascontiguousarray(c), B) < 0.012)
    T = T[~under]
    u = np.unique(T)
    k = np.full(len(P), -1)
    k[u] = np.arange(len(u))
    return P[u], k[T]


def snow_normals(p, V, e=0.045):
    f = snow_field(p)
    n = np.stack([f(V + d) - f(V - d) for d in np.eye(3) * e], 1)
    return norm(norm(n) + [0, 0.12, 0])


def tiers_far(p, body):
    """The far version, one closed zigzag skirt: a slope of snow out to a ragged rim of needles, a dark
    shelf back in under it, and the next slope down. The radii come from the real boughs."""
    B = p.B
    want, m, tuck = {1207: (9, 6, 0.60), 2719: (7, 8, 0.62), 3331: (8, 6, 0.36)}[p.seed]
    rng = np.random.default_rng(p.seed + 5)
    lo, hi = np.sort(B[:, HH])[:3].mean(), np.sort(B[:, HH])[-3:].mean()
    q = np.linspace(0, 1, want)
    levels = lo + (hi - lo) * (1.22 * q - 0.22 * q * q)
    step, spin, rows = TAU / m, rng.uniform(0, TAU), []
    for gi, h in enumerate(levels):
        gap = 0.62 * (levels[min(gi + 1, want - 1)] - levels[max(gi - 1, 0)]) / (2 if 0 < gi < want - 1 else 1)
        near = np.abs(B[:, HH] - h) < max(gap, 0.25)
        S = B[near] if near.sum() >= 3 else B[np.argsort(np.abs(B[:, HH] - h))[:4]]
        x, z = p.axis(h)
        az = np.arctan2(S[:, SA], S[:, CA])
        spin += rng.uniform(-0.38, 0.38) * step
        aa = spin + (np.arange(m) + rng.uniform(-0.14, 0.14, m)) * step
        P = []
        for c, a in enumerate(aa):
            out = (c + gi) % 2                              # tips and notches in turn
            d = np.abs(np.angle(np.exp(1j * (az - a))))
            w = np.exp(-(d / (step * 0.75)) ** 2)
            j = int(np.argmax(w * S[:, LL]))
            r = S[j, LL] * (0.72 + 0.32 * w[j]) + 0.09 if w[j] > 0.12 else 0.40 * float(np.median(S[:, LL]))
            y = h + S[j, LL] * (S[j, RISE] - S[j, DROOP]) * (0.55 + 0.45 * w[j]) if w[j] > 0.12 else h - 0.12
            r *= rng.uniform(1.02, 1.17) if out else rng.uniform(0.76, 0.94)
            y += rng.uniform(-0.14, -0.02) if out else rng.uniform(0.04, 0.20)
            P.append((x + math.cos(a) * r, y, z + math.sin(a) * r, math.cos(a), math.sin(a), r, x, z, out))
        rows.append(np.array(P))
    rows = rows[::-1]                                       # from the top down
    tip = np.array([p.E[-1][0], p.H, p.E[-1][2]])
    j = np.arange(m)
    k = (j + 1) % m
    for i, R in enumerate(rows):
        ray = np.stack([R[:, 3], np.zeros(m), R[:, 4]], 1)
        rim = R[:, :3]
        edge = np.stack([rng.uniform(0.0, 0.35, m), np.full(m, 0.55), np.where(R[:, 8] > 0, rng.uniform(0.52, 0.67, m), rng.uniform(0.70, 1.0, m)), np.zeros(m)], 1)
        if i == 0:
            V = np.vstack([tip, rim])
            N = np.vstack([[0, 1.0, 0], norm(ray + [0, 0.45, 0])])
            body.add(V, orient(V, [(0, 1 + a, 1 + b) for a, b in zip(j, k)], N), N, np.vstack([[0.5, 1, 1, 0], edge]))
        else:
            U = rows[i - 1]
            c = rng.uniform(tuck - 0.05, tuck + 0.05, m)
            inner = np.stack([U[:, 6] + (U[:, 0] - U[:, 6]) * c, U[:, 1] + 0.03 + 0.16 * (1 - c) * U[:, 5], U[:, 7] + (U[:, 2] - U[:, 7]) * c], 1)
            uray = np.stack([U[:, 3], np.zeros(m), U[:, 4]], 1)
            # the shelf under the whorl above
            V, N = np.vstack([U[:, :3], inner]), np.vstack([norm(uray + [0, 0.1, 0]), norm(uray + [0, -0.3, 0])])
            T = [q_ for a, b in zip(j, k) for q_ in ((a, b, m + b), (a, m + b, m + a))]
            C = np.vstack([np.tile([0.10, 0.50, 0.5, 0], (m, 1)), np.tile([0.0, 0.25, 0.5, 0], (m, 1))])
            body.add(V, orient(V, T, N), N, C)
            # the slope
            V, N = np.vstack([inner, rim]), np.vstack([norm(uray * 0.6 + [0, 1.0, 0]), norm(ray + [0, 0.12, 0])])
            C = np.vstack([np.tile([0.5, 0.8, 1.0, 0], (m, 1)), edge])
            body.add(V, orient(V, T, N), N, C)
    # closed below, round the stem
    R = rows[-1]
    x, z = p.axis(0.8)
    V = np.vstack([R[:, :3], [[x, R[:, 1].mean() + 0.35, z]]])
    N = np.vstack([norm(np.stack([R[:, 3], np.full(m, 0.1), R[:, 4]], 1)), [[0, -1.0, 0]]])
    body.add(V, orient(V, [(a, b, m) for a, b in zip(j, k)], np.tile([0, -1.0, 0], (m + 1, 1))), N, np.vstack([np.tile([0.45, 0.8, 0.5, 0], (m, 1)), [[0.0, 0.3, 0.5, 0]]]))


def finish(p, body, lod):
    """Baked shade and sway."""
    V, T, N, C = body.arrays()
    b = kf.Bvh(V, T)
    snow = C[:, 2] > 0.75
    rest = ~snow
    g = np.ones(len(V))
    g[snow] = np.clip(0.30 + 0.78 * kf.occlusion(V[snow], N[snow], b, 1.1, 96, 0.03), 0, 1)
    q = kf.occlusion(V[rest], N[rest], b, 1.5, 96, 0.02, both=True)
    g[rest] = np.clip((q - 0.22) / 0.50, 0, 1) ** 0.9 * 0.82 + 0.18
    if lod == 2:
        g[rest] = 0.5 * g[rest] + 0.5 * C[rest, 1]
    C[:, 1] = g
    C[:, 3] = p.sway(V)
    return V, T, N, C


SNOWS = {"pine_a": (3300, 400), "pine_b": (2450, 385), "pine_c": (4300, 720)}
PINES = {"pine_a": pine_a, "pine_b": pine_b, "pine_c": pine_c}


def build_pine(name):
    p = PINES[name]()
    t = time.time()
    high = snow_mesh(p)
    out = {}
    for lod in (0, 1, 2):
        out["%s_%d" % (name, lod)] = grow_pine(p, lod, SNOWS[name][min(lod, 1)], high)
    print(name, len(p.B), "boughs, fine snow", len(high[1]), "->", " ".join("%d" % len(out["%s_%d" % (name, k)][1]) for k in (0, 1, 2)), "%.1f s" % (time.time() - t), flush=True)
    return out


def make(name):
    if name in PINES:
        return build_pine(name)
    if name[:-2] in PINES:                                  # only one level, "pine_a_2"
        return {name: grow_pine(PINES[name[:-2]](), int(name[-1]), SNOWS[name[:-2]][min(int(name[-1]), 1)])}
    t = time.time()
    if name == "birch":
        import kit_birch
        out = {"birch_%d" % k: kit_birch.birch(k) for k in (0, 1, 2)}
    else:
        import kit_rocks
        out = kit_rocks.rock(name)
    print(name, " ".join("%d" % len(v[1]) for v in out.values()), "%.1f s" % (time.time() - t), flush=True)
    return out


def load():
    return pickle.load(open(STORE, "rb")) if os.path.exists(STORE) else {}


ORDER = ["%s_%d" % (n, k) for n in ("pine_a", "pine_b", "pine_c", "birch") for k in (0, 1, 2)] + [n + e for n in ("rock_a", "rock_b", "rock_c") for e in ("", "_lo")]

if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "write"]
    all_ = load()
    for w in args or ([] if "write" in sys.argv else list(PINES) + ["birch", "rock_a", "rock_b", "rock_c"]):
        all_.update(make(w))
        pickle.dump(all_, open(STORE, "wb"))
    if "write" in sys.argv or not args:
        have = {n: all_[n] for n in ORDER if n in all_}
        print("wrote", OUT, write_glb(have, OUT, "trees"), "bytes,", len(have), "of", len(ORDER), "meshes,", sum(len(v[1]) for v in have.values()), "triangles")
