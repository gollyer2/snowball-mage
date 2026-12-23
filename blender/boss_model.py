"""Old Cinderbelly, a walking iron stove as tall as a church (15 m). Every part is a function of the detail switch q:
light for the game, dense for baking onto it.

The face is made of stove: grille teeth (one of brass, one lost), damper eyes, a console bracket for a nose, scroll ironwork
for a moustache, the coil handle of the door for a cigar in the corner of the mouth, an acanthus skirt for a beard."""
import importlib
import sys

sys.path.insert(0, r"D:\snowball-mage\blender") if r"D:\snowball-mage\blender" not in sys.path else None
import boss_lib

importlib.reload(boss_lib)
from boss_lib import *  # noqa

IRON, BRASS, INNER, ENAMEL, SOOT, FIRE, BLUED, SNOW, ASH, COAL, GREEN = range(11)
D2R = math.pi / 180

# ------------------------------------------------------------------ measures (metres)
BELLY = Rev([(1.75, 2.78), (2.55, 3.18), (3.26, 3.95), (3.68, 4.95), (3.80, 5.85), (3.66, 6.75), (3.26, 7.62), (2.74, 8.35), (2.36, 8.90), (2.16, 9.36)], ref=3.80)
REF = 3.80
FACE = 43 * D2R * REF           # half width of the fixed front, arc length
WIN = (0.545 * REF, 3.80, 6.62)  # the front window the mouth is cut in: half width, bottom, top
MOUTH = dict(w=3.30, h=2.24, spring=0.40, corner=0.13, c=(0.0, 4.04))
RIBS = [43, 83, 124]
BELT = 6.50
EYES = {
    "L": dict(a=1.27, b=7.46, r=0.80, spin=8, down=0.10),
    "R": dict(a=-1.25, b=7.40, r=0.68, spin=-14, down=0.12),
}
SHO = A(3.50, 0.10, 8.05)       # left shoulder, elbow, wrist, middle of the fist
ELB = A(5.10, 0.32, 5.50)
WRI = A(5.42, -0.42, 3.28)
FIS = A(5.52, -0.74, 1.86)
HIP = A(1.74, 0.0, 3.02)        # left leg
KNE = A(2.58, -0.50, 1.98)
ANK = A(2.36, 0.10, 0.80)
LID = 10.16


def uneven(P):
    P = warp(P, 0.050, 0.33, 7.7)
    P = warp(P, 0.016, 1.05, 2.2)
    P = dent(P, (-3.3, -1.5, 6.9), 0.95, (0.16, 0.08, 0.0))
    P = dent(P, (2.2, 3.0, 5.0), 1.1, (-0.10, -0.15, 0.0))
    return P


# ------------------------------------------------------------------ small kit
def bent(pts, q, step=0.45, turn=26, hi=420, dims=3, least=4):
    """Points along a curve: on the light mesh one per `step` metres and one per `turn` degrees of bend."""
    d = catmull(pts, 700, dims=dims)
    if q.hi:
        return catmull(pts, hi, dims=dims)
    x = d[:, :dims]
    e = np.diff(x, axis=0)
    l = np.linalg.norm(e, axis=1)
    u = e / np.maximum(l[:, None], 1e-9)
    b = np.degrees(np.arccos(np.clip((u[1:] * u[:-1]).sum(1), -1, 1)))
    m = np.concatenate([[0], np.cumsum(l / step + np.concatenate([[0], b]) / turn)])
    n = max(least, int(round(m[-1])) + 1)
    at = np.interp(np.linspace(0, m[-1], n), m, np.arange(len(d)))
    return np.stack([np.interp(at, np.arange(len(d)), d[:, c]) for c in range(d.shape[1])], 1)


def strap(g, path, w, h, s, q, mat=IRON, n_hi=None, ends=True, groove=True, dens=1.0):
    """Flat iron band laid along path (m, 2) on surface s, w wide, h thick."""
    p = np.asarray(path, float)
    t = unit(np.gradient(p, axis=0))
    side = np.stack([t[:, 1], -t[:, 0]], 1)
    if q.hi:
        c = [(-0.5, -0.4), (-0.5, 0.45), (-0.46, 0.72), (-0.40, 0.92), (-0.34, 1.0), (-0.27, 0.98), (-0.23, 0.80), (-0.18, 0.74), (0.18, 0.74), (0.23, 0.80), (0.27, 0.98), (0.34, 1.0), (0.40, 0.92), (0.46, 0.72), (0.5, 0.45), (0.5, -0.4)] if groove else [(-0.5, -0.4), (-0.5, 0.55), (-0.47, 0.80), (-0.40, 0.95), (-0.3, 1.0), (0.3, 1.0), (0.40, 0.95), (0.47, 0.80), (0.5, 0.55), (0.5, -0.4)]
    else:
        c = [(-0.5, -0.4), (-0.5, 0.60), (-0.37, 1.0), (0.37, 1.0), (0.5, 0.60), (0.5, -0.4)]
    rows = []
    for u, v in c:
        x = p + side * u * w
        rows.append(s(x[:, 0], x[:, 1], np.full(len(p), v * h)))
    P = np.array(rows)
    g.grid(P, mat=mat, dens=dens, flip=True)
    if ends:
        for e in (0, -1):
            r = P[:, e]
            m = r[[0, -1]].mean(0)
            E = np.stack([r, np.repeat(m[None], len(r), 0)])
            g.grid(E, mat=mat, flip=(e != 0), dens=dens)
    return g


def rivets(g, pts, r, s, q, h=0.0, mat=IRON, low=True):
    """Rivet heads. Large ones are real in the game mesh too."""
    for a, b in pts:
        if q.hi:
            g.dome(a, b, r, lambda x, y, z, k=h: s(x, y, z + k), n=18, rings=6, h=0.72, mat=mat, flange=0.18)
        elif low:
            g.dome(a, b, r * 1.08, lambda x, y, z, k=h: s(x, y, z + k), n=6, rings=2, h=0.74, mat=mat, base=-0.10)


def ballgeo(g, c, r, q, axis=None, mat=IRON, lo=(14, 7), cut=None, dens=0.8, band=True):
    """Ball joint: axis is the pole; cut = (from, to) degrees of latitude to keep."""
    a0, a1 = cut or (-90, 90)
    n, m = (q(lo[0], 96), q(lo[1], 60))
    f = np.radians(np.linspace(a0, a1, m))
    pr = np.stack([np.cos(f) * r, np.sin(f) * r], 1)
    pr[:, 0] = np.maximum(pr[:, 0], 0)
    if a0 <= -89.9:
        pr[0, 0] = 0
    if a1 >= 89.9:
        pr[-1, 0] = 0
    if q.hi and band:
        # a turned groove round the middle
        pr[:, 0] -= r * 0.035 * np.exp(-((np.degrees(f) - 0) / 3.0) ** 2)
        pr[:, 0] -= r * 0.02 * np.exp(-((np.degrees(f) - 34) / 2.4) ** 2) + r * 0.02 * np.exp(-((np.degrees(f) + 34) / 2.4) ** 2)
    M = basis(axis if axis is not None else A(0, 0, 1))
    return g.lathe([tuple(x) for x in pr], n, M=M, c=c, mat=[mat] * m, dens=dens, gores=2)


def ringgeo(g, c, axis, prof, q, n=(18, 120), r=0.03, mat=None, dens=1.0, x=None, fn=None):
    """Turned ring or cup round an axis. prof: (radius, height, paint)."""
    pr = [(p[0], p[1], p[2] if len(p) > 2 else IRON) for p in prof]
    return g.lathe(pr, q(*n), M=basis(axis, x), c=c, r=r, seg=q(1, 5), dens=dens, fn=fn)


def rivet_ring(g, c, axis, rad, z, k, r, q, phase=0.0, mat=IRON, out=None, low=True):
    """k rivets on a circle; out: they point sideways (radially) rather than along the axis."""
    M = basis(axis)
    for i in range(k):
        f = (i + phase) / k * TAU
        d = M @ A(math.cos(f), math.sin(f), 0)
        p = np.asarray(c, float) + d * rad + M[:, 2] * z
        fl = Flat(p, basis(d if out else M[:, 2]))
        rivets(g, [(0, 0)], r, fl, q, mat=mat, low=low)


class Skin:
    """The surface of a swept limb as something to draw on: a = arc length round it from its front, b = along it."""

    def __init__(self, path, up, shape=None, ref=None):
        self.p, self.r = path[:, :3], path[:, 3]
        self.T = unit(np.gradient(self.p, axis=0))
        U = np.broadcast_to(np.asarray(up, float), self.p.shape)
        self.N = unit(U - self.T * np.sum(U * self.T, 1, keepdims=True))
        self.B = np.cross(self.T, self.N)
        self.s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(self.p, axis=0), axis=1))])
        self.dr = np.gradient(self.r) / np.maximum(np.gradient(self.s), 1e-9)
        self.shape = shape or (lambda a: (np.cos(a), np.sin(a)))
        self.ref = ref or float(self.r.max())
        self.len = float(self.s[-1])

    def __call__(self, a, b, h=0.0):
        a, b, h = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float), np.asarray(h, float))
        f = a / self.ref
        at = lambda x: np.stack([np.interp(b, self.s, x[:, k]) for k in range(3)], -1)
        r, dr = np.interp(b, self.s, self.r), np.interp(b, self.s, self.dr)
        sx, sy = self.shape(f)
        N, B, T = at(self.N), at(self.B), at(self.T)
        n = unit(np.cos(f)[..., None] * N + np.sin(f)[..., None] * B - dr[..., None] * T)
        return at(self.p) + r[..., None] * (sx[..., None] * N + sy[..., None] * B) + n * h[..., None]


def acanthus(g, s, b0, b1, w, k=4, mat=IRON, fat=1.0):
    """A carved leaf hanging down a limb from b0 to b1, its lobes w long at the top (dense only)."""
    t = np.linspace(0, 1, 70)
    for side in (-1, 1):
        for i in reversed(range(k)):
            u = i / k
            ln = w * (1 - 0.50 * u)
            c = b0 + (b1 - b0) * (0.02 + 0.74 * u)
            p = catmull([(side * 0.02 * ln, c, 0.12), (side * 0.38 * ln, c + 0.08 * ln, 0.25), (side * 0.74 * ln, c + 0.36 * ln, 0.29), (side * 0.90 * ln, c + 0.78 * ln, 0.19), (side * 1.08 * ln, c + 1.02 * ln, 0.035)], 70, dims=2)
            g.surf_tube(p[:, :2], p[:, 2] * ln * fat, s, n=22, flat=0.46, mat=mat)
            g.surf_tube(p[8:-6, :2] + [0, 0.0], 0.030 * ln, lambda a, b, h, z=0.46 * fat * np.interp(t[8:-6], t, p[:, 2]) * ln: s(a, b, h + z), n=10, flat=0.9, mat=mat)
    g.surf_tube(np.stack([0 * t, b0 - 0.05 * w + (b1 - b0 + 0.05 * w) * t], 1), w * fat * (0.20 - 0.14 * t ** 1.4), s, n=26, flat=0.70, mat=mat)


# ------------------------------------------------------------------ the inner drum, its mouth, the glowing throat
def drum(q):
    g = Geo()
    s = BELLY
    A1, z0, z1 = WIN
    ph = A1 / REF
    nf, nb = q(10, 90), q(28, 260)
    f = np.concatenate([np.linspace(-ph, ph, nf + 1), np.linspace(ph, TAU - ph, nb + 1)[1:-1]])
    if q.hi:
        zs = np.concatenate([np.linspace(2.78, z0, 26)[:-1], np.linspace(z0, z1, 121)[:-1], np.linspace(z1, 9.36, 70)])
    else:
        zs = np.array([2.78, 3.10, 3.45, z0, 4.28, 4.80, 5.35, 5.90, 6.28, z1, 7.10, 7.70, 8.30, 8.85, 9.36])
    i0, i1 = int(np.argmin(abs(zs - z0))), int(np.argmin(abs(zs - z1)))
    a = f * REF
    P = s(a[None].repeat(len(zs), 0), zs[:, None].repeat(len(a), 1), 0)
    ok = np.ones((len(zs) - 1, len(a)), bool)
    ok[i0:i1, :nf] = False
    mid = (np.append(a, a[0] + TAU * REF)[:-1] + np.append(a, a[0] + TAU * REF)[1:]) / 2
    front = np.abs((mid / REF + math.pi) % TAU - math.pi) < 44 * D2R
    paint = np.where(front, IRON, INNER)[None].repeat(len(zs), 0)
    side = np.abs((mid / REF + math.pi) % TAU - math.pi) < 124.5 * D2R
    paint[zs > BELT - 0.05] = np.where(side, IRON, INNER)
    paint[zs < 3.3] = INNER
    g.grid(P, closed=True, mat=paint, mask=ok, gores=6)
    edge = [(x, z0) for x in a[:nf + 1]] + [(A1, z) for z in zs[i0 + 1:i1]] + [(x, z1) for x in a[:nf + 1][::-1]] + [(-A1, z) for z in zs[i0 + 1:i1][::-1]]
    edge = np.array(edge)
    c = np.array([0.0, 5.05])
    hole = arch(n=900, **MOUTH)
    ang = np.unwrap(np.arctan2(edge[:, 1] - c[1], edge[:, 0] - c[0]))
    inner = polar_match(hole, c, ang)
    ks = np.linspace(0, 1, q(2, 16))
    R = np.array([inner + (edge - inner) * k for k in ks[::-1]])
    g.grid(s(R[..., 0], R[..., 1], 0), closed=True, mat=IRON, uv=np.concatenate([R, R[:, :1]], 1))
    g.weld(1e-4)
    # bottom of the belly
    n = q(20, 120)
    t = np.linspace(0, TAU, n, endpoint=False)
    rows = [np.repeat(A(0, 0, 2.62)[None], n, 0), np.stack([1.76 * np.sin(t), -1.76 * np.cos(t), np.full(n, 2.79)], 1)]
    g.grid(np.array(rows), closed=True, mat=INNER, dens=0.4)
    if q.hi:
        # forehead: a crest of flames, scrolls to both sides
        for sx in (1, -1):
            for a, b, ta, tb, bow, r, fl in (((1.12, 8.70), (2.02, 9.00), 1.2, 0.9, 0.5, 0.078, False), ((2.15, 7.10), (2.42, 8.30), 0.9, 1.2, 0.5, 0.075, True), ((2.28, 4.25), (2.36, 5.00), 1.1, 0.0, 0.6, 0.068, True)):
                p = scroll(a, b, ta, tb, bow=bow, flip=fl, n=160) * [sx, 1]
                g.surf_tube(p, r * (0.62 + 0.55 * np.sin(np.linspace(0, math.pi, 160)) ** 0.7), s, n=14, flat=0.95, mat=IRON)
        for i, (x, z0, ln, w) in enumerate(((0.92, 8.44, 0.42, 0.120), (0.62, 8.34, 0.66, 0.145), (0.31, 8.26, 0.84, 0.165))):
            for sx in (1, -1):
                t = np.linspace(0, 1, 50)
                p = np.stack([sx * (x * (0.62 + 0.55 * t) + 0.06 * np.sin(t * 4.5 + i)), z0 + ln * t], 1)
                g.surf_tube(p, 0.018 + w * np.sin(math.pi * t ** 0.62) * (1 - 0.3 * t), s, n=22, flat=0.62, mat=IRON)
        t = np.linspace(0, 1, 50)
        g.surf_tube(np.stack([0.05 * np.sin(t * 5), 8.18 + 1.00 * t], 1), 0.02 + 0.20 * np.sin(math.pi * t ** 0.62) * (1 - 0.3 * t), s, n=26, flat=0.75, mat=IRON)
        g.dome(0, 8.36, 0.15, s, n=30, rings=10, h=0.9, mat=BRASS)
    if q.hi:
        for sx in (1, -1):
            for a, b, ta, tb, sh, r, fl in (((57, 6.98), (56, 8.85), 1.2, 1.0, True, 0.085, False), ((72, 8.95), (99, 8.95), 0.9, 0.9, False, 0.060, False)):
                p = scroll((a[0] * D2R * REF, a[1]), (b[0] * D2R * REF, b[1]), ta, tb, bow=0.8, s_shape=sh, flip=fl, n=200) * [sx, 1]
                g.surf_tube(p, r * (0.62 + 0.55 * np.sin(np.linspace(0, math.pi, 200)) ** 0.7), s, n=14, flat=0.95, mat=IRON)
            for z in (7.62, 8.16):
                g.dome(sx * 51.5 * D2R * REF, z, 0.085, s, n=22, rings=8, h=0.85, mat=BRASS)
    return g.edit(uneven)


def throat(q):
    """Walls of the mouth, a grate and a heap of coals; the flames themselves are Boss_Fire."""
    g = Geo()
    s = BELLY
    n = q(26, 200)
    h = arch(n=n, **MOUTH)
    hs = [0.02, -0.40, -0.95]
    g.grid(np.array([s(h[:, 0], h[:, 1], k) for k in hs]), closed=True, mat=INNER, dens=0.6)
    # coals
    nx, ny = q(13, 90), q(5, 40)
    u, v = np.meshgrid(np.linspace(-1.52, 1.52, nx), np.linspace(0, 1, ny))
    N = GNoise(5)
    up = 0.62 * np.sqrt(np.maximum(0, 1 - (u / 1.6) ** 4)) * np.sin(v * math.pi / 2)
    lump = N(np.stack([u * 2.6, v * 2.2, v * 0], -1)) * 0.11 * np.sin(v * math.pi)
    if q.hi:
        lump = lump + 0.05 * np.abs(N(np.stack([u * 7, v * 6, v * 0 + 3], -1))) * np.sin(v * math.pi)
    P = s(u, 4.05 + up + lump, -0.26 - 0.58 * v + 0.35 * lump)
    g.grid(P, mat=COAL, dens=0.8)
    # five iron fingers of the grate, bottom teeth when the door stands open
    for i, x in enumerate((-1.12, -0.58, 0.02, 0.60, 1.10)):
        ln = (0.62, 0.78, 0.66, 0.80, 0.58)[i]
        t = np.linspace(0, 1, q(5, 30))
        lean = (0.05, -0.04, 0.03, 0.06, -0.05)[i]
        p = s(x + lean * t * 2, 4.02 + ln * t, -0.20 - 0.14 * np.sin(t * math.pi * 0.9))
        g.tube(p, 0.135 * (1 - 0.45 * t ** 2), q(6, 24), up=(0, -1, 0), cap=("open", "round"), capseg=q(1, 6), mat=INNER, dens=0.8)
    return g.edit(uneven)


def frame(q):
    """The casting round the mouth with its brass roll."""
    g = Geo()
    s = BELLY
    n = q(34, 320)
    k = dict(spring=0.40, corner=0.13)
    i = arch(n=n, w=3.30, h=2.24, c=(0, 4.04), **k)
    o = arch(n=n, w=3.98, h=2.62, spring=0.40, corner=0.16, c=(0, 3.78))
    c = np.array([0, 5.05])
    o = polar_match(o, c, np.unwrap(np.arctan2(i[:, 1] - c[1], i[:, 0] - c[0])))
    if q.hi:
        pr = [(0.0, -0.02), (0.0, 0.10), (0.05, 0.14), (0.10, 0.10), (0.14, 0.08), (0.16, 0.10), (0.20, 0.15), (0.28, 0.17), (0.72, 0.17), (0.80, 0.16), (0.84, 0.13), (0.88, 0.16), (0.95, 0.15), (0.99, 0.10), (1.0, 0.04), (1.0, -0.06)]
        pr = [tuple(x) for x in round_poly(pr, 0.02, 3)[0]]
    else:
        pr = [(0.0, -0.02), (0.02, 0.13), (0.26, 0.17), (0.90, 0.16), (1.0, 0.08), (1.0, -0.06)]
    g.strip(i, o, pr, s, mat=IRON)
    roll = arch(n=n, w=3.44, h=2.32, c=(0, 3.975), **k)
    if q.hi:
        # a twisted brass cable
        roll = arch(n=900, w=3.44, h=2.32, c=(0, 3.975), **k)
        g.surf_tube(roll, 0.088, s, n=20, sink=-1.15, flat=1.0, ring=True, mat=BRASS)
        l = np.linspace(0, TAU, 900, endpoint=False)
        for ph in range(3):
            z = 46
            w = l * z + ph / 3 * TAU
            q2 = roll + unit(roll - c) * (np.cos(w) * 0.066)[:, None]
            g.tube(s(q2[:, 0], q2[:, 1], 0.101 + 0.066 * np.sin(w)), 0.046, 8, up=None, ring=True, mat=BRASS)
    else:
        g.surf_tube(roll, 0.108, s, n=6, sink=-0.95, flat=1.0, ring=True, mat=BRASS)
    m = i + (o - i) * 0.58
    m = resample(np.concatenate([m, m[:1]]), 23, 2)[:-1]
    rivets(g, [x for x in m if x[1] > 4.1], 0.072, s, q, h=0.165)
    return g.edit(uneven)


# ------------------------------------------------------------------ the door: frame, grille teeth, hinges, the coil handle
DOORF = 0.165          # height of the door's face over the belly


def bite(x):
    """Where upper and lower teeth meet."""
    return 5.16 + 0.055 * np.sin(np.asarray(x) * 2.6 + 0.5) - 0.03 * np.asarray(x)


def tooth(g, q, mapf, x, y0, y1, w, tilt, h0, h1, mat, seed=0, w1=1.0, point=0.0):
    """A chunky tooth from its root at height y0 to its tip at y1, middle at x."""
    n = q(8, 56)
    d = 1 if y1 > y0 else -1
    ln = abs(y1 - y0)
    if q.hi:
        a = np.linspace(0, TAU, n, endpoint=False) + math.pi / n
        e = 0.45
        sx = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e
        sy = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e
        rr = min(0.30, 0.13 / ln)
        k = np.linspace(0.0, math.pi / 2, 12)
        ts = np.concatenate([np.linspace(0, 1 - rr, 30)[:-1], 1 - rr + rr * np.sin(k)])
        sc = np.concatenate([np.ones(29), np.cos(k) ** 0.5])
    else:
        sx = np.array([1, 0.70, -0.70, -1, -1, -0.70, 0.70, 1])
        sy = np.array([0.55, 1, 1, 0.55, -0.6, -1, -1, -0.6])
        rr = min(0.30, 0.13 / ln)
        ts = np.array([0, 1 - rr, 1 - rr * 0.25, 1.0])
        sc = np.array([1.0, 1.0, 0.78, 0.0])
    c, s_ = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
    hm, hh = (h0 + h1) / 2, (h1 - h0) / 2
    rows = []
    for t, k in zip(ts, sc):
        wd = w / 2 * lerp(1.0, w1, t) * (1 + 0.05 * math.sin(t * 5 + seed)) * k
        bulge = 1 + 0.10 * math.sin(math.pi * min(t, 1))
        u = sx * wd
        v = d * t * ln + d * point * (1 - np.abs(sx)) * t
        h = hm + sy * hh * bulge * (k if k < 0.95 else 1)
        rows.append(mapf(x + u * c - v * s_, y0 + u * s_ + v * c, h))
    g.grid(np.array(rows), closed=True, mat=mat, flip=d > 0)


def door(q):
    g = Geo()
    s = BELLY
    n = q(30, 280)
    o = arch(n=n, w=3.22, h=2.18, spring=0.40, corner=0.13, c=(0, 4.075))
    i = arch(n=n, w=2.56, h=1.60, spring=0.40, corner=0.16, c=(0, 4.36))
    c = np.array([0, 5.05])
    i = polar_match(i, c, np.unwrap(np.arctan2(o[:, 1] - c[1], o[:, 0] - c[0])))
    f = DOORF
    if q.hi:
        pr = [(0.0, -0.06), (0.0, f - 0.05), (0.06, f), (0.16, f + 0.01), (0.20, f - 0.02), (0.25, f - 0.025), (0.75, f - 0.025), (0.80, f - 0.02), (0.84, f + 0.01), (0.94, f), (1.0, f - 0.05), (1.0, -0.06)]
        pr = [tuple(x) for x in round_poly(pr, 0.015, 3)[0]]
    else:
        pr = [(0.0, -0.06), (0.03, f - 0.02), (0.18, f + 0.005), (0.85, f + 0.005), (0.98, f - 0.02), (1.0, -0.06)]
    g.strip(i, o, pr, s, mat=BLUED, ring=True)
    m = i + (o - i) * 0.5
    m = resample(np.concatenate([m, m[:1]]), 19, 2)[:-1]
    rivets(g, m, 0.062, s, q, h=f - 0.02)
    # upper teeth hang from the arch, lower ones stand on the sill; lower number 4 is long gone
    top = lambda x: 4.36 + 1.60 * 0.40 + 1.60 * 0.60 * math.sqrt(max(0.0, 1 - (x / 1.28) ** 2))
    up = [(-1.02, 0.40, 3, ENAMEL), (-0.54, 0.44, -2, ENAMEL), (-0.03, 0.46, 1, ENAMEL), (0.49, 0.45, 3, BRASS), (1.00, 0.42, -4, ENAMEL)]
    for k, (x, w, tilt, mat) in enumerate(up):
        y0 = top(abs(x) + 0.12) + 0.16
        y1 = float(bite(x)) + 0.065 + (0.05, -0.02, 0.0, -0.05, 0.04)[k]
        tooth(g, q, s, x, y0, y1, w, tilt, -0.01, f + (0.05, 0.075, 0.085, 0.09, 0.05)[k], mat, k, w1=0.93)
    dn = [(-1.06, 0.41, -4), (-0.63, 0.40, 2), (-0.19, 0.42, -2), (0.68, 0.43, 3), (1.10, 0.38, -5)]
    for k, (x, w, tilt) in enumerate(dn):
        y1 = float(bite(x)) - 0.065 + (0.02, -0.04, 0.03, 0.02, -0.06)[k]
        tooth(g, q, s, x, 4.30, y1, w, tilt, -0.01, f + (0.05, 0.07, 0.08, 0.07, 0.05)[k], ENAMEL, k + 9, w1=0.92)
    # the stump of the lost one
    tooth(g, q, s, 0.245, 4.30, 4.56, 0.36, 4, -0.01, f + 0.03, ENAMEL, 5, w1=0.9)
    # strap hinges on his left
    for z in (4.62, 5.52):
        e = 1.66
        k = q(5, 40)
        t = np.linspace(0, 1, k)
        p = np.stack([e - 0.36 * t, np.full(k, z)], 1)
        w = np.interp(t, [0, 0.35, 0.65, 0.88, 1], [0.17, 0.12, 0.17, 0.12, 0.03])
        g.tube(s(p[:, 0], p[:, 1], np.full(k, f + 0.025)), np.stack([np.full(k, 0.055), w], 1), q(6, 30), up=s.normal(p[:, 0], p[:, 1]), cap="round", capseg=q(1, 6), mat=IRON)
        rivets(g, [(e - 0.13, z), (e - 0.25, z)], 0.045, s, q, h=f + 0.065, mat=BRASS, low=False)
        b = s(np.full(2, 1.70), np.array([z - 0.24, z + 0.24]), np.full(2, 0.26))
        g.tube(resample(b, q(2, 20), 3), 0.125, q(8, 40), cap="flat", mat=IRON)
        for zz in (-0.27, 0.27):
            g.lathe([(0.0, -0.09), (0.08, -0.06), (0.10, 0.0), (0.08, 0.06), (0.0, 0.09)], q(6, 28), c=s(np.array(1.70), np.array(z + zz * 1.18), np.array(0.26)), mat=[BRASS] * 5)
    # coil handle at the other corner: his cigar
    b0 = s(np.array(-1.50), np.array(4.80), np.array(f))
    d = unit(A(-0.74, -0.66, -0.06))
    ln = 1.55
    t = np.linspace(0, 1, q(12, 260))
    p = b0 + d * (t * ln)[:, None] + A(0, 0, 1) * (-0.13 * np.sin(t * math.pi * 0.8) + 0.16 * t ** 2)[:, None]
    r = 0.080 + 0.105 * sstep(0.20, 0.27, t) * (1 - sstep(0.93, 0.98, t)) + 0.05 * (1 - sstep(0.0, 0.10, t))
    if q.hi:
        r = r + 0.022 * np.sin(t * TAU * 15) * sstep(0.26, 0.30, t) * (1 - sstep(0.90, 0.94, t))
    g.tube(p, r, q(7, 36), cap="round", capseg=q(1, 8), mat=[IRON if x < 0.23 else (BRASS if x < 0.90 else COAL) for x in t])
    return g.edit(uneven)


# ------------------------------------------------------------------ eyes, brows, nose, moustache
def eye_frame(k):
    e = EYES[k]
    p = BELLY(e["a"], e["b"], 0.0)
    n = BELLY.normal(np.array(e["a"]), np.array(e["b"]))
    d = unit(0.35 * n + 0.75 * A(0, -1, 0) + A(0, 0, -e["down"] - 0.16))
    return p + d * 0.42, basis(d, (1, 0, 0)), e


def eyes(q):
    g = Geo()
    for k in ("L", "R"):
        c, M, e = eye_frame(k)
        r = e["r"]
        n = q(32, 200)
        pr = [(1.10, -1.60, IRON), (1.04, -0.36, IRON), (0.95, -0.24, IRON), (0.92, -0.02, IRON), (1.03, 0.02, BRASS), (1.09, 0.14, BRASS), (1.03, 0.28, BRASS), (0.90, 0.31, BRASS), (0.82, 0.22, BRASS), (0.80, 0.08, SOOT), (0.79, -0.10, SOOT)]
        g.lathe([(a * r, h * r, m) for a, h, m in pr], n, M=M, c=c, r=[0, 0.05, 0.04, 0.04, 0.03, 0.05, 0.05, 0.04, 0.02, 0.0, 0], seg=q(1, 5))
        if q.hi:
            t = np.linspace(0, TAU, 700, endpoint=False)
            f = Flat(c, M)
            for ph in (0, 0.5):
                w = t * 30 + ph * TAU
                rr = r * (1.06 + 0.045 * np.cos(w))
                g.tube(f(rr * np.cos(t), rr * np.sin(t), r * (0.15 + 0.045 * np.sin(w))), 0.042 * r, 8, ring=True, mat=BRASS)
        rivet_ring(g, c, M[:, 2], 0.98 * r, -0.30 * r, 10, 0.052, q, phase=0.3, out=True, low=False)
        f = Flat(c, M)
        kn = 6
        z = 0.02 * r
        if q.hi:
            t = np.linspace(0, TAU, 200, endpoint=False)
            for a, b in ((0.655, 0.84), (0.0, 0.415)):
                rows = [(a, 0.0), (a, 1.0), (b, 1.0), (b, 0.0)] if a else [(0.0, 1.0), (b, 1.0), (b, 0.0)]
                pp, _ = round_poly([(x * r, y * 0.10 * r) for x, y in rows], 0.03 * r, 4)
                g.grid(np.array([f(x * np.cos(t), x * np.sin(t), z - 0.07 * r + y) for x, y in pp][::-1]), closed=True, mat=BLUED if a else IRON)
            for j in range(kn):
                w = math.radians(e["spin"] + j * 360 / kn)
                t = np.linspace(0.34, 0.74, 16)
                g.tube(np.array([f(x * r * math.cos(w), x * r * math.sin(w), z) for x in t]), np.stack([np.full(16, 0.055 * r), 0.058 * r + 0.125 * r * t], 1), 16, up=M[:, 2], mat=BLUED)
        else:
            t = np.array([math.radians(e["spin"]) + j * TAU / kn + dd for j in range(kn) for dd in (-0.19, 0.19, 0.41, 0.64)])
            rr = [0.0, 0.405, 0.655, 0.84]
            P = np.array([f(x * r * np.cos(t), x * r * np.sin(t), np.full(len(t), z + 0.02 * r)) for x in rr])
            uv = np.array([np.stack([x * r * np.cos(t), x * r * np.sin(t)], 1) for x in rr])
            mask = np.ones((3, len(t)), bool)
            for j in range(kn):
                mask[1, j * 4 + 1: j * 4 + 4] = False
            g.grid(P[::-1], closed=True, mat=BLUED, uv=np.concatenate([uv, uv[:, :1]], 1)[::-1], mask=mask[::-1])
            # walls of the slots
            for j in range(kn):
                b0, b1 = math.radians(e["spin"]) + j * TAU / kn + 0.19, math.radians(e["spin"]) + (j + 1) * TAU / kn - 0.19
                lp = [(0.405, b0), (0.655, b0), (0.655, (b0 + b1) / 2), (0.655, b1), (0.405, b1), (0.405, (b0 + b1) / 2)]
                x = np.array([(a * r * math.cos(b), a * r * math.sin(b)) for a, b in lp])
                g.grid(np.array([f(x[:, 0], x[:, 1], np.full(6, z + 0.02 * r)), f(x[:, 0], x[:, 1], np.full(6, z - 0.10 * r))]), closed=True, mat=INNER, flip=False, dens=0.5)
        pr = [(0.33, -0.02, SOOT), (0.33, 0.11, SOOT), (0.26, 0.22, SOOT), (0.0, 0.27, SOOT)]
        g.lathe([(a * r, h * r, m) for a, h, m in pr], q(14, 90), M=M, c=c, r=[0, 0.05, 0.05, 0], seg=q(1, 6))
    return g.edit(uneven)


BROW = {  # along the brow from the nose outwards: x, y over the eye's middle, height off the eye plane (in eye radii), half thickness
    "L": [(-1.10, 0.30, 0.62, 0.26), (-0.72, 0.44, 0.74, 0.40), (-0.10, 0.80, 0.74, 0.44), (0.62, 1.10, 0.58, 0.37), (1.22, 1.24, 0.28, 0.25), (1.62, 1.50, 0.02, 0.15), (1.60, 1.80, -0.06, 0.09)],
    "R": [(1.22, 0.36, 0.66, 0.29), (0.80, 0.55, 0.80, 0.43), (0.10, 0.98, 0.82, 0.47), (-0.66, 1.33, 0.64, 0.40), (-1.32, 1.42, 0.30, 0.27), (-1.74, 1.66, 0.02, 0.16), (-1.72, 1.98, -0.06, 0.10)],
}


def brow(k):
    def fn(q):
        g = Geo()
        c, M, e = eye_frame(k)
        f = Flat(c, M)
        p = bent(BROW[k], q, 0.30, 24, hi=150, dims=2)
        r = e["r"]
        P = f(p[:, 0] * r, p[:, 1] * r, p[:, 2] * r)
        n = q(11, 90)

        def shape(a):
            # heavy ledge: flat underneath, round on top; strands like cast hair on the dense one
            x, y = np.cos(a), np.sin(a)
            w = 1.0 + (0.065 * np.cos(9 * a) if q.hi else 0)
            return x * w, y * w * 0.92

        g.tube(P, np.stack([p[:, 3] * r * 0.98, p[:, 3] * r * 1.0], 1), n, up=M[:, 2] * 0.8 + A(0, 0, 0.6), shape=shape, capseg=q(2, 10), caplen=0.9, mat=ASH)
        return g.edit(uneven)
    return fn


def nose(q):
    """A console bracket: a fluted bridge that rolls up into a volute; the ends of the roll are the nostrils."""
    g = Geo()
    # y off the belly, z, half width, half thickness
    k = [(-2.72, 8.20, 0.40, 0.12), (-3.22, 7.92, 0.34, 0.20), (-3.62, 7.55, 0.27, 0.24), (-3.95, 7.18, 0.32, 0.27), (-4.28, 6.90, 0.44, 0.27), (-4.50, 6.66, 0.52, 0.24)]
    p = catmull([(a, b, c, d) for a, b, c, d in k], q(9, 120), dims=2)
    path = np.stack([np.zeros(len(p)), p[:, 0], p[:, 1]], 1)

    def shape(a):
        x, y = np.cos(a), np.sin(a)
        e = 0.62
        x, y = np.sign(x) * np.abs(x) ** e, np.sign(y) * np.abs(y) ** e
        if q.hi:
            top = np.clip(x, 0, 1)
            x = x + 0.17 * top * np.cos(y * 3 * math.pi) * (np.abs(y) < 0.98)
        return x, y

    g.tube(path, np.stack([p[:, 3], p[:, 2]], 1), q(12, 96), up=(0, -1, 0.55), shape=shape, cap="open", mat=IRON)
    # the roll
    R = 0.47
    c = A(0, -4.22, 6.60)
    pr = [(0.0, -0.86), (0.11, -0.86), (0.16, -0.80), (0.17, -0.73), (0.28, -0.75), (R * 0.80, -0.72), (R * 0.90, -0.62), (R * 0.84, -0.50), (R * 1.06, -0.34), (R * 1.24, 0.0), (R * 1.06, 0.34), (R * 0.84, 0.50), (R * 0.90, 0.62), (R * 0.80, 0.72), (0.28, 0.75), (0.17, 0.73), (0.16, 0.80), (0.11, 0.86), (0.0, 0.86)]
    if not q.hi:
        pr = [(0.0, -0.86), (0.15, -0.79), (R * 0.80, -0.73), (R * 0.90, -0.61), (R * 0.84, -0.50), (R * 1.08, -0.32), (R * 1.24, 0.0), (R * 1.08, 0.32), (R * 0.84, 0.50), (R * 0.90, 0.61), (R * 0.80, 0.73), (0.15, 0.79), (0.0, 0.86)]
    g.lathe(pr, q(20, 160), M=basis(A(1, 0, 0), (0, -1, 0)), c=c, r=0.03 if q.hi else 0, seg=5, mat=None)
    if q.hi:
        for sx in (-1, 1):
            t = np.linspace(0, 1, 160)
            w = t * TAU * 1.9
            rr = 0.14 + 0.235 * t
            P = np.stack([np.full(160, sx * 0.742), c[1] - rr * np.cos(w + 0.6), c[2] + rr * np.sin(w + 0.6)], 1)
            g.tube(P, np.stack([np.full(160, 0.055), 0.030 + 0.024 * t], 1), 12, up=(1, 0, 0), mat=IRON)
        for x in (-0.50, 0.50):
            t = np.linspace(0, TAU, 160, endpoint=False)
            g.tube(np.stack([np.full(160, x), c[1] + (R * 0.86) * np.cos(t), c[2] + R * 0.86 * np.sin(t)], 1), 0.030, 10, ring=True, mat=IRON)
        # leaf down the bridge
        for i in range(5):
            z = 7.95 - i * 0.24
            y = np.interp(z, p[::-1, 1], p[::-1, 0])
            for sx in (-1, 1):
                t = np.linspace(0, 1, 24)
                th = np.interp(z, p[::-1, 1], p[::-1, 3])
                P = np.stack([sx * (0.03 + 0.23 * t), y - th * 1.05 + 0.05 * t ** 2, z + 0.16 * t - 0.02], 1)
                g.tube(P, 0.012 + 0.036 * np.sin(math.pi * t ** 0.8), 10, mat=IRON)
    return g.edit(uneven)


def volute(c, r, start, turns, h, thick, n=18, tight=0.27):
    """Points of a spiral winding inwards round c (surface a, height), ending in a ball. thick: tube radius at its
    beginning, thinnest and at the ball."""
    u = np.linspace(0, 1, n)
    w = (start + 360 * turns * u) * D2R
    rr = r * (1 - (1 - tight) * u ** 0.85)
    th = np.interp(u, [0, 0.45, 0.80, 0.90, 1.0], [thick[0], lerp(thick[0], thick[1], 0.7), thick[1], lerp(thick[1], thick[2], 0.6), thick[2]])
    return [(c[0] + a * math.cos(x), c[1] + a * math.sin(x), h + 0.05 * k, t) for a, x, k, t in zip(rr, w, u, th)]


TACHE = [  # surface a, height, off the surface, radius
    [(0.06, 6.52, 0.52, 0.17), (0.55, 6.70, 0.50, 0.25), (1.15, 6.66, 0.42, 0.30), (1.72, 6.36, 0.39, 0.285), (2.20, 6.05, 0.40, 0.235)] + volute((2.76, 6.46), 0.50, -112, 1.42, 0.46, (0.185, 0.098, 0.165)),
    [(0.10, 6.40, 0.42, 0.13), (0.62, 6.46, 0.40, 0.17), (1.18, 6.26, 0.34, 0.195), (1.64, 5.80, 0.33, 0.175), (1.95, 5.38, 0.34, 0.145)] + volute((2.40, 5.44), 0.335, -128, 1.30, 0.38, (0.122, 0.074, 0.118)),
]


def tache(q):
    """Left half of the moustache."""
    g = Geo()
    for j, k in enumerate(TACHE):
        p = bent(k, q, 0.36, 16, dims=2)
        P = BELLY(p[:, 0], p[:, 1], p[:, 2])
        up = BELLY.normal(p[:, 0], p[:, 1])

        def shape(a):
            w = 1 + (0.07 * np.cos(5 * a) if q.hi else 0)
            return np.cos(a) * w, np.sin(a) * w

        t = np.linspace(0, 1, len(p))
        g.tube(P, np.stack([p[:, 3] * 0.95, p[:, 3]], 1), q(12 if j == 0 else 10, 70), up=up, shape=shape, twist=260 * t if q.hi else None, cap="round", capseg=q(3, 8), mat=[BRASS] * len(p))
    return g.edit(uneven)


# ------------------------------------------------------------------ forehead, cheeks: ironwork on the fixed front
def facework(q):
    g = Geo()
    s = BELLY
    # hearth shelf under the mouth: his jutting lower lip and chin
    n = q(19, 220)
    f = np.linspace(-1, 1, n) * 39 * D2R
    e = np.cos(np.linspace(-1, 1, n) * math.pi / 2) ** 0.55
    out = 0.92 * e
    pr = [(-0.10, 4.00), (0.86, 3.95), (0.97, 3.90), (1.0, 3.76), (0.93, 3.62), (0.80, 3.56), (0.84, 3.44), (0.74, 3.28), (0.42, 3.10), (-0.05, 2.98)]
    if q.hi:
        pr = [tuple(x) for x in round_poly([(-0.10, 4.00), (0.78, 3.955), (0.82, 3.985), (0.95, 3.975), (1.0, 3.90), (1.0, 3.76), (0.94, 3.66), (0.84, 3.62), (0.81, 3.56), (0.86, 3.47), (0.80, 3.33), (0.68, 3.22), (0.42, 3.10), (-0.05, 2.98)], 0.035, 4)[0]]
    rows = []
    for u, z in pr:
        base = s.rad(np.full(n, max(z, 3.0)))
        ref_ = s.rad(np.full(n, 3.9))
        r = lerp(base + 0.03, ref_ + 0.04 + out + 0.02, np.clip(u, -0.1, 1.2))
        zz = 3.98 + (z - 3.98) * (0.45 + 0.55 * e)
        rows.append(np.stack([r * np.sin(f), -r * np.cos(f), zz], 1))
    g.grid(np.array(rows), mat=IRON, flip=True)
    if q.hi:
        # egg and dart along the lip
        for x in np.linspace(-0.86, 0.86, 17):
            ee = math.cos(x * math.pi / 2) ** 0.55
            r = float(s.rad(3.9)) + 0.06 + 0.92 * ee
            ff = x * 39 * D2R
            zz = 3.98 + (3.83 - 3.98) * (0.45 + 0.55 * ee)
            g.dome(0, 0, 0.088, Flat(A(r * math.sin(ff), -r * math.cos(ff), zz), basis(A(math.sin(ff), -math.cos(ff), 0))), n=18, rings=6, h=0.45, mat=IRON)
    # beard: overlapping acanthus leaves, the middle one longest
    for i, (d, ln, w, lift) in enumerate(((-27, 0.60, 0.62, 0.0), (27, 0.60, 0.62, 0.0), (-14, 0.86, 0.74, 0.08), (14, 0.86, 0.74, 0.08), (0, 1.10, 0.84, 0.17))):
        a0 = d * D2R
        m, k = q(8, 80), q(7, 81)
        t = np.linspace(0, 1, m)[:, None]
        u = np.linspace(-1, 1, k)[None]
        wd = w * 0.5 * np.interp(t, [0, 0.25, 0.55, 0.8, 0.95, 1.0], [0.78, 1.0, 0.86, 0.52, 0.24, 0.08])
        if q.hi:
            wd = wd * (1 + 0.13 * np.abs(np.sin(t * math.pi * 4)) ** 0.6 * np.abs(u) ** 2)
        x = u * wd
        ee = math.cos(d / 39 * math.pi / 2) ** 0.55
        r0 = float(s.rad(3.9)) + 0.92 * ee - 0.10 + lift
        # hangs from the chin, follows it inwards, the tip flicks out
        z = 3.60 - ln * t + 0.10 * t ** 4
        r = r0 - 0.34 * np.sin(t * math.pi * 0.62) + 0.62 * t ** 3.2
        fold = 0.13 * (1 - np.abs(u) ** 1.3)
        if q.hi:
            fold = fold + 0.045 * np.cos(u * math.pi * 3) * (1 - 0.5 * np.abs(u)) * (1 - t ** 3)
        rr = r + fold - 0.05
        F = a0 + x / 3.7
        P = np.stack([rr * np.sin(F), -rr * np.cos(F), np.broadcast_to(z, F.shape)], -1)
        g.grid(P[::-1], mat=IRON)
        N_ = np.stack([np.sin(F), -np.cos(F), 0 * F], -1)
        Pb = P - N_ * 0.12
        E = np.concatenate([P[:, 0], P[-1, 1:], P[::-1, -1][1:]])
        Eb = np.concatenate([Pb[:, 0], Pb[-1, 1:], Pb[::-1, -1][1:]])
        g.grid(np.stack([E, Eb]), mat=IRON, dens=0.5, flip=True)
        g.grid(Pb, mat=IRON, dens=0.35)
    # side straps where the front ends, belt round the back
    for sx in (1, -1):
        zz = np.linspace(3.32, 9.26, q(11, 160))
        strap(g, np.stack([np.full_like(zz, sx * FACE), zz], 1), 0.40, 0.25, s, q)
        rivets(g, [(sx * FACE, z) for z in np.linspace(3.75, 8.95, 10)], 0.092, s, q, h=0.185)
    return g.edit(uneven)


def back(q):
    """Ribs and belt behind, the round vent between the lower plates, tools on hooks."""
    g = Geo()
    s = BELLY
    for d in (83, 124, 180, -124, -83):
        a = d * D2R * REF
        z1 = 9.26 if abs(d) != 83 else 6.60
        zz = np.linspace(3.32, z1, q(11 if z1 > 7 else 7, 160))
        if d == 180:
            for lo, hi_ in ((3.32, 4.30), (6.20, 9.26)):
                z = np.linspace(lo, hi_, q(3 if hi_ < 5 else 7, 80))
                strap(g, np.stack([np.full_like(z, a), z], 1), 0.40, 0.25, s, q)
            zs_ = [3.8, 6.9, 7.45, 8.0, 8.55]
        else:
            strap(g, np.stack([np.full_like(zz, a), zz], 1), 0.36, 0.23, s, q)
            zs_ = np.linspace(3.8, z1 - 0.35, 9 if z1 > 7 else 5)
        rivets(g, [(a, z) for z in zs_], 0.086, s, q, h=0.17)
    a = np.linspace(43 * D2R * REF, (360 - 43) * D2R * REF, q(28, 420))
    for lo, hi_ in ((43, 317),):
        a = np.linspace(lo * D2R * REF, hi_ * D2R * REF, q(28, 420))
        strap(g, np.stack([a, np.full_like(a, BELT)], 1), 0.42, 0.27, s, q, ends=False)
    rivets(g, [(d * D2R * REF, BELT) for d in (53, 63, 73, 93, 103.5, 114, 135, 146, 157, 168, 192, 203, 214, 225, 246, 256.5, 267, 287, 297, 307)], 0.075, s, q, h=0.20, low=False)
    # vent
    a0, b0 = math.pi * REF, 5.22
    n = q(20, 200)
    t = np.linspace(0, TAU, n, endpoint=False)
    prof = [(1.02, -0.02), (1.02, 0.20), (0.96, 0.30), (0.80, 0.33), (0.72, 0.26), (0.70, 0.18), (0.0, 0.20)]
    if q.hi:
        pp, _ = round_poly(prof, 0.05, 5)
        prof = [tuple(x) for x in pp]
    rows = [s(a0 + r * np.cos(t), b0 + r * np.sin(t), np.full(n, h)) for r, h in prof[:-1]] + [np.repeat(s(np.array([a0]), np.array([b0]), prof[-1][1]), n, 0)]
    uv = [np.stack([r * np.cos(t), r * np.sin(t)], 1) for r, h in prof[:-1]] + [np.zeros((n, 2))]
    uv = np.array(uv)
    uv[0] *= 1.20
    pm = [IRON] * len(prof)
    if not q.hi:
        pm = [IRON, IRON, BRASS, BRASS, IRON, IRON, IRON]
    else:
        pm = [BRASS if 0.72 < r < 0.97 and h > 0.24 else IRON for r, h in prof]
    g.grid(np.array(rows), closed=True, mat=pm, uv=np.concatenate([uv, uv[:, :1]], 1))
    if q.hi:
        for k in (-2, -1, 0, 1, 2):
            hh = 0.52 * math.sqrt(1 - (k / 2.75) ** 2)
            p = np.stack([np.full(30, a0 + k * 0.255), np.linspace(b0 - hh, b0 + hh, 30)], 1)
            g.surf_tube(p, 0.072, lambda x, y, h: s(x, y, h + 0.165), n=14, flat=0.55, mat=FIRE)
            for sd in (-1, 1):
                g.surf_tube(p + [sd * 0.10, 0], 0.030, lambda x, y, h: s(x, y, h + 0.20), n=10, flat=0.9, mat=IRON)
    rivets(g, [(a0 + 0.985 * math.cos(x), b0 + 0.985 * math.sin(x)) for x in np.arange(10) / 10 * TAU + 0.2], 0.055, s, q, h=0.215, low=False)
    # shoulder sockets
    for sx in (1, -1):
        c = SHO * [sx, 1, 1]
        ax = unit(A(sx, 0.02, 0.16))
        ringgeo(g, c, ax, [(1.62, -1.65), (1.60, -0.95), (1.46, -0.62), (1.42, -0.42), (1.30, -0.32), (1.16, -0.30), (1.06, -0.36), (1.00, -0.60, SOOT)], q, n=(20, 160), r=0.06)
        rivet_ring(g, c, ax, 1.50, -0.74, 9, 0.085, q, phase=0.25, out=True)
    return g.edit(uneven)


# ------------------------------------------------------------------ top plate, lid, chimney
def crown(q):
    """Collar and top plate with a row of cast finials; the hole under the lid glows."""
    g = Geo()
    pr = [(2.10, 9.22), (2.36, 9.28), (2.50, 9.42), (2.40, 9.57), (2.30, 9.62), (2.44, 9.72), (2.92, 9.84), (3.10, 9.93), (3.12, 10.06), (3.00, 10.15), (2.12, 10.17), (2.06, 10.10), (1.90, 10.02), (0.0, 9.96)]
    if q.hi:
        pr = [tuple(x) for x in round_poly(pr, [0, 0.08, 0.10, 0.08, 0.05, 0.10, 0.08, 0.07, 0.06, 0.06, 0.04, 0.05, 0.05, 0], 6)[0]]
    m = [INNER if (r < 2.0) else IRON for r, z in pr]

    def fn(P, a, _):
        w = sstep(2.5, 3.1, np.hypot(P[..., 0], P[..., 1]))
        P = P.copy()
        P[..., 2] += w * (0.035 * np.sin(3 * a + 1.2) + 0.03 * np.sin(2 * a))
        return P

    g.lathe(pr, q(40, 360), mat=m, fn=fn, a0=-90)
    rivet_ring(g, (0, 0, 0), A(0, 0, 1), 2.40, 9.42, 24, 0.0, q) if False else None
    if q.hi:
        # egg and dart round the collar
        for i in range(44):
            f = i / 44 * TAU
            for_ = Flat(A(2.47 * math.cos(f), 2.47 * math.sin(f), 9.42), basis(A(math.cos(f), math.sin(f), 0)))
            g.dome(0, 0, 0.10, for_, n=16, rings=6, h=0.55, mat=IRON)
    # finials, one snapped off, two bent
    k = 15
    for i in range(k):
        f = (i + 0.5) / k * TAU - math.pi / 2
        b = A(2.84 * math.cos(f), 2.84 * math.sin(f), 10.13)
        if i == 4:
            continue
        ln = 0.52 + 0.05 * math.sin(i * 2.1)
        lean = {9: 24, 12: -17}.get(i, 4 * math.sin(i * 3.3))
        M = rz(math.degrees(f)) @ ry(lean)
        pr = [(0.10, -0.03), (0.13, 0.04), (0.065, 0.12), (0.075, 0.18), (0.15, 0.30), (0.11, 0.40), (0.0, ln)]
        if q.hi:
            pr = [tuple(x) for x in round_poly(pr, 0.03, 4)[0]]
        g.lathe(pr, q(6, 30), M=M, c=b, mat=[IRON] * len(pr))
    return g.edit(uneven)


def lid(q):
    g = Geo()
    pr = [(1.92, 10.06, INNER), (2.14, 10.13), (2.27, 10.19), (2.29, 10.31), (2.16, 10.40), (1.98, 10.43), (1.86, 10.56), (1.52, 10.82), (1.20, 10.96), (1.10, 11.02), (1.09, 11.16), (0.98, 11.22), (0.70, 11.22)]
    pr = [(p[0], p[1], p[2] if len(p) > 2 else IRON) for p in pr]
    rad = [0, 0.04, 0.05, 0.05, 0.06, 0.04, 0.08, 0.14, 0.05, 0.03, 0.04, 0.04, 0]
    pr[8] = (*pr[8][:2], BRASS)
    pr[9] = (*pr[9][:2], BRASS)
    pr[10] = (*pr[10][:2], BRASS)

    def fn(P, a, _):
        r = np.hypot(P[..., 0], P[..., 1])
        w = sstep(1.16, 1.36, r) * (1 - sstep(1.86, 1.96, r))
        k = 1 + w * 0.045 * (np.abs(np.cos(a * 6)) ** 0.7 - 0.5)
        P = P.copy()
        P[..., :2] *= k[..., None]
        P[..., 2] += w * 0.05 * (np.abs(np.cos(a * 6)) ** 0.7 - 0.5)
        return P

    g.lathe(pr, q(36, 360), r=rad, seg=q(1, 6), fn=fn, a0=-90)
    # underside
    n = q(18, 100)
    t = np.linspace(0, TAU, n, endpoint=False)
    g.grid(np.array([np.stack([1.94 * np.cos(t), 1.94 * np.sin(t), np.full(n, 10.065)], 1), np.repeat(A(0, 0, 10.35)[None], n, 0)]), closed=True, mat=INNER, flip=True, dens=0.4)
    # loop handles left and right
    for sx in (1, -1):
        t = np.linspace(-0.1, math.pi + 0.1, q(8, 70))
        P = np.stack([sx * (2.12 + 0.46 * np.sin(t)), 0.42 * np.cos(t), 10.34 + 0.12 * np.sin(t)], 1)
        g.tube(P, 0.105, q(6, 30), up=(0, 0, 1), cap="open", mat=BRASS)
    rivet_ring(g, (0, 0, 0), A(0, 0, 1), 2.12, 10.40, 12, 0.07, q, phase=0.5, low=False)
    return g.edit(uneven)


PIPE = [(0.0, 0.06, 11.06), (0.02, 0.07, 11.58), (0.20, 0.10, 12.06), (0.46, 0.14, 12.50), (0.42, 0.18, 12.92), (0.06, 0.22, 13.28), (-0.20, 0.24, 13.62)]
CAP = A(-0.36, 0.19, 13.90)
CAPUP = unit(A(-0.30, -0.24, 1.0))


def chimney(q):
    g = Geo()
    n = q(20, 160)
    seams = (0.31, 0.60)
    if q.hi:
        t = np.linspace(0, 1, 420)
        p = catmull(PIPE, 420)
        r = 0.76 + 0 * t
        for sm in seams:
            r = r + 0.085 * np.exp(-((t - sm) / 0.016) ** 4)
        w = sstep(0.36, 0.38, t) * (1 - sstep(0.55, 0.57, t))
        r = r + w * 0.036 * np.cos(t * TAU * 38)
        r = r + 0.10 * sstep(0.962, 0.975, t) + 0.06 * (1 - sstep(0.02, 0.05, t))
    else:
        t = np.array([0, 0.05, 0.27, 0.295, 0.325, 0.36, 0.46, 0.56, 0.585, 0.615, 0.65, 0.80, 0.955, 0.97, 1.0])
        p = catmull(PIPE, 200)
        p = np.stack([np.interp(t, np.linspace(0, 1, 200), p[:, c]) for c in range(3)], 1)
        r = 0.76 + np.array([0.06, 0, 0, 0.085, 0.085, 0, 0, 0, 0.085, 0.085, 0, 0, 0, 0.10, 0.10])
    paint = [BLUED if x > 0.66 else IRON for x in t]

    def shape(a):
        return np.cos(a) * 1.0, np.sin(a) * 0.985

    g.tube(p, r, n, up=(0, 1, 0), shape=shape, cap="open", mat=paint)
    T = unit(p[-1] - p[-2])
    M = basis(T, (1, 0, 0))
    a = np.linspace(0, TAU, n, endpoint=False)
    f = Flat(p[-1], M)
    g.grid(np.array([f(x * np.cos(a), x * np.sin(a), np.full(n, h)) for x, h in ((0.86, 0.0), (0.72, 0.02), (0.68, -0.40), (0.0, -0.44))]), closed=True, mat=[IRON, SOOT, SOOT, SOOT], dens=0.6)
    # rivets up the seam of the lowest and the top length, rings of them at the joints
    for tt in (0.10, 0.17, 0.24, 0.72, 0.80, 0.88):
        i = tt * (len(p) - 1) if q.hi else None
        pp = catmull(PIPE, 200)
        c = pp[int(tt * 199)]
        tg = unit(pp[min(int(tt * 199) + 2, 199)] - pp[int(tt * 199) - 2])
        d = unit(A(0.35, -1, 0) - tg * (A(0.35, -1, 0) @ tg))
        rivets(g, [(0, 0)], 0.060, Flat(c + d * 0.755, basis(d)), q)
    # cap: a dented cone on four legs, worn over one eye
    Mc = basis(CAPUP, (1, 0, 0))
    fc = Flat(CAP, Mc)
    for k in range(4):
        w = k / 4 * TAU + 0.5
        p0 = f(np.array(0.80 * math.cos(w)), np.array(0.80 * math.sin(w)), np.array(-0.14))
        p1 = fc(np.array(0.86 * math.cos(w)), np.array(0.86 * math.sin(w)), np.array(0.12))
        g.tube(np.linspace(p0, p1, q(2, 14)), np.array([[0.05, 0.10]]).repeat(q(2, 14), 0), q(4, 16), up=unit(p0 - p[-1]), cap="open", mat=IRON)

    def dents(P, ang, _):
        P = P.copy()
        x, y = P[..., 0], P[..., 1]
        rr = np.hypot(x, y)
        e = sstep(0.55, 1.55, rr)
        P[..., 2] += e * (0.13 * np.sin(2 * ang + 0.5) + 0.07 * np.sin(3 * ang + 2.1) + 0.04 * np.sin(5 * ang))
        return P

    pr = [(0.0, -0.02), (1.30, -0.10), (1.56, -0.13), (1.62, -0.08), (1.58, 0.0), (1.10, 0.34), (0.66, 0.70), (0.28, 0.98), (0.12, 1.03), (0.15, 1.13), (0.0, 1.24)]
    m = [SOOT, SOOT, IRON, IRON, IRON, IRON, IRON, IRON, BRASS, BRASS, BRASS]
    if q.hi:
        pr, tg = round_poly([(*x, y) for x, y in zip(pr, m)], [0, 0.1, 0.05, 0.05, 0.05, 0.14, 0.14, 0.08, 0.02, 0.04, 0], 6)
        pr, m = [tuple(x) for x in pr], tg
    g.lathe(pr, q(30, 240), M=Mc, c=CAP, mat=m, fn=dents)
    if q.hi:
        for k in range(8):
            w = k / 8 * TAU + 0.2
            rr = np.linspace(0.16, 1.56, 60)
            z = np.interp(rr, [0.12, 0.28, 0.66, 1.10, 1.58], [1.03, 0.98, 0.70, 0.34, 0.0])
            e = sstep(0.55, 1.55, rr)
            z = z + e * (0.13 * np.sin(2 * w + 0.5) + 0.07 * np.sin(3 * w + 2.1) + 0.04 * np.sin(5 * w))
            g.tube(fc(rr * math.cos(w), rr * math.sin(w), z + 0.012), 0.032, 10, mat=IRON)
    return g.edit(uneven)


def snowcap(q):
    """Snow that has not melted yet on the hat, icing with a few drips."""
    g = Geo()
    Mc = basis(CAPUP, (1, 0, 0))
    n = q(24, 240)
    a = np.linspace(0, TAU, n, endpoint=False)
    N = GNoise(21)
    edge = 1.36 + 0.16 * N(np.stack([np.cos(a) * 1.4, np.sin(a) * 1.4, a * 0], 1)) + 0.10 * np.cos(a - 2.2)
    drip = 0.13 * np.clip(N(np.stack([np.cos(a) * 3.0, np.sin(a) * 3.0, a * 0 + 4], 1)), 0, 1)

    def cone(r):
        z = np.interp(r, [0.0, 0.28, 0.66, 1.10, 1.58, 1.7], [1.04, 0.98, 0.70, 0.34, 0.0, -0.08])
        e = sstep(0.55, 1.55, r)
        return z + e * (0.13 * np.sin(2 * a + 0.5) + 0.07 * np.sin(3 * a + 2.1) + 0.04 * np.sin(5 * a))

    ks = [(1.00, -0.03), (1.035, 0.06), (0.97, 0.16), (0.78, 0.20), (0.45, 0.20), (0.20, 0.14), (0.10, -0.03)]
    if q.hi:
        x, _ = round_poly(ks, 0.05, 6)
        ks = [tuple(v) for v in x]
    rows = []
    for k, h in ks:
        r = edge * k
        z = cone(r) + h
        z = z - drip * np.clip((k - 0.9) / 0.13, 0, 1)
        rows.append(np.stack([r * np.cos(a), r * np.sin(a), z], 1) @ Mc.T + CAP)
    g.grid(np.array(rows), closed=True, mat=SNOW)
    return g.edit(uneven)


# ------------------------------------------------------------------ hips and legs (left side; the right is its mirror image)
def hips(q):
    g = Geo()
    pr = [(0.0, 2.28), (1.10, 2.30), (1.75, 2.42), (2.30, 2.72), (2.62, 2.98), (2.92, 3.14), (3.06, 3.30), (3.04, 3.46), (2.92, 3.54), (2.74, 3.52), (2.66, 3.36), (2.40, 3.06)]
    if q.hi:
        pr = [tuple(x) for x in round_poly(pr, [0, 0.1, 0.15, 0.15, 0.06, 0.05, 0.08, 0.07, 0.06, 0.06, 0.05, 0], 6)[0]]
    m = [INNER if (r < 2.70 and z > 2.99 and i > len(pr) * 0.6) else IRON for i, (r, z) in enumerate(pr)]
    g.lathe(pr, q(36, 320), mat=m, a0=-90, gores=2)
    rivet_ring(g, (0, 0, 0), A(0, 0, 1), 3.03, 3.33, 20, 0.075, q, phase=0.5, out=True, low=False)
    if q.hi:
        for i in range(36):       # gadroons under the rim
            f = i / 36 * TAU
            t = np.linspace(0, 1, 26)
            rr = lerp(1.85, 2.58, t)
            z = np.interp(rr, [1.75, 2.30, 2.62], [2.42, 2.72, 2.98])
            g.tube(np.stack([rr * np.cos(f), rr * np.sin(f), z], 1), np.stack([0.02 + 0.055 * np.sin(math.pi * t), lerp(0.10, 0.19, t)], 1), 14, up=(math.cos(f), math.sin(f), -1.2), mat=IRON)
    for sx in (1, -1):
        c = HIP * [sx, 1, 1]
        ax = unit(A(sx * 0.62, -0.10, -0.78))
        ringgeo(g, c, ax, [(1.40, -0.95), (1.38, -0.20), (1.30, 0.02), (1.20, 0.08), (1.09, 0.02), (1.04, -0.20, SOOT)], q, n=(18, 130), r=0.05)
    return g.edit(uneven)


def limb(pts, ref=None):
    """Curve with radius; returns sampler."""
    return lambda n: catmull(pts, n, dims=3)


THIGH = [(*(HIP + A(0.10, 0, 0.10)), 0.92), (*(HIP + A(0.52, -0.22, -0.26)), 1.14), (*(HIP + A(0.80, -0.42, -0.66)), 1.05), (*(KNE + A(0.02, 0.0, 0.06)), 0.76)]


def thigh(q):
    g = Geo()
    ballgeo(g, HIP, 1.06, q, axis=unit(A(0.62, -0.10, -0.78)), lo=(14, 7))
    p = catmull(THIGH, q(8, 120), dims=3)
    n = q(18, 150)
    ax = A(0.35, -0.9, 0.25)

    def shape(a):
        return np.cos(a) * (1 + 0.10 * np.cos(a) ** 3), np.sin(a)

    # the front of it lies under a plate
    ang = (np.arange(n) + 0.5) / n * TAU
    under = np.cos(ang - 0.0) > 0.25
    paint = np.where(under, INNER, IRON)[None].repeat(len(p) + 1, 0)
    k0 = int(len(p) * 0.80)
    paint[k0:] = IRON
    g.tube(p[:, :3], p[:, 3], n, up=ax, shape=shape, cap="open", mat=0)
    g.paint(paint[: len(p) - 1])
    d = unit(p[-1, :3] - p[-3, :3])
    ringgeo(g, KNE - d * 0.10, d, [(0.82, -0.34), (0.98, -0.26), (1.02, -0.10), (0.96, 0.04), (0.86, 0.08), (0.80, 0.0, SOOT)], q, n=(20, 120), r=0.05)
    return g.edit(uneven)


SHIN = [(*(KNE + A(0, 0, 0.02)), 0.745), (*(KNE + A(0.10, 0.06, -0.38)), 0.815), (*(KNE + A(-0.03, 0.36, -0.82)), 0.60), (*(ANK + A(0, 0, 0.0)), 0.50)]


def shin(q):
    g = Geo()
    ballgeo(g, KNE, 0.81, q, axis=A(1, 0.2, 0), lo=(12, 6))
    p = catmull(SHIN, q(8, 120), dims=3)
    up = A(0.25, -1, 0.1)

    def shape(a):
        w = 1 + 0.13 * np.cos(a) ** 5
        return np.cos(a) * w, np.sin(a)

    g.tube(p[:, :3], p[:, 3], q(18, 130), up=up, shape=shape, cap="open", mat=IRON)
    # collars that follow the leg: one under the knee, over the seam to the ball, two at the ankle
    s = Skin(catmull(SHIN, 240, dims=3), up, shape)
    f = np.linspace(0, TAU, q(20, 120), endpoint=False) * s.ref
    ring = lambda b, r, flat=0.9: g.surf_tube(np.stack([f, np.full_like(f, b)], 1), r, s, n=q(6, 20), flat=flat, ring=True, mat=IRON)
    ring(0.36, 0.115)
    ring(1.13, 0.125)
    if q.hi:
        t = np.linspace(0, 1, 60)
        for k in range(15):     # gadroons between them, as on the cauldrons
            r = np.interp(0.52 + 0.46 * t, s.s, s.r)
            g.surf_tube(np.stack([np.full(60, k / 15 * TAU * s.ref), 0.50 + 0.50 * t], 1), r * TAU / 15 / 2 * 0.90 * np.sin(math.pi * np.clip(t * 1.08 - 0.04, 0.02, 0.98)) ** 0.42, s, n=26, flat=0.42, mat=IRON)
        for k in range(12):
            c = s(np.array((k + 0.5) / 12 * TAU * s.ref), np.array(1.13), np.array(0.10))
            o = s(np.array((k + 0.5) / 12 * TAU * s.ref), np.array(1.13), np.array(0.20))
            rivets(g, [(0, 0)], 0.045, Flat(c, basis(unit(o - c))), q)
    return g.edit(uneven)


def footgeo(q):
    g = Geo()
    ballgeo(g, ANK, 0.62, q, axis=A(1, 0, 0), lo=(12, 6))
    yaw = 14
    R = rz(yaw)
    c = A(2.44, -0.22, 0)
    # the paw
    pr = [(0.86, 0.0), (1.06, 0.16), (1.03, 0.40), (0.80, 0.66), (0.54, 0.80), (0.44, 0.88)]
    if q.hi:
        pr = [tuple(x) for x in round_poly(pr, 0.12, 6)[0]]
    g.lathe(pr, q(22, 170), M=R, c=c, mat=[IRON] * len(pr), fn=lambda P, a, _: P * [0.98, 1.10, 1])
    # the sole is a hotplate: a ring, seven spokes, embers between them
    a = np.linspace(0, TAU, q(22, 360), endpoint=False)
    rr = np.linspace(0, 0.87, 170) if q.hi else np.array([0, 0.44, 0.86])
    D, F = np.meshgrid(rr, a, indexing="ij")
    if q.hi:
        u = ((F / TAU * 7 + 0.25) % 1 - 0.5) / 7 * TAU
        d = np.minimum(np.minimum(0.655 - D, D - 0.225), (np.abs(u) - 0.135) * D)
        t = np.clip(d / 0.045, 0, 1)
        z = 0.046 * t * t * (3 - 2 * t) + 0.010
        paint = np.where(d > 0.022, INNER, IRON)
        for i in range(7):      # hobnails on the ring
            w = (i + 0.25) / 7 * TAU
            e = np.hypot(D * np.cos(F) - 0.762 * math.cos(w), D * np.sin(F) - 0.762 * math.sin(w))
            z = z - 0.030 * np.sqrt(np.clip(1 - (e / 0.062) ** 2, 0, 1)) + 0.016 * np.exp(-((e - 0.075) / 0.014) ** 2)
        z = z - 0.024 * np.sqrt(np.clip(1 - (D / 0.15) ** 2, 0, 1)) + 0.016 * np.exp(-((D - 0.170) / 0.016) ** 2)
        z[0] = z[0].mean()
    else:
        z, paint = np.where(D < 0.8, 0.03, 0.0), IRON
    P = np.stack([D * np.cos(F) * 0.98, D * np.sin(F) * 1.10, z], -1)
    uv = np.concatenate([P, P[:, :1]], 1)[..., :2] * [-1, 1]
    g.grid(P @ R.T + c, closed=True, mat=paint, uv=uv)
    # toes with steel claws, a spur behind
    for a, l, r in ((-40, 1.10, 0.36), (0, 1.24, 0.40), (40, 1.10, 0.36), (180, 0.70, 0.30)):
        d = R @ rz(a) @ A(0, -1, 0)
        k = [(*(c + d * 0.42 + A(0, 0, 0.44)), r * 0.95), (*(c + d * (0.42 + 0.42 * l) + A(0, 0, 0.56)), r * 1.12), (*(c + d * (0.42 + 0.80 * l) + A(0, 0, 0.44)), r * 0.98), (*(c + d * (0.42 + 1.04 * l) + A(0, 0, 0.32)), r * 0.70)]
        p = catmull(k, q(7, 80), dims=3)
        g.tube(p[:, :3], p[:, 3], q(11, 72), up=(0, 0, 1), cap=("open", "round"), capseg=q(2, 8), mat=IRON)
        kk = [(*(c + d * (0.42 + 0.98 * l) + A(0, 0, 0.36)), r * 0.62), (*(c + d * (0.42 + 1.28 * l) + A(0, 0, 0.32)), r * 0.52), (*(c + d * (0.42 + 1.54 * l) + A(0, 0, 0.17)), r * 0.30), (*(c + d * (0.42 + 1.66 * l) + A(0, 0, 0.05)), r * 0.05)]
        p = catmull(kk, q(6, 60), dims=3)
        g.tube(p[:, :3], p[:, 3], q(8, 50), up=(0, 0, 1), cap="open", mat=BRASS)
        if q.hi:
            t = np.linspace(0, TAU, 60, endpoint=False)
            ce = c + d * (0.42 + 0.98 * l) + A(0, 0, 0.36)
            M = basis(unit(d + A(0, 0, -0.2)))
            g.tube(np.array([ce + M @ A(math.cos(x) * r * 0.72, math.sin(x) * r * 0.72, 0) for x in t]), 0.045, 12, ring=True, mat=IRON)
    g.edit(lambda v: np.concatenate([v[:, :2], np.maximum(v[:, 2:], 0.0)], 1))
    v = g.edit(uneven)
    return g.edit(lambda v: np.concatenate([v[:, :2], np.maximum(v[:, 2:], 0.0)], 1))


# ------------------------------------------------------------------ arm (left)
def upperarm(q):
    g = Geo()
    d = unit(ELB - SHO)
    # the ball; its crown lies under the shoulder plate
    ballgeo(g, SHO, 1.02, q, axis=unit(A(0.80, 0, 0.6)), mat=INNER, lo=(20, 9), dens=0.9)
    L = np.linalg.norm(ELB - SHO)
    M = basis(d, (0, -1, 0))
    pr = [(0.70, 0.70), (0.86, 0.80), (0.88, 1.00), (0.74, 1.10), (0.64, 1.16), (0.64, 1.74), (0.74, 1.78), (0.76, 1.92), (0.66, 1.98), (0.66, 2.30), (0.80, 2.38), (0.92, 2.56), (0.93, 2.74), (0.84, 2.86), (0.76, 2.82, SOOT), (0.74, 2.60, SOOT)]
    pr = [(p[0], p[1], p[2] if len(p) > 2 else IRON) for p in pr]
    if q.hi:
        z = np.linspace(1.18, 1.72, 60)
        rip = [(0.645 + 0.022 * math.cos((x - 1.18) / 0.54 * TAU * 7), x, IRON) for x in z]
        pr = pr[:4] + rip + pr[6:]
    g.lathe(pr, q(22, 150), M=M, c=SHO, r=[0] * len(pr) if q.hi and False else 0.035, seg=q(1, 4))
    rivet_ring(g, SHO, d, 0.875, 0.90, 8, 0.060, q, out=True, low=False)
    rivet_ring(g, SHO, d, 0.93, 2.65, 8, 0.075, q, out=True, phase=0.5)
    return g.edit(uneven)


FA = Rev([(0.62, 0.0), (0.80, 0.42), (0.99, 0.95), (1.02, 1.45), (0.92, 1.90), (0.80, 2.30)], ref=1.0, c=ELB, M=np.stack([basis(unit(WRI - ELB), (1, 0, 0))[:, 0], basis(unit(WRI - ELB), (1, 0, 0))[:, 1], unit(WRI - ELB)], 1))


def forearm(q):
    g = Geo()
    ballgeo(g, ELB, 0.78, q, axis=A(1, 0.1, 0.1), lo=(14, 7))
    d = unit(WRI - ELB)
    L = np.linalg.norm(WRI - ELB)
    s = FA
    n = q(24, 190)
    zs = np.linspace(0.42, 1.95, q(6, 110))
    a = np.linspace(0, TAU, n, endpoint=False)
    # the outer side (towards +X) lies under a plate
    paint = np.where(np.cos(a + math.pi / n - math.pi / 2) > 0.10, INNER, IRON)[None].repeat(len(zs), 0)
    paint[zs < 0.55] = IRON
    P = s(a[None].repeat(len(zs), 0) * s.ref, zs[:, None].repeat(n, 1), 0)
    g.grid(P, closed=True, mat=paint, gores=2)
    M = s.M
    ringgeo(g, ELB, d, [(0.66, 0.30), (0.88, 0.36), (0.94, 0.46), (0.92, 0.60), (0.80, 0.64)], q, n=(24, 140), r=0.035, x=M[:, 0])
    ringgeo(g, ELB, d, [(0.86, 1.86), (1.02, 1.90), (1.08, 2.02), (1.06, 2.20, BRASS), (1.10, 2.26, BRASS), (1.06, 2.40, BRASS), (0.94, 2.44, SOOT), (0.86, 2.30, SOOT)], q, n=(24, 140), r=0.04, x=M[:, 0])
    rivet_ring(g, ELB, d, 1.075, 2.08, 10, 0.06, q, out=True, low=False)
    if q.hi:
        # the inner side: flutes
        for k in range(9):
            f = -math.pi / 2 + (k - 4) * 0.30
            t = np.linspace(0.72, 1.76, 40)
            g.surf_tube(np.stack([np.full(40, f * s.ref), t], 1), 0.012 + 0.052 * np.sin(np.linspace(0, math.pi, 40)) ** 0.5, s, n=12, flat=0.7, mat=IRON)
    return g.edit(uneven)


FD = unit(FIS - WRI)
FM = basis(-FD, (1, 0, 0))      # the pot's own axes: Z back up the arm, X outwards
POT = Rev([(0.0001, -2.92), (0.72, -2.78), (1.22, -2.36), (1.47, -1.80), (1.44, -1.30), (1.20, -0.86), (1.05, -0.66), (1.02, -0.52)], ref=1.46, c=WRI, M=np.stack([FM[:, 0], FM[:, 1], FM[:, 2]], 1))


def pot_relief(f, m, m1):
    """Cast ornament on the cauldron: angle f, length m from the middle of its bottom, m1 where the lobes end.
    Returns the height and the paint. The fist comes down with this side first."""
    N = 18
    u = (f / TAU * N) % 1 * 2 - 1
    w = TAU * 1.46 / N / 2
    v = np.clip((m - (m1 - w)) / w, 0, 1)
    lobe = np.sqrt(np.clip(1 - (0.93 * u) ** 2 - v ** 2, 0, 1)) * (m > 0.84) * (m < m1)
    lobe = lobe * np.clip((m - 0.84) / 0.07, 0, 1) ** 0.5
    ring = np.sqrt(np.clip(1 - ((m - 0.745) / 0.080) ** 2, 0, 1))
    u8 = (f / TAU * 9) % 1 * 2 - 1
    leaf = np.sqrt(np.clip(1 - ((m - 0.40) / 0.235) ** 2 - (u8 * (1.02 + 0.5 * (m - 0.40))) ** 2, 0, 1))
    vein = np.exp(-(u8 * m / 0.020) ** 2) * leaf
    boss = np.sqrt(np.clip(1 - (m / 0.165) ** 2, 0, 1))
    h = 0.092 * lobe + 0.062 * ring + 0.075 * leaf - 0.024 * vein + 0.095 * boss - 0.022 * ((m < 0.665) & (m > 0.0)) - 0.020 * ((m > 0.825) & (m < m1 - w * 0.6))
    paint = np.where(m < m1 + 0.05, BLUED, IRON) * np.ones_like(f, int)
    paint = np.where(m < 0.160, BRASS, paint)
    return h, paint


def fist(q):
    """A cauldron on its side for a fist: its feet are the knuckles, a fifth one is the thumb."""
    g = Geo()
    ballgeo(g, WRI, 0.74, q, axis=A(1, 0, 0), lo=(14, 7))
    s = POT
    # pot
    if q.hi:
        z = np.linspace(-2.9199, -0.52, 4000)
        r = s.rad(z)
        r[0] = 0
        m = np.concatenate([[0], np.cumsum(np.hypot(np.diff(r), np.diff(z)))])
        at = np.linspace(0, m[-1], 300)
        z, r, m = np.interp(at, m, z), np.interp(at, m, r), at
        n = 432
        f = np.linspace(0, TAU, n, endpoint=False)
        h, paint = pot_relief(f[None], m[:, None], float(np.interp(-1.24, z, m)))
        dr, dz = np.gradient(r), np.gradient(z)
        k = 1 / np.maximum(np.hypot(dr, dz), 1e-12)
        R, Z = r[:, None] + h * (dz * k)[:, None], z[:, None] - h * (dr * k)[:, None]
        R[0] = 0
        Z[0] = Z[0].mean()
        P = np.stack([R * np.cos(f), R * np.sin(f), Z], -1) @ np.stack([FM[:, 1] * -1, FM[:, 0], FM[:, 2]], 1).T + WRI
        g.grid(P, closed=True, mat=paint)
        pr = [(float(r[-6]) - 0.004, float(z[-6]), IRON)]
    else:
        pr = [(0.0, -2.92, IRON)] + [(float(s.rad(z)), z, IRON) for z in (-2.78, -2.42, -2.0, -1.55, -1.12, -0.78, -0.56)]
    pr += [(1.05, -0.48, IRON), (1.22, -0.42, IRON), (1.32, -0.28, IRON), (1.28, -0.14, IRON), (1.14, -0.08, IRON), (0.98, -0.16, SOOT), (0.92, -0.45, SOOT), (0.60, -0.55, SOOT)]
    if q.hi:
        k = len(pr) - 8
        tail_ = [tuple(x) + (t,) for x, t in zip(*round_poly(pr[k:], 0.05, 5))]
        pr = pr[:k] + tail_
    g.lathe(pr, q(40, 260), M=np.stack([FM[:, 1] * -1, FM[:, 0], FM[:, 2]], 1), c=WRI, gores=2, r=0)
    # band round its middle
    a = np.linspace(0, TAU * s.ref, q(40, 300), endpoint=False)
    for z, w in ((-1.02, 0.075),):
        g.surf_tube(np.stack([a, np.full_like(a, z)], 1), w, s, n=q(5, 16), flat=0.8, ring=True, mat=BRASS)
    # lugs and bail
    for sx in (1, -1):
        p = WRI + FM @ A(sx * 1.33, 0, -0.32)
        ax = FM @ A(sx, 0, 0)
        ringgeo(g, p - ax * 0.12, ax, [(0.30, 0.0), (0.30, 0.10), (0.22, 0.16), (0.0, 0.18)], q, n=(8, 60), r=0.03)
    t = np.linspace(-0.04, math.pi + 0.04, q(18, 120))
    P = np.stack([1.46 * np.cos(t), 0.72 * np.sin(t) + 0.0, -0.32 - 1.36 * np.sin(t)], 1) @ FM.T + WRI
    P = P + (FM @ A(0, 1, 0)) * (0.92 * np.clip(np.sin(t), 0, 1) ** 0.7)[:, None]
    g.tube(P, 0.085 + 0.05 * np.exp(-((t - math.pi / 2) / 0.35) ** 4), q(6, 26), up=FM[:, 1], cap="round", capseg=q(1, 6), mat=IRON)
    # knuckles
    for i, (x, ln, r) in enumerate(((-0.96, 0.90, 0.31), (-0.34, 1.04, 0.35), (0.32, 1.04, 0.355), (0.94, 0.88, 0.315))):
        f = x / 1.46 * 0.86
        k = []
        for z, h, rr in ((-1.36, 0.02, 0.80), (-1.74, 0.30, 1.10), (-2.20, 0.40, 1.02), (-2.62, 0.30, 0.86)):
            c = s(np.array(f * s.ref * (1 + 0.10 * (z < -2.3))), np.array(max(z, -2.62)), np.array(h * ln))
            k.append((*c, r * rr))
        p = catmull(k, q(9, 90), dims=3)
        g.tube(p[:, :3], p[:, 3], q(12, 80), up=FM @ A(0, -1, 0), cap=("round", "flat"), capseg=q(2, 8), caplen=0.6, mat=IRON)
        if q.hi:
            sk = Skin(p, FM @ A(0, -1, 0))
            acanthus(g, sk, 0.33 * sk.len, 0.90 * sk.len, 0.36, k=3, fat=0.92)
            for b in (0.10, 0.17):
                f = np.linspace(-1.9, 1.9, 60)
                g.surf_tube(np.stack([f * sk.ref, np.full(60, (0.14 + b) * sk.len)], 1), 0.024, sk, n=12, flat=0.8, mat=IRON)
            t = np.linspace(0, TAU, 70, endpoint=False)
            g.surf_tube(np.stack([t * sk.ref, np.full(70, 0.965 * sk.len)], 1), 0.044, sk, n=14, flat=0.9, ring=True, mat=IRON)
        e = p[-1, :3]
        dr = unit(p[-1, :3] - p[-2 if not q.hi else -6, :3])
        kk = [(*(e - dr * 0.05), r * 0.74), (*(e + unit(dr + FM @ A(0, 0.35, 0)) * 0.24), r * 0.62), (*(e + unit(dr + FM @ A(0, 0.95, 0)) * 0.50), r * 0.34), (*(e + unit(dr + FM @ A(0, 1.5, 0)) * 0.66), r * 0.06)]
        c = catmull(kk, q(5, 60), dims=3)
        g.tube(c[:, :3], c[:, 3], q(8, 50), up=FM @ A(1, 0, 0), cap="open", mat=BRASS)
    # thumb, on the side of the body
    k = []
    for f, z, h, rr in ((-1.62, -1.10, 0.02, 0.30), (-1.36, -1.46, 0.30, 0.38), (-1.02, -1.62, 0.52, 0.36), (-0.68, -1.58, 0.62, 0.30)):
        k.append((*s(np.array(f * s.ref), np.array(z), np.array(h)), rr))
    p = catmull(k, q(9, 90), dims=3)
    g.tube(p[:, :3], p[:, 3], q(12, 80), up=FM @ A(0, 0, 1), cap=("open", "round"), capseg=q(2, 8), caplen=0.5, mat=IRON)
    e, dr = p[-1, :3], unit(p[-1, :3] - p[-2 if not q.hi else -6, :3])
    kk = [(*(e - dr * 0.05), 0.24), (*(e + dr * 0.22), 0.19), (*(e + unit(dr + FM @ A(0, 0, -0.5)) * 0.44), 0.10), (*(e + unit(dr + FM @ A(0, 0, -0.9)) * 0.58), 0.02)]
    c = catmull(kk, q(6, 60), dims=3)
    g.tube(c[:, :3], c[:, 3], q(8, 50), up=FM @ A(0, 0, 1), cap="open", mat=BRASS)
    if q.hi:
        for z, r in ((-0.86, 0.0),):
            for i in range(20):
                f = i / 20 * TAU
                g.dome(f * s.ref, -0.80, 0.052, s, n=14, rings=5, mat=IRON)
    return g.edit(uneven)


# ------------------------------------------------------------------ the fourteen plates
def plaque(w, h, notch, nx, ny, nc, crown=0.0):
    """Outline of a plate round (0, 0), anticlockwise from its lower left: hollow corners, a bowed top. nx, ny, nc:
    pieces along the level sides, the upright ones and each corner."""
    x, y, c = w / 2, h / 2, notch
    k = lambda n: np.linspace(0, 1, n, endpoint=False)[:, None]

    def side(p, q, n, bow=0.0):
        t = k(n)
        r = np.array(p) + (np.array(q) - np.array(p)) * t
        return r + np.array([0, bow]) * np.sin(t * math.pi) ** 0.8

    def corner(cx, cy, a0, a1):
        a = a0 + (a1 - a0) * k(nc)
        return np.concatenate([cx + c * np.cos(a), cy + c * np.sin(a)], 1)

    pi = math.pi
    return np.concatenate([
        side((-x + c, -y), (x - c, -y), nx), corner(x, -y, pi, pi / 2), side((x, -y + c), (x, y - c), ny), corner(x, y, 1.5 * pi, pi),
        side((x - c, y), (-x + c, y), nx, crown), corner(-x, y, 0, -pi / 2), side((-x, y - c), (-x, -y + c), ny), corner(-x, -y, pi / 2, 0)])


def ornament(g, loop, mapf, top, kind):
    """Raised work on a plate (dense mesh only): a bead inside the edge, scrolls and a flower."""
    c = (loop.min(0) + loop.max(0)) / 2
    loop = resample(np.concatenate([loop, loop[:1]]), 500, 2)[:-1]
    t = np.roll(loop, -3, 0) - np.roll(loop, 3, 0)
    nrm = unit(np.stack([t[:, 1], -t[:, 0]], 1))
    ff = lambda a, b, h: mapf(a, b, h + top)
    lo, hi_ = loop.min(0), loop.max(0)
    w, h = hi_ - lo
    k = min(w, h)
    g.surf_tube(loop - nrm * 0.115 * k ** 0.5, 0.034 * k ** 0.5, ff, n=12, flat=0.9, ring=True, mat=IRON)
    u = lambda x, y: (c[0] + x * w / 2, c[1] + y * h / 2)
    sc = k * 0.036

    def curl(a, b, ta, tb, bow, flip=False, s_shape=False, r=1.0, mirror=True):
        for sx in ((1, -1) if mirror else (1,)):
            p = scroll(a, b, ta, tb, bow=bow, flip=flip, s_shape=s_shape, n=150)
            p = p * [sx, 1]
            q = np.stack([c[0] + p[:, 0] * w / 2, c[1] + p[:, 1] * h / 2], 1)
            rr = sc * r * (0.55 + 0.75 * np.sin(np.linspace(0, math.pi, 150)) ** 0.8)
            rr[-6:] *= 1.2
            g.surf_tube(q, rr, ff, n=14, flat=0.95, mat=IRON)

    def leaf(x, y, ang, ln, wd):
        t = np.linspace(0, 1, 40)
        d = np.array([math.sin(math.radians(ang)), math.cos(math.radians(ang))])
        q = np.array(u(x, y)) + t[:, None] * d * ln * k / 2
        g.surf_tube(q, 0.012 + wd * k * 0.5 * np.sin(math.pi * t ** 0.66), ff, n=16, flat=0.55, mat=IRON)

    if kind == "tall":
        curl((0.13, -0.30), (0.42, 0.22), 1.35, 1.1, 0.7)
        curl((0.40, -0.44), (0.13, 0.52), 1.0, 1.0, 0.35, flip=True, r=0.85)
        for a, ln, wd in ((0, 0.62, 0.13), (-32, 0.50, 0.11), (32, 0.50, 0.11), (-64, 0.36, 0.09), (64, 0.36, 0.09)):
            leaf(0, 0.02, a, ln, wd)
        for a in (-35, 0, 35):
            leaf(0, -0.40, 180 + a, 0.34, 0.09)
    elif kind == "wide":
        curl((0.20, -0.14), (0.62, 0.18), 1.35, 1.1, 0.8)
        curl((0.24, 0.42), (0.66, -0.34), 0.9, 1.0, 0.5, flip=True, r=0.85)
        for a, ln, wd in ((0, 0.60, 0.13), (-34, 0.48, 0.11), (34, 0.48, 0.11), (-68, 0.34, 0.09), (68, 0.34, 0.09)):
            leaf(0, -0.10, a, ln, wd)
    elif kind == "sun":
        for i in range(12):
            leaf(0, 0, i * 30, 0.62 if i % 2 else 0.76, 0.085)
    x, y = {"tall": (0, 0.0), "wide": (0, -0.12), "sun": (0, 0)}[kind]
    a, b = u(x, y)
    g.dome(a, b, 0.105 * k ** 0.5 * (1.5 if kind == "sun" else 1), ff, n=40, rings=8, h=0.6, mat=BRASS)


def plate_fn(name):
    """Builds plate geometry in place (world position); the caller moves the origin to its middle."""
    def fn(q):
        g = Geo()
        spec = PLATES[name]
        mapf, w, h, at, kind, notch, crown_, nn, riv = (spec[k] for k in ("map", "w", "h", "at", "kind", "notch", "crown", "n", "rivets"))
        if spec.get("down"):
            m0 = mapf
            mapf = lambda a, b, z=0.0: m0(2 * at[0] - np.asarray(a), 2 * at[1] - np.asarray(b), z)
        nx, ny = (70, 60) if q.hi else nn
        G = plaque(w, h, notch, nx, ny, 24 if q.hi else 3, crown=crown_) + np.array(at)
        top = spec.get("top", 0.34)
        g.slab(G, mapf, top, 0.18, 0.055, mat=GREEN, wall=IRON, bseg=q(1, 6), rings=q(3, 40), back=True)
        if q.hi:
            ornament(g, G, mapf, top - 0.004, kind)
        rivets(g, [(at[0] + x * w / 2, at[1] + y * h / 2) for x, y in riv], spec.get("rr", 0.085), mapf, q, h=top - 0.01, mat=BRASS)
        return g.edit(uneven)
    return fn


R4 = [(-0.60, -0.80), (0.60, -0.80), (-0.60, 0.80), (0.60, 0.80)]
_t = unit(KNE - HIP)
_tm = basis(_t, (0.35, -0.9, 0.0))
THS = Rev([(0.98, -0.20), (1.17, 0.30), (1.20, 0.62), (1.09, 0.98), (0.92, 1.28)], ref=1.0, c=HIP + A(0.10, -0.04, 0.0), M=np.stack([np.cross(_t, _tm[:, 0]), -_tm[:, 0], _t], 1))
SHB = Ball(SHO, 1.02, basis(unit(A(0.80, -0.30, 0.62)), (0, -1, 0)))
_deg = lambda d: d * D2R * REF
PLATES = {
    # cheeks, sides and back of the belly, then the back of the shoulders
    "Plate01": dict(bone="Belly", map=BELLY, w=2.16, h=2.36, at=(_deg(63), 5.00), kind="tall", notch=0.34, crown=0.10, n=(4, 4), rivets=R4),
    "Plate03": dict(bone="Belly", map=BELLY, w=2.22, h=2.36, at=(_deg(103.5), 5.00), kind="tall", notch=0.34, crown=0.10, n=(4, 4), rivets=R4),
    "Plate05": dict(bone="Belly", map=BELLY, w=2.26, h=2.36, at=(_deg(144.0), 5.00), kind="tall", notch=0.34, crown=0.10, n=(4, 4), rivets=R4),
    "Plate07": dict(bone="Belly", map=BELLY, w=2.74, h=1.92, at=(_deg(151.6), 7.72), kind="wide", notch=0.32, crown=0.08, n=(5, 3), rivets=[(-0.66, -0.74), (0.66, -0.74), (-0.62, 0.74), (0.62, 0.74)]),
    "Plate09": dict(bone="UpperArmL", map=SHB, w=2.55, h=2.30, at=(0.0, 0.0), kind="sun", notch=0.42, crown=0.0, n=(6, 5), rivets=[(-0.62, -0.70), (0.62, -0.70), (-0.62, 0.70), (0.62, 0.70)], top=0.24, rr=0.075),
    "Plate11": dict(bone="ForearmL", map=FA, w=2.25, h=1.28, at=(math.pi / 2, 1.23), kind="wide", notch=0.24, crown=0.0, n=(9, 2), rivets=[(-0.70, -0.62), (0.70, -0.62), (-0.70, 0.62), (0.70, 0.62)], top=0.27, rr=0.065, down=True),
    "Plate13": dict(bone="ThighL", map=THS, w=1.95, h=1.30, at=(0.0, 0.46), kind="wide", notch=0.26, crown=0.0, n=(7, 2), rivets=[(-0.70, -0.62), (0.70, -0.62), (-0.70, 0.62), (0.70, 0.62)], top=0.24, rr=0.065, down=True),
}


def fire(q):
    """Sheets behind the grille and the eyes; each fills its own 0..1 square."""
    g = Geo()
    s = BELLY
    n = 36
    o = arch(n=n, **MOUTH)
    c = np.array([0.0, MOUTH["c"][1] + MOUTH["h"] * 0.45])
    rows, uv = [], []
    for k, h in ((1.03, -0.86), (0.72, -0.76), (0.38, -0.70), (0.0, -0.68)):
        r = c + (o - c) * k
        rows.append(s(r[:, 0], r[:, 1], np.full(n, h)))
        uv.append(np.stack([np.clip(r[:, 0] / MOUTH["w"] + 0.5, 0, 1), np.clip((r[:, 1] - MOUTH["c"][1]) / MOUTH["h"], 0, 1)], 1))
    uv = np.array(uv)
    g.grid(np.array(rows), closed=True, mat=FIRE, uv=np.concatenate([uv, uv[:, :1]], 1))
    for k in ("L", "R"):
        c, M, e = eye_frame(k)
        r = e["r"] * 0.80
        t = np.linspace(0, TAU, 16, endpoint=False)
        f = Flat(c, M)
        rows = [f(x * r * np.cos(t), x * r * np.sin(t), np.full(16, (-0.16 - 0.06 * (1 - x)) * e["r"])) for x in (1.0, 0.0)]
        uv = np.array([np.stack([0.5 + 0.5 * x * np.cos(t), 0.5 + 0.5 * x * np.sin(t)], 1) for x in (1.0, 0.0)])
        g.grid(np.array(rows), closed=True, mat=FIRE, uv=np.concatenate([uv, uv[:, :1]], 1))
    return g.edit(uneven)


# part: (bone, builder, both sides?)
PARTS = [
    ("drum", "Belly", drum, False), ("throat", "Belly", throat, False), ("frame", "Belly", frame, False), ("facework", "Belly", facework, False), ("back", "Belly", back, False),
    ("eyes", "Belly", eyes, False), ("nose", "Belly", nose, False), ("tache", "Belly", tache, True), ("crown", "Belly", crown, False),
    ("door", "Door", door, False), ("browL", "BrowL", brow("L"), False), ("browR", "BrowR", brow("R"), False),
    ("lid", "Lid", lid, False), ("chimney", "Chimney", chimney, False), ("snowcap", "Chimney", snowcap, False),
    ("hips", "Hips", hips, False), ("thigh", "ThighL", thigh, True), ("shin", "ShinL", shin, True), ("foot", "FootL", footgeo, True),
    ("upperarm", "UpperArmL", upperarm, True), ("forearm", "ForearmL", forearm, True), ("fist", "FistL", fist, True),
]


def other(name):
    """Name of the twin on his right."""
    if name.startswith("Plate"):
        return f"Plate{int(name[5:]) + 1:02d}"
    return name[:-1] + "R" if name.endswith("L") else name


def mirror_uneven(g):
    """The right side is the same casting, but not quite: a slow push of its own."""
    return g.edit(lambda v: warp(v, 0.035, 0.30, 51.0) * [1, 1, 0] + v * [0, 0, 1])


def bones():
    f = lambda v: tuple(float(x) for x in v)
    m = lambda v: (-float(v[0]), float(v[1]), float(v[2]))
    hinge0 = BELLY(np.array(1.70), np.array(4.10), np.array(0.26))
    hinge1 = BELLY(np.array(1.70), np.array(6.05), np.array(0.26))
    ax = (hinge0 + hinge1) / 2
    b = {
        "Root": (None, (0, 0, 0), (0, 0, 1.6)),
        "Hips": ("Root", (0, 0, 3.02), (0, 0, 3.60)),
        "Belly": ("Hips", (0, 0, 3.60), (0, 0, 9.36)),
        "Door": ("Belly", (float(ax[0]), float(ax[1]), 4.10), (float(ax[0]), float(ax[1]), 6.05)),
        "Lid": ("Belly", (0, 0, 10.10), (0, 0, 11.06)),
        "Chimney": ("Lid", (0, 0.06, 11.06), (float(CAP[0]), float(CAP[1]), 14.20)),
    }
    for k in ("L", "R"):
        c, M, e = eye_frame(k)
        fl = Flat(c, M)
        p = catmull(BROW[k], 100, dims=2) * e["r"]
        p[:, 3] /= e["r"]
        h, t = p[34], p[88]
        b["Brow" + k] = ("Belly", f(fl(h[0], h[1], h[2])), f(fl(t[0], t[1], t[2])))
    for s, g in (("L", f), ("R", m)):
        b["UpperArm" + s] = ("Belly", g(SHO), g(ELB))
        b["Forearm" + s] = ("UpperArm" + s, g(ELB), g(WRI))
        b["Fist" + s] = ("Forearm" + s, g(WRI), g(WRI + FD * 2.6))
    for s, g in (("L", f), ("R", m)):
        b["Thigh" + s] = ("Hips", g(HIP), g(KNE))
        b["Shin" + s] = ("Thigh" + s, g(KNE), g(ANK))
        b["Foot" + s] = ("Shin" + s, g(ANK), g(A(2.72, -1.55, 0.10)))
    return b


FINE = 1.22


def build_parts(hi=False, only=None):
    """[(name, bone, Geo)] unique castings (centre and left side)."""
    q = Q(hi, FINE)
    out = []
    for name, bone, fn, both in PARTS:
        if only and name not in only:
            continue
        out.append((name, bone, fn(q)))
    for name, p in PLATES.items():
        if only and name not in only:
            continue
        out.append((name, p["bone"], plate_fn(name)(q)))
    return out


BOTH = {n for n, _, _, b in PARTS if b} | set(PLATES)


if __name__ == "__main__" or globals().get("BOSS_BUILD"):
    hi = bool(globals().get("BOSS_HI", False))
    only = globals().get("BOSS_ONLY")
    sc = scene("boss")
    wipe(sc, "boss_")
    n = {}
    for name, bone, g in build_parts(hi, only):
        me = g.mesh("boss_" + name)
        use_quick(me, "boss")
        put(sc, "boss_" + name, me)
        n[name] = g.tris() * (2 if name in BOTH else 1)
        if name in BOTH:
            r = mirror_uneven(g.mirrored())
            me = r.mesh("boss_" + name + "_r")
            use_quick(me, "boss")
            put(sc, "boss_" + name + "_r", me)
    if not only:
        g = fire(Q(False))
        me = g.mesh("boss_fire")
        use_quick(me, "boss")
        put(sc, "boss_fire", me)
        n["fire"] = g.tris()
    n["total"] = sum(n.values())
    result = n
