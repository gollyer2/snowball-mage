"""Paints the textures of the mage: colour, relief, roughness, metal and soft occlusion on one 2048 atlas.

Every piece is painted in its own cloth, leather or wood coordinates, by material. mage_glb.py calls finished();
Canvas(parts).paint() gives the pictures to mage_look.py for a preview.
"""
import os, io, math, time
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from mage_lib import V, TAU, WORK, unit, dot, sstep, mix, bump, pchip, lay_out, smooth_normals, curvature, Vol
import mage_fast as F
import mage_model as G
import mage_skel as K
from mage_noise import noise, cells, pick

SIDE = 2048
f4 = np.float32
pi = math.pi


# ---------------------------------------------------------------- colour helpers (all in display space)

def rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], f4) / 255


def lay(c, o, m):
    """Paint o over c where m."""
    o = rgb(o) if isinstance(o, str) else np.asarray(o, f4)
    return c + (o - c) * np.asarray(m, f4)[:, None]


def ramp(x, *stops):
    xs = [a for a, _ in stops]
    cs = np.array([rgb(b) for _, b in stops])
    return np.stack([np.interp(x, xs, cs[:, k]) for k in range(3)], 1).astype(f4)


def cover(d, px):
    """How much of a pixel lies inside the line d = 0."""
    return np.clip(0.5 - d / px, 0, 1)


def wrap(a):
    return (a + pi) % TAU - pi


# ---------------------------------------------------------------- the pixels of one piece

class Px:
    def __init__(q, cv, p, idx, t, l1, l2):
        q.cv, q.p, q.idx, q.t, q.n = cv, p, idx, t, len(idx)
        q.T = p.tris()[t]
        q.l = np.stack([1 - l1 - l2, l1, l2], 1).astype(f4)
        q.px = 1.0 / (cv.ppm * p.density)                 # metres
        q.keep = {}
        q.h = np.zeros(q.n, f4)
        q.ro, q.me, q.aok, q.aocol, q.aofix = 0.8, 0.0, 0.55, (0.50, 0.50, 0.74), None
        q.sl = None
        q.grade = True

    def at(q, A):
        A = np.asarray(A, f4)
        T, l = q.T, q.l
        if A.ndim == 1:
            return A[T[:, 0]] * l[:, 0] + A[T[:, 1]] * l[:, 1] + A[T[:, 2]] * l[:, 2]
        return A[T[:, 0]] * l[:, :1] + A[T[:, 1]] * l[:, 1:2] + A[T[:, 2]] * l[:, 2:]

    def _get(q, k, f):
        if k not in q.keep:
            q.keep[k] = f()
        return q.keep[k]

    def a(q, name):
        return q._get(name, lambda: q.at(q.p.attr[name]))

    @property
    def P(q):
        return q._get("P", lambda: q.at(q.p.P))

    def nv(q):
        p = q.p
        return p.N if p.N is not None else smooth_normals(p.P, p.tris())

    @property
    def N(q):
        return q._get("N", lambda: unit(q.at(q.nv())).astype(f4))

    @property
    def uv(q):
        return q._get("uv", lambda: q.at(q.p.uv))

    def grid(q):
        nu, nv = q.p.info["grid"]
        I, J = np.meshgrid(np.arange(nu) / (nu - 1), np.arange(nv) / (nv - 1), indexing="ij")
        return q._get("grid", lambda: q.at(np.stack([I, J], -1).reshape(-1, 2)))

    def curv(q):
        """Bend of the surface in 1/m, positive on ridges."""
        return q._get("curv", lambda: q.at(np.clip(curvature(q.p.P, q.p.tris(), q.nv()), -400, 400)))

    def vol(q, name):
        """Bend and fine normals from the volume the piece was carved from."""
        d = np.load(os.path.join(WORK, f"vol_{name}.npz"))
        v = Vol.__new__(Vol)
        v.D, v.lo, v.h, v.n = d["D"].astype(f4), d["lo"], float(d["h"]), np.array(d["D"].shape)
        M, t = d["M"], d["t"]
        k = np.linalg.norm(M[:, 0])
        X = (q.P - t) @ np.linalg.inv(M).T
        X = v.snap(X, 1)
        e = max(v.h * 2, 0.006)
        s = -6 * v.sample(X)
        for a in range(3):
            w = np.zeros(3)
            w[a] = e
            s = s + v.sample(X + w) + v.sample(X - w)
        n = unit(v.grad(X, v.h * 1.1) @ (M / k).T)
        return (s / e**2 / k * 0.5).astype(f4), n.astype(f4)

    def relief(q, n, k=1.0):
        """Fine normals n as slopes against the smooth normals of the thin mesh."""
        a, b = q.cv.frame(q)
        N = q.N
        nz = np.maximum(dot(n, N), 0.35)
        q.sl = np.stack([dot(n, a) / nz, dot(n, b) / nz], 1).astype(f4) * k

    def ao(q):
        return q.cv.ao[q.idx]


# ---------------------------------------------------------------- brushes

def drift(q, amt=0.045, f=7.0, seed=3, stroke=(34, 34, 10)):
    """The hand of the painter: slow drift of value and warmth, and strokes that run down the form."""
    a, b, s = noise(q.P, f, 3, seed), noise(q.P, f * 2.3, 2, seed + 7), noise(q.P, stroke, 2, seed + 11)
    q.col = q.col * (1 + amt * a + amt * 0.6 * s)[:, None] + (amt * 0.45 * b)[:, None] * np.array([0.7, 0.1, -0.6], f4)


def stitch(al, ac, pitch, length, w, px, slant=0.0):
    a = al - (np.floor(al / pitch) + 0.5) * pitch
    d = np.hypot(np.maximum(np.abs(a) - (length / 2 - w), 0), ac - slant * a) - w
    m = cover(d, px)
    return m, np.sqrt(np.clip(1 - ((d + w) / w)**2, 0, 1)), np.exp(-(np.maximum(d, 0) / (w * 1.2))**2) * (1 - m)


def sew(q, al, ac, colour, pitch=0.013, length=0.0085, w=0.0018, lift=0.0011, where=1.0, slant=0.0, dark="150c14"):
    """A line of running stitches along ac = 0."""
    m, h, hole = stitch(al, ac, pitch, length, w, q.px, slant)
    m, hole = m * where, hole * where
    q.col = lay(q.col, dark, 0.38 * hole)
    q.col = lay(q.col, rgb(colour) * (0.72 + 0.34 * h[:, None]), m)
    q.h = q.h + (lift * h * m - 0.0005 * hole).astype(f4)


def cross(q, al, ac, colour, pitch, half, w=0.0021, lift=0.0014):
    """Crossed stitches over a seam along ac = 0."""
    a = al - (np.floor(al / pitch) + 0.5) * pitch
    for s in (1, -1):
        u, v = (a + s * ac) / math.sqrt(2), (a - s * ac) / math.sqrt(2)
        d = np.hypot(np.maximum(np.abs(u) - half, 0), v) - w
        m = cover(d, q.px)
        h = np.sqrt(np.clip(1 - ((d + w) / w)**2, 0, 1))
        q.col = lay(q.col, "120d22", 0.40 * np.exp(-(np.maximum(d, 0) / (w * 1.3))**2) * (1 - m))
        q.col = lay(q.col, rgb(colour) * (0.70 + 0.36 * h[:, None]), m)
        q.h = q.h + (lift * h * m).astype(f4)


def seg(px, py, a, b, w0, w1):
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    t = np.clip(((px - a[0]) * (b[0] - a[0]) + (py - a[1]) * (b[1] - a[1])) / (L * L), 0, 1)
    r = np.hypot(px - a[0] - t * (b[0] - a[0]), py - a[1] - t * (b[1] - a[1]))
    w = w0 + (w1 - w0) * t
    return r - w, t * L, r / w


def flake(x, y, R, w, rich=True):
    """Six-armed snowflake: distance, place along the stroke, place across it (0..1)."""
    a, r = np.arctan2(x, y), np.hypot(x, y)
    a = np.abs((a + pi / 6) % (pi / 3) - pi / 6)
    X, Y = r * np.sin(a), r * np.cos(a)
    S = [((0, 0), (0, 0.98 * R), 1.0, 0.72), ((0, 0.55 * R), (0.25 * R, 0.80 * R), 0.88, 0.58)]
    if rich:
        S += [((0, 0.31 * R), (0.165 * R, 0.475 * R), 0.82, 0.58), ((0, 0.78 * R), (0.115 * R, 0.895 * R), 0.70, 0.50), ((0, 0.215 * R), (0.1075 * R, 0.1862 * R), 0.72, 0.72)]
    d = al = ac = None
    for p0, p1, w0, w1 in S:
        d1, a1, c1 = seg(X, Y, p0, p1, w * w0, w * w1)
        if d is None:
            d, al, ac = d1, a1, c1
        else:
            m = d1 < d
            d, al, ac = np.where(m, d1, d), np.where(m, a1, al), np.where(m, c1, ac)
    if rich:                                             # a small diamond on each tip
        d1 = (np.abs(X) * 1.15 + np.abs(Y - R) * 0.72 - 0.052 * R) * 0.75
        m = d1 < d
        d, al, ac = np.where(m, d1, d), np.where(m, Y, al), np.where(m, np.clip(1 + d1 / (0.036 * R), 0, 1), ac)
    return d, al, ac


def star(x, y, R, n=5, inner=0.46, rot=0.0):
    """Distance to a pointed star (near its edge)."""
    a, r = np.arctan2(x, y) + rot, np.hypot(x, y)
    a = np.abs((a + pi / n) % (TAU / n) - pi / n)
    X, Y = r * np.sin(a), r * np.cos(a)
    ex, ey = R * inner * math.sin(pi / n), R * inner * math.cos(pi / n) - R
    l = math.hypot(ex, ey)
    return (X * -ey + (Y - R) * ex) / l, r


def satin(q, d, al, ac, colour="e6eeff", side="8fa6e0", lift=0.0020, step=0.0048, k=1.0, press=0.45):
    """Raised shining thread laid across a stroke."""
    m = cover(d, q.px) * k
    t = 0.5 + 0.5 * np.cos(TAU * (al / step + ac * 0.35))
    q.col = lay(q.col, "0a1030", press * np.exp(-(np.maximum(d, 0) / 0.0036)**2) * (1 - m) * k)
    c = rgb(side) + (rgb(colour) - rgb(side)) * np.clip(1.12 - 0.85 * ac**2, 0, 1)[:, None]
    q.col = lay(q.col, np.clip(c * (0.86 + 0.16 * t)[:, None], 0, 1), m)
    q.h = q.h + ((lift * np.sqrt(np.clip(1 - ac * ac, 0, 1)) + 0.0004 * t) * m).astype(f4)
    q.ro = q.ro + (0.46 - q.ro) * m


def knit(u, c, rise=1.15):
    """Stocking stitch. u: stitches across, c: rows along. Height 0..1, column, row, twist of the yarn."""
    i = np.floor(u)
    x = u - i - 0.5
    ax = np.abs(x)
    y = c + ax * rise
    j = np.floor(y)
    t = y - j
    a = np.sqrt(np.clip(1 - ((ax - 0.25) / 0.262)**2, 0, 1))
    b = np.sqrt(np.clip(1 - ((t - 0.5) / 0.55)**2, 0, 1))
    return a * (0.30 + 0.70 * b), i.astype(np.int64), j.astype(np.int64), np.sin(TAU * (t * 1.4 + (ax - 0.25) * 4.2))


def frost(q, m, thick=0.0012, colour="e8f0ff"):
    """Rime: crystals that creep in from an edge. m 0..1 = how far the frost has come."""
    pq = q.a("pq") if q.p.mat in ("cloak", "coat") else q.P[:, :2] + q.P[:, 2:3]
    c = cells((pq / 0.016).astype(np.float64), 0.95, 5)
    e = c[:, 1] - c[:, 0]                                  # 0 on the lines between crystals
    n = noise(q.P, 55, 3, 91)
    f = sstep(0.42, 0.78, m + 0.22 * n + 0.30 * (0.35 - np.minimum(e, 0.7)))
    q.col = lay(q.col, "7f9fe0", 0.35 * sstep(0.10, 0.6, m + 0.15 * n))
    q.col = lay(q.col, rgb(colour) * (0.86 + 0.14 * sstep(0.0, 0.5, e))[:, None], f)
    q.h = q.h + (thick * f * (0.5 + 0.5 * sstep(0, 0.4, e))).astype(f4)
    q.ro = q.ro + (0.50 - q.ro) * f
    return f


def dust(q, reach=0.030, k=1.0):
    """Powder snow round the thick snow on hat and staff."""
    if q.cv.snow is None:
        return
    d = q.cv.snow.query(q.P, k=1, distance_upper_bound=reach * 2.2, workers=8)[0]
    d = np.where(np.isfinite(d), d, 1.0).astype(f4)
    n = noise(q.P, 75, 3, 71)
    m = sstep(1.0, 0.0, d / reach + 0.55 * n) * sstep(-0.35, 0.35, q.N[:, 2]) * k
    q.col = lay(q.col, "eaf0ff", m)
    q.h = q.h + (0.0012 * m).astype(f4)
    q.ro = q.ro + (0.62 - q.ro) * m


def worn(q, k, lo, hi, light, amt=0.5, seed=41, f=30):
    """Edges rubbed lighter."""
    m = sstep(lo, hi, k + 0.35 * (hi - lo) * noise(q.P, f, 3, seed)) * amt
    q.col = lay(q.col, light, m)
    return m


# ---------------------------------------------------------------- hat

HAT_STARS = [(0.62, 0.372, 0.021, "f"), (1.66, 0.412, 0.017, "s"), (2.55, 0.362, 0.020, "f"), (3.45, 0.410, 0.019, "s"), (4.32, 0.368, 0.021, "f"),
             (1.12, 0.190, 0.013, "s"), (2.20, 0.182, 0.014, "f"), (3.95, 0.190, 0.013, "s"), (5.30, 0.186, 0.014, "f"),
             (0.95, 0.610, 0.014, "s"), (2.90, 0.640, 0.014, "f"), (4.85, 0.600, 0.015, "s"), (0.10, 0.690, 0.012, "f"), (3.70, 0.750, 0.010, "s"), (1.95, 0.790, 0.009, "s")]
PATCH = (5.52, 0.385, 0.040, 0.037, 0.20)


def calmer(c, k=0.90):
    """A little less colour: the blue light of the sky puts it back."""
    l = c @ np.array([0.30, 0.59, 0.11], f4)
    return (l[:, None] + (c - l[:, None]) * k).astype(f4)


def felt(q):
    P, N, nm = q.P, q.N, q.p.name
    k = q.curv()
    m1, fz = noise(P, 19, 3, 6), noise(P, 330, 2, 5)
    if nm == "cone":
        s, lat = q.a("along"), q.a("lat")
        R = G._rk(np.clip(s, 0, 1))
        q.col = ramp(0.10 + 0.80 * s + 0.20 * m1, (0, "24509f"), (0.35, "2f60b2"), (0.7, "3b72c8"), (1, "5590e0"))
    else:
        rho = q.a("rho")
        q.col = ramp(0.25 + 0.6 * rho + 0.2 * m1, (0, "214893"), (0.5, "2f5fae"), (1, "4379cc"))
    q.col = lay(q.col, "17306c", 0.55 * sstep(-3, -34, k))
    q.col = lay(q.col, "86b0ec", 0.42 * sstep(7, 40, k + 7 * noise(P, 34, 3, 12)))
    q.col = calmer(q.col * (1 + 0.050 * fz)[:, None])
    q.h = (0.00042 * fz + 0.0011 * noise(P, 60, 3, 8)).astype(f4)
    q.ro = 0.90
    drift(q, 0.05)
    if nm == "cone":
        x = np.where(lat > pi, lat - TAU, lat) * R        # the seam up the back
        y = s * G.CONE.len
        q.col = lay(q.col, "142a60", 0.65 * np.exp(-(x / 0.0030)**2))
        q.h = q.h - (0.0024 * np.exp(-(x / 0.0034)**2)).astype(f4)
        ok = (np.abs(x) < 0.03) & (s > 0.14)
        old = q.col.copy(), q.h.copy()
        cross(q, y, x, "bcd3fa", 0.0235, 0.0082, 0.0022)
        q.col, q.h = np.where(ok[:, None], q.col, old[0]), np.where(ok, q.h, old[1])
        for la, s0, R0, kind in HAT_STARS:                # stars and flakes in pale thread
            dx, dy = wrap(lat - la) * float(G._rk(s0)), (s - s0) * G.CONE.len
            w = (np.abs(dx) < R0 * 1.6) & (np.abs(dy) < R0 * 1.6)
            if not w.any():
                continue
            if kind == "f":
                d, al, ac = flake(dx, dy, R0, 0.0030, False)
            else:
                d, r = star(dx, dy, R0 * 1.05, 4, 0.40)
                al, ac = r, np.clip(1 + d / (0.24 * R0), 0, 1)
            satin(q, np.where(w, d, 1.0), al, np.where(w, ac, 1.0), "dfe9ff", "8fb0ec", 0.0014, 0.0050, 0.92, 0.35)
        la, s0, hw, hh, an = PATCH                        # a mended place
        dx, dy = wrap(lat - la) * float(G._rk(s0)), (s - s0) * G.CONE.len
        X, Y = dx * math.cos(an) + dy * math.sin(an), dy * math.cos(an) - dx * math.sin(an)
        X, Y = X + 0.0014 * np.sin(Y * 170), Y + 0.0012 * np.sin(X * 190 + 1)
        e = np.maximum(np.abs(X) - hw, np.abs(Y) - hh)
        m = cover(e, q.px)
        ck = 0.5 * (np.abs(((X + 0.004) / 0.021) % 1 - 0.5) < 0.17) + 0.5 * (np.abs(((Y + 0.002) / 0.021) % 1 - 0.5) < 0.17)
        c = ramp(0.45 + 0.35 * m1 + 0.1 * fz, (0, "9a4a2c"), (0.5, "c46a3c"), (1, "e08d54"))
        c = lay(c, "f0c98a", 0.42 * ck)
        q.col = lay(q.col, "10204e", 0.6 * np.exp(-(np.maximum(e, 0) / 0.0045)**2) * (1 - m))
        q.col = lay(q.col, c * (1 + 0.16 * sstep(-0.006, 0, e))[:, None], m)
        q.h = q.h + (0.0022 * sstep(0.0008, -0.0025, e)).astype(f4)
        for al, ac, w in ((X, np.abs(Y) - hh + 0.0005, np.abs(X) < hw), (Y, np.abs(X) - hw + 0.0005, np.abs(Y) < hh)):
            ta = al - (np.floor(al / 0.0135) + 0.5) * 0.0135   # short stitches over the edge
            d = np.hypot(ta, np.maximum(np.abs(ac) - 0.0052, 0)) - 0.0019
            mm = cover(d, q.px) * w
            q.col = lay(q.col, "2a160f", 0.35 * np.exp(-(np.maximum(d, 0) / 0.0022)**2) * (1 - mm) * w * (np.abs(ac) < 0.010))
            q.col = lay(q.col, "f6ead2", mm)
            q.h = q.h + (0.0012 * mm).astype(f4)
    else:
        al = q.a("pq")[:, 0] / 0.32 * (0.20 + 0.22 * rho)
        for r0 in (0.17, 0.32, 0.47):
            sew(q, al + r0, (rho - r0) * 0.22, "7ea7ea", 0.0150, 0.0094, 0.0019, 0.0008, where=0.85)
        q.col = lay(q.col, "14285c", 0.6 * sstep(0.10, 0.0, rho))
    dust(q)


def felt_in(q):
    rho = q.a("rho")
    m1, fz = noise(q.P, 19, 3, 16), noise(q.P, 300, 2, 15)
    q.col = ramp(0.15 + 0.75 * rho + 0.2 * m1, (0, "152c61"), (0.5, "214684"), (1, "2f5fa8")) * (1 + 0.05 * fz)[:, None]
    q.h = (0.0004 * fz).astype(f4)
    al = q.a("pq")[:, 0] / 0.32 * (0.20 + 0.22 * rho)
    for r0 in (0.30, 0.45, 0.60, 0.75):
        sew(q, al + r0, (rho - r0) * 0.22, "5f8bd0", 0.0170, 0.0105, 0.0022, 0.0008, where=0.8)
    q.ro = 0.92


# ---------------------------------------------------------------- snow, ice, brass, cord, horn

def snow(q):
    h, P = q.a("h"), q.P
    n, n2 = noise(P, 24, 3, 51), noise(P, 95, 3, 52)
    q.col = ramp(h + 0.10 * n + 0.10 * (q.N[:, 2] - 0.4), (0, "9db6ea"), (0.22, "c3d4f8"), (0.55, "e9effe"), (1, "fffefa"))
    q.col = lay(q.col, "d9ccf2", 0.22 * sstep(0.1, 0.8, noise(P, 14, 2, 53)))
    q.h = (0.0016 * n + 0.0007 * n2).astype(f4)
    c = cells((P[:, :2] / 0.0085 + P[:, 2:3] * 61).astype(np.float64), 0.9, 7)
    g = cover(c[:, 0] * 0.0085 - 0.0011, q.px) * (c[:, 4] > 0.80)
    q.col = lay(q.col, "ffffff", 0.8 * g)
    q.ro = 0.66 - 0.42 * g
    q.aok, q.aocol = 0.45, (0.62, 0.70, 0.95)


def ice(q):
    P = q.P
    if q.p.name == "charm_ice":
        t = np.clip((q.p.P[:, 2].max() - P[:, 2]) / np.ptp(q.p.P[:, 2]), 0, 1)
    else:
        a = q.a("pq")[:, 0]
        t = np.clip(a / max(q.p.attr["pq"][:, 0].max(), 1e-6), 0, 1)
    n = noise(P, (70, 70, 26), 3, 61)
    crack = sstep(0.90, 1.0, 1 - np.abs(noise(P, (55, 55, 90), 2, 62)))
    q.col = ramp(t + 0.16 * n, (0, "4f9fd8"), (0.35, "86cdf2"), (0.75, "c4ecff"), (1, "f6fdff"))
    q.col = lay(q.col, "ffffff", 0.55 * crack)
    q.h = (0.0012 * n).astype(f4)
    q.ro = 0.16 + 0.10 * crack
    q.aok, q.aocol = 0.35, (0.45, 0.66, 0.92)


def brass(q):
    P, N, nm = q.P, q.N, q.p.name
    k = q.curv()
    k = (k - np.median(k)) / (np.percentile(np.abs(k - np.median(k)), 90) + 1e-6)
    n, n2 = noise(P, 48, 3, 21), noise(P, 120, 2, 22)
    q.col = ramp(0.46 + 0.30 * N[:, 2] + 0.16 * n + 0.05 * n2, (0, "854c1c"), (0.28, "b6762b"), (0.58, "e0a642"), (0.84, "f7d078"), (1, "fff0b4"))
    dirt = np.clip(sstep(-0.35, -1.3, k) + sstep(0.60, 0.25, q.ao()), 0, 1)
    q.col = lay(q.col, "ffedb0", 0.45 * sstep(0.5, 1.3, k + 0.3 * n))
    q.col = lay(q.col, "4a2a18", 0.55 * dirt)
    q.h = (0.00055 * n2 + 0.0004 * n).astype(f4)
    q.ro, q.me = 0.32 + 0.10 * n2 + 0.25 * dirt, 0.62 - 0.30 * dirt
    if q.p.info.get("bell"):
        th, a = q.a("pq").T                               # slot with two round ends
        x, y = np.sin(a) * np.cos(th) * 0.033, np.sin(a) * np.sin(th) * 0.033
        d = np.where(a > 1.8, np.minimum(np.abs(y) - 0.0026, np.minimum(np.hypot(x - 0.024, y), np.hypot(x + 0.024, y)) - 0.0062), 1.0)
        d = np.where((np.abs(x) > 0.030), 1.0, d)
        m = cover(d, q.px)
        q.col = lay(q.col, "1c0f0a", m)
        q.me, q.ro = q.me * (1 - m), q.ro + (0.9 - q.ro) * m
        q.h = q.h - (0.002 * m).astype(f4)
    q.aok, q.aocol = 0.5, (0.50, 0.36, 0.34)


def cord(q):
    al, ar = q.a("pq").T
    if q.p.name == "charm_bead":
        z = (q.P[:, 2] - q.p.P[:, 2].min()) / np.ptp(q.p.P[:, 2])
        q.col = ramp(z + 0.1 * noise(q.P, 90, 2, 23), (0, "8a1f22"), (0.5, "c8372d"), (1, "ee6a4c"))
        q.col = lay(q.col, "f6ead2", cover(np.abs(z - 0.50) * 0.03 - 0.0026, q.px))
        q.ro = 0.35
        return
    r = max(q.p.attr["pq"][:, 1].max(), 1e-6)
    t = al / (r * 0.62) + ar / r * 2
    h = np.abs(np.sin(t * pi / 1.0))
    q.col = ramp(h ** 0.7 + 0.10 * noise(q.P, 160, 2, 24), (0, "7a6250"), (0.4, "c9b395"), (0.8, "efe3cf"), (1, "fff9ec"))
    q.h = (r * 0.11 * h).astype(f4)
    q.ro = 0.86


def horn(q):
    al = q.a("pq")[:, 0]
    t = al / max(q.p.attr["pq"][:, 0].max(), 1e-6)
    n = noise(q.P, (40, 160, 160), 3, 25)
    q.col = ramp(np.abs(t - 0.5) * 2 + 0.18 * n, (0, "f3dfb6"), (0.45, "e2bf88"), (0.75, "a9703f"), (1, "5f3720"))
    m = np.exp(-((t - 0.5) / 0.06)**2)
    q.col = lay(q.col, "6a4327", 0.6 * m)
    q.h = (0.0007 * n).astype(f4)
    q.ro = 0.42 + 0.1 * n


# ---------------------------------------------------------------- leather

HIDE = dict(belt=("3a2013", "6b4025", "9c6439"), hatband=("3d2114", "754526", "a86c3b"), pouch=("5b341b", "9a6236", "cb8f55"), strap=("2f1a11", "553220", "85532f"),
            wrap=("5b3820", "9b683c", "d19a60"), icicle=("4a2a18", "7d4e2c", "a96f40"))


def hide(q, tone, seed=31):
    P = q.P
    n1, n2 = noise(P, 13, 3, seed), noise(P, 75, 3, seed + 1)
    q.col = ramp(0.5 + 0.26 * n1 + 0.20 * n2, (0, tone[0]), (0.5, tone[1]), (1, tone[2]))
    cr = sstep(0.88, 1.0, 1 - np.abs(noise(P, 48, 2, seed + 2)))
    q.col = lay(q.col, tone[0], 0.45 * cr)
    q.h = (0.0005 * n2 - 0.0008 * cr).astype(f4)
    q.ro = 0.60 + 0.10 * n2 - 0.06 * n1
    return n1, n2


def leather(q):
    nm, P = q.p.name, q.P
    tone = next((v for k, v in HIDE.items() if nm.startswith(k)), HIDE["belt"])
    n1, n2 = hide(q, tone)
    al, ac = q.a("pq").T
    half = q.p.info.get("half", 1.0)
    if q.p.info.get("wrap"):
        f = (ac / q.p.info["wrap"] + al / 0.028 / TAU * 0) % 1.0
        q.col = lay(q.col, tone[0], 0.75 * sstep(0.84, 0.97, f) + 0.45 * sstep(0.14, 0.0, f))
        q.col = lay(q.col, "f0c48c", 0.50 * bump(f, 0.74, 0.12))
        q.h = q.h + (0.0007 * np.sin(al * 260 + ac * 40)).astype(f4)
        return
    if half < 0.03 * 3 and "loop" not in nm:
        e = half - np.abs(ac)
        q.col = lay(q.col, tone[0], 0.5 * sstep(0.013, 0.003, e))
        q.col = lay(q.col, "d7a06a", 0.70 * sstep(0.0046, 0.0008, e + 0.0016 * n2))
        small = nm.startswith("strap")
        d = 0.0062 if small else 0.0100
        q.h = q.h - (0.0007 * np.exp(-((e - d) / 0.0026)**2)).astype(f4)
        sew(q, al, e - d, "ecd2a4", 0.0100 if small else 0.0140, 0.0064 if small else 0.0092, 0.0015 if small else 0.0020, 0.0010)
        if nm == "belt":                                  # stamped flakes
            x = al - np.round(al / 0.0565) * 0.0565
            d, _, _ = flake(x, ac, 0.0150, 0.0024, False)
            m = cover(d, q.px)
            q.col = lay(q.col, "2a150c", 0.62 * m)
            q.col = lay(q.col, "c9925a", 0.35 * np.exp(-((d - 0.0022) / 0.0016)**2) * (1 - m))
            q.h = q.h - (0.0014 * m).astype(f4)
        if nm == "hatband":                               # studs
            x = al - (np.floor(al / 0.0500) + 0.5) * 0.0500
            r = np.hypot(x, ac)
            m = cover(r - 0.0072, q.px)
            q.col = lay(q.col, "1d0f0a", 0.55 * np.exp(-(np.maximum(r - 0.0072, 0) / 0.0028)**2) * (1 - m))
            q.col = lay(q.col, ramp(0.55 + ac / 0.0144 * 0.7, (0, "8a5a22"), (0.5, "d5a549"), (1, "fff0b8")), m)
            q.h = q.h + (0.0030 * np.sqrt(np.clip(1 - (r / 0.0078)**2, 0, 1)) * m).astype(f4)
            q.me, q.ro = m, q.ro + (0.32 - q.ro) * m
        if nm == "belt_end":
            x = al - np.round(al / 0.034) * 0.034
            r = np.hypot(x, ac)
            m = cover(r - 0.0040, q.px) * (al > 0.05)
            q.col = lay(q.col, "d7a06a", 0.45 * np.exp(-((r - 0.0062) / 0.0016)**2) * (al > 0.05))
            q.col = lay(q.col, "160a07", m)
            q.h = q.h - (0.002 * m).astype(f4)
        return
    k = q.curv()
    if nm == "pouch_flap":
        X, Y = q.uv.T
        U = q.p.uv.reshape(9, 7, 2)
        W, Y5 = U[-1, 0, 0], U[0, 5, 1]
        e = np.minimum(np.minimum(X, W - X), np.abs(Y5 - Y))
        q.col = lay(q.col, tone[0], 0.35 * sstep(0.016, 0.004, e))
        q.col = lay(q.col, "efc08a", 0.6 * sstep(0.0050, 0.0008, e + 0.0014 * n2))
        y0 = Y5 - 0.0100
        sew(q, X, Y - y0, "f2dcb4", 0.0125, 0.0082, 0.0019, 0.0010, where=(X > 0.008) & (X < W - 0.008))
        for x0 in (0.0085, W - 0.0085):
            sew(q, Y, X - x0, "f2dcb4", 0.0125, 0.0082, 0.0019, 0.0010, where=(Y < y0 - 0.002))
        d, _, _ = flake(X - W / 2, Y - Y5 + 0.045, 0.0165, 0.0026, False)
        m = cover(d, q.px)
        q.col, q.h = lay(q.col, "3a1d0e", 0.55 * m), q.h - (0.0013 * m).astype(f4)
    else:
        worn(q, k, 18, 70, "e0aa72", 0.55)
        q.col = lay(q.col, tone[0], 0.5 * sstep(-6, -50, k))


# ---------------------------------------------------------------- coat

def coat(q):
    P, N, nm = q.P, q.N, q.p.name
    x, z = q.a("pq").T
    QC, QH = G.QC, G.QH * (0.82 if nm.startswith("sleeve") else 1.0)
    a, b = x / QC + z / QH, x / QC - z / QH
    k, kl = QC * QH / math.hypot(QC, QH), 0.5 * math.hypot(QC, QH)
    sa, sb = ((a + 0.5) % 1 - 0.5) * k, ((b + 0.5) % 1 - 0.5) * k
    da, db = np.abs(sa), np.abs(sb)
    puff = (1 - np.exp(-da / 0.0095)) * (1 - np.exp(-db / 0.0095))
    n, fz = noise(P, 11, 3, 81), noise(P, 300, 2, 82)
    t = np.clip(P[:, 2] - 0.38, 0, 0.75) / 0.75
    q.col = ramp(0.06 + puff * 0.72 + 0.12 * n + 0.10 * t, (0, "33598f"), (0.28, "4f7fbd"), (0.62, "6f9fd8"), (1, "a2c8f2"))
    q.col = q.col * (1 + 0.035 * fz)[:, None]
    d = np.minimum(da, db)
    al = np.where(da < db, b, a) * kl
    pucker = noise(np.stack([al, 0 * al, d * 0.25], 1), 125, 2, 83) * np.exp(-d / 0.012)
    q.h = (0.0085 * puff + 0.0010 * pucker + 0.00025 * fz).astype(f4)
    q.col = q.col * (1 + 0.07 * pucker)[:, None]
    q.ro = 0.74
    drift(q, 0.045, seed=13)
    for s_, al_, o in ((sa, b * kl, db), (sb, a * kl, da)):
        sew(q, al_, s_, "cfe2fb", 0.0130, 0.0082, 0.0018, 0.0012, where=(o > 0.0060), dark="1d355f")
    r = np.hypot(sa, sb)                                  # a knot where the seams meet
    m = cover(r - 0.0042, q.px)
    q.col = lay(q.col, "1d355f", 0.5 * np.exp(-(np.maximum(r - 0.0042, 0) / 0.0035)**2) * (1 - m))
    q.col = lay(q.col, "f2e6d0", m)
    q.h = q.h + (0.0022 * np.sqrt(np.clip(1 - (r / 0.0045)**2, 0, 1))).astype(f4)
    if nm == "skirt":                                     # bound edges
        hem, sl = q.a("hem"), q.a("slit") - G.pi * 0 - 0.045 * 0.27
        e = np.minimum(np.maximum(hem, 0), np.maximum(sl, 0) * 1.0)
        m = cover(e - 0.026, q.px)
        c = ramp(0.5 + 0.35 * noise(P, 26, 3, 84) + 0.1 * fz, (0, "24457f"), (0.5, "34609f"), (1, "4f82c6"))
        q.col = lay(q.col, "1b2f5a", 0.45 * np.exp(-(np.maximum(e - 0.026, 0) / 0.0045)**2) * (1 - m))
        q.col = lay(q.col, c, m)
        q.h = np.where(m > 0.5, 0.0045 * np.sqrt(np.clip(1 - ((e - 0.012) / 0.0150)**2, 0, 1)), q.h).astype(f4)
        hz = hem < sl
        sew(q, np.where(hz, x, z), e - 0.0215, "efe3cf", 0.0150, 0.0098, 0.0021, 0.0012, where=(m > 0.5))
        q.col = lay(q.col, "9fc0ee", 0.40 * sstep(0.004, 0.0, e))
    if nm.startswith("sleeve"):
        pass
    worn(q, q.curv(), 30, 90, "cfe2fa", 0.25)


def coat_in(q):
    q.col = ramp(0.5 + 0.3 * noise(q.P, 16, 3, 85), (0, "24406e"), (0.5, "355a92"), (1, "4a76b4"))
    q.ro = 0.9


def coat_trim(q):
    z, x = q.a("pq").T
    n = noise(q.P, 24, 3, 86)
    q.col = ramp(0.5 + 0.35 * n, (0, "254784"), (0.5, "3868ae"), (1, "5589d0"))
    q.h = (0.0006 * n).astype(f4)
    e = 0.0205 - np.abs(x)
    q.col = lay(q.col, "9dbdea", 0.5 * sstep(0.003, -0.001, e))
    sew(q, z, e - 0.0045, "efe3cf", 0.0125, 0.0080, 0.0018, 0.0011)
    q.ro = 0.8


def trousers(q):
    al, ar = q.uv.T
    n = noise(q.P, 17, 3, 87)
    r = 0.5 + 0.5 * np.cos(TAU * ar / 0.0125)
    q.col = ramp(0.42 + 0.26 * n + 0.26 * r + 0.8 * (q.P[:, 2] - 0.42), (0, "1b1d33"), (0.5, "30344f"), (1, "50567c"))
    q.h = (0.0012 * r).astype(f4)
    if q.p.name == "trouserL":
        m = np.exp(-(((q.P[:, 2] - K.KNEE_L[2] - 0.01) / 0.05)**2)) * sstep(0.2, 0.9, -q.N[:, 1])
        q.col = lay(q.col, "7278a0", 0.40 * m * (0.6 + 0.4 * r))
    q.ro = 0.92
    drift(q, 0.05)


# ---------------------------------------------------------------- wool

RED = ((0, "4a0a18"), (0.34, "921c2a"), (0.72, "c53136"), (1, "e86656"))
CREAM = ((0, "806a5c"), (0.34, "c9b295"), (0.72, "efe3cf"), (1, "fffaee"))


def wool(q):
    al, ac = q.a("pq").T
    nm = q.p.name
    per = np.ptp(q.p.attr["pq"][:, 1])
    WA = per / round(per / 0.0185)
    CO = 0.0150
    if nm.startswith("scarf"):
        L_ = q.p.attr["pq"][:, 0].max()
        CO = L_ / round(L_ / CO)
    h, i, j, tw = knit(ac / WA, al / CO)
    r = pick(i + 400, j + 400, 0, 9)
    f = noise(q.P, 240, 2, 26)
    x = h + 0.16 * (r - 0.5) + 0.06 * tw + 0.05 * f
    q.col = ramp(x, *RED)
    if nm.startswith("tail"):
        s = (j - 0.3) * CO / 1.36
        m = ((s > 0.695) & (s < 0.752)) | ((s > 0.802) & (s < 0.859))
        q.col = np.where(m[:, None], ramp(x, *CREAM), q.col)
    q.h = (0.0046 * h + 0.0003 * tw + 0.0003 * f).astype(f4)
    q.ro = 0.93
    drift(q, 0.05, seed=15)
    q.aok, q.aocol = 0.6, (0.52, 0.36, 0.52)


def fringe(q):
    al, ar = q.a("pq").T
    r = max(q.p.attr["pq"][:, 1].max(), 1e-6)
    t = al / 0.0135 + ar / r * 2
    h = np.abs(np.sin(t * pi))
    q.col = ramp(h**0.7 + 0.12 * noise(q.P, 200, 2, 27), *(CREAM if q.p.info.get("cream") else RED))
    q.col = lay(q.col, "3a0a12", 0.5 * np.exp(-((al - 0.022) / 0.004)**2))
    q.h = (0.0022 * h).astype(f4)
    q.ro = 0.92


NIGHT = ((0, "0e1c4a"), (0.45, "2852ac"), (1, "7096e0"))           # the star on the back of the hand, in the blue of the coat


def mitten(q):
    H = q.a("hand")
    x, y, z = H.T
    k, n = q.vol(q.p.name)
    q.relief(n, 0.8)
    gy, gz = K.GRIP_LOCAL[1] / G.HS, K.GRIP_LOCAL[2] / G.HS
    if q.p.info["closed"]:
        ang = np.arctan2(y - gy, z - gz)
        ang = np.where(ang < -1.75, ang + TAU, ang)
        al = np.where(ang < 0, y, gy + ang * 0.052)
    else:
        al = y - z * 0.35 * sstep(0.10, 0.16, y)
    side = np.where(np.abs(n[:, 0] * 0) > 1, 0, 0)
    ac = np.arctan2(x / 0.056, np.abs(z - 0.0) / 0.036 + 0.35) * 0.062 + side
    back = (z > -0.012) if not q.p.info["closed"] else (z > -0.035)
    WA, CO = 0.0112, 0.0094
    h, i, j, tw = knit(ac / WA + 0.5, al / CO, 1.0)
    f = noise(q.P, 260, 2, 28)
    v = h + 0.14 * (pick(i + 50, j + 50, 1, 4) - 0.5) + 0.05 * tw + 0.05 * f
    q.col = ramp(v, *CREAM)
    u, w = i, j                                            # pattern, counted in stitches
    c0 = 7 if not q.p.info["closed"] else 6
    dx, dy = np.abs(u), np.abs(w - c0)
    fl = ((dx == 0) | (dy == 0) | (dx == dy)) & (dx <= 3) & (dy <= 3)     # a star with eight arms
    zz = (np.abs((u + 100) % 4 - 2) == (w - 0)) & (w >= 0) & (w <= 2)
    band = (w == -2) | (w == 12 + 0 * c0) | ((w == 14) & ((u + 100) % 2 == 0))
    red = (fl & back) | zz | band
    q.col = np.where(red[:, None], ramp(v, *NIGHT), q.col)
    q.h = (0.0026 * h + 0.0002 * tw).astype(f4)
    q.col = lay(q.col, "8f7466", 0.45 * sstep(-20, -90, k))
    q.col = lay(q.col, "fffdf4", 0.25 * sstep(30, 80, k))
    q.ro = 0.93
    q.aok, q.aocol = 0.6, (0.60, 0.50, 0.62)


# ---------------------------------------------------------------- cloak

FLAKE_Z, FLAKE_R = 0.735, 0.172


def cloth(q, tones, seed):
    """Heavy wool: a woven rib, fuzz, and light on the ridges of the folds."""
    x, y = q.a("pq").T
    w = np.sin(TAU * (x + y) / 0.0092) * np.sin(TAU * (x - y) / 0.0092)
    f, n = noise(q.P, 260, 2, seed), noise(q.P, 10, 3, seed + 1)
    t = np.clip(q.a("fold") / 0.050, -1.1, 1.1)
    q.col = calmer(ramp(0.46 + 0.30 * t + 0.10 * n + 0.05 * f + 0.035 * w, *tones))
    q.h = (0.00045 * w + 0.0003 * f).astype(f4)
    q.ro = 0.86
    return x, y, w, f, n, t


def cloak(q):
    P = q.P
    x, y, w, f, n, t = cloth(q, ((0, "0f193d"), (0.30, "1a2b61"), (0.55, "253f85"), (0.80, "3659a6"), (1, "5880c8")), 101)
    drift(q, 0.055, 6.0, 17, (30, 30, 8))
    A = q.p.attr["pq"].reshape(77, 22, 2)
    trim = q.at(np.minimum(A[:1, :, 0] - A[:, :, 0], A[:, :, 0] - A[-1:, :, 0]).ravel() if A[0, 0, 0] > 0 else np.minimum(A[:, :, 0] - A[:1, :, 0], A[-1:, :, 0] - A[:, :, 0]).ravel())
    g0 = q.p.P.reshape(77, 22, 3)
    mid = np.argmin(np.abs(A[:, 5, 0]))
    y0 = float(np.interp(-FLAKE_Z, -g0[mid, :-2, 2], A[mid, :-2, 1]))

    # falling snow in small stitches, denser towards the hem
    C = 0.074
    U = np.stack([x, y], 1) / C
    c = cells(U.astype(np.float64), 0.72, 3)
    away = np.hypot(x, y - y0) > FLAKE_R * 1.16
    dense = np.interp(y, [0.20, 0.40, 0.85, 1.0], [0.80, 0.52, 0.16, 0.0])
    on = (c[:, 4] < dense) & (y > 0.235) & (trim > 0.050) & away
    r = 0.0036 + 0.0040 * ((c[:, 4] * 37) % 1)
    kind = (c[:, 4] * 91) % 1 > 0.62
    d = np.where(kind, star(c[:, 2] * C, c[:, 3] * C, 0.0115, 4, 0.40)[0], c[:, 0] * C - r)
    satin(q, np.where(on, d, 1.0), x, np.where(on, np.clip(1 + d / 0.005, 0, 1), 1.0), "c3d6ff", "7f9ce6", 0.0012, 0.0060, 0.85, 0.30)

    # the emblem
    d, al, ac = flake(x, y - y0, FLAKE_R, 0.0094)
    near = np.hypot(x, y - y0)
    q.col = lay(q.col, "3f6ac6", 0.30 * np.exp(-(near / (FLAKE_R * 0.95))**2))
    satin(q, d, al, ac, "f3f7ff", "93abe8", 0.0026, 0.0052, 1.0, 0.62)
    a = np.arctan2(x, y - y0)                               # small snowballs between the arms
    a = (a % (pi / 3)) - pi / 6
    for rr, sz in ((0.78 * FLAKE_R, 0.0088), (0.52 * FLAKE_R, 0.0056)):
        d = np.hypot(near * np.sin(a), near * np.cos(a) - rr) - sz
        satin(q, d, near, np.clip(1 + d / sz, 0, 1), "dfe9ff", "8fa8e8", 0.0018, 0.0050, 1.0, 0.5)

    # border of snowballs and stars above the hem
    B, pit = 0.158, 0.0830
    ok = trim > 0.034
    for yy, ww in ((B - 0.040, 0.0040), (B + 0.040, 0.0040), (B + 0.052, 0.0022)):
        b = x - np.round(x / 0.0125) * 0.0125
        d = np.hypot(np.maximum(np.abs(b) - 0.0030, 0), y - yy + 0.10 * b) - ww
        satin(q, np.where(ok, d, 1.0), x, np.clip(1 + d / ww, 0, 1), "bcd0fb", "6f8edd", 0.0013, 0.0125, 0.95, 0.4)
    i = np.round(x / pit)
    bx = x - i * pit
    even = (i.astype(int) % 2) == 0
    d1 = np.hypot(bx, y - B) - 0.0180
    d2, r2 = star(bx, y - B, 0.0265, 5, 0.50)
    d = np.where(even, d1, d2)
    satin(q, np.where(ok & (trim > 0.055), d, 1.0), np.where(even, y, r2), np.where(even, np.clip(1 + d1 / 0.018, 0, 1), np.clip(1 + d2 / 0.0105, 0, 1)), "f3f7ff", "8fa8ea", 0.0024, 0.0052, 1.0, 0.55)

    # bound front edges
    m = cover(trim - 0.030, q.px)
    c = ramp(0.5 + 0.25 * t + 0.25 * noise(P, 26, 3, 103) + 0.06 * f, (0, "2c4f9c"), (0.5, "4474c6"), (1, "78a4ea"))
    q.col = lay(q.col, "0a1030", 0.5 * np.exp(-(np.maximum(trim - 0.030, 0) / 0.005)**2) * (1 - m))
    q.col = lay(q.col, c, m)
    q.h = q.h + (0.0030 * np.sqrt(np.clip(1 - ((trim - 0.014) / 0.0175)**2, 0, 1)) * m).astype(f4)
    sew(q, y, trim - 0.0245, "f2e8d4", 0.0150, 0.0098, 0.0021, 0.0012, where=(m > 0.5))
    b = y - np.round(y / 0.034) * 0.034
    d = np.hypot(b, trim - 0.0115) - 0.0046
    satin(q, np.where(m > 0.5, d, 1.0), y, np.clip(1 + d / 0.0046, 0, 1), "f2e8d4", "b9a58c", 0.0014, 0.006, 1.0, 0.4)
    q.col = lay(q.col, "9dbcf2", 0.35 * sstep(0.005, 0.0, trim))

    fr = frost(q, sstep(0.108, -0.012, y + 0.020 * noise(P, 13, 2, 104)), 0.0016)
    m = sstep(0.034, 0.004, y + 0.016 * noise(P, 34, 3, 105))
    q.col = lay(q.col, "f8faff", m)
    q.h = q.h + (0.0050 * m).astype(f4)
    q.aok, q.aocol = 0.62, (0.42, 0.42, 0.72)
    q.aok = 0.62 - 0.25 * fr


def lining(q):
    x, y, w, f, n, t = cloth(q, ((0, "4a1f18"), (0.30, "7c3823"), (0.55, "a5522f"), (0.80, "c8713e"), (1, "e39a5c")), 111)
    t = -t
    q.col = q.col * (0.80 + 0.30 * sstep(1.05, 0.1, y))[:, None]
    a, b = x / 0.072 + y / 0.090, x / 0.072 - y / 0.090
    fa, fb = np.abs((a + 0.5) % 1 - 0.5) * 0.056, np.abs((b + 0.5) % 1 - 0.5) * 0.056
    d = np.minimum(fa, fb)
    q.col = lay(q.col, "e8a867", 0.42 * cover(d - 0.0026, q.px))
    c1, c2 = np.abs((a % 1) - 0.5), np.abs((b % 1) - 0.5)
    q.col = lay(q.col, "f0bd7c", 0.50 * cover((c1 + c2) * 0.050 - 0.0085, q.px))
    drift(q, 0.05, seed=19)
    q.col = lay(q.col, "e6d3cf", 0.55 * sstep(0.055, 0.0, y + 0.016 * noise(q.P, 40, 3, 112)))
    q.aok, q.aocol = 0.65, (0.52, 0.34, 0.48)


# ---------------------------------------------------------------- fur

def fur(q):
    u, t = q.a("pq").T
    k = np.round(q.a("variant")).astype(int)
    v, lev = k % (G.FURV + 1), k // (G.FURV + 1)
    roll = v == G.FURV
    U = np.where(roll, u * 4, u) + 0.10 * np.sin(t * 2.6 + v * 1.7) * (1 - np.abs(u) * ~roll)
    z = (k * 7.0).astype(f4)
    s1 = noise(np.stack([U * 1.55, t * 0.5, z], 1), 1.0, 1, 120)
    s2 = noise(np.stack([U * 3.6, t * 0.9, z], 1), 1.0, 2, 121)
    s3 = noise(np.stack([U * 8.0, t * 1.6, z], 1), 1.0, 2, 122)
    g = t + 0.17 * s1 + 0.12 * s2
    q.col = ramp(np.where(roll, 0.40 + 0.14 * s2, g), (0, "9a8576"), (0.14, "c3ae98"), (0.32, "e2d2ba"), (0.56, "f2e7d4"), (0.80, "fbf5e9"), (1, "fffefb"))
    q.col = q.col * (1 + 0.050 * s2 + 0.034 * s3)[:, None]
    gap = sstep(0.34, 0.95, -s2 - 0.35 * s3)
    q.col = lay(q.col, "b49d89", 0.42 * gap * (1 - 0.65 * t))
    e = np.where(roll, 0, sstep(0.74, 1.0, np.abs(u) + 0.10 * s3))
    q.col = lay(q.col, "ab9583", 0.46 * e * (1 - 0.60 * t))
    tone = np.array([[1.0, 1.0, 1.0], [0.945, 0.934, 0.955], [0.840, 0.824, 0.880]], f4)
    q.col = q.col * tone[lev]
    q.h = (0.0014 * s1 + 0.0009 * s2 + 0.0004 * s3 - 0.0007 * gap).astype(f4)
    q.ro = 0.90
    q.aok, q.grade = 0.0, False
    q.aofix = np.where(roll, 0.72, np.interp(t, [0, 0.35, 1], [0.60, 0.90, 1.0])) * np.array([1.0, 0.90, 0.78])[lev]


def strands(q, name, tones, k=1.0):
    tb = q.cv.fur[name]
    o = F.nearest_tuft(q.P.astype(np.float64), *(np.ascontiguousarray(tb[a], np.float64) for a in ("P", "Wd", "Nd", "rw", "rn")))
    i, t, x, up, gap = o.T
    a = np.stack([x * 1.0 + i * 11.3, t * 0.45, i * 3.1], 1)
    s1, s2 = noise(a, (2.6, 1.2, 1.0), 2, 131), noise(a, (7.5, 2.4, 1.0), 2, 132)
    r = pick(i.astype(np.int64), i.astype(np.int64) * 0, 0, 5)
    q.col = ramp(0.10 + 0.72 * t + 0.20 * s1 + 0.12 * s2 + 0.14 * (r - 0.5), *tones)
    q.col = lay(q.col, tones[0][1], 0.75 * sstep(0.0075, 0.0, gap))
    q.h = ((0.0022 * s1 + 0.0010 * s2) * k).astype(f4)
    q.ro = 0.56 - 0.08 * s2
    return t, s1, s2


CHESTNUT = ((0, "341710"), (0.28, "5c2d1b"), (0.55, "8a4a28"), (0.80, "b87040"), (1, "e3a566"))


def hair(q):
    nm = q.p.name
    if nm == "hair":
        strands(q, nm, CHESTNUT)
        k, n = q.vol(nm)
        q.relief(n, 0.9)
    else:
        strands(q, nm, ((0, "2c130d"), (0.3, "4c2416"), (0.6, "713a20"), (1, "a4622f")), 0.7)
    q.aok, q.aocol = 0.55, (0.52, 0.36, 0.42)


# ---------------------------------------------------------------- face

def skin(q):
    P, N = q.P, q.N
    x, y, z = P.T
    ax = np.abs(x)
    ang = q.a("pq")[:, 0]
    k, n = q.vol("head")
    q.relief(n, 1.0)
    m1, m2 = noise(P, 16, 3, 141), noise(P, 60, 2, 142)
    q.col = ramp((z - 1.28) / 0.33 + 0.12 * m1, (0, "e2967a"), (0.30, "f4b28f"), (0.70, "fdcaa4"), (1, "f6be99"))
    d = np.sqrt(((ax - 0.121) / 0.062)**2 + ((z - 1.412) / 0.045)**2)          # rosy cheeks
    q.col = lay(q.col, "f36a5b", 0.72 * np.exp(-(d * d) * 0.92) * (1 + 0.12 * m2))
    E = G.EYE * V(1, 1, 1)                                                      # warm rims round the eyes
    de = np.sqrt((ax - E[0])**2 + (y - E[1])**2 + (z - E[2])**2)
    q.col = lay(q.col, "dc8468", 0.34 * np.exp(-((de - 0.069) / 0.012)**2))
    C, R = V(0, -0.2470, 1.4340), 0.057                                         # the nose
    dn = np.sqrt(((P - C)**2).sum(1)) / R
    m = sstep(1.42, 0.92, dn) * sstep(-0.170, -0.205, y)
    nn = unit(P - C)
    c = ramp(0.52 + 0.42 * nn[:, 2] - 0.12 * nn[:, 1] + 0.05 * m1, (0, "c4483f"), (0.35, "e96b57"), (0.70, "f98a6e"), (1, "ffb292"))
    q.col = lay(q.col, c, 0.86 * m)
    s = np.exp(-(((nn[:, 0] + 0.30) / 0.24)**2 + ((nn[:, 2] - 0.52) / 0.20)**2)) * (nn[:, 1] < 0) * m
    q.col = lay(q.col, "ffe6d2", 0.50 * s)
    c = cells((np.stack([ang * 0.19, z], 1) / 0.0165).astype(np.float64), 0.9, 12)
    fr = cover(c[:, 0] * 0.0165 - 0.0020, q.px) * (c[:, 4] < 0.50) * np.exp(-((ax - 0.085) / 0.050)**2 - ((z - 1.436) / 0.020)**2) * (dn > 1.15)
    q.col = lay(q.col, "b4583f", 0.60 * np.clip(fr * 1.4, 0, 1))
    q.col = lay(q.col, "b8674e", 0.20 * sstep(1.595, 1.640, z))                 # shade of the brim, shade of the scarf
    q.col = lay(q.col, "b45a46", 0.45 * sstep(1.345, 1.285, z))
    b = sstep(1.52, 1.72, np.abs(ang) + 0.05 * noise(P, 60, 2, 143))            # under the hair everything is hair
    s1, s2 = noise(np.stack([ang * 0.19, 0 * z, z * 0.12], 1), 110, 2, 144), noise(np.stack([ang * 0.19, 0 * z, z * 0.12], 1), 300, 2, 145)
    q.col = lay(q.col, ramp(0.32 + 0.25 * s1 + 0.12 * s2, *CHESTNUT), b)
    q.h = (0.00020 * m2 + 0.0016 * b * s1).astype(f4)
    q.ro = 0.58 - 0.09 * m * sstep(0.2, 0.7, nn[:, 2]) + 0.04 * m2
    q.aok, q.aocol = 0.36, (0.84, 0.48, 0.42)
    q.aofix = 1 - 0.20 * (1 - q.cv.ao[q.idx])                                   # the face stays readable in the shade of the hat


def skin_lid(q):
    az, r = q.a("pq").T
    up = q.p.info["up"] > 0
    m1 = noise(q.P, 60, 2, 146)
    if up:
        q.col = ramp(r / 5 + 0.05 * m1, (0, "ca745c"), (0.35, "f1ab8c"), (0.7, "f8ba98"), (1, "f4b28f"))
        q.col = lay(q.col, "b0604e", 0.45 * np.exp(-((r - 4.1) / 0.45)**2))
        w = 1.55 + 1.15 * sstep(0.35, 1.02, az)            # the dark line of the lashes, longer at the outer corner
        q.col = lay(q.col, "2a1214", sstep(w + 0.18, w - 0.18, r))
        q.ro = 0.52
    else:
        q.col = ramp(r / 5 + 0.05 * m1, (0, "ba5f4f"), (0.25, "e8987a"), (0.6, "f6b797"), (1, "f4b28f"))
        q.col = lay(q.col, "6e2f2a", 0.80 * sstep(0.95, 0.45, r))
        q.ro = 0.55
    q.aok, q.aocol = 0.30, (0.80, 0.46, 0.42)
    q.aofix = 1 - 0.20 * (1 - q.cv.ao[q.idx])


def eye(q):
    sg = 1.0 if q.p.name.endswith("L") else -1.0
    x, y = q.a("pq").T
    c = rgb("fffaf2") * np.ones((q.n, 1), f4)
    c = lay(c, "f0c4b4", 0.55 * sstep(0.040, 0.064, np.abs(x)))
    c = lay(c, "9a92c2", 0.62 * sstep(0.008, 0.042, y))
    cx, cy, R = -0.0075, 0.0038, 0.0388
    X, Y = x - cx, y - cy
    r, a = np.hypot(X, Y), np.arctan2(X * sg, Y)
    t = r / R
    fib = noise(np.stack([np.cos(a) * 5.5, np.sin(a) * 5.5, r * 26], 1), 1.0, 2, 151)
    i = ramp(0.52 - Y / R * 0.52 + 0.10 * fib, (0, "0d3a66"), (0.35, "1c7fa6"), (0.65, "3fc3d8"), (1, "a9f7ef"))
    i = lay(i, "d6fff4", 0.45 * np.exp(-((t - 0.62) / 0.13)**2) * sstep(0.1, -0.7, Y / R) * (0.7 + 0.5 * fib))
    i = lay(i, "0a2348", 0.92 * sstep(0.80, 0.97, t))
    c = lay(c, "6b6a92", 0.45 * np.exp(-(np.maximum(r - R, 0) / 0.0030)**2))
    c = lay(c, i, cover(r - R, q.px * 1.2))
    c = lay(c, "0a2348", 0.55 * np.exp(-((r - 0.0190) / 0.0036)**2))
    c = lay(c, "070d1f", cover(r - 0.0182, q.px * 1.2))
    c = lay(c, "0c1c3c", 0.45 * sstep(0.014, 0.042, y) * (r < R))
    X = x * sg                                             # both lights come from the same side
    for hx, hy, ha, hb, o in ((-0.0125 + cx * sg, 0.0165, 0.0106, 0.0098, 1.0), (0.0135 + cx * sg, -0.0105, 0.0052, 0.0049, 0.85)):
        d = (np.hypot((X - hx) / ha, (y - hy) / hb) - 1) * min(ha, hb)
        c = lay(c, "ffffff", o * cover(d, q.px * 1.3))
    q.col = c
    q.ro = 0.10
    q.aok, q.grade, q.aofix = 0.0, False, 1.0


# ---------------------------------------------------------------- boots, wood

def boot(q):
    L = q.a("boot")
    x, y, z = L.T
    P, N = q.P, q.N
    k, n = q.vol("bootL")
    q.relief(n, 1.0)
    n1, n2 = hide(q, ("331c11", "6b4327", "a06b3f"), 35)
    q.ro = 0.58 + 0.10 * n2
    toe = y + 0.122 + 0.55 * (z - 0.05)                     # cap over the toes, stiffener round the heel
    heel = 0.040 - y - 0.45 * (z - 0.05)
    for d, w in ((toe, z > 0.02), (heel, (z > 0.02) & (z < 0.17))):
        m = cover(d, q.px) * w
        q.col = lay(q.col, q.col * np.array([1.16, 1.05, 0.92], f4), 0.8 * m)
        q.col = lay(q.col, "1a0d08", 0.62 * np.exp(-(d / 0.0022)**2) * w)
        q.col = lay(q.col, "d29a62", 0.45 * np.exp(-((d + 0.0040) / 0.0020)**2) * w)
        q.h = q.h + (0.0020 * m).astype(f4)
        al = np.hypot(x, 0.6 * (z - 0.02)) * np.sign(x) if w is not None else x
        for o in (-0.0085, -0.0150):
            sew(q, al, d - o, "e3c08c", 0.0115, 0.0074, 0.0016, 0.0009, where=w)
    q.col = lay(q.col, "d9a673", 0.60 * sstep(9, 34, k + 7 * noise(P, 38, 3, 36)))
    q.col = lay(q.col, "24120b", 0.60 * sstep(-5, -34, k))
    sc = sstep(0.55, 0.95, noise(L, (26, 90, 26), 3, 37)) * sstep(-0.05, -0.15, y)
    q.col = lay(q.col, "c08a5a", 0.40 * sc)
    q.ro = q.ro + 0.15 * sc
    s = np.maximum(sstep(0.064, 0.038, z + 0.018 * noise(P, 42, 3, 38)), 0.80 * sstep(0.78, 0.97, N[:, 2] + 0.14 * noise(P, 60, 3, 39)) * sstep(-0.05, -0.10, y))
    q.col = lay(q.col, "e6edff", s)
    q.h = q.h + (0.0022 * s).astype(f4)
    q.ro = q.ro + (0.66 - q.ro) * s
    q.aocol = (0.45, 0.36, 0.48)


def sole(q):
    L = q.a("boot")
    x, y, z = L.T
    n = noise(q.P, 34, 3, 40)
    q.col = ramp(0.45 + 0.30 * n + 5 * (z - 0.02), (0, "1a110f"), (0.5, "3a2a22"), (1, "6b5140"))
    q.col = lay(q.col, "0e0808", 0.7 * np.exp(-((z - 0.0225) / 0.0028)**2))
    q.col = lay(q.col, "a9825e", 0.5 * sstep(0.034, 0.042, z))
    q.h = (0.0007 * n - 0.002 * np.exp(-((z - 0.0225) / 0.003)**2)).astype(f4)
    s = sstep(0.35, 0.75, noise(q.P, 40, 3, 42) + 0.35 * sstep(0.030, 0.042, z))
    q.col = lay(q.col, "dfe8fd", 0.85 * s)
    q.ro = 0.86


def wood(q):
    s = q.a("pq")[:, 0]
    th = q.a("lat")
    P = q.P
    tw = th + s * 2.2 + 0.5 * np.sin(s * 5)
    A = np.stack([np.cos(tw), np.sin(tw), s], 1)
    g1, g2, g3 = noise(A, (1.4, 1.4, 8), 3, 161), noise(A, (4.2, 4.2, 9), 3, 162), noise(A, (10, 10, 16), 2, 163)
    ring = np.zeros(q.n, f4)
    for z0, a, t0 in G_KNOTS if q.p.name == "shaft" else []:
        r = np.hypot((s - z0) / 0.034, wrap(th - t0) * 0.85)
        w = sstep(1.35, 0.35, r)
        ring = ring + w * np.cos(r * 13)
        g2 = g2 * (1 - 0.8 * w) + 0.8 * w * np.cos(r * 13) * 0.6 - 0.9 * sstep(0.36, 0.12, r)
    k = q.curv()
    q.col = ramp(0.48 + 0.34 * g2 + 0.16 * g1 + 0.10 * g3, (0, "231310"), (0.32, "41281c"), (0.62, "6a4630"), (0.84, "93683f"), (1, "c39862"))
    q.col = lay(q.col, "c79c6a", 0.40 * sstep(8, 45, k + 10 * g2))
    q.col = lay(q.col, "1c0f0e", 0.45 * sstep(-6, -50, k))
    q.h = (0.0024 * g2 + 0.0008 * g3).astype(f4)
    q.ro = 0.74 - 0.10 * g2
    drift(q, 0.05, seed=23)
    D = K.CRYSTAL - P                                       # cold light of the crystal on the inside of the crook
    l = np.linalg.norm(D, axis=1)
    m = sstep(0.215, 0.10, l) * sstep(-0.15, 0.75, dot(q.N, D / l[:, None]))
    q.col = lay(q.col, "8fdcff", 0.42 * m * (0.7 + 0.3 * g2))
    dust(q)
    q.aocol = (0.42, 0.34, 0.50)


G_KNOTS = [(0.27, 0.0085, 1.0), (0.58, 0.0100, 3.4), (1.225, 0.0095, 5.0), (1.40, 0.0090, 2.0), (1.63, 0.0105, 4.4), (1.86, 0.0080, 0.6), (2.08, 0.0070, 2.6)]


def crystal(q):
    q.col = rgb("9fe6ff") * np.ones((q.n, 1), f4)
    q.ro, q.aok, q.grade = 0.12, 0.0, False


BRUSH = dict(felt=felt, felt_in=felt_in, snow=snow, ice=ice, brass=brass, cord=cord, horn=horn, leather=leather, coat=coat, coat_in=coat_in, coat_trim=coat_trim, trousers=trousers,
             knit=wool, fringe=fringe, mitten=mitten, cloak=cloak, lining=lining, fur=fur, hair=hair, skin=skin, skin_lid=skin_lid, eye=eye, boot=boot, sole=sole, wood=wood, crystal=crystal)


# ---------------------------------------------------------------- what stands in the way of the light

GROUPS = ["body", "skirt", "armL", "armR", "handL", "handR", "legs", "boots", "head", "hat", "loops", "tails", "cloak", "collar", "staff", "none"]
SEES = dict(body="body skirt armL armR loops collar", skirt="skirt body", armL="armL body collar", armR="armR body collar", handL="handL armL", handR="handR armR", legs="legs skirt boots", boots="boots legs",
            head="head hat loops", hat="hat head", loops="loops head collar", tails="tails loops", cloak="cloak collar", collar="collar loops cloak", staff="staff", none="")


def group(p):
    n = p.name
    if p.obj in ("", "Mage_Crystal"):
        return "none"
    if p.obj == "Mage_Staff":
        return "staff"
    if p.obj == "Mage_Scarf":
        return "loops" if n.startswith("scarf") else "tails"
    if p.obj == "Mage_Cloak":
        return "cloak" if n in ("cloak", "lining") else "collar"
    side = "L" if "L" in n.replace("_", "")[-6:] and not n.endswith("R") else "R"
    for a, g in (("skirt", "skirt"), ("belt_end", "skirt"), ("coat", "body"), ("belt", "body"), ("cord", "body"), ("peg", "body"), ("placket", "body"), ("pouch", "body"), ("icicle", "body"),
                 ("trouser", "legs"), ("seat", "legs"), ("boot", "boots"), ("sole", "boots"), ("strap", "boots"), ("head", "head"), ("eye", "head"), ("lid", "head"), ("hair", "head"), ("brow", "head")):
        if n.startswith(a):
            return g
    if n.startswith("sleeve"):
        return "arm" + n[6]
    if n.startswith("mitten"):
        return "hand" + n[6]
    if n.startswith("cuff"):
        return "hand" + n[4]
    return "hat"


class Shade:
    """All drawn triangles, ready to be hit by rays."""

    def __init__(s, parts):
        Ps, Ts, Gs, s.first, b, t0 = [], [], [], {}, 0, 0
        for p in parts:
            if group(p) == "none":
                continue
            t = p.tris()
            s.first[p.name] = t0
            Ps.append(p.P)
            Ts.append(t + b)
            Gs.append(np.full(len(t), GROUPS.index(group(p))))
            b += len(p.P)
            t0 += len(t)
        s.set = F.rays_setup(np.concatenate(Ps), np.concatenate(Ts), np.concatenate(Gs))
        s.masks = np.array([[g in SEES[r].split() for g in GROUPS] for r in GROUPS])

    def open(s, X, N, tri, of, rays=40, reach=0.17):
        V0, E1, E2, tree, grp = s.set
        return F.occlusion(np.ascontiguousarray(X, np.float64), np.ascontiguousarray(N, np.float64), np.ascontiguousarray(tri, np.int64), V0, E1, E2, tree, grp, s.masks, np.ascontiguousarray(of, np.int64), rays, reach, 0.37)


def shade_fur(parts, sh):
    """Locks that sit deep take the darker sets of the fur patches."""
    r = np.random.default_rng(77)
    for p in parts:
        if p.share != "furatlas":
            continue
        a = p.attr
        if "vid0" not in a:
            a["vid0"] = a["vid"].copy()
        if p.name.endswith("_roll") or "_roll" in p.name:
            a["vid"] = a["vid0"] + G.FURN
            continue
        m = p.info["per"]
        n = p.N if p.N is not None else smooth_normals(p.P, p.tris())
        o = sh.open(p.P + n * 0.002, n, np.full(len(p.P), -1), np.full(len(p.P), GROUPS.index(group(p))), 48, 0.13)[:, 0]
        q = np.quantile(o.reshape(-1, m), 0.55, axis=1) + 0.075 * r.normal(size=len(o) // m)
        lev = np.where(q > 0.60, 0, np.where(q > 0.40, 1, 2))
        a["vid"] = a["vid0"] + np.repeat(lev, m) * G.FURN
        a["open"] = o


# ---------------------------------------------------------------- the atlas

class Canvas:
    def __init__(s, parts, fur=None, side=SIDE, start=520, log=print):
        t = time.time()
        s.parts, s.side = parts, side
        s.fur = fur if fur is not None else G.stored()[1]
        for p in parts:
            if p.mat == "crystal":
                p.density = 0.3
        s.sh = Shade(parts)
        shade_fur(parts, s.sh)
        s.ppm = lay_out(parts, side, 8, start)
        s.own = [p for p in parts if not p.share]
        ST, pid, tid, isl, J, k = [], [], [], [], [], 0
        for i, p in enumerate(s.own):
            T = p.tris()
            st = p.st[T] * side
            ST.append(st.reshape(-1, 2))
            pid.append(np.full(len(T), i))
            tid.append(np.arange(len(T)))
            isl.append(p.isl[T[:, 0]] + k)
            k += p.isl.max() + 1
            E = np.stack([p.P[T[:, 1]] - p.P[T[:, 0]], p.P[T[:, 2]] - p.P[T[:, 0]]], 1)
            D = np.stack([st[:, 1] - st[:, 0], st[:, 2] - st[:, 0]], 1)
            det = D[:, 0, 0] * D[:, 1, 1] - D[:, 0, 1] * D[:, 1, 0]
            det = np.where(np.abs(det) < 1e-6, 1e-6, det)
            I = np.stack([np.stack([D[:, 1, 1], -D[:, 0, 1]], 1), np.stack([-D[:, 1, 0], D[:, 0, 0]], 1)], 1) / det[:, None, None]
            J.append((I @ E).astype(f4))                  # metres per pixel along x and y of the picture
        ST = np.concatenate(ST)
        s.pid, s.tid, s.isl, s.J = np.concatenate(pid), np.concatenate(tid), np.concatenate(isl).astype(np.int32), np.concatenate(J)
        n = len(s.pid)
        A = np.tile(np.array([[0, 0], [1, 0], [0, 1]], f4), (n, 1))
        img, s.tri = F.raster(ST, np.arange(3 * n).reshape(-1, 3), A, np.array([side, side]), np.zeros(n), 3.0)
        flat = s.tri.ravel()
        s.idx = np.flatnonzero(flat >= 0)
        g = flat[s.idx]
        o = np.argsort(s.pid[g], kind="stable")
        s.idx = s.idx[o]
        s.g = g[o]
        s.l = np.clip(img.reshape(-1, 2)[s.idx], -0.6, 1.6)
        del img
        c = np.bincount(s.pid[s.g], minlength=len(s.own))
        s.span = np.concatenate([[0], np.cumsum(c)])
        q = [p for p in parts if p.mat == "snow" and p.obj]
        s.snow = cKDTree(np.concatenate([p.P[p.attr["h"] < 0.5] for p in q])) if q else None
        N = side * side
        s.col, s.h, s.sl = np.zeros((N, 3), f4), np.zeros(N, f4), np.zeros((N, 2), f4)
        s.ro, s.me, s.aof = np.ones(N, f4), np.zeros(N, f4), np.ones(N, f4)
        log(f"atlas {s.ppm:.0f} px/m, {len(s.idx) / N:.0%} filled, {time.time() - t:.1f} s")
        t = time.time()
        s.light()
        log(f"occlusion {time.time() - t:.1f} s")

    def px(s, i):
        a, b = s.span[i], s.span[i + 1]
        l = s.l[a:b]
        q = Px(s, s.own[i], s.idx[a:b], s.tid[s.g[a:b]], l[:, 0], l[:, 1])
        q.g = s.g[a:b]
        return q

    def frame(s, q):
        """Directions of growing x and y of the picture on the surface."""
        J, N = s.J[q.g], q.N
        a, b = J[:, 0], J[:, 1]
        a = unit(a - N * dot(a, N)[:, None])
        b = b - N * dot(b, N)[:, None]
        return a, unit(b)

    def light(s):
        """Soft occlusion at every second pixel, spread over the rest."""
        side = s.side
        s.ao = np.ones(side * side, f4)
        X, N, T, O, I = [], [], [], [], []
        for i, p in enumerate(s.own):
            g = group(p)
            if g == "none":
                continue
            q = s.px(i)
            m = ((q.idx % side) % 2 == 0) & ((q.idx // side) % 2 == 0)
            if m.sum() < 12:
                m[:] = True
            X.append(q.P[m] + q.N[m] * 0.0012)
            N.append(q.N[m])
            T.append(q.t[m] + s.sh.first[p.name])
            O.append(np.full(m.sum(), GROUPS.index(g)))
            I.append(q.idx[m])
        I = np.concatenate(I)
        o = s.sh.open(np.concatenate(X), np.concatenate(N), np.concatenate(T), np.concatenate(O))[:, 0]
        a, w = np.zeros(side * side, f4), np.zeros(side * side, f4)
        a[I], w[I] = o, 1
        a, w = (ndimage.gaussian_filter(v.reshape(side, side), 1.7, truncate=2.4) for v in (a, w))
        s.ao = np.where(w > 1e-4, a / np.maximum(w, 1e-4), 1).ravel().astype(f4)

    def paint(s, only=None, log=None):
        for i, p in enumerate(s.own):
            if only and not any(p.name.startswith(o) for o in only):
                continue
            t = time.time()
            q = s.px(i)
            if not q.n:
                continue
            BRUSH[p.mat](q)
            s.finish(q)
            if log and time.time() - t > 0.7:
                log(f"  {p.name} {q.n} px {time.time() - t:.1f} s")
        return s

    def finish(s, q):
        c = np.clip(q.col, 0, 1.2)
        ao = s.ao[q.idx] if q.aofix is None else np.broadcast_to(np.asarray(q.aofix, f4), (q.n,))
        if q.grade:                                        # lighter and warmer above, darker and cooler below
            z = np.clip(q.P[:, 2] / 2.1, 0, 1)
            up = q.N[:, 2]
            g = 0.875 + 0.185 * z + 0.055 * up
            c = c * g[:, None] * (1 + (z - 0.55)[:, None] * np.array([0.045, 0.010, -0.050], f4))
            t = np.clip(1.06 - ao, 0, 1) * q.aok * 1.35
            c = c * (1 - t[:, None] * (1 - np.array(q.aocol, f4)))
        i = q.idx
        s.col[i] = np.clip(c, 0, 1)
        s.h[i] = q.h
        s.sl[i] = q.sl if q.sl is not None else 0
        s.ro[i], s.me[i], s.aof[i] = np.clip(q.ro, 0.06, 1), q.me, ao

    def images(s):
        """Colour, normal, occlusion/roughness/metal as pictures, first row on top."""
        n = s.side
        H, I = s.h.reshape(n, n), np.full(n * n, -1, np.int32)
        ok = s.tri.ravel() >= 0
        I[ok] = s.isl[s.tri.ravel()[ok]]
        I = I.reshape(n, n)
        sl = []
        for ax in (1, 0):
            a, b = [slice(None)] * 2, [slice(None)] * 2
            a[ax], b[ax] = slice(1, None), slice(None, -1)
            a, b = tuple(a), tuple(b)
            m = (I[a] == I[b]) & (I[a] >= 0)
            d = np.where(m, H[a] - H[b], 0)
            g, c = np.zeros((n, n), f4), np.zeros((n, n), f4)
            g[a] += d
            g[b] += d
            c[a] += m
            c[b] += m
            k = np.ones(n * n, f4)
            k[ok] = np.maximum(np.linalg.norm(s.J[s.tri.ravel()[ok], 1 - ax], axis=1), 2e-4)
            sl.append((g / np.maximum(c, 1)).ravel() / k)
        x, y = np.clip(-sl[0] + s.sl[:, 0], -2.2, 2.2), np.clip(-sl[1] + s.sl[:, 1], -2.2, 2.2)
        z = 1 / np.sqrt(1 + x * x + y * y)
        nrm = np.stack([x * z, y * z, z], 1) * 0.5 + 0.5
        orm = np.stack([s.aof, s.ro, s.me], 1)
        j = ndimage.distance_transform_edt(~ok.reshape(n, n), return_distances=False, return_indices=True)
        j = (j[0] * n + j[1]).ravel()
        out = []
        for a in (s.col, nrm, orm):
            out.append(np.flipud((np.clip(a[j], 0, 1) * 255 + 0.5).astype(np.uint8).reshape(n, n, 3)).copy())
        return out


def uv_of(p):
    """Texture coordinates as glTF counts them, v down."""
    return np.stack([p.st[:, 0], 1 - p.st[:, 1]], 1)


def packed(ims, quality=90):
    from PIL import Image
    tex = {}
    for k, im in zip(("base", "normal", "orm"), ims):
        b = io.BytesIO()
        Image.fromarray(im).save(b, "JPEG", quality=quality, subsampling=0, optimize=True)
        tex[k] = (b.getvalue(), "image/jpeg")
    return tex


def finished(parts):
    ims = Canvas(parts).paint().images()
    return packed(ims), uv_of
