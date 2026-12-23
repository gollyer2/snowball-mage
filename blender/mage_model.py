"""Builds every piece of the mage as mage_lib.Part (Blender axes, metres).

Run it with the system Python (numba) to refresh the pieces on disk:
    python mage_model.py            everything
    python mage_model.py hat cloak  only these builders
mage_view.py then puts the pieces into Blender.
"""
import sys, os, math, time, pickle
import numpy as np
sys.path.insert(0, r"D:\snowball-mage\blender")
from mage_lib import *
import mage_skel as K

pi = math.pi
FUR = {}       # tables of locks for the painter
VOLS = {}      # volumes for the painter
Z3 = V(0, 0, 1)


# ---------------------------------------------------------------- helpers

def flip(p):
    f = p.F
    p.F = np.where((f[:, 3] < 0)[:, None], f[:, [2, 1, 0, 3]], f[:, [3, 2, 1, 0]])
    return p


def orient(p, ref):
    """Turn faces so that normals point away from ref (a point, or one point per vertex)."""
    T = p.tris()
    n = np.cross(p.P[T[:, 1]] - p.P[T[:, 0]], p.P[T[:, 2]] - p.P[T[:, 0]])
    c = p.P[T].mean(1)
    r = np.asarray(ref, float)
    r = r[T].mean(1) if r.ndim == 2 and len(r) == len(p.P) else r
    return flip(p) if (n * (c - r)).sum() < 0 else p


def rim(P, N, t, u0, u1, v0, v1, k=2, puff=0.42):
    """Grid extended round its free borders down to the back side at depth t. Returns points and index maps."""
    nu, nv = P.shape[:2]
    prof = [(math.sin(a) * puff, 0.5 - 0.5 * math.cos(a)) for a in np.linspace(0, pi, k + 1)[1:]]
    iu, iv, lu, lv = list(range(nu)), list(range(nv)), [0] * nu, [0] * nv
    if u0:
        iu, lu = [0] * k + iu, list(range(k, 0, -1)) + lu
    if u1:
        iu, lu = iu + [nu - 1] * k, lu + list(range(1, k + 1))
    if v0:
        iv, lv = [0] * k + iv, list(range(k, 0, -1)) + lv
    if v1:
        iv, lv = iv + [nv - 1] * k, lv + list(range(1, k + 1))
    iu, iv, lu, lv = map(np.array, (iu, iv, lu, lv))
    I, J = np.meshgrid(iu, iv, indexing="ij")
    Lu, Lv = np.meshgrid(lu, lv, indexing="ij")
    L = np.maximum(Lu, Lv)
    Q, M = P[I, J], N[I, J]
    du, dv = unit(np.gradient(P, axis=0)), unit(np.gradient(P, axis=1))
    e = np.where((Lu > 0)[..., None], np.where((I == 0)[..., None], -du[I, J], du[I, J]), 0)
    e = e + np.where((Lv > 0)[..., None], np.where((J == 0)[..., None], -dv[I, J], dv[I, J]), 0)
    e = e - M * dot(e, M)[..., None]
    ln = np.linalg.norm(e, axis=-1, keepdims=True)
    e = np.where(ln > 1e-6, e / np.maximum(ln, 1e-9), 0)
    tab = np.array([(0, 0)] + prof)
    t = np.broadcast_to(np.asarray(t, float), (nu, nv))[I, J]
    return Q + e * (tab[L, 0] * t)[..., None] - M * (tab[L, 1] * t)[..., None], I, J, L


def grid_ref(C, n):
    return np.repeat(C[:, None], n, 1).reshape(-1, 3)


def axis_ref(P):
    """Points on the body axis at the height of each grid point."""
    return np.stack([0 * P[..., 0], 0 * P[..., 0], P[..., 2]], -1).reshape(-1, 3)


def tube(name, mat, c, s, r, n, up, sq=1.0, capped=False):
    """Round tube along curve c with radii r at s."""
    s, r = np.asarray(s, float), np.asarray(r, float)
    R = np.repeat(r[:, None], n + 1, 1)
    P = sweep(c, s, np.linspace(0, TAU, n + 1), lambda S, H: (R * np.cos(H), R * np.sin(H) * sq), up)
    C = c.at(s)
    if capped:
        P = np.concatenate([np.repeat(C[:1, None], n + 1, 1), P, np.repeat(C[-1:, None], n + 1, 1)], 0)
        C = np.concatenate([C[:1], C, C[-1:]])
        s = np.concatenate([s[:1], s, s[-1:]])
    p = sheet(name, mat, P)
    p.attr["pq"] = np.stack([np.repeat(s[:, None] * c.len, n + 1, 1), np.repeat(np.linspace(0, TAU, n + 1)[None], len(s), 0) * float(r.max())], -1).reshape(-1, 2)
    return orient(p, grid_ref(C, n + 1))


def spine_w(P):
    z = P[:, 2]
    a = sstep(K.SPINE_Z - 0.075, K.SPINE_Z + 0.075, z)
    b = sstep(K.CHEST_Z - 0.075, K.CHEST_Z + 0.075, z)
    c = sstep(K.NECK_Z - 0.03, K.NECK_Z + 0.05, z)
    d = sstep(K.HEAD_Z - 0.04, K.HEAD_Z + 0.05, z)
    return {"Hips": 1 - a, "Spine": a * (1 - b), "Chest": b * (1 - c), "Neck": c * (1 - d), "Head": d}


def add_w(*pairs):
    """Sum of weight dictionaries, each scaled."""
    o = {}
    for w, W in pairs:
        for k, v in W.items():
            o[k] = o.get(k, 0) + w * v
    return o


def chain_w(f, names):
    """Linear blend along a chain; f = 0 at the start of the first bone, 1 at its end."""
    n = len(names)
    g = np.clip(np.asarray(f, float) - 0.5, 0, n - 1)
    i = np.minimum(g.astype(int), n - 2)
    t = g - i
    return {names[k]: np.where(i == k, 1 - t, 0) + np.where(i + 1 == k, t, 0) for k in range(n)}


# ---------------------------------------------------------------- coat

_z = [0.35, 0.44, 0.53, 0.61, 0.668, 0.73, 0.81, 0.91, 1.01, 1.080, 1.125, 1.160, 1.200]
_a = [.356, .334, .306, .282, .264, .277, .280, .268, .246, .212, .166, .124, .102]
_f = [.330, .310, .284, .260, .246, .262, .262, .232, .190, .152, .124, .104, .094]
_b = [.304, .286, .260, .230, .204, .208, .203, .190, .170, .148, .124, .104, .094]
ca, cf, cb = pchip(_z, _a), pchip(_z, _f), pchip(_z, _b)
ZW = 0.668                                             # height of the waist


def coat_ring(z, ph, off=0.0):
    """Surface of coat and skirt. ph: 0 = front, +90 degrees = left."""
    z, ph = np.broadcast_arrays(np.asarray(z, float), np.asarray(ph, float))
    c, s = np.cos(ph), np.sin(ph)
    a = ca(z) + off
    b = np.where(c > 0, cf(z), cb(z)) + off
    e = 2.25
    k = (np.abs(c)**e + np.abs(s)**e)**(-1 / e)
    return np.stack([a * s * k, -b * c * k, z], -1)


def coat_push(P, off):
    """Move points out of the coat."""
    ph = np.arctan2(P[..., 0], -P[..., 1])
    Q = coat_ring(np.clip(P[..., 2], 0.35, 1.20), ph, off)
    r0, r1 = np.hypot(P[..., 0], P[..., 1]), np.hypot(Q[..., 0], Q[..., 1])
    m = np.maximum(r1 / np.maximum(r0, 1e-6), 1)
    return P * np.stack([m, m, np.ones_like(m)], -1)


QC, QH = 0.0845, 0.088                                 # quilt cell: width (of 20 round the body) and height


def coat():
    out = []
    ph = np.linspace(-pi, pi, 33)
    z = np.concatenate([np.linspace(0.640, 1.04, 11), [1.075, 1.105, 1.135, 1.165, 1.195]])
    Pp, Z = np.meshgrid(ph, z, indexing="ij")
    p = sheet("coat", "coat", wobble(coat_ring(Z, Pp)))
    p.attr["pq"] = np.stack([Pp * 20 * QC / TAU, Z - ZW], -1).reshape(-1, 2)
    orient(p, axis_ref(p.P.reshape(Z.shape + (3,))))
    W = spine_w(p.P)
    sh = 0.5 * sstep(0.10, 0.21, np.abs(p.P[:, 0])) * sstep(0.97, 1.07, p.P[:, 2])
    L = p.P[:, 0] > 0
    W = {k: v * (1 - sh) for k, v in W.items()}
    W["ShoulderL"], W["ShoulderR"] = sh * L, sh * ~L
    out.append(p.weigh(W))

    # skirt: a thick sheet, split at the front
    gap = 0.045
    ph = np.concatenate([np.linspace(gap, pi / 2, 10)[:-1], np.linspace(pi / 2, 3 * pi / 2, 16)[:-1], np.linspace(3 * pi / 2, TAU - gap, 10)])
    z = np.linspace(0.676, 0.384, 9)
    Pp, Z = np.meshgrid(ph, z, indexing="ij")
    open_ = np.exp(-(np.minimum(Pp, TAU - Pp) / 0.35)**2) * sstep(0.64, 0.385, Z)
    sgn = np.where(Pp < pi, 1, -1)
    fold = 0.015 * np.cos(Pp * 7 + 0.6) * sstep(0.62, 0.40, Z) + 0.008 * np.cos(Pp * 11 + 1.7) * sstep(0.56, 0.385, Z)
    P = coat_ring(Z, Pp + sgn * open_ * 0.20, 0.005 + fold)       # the two flaps fall apart towards the hem
    P[..., 2] += 0.010 * np.sin(Pp * 3 + 0.8) * sstep(0.55, 0.385, Z) - 0.012 * open_
    P = wobble(P)
    ref = np.stack([0 * Z, 0 * Z, Z], -1)
    N = grid_normals(P)
    N = -N if (N * (P - ref)).sum() < 0 else N
    t = 0.020
    Q, I, J, L_ = rim(P, N, t, True, True, False, True)
    p = sheet("skirt", "coat", Q)
    p.attr["pq"] = np.stack([Pp[I, J] * 20 * QC / TAU, Z[I, J] - ZW], -1).reshape(-1, 2)
    p.attr["edge"] = (L_ > 0).astype(float).reshape(-1)
    p.attr["hem"] = (Z[I, J] - 0.384).reshape(-1)
    p.attr["slit"] = (np.minimum(Pp[I, J], TAU - Pp[I, J]) * 0.27).reshape(-1)
    orient(p, ref[I, J].reshape(-1, 3))
    a = sheet("skirt_in", "coat_in", P - N * t)
    a.attr["pq"] = np.stack([Pp * 20 * QC / TAU, Z - ZW], -1).reshape(-1, 2)
    flip(orient(a, ref.reshape(-1, 3)))
    a.density = 0.35
    p.weigh(skirt_w(Pp[I, J].ravel(), Z[I, J].ravel()))
    a.weigh(skirt_w(Pp.ravel(), Z.ravel()))
    return out + [p, a]


def skirt_w(ang, z):
    f = (ang % TAU) / (TAU / 8)
    i = np.floor(f).astype(int)
    t = f - i
    t = 0.7 * t + 0.3 * t * t * (3 - 2 * t)
    top = sstep(K.SKIRT_Z[0] + 0.022, K.SKIRT_Z[0] - 0.045, z)
    low = sstep(K.SKIRT_Z[1] + 0.065, K.SKIRT_Z[1] - 0.065, z)
    W = {"Hips": 1 - top}
    for c in range(8):
        w = np.where(i % 8 == c, 1 - t, 0) + np.where((i + 1) % 8 == c, t, 0)
        W[f"Skirt{c}_0"] = w * top * (1 - low)
        W[f"Skirt{c}_1"] = w * top * low
    return W


def belt():
    out = []
    ph = np.linspace(-pi, pi, 33)
    prof = [(-0.004, -0.041), (0.010, -0.0385), (0.0150, -0.029), (0.0160, 0.0), (0.0150, 0.029), (0.010, 0.0385), (-0.004, 0.041)]
    z0 = ZW - 0.004 - 0.012 * np.cos(ph)
    P = wobble(np.stack([coat_ring(z0 + dz, ph, o + 0.007) for o, dz in prof], 1))
    p = sheet("belt", "leather", P)
    p.attr["pq"] = np.stack([np.repeat(ph[:, None] * 0.27, len(prof), 1), np.repeat(np.array([d for _, d in prof])[None], len(ph), 0)], -1).reshape(-1, 2)
    p.info["half"] = 0.039
    out.append(orient(p, axis_ref(P)).weigh({"Hips": 1}))
    # loose end that comes out of the buckle and hangs
    c = Curve([coat_ring(ZW - 0.012, -0.14, 0.024), coat_ring(ZW - 0.014, -0.34, 0.029), coat_ring(ZW - 0.040, -0.52, 0.034), coat_ring(ZW - 0.090, -0.62, 0.040), coat_ring(ZW - 0.158, -0.655, 0.048)])
    s = np.linspace(0, 1, 11)
    C, T = c.at(s), c.tan(s)
    Nn = unit(C * V(1, 1, 0))
    B = unit(np.cross(T, Nn))
    Nn = np.cross(B, T)
    w = 0.030 * np.where(s > 0.84, np.sqrt(np.maximum(1 - ((s - 0.84) / 0.165)**2, 0.02)), 1)
    sec = [(-1, 0), (-0.86, 0.0070), (0.86, 0.0070), (1, 0), (0.86, -0.004), (-0.86, -0.004), (-1, 0)]
    P = np.stack([C + B * (w * a)[:, None] + Nn * b for a, b in sec], 1)
    p = sheet("belt_end", "leather", wobble(P))
    p.attr["pq"] = np.stack([np.repeat(s[:, None] * c.len, 7, 1), np.stack([w * a for a, _ in sec], 1)], -1).reshape(-1, 2)
    p.info["half"] = 0.030
    orient(p, grid_ref(C, 7))
    out.append(p.weigh(add_w((0.45, {"Hips": np.ones(len(p.P))}), (0.55, skirt_w(np.arctan2(p.P[:, 0], -p.P[:, 1]), p.P[:, 2])))))
    out += buckle("belt_buckle", coat_ring(ZW - 0.014, 0.0, 0.029), V(1, 0, 0), V(0, 0.10, 1), 0.066, 0.056, 0.0115, {"Hips": 1}, n=20, nr=6)
    a = coat_ring(ZW - 0.018, -0.37, 0.034)
    n = unit(a * V(1, 1, 0))
    out.append(strap_loop("belt_loop", a, unit(np.cross(Z3, n)), Z3, n, 0.0130, 0.047, 0.006, {"Hips": 1}))
    return out


def ring_tube(name, mat, C, X, Y, prof, r, nr=5, n=16):
    """Tube of radius r along a closed plane curve prof(angle) -> (x, y)."""
    th = np.linspace(0, TAU, 33)
    c = Curve(np.array([C + X * x + Y * y for x, y in [prof(t) for t in th[:-1]]]), closed=True)
    return tube(name, mat, c, np.linspace(0, 1, n + 1), np.full(n + 1, r), nr, np.cross(X, Y))


def buckle(name, C, X, Y, a, b, r, W, prong=True, n=12, nr=5):
    X, Y = unit(X), unit(Y - X * (Y @ unit(X)))
    Z = np.cross(X, Y)

    def prof(t):
        c, s = math.cos(t), math.sin(t)
        k = (abs(c)**4.5 + abs(s)**4.5)**(-1 / 4.5)
        return a * c * k, b * s * k
    out = [ring_tube(name, "brass", C, X, Y, prof, r, nr, n).weigh(W)]
    if prong:
        c = Curve([C - X * (a - 0.002) + Z * 0.004, C - X * a * 0.3 + Z * r * 1.25, C + X * a * 0.5 + Z * r * 1.2, C + X * (a + 0.004) + Z * r * 0.9])
        s = np.linspace(0, 1, 5)
        out.append(tube(name + "_pin", "brass", c, s, r * 0.62 * (1.12 - 0.3 * s), 5, Z, capped=True).weigh(W))
    return out


def strap_loop(name, C, X, Y, Z, hw, hh, t, W, mat="leather"):
    """A small keeper: rounded bar of half width hw along X, half height hh along Y, standing t off."""
    prof = [(-hh * 1.02, -t), (-hh * 1.04, t * .4), (-hh * .9, t), (hh * .9, t), (hh * 1.04, t * .4), (hh * 1.02, -t)]
    cols = [(-hw, -t), (-hw, t * .1), (-hw * .7, t * .5), (hw * .7, t * .5), (hw, t * .1), (hw, -t)]
    P = np.array([[C + X * x + Y * y + Z * (z + dz) for y, z in prof] for x, dz in cols])
    p = sheet(name, mat, P)
    p.info["half"] = hw * 3
    return orient(p, C - Z * t * 3).weigh(W)


def toggles():
    out = []
    for i, z in enumerate((1.028, 0.942, 0.856, 0.770)):
        C = coat_ring(z, 0.0, 0.009)
        n = unit(coat_ring(z, 0.0, 1.0) - coat_ring(z, 0.0, 0.0) + V(0, 0, (cf(z + 0.02) - cf(z - 0.02)) / 0.04 * -1.0))
        for sg in (1, -1):                              # cords: a loop on each side
            pts = [coat_ring(z + 0.0100 * math.sin(a) + 0.003 * sg, sg * (0.050 + 0.032 * math.cos(a)) / 0.235, 0.0050) for a in np.linspace(0, TAU, 9)[:-1]]
            p = tube(f"cord{i}{'LR'[sg < 0]}", "cord", Curve(pts, closed=True), np.linspace(0, 1, 11), np.full(11, 0.0046), 4, n)
            if i or sg < 0:
                p.share = "cord0L"
            out.append(p.weigh(spine_w(p.P)))
        c = Curve([C + V(-0.038, -0.006, 0.004), C + V(-0.012, -0.0120, -0.001), C + V(0.014, -0.0120, 0.0), C + V(0.039, -0.006, 0.006)])
        p = tube(f"peg{i}", "horn", c, [.0, .10, .28, .50, .72, .90, 1], [.0060, .0100, .0118, .0088, .0120, .0098, .0058], 7, n, capped=True)
        if i:
            p.share = "peg0"
        out.append(p.weigh(spine_w(np.repeat(C[None], len(p.P), 0))))
    z = np.linspace(0.700, 1.112, 11)                   # the overlapping front edge
    x = np.array([(-0.023, 0.001), (-0.0205, 0.0062), (0.0, 0.0070), (0.0205, 0.0062), (0.023, 0.001)])
    P = np.stack([coat_ring(z, xx / 0.235, o) for xx, o in x], 1)
    p = sheet("placket", "coat_trim", wobble(P))
    p.attr["pq"] = np.stack([np.repeat(z[:, None], 5, 1), np.repeat(x[None, :, 0], 11, 0)], -1).reshape(-1, 2)
    out.append(orient(p, V(0, 0, 0.9)).weigh(spine_w(p.P)))
    return out


def pouch():
    out = []
    ang = 0.88
    C = coat_ring(ZW - 0.076, ang, 0.050)
    n = unit(C * V(1, 1, 0) + V(0, 0, -0.10))
    x = unit(np.cross(Z3, n))
    y = np.cross(n, x)
    R = np.stack([x, y, n])
    v = Vol(C - 0.115, C + 0.115, 0.0035)
    v.add(lambda P: sd_box(P, C, (0.060, 0.055, 0.032), 0.026, R))
    v.add(lambda P: sd_ell(P, C + n * 0.014 - y * 0.014, (0.056, 0.046, 0.036), R), 0.02)
    p = from_volume("pouch", "leather", v, 220, dirs=[n, -n, x, -x, y, -y])
    p.info["half"] = 1.0
    out.append(p.weigh({"Hips": 1}))
    P = []
    for a in np.linspace(-1, 1, 9):                     # flap
        w = 0.061 * (1 - 0.05 * abs(a))
        e = 1 - 0.55 * abs(a)**2.4
        row = [C + y * yy + n * (zz - 0.007 * a * a) + x * a * w for yy, zz in [(0.032, -0.034), (0.055, -0.018), (0.0595, 0.006), (0.048, 0.034), (0.024, 0.0500)]]
        row += [C + y * (0.026 - 0.054 * e) + n * (0.0550 - 0.006 * a * a) + x * a * w * 0.97, C + y * (0.023 - 0.058 * e) + n * (0.0465 - 0.006 * a * a) + x * a * w * 0.95]
        P.append(row)
    p = sheet("pouch_flap", "leather", wobble(np.array(P)))
    p.attr["pq"] = p.uv - p.uv.mean(0)
    p.info["half"] = 1.0
    out.append(orient(p, C - n * 0.05).weigh({"Hips": 1}))
    bc = C + y * -0.022 + n * 0.057
    b = Vol(bc - 0.022, bc + 0.022, 0.003)
    b.add(lambda P: sd_ell(P, bc, (0.013, 0.013, 0.009), R))
    out.append(from_volume("pouch_stud", "brass", b, 48, dirs=[n, x, -x, y, -y]).weigh({"Hips": 1}))
    for sg in (-1, 1):
        a = coat_ring(ZW - 0.012, ang + sg * 0.13, 0.024)
        nn = unit(a * V(1, 1, 0))
        out.append(strap_loop(f"pouch_loop{sg}", a, unit(np.cross(Z3, nn)), Z3, nn, 0.012, 0.050, 0.006, {"Hips": 1}))
    return out


def icicles():
    """A small bundle of icicles tied to the belt with a cord."""
    out = []
    ang = -1.02
    C = coat_ring(ZW - 0.052, ang, 0.042)
    n = unit(C * V(1, 1, 0))
    x = unit(np.cross(Z3, n))
    for i, (dx, dn, L, w, tx) in enumerate([(-0.028, 0.000, 0.110, 0.0135, -0.10), (0.000, 0.013, 0.160, 0.0160, 0.02), (0.029, 0.002, 0.126, 0.0140, 0.12), (0.012, -0.010, 0.090, 0.0110, 0.05), (-0.014, 0.018, 0.084, 0.0105, -0.05)]):
        a = C + x * dx + n * dn + V(0, 0, 0.012)
        d = unit(V(0, 0, -1) + x * tx + n * 0.10 * (dn > 0.01))
        rad = np.array([0.3, 0.9, 1.0, 0.84, 0.66, 0.34, 0.03]) * w * (1 + 0.10 * np.sin(np.arange(7) * 2.3 + i))
        p = tube(f"icicle{i}", "ice", Curve([a, a + d * L * .4 + x * tx * 0.01, a + d * L]), [0, 0.04, 0.18, 0.40, 0.64, 0.86, 1.0], rad, 6, n)
        out.append(p.weigh(add_w((0.5, {"Hips": np.ones(len(p.P))}), (0.5, skirt_w(np.full(len(p.P), ang), p.P[:, 2])))))
    c = Curve([C + x * 0.039 * math.cos(a) + n * (0.004 + 0.028 * math.sin(a)) + V(0, 0, -0.012 + 0.003 * math.cos(a)) for a in np.linspace(0, TAU, 9)[:-1]], closed=True)
    out.append(tube("icicle_cord", "cord", c, np.linspace(0, 1, 13), np.full(13, 0.0085), 5, n, 1.35).weigh({"Hips": 0.6, "Skirt7_0": 0.4}))
    c = Curve([C + n * 0.004 + V(0, 0, -0.01), C + n * 0.012 + V(0, 0, 0.03), coat_ring(ZW + 0.010, ang, 0.029), coat_ring(ZW + 0.046, ang, 0.012)])
    out.append(tube("icicle_strap", "leather", c, np.linspace(0, 1, 6), np.full(6, 0.0060), 5, n, 2.2).weigh({"Hips": 1}))
    out[-1].info["half"] = 1.0
    return out


def sleeve(side):
    S, E, W_ = (K.SL, K.EL, K.WL) if side == "L" else (K.SR, K.ER, K.WR)
    u1, u2 = unit(E - S), unit(W_ - E)
    k = 0.055
    c = Curve([S - u1 * 0.002, S + u1 * 0.07, E - u1 * k, E + (u2 - u1) * 0.010, E + u2 * k, W_ - u2 * 0.05, W_ + u2 * 0.004])
    L = c.len
    cap = [(-0.0765, 0.004), (-0.066, 0.040), (-0.042, 0.064), (-0.016, 0.0765)]       # round shoulder, then the tube
    d = np.linspace(0.010, L, 19)
    rad = pchip([0, 0.05, 0.12, 0.19, 0.225, 0.29, 0.35, 0.39, 0.43], [0.0790, 0.0805, 0.0765, 0.0720, 0.0715, 0.0715, 0.0680, 0.0620, 0.0570])(d)
    rad = rad + 0.0050 * np.cos((d - 0.028) / (QH * 0.82) * TAU)                       # padded rolls
    th = np.linspace(0, TAU, 15)
    T, N, B = c.frames(np.clip(d / L, 0, 1), V(0, -1, 0))
    C = c.at(np.clip(d / L, 0, 1))
    P = C[:, None] + rad[:, None, None] * (np.cos(th)[None, :, None] * N[:, None] + np.sin(th)[None, :, None] * B[:, None])
    top = np.array([[S + u1 * a + r * (math.cos(t) * N[0] + math.sin(t) * B[0]) for t in th] for a, r in cap])
    P = np.concatenate([top, P], 0)
    dd = np.concatenate([[a for a, _ in cap], d])
    p = sheet("sleeve" + side, "coat", wobble(P))
    D = np.repeat(dd[:, None], len(th), 1)
    p.attr["pq"] = np.stack([np.repeat(th[None], len(dd), 0) * 6 * QC / TAU, D], -1).reshape(-1, 2)
    p.info["sleeve"] = True
    if side == "R":
        p.share = "sleeveL"
    orient(p, grid_ref(np.concatenate([np.repeat(S[None], len(cap), 0), C]), len(th)))
    D = D.ravel()
    up = sstep(-0.055, 0.060, D)
    lo = sstep(K.UPPER - 0.062, K.UPPER + 0.062, D)
    ha = sstep(K.UPPER + K.LOWER - 0.035, K.UPPER + K.LOWER + 0.02, D) * 0.6
    return [p.weigh({"Shoulder" + side: 1 - up, "UpperArm" + side: up * (1 - lo), "LowerArm" + side: up * lo * (1 - ha), "Hand" + side: up * lo * ha})]


# ---------------------------------------------------------------- mittens

HS = 1.06                                              # mittens are modelled a little smaller and scaled


def mitten(side):
    """Built in hand space: x towards the thumb, y along the hand, z out of the back of the hand."""
    M, W0 = K.hand_axes(side)
    closed = side == "R"
    gy, gz = K.GRIP_LOCAL[1] / HS, K.GRIP_LOCAL[2] / HS
    v = Vol((-0.085, -0.055, -0.125), (0.105, 0.215, 0.065), 0.0030)
    v.add(lambda P: sd_cone(P, (0, -0.045, 0), (0, 0.02, 0), 0.046, 0.045))
    v.add(lambda P: sd_box(P, V(0.000, 0.045, 0.003), (0.056, 0.052, 0.035), 0.030), 0.03)
    v.add(lambda P: sd_ell(P, V(0.0, 0.055, 0.012), (0.056, 0.054, 0.032)), 0.02)
    if closed:
        Rm, t = 0.0515, 0.0215

        def fist(P):                                    # fingers wrapped round the shaft
            y, z = P[1] - gy, P[2] - gz
            r = np.sqrt(y * y + z * z)
            a0, a1 = 0.10, 3.75
            da = (np.arctan2(y, z) - (a0 + a1) / 2 + pi) % TAU - pi
            over = np.maximum(np.abs(da) - (a1 - a0) / 2, 0) * r
            taper = 1 - 0.18 * np.clip((da + 1.8) / 3.6, 0, 1)
            q1 = np.abs(r - Rm) - t * taper * 0.55
            q2 = np.abs(P[0] + 0.002) - 0.052 * taper * 0.76
            return np.sqrt(np.maximum(q1, 0)**2 + np.maximum(q2, 0)**2 + over**2) + np.minimum(np.maximum(q1, q2), 0) - t * 0.62
        v.add(fist, 0.018)
        v.add(lambda P: sd_cone(P, V(0.030, 0.020, -0.010), V(0.059, 0.045, -0.040), 0.027, 0.0255), 0.022)
        v.add(lambda P: sd_cone(P, V(0.059, 0.045, -0.040), V(0.049, 0.066, -0.081), 0.0255, 0.0225), 0.006)
        v.add(lambda P: sd_cone(P, V(0.049, 0.066, -0.081), V(0.030, 0.080, -0.098), 0.0225, 0.0190), 0.006)
        v.cut(lambda P: np.sqrt((P[1] - gy)**2 + (P[2] - gz)**2) - 0.0295 + 0.0 * P[0], 0.004)
    else:
        pts = [V(0, 0.080, 0.004), V(0, 0.115, -0.006), V(-0.002, 0.146, -0.026), V(-0.004, 0.166, -0.050)]
        w, t = [0.055, 0.054, 0.049, 0.038], [0.032, 0.030, 0.027, 0.023]
        for i in range(3):
            for f in np.linspace(0, 1, 5):
                c, d = mix(pts[i], pts[i + 1], f), unit(pts[i + 1] - pts[i])
                R = np.stack([V(1, 0, 0), d, np.cross(V(1, 0, 0), d)])
                v.add(lambda P, c=c, R=R, a=mix(w[i], w[i + 1], f), b=mix(t[i], t[i + 1], f): sd_ell(P, c, (a, 0.030, b), R), 0.012)
        v.add(lambda P: sd_cone(P, V(0.028, 0.022, -0.006), V(0.066, 0.054, -0.014), 0.028, 0.0265), 0.022)
        v.add(lambda P: sd_cone(P, V(0.066, 0.054, -0.014), V(0.089, 0.088, -0.026), 0.0265, 0.0205), 0.010)
    v.blur(1)
    p = from_volume("mitten" + side, "mitten", v, 820 if closed else 700, dirs=[(0, 0, 1), (0, 0, -1), (1, 0, 0.2), (-1, 0, 0), (0, 1, 0)], small=14)
    L = p.P.copy()
    p.attr["hand"] = L
    p.info["closed"] = closed
    VOLS["mitten" + side] = v
    v.frame = (M * HS, W0)
    x, y, z = L.T
    a, b = V(0.030, 0.028, -0.010), V(0.091, 0.090, -0.027)
    if closed:
        ang = np.arctan2(y - gy, z - gz) % TAU
        r = np.hypot(y - gy, z - gz)
        th = sstep(0.030, 0.046, x) * sstep(-0.004, -0.03, z)
        fi = np.where(r > 0.02, sstep(0.5, 1.3, np.where(ang > 5.2, 0, ang)), 0) * (1 - th)
        fi = np.where((y < 0.035) & (z > -0.06), 0, fi)
    else:
        t = np.clip((L - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
        th = sstep(0.042, 0.027, np.linalg.norm(L - (a + (b - a) * t[:, None]), axis=1)) * sstep(0.02, 0.45, t) * sstep(0.044, 0.060, x)
        fi = sstep(0.072, 0.112, y) * (1 - th)
    lo = (1 - sstep(-0.045, -0.005, y)) * 0.6
    p.weigh({"LowerArm" + side: lo, "Hand" + side: np.maximum(1 - fi - th - lo, 0), "Fingers" + side: fi, "Thumb" + side: th})
    return [p.move(M * HS, W0)]


# ---------------------------------------------------------------- fur trims

FURV = 8                                               # painted variants of a lock; patch FURV is the roll underneath
FURL = 3                                               # the same set again in more shade, for locks that sit deep
FURN = FURV * 25 + 18                                  # points of one set

_RT = np.array([0.0, 0.30, 0.62, 0.85, 1.0])           # rings of a lock

_RC = np.array([0.0, 0.27, 0.50, 0.73, 1.0])           # columns of its painted patch

def furatlas():
    """Flat patches that only hold the paint of all fur: the locks and the roll share them. Never drawn."""
    P, F, uv, isl, pq, base = [], [], [], [], [], 0
    for k in range(FURL * (FURV + 1)):
        v = k % (FURV + 1)
        w, L = (0.075, 0.165) if v < FURV else (0.30, 0.17)
        U, T = np.meshgrid(_RC if v < FURV else np.linspace(0, 1, 9), _RT if v < FURV else np.array([0.0, 1.0]), indexing="ij")
        n = U.size
        uv.append(np.stack([U * w, T * L], -1).reshape(-1, 2))
        pq.append(np.stack([U * 2 - 1, T], -1).reshape(-1, 2))
        P.append(np.stack([U * w + k * 0.4, 0 * U, T * L], -1).reshape(-1, 3))
        F.append(grid_faces(*U.shape) + base)
        isl.append(np.full(n, k))
        base += n
    p = Part("furatlas", "fur", np.concatenate(P), np.concatenate(F), np.concatenate(uv), np.concatenate(isl))
    p.attr["pq"] = np.concatenate(pq)
    p.attr["variant"] = p.isl.astype(float)
    p.density = 1.55
    p.obj = ""
    return [p.weigh({"Root": 1})]


_lw = pchip([0, 0.12, 0.30, 0.62, 0.85, 1.0], [0.66, 0.90, 1.0, 0.76, 0.36, 0.0])
_lh = pchip([0, 0.12, 0.30, 0.62, 0.85, 1.0], [0.62, 0.92, 1.0, 0.78, 0.40, 0.0])
SOFT = 0.80                                            # how much the light on a clump follows the roll it lies on


def circle_frame(C, X, Y, a, b=None):
    """Closed path round a centre in the plane X, Y; up = X x Y."""
    b = b or a
    Z = np.cross(X, Y)

    def f(s):
        t = np.asarray(s) * TAU
        O = np.cos(t)[:, None] * X + np.sin(t)[:, None] * Y
        P = C + a * np.cos(t)[:, None] * X + b * np.sin(t)[:, None] * Y
        return P, -np.sin(t)[:, None] * X + np.cos(t)[:, None] * Y, O, np.repeat(Z[None], len(t), 0)
    return f


def lock_mesh(name, locks, five=True, under=True):
    """Every lock as a curved, pointed, slightly flattened horn. The root is open, it sits inside the roll.
    under=False leaves out the side that lies on the fur below."""
    sec = [(-1.0, 0.0, 0), (-0.52, 0.84, 1), (0.52, 0.84, 3), (1.0, 0.0, 4), (0.0, -0.55, 2)] if five else [(-1.0, 0.0, 0), (0.0, 1.0, 2), (1.0, 0.0, 4), (0.0, -0.55, 2)]
    sec = sec if under else sec[:-1]
    m = len(sec)
    sx, sy, sc = (np.array([q[k] for q in sec]) for k in range(3))
    nx, ny = sx * 0.62, np.where(sy > -0.1, sy + 0.12, sy * 1.6 + 0.10)       # rounder than the corners are
    P, N, vid, F, at = [], [], [], [], []
    rings = _RT if five else _RT[[0, 1, 2, 4]]
    col = {float(t): i for i, t in enumerate(_RT)}
    for k, q in enumerate(locks):
        t0 = np.linspace(0, 1, len(q.P))
        C, W, H = (np.stack([np.interp(rings, t0, a[:, j]) for j in range(3)], 1) for a in (q.P, q.Wd, q.Nd))
        W, H = unit(W), unit(H)
        T = unit(np.stack([np.interp(rings, t0, g) for g in np.gradient(q.P, axis=0).T], 1))
        rw, rn = np.interp(rings, t0, q.rw), np.interp(rings, t0, q.rn)
        rw[-1] = rn[-1] = 0
        X = C[:, None] + W[:, None] * (sx * rw[:, None])[..., None] + H[:, None] * (sy * rn[:, None])[..., None]
        M = unit(W[:, None] * nx[None, :, None] + H[:, None] * ny[None, :, None])
        lean = np.interp(rings, _RT, [0.0, 0.06, 0.14, 0.26, 0.50])
        M = unit(M + T[:, None] * lean[:, None, None])
        R = unit(np.stack([np.interp(rings, t0, q.R[:, j]) for j in range(3)], 1))
        w = np.where(sy < -0.1, 0.25, SOFT)[None, :, None]
        M = unit(M * (1 - w) + R[:, None] * w)
        b = k * len(rings) * m
        for r in range(len(rings) - 1):
            for j in range(m if under else m - 1):
                j2 = (j + 1) % m
                a = [b + r * m + j, b + r * m + j2, b + (r + 1) * m + j2, b + (r + 1) * m + j]
                F.append(a if r < len(rings) - 2 else a[:3] + [-1])
        P.append(X.reshape(-1, 3))
        N.append(M.reshape(-1, 3))
        v = q.id % FURV
        vid.append(np.array([[v * 25 + c * 5 + col[float(t)] for c in sc] for t in rings]).ravel())
        rnd = math.sin(q.id * 12.9898 + len(locks)) * 43758.5453 % 1.0
        at.append(np.stack([np.repeat(rings, m), np.tile(sy, len(rings)), np.full(m * len(rings), rnd * 2 - 1)], 1))
    P, F = np.concatenate(P), np.array(F)
    p = Part(name, "fur", P, F, np.zeros((len(P), 2)))
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    p.N = np.concatenate(N)
    if (n * (p.N[F[:, 0]] + p.N[F[:, 1]] + p.N[F[:, 2]])).sum() < 0:
        flip(p)
    at = np.concatenate(at)
    p.attr["vid"], p.attr["lock"], p.attr["under"], p.attr["rnd"] = np.concatenate(vid).astype(float), at[:, 0], (at[:, 1] < 0).astype(float), at[:, 2]
    p.info["per"] = len(rings) * m
    p.share = "furatlas"
    return p


def fur_roll(name, frame, length, rows, R, seed, closed=True, nc=40, nt=8, size=None, side=True):
    """A roll of fur along a path: a plain tube, and over it rows of broad pointed clumps that overlap like roof tiles.
    frame(s) -> centre, tangent, out, up. Each row: n clumps, a0 -> a1 degrees round the section (0 = out, 90 = up),
    W, H size of a clump, shift metres along the path, tip: how far the end stands off, fall: how far it sinks.
    side: every clump gets a smaller second point beside it."""
    r = np.random.default_rng(seed)
    size = size or (lambda s: 1.0)
    out = []
    for ri, q in enumerate(rows):
        big, small = [], []
        n = q["n"]
        for i in range(n):
            j = r.uniform(-1, 1, 12)
            s0 = (i + q.get("off", 0.5 * (ri % 2)) + 0.15 * j[0]) / n if closed else (i + 0.5 + 0.15 * j[0]) / n
            vary = (1.14, 0.90, 1.0)[(i * 2 + ri) % 3] * (1 + 0.08 * j[1])
            sz = size(s0 % 1.0)
            yaw = q["shift"] * (1 + 0.5 * j[5]) + 0.22 * q["W"] * j[3]
            sg = 1 if j[10] > 0 else -1
            for k, (ds, fl, fw, fh, lift) in enumerate([(0.0, 1.0, 1.0, 1.0, 0.0)] + ([(0.36 * sg, 0.74 + 0.10 * j[11], 0.60, 0.80, 0.10)] if side else [])):
                t = np.linspace(0, 1, 13)
                f = vary * fl
                a = np.radians(q["a0"] + 7 * j[2] + (q["a1"] - q["a0"]) * f * t**0.92)
                bend = q["W"] * (0.17 * j[4] * np.sin(pi * t) + (0.24 * j[8] + 0.16 * sg * k) * t**1.8)
                s = s0 + (ds * q["W"] * sz + yaw * f * t**1.10 + bend) / length
                s = s % 1.0 if closed else np.clip(s, 0, 1)
                C, T, O, U = frame(s)
                rad = np.cos(a)[:, None] * O + np.sin(a)[:, None] * U
                hh = q["H"] * (1 + 0.12 * j[6]) * sz * (0.6 + 0.4 * vary) * fh
                off = R * sz * (0.78 + 0.24 * np.minimum(t / 0.22, 1)) + hh * (0.22 + lift) * np.sin(pi * np.minimum(t * 1.15, 1)) + q["tip"] * sz * (1 + 0.5 * j[7]) * f * t**2.4
                P = C + rad * off[:, None] + q.get("fall", 0.0) * sz * f * V(0, 0, -1) * (t**2.0)[:, None]
                Tn = unit(np.gradient(P, axis=0))
                Nd = unit(rad - Tn * dot(rad, Tn)[:, None])
                roll = 0.22 * j[9] + 0.20 * sg * k
                Wd = np.cross(Nd, Tn)
                Wd, Nd = Wd * math.cos(roll) + Nd * math.sin(roll), Nd * math.cos(roll) - Wd * math.sin(roll)
                ww = q["W"] * (0.5 + 0.5 * vary) * sz * fw
                tf = Tuft(P, Wd, Nd, _lw(t) * ww / 2, _lh(t) * hh / 2, (i * 5 + ri * 3 + k * 2), ri)
                tf.R = rad
                (small if k or side is False else big).append(tf)
        out += [lock_mesh(name + nm + str(ri), l, five, q.get("under", True)) for nm, l, five in (("", big, True), ("_small", small, False)) if l]
    s = np.linspace(0, 1, nc + 1)
    C, T, O, U = frame(s % 1.0 if closed else s)
    th = np.linspace(0, TAU, nt + 1)
    rr = np.array([R * size(x % 1.0) * 0.95 for x in s])
    if not closed:
        rr[[0, -1]] *= 0.02
    X = C[:, None] + rr[:, None, None] * (np.cos(th)[None, :, None] * O[:, None] + np.sin(th)[None, :, None] * U[:, None])
    k = sheet(name + "_roll", "fur", X)
    orient(k, grid_ref(C, nt + 1))
    k.N = unit(X - C[:, None]).reshape(-1, 3)
    if not closed:
        k.N = unit(k.N + np.repeat(np.concatenate([-T[:1], 0 * T[1:-1], T[-1:]])[:, None], nt + 1, 1).reshape(-1, 3))
    c = np.round(np.linspace(0, 8, nt + 1)).astype(int)
    k.attr["vid"] = (FURV * 25 + np.tile(c, nc + 1) * 2 + np.repeat(np.arange(nc + 1) % 2, nt + 1)).astype(float)
    k.attr["lock"], k.attr["under"], k.attr["rnd"] = np.zeros(len(k.P)), np.zeros(len(k.P)), np.zeros(len(k.P))
    k.share = "furatlas"
    return [k] + out


def cuffs():
    out = []
    for side in "LR":
        M, W0 = K.hand_axes(side)
        E = K.EL if side == "L" else K.ER
        ax = unit(unit(W0 - E) * 0.5 + M[:, 1] * 0.5)     # towards the fingers
        X = unit(M[:, 0] - ax * (M[:, 0] @ ax))
        Y = np.cross(-ax, X)                              # so that up = X x Y points to the elbow
        fr = circle_frame(W0 - ax * 0.016, X, Y, 0.053, 0.049)
        rows = [dict(n=11, a0=166, a1=54, W=0.048, H=0.020, shift=0.011, tip=0.009, under=False),
                dict(n=12, a0=110, a1=-10, W=0.047, H=0.021, shift=0.012, tip=0.011, under=False),
                dict(n=13, a0=50, a1=-68, W=0.045, H=0.020, shift=0.011, tip=0.010, under=False)]
        for p in fur_roll("cuff" + side, fr, 0.33, rows, 0.025, 11 if side == "L" else 12, nc=14, nt=6, side=False):
            out.append(p.weigh({"Hand" + side: 0.62, "LowerArm" + side: 0.38}))
    return out


# ---------------------------------------------------------------- legs and boots

def trousers():
    out = []
    A_, B_, C_ = K.HIP_L, K.KNEE_L, K.ANKLE_L
    c = Curve([A_ + V(-0.014, 0, 0.055), A_ + V(0, 0, -0.02), mix(A_, B_, 0.6), B_ + V(0, -0.006, 0), mix(B_, C_, 0.28), mix(B_, C_, 0.55)])
    s = np.linspace(0, 1, 13)
    z = c.at(s)[:, 2]
    r = pchip([0.19, 0.24, 0.28, 0.315, 0.38, 0.47, 0.56, 0.64], [0.074, 0.084, 0.104, 0.106, 0.101, 0.108, 0.116, 0.114])(z)
    th = np.linspace(0, TAU, 13)
    P = sweep(c, s, th, lambda S, H: ((r[:, None] + 0.007 * np.sin(S * 34 + 1.3 * np.sin(H + 1))) * np.cos(H), (r[:, None] + 0.007 * np.sin(S * 34 + 1.3 * np.sin(H + 1))) * np.sin(H) * 0.97), V(0, -1, 0))
    p = sheet("trouserL", "trousers", wobble(P))
    orient(p, grid_ref(c.at(s), 13))
    zz = p.P[:, 2]
    hi, lo = sstep(0.52, 0.64, zz), sstep(K.KNEE_L[2] + 0.058, K.KNEE_L[2] - 0.055, zz)
    p.weigh({"Hips": hi, "ThighL": (1 - hi) * (1 - lo), "ShinL": (1 - hi) * lo})
    p.density = 0.7
    out += [p, p.mirror("trouserR")]
    H, T_ = np.meshgrid(np.linspace(0, TAU, 17), np.linspace(0, 1, 5), indexing="ij")     # seat, closes the coat from below
    rr = np.sin((0.10 + 0.90 * T_) * pi / 2)
    p = sheet("seat", "trousers", np.stack([0.235 * rr * np.sin(H), -0.195 * rr * np.cos(H), 0.665 - 0.150 * np.cos(T_ * pi / 2)], -1))
    orient(p, V(0, 0, 0.70))
    p.density = 0.25
    x = p.P[:, 0]
    q = 0.45 * sstep(0.02, 0.12, np.abs(x)) * sstep(0.65, 0.53, p.P[:, 2])
    out.append(p.weigh({"Hips": 1 - q, "ThighL": q * (x > 0), "ThighR": q * (x <= 0)}))
    return out


BS = 1.08                                              # boots are modelled a little smaller and scaled


def foot_frame():
    """Boot space: x out, y towards the heel, z up; origin under the ankle."""
    a = K.TOE_OUT
    return np.stack([V(math.cos(a), math.sin(a), 0), V(-math.sin(a), math.cos(a), 0), V(0, 0, 1)], 1), V(K.ANKLE_L[0], K.ANKLE_L[1], 0)


def boots():
    out = []
    M0, O = foot_frame()
    M = M0 * BS
    kn = M0.T @ (K.KNEE_L - O) / BS
    v = Vol((-0.13, -0.26, 0.0), (0.13, 0.13, 0.33), 0.0036)
    v.add(lambda P: sd_ell(P, V(0.004, -0.142, 0.076), (0.075, 0.082, 0.062)))
    v.add(lambda P: sd_ell(P, V(0.002, -0.070, 0.092), (0.066, 0.090, 0.080)), 0.045)
    v.add(lambda P: sd_ell(P, V(0.000, 0.032, 0.085), (0.063, 0.067, 0.080)), 0.045)
    v.add(lambda P: sd_cone(P, V(0, 0.004, 0.120), V(kn[0] * 0.7, kn[1] * 0.7, 0.262), 0.070, 0.083), 0.045)
    v.push(lambda P: 0.0054 * np.exp(-((P[2] - 0.178) / 0.050)**2) * np.sin((P[2] - 0.35 * P[1]) * 165) * (0.6 + 0.4 * np.sin(P[0] * 30 + 1)))
    v.push(lambda P: 0.0036 * np.exp(-((P[1] + 0.085) / 0.03)**2) * np.sin((P[1] + 0.3 * P[2]) * 230) * sstep(0.07, 0.12, P[2]))
    v.cut(lambda P: P[2] - 0.026, 0.004)
    v.blur(1)
    p = from_volume("bootL", "boot", v, 680, dirs=[(1, 0, 0), (-1, 0, 0), (0, -1, 0.9), (0, 1, 0), (0, 0, -1)], small=16)
    p.attr["boot"] = p.P.copy()
    VOLS["bootL"] = v
    v.frame = (M, O)
    out.append(p.weigh(boot_w(p.P)).move(M, O))

    def outline(P, g):                                  # sole: outline of the boot, a welt above it, a raised heel
        a = np.sqrt((P[0] - 0.006)**2 + (P[1] + 0.146)**2) - 0.081 - g
        b = np.sqrt((P[0] - 0.000)**2 + (P[1] - 0.030)**2) - 0.070 - g
        c = np.sqrt((P[0] - 0.010)**2 + (P[1] + 0.085)**2) - 0.076 - g
        d = sd_cone((P[0], P[1], 0 * P[0]), V(0.004, -0.10, 0), V(0, 0.02, 0), 0.064 + g, 0.060 + g)
        return smin(smin(smin(a, c, 0.03), b, 0.03), d, 0.03)

    def slab(P, z0, z1, g, r):
        q1, q2 = outline(P, g) + r, np.abs(P[2] - (z0 + z1) / 2) - (z1 - z0) / 2 + r
        return np.sqrt(np.maximum(q1, 0)**2 + np.maximum(q2, 0)**2) + np.minimum(np.maximum(q1, q2), 0) - r
    w = Vol((-0.13, -0.26, -0.012), (0.13, 0.13, 0.065), 0.0034)
    w.add(lambda P: slab(P, 0.0145, 0.0415, 0.004, 0.009))
    w.add(lambda P: slab(P, 0.0, 0.030, 0.0005, 0.007))
    w.cut(lambda P: np.maximum(np.abs(P[1] + 0.012) - 0.020, P[2] - 0.0115), 0.006)       # arch between heel and ball
    q = from_volume("soleL", "sole", w, 380, dirs=[(0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0)], small=16)
    q.P[:, 2] = np.maximum(q.P[:, 2], 0)
    q.attr["boot"] = q.P.copy()
    q.weigh(boot_w(q.P * V(1, 1, 0) + V(0, 0, 0.04))).move(M, O)
    q.density = 0.6
    out.append(q)

    for i, (c, n, hw, th) in enumerate([(V(0.0, -0.006, 0.140), unit(V(0, 0.42, 1)), 0.0170, 0.0080), (V(0.002, -0.096, 0.072), unit(V(0, 1.0, 0.42)), 0.0160, 0.0075)]):
        out += boot_strap(f"strap{i}", v, c, n, V(1, 0, 0), hw, th, M, O, i)

    a, b = V(kn[0] * 0.55, kn[1] * 0.55, 0.230), unit(V(kn[0] * 0.4, kn[1] * 0.4, 1.0))    # fur top
    X = unit(V(1, 0, 0) - b * b[0])
    fr = circle_frame(a, X, np.cross(b, X), 0.081, 0.081)
    rows = [dict(n=14, a0=168, a1=48, W=0.060, H=0.026, shift=0.014, tip=0.012, under=False),
            dict(n=16, a0=112, a1=-14, W=0.060, H=0.027, shift=0.016, tip=0.015, fall=0.004, under=False),
            dict(n=17, a0=48, a1=-74, W=0.058, H=0.026, shift=0.014, tip=0.013, fall=0.010, under=False)]
    for f in fur_roll("bootfurL", fr, 0.51, rows, 0.034, 21, nc=16, nt=6, side=False):
        f.weigh({"ShinL": 1}).move(M, O)
        f.name = f.name.replace("L_roll", "_rollL").replace("L_small", "_smallL")
        out.append(f)
    return out + [q.mirror(q.name[:-1] + "R") if q.name.endswith("L") else q.mirror(q.name + "R") for q in out]


def boot_w(L):
    y, z = L[:, 1], L[:, 2]
    toe = sstep(-0.085, -0.135, y) * sstep(0.17, 0.12, z)
    sh = sstep(0.095, 0.180, z + 0.25 * np.maximum(y, 0))
    return {"ShinL": sh, "FootL": (1 - sh) * (1 - toe), "ToeL": (1 - sh) * toe}


def boot_strap(name, vol, c, n, ref, hw, th, M, O, i):
    """A leather strap that follows the boot in the plane through c with normal n."""
    x = unit(ref - n * (ref @ n))
    y = np.cross(n, x)
    a = np.linspace(0, TAU, 19)
    prof = [(-1.0, -0.002), (-0.94, th * .80), (0.0, th * 1.05), (0.94, th * .80), (1.0, -0.002)]
    rows = []
    dr = np.cos(a)[:, None] * x + np.sin(a)[:, None] * y
    for d, o in prof:
        P = np.repeat((c + n * hw * d)[None], len(a), 0)
        t = np.zeros(len(a))
        for _ in range(60):
            t = t + np.clip(-vol.sample(P + dr * t[:, None]), -0.02, 0.02) * 0.8
        Q = P + dr * (t + o)[:, None]
        Q[:, 2] = np.maximum(Q[:, 2], 0.038 + o * 0.2)
        rows.append(Q)
    P = np.stack(rows, 1)
    p = sheet(name, "leather", P)
    p.attr["pq"] = np.stack([np.repeat(a[:, None], 5, 1) * 0.075, np.repeat(np.array([d for d, _ in prof])[None] * hw, len(a), 0)], -1).reshape(-1, 2)
    p.info["half"] = hw
    orient(p, c)
    p.weigh(boot_w(np.repeat(P.mean(1)[:, None], 5, 1).reshape(-1, 3))).move(M, O)
    C, dd = P[1 + i, 2], unit(P[1 + i, 2] - P[1 + i, [0, 4]].mean(0))                     # buckle on the outer side
    W = {k: float(v[0]) for k, v in boot_w(C[None]).items()}
    b = buckle(name + "_buckle", C + dd * 0.0030, unit(P[2 + i, 2] - P[i, 2]), n, 0.0170, 0.0225, 0.0050, W, True, 12, 4)
    return [p] + [q.move(M, O) for q in b]


# ---------------------------------------------------------------- head

EYE = V(0.0800, -0.1235, 1.4980)
EYE_R = 0.0650
NOSE = V(0, -0.2470, 1.4340)


def keep_faces(P, Q, m):
    Q = Q[m]
    used = np.unique(Q)
    mp = -np.ones(len(P), int)
    mp[used] = np.arange(len(used))
    return P[used], mp[Q]


def head():
    out = []
    v = Vol((-0.24, -0.33, 1.20), (0.24, 0.23, 1.73), 0.0036)
    sx = lambda P: (np.abs(P[0]), P[1], P[2])
    v.add(lambda P: sd_ell(P, V(0, 0.004, 1.490), (0.198, 0.196, 0.214)))
    v.add(lambda P: sd_ell(P, V(0, -0.033, 1.398), (0.192, 0.172, 0.140)), 0.055)
    v.add(lambda P: sd_ell(sx(P), V(0.110, -0.130, 1.410), (0.080, 0.074, 0.062)), 0.045)                     # cheeks
    v.cut(lambda P: sd_ell(sx(P), V(0.082, -0.212, 1.503), (0.062, 0.042, 0.062)), 0.032)                     # sockets
    v.add(lambda P: sd_cone(sx(P), V(0.030, -0.182, 1.577), V(0.130, -0.143, 1.574), 0.025, 0.022), 0.030)     # brow
    v.add(lambda P: sd_cone(P, V(0, -0.176, 1.520), V(0, -0.214, 1.452), 0.017, 0.030), 0.030)                 # bridge
    v.add(lambda P: sd_ell(P, V(0, -0.2470, 1.4340), (0.0610, 0.0560, 0.0550)), 0.010)                         # a big round nose
    v.blur(2)
    P, Q = v.quads()
    c = P[Q].mean(1)
    P, Q = keep_faces(P, Q, (c[:, 2] > 1.262) & (c[:, 2] < 1.672))     # hat and scarf hide the rest for good
    P, T = decimate(P, Q, 1750)
    P = v.snap(P, 3)
    N = v.grad(P, 0.004)
    a = np.arctan2(P[:, 0], -P[:, 1])                                  # cylindrical chart, open at the back
    fa = np.arctan2(np.sin(a[T]).sum(1), np.cos(a[T]).sum(1))
    co = np.stack([a[T[:, k]] + np.round((fa - a[T[:, k]]) / TAU) * TAU for k in range(3)], 1)
    key = np.stack([T.ravel(), np.round(co.ravel() * 2000).astype(int)], 1)
    uq, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    src, ang = uq[:, 0], co.ravel()[first]
    pr = pchip([-pi - .3, -1.5, 0, 1.5, pi + .3], [-0.350, -0.270, 0, 0.270, 0.350])
    F_ = inv.ravel().reshape(-1, 3)
    q = P[src][F_]                                                     # the ball of the nose: a chart of its own, spread from its tip.
    c, n = q.mean(1), unit(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]))      # It ends in the crease, where the face starts to look forward again
    n = n * np.sign((n * N[src][F_].sum(1)).sum(1))[:, None]
    far, back = np.linalg.norm(c - NOSE, axis=1), NOSE + V(0, 0.030, 0)
    ball = (c[:, 1] < -0.165) & (((far < 0.0745) & ((n * unit(c - back)).sum(1) > 0.35)) | ((far < 0.092) & (n[:, 1] > -0.06)))
    key = np.unique(np.stack([F_.ravel(), np.repeat(ball, 3)], 1), axis=0, return_inverse=True)
    F_, on, src, ang = key[1].ravel().reshape(-1, 3), key[0][:, 1] > 0, src[key[0][:, 0]], ang[key[0][:, 0]]
    X = P[src]
    d = unit(X - back)
    th, fi = np.arccos(np.clip(-d[:, 1], -1, 1)), np.arctan2(d[:, 2], d[:, 0])
    uv = np.where(on[:, None], np.stack([th * np.cos(fi), th * np.sin(fi)], 1) * 0.078 + V(0, 1.0), np.stack([pr(ang), X[:, 2] - 1.26], 1))
    p = Part("head", "skin", X, F_, uv, on.astype(int))
    p.N = N[src]
    p.attr["pq"] = np.stack([ang, X[:, 2]], 1)
    p.density = 1.4
    VOLS["head"] = v
    out.append(p.weigh({"Head": 1}))
    for sg, nm in ((1, "L"), (-1, "R")):
        E = EYE * V(sg, 1, 1)
        g = unit(V(sg * 0.10, -1, 0.02))                  # the balls look a touch apart, the painted iris brings them back
        x = unit(np.cross(Z3, -g))                        # towards his left
        y = np.cross(-g, x)
        r = np.array([0, 0.16, 0.34, 0.54, 0.76, 1.0, 1.36])
        Rr, Th = np.meshgrid(r, np.linspace(0, TAU, 17), indexing="ij")
        d = np.sin(Rr)[..., None] * (np.cos(Th)[..., None] * x + np.sin(Th)[..., None] * y) + np.cos(Rr)[..., None] * g
        P = E + EYE_R * (1 + 0.045 * np.exp(-(Rr / 0.42)**2))[..., None] * d
        pl = np.stack([Rr * np.cos(Th), Rr * np.sin(Th)], -1) * EYE_R
        p = sheet("eye" + nm, "eye", P, uv=pl)
        p.attr["pq"] = np.stack([pl[..., 0] * sg, pl[..., 1]], -1).reshape(-1, 2)
        p.density = 2.3
        out.append(orient(p, E).weigh({"Head": 1}))
        out += lids(nm, E, g, x * sg, y)
    return out


def lids(nm, E, g, x, y):
    """Upper and lower lid as thick shells over the eyeball. x points to the outer corner."""
    out = []
    az = np.linspace(-1.04, 1.06, 13)
    up = 0.655 * np.cos(az * 1.30) ** 0.55 + 0.03 * az   # opening above and below the line of sight, by azimuth
    dn = -0.52 * np.cos(az * 1.34) ** 0.70 + 0.05 * az
    up0, dn0 = 0.76 * np.cos(az * 1.30) ** 0.55 + 0.03 * az, -0.55 * np.cos(az * 1.34) ** 0.62 + 0.05 * az     # wide open, for the chart
    R0 = EYE_R * 1.012

    def at(a, e, r):
        d = (np.sin(a) * np.cos(e))[..., None] * x + np.sin(e)[..., None] * y + (np.cos(a) * np.cos(e))[..., None] * g
        return E + d * r[..., None]
    for name, edge, edge0, sgn, th in (("lidup", up, up0, 1, 0.0108), ("liddn", dn, dn0, -1, 0.0080)):
        rows = [(0.02, 0.0010), (-0.004, 0.45 * th), (0.035, th), (0.13, th * 1.08), (0.32, th * 0.85), (0.56, th * 0.2)]
        grid = lambda e: np.stack([at(az, e + sgn * de, R0 + dr * (0.55 + 0.45 * np.cos(az * 1.28))) for de, dr in rows], 1)
        p = sheet(name + nm, "skin_lid", grid(edge), uv=grid_uv(grid(edge0)))
        p.attr["pq"] = np.stack([np.repeat(az[:, None], 6, 1), np.repeat(np.arange(6)[None].astype(float), 13, 0)], -1).reshape(-1, 2)
        p.info["up"] = sgn
        out.append(orient(p, E).weigh({"Head": 1}))
    return out


def hair():
    """Chestnut locks that come out under the hat: long at the temples, tucked into the scarf at the back."""
    import mage_fast as F
    r = np.random.default_rng(8)
    L_ = []

    def lock(ang, z, L, W, H, out_, side, curl, lean, R):
        n = len(L_)
        O, T = V(math.sin(ang), math.cos(ang), 0), V(math.cos(ang), -math.sin(ang), 0)      # ang 0 = back, + = left
        L_.append(tuft(O * R + Z3 * z, V(0, 0, -1) + O * out_ + T * side, O, L, W, H, 0.10, curl, lean, 0.10 * (-1)**n, id=n, K=9))
    for i, a in enumerate(np.linspace(-1.75, 1.75, 11)):
        j = r.uniform(-1, 1, 5)
        lock(a + 0.05 * j[0], 1.605, 0.245 * (1 + 0.08 * j[1]), 0.118 * (1 + 0.12 * j[2]), 0.056, 0.05 + 0.05 * j[3], 0.10 * np.sign(a) * abs(a) / 1.7, 0.05 + 0.08 * (i % 2), 0.10 * j[4], 0.190)
    for i, a in enumerate(np.linspace(-1.50, 1.50, 8)):
        j = r.uniform(-1, 1, 5)
        lock(a + 0.05 * j[0], 1.595, 0.195 * (1 + 0.10 * j[1]), 0.104, 0.052, 0.14, 0.12 * np.sign(a), 0.14, 0.16 * j[4], 0.200)
    for sg in (1, -1):
        for a, z, L, W, H, o, sd, cu, le in ((2.00, 1.625, 0.225, 0.084, 0.052, 0.06, 0.14, 0.10, 0.10), (2.22, 1.628, 0.178, 0.070, 0.044, 0.10, 0.24, 0.16, 0.20), (1.82, 1.615, 0.245, 0.080, 0.050, 0.12, -0.02, 0.20, -0.14)):
            j = r.uniform(-1, 1, 3)
            lock(sg * (a + 0.03 * j[0]), z, L * (1 + 0.06 * j[1]), W, H, o, sg * sd, cu, sg * le, 0.185)
    tb = tuft_table(L_)
    v = Vol(tb["P"].min((0, 1)) - 0.08, tb["P"].max((0, 1)) + 0.08, 0.0038)
    F.add_tufts(v.D, v.lo, v.h, tb["P"], tb["Wd"], tb["Nd"], tb["rw"], tb["rn"], 0.009, 0.016)
    P, Q = v.quads()
    c = P[Q].mean(1)                                     # the inside is never seen
    e = np.sqrt(np.maximum(1 - ((c[:, 2] - 1.490) / 0.214)**2, 0.02)) * 0.197
    P, Q = keep_faces(P, Q, (np.hypot(c[:, 0], c[:, 1] - 0.004) > e - 0.006) & (c[:, 2] < 1.650))
    P, T = decimate(P, Q, 1150)
    P = v.snap(P, 2)
    N = v.grad(P, 0.004)
    P2, T2, uv, isl, src = unwrap(P, T, dirs=[(math.sin(a), math.cos(a), 0) for a in np.linspace(-2.2, 2.2, 5)] + [(0, 0, -1), (0, -1, 0)], small=14)
    p = Part("hair", "hair", P2, T2, uv, isl)
    p.N = N[src]
    p.density = 0.8
    FUR["hair"], VOLS["hair"] = tb, v
    out = [p.weigh({"Head": 1})]
    for sg, nm in ((1, "L"), (-1, "R")):                 # eyebrows
        B = []
        for i, (x, z) in enumerate([(0.024, 1.5775), (0.049, 1.5915), (0.079, 1.5965), (0.109, 1.5900)]):
            fl = [V(0.75, 0.10, 0.62), V(0.95, 0.18, 0.28), V(0.95, 0.34, 0.02), V(0.80, 0.46, -0.32)][i]
            B.append(tuft(V(x * sg, -0.206 + 0.36 * max(x - 0.02, 0), z - 0.004), fl * V(sg, 1, 1), V(0, -1, 0.15), [0.056, 0.060, 0.060, 0.056][i], [0.034, 0.036, 0.034, 0.028][i], [0.026, 0.027, 0.025, 0.021][i], 0.10, 0.05, 0.05 * sg, id=i))
        tb = tuft_table(B)
        v = Vol(tb["P"].min((0, 1)) - 0.03, tb["P"].max((0, 1)) + 0.03, 0.0026)
        F.add_tufts(v.D, v.lo, v.h, tb["P"], tb["Wd"], tb["Nd"], tb["rw"], tb["rn"], 0.006, 0.012)
        q = from_volume("brow" + nm, "hair", v, 140, dirs=[(0, -1, 0), (0, 0, 1), (0, 0, -1), (0, 1, 0)], small=8)
        low = V(0, -0.0015, -0.0065)                     # clear of the fur on the brim
        q.P, tb["P"], v.lo = q.P + low, tb["P"] + low, v.lo + low
        FUR["brow" + nm], VOLS["brow" + nm] = tb, v
        out.append(q.weigh({"Head": 1}))
    return out


# ---------------------------------------------------------------- hat

HAT_BASE = V(0, 0.006, 1.622)
HAT_TILT = math.radians(-6.0)            # front edge up
_ct, _st = math.cos(HAT_TILT), math.sin(HAT_TILT)
HAT_M = np.array([[1, 0, 0], [0, _ct, -_st], [0, _st, _ct]])


def hat_put(P):
    return (np.asarray(P) - HAT_BASE) @ HAT_M.T + HAT_BASE


CONE = Curve([(0.000, 0.006, 1.600), (0.000, 0.012, 1.700), (-0.012, 0.026, 1.800), (-0.024, 0.044, 1.893), (-0.014, 0.060, 1.980),
              (0.028, 0.070, 2.062), (0.092, 0.070, 2.130), (0.170, 0.062, 2.166), (0.244, 0.050, 2.150), (0.296, 0.040, 2.092), (0.320, 0.034, 2.016)])
_rk = pchip([0, .06, .12, .20, .30, .40, .50, .60, .70, .80, .90, .97, 1.0], [.2150, .2120, .2050, .1900, .1680, .1430, .1170, .0920, .0690, .0490, .0325, .0230, .0180])


def cone_profile():
    """(distance along the cone / length, radius): once plain, once with two soft folds where the cloth sags over itself."""
    d = [0, .055, .115, .17, .225, .262, .285, .300, .325, .365, .42, .472, .505, .525, .540, .565, .605, .66, .72, .78, .84, .89, .94, .98, 1.0, 1.0]
    plain = np.array([(a, float(_rk(a))) for a in d])
    f = plain.copy()
    f[4:18] = [(0.222, 0.1935), (0.262, 0.1835), (0.279, 0.1590), (0.256, 0.1650), (0.260, 0.1890), (0.312, 0.1890), (0.390, 0.1620), (0.462, 0.1345),
               (0.506, 0.1170), (0.519, 0.0990), (0.499, 0.1050), (0.505, 0.1225), (0.560, 0.1215), (0.635, 0.0935)]
    plain[-1, 1] = f[-1, 1] = 0.0
    return plain, f


_FINE = np.linspace(0, 1, 240)
_, _CN, _CB = CONE.frames(_FINE, V(1, 0, 0))


def cone_point(t, th, off=0.0):
    """t: index along the profile (float), th: angle round the cone (0 = towards his left, 90 degrees = back)."""
    plain, fold = cone_profile()
    idx = np.arange(len(plain))
    k1 = 0.30 + 0.70 * (0.5 + 0.5 * np.cos(th - 2.2))
    k2 = 0.25 + 0.75 * (0.5 + 0.5 * np.cos(th - 0.2))
    k = np.where(t < 10.5, k1, k2)[..., None]
    q = pchip(idx, plain)(t) * (1 - k) + pchip(idx, fold)(t) * k
    s, r = q[..., 0], q[..., 1]
    s = s + 0.018 * np.cos(th - 0.9) * np.exp(-((s - 0.27) / 0.07)**2) + 0.014 * np.cos(th + 0.9) * np.exp(-((s - 0.51) / 0.06)**2)
    r = r * (1 + 0.034 * np.sin(2 * th + 5 * s + 0.4) * sstep(0.05, 0.3, s) + 0.020 * np.sin(3 * th - 9 * s)) + off
    i = np.clip((s * 239).round().astype(int), 0, 239)
    return hat_put(CONE.at(s) + (r * np.cos(th))[..., None] * _CN[i] + (r * np.sin(th))[..., None] * _CB[i]), s


def fp_s(t):
    plain, _ = cone_profile()
    return pchip(np.arange(len(plain)), plain)(t)[..., 0]


def brim_r(th):
    """Outer edge by angle: 0 = left, 90 degrees = back."""
    return 0.418 + 0.016 * np.sin(th) + 0.013 * np.cos(2 * th + 0.5) + 0.009 * np.cos(3 * th + 1.1)


def brim_z(rho, th):
    droop = -0.052 * np.sin(np.clip(rho, 0, 1) * pi * 0.62)
    up = (0.076 + 0.026 * np.cos(th - 0.5) + 0.018 * np.cos(2 * th + 1.9)) * sstep(0.45, 1.06, rho)
    wav = (0.030 * np.cos(2 * th + 0.9) + 0.017 * np.cos(3 * th - 0.6) + 0.008 * np.cos(5 * th + 2)) * rho**1.6
    face = -0.034 * np.exp(-((((th + pi / 2 + pi) % TAU) - pi) / 0.75)**2) * rho**2      # dips in front, so that band and buckle show
    return droop + up + wav + face


def brim_point(rho, th, dz=0.0):
    r = 0.200 + (brim_r(th) - 0.200) * rho
    return hat_put(np.stack([r * np.cos(th), r * np.sin(th), brim_z(rho, th) + dz], -1) + HAT_BASE)


def hat_w(s):
    """Weights of the cone by distance along it."""
    f = (np.asarray(s, float) * CONE.len - 0.085) / ((CONE.len - 0.085) / 4)
    a = sstep(-0.35, 0.65, f)
    W = {k: v * a for k, v in chain_w(f, [f"Hat_{i}" for i in range(4)]).items()}
    W["Head"] = 1 - a
    return W


def hat():
    out = []
    plain, _ = cone_profile()
    t = np.unique(np.concatenate([np.arange(len(plain)), np.arange(4, 9) + 0.5, np.arange(12, 16) + 0.5]))
    th = np.linspace(0, TAU, 25) + pi / 2                # seam at the back
    Tt, Th = np.meshgrid(t, th, indexing="ij")
    P, s = cone_point(Tt, Th)
    p = sheet("cone", "felt", wobble(P))
    ref = hat_put(CONE.at(plain[:, 0]))[np.clip(np.round(t).astype(int), 0, len(plain) - 1)]
    orient(p, grid_ref(ref, len(th)))
    p.attr["pq"] = np.stack([(Th - pi / 2) * 0.16, s * CONE.len], -1).reshape(-1, 2)
    p.attr["along"] = s.ravel()
    p.attr["lat"] = (Th - pi / 2).ravel()
    p.density = 1.1
    out.append(p.weigh(hat_w(s.ravel())))

    rho = np.array([0.0, 0.12, 0.30, 0.48, 0.65, 0.80, 0.92, 1.0])     # brim: top and underside
    th = np.linspace(0, TAU, 49) + pi / 2
    Rr, Th = np.meshgrid(rho, th, indexing="ij")
    for nm, mat, dz in (("brim", "felt", 0.0), ("brim_in", "felt_in", -0.015)):
        p = sheet(nm, mat, wobble(brim_point(Rr, Th, dz)))
        orient(p, HAT_BASE + V(0, 0, 3 if dz else -3))
        p.attr["pq"] = np.stack([(Th - pi / 2) * 0.32, 0.20 + Rr * 0.22], -1).reshape(-1, 2)
        p.attr["along"] = 0 * Rr.ravel()
        p.attr["rho"] = Rr.ravel()
        p.density = 0.6 if dz else 0.85
        out.append(p.weigh({"Head": 1}))

    ph = np.linspace(0, TAU, 29) + pi / 2                # band and buckle, high enough to clear the fur
    mid, hf = 0.098, 0.036
    prof = [(mid - hf, 0.000), (mid - hf + 0.002, 0.0090), (mid - hf + 0.010, 0.0120), (mid, 0.0125), (mid + hf - 0.010, 0.0120), (mid + hf - 0.002, 0.0090), (mid + hf, 0.000)]
    rows = []
    for d, o in prof:
        dd = d + 0.006 * np.sin(2 * ph + 0.3)
        r = _rk(dd / CONE.len) * (1 + 0.020 * np.sin(3 * ph - 9 * dd / CONE.len)) + o
        C = CONE.at(dd / CONE.len)
        rows.append(hat_put(np.stack([C[:, 0] + r * np.cos(ph), C[:, 1] + r * np.sin(ph), C[:, 2]], -1)))
    p = sheet("hatband", "leather", wobble(np.stack(rows, 1)))
    p.attr["pq"] = np.stack([np.repeat(ph[:, None] * 0.21, len(prof), 1), np.repeat(np.array([d - mid for d, _ in prof])[None], len(ph), 0)], -1).reshape(-1, 2)
    p.info["half"] = hf
    out.append(orient(p, HAT_BASE + V(0, 0, 0.08)).weigh({"Head": 1}))
    a0 = -pi / 2 + 0.30                                  # the buckle sits a little to one side
    r = float(_rk(mid / CONE.len)) + 0.0190
    C0 = CONE.at(np.array([mid / CONE.len]))[0]
    C = hat_put(V(C0[0] + r * math.cos(a0), C0[1] + r * math.sin(a0), C0[2] + 0.001))
    out += buckle("hat_buckle", C, V(-math.sin(a0), math.cos(a0), 0), HAT_M @ V(math.cos(a0) * -0.20, math.sin(a0) * -0.20, 1), 0.052, 0.053, 0.0105, {"Head": 1}, n=16, nr=6)

    def fr(s):                                           # fur along the edge
        t = np.asarray(s) * TAU
        P = brim_point(np.full_like(t, 0.985), t)
        T = unit(brim_point(np.full_like(t, 0.985), t + 1e-3) - P)
        O = unit(P - brim_point(np.full_like(t, 0.80), t))
        O = unit(O - T * dot(O, T)[:, None])
        U = np.cross(T, O)
        return wobble(P), T, O, np.where((U[:, 2] < 0)[:, None], -U, U)
    rows = [dict(n=33, a0=172, a1=50, W=0.090, H=0.032, shift=0.030, tip=0.016, under=False),
            dict(n=43, a0=122, a1=-16, W=0.084, H=0.034, shift=0.036, tip=0.036, fall=0.006, under=False),
            dict(n=40, a0=44, a1=-80, W=0.082, H=0.032, shift=0.030, tip=0.034, fall=0.016)]
    front = lambda s: 1 - 0.30 * (0.5 - 0.5 * math.sin(TAU * float(s))) ** 1.6                       # shorter over the eyes
    out += [q.weigh({"Head": 1}) for q in fur_roll("brimfur", fr, 2.72, rows, 0.034, 31, nc=44, nt=6, side=None, size=front)]

    def on_brim(r_, t_, h):                              # snow on the brim
        return wobble(brim_point(r_, t_)) + Z3 * h[..., None]
    for nm, r0, t0, wr, wt, H, sd in [("snow_brim0", 0.54, 2.02, 0.33, 0.62, 0.056, 1), ("snow_brim1", 0.51, 0.52, 0.30, 0.42, 0.046, 2), ("snow_brim2", 0.55, -2.62, 0.30, 0.46, 0.048, 3), ("snow_brim3", 0.60, 3.02, 0.20, 0.17, 0.028, 5)]:
        out.append(pillow(nm, lambda a, b, h, r0=r0, t0=t0, wr=wr, wt=wt: on_brim(np.clip(r0 + a * wr, 0.02, 0.97), t0 + b * wt, h), H, sd, 22 if H > 0.03 else 14).weigh({"Head": 1}))

    for q in out:                                        # the front edge up a little, so that the brows can be seen
        if q.name.startswith(("brim", "snow_brim")):
            X = (q.P - HAT_BASE) @ HAT_M
            r, t_ = np.hypot(X[:, 0], X[:, 1]), np.arctan2(X[:, 1], X[:, 0])
            rh = np.clip((r - 0.200) / (brim_r(t_) - 0.200), 0, 1.2)
            q.P = q.P + Z3 * (0.013 * np.exp(-((((t_ + pi / 2 + pi) % TAU) - pi) / 0.80)**2) * rh**1.5)[:, None]

    def on_cone(a, b, h):                                # snow on the upper side of the bend
        s = fp_s(18.4 + a * 3.6)
        i = np.clip((s * 239).round().astype(int), 0, 239)
        T = unit(np.cross(_CN[i], _CB[i]))
        up = unit(Z3 - T * T[..., 2:3])
        sd, ang = np.cross(T, up), b * 1.12
        return hat_put(CONE.at(s) + (_rk(s) + h - 0.002)[..., None] * (np.cos(ang)[..., None] * up + np.sin(ang)[..., None] * sd))
    p = pillow("snow_cone", on_cone, 0.038, 7, 20)
    out.append(p.weigh(hat_w(fp_s(18.4 + p.attr["disc"][:, 0] * 3.6))))

    def on_lip(a, b, h):                                 # a little on the lip of the first fold
        t_, th_ = 9.15 + a * 0.85, 2.35 + b * 0.95
        Q, Q2 = cone_point(t_, th_, 0.0)[0], cone_point(t_, th_, 0.01)[0]
        return Q + (unit(Q2 - Q) * 0.45 + V(0, 0, 0.75)) * h[..., None] - V(0, 0, 0.002)
    p = pillow("snow_lip", on_lip, 0.025, 9, 18)
    out.append(p.weigh(hat_w(np.full(len(p.P), 0.31))))
    return out + bell("bell", hat_put(CONE.at(np.array([1.0]))[0]) + V(0.002, 0, -0.008), 0.033)


def pillow(name, put, H, seed, na=22, mat="snow"):
    """Cushion of snow over the unit disc; put(a, b, height) places it. Edge rounded and slightly undercut, like icing."""
    r = np.random.default_rng(seed)
    ph = r.uniform(0, TAU, 5)
    a = np.linspace(0, TAU, na + 1)
    R = 1 + 0.10 * np.sin(2 * a + ph[0]) + 0.085 * np.sin(3 * a + ph[1]) + 0.05 * np.sin(5 * a + ph[2])
    ps = np.array([0.0, 0.34, 0.68, 1.00, 1.28, 1.52, 1.72])
    lat = np.sin(np.minimum(ps, pi / 2)) ** 0.92 * np.where(ps > pi / 2, 0.97, 1)
    hh = np.where(ps < pi / 2, np.cos(np.minimum(ps, pi / 2)) ** 0.62, -0.16)
    A_, L_ = np.meshgrid(a, lat, indexing="ij")
    Hh = np.repeat(hh[None], na + 1, 0)
    x, y = L_ * R[:, None] * np.cos(A_), L_ * R[:, None] * np.sin(A_)
    lump = 1 + 0.20 * np.sin(3.1 * x + ph[3]) * np.sin(2.7 * y + ph[4]) + 0.10 * np.sin(6 * x + 5 * y + ph[0])
    P = put(x, y, H * Hh * np.where(Hh > 0, lump, 1))
    size = np.linalg.norm(np.diff(P, axis=1), axis=2).sum(1).mean()
    p = sheet(name, mat, P, uv=np.stack([x, y], -1) * size * 0.85)
    orient(p, P[:, -1].mean(0) - (P[0, 0] - P[:, -1].mean(0)))
    p.attr["disc"] = np.stack([x, y], -1).reshape(-1, 2)
    p.attr["h"] = np.clip(Hh, 0, 1).ravel()
    p.density = 0.55
    return p


def bell(name, C, r):
    """A little sleigh bell: ball with a waist band and a slot, on a ring."""
    a = np.array([0, .30, .65, 1.05, 1.42, 1.52, 1.64, 1.74, 2.1, 2.5, 2.85, pi])
    rr, zz = np.sin(a) * r, np.cos(a) * r
    rr[5:7] += 0.0032
    th = np.linspace(0, TAU, 13)
    c = C - V(0, 0, r + 0.012)
    P = np.array([[c + V(q * math.cos(t), q * math.sin(t), z) for t in th] for q, z in zip(rr, zz)])
    p = sheet(name, "brass", P)
    p.attr["pq"] = np.stack([np.repeat(th[None], len(a), 0), np.repeat(a[:, None], len(th), 1)], -1).reshape(-1, 2)
    p.info["bell"] = True
    q = ring_tube(name + "_ring", "brass", C - V(0, 0, 0.004), V(1, 0, 0), Z3, lambda t: (0.0095 * math.cos(t), 0.0110 * math.sin(t)), 0.0030, 4, 10)
    return [orient(p, c).weigh({"Hat_3": 1}), q.weigh({"Hat_3": 1})]


# ---------------------------------------------------------------- scarf

def scarf_loop(name, pts, rr, rz, seed, ns=36, nt=12):
    c = Curve(pts, closed=True)
    s = np.linspace(0, 1, ns + 1)
    th = np.linspace(0, TAU, nt)
    C, T = c.at(s), c.tan(s)
    O = unit(np.cross(T, Z3))
    O = -O if (O * C * V(1, 1, 0)).sum() < 0 else O
    Up = np.cross(T, O)
    Up = np.where((Up[:, 2] < 0)[:, None], -Up, Up)
    ph = np.random.default_rng(seed).uniform(0, TAU, 6)
    S, H = np.meshgrid(s * TAU, th, indexing="ij")
    k = 1 + 0.08 * np.sin(3 * S + ph[0]) + 0.05 * np.sin(5 * S + ph[1])
    e = 2.6
    q = (np.abs(np.cos(H))**e + np.abs(np.sin(H))**e)**(-1 / e)
    x, y = rr * k * q * np.cos(H), rz * (1 + 0.07 * np.sin(4 * S + ph[2])) * q * np.sin(H)
    pl = 1 + 0.065 * np.cos(3 * H + 0.6 * np.sin(2 * S + ph[3])) + 0.03 * np.cos(5 * H + ph[4])     # soft pleats along the scarf
    tw = 0.24 * np.sin(2 * S + ph[5])
    x, y = (x * np.cos(tw) - y * np.sin(tw) * rr / rz) * pl, (y * np.cos(tw) + x * np.sin(tw) * rz / rr) * pl
    p = sheet(name, "knit", wobble(C[:, None] + x[..., None] * O[:, None] + y[..., None] * Up[:, None]))
    p.attr["pq"] = np.stack([S / TAU * c.len, (H - pi) / TAU * (2.9 * (rr + rz))], -1).reshape(-1, 2)
    p.obj = "Mage_Scarf"
    return orient(p, grid_ref(C, nt))


def scarf():
    lo = scarf_loop("scarf_lo", [(0.206, 0.004, 1.236), (0.142, 0.142, 1.256), (0.0, 0.192, 1.262), (-0.142, 0.142, 1.250), (-0.206, 0.0, 1.230), (-0.150, -0.152, 1.208), (0.0, -0.216, 1.203), (0.150, -0.152, 1.214)], 0.050, 0.060, 4)
    up = scarf_loop("scarf_up", [(0.198, -0.004, 1.318), (0.138, 0.128, 1.332), (0.0, 0.176, 1.332), (-0.138, 0.128, 1.338), (-0.198, -0.004, 1.324), (-0.146, -0.146, 1.304), (0.0, -0.208, 1.297), (0.146, -0.146, 1.306)], 0.046, 0.055, 9)
    lo.weigh({"Chest": 0.62, "Neck": 0.38})
    up.weigh({"Chest": 0.12, "Neck": 0.63, "Head": 0.25})
    J = scarf_joints()
    return [lo, up] + tail("A", J["A"]) + tail("B", J["B"])


def scarf_joints():
    """Nine joints of each tail: they leave the neck at the back and fall over the cloak with a slow S."""
    J = {}
    for nm, pts in (("A", [(0.074, 0.214, 1.290), (0.118, 0.312, 1.206), (0.176, 0.362, 1.050), (0.262, 0.384, 0.860), (0.268, 0.436, 0.680), (0.270, 0.512, 0.490), (0.340, 0.600, 0.345), (0.452, 0.700, 0.270)]),
                    ("B", [(-0.060, 0.220, 1.292), (-0.094, 0.316, 1.204), (-0.170, 0.364, 1.050), (-0.262, 0.376, 0.860), (-0.292, 0.420, 0.680), (-0.262, 0.500, 0.490), (-0.246, 0.596, 0.340), (-0.268, 0.716, 0.256)])):
        c = Curve(pts)
        end, d = c.at(np.array([1.0]))[0], c.tan(np.array([1.0]))[0]
        at = lambda m: c.at(np.array([m]))[0] if m <= 1 else end + d * (m - 1) * c.len
        s = [0.0]
        for _ in range(8):                               # joints exactly 0.17 m apart along straight bones
            a, lo, hi = at(s[-1]), s[-1], 1.6
            for _ in range(50):
                m = (lo + hi) / 2
                lo, hi = (m, hi) if np.linalg.norm(at(m) - a) < 0.17 else (lo, m)
            s.append(lo)
        J[nm] = np.array([at(m) for m in s])
    return J


def tail(nm, J):
    out = []
    c = Curve(J)
    knit = 0.925                                        # the rest is fringe
    s = np.linspace(0, knit, 29)
    C, T = c.at(s), c.tan(s)
    side = unit(np.cross(T, V(0, 1, 0.25)))             # across the tail
    side = np.where((side[:, 0] < 0)[:, None], -side, side)
    N = unit(np.cross(side, T))
    N = np.where((N[:, 1] < 0)[:, None], -N, N)
    tw = 0.34 * np.sin(s * 7.0 + (0.4 if nm == "A" else 2.0)) * sstep(0.05, 0.4, s)
    side, N = side * np.cos(tw)[:, None] + N * np.sin(tw)[:, None], N * np.cos(tw)[:, None] - side * np.sin(tw)[:, None]
    nt = 13
    th = np.linspace(0, TAU, nt)
    hw, ht = 0.086, 0.0205
    w = hw * pchip([0, 0.10, 0.25, 0.7, 1], [0.60, 0.80, 0.94, 1.0, 1.06])(s) * (1 + 0.035 * np.sin(s * 23 + 1))
    t = ht * pchip([0, 0.1, 0.3, 1], [1.6, 1.25, 1.0, 0.95])(s)
    e = 2.7
    q = (np.abs(np.cos(th))**e + np.abs(np.sin(th))**e)**(-1 / e)
    x, y = np.cos(th) * q, np.sin(th) * q
    X = w[:, None] * x[None]
    cup = lambda a, u: 0.011 * np.cos(a * 2.4 + u * 9) * sstep(0.02, 0.3, u)
    Y = t[:, None] * y[None] + cup(X / w[:, None], s[:, None])
    P = C[:, None] + X[..., None] * side[:, None] + Y[..., None] * N[:, None]
    e0 = C[-1] + N[-1] * cup(0.0, knit)
    P = np.concatenate([np.repeat(C[:1, None], nt, 1), P, np.repeat((e0 + T[-1] * 0.004)[None, None], nt, 1)], 0)
    p = sheet("tail" + nm, "knit", P)
    ss = np.concatenate([[0], s, [knit]])
    per = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x) * hw, np.diff(y) * ht))])
    p.attr["pq"] = np.stack([np.repeat(ss[:, None] * c.len, nt, 1), np.repeat((per - per[-1] / 2)[None], len(ss), 0)], -1).reshape(-1, 2)
    p.attr["tail"] = np.repeat(ss[:, None], nt, 1).ravel()
    orient(p, grid_ref(np.concatenate([C[:1], C, C[-1:]]), nt))
    if nm == "B":
        p.share = "tailA"
    names = [f"Scarf{nm}_{i}" for i in range(8)]

    def W(f):
        a = sstep(-0.1, 0.55, f)
        w_ = {k: v * a for k, v in chain_w(f, names).items()}
        w_["Chest"] = 1 - a
        return w_
    p.weigh(W(np.repeat(ss[:, None] * 8, nt, 1).ravel()))
    p.obj = "Mage_Scarf"
    out.append(p)
    r = np.random.default_rng(17 if nm == "A" else 18)   # fringe
    nf = 8
    for i in range(nf):
        f = (i + 0.5) / nf * 2 - 1
        a = C[-1] + side[-1] * w[-1] * f * 0.90 + N[-1] * cup(f * 0.9, knit)
        j = r.uniform(-1, 1, 4)
        L = 0.100 * (1 + 0.10 * j[0])
        d = unit(T[-1] + side[-1] * (0.16 * f + 0.10 * j[1]) + N[-1] * 0.10 * j[2])
        cc = Curve([a - T[-1] * 0.012, a + d * L * 0.4 + N[-1] * 0.004 * j[3], a + d * L + side[-1] * 0.010 * j[1]])
        q_ = np.array([0, .12, .24, .62, 0.95, 1.0])
        g = tube(f"fringe{nm}{i}", "fringe", cc, q_, [0.0080, 0.0118, 0.0084, 0.0126, 0.0104, 0.0010], 5, N[-1])
        g.obj = "Mage_Scarf"
        g.weigh(W(knit * 8 + np.repeat(q_[:, None], 6, 1).ravel() * L / 0.17))
        g.info["cream"] = i % 2
        if not (nm == "A" and i < 2):
            g.share = f"fringeA{i % 2}"
        out.append(g)
    return out


# ---------------------------------------------------------------- cloak

# lines from the neck to the hem: front edge, outer back, inner back, back centre (left side)
_R0 = [(0.116, -0.112, 1.150), (0.236, -0.062, 1.196), (0.352, 0.074, 1.096), (0.388, 0.138, 0.925), (0.430, 0.156, 0.690), (0.500, 0.156, 0.450), (0.604, 0.158, 0.236)]
_R1 = [(0.124, 0.040, 1.200), (0.242, 0.098, 1.178), (0.336, 0.168, 1.070), (0.360, 0.212, 0.920), (0.394, 0.254, 0.690), (0.450, 0.302, 0.450), (0.536, 0.360, 0.214)]
_R2 = [(0.070, 0.096, 1.206), (0.148, 0.172, 1.170), (0.196, 0.240, 1.068), (0.210, 0.282, 0.920), (0.230, 0.334, 0.690), (0.266, 0.402, 0.450), (0.322, 0.488, 0.200)]
_R3 = [(0.000, 0.110, 1.206), (0.000, 0.192, 1.168), (0.000, 0.250, 1.068), (0.000, 0.290, 0.920), (0.000, 0.348, 0.690), (0.000, 0.424, 0.450), (0.000, 0.524, 0.196)]


def cloak_ribs():
    m = V(-1, 1, 1)
    ribs = [np.array(r) for r in (_R0, _R1, _R2, _R3)] + [np.array(r) * m for r in (_R2, _R1, _R0)]
    ribs[1][4:] += V(0.006, 0.010, 0.0)
    ribs[5][4:] += V(-0.004, -0.006, 0.004)
    ribs[6][4:] += V(-0.010, 0.004, -0.006)
    return np.stack(ribs)                               # 7 chains x 7 points


def _rib_v(R):
    seg = np.linalg.norm(np.diff(R, axis=1), axis=2).mean(0)
    kv = np.concatenate([[0], np.cumsum(seg)])
    return kv / kv[-1]


def cloak_base(u, v):
    """Smooth cloak without folds. u 0..1 from the left edge round the back to the right, v 0..1 from neck to hem."""
    R = cloak_ribs()
    kv = _rib_v(R)
    v1 = np.unique(v)
    L = np.stack([cubic(kv, r)(v1) for r in R])         # chains x levels x 3
    out = np.zeros(np.broadcast(u, v).shape + (3,))
    for j, vv in enumerate(v1):
        m = np.isclose(v, vv)
        out[m] = cubic(np.linspace(0, 1, 7), L[:, j])(u[m])
    return out


RIDGE = np.array([-0.030, 0.095, 0.215, 0.330, 0.462, 0.578, 0.700, 0.812, 0.925, 1.040])
AMP = np.array([0.55, 1.00, 0.74, 1.15, 0.70, 0.95, 1.12, 0.78, 1.00, 0.55])
START = np.array([0.02, 0.06, 0.26, 0.05, 0.34, 0.18, 0.04, 0.30, 0.06, 0.02])


def folds(u, v):
    """Outward displacement and sideways shift of the pipes: broad round ridges, narrow deep valleys, fanning out from the shoulders."""
    k = np.arange(len(RIDGE)).astype(float)
    d = (0.018 * np.sin(v * 4.6 + u * 8 + 0.6) + 0.007 * np.sin(v * 9 + u * 21)) * v
    ph = pchip(RIDGE, k)(np.clip(u + d, RIDGE[0], RIDGE[-1]))
    am, st_ = pchip(k, AMP)(ph), pchip(k, START)(ph)
    g = np.clip((v - st_) / (1.04 - st_), 0, 1) ** 0.80
    g = 0.35 * g + 0.65 * g * g * (3 - 2 * g)
    w = 2 * (0.5 + 0.5 * np.cos(TAU * ph)) ** 0.60 - 1
    calm = 1 - 0.55 * np.exp(-((u - 0.5) / 0.14)**2 - ((v - 0.50) / 0.17)**2)      # keep the emblem readable
    a = 0.058 * am * g * calm
    hang = 0.009 * np.sin(v * 10 + 2) * np.exp(-((np.abs(u - 0.5) - 0.36) / 0.10)**2) * sstep(0.16, 0.34, v)
    vv = v + 0.75 * (u - 0.5)**2                        # shallow swags between the shoulders
    swag = 0.0090 * np.sin((vv - 0.20) / 0.105 * TAU) * np.exp(-((vv - 0.285) / 0.075)**2) * np.exp(-((u - 0.5) / 0.30)**4)
    small = 0.0060 * np.cos(TAU * ph * 2 + 1.2 + 2 * v) * sstep(0.55, 1.0, v)
    return a * (w * 0.95 + 0.05) + hang + small + swag, -0.30 * a * np.sin(2 * TAU * ph)


def arm_push(P, m):
    """Keep cloth off the shoulders and arms at rest."""
    for S, E, W_ in ((K.SL, K.EL, K.WL), (K.SR, K.ER, K.WR)):
        for a, b, r in ((S, S, 0.080), (S, E, 0.080), (E, W_, 0.076)):
            ab = b - a
            t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-9), 0, 1) if (ab @ ab) > 0 else np.zeros(P.shape[:-1])
            c = a + t[..., None] * ab
            L = np.linalg.norm(P - c, axis=-1, keepdims=True)
            P = np.where(L < r + m, c + (P - c) / np.maximum(L, 1e-6) * (r + m), P)
    return P


CLOAK_T = 0.015


def cloak_surface(nu, nv):
    v1 = np.concatenate([np.linspace(0, 0.17, 4)[:-1], np.linspace(0.17, 1.0, nv - 3)])
    U, V_ = np.meshgrid(np.linspace(0, 1, nu), v1, indexing="ij")
    P = cloak_base(U, V_)
    N = grid_normals(P)
    N = -N if (N * (P - axis_ref(P).reshape(P.shape))).sum() < 0 else N
    d, sh = folds(U, V_)
    P = P + N * d[..., None] + unit(np.gradient(P, axis=0)) * sh[..., None]
    P[..., 2] += (0.012 * np.sin(U * 17 + 1) - 0.22 * d) * sstep(0.72, 1.0, V_)      # ridges hang lower than valleys
    for _ in range(4):
        P = arm_push(coat_push(P, 0.026 + CLOAK_T), 0.012 + CLOAK_T)
        Q = P.copy()
        Q[1:-1, 1:-1] = P[1:-1, 1:-1] * 0.6 + 0.1 * (P[:-2, 1:-1] + P[2:, 1:-1] + P[1:-1, :-2] + P[1:-1, 2:])
        P = Q
    return wobble(P), U, V_


def cloak_joints():
    """Six joints for each of the seven chains, on the calm surface of the cloak."""
    R = cloak_ribs()
    kv = _rib_v(R)
    vs = np.linspace(0.155, 0.985, 6)
    return np.stack([cubic(kv, r)(vs) for r in R]), vs


def cloak_w(u, v):
    _, vs = cloak_joints()
    fc = np.clip(u, 0, 1) * 6
    i = np.minimum(np.floor(fc).astype(int), 5)
    t = fc - i
    t = 0.75 * t + 0.25 * t * t * (3 - 2 * t)
    f = (v - vs[0]) / (vs[1] - vs[0])
    a = sstep(-0.55, 0.55, f)
    g = np.clip(f - 0.5, 0, 4)
    r = np.minimum(np.floor(g).astype(int), 3)
    q = g - r
    W = {}
    for c in range(7):
        w = np.where(i == c, 1 - t, 0) + np.where(i + 1 == c, t, 0)
        for k in range(5):
            W[f"Cloak{c}_{k}"] = w * a * (np.where(r == k, 1 - q, 0) + np.where(r + 1 == k, q, 0))
    sh = 0.45 * sstep(0.30, 0.10, np.minimum(u, 1 - u)) * sstep(0.03, 0.10, v)
    W["Chest"] = (1 - a) * (1 - sh)
    W["ShoulderL"], W["ShoulderR"] = (1 - a) * sh * (u < 0.5), (1 - a) * sh * (u >= 0.5)
    return W


def cloak():
    nu, nv = 73, 20
    P, U, V_ = cloak_surface(nu, nv)
    N = grid_normals(P)
    ref = axis_ref(P).reshape(P.shape)
    N = -N if (N * (P - ref)).sum() < 0 else N
    T = CLOAK_T * (1 + 0.55 * sstep(0.90, 1.0, V_))       # a heavy hem
    Q, I, J, L = rim(P, N, T, True, True, False, True)
    p = orient(sheet("cloak", "cloak", Q), ref[I, J].reshape(-1, 3))
    # cloth coordinates: metres across from the middle of the back, metres up from the hem, on the calm surface
    B = cloak_base(U, V_)
    x = np.concatenate([np.zeros((1, nv)), np.cumsum(np.linalg.norm(np.diff(B, axis=0), axis=2), 0)], 0)
    x = x - x[nu // 2]
    y = np.concatenate([np.zeros((nu, 1)), np.cumsum(np.linalg.norm(np.diff(B, axis=1), axis=2), 1)], 1)
    y = y[:, -1:] - y
    p.attr["pq"] = np.stack([-x[I, J], y[I, J]], -1).reshape(-1, 2)
    p.attr["edge"] = (L > 0).astype(float).ravel()
    p.attr["uv01"] = np.stack([U[I, J], V_[I, J]], -1).reshape(-1, 2)
    p.attr["fold"] = folds(U, V_)[0][I, J].ravel()
    p.density = 1.30
    p.weigh(cloak_w(U[I, J].ravel(), V_[I, J].ravel()))
    jj = np.unique(np.concatenate([np.arange(0, nv, 2), [nv - 1]]))                     # the lining needs fewer rows
    q = flip(orient(sheet("lining", "lining", (P - N * T[..., None])[:, jj]), ref[:, jj].reshape(-1, 3)))
    q.attr["pq"] = np.stack([-x, y], -1)[:, jj].reshape(-1, 2)
    q.attr["fold"] = folds(U, V_)[0][:, jj].ravel()
    q.density = 0.45
    q.weigh(cloak_w(U[:, jj].ravel(), V_[:, jj].ravel()))
    out = [p, q] + collar() + clasp()
    for g in out:
        g.obj = "Mage_Cloak"
    return out


MANTLE = Curve([(0.044, -0.246, 1.060), (0.132, -0.214, 1.106), (0.222, -0.110, 1.152), (0.254, 0.036, 1.172), (0.178, 0.186, 1.178), (0.0, 0.240, 1.182),
                (-0.178, 0.186, 1.178), (-0.254, 0.036, 1.172), (-0.222, -0.110, 1.152), (-0.132, -0.214, 1.106), (-0.044, -0.246, 1.060)])

def collar():
    """A big fur collar that lies on the shoulders; its lowest clumps fall over the cloak."""
    def fr(s):
        s = np.asarray(s, float)
        P, T = MANTLE.at(s), MANTLE.tan(s)
        O = unit(P - np.stack([0 * s, 0 * s + 0.01, P[:, 2] - 0.05], 1))
        O = unit(O - T * dot(O, T)[:, None])
        U = np.cross(T, O)
        return P, T, O, np.where((U[:, 2] < 0)[:, None], -U, U)
    size = lambda s: 0.62 + 0.38 * math.sin(pi * min(max(float(s), 0.0), 1.0)) ** 0.6
    rows = [dict(n=17, a0=158, a1=44, W=0.104, H=0.042, shift=0.016, tip=0.014, under=False),
            dict(n=20, a0=104, a1=-8, W=0.100, H=0.046, shift=-0.018, tip=0.030, fall=0.014, under=False),
            dict(n=21, a0=50, a1=-56, W=0.096, H=0.046, shift=0.018, tip=0.040, fall=0.050)]
    out = []
    for p in fur_roll("collar", fr, MANTLE.len, rows, 0.064, 41, closed=False, nc=22, nt=8, size=size):
        x = p.P[:, 0]
        sh = 0.35 * sstep(0.08, 0.21, np.abs(x))
        out.append(p.weigh({"Chest": 1 - sh, "ShoulderL": sh * (x > 0), "ShoulderR": sh * (x <= 0)}))
    return out


def flake2d(x, y, R, w):
    """Distance to a six-armed snowflake of radius R in the plane, stroke half width w."""
    a, r = np.arctan2(x, y), np.hypot(x, y)
    a = np.abs((a + pi / 6) % (pi / 3) - pi / 6)
    px, py = r * np.sin(a), r * np.cos(a)

    def seg(ax, ay, bx, by, w0, w1):
        t = np.clip(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax)**2 + (by - ay)**2), 0, 1)
        return np.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay)) - (w0 + (w1 - w0) * t)
    d = seg(0, 0, 0, R, w * 1.15, w * 0.95)
    d = np.minimum(d, seg(0, R * 0.62, R * 0.235, R * 0.835, w * 0.95, w * 0.75))
    return np.minimum(d, seg(0, R * 0.36, R * 0.185, R * 0.530, w * 0.95, w * 0.75))


def clasp():
    C = V(0, -0.282, 1.066)
    n = unit(V(0, -1, 0.16))
    x = V(1, 0, 0)
    y = np.cross(n, x)
    y = y if y[2] > 0 else -y
    v = Vol(C - 0.066, C + 0.066, 0.0021)

    def f(P):
        d = [P[k] - C[k] for k in range(3)]
        X, Y, Z = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2] for q in (x, y, n))
        q = np.minimum(flake2d(X, Y, 0.048, 0.0060), np.hypot(X, Y) - 0.0185)
        h = np.abs(Z) - (0.0048 + 0.0066 * np.exp(-(X * X + Y * Y) / 0.0135**2))
        r = 0.0027
        return np.sqrt(np.maximum(q + r, 0)**2 + np.maximum(h + r, 0)**2) + np.minimum(np.maximum(q + r, h + r), 0) - r
    v.add(f)
    p = from_volume("clasp", "brass", v, 460, dirs=[n, -n], small=30)
    p.density = 1.4
    out = [p.weigh({"Chest": 1})]
    for sg in (1, -1):                                  # rings that hook into the fur
        q = ring_tube(f"clasp_ring{'L' if sg > 0 else 'R'}", "brass", C + V(sg * 0.054, 0.012, 0.010), unit(V(sg, 0.25, 0.35)), unit(V(0.1 * sg, -0.75, 0.6)),
                      lambda t: (0.0180 * math.cos(t), 0.0120 * math.sin(t)), 0.0040, 4, 10)
        out.append(q.weigh({"Chest": 1}))
    return out


# ---------------------------------------------------------------- staff

PLANE = unit(V(0.70, -0.714, 0))                       # the crook curls in this upright plane
SIDE = np.cross(PLANE, Z3)
SX = V(K.STAFF_X, K.STAFF_Y, 0)


def st(e, z, o=0.0):
    return SX + PLANE * e + Z3 * z + SIDE * o


STAFF_C = Curve([st(0.006, 0.02), st(-0.006, 0.18, 0.004), st(0.009, 0.36, -0.004), st(-0.007, 0.55, 0.005), st(0.003, 0.72), st(0, 0.85), st(0, 0.955), st(0, 1.06), st(0.007, 1.18, -0.004), st(-0.006, 1.31, 0.004),
                 st(0.004, 1.42, -0.003), st(-0.030, 1.512), st(-0.098, 1.586, 0.004), st(-0.152, 1.685), st(-0.153, 1.792, -0.004), st(-0.093, 1.879), st(0.004, 1.912, 0.003), st(0.097, 1.878), st(0.148, 1.796, -0.004), st(0.137, 1.710), st(0.153, 1.650, 0.003), st(0.202, 1.636)], n=1600)
GZ = 0.955                                             # middle of the grip


def staff():
    out = []
    c = STAFF_C
    L = c.len
    kn = c.knots * L
    s = np.unique(np.concatenate([np.linspace(0.03, kn[10], 28), np.linspace(kn[10], L, 34)]))
    r = pchip([0, 0.3, 0.8, 1.2, 1.45, 1.7, 2.0, 2.25, 2.40, L], [0.0215, 0.0225, 0.0230, 0.0240, 0.0285, 0.0280, 0.0250, 0.0200, 0.0155, 0.0095])(s)
    knots = [(0.27, 0.0085, 1.0), (0.58, 0.0100, 3.4), (1.225, 0.0095, 5.0), (1.40, 0.0090, 2.0), (1.63, 0.0105, 4.4), (1.86, 0.0080, 0.6), (2.08, 0.0070, 2.6)]
    nt = 10
    S, H = np.meshgrid(s, np.linspace(0, TAU, nt), indexing="ij")
    grip = 1 - bump(S, GZ, 0.20)
    R = r[:, None] * (1 + 0.075 * np.cos(3 * H + S * 11) * grip + 0.05 * np.cos(2 * H - S * 7 + 1) * grip)
    for z, a, t0 in knots:
        R = R + a * np.exp(-((S - z) / 0.030)**2) * (0.45 + 0.55 * np.cos(H - t0)) + a * 0.35 * np.exp(-((S - z) / 0.055)**2)
    P = sweep(c, s / L, np.linspace(0, TAU, nt), lambda A_, B_: (R * np.cos(H), R * np.sin(H)), PLANE)
    e0, e1 = c.at(np.array([s[0] / L]))[0], c.at(np.array([1.0]))[0] + c.tan(np.array([1.0]))[0] * 0.008
    P = np.concatenate([np.repeat(e0[None, None], nt, 1), P, np.repeat(e1[None, None], nt, 1)], 0)
    p = sheet("shaft", "wood", P)
    ss = np.concatenate([[s[0]], s, [L]])
    S2, H2 = np.meshgrid(ss, np.linspace(0, TAU, nt), indexing="ij")
    p.attr["pq"] = np.stack([S2, H2 * 0.026], -1).reshape(-1, 2)
    p.attr["lat"] = H2.ravel()
    p.info["knots"] = knots
    orient(p, grid_ref(np.concatenate([e0[None], c.at(s / L), c.at(np.array([1.0]))]), nt))
    p.density = 1.25
    out.append(p)

    def twig(name, s0, pts, r0, r1, n=5, k=6):          # broken twigs, and a tendril that curls towards the crystal
        a = c.at(np.array([s0 / L]))[0]
        pts = [a, a + pts[0] * pts[1] * 0.5, a + pts[0] * pts[1]] if isinstance(pts, tuple) else [a] + pts
        q = np.linspace(0, 1, n)
        g = tube(name, "wood", Curve(pts), q, mix(r0, r1, q**0.8) + r0 * 0.55 * np.exp(-(q / 0.16)**2), k, V(0.3, 0.2, 1), capped=True)
        g.attr["pq"][:, 0] += s0
        g.attr["lat"] = g.attr["pq"][:, 1] / max(g.attr["pq"][:, 1].max(), 1e-6) * TAU
        return g
    out.append(twig("twig0", 0.58, (unit(-PLANE * 0.8 + SIDE * 0.3 + V(0, 0, 0.8)), 0.055), 0.0120, 0.0078))
    out.append(twig("twig1", 1.40, (unit(PLANE + V(0, 0, 0.75)), 0.080), 0.0130, 0.0066))
    out.append(twig("twig2", 1.63, (unit(-PLANE * 0.9 - V(0, 0, 0.15) + SIDE * 0.4), 0.048), 0.0115, 0.0076))
    out.append(twig("tendril", 1.50, [st(0.030, 1.560, 0.012), st(0.054, 1.612, 0.020), st(0.034, 1.655, 0.026), st(0.000, 1.650, 0.018), st(0.004, 1.624, 0.010)], 0.0108, 0.0040, 12, 5))

    z = np.linspace(GZ - 0.123, GZ + 0.123, 21)          # leather wrap at the grip
    f = (z - z[0]) / 0.0308 % 1.0
    rw = 0.0272 + 0.0040 * np.where(f < 0.80, f / 0.80, (1 - f) / 0.20)
    rw[0] = rw[-1] = 0.0235
    a = np.linspace(0, TAU, 11)
    g = sheet("wrap", "leather", np.array([[st(0, zz) + V(q * math.cos(t), q * math.sin(t), 0.010 * math.sin(t)) for t in a] for zz, q in zip(z, rw)]))
    g.attr["pq"] = np.stack([np.repeat(a[None], len(z), 0) * 0.028, np.repeat((z - z[0])[:, None], len(a), 1)], -1).reshape(-1, 2)
    g.info["wrap"] = 0.0308
    out.append(orient(g, grid_ref(np.array([st(0, zz) for zz in z]), len(a))))

    b0 = c.at(np.array([0.03 / L]))[0]                   # brass: the foot stands exactly on the ground
    prof = [(0.0000, 0.0), (0.0006, 0.0160), (0.0070, 0.0240), (0.0210, 0.0290), (0.0250, 0.0320), (0.0330, 0.0320), (0.0380, 0.0288), (0.0740, 0.0278), (0.0790, 0.0308), (0.0870, 0.0308), (0.0910, 0.0200)]
    g = sheet("ferrule_foot", "brass", np.array([[V(b0[0] + rr * math.cos(t), b0[1] + rr * math.sin(t), zz) for t in a] for zz, rr in prof]))
    out.append(orient(g, grid_ref(np.array([V(b0[0], b0[1], max(zz, 0.004)) for zz, _ in prof]), 11)))
    hz, hs = c.at(c.S)[:, 2][:1000], c.S[:1000] * L
    ring = np.array([(-0.0125, 0.0215), (-0.0120, 0.0300), (-0.0065, 0.0330), (0.0065, 0.0330), (0.0120, 0.0300), (0.0125, 0.0215)])
    for nm, zz, k, dr in (("ferrule_grip", GZ + 0.131, 1.0, 0.0), ("ferrule_low", GZ - 0.133, 1.0, 0.0), ("ferrule_top", 1.345, 1.7, 0.0032)):
        out.append(tube(nm, "brass", c, (np.interp(zz, hz, hs) + ring[:, 0] * k) / L, ring[:, 1] + dr, 10, PLANE))

    def string(name, pts):                               # two charms on strings
        return tube(name, "cord", Curve(pts), np.linspace(0, 1, 6), np.full(6, 0.0026), 4, PLANE)
    out.append(string("string0", [st(0.036, 1.338, 0.006), st(0.048, 1.312, 0.008), st(0.050, 1.254, 0.008), st(0.049, 1.198, 0.008)]))
    out.append(string("string1", [st(-0.010, 1.338, 0.036), st(-0.014, 1.310, 0.048), st(-0.016, 1.276, 0.050), st(-0.015, 1.243, 0.050)]))
    C = st(0.049, 1.168, 0.008)                          # a brass snowflake
    v = Vol(C - 0.044, C + 0.044, 0.0019)

    def fl(P):
        d = [P[k] - C[k] for k in range(3)]
        X, Z = d[0] * PLANE[0] + d[1] * PLANE[1], d[0] * SIDE[0] + d[1] * SIDE[1]
        return np.maximum(np.minimum(flake2d(X, d[2], 0.031, 0.0042), np.hypot(X, d[2]) - 0.0105), np.abs(Z) - 0.0038)
    v.add(fl)
    out.append(from_volume("charm_flake", "brass", v, 230, dirs=[SIDE, -SIDE], small=20))
    C = st(-0.015, 1.226, 0.050)                         # a turned wooden bead with a drop of ice
    prof = [(0.018, 0.0), (0.0160, 0.0075), (0.006, 0.0140), (-0.006, 0.0125), (-0.0125, 0.0060), (-0.0150, 0.0085), (-0.032, 0.0105), (-0.054, 0.0066), (-0.074, 0.0)]
    a = np.linspace(0, TAU, 8)
    Q = np.array([[C + V(rr * math.cos(t), rr * math.sin(t), zz) for t in a] for zz, rr in prof])
    out.append(orient(sheet("charm_bead", "cord", Q[:5]), C))
    out.append(orient(sheet("charm_ice", "ice", Q[4:]), C - V(0, 0, 0.037)))

    def on_curl(a_, b_, h):                              # snow on the curl
        q = (kn[16] + a_ * 0.190) / L
        T = c.tan(q)
        up = unit(Z3 - T * T[..., 2:3])
        an = b_ * 1.15
        return c.at(q) + (0.0265 + h)[..., None] * (np.cos(an)[..., None] * up + np.sin(an)[..., None] * np.cross(T, up))
    out.append(pillow("snow_curl", on_curl, 0.026, 12, 18))
    for g in out:
        g.obj = "Mage_Staff"
        if g.mat == "wood":
            g.density = 1.25
        g.weigh({"Staff": 1})

    C = K.CRYSTAL                                        # the crystal
    a = np.arange(7) * TAU / 6 + 0.25
    k = np.array([1.0, 0.86, 1.08, 0.94, 1.05, 0.90, 1.0])
    lv = [(-0.106, 0.0, 0.004, -0.003), (-0.056, 0.038, 0, 0), (-0.012, 0.0505, 0, 0), (0.036, 0.0455, 0, 0), (0.112, 0.0, -0.006, 0.004)]
    lev = np.array([[C + V(rr * k[i] * math.cos(t) + ox, rr * k[i] * math.sin(t) + oy, zz + (0.011 * math.sin(i % 6 * 2.1) if rr else 0)) for i, t in enumerate(a)] for zz, rr, ox, oy in lv])
    P, F, uv = [], [], []
    for j in range(4):
        for i in range(6):
            q = [lev[j, i], lev[j, i + 1], lev[j + 1, i + 1], lev[j + 1, i]]
            q = [lev[0, 0], lev[1, i + 1], lev[1, i]] if j == 0 else [lev[3, i], lev[3, i + 1], lev[4, 0]] if j == 3 else q
            b = len(P)
            P += q
            F.append([b, b + 1, b + 2, b + 3 if len(q) == 4 else -1])
            uv += [(i / 6, j / 4), ((i + 1) / 6, j / 4), ((i + 1) / 6, (j + 1) / 4), (i / 6, (j + 1) / 4)][:len(q)]
    g = Part("crystal", "crystal", np.array(P), np.array(F), np.array(uv) * 0.2)
    for i, f in enumerate(g.F):                          # hard facets that look outwards
        q = g.P[f[f >= 0]]
        if np.cross(q[1] - q[0], q[2] - q[0]) @ (q.mean(0) - C) < 0:
            g.F[i] = [f[2], f[1], f[0], -1] if f[3] < 0 else [f[3], f[2], f[1], f[0]]
    g.flat = True
    g.obj = "Mage_Crystal"
    return out + [g.weigh({"StaffTip": 1})]


# ---------------------------------------------------------------- everything

BUILDERS = [("furatlas", furatlas), ("coat", coat), ("belt", belt), ("toggles", toggles), ("pouch", pouch), ("icicles", icicles), ("sleeveL", lambda: sleeve("L")), ("sleeveR", lambda: sleeve("R")),
            ("mittenL", lambda: mitten("L")), ("mittenR", lambda: mitten("R")), ("cuffs", cuffs), ("trousers", trousers), ("boots", boots), ("head", head), ("hair", hair), ("hat", hat),
            ("scarf", scarf), ("cloak", cloak), ("staff", staff)]


def bones():
    """Full skeleton: name -> (head, tail, parent, direction of Z)."""
    b = K.base_bones()
    J, _ = cloak_joints()
    for c in range(7):
        for r in range(5):
            a = J[c, r]
            b[f"Cloak{c}_{r}"] = (a, J[c, r + 1], "Chest" if r == 0 else f"Cloak{c}_{r - 1}", unit(a * V(1 if c in (0, 6) else 0.7, 1, 0)))
    for c in range(8):
        q = [coat_ring(z, c * TAU / 8, -0.004) for z in K.SKIRT_Z]
        for r in range(2):
            b[f"Skirt{c}_{r}"] = (q[r], q[r + 1], "Hips" if r == 0 else f"Skirt{c}_{r - 1}", unit(q[0] * V(1, 1, 0)))
    for nm, J in scarf_joints().items():
        for r in range(8):
            b[f"Scarf{nm}_{r}"] = (J[r], J[r + 1], "Chest" if r == 0 else f"Scarf{nm}_{r - 1}", V(0, 1, 0))
    H = hat_put(CONE.at(np.linspace(0.085, CONE.len - 0.006, 5) / CONE.len))
    for r in range(4):
        b[f"Hat_{r}"] = (H[r], H[r + 1], "Head" if r == 0 else f"Hat_{r - 1}", V(0, -1, 0))
    return b


def refresh(names=None):
    """Build pieces and store them for Blender and for the painter."""
    os.makedirs(WORK, exist_ok=True)
    for nm, f in BUILDERS:
        if names and nm not in names:
            continue
        t = time.time()
        FUR.clear()
        VOLS.clear()
        q = f()
        with open(os.path.join(WORK, f"part_{nm}.pkl"), "wb") as fh:
            pickle.dump(dict(parts=[p.__dict__ for p in q], fur=dict(FUR)), fh)
        for k, v in VOLS.items():
            M, t0 = getattr(v, "frame", (np.eye(3), np.zeros(3)))
            np.savez(os.path.join(WORK, f"vol_{k}.npz"), D=v.D.astype(np.float16), lo=v.lo, h=v.h, M=M, t=t0)
        print(f"{nm:9s} {len(q):3d} pieces {sum(len(p.tris()) for p in q):6d} triangles {time.time() - t:6.1f} s", flush=True)


def stored(names=None):
    """Pieces from disk."""
    out, fur = [], {}
    for nm, _ in BUILDERS:
        if names and nm not in names:
            continue
        with open(os.path.join(WORK, f"part_{nm}.pkl"), "rb") as fh:
            d = pickle.load(fh)
        for s in d["parts"]:
            p = Part.__new__(Part)
            p.__dict__.update(s)
            out.append(p)
        fur.update(d["fur"])
    return out, fur


if __name__ == "__main__":
    refresh(sys.argv[1:])
