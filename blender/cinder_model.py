"""The cinderling: a stove the size of a big dog. Parts, each buildable light (game) or dense (bake source)."""
import importlib
import sys

sys.path.insert(0, r"D:\snowball-mage\blender") if r"D:\snowball-mage\blender" not in sys.path else None
import boss_lib

importlib.reload(boss_lib)
from boss_lib import *  # noqa

IRON, BRASS, INNER, ENAMEL, SOOT, FIRE, BLUED, SNOW, ASH, RUST, GREEN = range(11)

# ------------------------------------------------------------------ measures (metres)
BODY = Rev([(0.120, 0.128), (0.205, 0.158), (0.272, 0.226), (0.306, 0.322), (0.300, 0.415), (0.262, 0.500), (0.216, 0.560), (0.196, 0.592)], ref=0.306)
PH = 0.70                     # half width of the front window, radians
WZ = (0.186, 0.436)           # its heights
MOUTH = dict(w=0.345, h=0.190, spring=0.30, corner=0.17, c=(0.0, 0.214))
HINGE = 0.214                 # the jaw turns here
EYES = {                      # surface a, height, radius, turn of the slots
    "L": dict(a=0.113, b=0.503, r=0.079, spin=10),
    "R": dict(a=-0.109, b=0.498, r=0.071, spin=-20),
}
LEGS = {"FL": 48, "FR": -48, "BL": 134, "BR": -134}   # heading from the front, degrees


def _panels():
    out = []
    for a0, a1 in ((74, 100), (-100, -74), (116, 156), (-156, -116)):
        u0, u1 = math.radians(a0) * BODY.ref + 0.012, math.radians(a1) * BODY.ref - 0.012
        out.append([(u0, 0.225), (u1, 0.225), (u1, 0.525), ((u0 + u1) / 2, 0.555), (u0, 0.525)])
    return out


PANELS = _panels()


def uneven(P):
    P = warp(P, 0.0042, 5.5, 3.1)
    P = dent(P, (0.30, 0.12, 0.34), 0.13, (-0.016, -0.006, 0.0))
    P = dent(P, (-0.20, -0.22, 0.20), 0.09, (0.008, 0.009, 0.004))
    return P


# ------------------------------------------------------------------ the drum with the mouth cut out
def drum(q):
    g = Geo()
    s = BODY
    nf, nb = q(8, 64), q(17, 200)
    ph = np.concatenate([np.linspace(-PH, PH, nf + 1), np.linspace(PH, TAU - PH, nb + 1)[1:-1]])
    z0, z1 = WZ
    if q.hi:
        zs = np.concatenate([np.linspace(0.128, z0, 20)[:-1], np.linspace(z0, z1, 81)[:-1], np.linspace(z1, 0.592, 50)])
    else:
        zs = np.array([0.128, 0.152, z0, 0.262, 0.345, z1, 0.505, 0.592])
    i0, i1 = int(np.argmin(abs(zs - z0))), int(np.argmin(abs(zs - z1)))
    a = ph * s.ref
    P = s(a[None].repeat(len(zs), 0), zs[:, None].repeat(len(a), 1), 0)
    ok = np.ones((len(zs) - 1, len(a)), bool)
    ok[i0:i1, :nf] = False
    paint = np.full((len(zs), len(a)), IRON)
    if q.hi:       # the fields between the ribs are enamelled green, as on his father's plates
        am = (np.append(a, a[0] + TAU * s.ref)[:-1] + np.append(a, a[0] + TAU * s.ref)[1:]) / 2
        am = (am + math.pi * s.ref) % (TAU * s.ref) - math.pi * s.ref
        zm = np.append((zs[1:] + zs[:-1]) / 2, zs[-1])
        X = np.stack(np.broadcast_arrays(am[None], zm[:, None]), -1)
        for c in PANELS:
            c = np.asarray(c)
            e = np.roll(c, -1, 0) - c
            d = X[:, :, None] - c
            cr = e[:, 0] * d[..., 1] - e[:, 1] * d[..., 0]
            paint[(cr > 0).all(-1) | (cr < 0).all(-1)] = GREEN
    g.grid(P, closed=True, mat=paint, mask=ok, gores=1)
    # bottom
    ring = P[0]
    g.grid(np.array([np.repeat(A(0, 0, 0.116)[None], len(a), 0), ring]), closed=True, mat=SOOT, dens=0.5)
    # the front, from the mouth to the window's edge
    A1 = PH * s.ref
    edge = [(x, z0) for x in a[:nf + 1]] + [(A1, z) for z in zs[i0 + 1:i1]] + [(x, z1) for x in a[:nf + 1][::-1]] + [(-A1, z) for z in zs[i0 + 1:i1][::-1]]
    edge = np.array(edge)
    c = np.array([0.0, 0.30])
    hole = arch(n=600, **MOUTH)
    ang = np.unwrap(np.arctan2(edge[:, 1] - c[1], edge[:, 0] - c[0]))
    inner = polar_match(hole, c, ang)
    ks = np.linspace(0, 1, q(2, 14))
    R = np.array([inner + (edge - inner) * k for k in ks[::-1]])
    g.grid(s(R[..., 0], R[..., 1], 0), closed=True, mat=IRON, uv=np.concatenate([R, R[:, :1]], 1), flip=False)
    g.weld(1e-5)
    # the throat
    n = q(18, 120)
    h = arch(n=n, **MOUTH)
    T = np.array([h, h, h * [1.0, 1] + 0])
    H = np.array([0.0, -0.034, -0.074])
    g.grid(np.array([s(t[:, 0], t[:, 1], k) for t, k in zip(T, H)]), closed=True, mat=INNER, dens=0.7)
    if q.hi:
        # rivets down both sides of every rib, a curl on each cheek
        for f in (66, 108, -108, -66):
            for z in np.linspace(0.215, 0.535, 4):
                for d in (-0.034, 0.034):
                    g.dome(math.radians(f) * s.ref + d, z, 0.0108, s, n=16, rings=6, h=0.80, mat=IRON)
        for sx in (1, -1):
            p = scroll((0.247, 0.262), (0.262, 0.385), 1.25, 0.95, bow=0.9, flip=True, n=90)
            g.surf_tube(p * [sx, 1], 0.0060 + 0.0080 * np.sin(np.linspace(0, math.pi, 90)) ** 0.7, s, n=12, flat=0.8, mat=IRON)
        # panel lines between the ribs
        for c in PANELS:
            u0, u1 = c[0][0], c[1][0]
            pp, _ = round_poly(c, 0.022, 8, closed=True)
            pp = resample(np.concatenate([pp, pp[:1]]), 140, 2)[:-1]
            g.surf_tube(pp, 0.0078, s, n=10, flat=0.7, ring=True, mat=IRON)
            m = (u0 + u1) / 2
            for k in (-1, 0, 1):
                t = np.linspace(0, 1, 16)
                p = np.stack([m + k * 0.034 * t ** 0.8, 0.30 + (0.150 - 0.03 * abs(k)) * t], 1)
                g.surf_tube(p, 0.005 + 0.0155 * np.sin(t ** 1.4 * math.pi) ** 1.0, s, n=12, flat=0.60, mat=IRON)
            g.dome(m, 0.290, 0.0185, s, n=20, rings=7, h=0.75, mat=BRASS)
        # a bead line round the rim
        o2 = arch(n=36, w=MOUTH["w"] + 0.074, h=MOUTH["h"] + 0.068, spring=0.30, corner=0.2, c=(0, MOUTH["c"][1] - 0.034))
        for x, y in o2:
            if y > 0.200:
                g.dome(x, y, 0.0085, s, n=14, rings=5, h=0.8, mat=IRON)
    return g.edit(uneven)


def trim(q):
    """Mouth rim, ribs, base moulding: what stands proud of the drum."""
    g = Geo()
    s = BODY
    o = arch(n=q(20, 160), w=MOUTH["w"] + 0.020, h=MOUTH["h"] + 0.018, spring=0.30, corner=0.17, c=(0, MOUTH["c"][1] - 0.009))
    g.surf_tube(o, 0.0150, s, n=q(6, 20), flat=0.95, ring=True, mat=BRASS)
    # ribs, thick in the middle
    for f in (66, 108, 180, -108, -66):
        if f == 180:
            continue
        a = math.radians(f) * s.ref
        zz = np.linspace(0.160, 0.588, q(7, 60))
        r = 0.0135 + 0.0035 * np.sin((zz - 0.16) / 0.428 * math.pi)
        g.surf_tube(np.stack([np.full_like(zz, a), zz], 1), r, s, n=q(5, 20), flat=0.85, sink=0.15, mat=IRON, cap="open")
    # base moulding and the collar under the top plate
    g.lathe([(0.150, 0.118), (0.214, 0.132), (0.232, 0.150), (0.222, 0.172), (0.200, 0.176)], q(20, 160), r=0.010, seg=q(1, 6), mat=None)
    return g.edit(uneven)


def backvent(q):
    """A round vent on his back, three hot slots."""
    g = Geo()
    s = BODY
    a0, b0 = math.pi * s.ref, 0.345
    n = q(12, 96)
    t = np.linspace(0, TAU, n, endpoint=False)
    prof = [(0.082, 0.0), (0.080, 0.012), (0.070, 0.016), (0.062, 0.010), (0.0, 0.010)]
    if q.hi:
        pp, _ = round_poly(prof, 0.004, 5)
        prof = [tuple(x) for x in pp]
    rows = [s(a0 + r * np.cos(t), b0 + r * np.sin(t), np.full(n, h)) for r, h in prof[:-1]] + [np.repeat(s(np.array([a0]), np.array([b0]), 0.010), n, 0)]
    uv = [np.stack([(r + 0.0) * np.cos(t), (r + 0.0) * np.sin(t)], 1) for r, h in prof[:-1]] + [np.zeros((n, 2))]
    uv = np.array(uv)
    uv[0] *= 1.12
    g.grid(np.array(rows), closed=True, mat=IRON, uv=np.concatenate([uv, uv[:, :1]], 1))
    if q.hi:
        for k in (-1, 0, 1):
            zz = np.linspace(-0.036 + 0.008 * abs(k), 0.036 - 0.008 * abs(k), 20)
            p = np.stack([np.full(20, a0 + k * 0.034), b0 + zz], 1)
            g.surf_tube(p, 0.0105, lambda a, b, h: s(a, b, h + 0.0085), n=14, flat=0.42, mat=FIRE)
            for sd in (-1, 1):
                p2 = p + [sd * 0.0135, 0]
                g.surf_tube(p2, 0.0035, lambda a, b, h: s(a, b, h + 0.0105), n=8, flat=0.8, mat=IRON)
        for k in range(8):
            f = k / 8 * TAU + 0.2
            g.dome(a0 + 0.075 * math.cos(f), b0 + 0.075 * math.sin(f), 0.0052, lambda a, b, h: s(a, b, h + 0.013), n=12, rings=4, mat=BRASS)
    return g.edit(uneven)


def tail(q):
    """The lid lifter hooked on behind wags like a tail."""
    g = Geo()
    p = catmull([(0, 0.262, 0.455), (0, 0.300, 0.468), (0.006, 0.340, 0.492), (0.014, 0.362, 0.535), (0.010, 0.358, 0.580), (0.000, 0.338, 0.606)], q(9, 90))
    t = np.linspace(0, 1, len(p))
    r = 0.0095 + 0.0085 * sstep(0.30, 0.40, t) * (1 - sstep(0.90, 0.99, t))
    if q.hi:
        r = r + 0.0028 * np.sin(t * 95) * sstep(0.36, 0.40, t) * (1 - sstep(0.88, 0.94, t))
    g.tube(p, r, q(5, 20), up=(1, 0, 0), mat=[BRASS if 0.33 < x < 0.93 else IRON for x in t], capseg=q(1, 6))
    return g.edit(uneven)


# ------------------------------------------------------------------ top plate, lid
def top(q):
    g = Geo()
    prof = [(0.193, 0.584), (0.205, 0.602), (0.246, 0.606), (0.270, 0.622), (0.270, 0.640), (0.252, 0.654), (0.196, 0.656), (0.186, 0.674), (0.166, 0.690), (0.100, 0.706), (0.074, 0.712), (0.070, 0.728), (0.046, 0.730)]
    rad = [0, 0.008, 0.010, 0.009, 0.009, 0.010, 0.006, 0.008, 0.02, 0.012, 0.005, 0.005, 0]

    def wavy(P, a, pr):
        # the plate is a little out of round and dips at the back
        w = sstep(0.20, 0.27, np.hypot(P[..., 0], P[..., 1]))
        P = P.copy()
        P[..., 2] += w * (0.0055 * np.sin(3 * a + 0.6) + 0.004 * np.sin(5 * a))
        P[..., :2] *= (1 + 0.018 * np.sin(2 * a + 1.0))[None, :, None]
        return P

    if not q.hi:
        rad = [0, 0, 0, 0.009, 0.009, 0, 0, 0, 0, 0, 0, 0.005, 0]
    g.lathe(prof, q(22, 200), r=rad, seg=q(1, 7), fn=wavy, a0=-90)
    if not q.hi:
        g.paint(IRON)
    if q.hi:
        for k in range(12):
            f = k / 12 * TAU + 0.1
            m = Flat((0, 0, 0.6535), np.eye(3))
            g.dome(0.225 * math.cos(f), 0.225 * math.sin(f), 0.0130, m, n=16, rings=6, h=0.75, mat=IRON)
        # gadroons on the lid
        for k in range(12):
            f = k / 12 * TAU
            t = np.linspace(0, 1, 14)
            r = lerp(0.172, 0.098, t)
            z = 0.6865 + 0.017 * t ** 0.8
            p = np.stack([r * math.cos(f), r * math.sin(f), z], 1)
            g.tube(p, np.stack([0.006 * np.sin(math.pi * (0.12 + 0.76 * t)), lerp(0.016, 0.009, t)], 1), 12, up=(0, 0, 1), mat=IRON)
    return g.edit(uneven)


# ------------------------------------------------------------------ eyes
def eye_frame(k):
    e = EYES[k]
    p = BODY(e["a"], e["b"], 0.0)
    n = BODY.normal(np.array(e["a"]), np.array(e["b"]))
    d = unit(0.30 * n + 0.70 * A(0, -1, 0) + A(0, 0, -0.10))
    M = basis(d, (1, 0, 0))
    return p + d * 0.016, M, e


def eyes(q, only=None):
    g = Geo()
    for k in ("L", "R"):
        c, M, e = eye_frame(k)
        r = e["r"]
        n = q(16, 120)
        # housing and brass bezel
        pr = [(0.80, -1.30, IRON), (0.86, 0.02, IRON), (0.97, 0.06, BRASS), (1.0, 0.18, BRASS), (0.94, 0.33, BRASS), (0.82, 0.31, BRASS), (0.76, 0.18, SOOT), (0.745, 0.05, SOOT)]
        g.lathe([(a * r, h * r, m) for a, h, m in pr], n, M=M, c=c, r=0.05 * r if q.hi else [0, 0, 0, 0.05 * r, 0.05 * r, 0, 0, 0], seg=q(1, 6))
        # damper: hub, spokes, ring with real slots between
        f = Flat(c, M)
        k_n = 5
        z = 0.10 * r
        if q.hi:
            t = np.linspace(0, TAU, 120, endpoint=False)
            for a, b, w in ((0.625, 0.80, 0.03), (0.0, 0.43, 0.03)):
                rows = [(a, 0.0), (a, 1.0), (b, 1.0), (b, 0.0)] if a else [(0.0, 1.0), (b, 1.0), (b, 0.0)]
                pp, _ = round_poly([(x * r, y * 0.09 * r) for x, y in rows], 0.03 * r, 4)
                g.grid(np.array([f(x * np.cos(t), x * np.sin(t), z - 0.06 * r + y) for x, y in pp][::-1]), closed=True, mat=IRON)
            for s in range(k_n):
                w = math.radians(e["spin"] + s * 360 / k_n)
                t = np.linspace(0.36, 0.70, 12)
                g.tube(np.array([f(x * r * math.cos(w), x * r * math.sin(w), z) for x in t]), np.stack([np.full(12, 0.055 * r), 0.085 * r + 0.13 * r * t], 1), 14, up=M[:, 2], mat=IRON)
        else:
            per = 4
            t = np.radians(e["spin"]) + np.arange(k_n * per) / (k_n * per) * TAU
            half = 0.36 * TAU / (k_n * per)
            t = np.array([math.radians(e["spin"]) + s * TAU / k_n + d for s in range(k_n) for d in (-0.22, 0.22, 0.46, 0.79)])
            rr = [0.0, 0.42, 0.635, 0.80]
            P = np.array([f(x * r * np.cos(t), x * r * np.sin(t), np.full(len(t), z + 0.02 * r)) for x in rr])
            uv = np.array([np.stack([x * r * np.cos(t), x * r * np.sin(t)], 1) for x in rr])
            mask = np.ones((3, len(t)), bool)
            for s in range(k_n):
                mask[1, s * per + 1: s * per + per] = False
            g.grid(P[::-1], closed=True, mat=IRON, uv=np.concatenate([uv, uv[:, :1]], 1)[::-1], mask=mask[::-1])
        # the knob is the pupil
        pr = [(0.34, 0.10), (0.34, 0.20), (0.26, 0.31), (0.0, 0.36)]
        g.lathe([(a * r, h * r) for a, h in pr], q(8, 60), M=M, c=c, r=0.05 * r if q.hi else 0, seg=q(1, 6), mat=[SOOT] * (4 if not q.hi else 40))
    return g.edit(uneven)


def brows(q):
    g = Geo()
    for k in ("L", "R"):
        c, M, e = eye_frame(k)
        r = e["r"]
        f = Flat(c, M)
        s = 1 if k == "L" else -1
        if k == "L":     # pulled down hard to the nose
            pts = [(-0.98, 0.18, 0.46, 0.15), (-0.45, 0.56, 0.52, 0.21), (0.25, 0.86, 0.50, 0.21), (0.92, 0.96, 0.36, 0.13)]
        else:            # cocked, up to something
            pts = [(-0.95, 0.92, 0.40, 0.14), (-0.35, 1.13, 0.50, 0.22), (0.35, 1.10, 0.52, 0.22), (0.98, 0.80, 0.42, 0.14)]
        p = catmull(pts, q(6, 60), dims=2)
        P = f(p[:, 0] * r, p[:, 1] * r, p[:, 2] * r)
        g.tube(P, np.stack([p[:, 3] * r * 0.72, p[:, 3] * r], 1), q(7, 28), up=M[:, 2], mat=ASH, capseg=q(1, 8), caplen=0.8)
    return g.edit(uneven)


# ------------------------------------------------------------------ the jaw
GRIN = [(0.004, 0.2500), (0.062, 0.2600), (0.108, 0.2920), (0.128, 0.3380), (0.098, 0.3420), (0.050, 0.3350), (0.0, 0.3330), (-0.052, 0.3360), (-0.100, 0.3460), (-0.131, 0.3450), (-0.112, 0.2950), (-0.060, 0.2570)]


def door(q):
    g = Geo()
    s = BODY
    n = q(24, 200)
    o = arch(n=n, w=MOUTH["w"] - 0.010, h=MOUTH["h"] - 0.010, spring=0.30, corner=0.17, c=(0, MOUTH["c"][1] + 0.005))
    grin = catmull(GRIN, 700, closed=True, dims=2)
    c = np.array([0.0, 0.298])
    ang = np.unwrap(np.arctan2(o[:, 1] - c[1], o[:, 0] - c[0]))
    i = polar_match(grin, c, ang)
    t, b = 0.026, 0.0045
    if q.hi:
        pr, _ = round_poly([(0.0, -0.004), (0.0, t), (1.0, t), (1.0, -0.004)], 0.0, 1)
        bs = np.linspace(0, math.pi / 2, 6)
        w = 0.10
        prof = [(0.0, -0.004)] + [(w * (1 - math.cos(x)), t - b + b * math.sin(x)) for x in bs]
        prof += [(0.30, t + 0.001), (0.5, t + 0.0015), (0.70, t + 0.001)]
        prof += [(1 - w * (1 - math.cos(x)), t - b + b * math.sin(x)) for x in bs[::-1]] + [(1.0, -0.004)]
    else:
        prof = [(0.0, -0.004), (0.02, t - b * 0.6), (0.14, t), (0.86, t), (0.98, t - b * 0.6), (1.0, -0.004)]
    g.strip(i, o, prof, s, mat=IRON, ring=True)
    if q.hi:
        for f in np.linspace(20, 160, 7):
            x, y = 0.150 * math.cos(math.radians(f)), 0.292 + 0.092 * math.sin(math.radians(f))
            g.dome(x, y, 0.0098, lambda a, b, h: s(a, b, h + t), n=16, rings=6, h=0.75, mat=IRON)
    # hinge knuckles
    for x in (-0.085, 0.085):
        a = np.linspace(x - 0.028, x + 0.028, q(2, 12))
        p = s(a, np.full(len(a), HINGE - 0.002), np.full(len(a), 0.017))
        g.tube(p, 0.0125, q(6, 24), up=(0, 0, 1), cap="flat", mat=BRASS)
    # two crooked teeth
    for (x, y, ln, w, tilt, d) in ((-0.050, 0.350, 0.056, 0.052, -9, -1), (0.047, 0.246, 0.054, 0.046, 11, 1)):
        tooth(g, q, lambda a, b, h: s(a, b, h), x, y, ln, w, tilt, d, 0.004, 0.0345)
    return g.edit(uneven)


def tooth(g, q, mapf, x, y, ln, w, tilt, d, h0, h1, mat=ENAMEL):
    """A chunky enamelled tooth: grows from (x, y) up (d 1) or down (d -1)."""
    n = q(8, 40)
    if q.hi:
        a = np.linspace(0, TAU, n, endpoint=False) + math.pi / n
        e = 0.42
        sx = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e
        sy = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e
        ts = np.concatenate([[0], np.linspace(0.06, 0.80, 16), 1 - 0.2 * (1 - np.sin(np.linspace(0.1, math.pi / 2, 9)))])
        sc = np.concatenate([[0.92], 0.92 + 0.10 * np.linspace(0, 1, 16) ** 0.8, 1.02 * np.cos(np.linspace(0.1, math.pi / 2, 9)) ** 0.55])
    else:
        sx = np.array([1, 0.72, -0.72, -1, -1, -0.72, 0.72, 1])
        sy = np.array([0.6, 1, 1, 0.6, -0.6, -1, -1, -0.6])
        ts = np.array([0, 0.80, 0.955, 1.0])
        sc = np.array([0.92, 1.02, 0.80, 0.0])
    c, s_ = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
    rows = []
    hm, hh = (h0 + h1) / 2, (h1 - h0) / 2
    for t, k in zip(ts, sc):
        u, v, h = sx * w / 2 * k, np.full(n, d * t * ln), hm + sy * hh * (k if k < 0.9 else 1)
        rows.append(mapf(x + u * c - v * s_, y + u * s_ + v * c, h))
    g.grid(np.array(rows), closed=True, mat=mat, flip=d > 0)


# ------------------------------------------------------------------ pipe
PIPE = [(0.0, 0.010, 0.716), (0.004, 0.010, 0.752), (0.020, 0.012, 0.790), (0.022, 0.013, 0.822), (0.000, 0.015, 0.858), (-0.014, 0.016, 0.884)]


def pipe(q):
    g = Geo()
    n = q(9, 72)
    if q.hi:
        p = catmull(PIPE, 150)
        t = np.linspace(0, 1, 150)
        r = 0.0455 + 0.0065 * np.exp(-((t - 0.44) / 0.030) ** 2) + 0.0065 * np.exp(-((t - 0.70) / 0.030) ** 2) + 0.007 * sstep(0.965, 0.99, t) + 0.006 * (1 - sstep(0.02, 0.06, t))
        r = r + 0.0016 * np.sin(t * 210) * sstep(0.46, 0.49, t) * (1 - sstep(0.65, 0.68, t))
    else:
        p = catmull(PIPE, 60)
        t = np.array([0, 0.40, 0.44, 0.48, 0.66, 0.70, 0.74, 0.95, 1.0])
        p = np.stack([np.interp(t, np.linspace(0, 1, 60), p[:, c]) for c in range(3)], 1)
        r = 0.0455 + np.array([0.004, 0, 0.0065, 0, 0, 0.0065, 0, 0.004, 0.007])
    g.tube(p, r, n, up=(0, 1, 0), cap="open", mat=[BLUED if x > 0.72 else IRON for x in t])
    # rim turned in at the mouth of the pipe
    a = np.linspace(0, TAU, n, endpoint=False)
    T = unit(p[-1] - p[-2])
    M = basis(T, (1, 0, 0))
    f = Flat(p[-1], M)
    g.grid(np.array([f(x * np.cos(a), x * np.sin(a), np.full(n, h)) for x, h in ((0.0525, 0.0), (0.043, 0.002), (0.040, -0.022), (0.0, -0.024))]), closed=True, mat=SOOT, dens=0.6)
    # dented rain cap on three legs
    M = basis(unit(A(-0.30, -0.16, 1.0)), (1, 0, 0))
    c = p[-1] + T * 0.026
    f = Flat(c, M)
    for k in range(3):
        w = k / 3 * TAU + 0.5
        p0, p1 = p[-1] + basis(T) @ A(0.047 * math.cos(w), 0.047 * math.sin(w), -0.010), f(np.array(0.050 * math.cos(w)), np.array(0.050 * math.sin(w)), np.array(0.006))
        g.tube(np.linspace(p0, p1, q(2, 8)), 0.0058, q(4, 14), cap="open", mat=IRON)

    def dents(P, ang, pr):
        P = P.copy()
        rr = np.hypot(P[..., 0], P[..., 1])
        P[..., 2] += sstep(0.03, 0.085, rr) * (0.008 * np.sin(2 * ang + 0.4) + 0.005 * np.sin(3 * ang + 2.0))
        return P

    g.lathe([(0.0, 0.004), (0.076, -0.004), (0.090, -0.003), (0.091, 0.004), (0.052, 0.021), (0.014, 0.034), (0.0, 0.036)], q(12, 96), M=M, c=c, r=[0, 0.003, 0.003, 0.003, 0.02, 0.008, 0], seg=q(1, 6), fn=dents)
    return g.edit(uneven)


# ------------------------------------------------------------------ one leg; all four are the same casting
def leg(q):
    """Built pointing along +X, foot on the ground."""
    g = Geo()
    k = [(0.150, 0, 0.222, 0.044), (0.206, 0, 0.214, 0.056), (0.252, 0, 0.172, 0.054), (0.264, 0, 0.120, 0.037), (0.255, 0, 0.076, 0.029), (0.262, 0, 0.044, 0.034)]
    p = catmull(k, q(7, 90))
    n = q(7, 48)

    def shape(a):
        # a soft ridge down the front, as on furniture
        w = 1 + 0.10 * np.cos(a) ** 3
        return np.cos(a) * w, np.sin(a)

    g.tube(p[:, :3], np.stack([p[:, 3] * 0.98, p[:, 3]], 1), n, up=(0.5, 0, 1), shape=shape, cap=("open", "open"), mat=IRON)
    # paw
    pr = [(0.0, 0.0), (0.038, 0.0), (0.050, 0.013), (0.046, 0.034), (0.030, 0.050)]
    g.lathe(pr, q(8, 60), c=(0.262, 0, 0), r=[0, 0.010, 0.012, 0.014, 0] if q.hi else 0, seg=6, fn=lambda P, a, pr: P * [1.05, 1.12, 1])
    # toes
    for a, l in ((-46, 0.92), (0, 1.0), (46, 0.92)):
        d = rz(a) @ A(1, 0, 0)
        b = A(0.262, 0, 0)
        kk = [(*(b + d * 0.026 + A(0, 0, 0.034)), 0.021), (*(b + d * 0.056 * l + A(0, 0, 0.032)), 0.0235), (*(b + d * 0.080 * l + A(0, 0, 0.016)), 0.0145)]
        t = catmull(kk, q(3, 36))
        g.tube(t[:, :3], t[:, 3], q(5, 28), up=(0, 0, 1), cap=("open", "round"), capseg=q(1, 8), mat=[IRON] * (len(t) - 1) + [BRASS] if not q.hi else [IRON if i < len(t) * 0.74 else BRASS for i in range(len(t))])
    if q.hi:
        # a leaf on the knee
        for a in (-1, 0, 1):
            t = np.linspace(0, 1, 20)
            c = catmull(k, 90)
            i = 26 + (t * 26).astype(int)
            base = c[i, :3] + unit(A(0.75, 0, 0.35)) * c[i, 3:4] * 0.93
            base[:, 1] += a * 0.022 * np.sin(t * math.pi * 0.7)
            g.tube(base, 0.003 + 0.0085 * np.sin(math.pi * t ** 0.8), 10, mat=IRON)
        for y in (-1, 1):
            g.dome(0, 0, 0.0085, Flat(A(0.206, y * 0.054, 0.206), basis(A(0, y, 0.2))), n=14, rings=5, mat=BRASS)
    v = g.verts()
    return g.edit(lambda v: np.concatenate([v[:, :2], np.maximum(v[:, 2:], 0.0)], 1))


def leg_place(k):
    """Turn and seat for leg k (3x3, offset)."""
    return rz(LEGS[k] - 90), A(0, 0, 0)


# ------------------------------------------------------------------ the fire behind
def fire(q):
    """Sheets behind the mouth and the eyes; each fills its own 0..1 square."""
    g = Geo()
    s = BODY
    n = 20
    o = arch(n=n, **MOUTH)
    c = np.array([0.0, MOUTH["c"][1] + MOUTH["h"] * 0.45])
    rows, uv = [], []
    for k, h in ((1.02, -0.066), (0.62, -0.056), (0.0, -0.050)):
        r = c + (o - c) * k
        rows.append(s(r[:, 0], r[:, 1], np.full(n, h)))
        uv.append(np.stack([np.clip(r[:, 0] / MOUTH["w"] + 0.5, 0, 1), np.clip((r[:, 1] - MOUTH["c"][1]) / MOUTH["h"], 0, 1)], 1))
    uv = np.array(uv)
    g.grid(np.array(rows), closed=True, mat=FIRE, uv=np.concatenate([uv, uv[:, :1]], 1))
    for k in ("L", "R"):
        c, M, e = eye_frame(k)
        r = e["r"] * 0.78
        t = np.linspace(0, TAU, 12, endpoint=False)
        f = Flat(c, M)
        rows = [f(x * r * np.cos(t), x * r * np.sin(t), np.full(12, -0.10 * e["r"])) for x in (1.0, 0.0)]
        uv = np.array([np.stack([0.5 + 0.5 * x * np.cos(t), 0.5 + 0.5 * x * np.sin(t)], 1) for x in (1.0, 0.0)])
        g.grid(np.array(rows), closed=True, mat=FIRE, uv=np.concatenate([uv, uv[:, :1]], 1))
    return g.edit(uneven)


# name, bone, builder
PARTS = [
    ("drum", "Body", drum), ("trim", "Body", trim), ("backvent", "Body", backvent), ("tail", "Body", tail), ("top", "Body", top),
    ("eyes", "Body", eyes), ("brows", "Body", brows), ("door", "Door", door), ("pipe", "Pipe", pipe), ("leg", "LegFL", leg),
]


def legs_from(g):
    """Four placed copies of the leg."""
    out = {}
    for k in LEGS:
        o = Geo().add(g)
        M, t = leg_place(k)
        out[k] = o.move(M, t)
    return out


def bones():
    """name: (parent, head, tail)"""
    up = lambda v: tuple(float(x) for x in v)
    hy = BODY(0.0, HINGE - 0.002, 0.017)
    ty = BODY(0.0, MOUTH["c"][1] + MOUTH["h"], 0.017)
    b = {
        "Root": (None, (0, 0, 0), (0, 0, 0.12)),
        "Body": ("Root", (0, 0, 0.20), (0, 0, 0.62)),
        "Door": ("Body", up(hy), up(ty)),
        "Pipe": ("Body", (0, 0.010, 0.716), PIPE[-1]),
    }
    for k in LEGS:
        M, t = leg_place(k)
        b["Leg" + k] = ("Body", up(M @ A(0.185, 0, 0.205)), up(M @ A(0.262, 0, 0.0)))
    return b


if __name__ == "__main__" or globals().get("CINDER_BUILD"):
    hi = bool(globals().get("CINDER_HI", False))
    sc = scene("cinder")
    wipe(sc, "cinder_")
    q = Q(hi)
    n = {}
    for name, bone, fn in PARTS:
        g = fn(q)
        if name == "leg":
            for k, o in legs_from(g).items():
                me = o.mesh("cinder_leg" + k)
                use_quick(me, "cinder")
                put(sc, "cinder_leg" + k, me)
            n[name] = g.tris() * 4
        else:
            me = g.mesh("cinder_" + name)
            use_quick(me, "cinder")
            put(sc, "cinder_" + name, me)
            n[name] = g.tris()
    g = fire(Q(False))
    me = g.mesh("cinder_fire")
    use_quick(me, "cinder")
    put(sc, "cinder_fire", me)
    n["fire"] = g.tris()
    n["total"] = sum(n.values())
    result = n
