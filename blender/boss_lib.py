"""Shared modelling helpers for Old Cinderbelly and the cinderlings.

Everything is built from parametric surfaces, so the same function makes the light game mesh and the
dense one that is baked onto it: call a part with q.hi False or True.

Axes: Blender, Z up, the creature faces -Y, his left hand is +X.
"""
import math

import bpy
import numpy as np

TAU = math.tau


# ------------------------------------------------------------------ small maths
def A(*v):
    return np.array(v, float)


def unit(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-12)


def sstep(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def rx(d):
    c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def ry(d):
    c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rz(d):
    c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def rot(x=0, y=0, z=0):
    return rz(z) @ ry(y) @ rx(x)


def basis(z, x=None):
    """3x3 with columns X, Y, Z; Z along z, X as near to x as possible."""
    z = unit(z)
    x = A(1, 0, 0) if x is None else np.asarray(x, float)
    x = x - z * (x @ z)
    if np.linalg.norm(x) < 1e-6:
        x = np.cross(A(0, 1, 0), z)
    x = unit(x)
    return np.stack([x, np.cross(z, x), z], 1)


# ------------------------------------------------------------------ noise
class GNoise:
    """Smooth gradient noise, about -1..1, on arrays of points."""

    def __init__(self, seed=0):
        r = np.random.default_rng(seed)
        p = r.permutation(256)
        self.p = np.concatenate([p, p, p])
        self.g = unit(r.normal(size=(256, 3)))

    def __call__(self, P):
        P = np.asarray(P, float)
        i = np.floor(P).astype(np.int64)
        f = P - i
        u = f * f * f * (f * (f * 6 - 15) + 10)
        i = i & 255
        out = 0
        for dx in (0, 1):
            wx = u[..., 0] if dx else 1 - u[..., 0]
            for dy in (0, 1):
                wy = u[..., 1] if dy else 1 - u[..., 1]
                for dz in (0, 1):
                    wz = u[..., 2] if dz else 1 - u[..., 2]
                    h = self.p[self.p[self.p[(i[..., 0] + dx) & 255] + ((i[..., 1] + dy) & 255)] + ((i[..., 2] + dz) & 255)]
                    g = self.g[h]
                    d = g[..., 0] * (f[..., 0] - dx) + g[..., 1] * (f[..., 1] - dy) + g[..., 2] * (f[..., 2] - dz)
                    out = out + wx * wy * wz * d
        return out * 1.6


def fbm(n, P, oct=4, gain=0.5, lac=2.03):
    P = np.asarray(P, float)
    a, s, t = 1.0, 0, 0
    for k in range(oct):
        s = s + a * n(P * lac ** k + 17.3 * k)
        t += a
        a *= gain
    return s / t


_WN = [GNoise(s) for s in (11, 12, 13)]


def warp(P, amp, freq, seed=0.0):
    """Hand-made unevenness: a slow push of every point, a function of place only, so that the light and
    the dense mesh stay on top of each other."""
    P = np.asarray(P, float)
    Q = P * freq + seed
    return P + amp * np.stack([n(Q) for n in _WN], -1)


def dent(P, centre, radius, push):
    """Knock a dent: move points near centre by the vector push."""
    P = np.asarray(P, float)
    d = np.linalg.norm(P - np.asarray(centre, float), axis=-1) / radius
    w = np.where(d < 1, (1 - d * d) ** 2, 0)
    return P + w[..., None] * np.asarray(push, float)


# ------------------------------------------------------------------ curves
def catmull(pts, n, closed=False, dims=None, even=True):
    """n points on a smooth curve through pts (any number of columns; extra columns such as a radius go
    along). Spaced evenly by length measured on the first dims columns."""
    p = np.asarray(pts, float)
    k = len(p)
    dims = dims or min(3, p.shape[1])
    if closed:
        q = np.concatenate([p[-1:], p, p[:2]])
        segs = k
    else:
        q = np.concatenate([2 * p[:1] - p[1:2], p, 2 * p[-1:] - p[-2:-1]])
        segs = k - 1
    m = 48
    out = []
    for s in range(segs):
        p0, p1, p2, p3 = q[s], q[s + 1], q[s + 2], q[s + 3]
        t01 = max(np.linalg.norm((p1 - p0)[:dims]) ** 0.5, 1e-6)
        t12 = max(np.linalg.norm((p2 - p1)[:dims]) ** 0.5, 1e-6)
        t23 = max(np.linalg.norm((p3 - p2)[:dims]) ** 0.5, 1e-6)
        m1 = (p2 - p1) + t12 * ((p1 - p0) / t01 - (p2 - p0) / (t01 + t12))
        m2 = (p2 - p1) + t12 * ((p3 - p2) / t23 - (p3 - p1) / (t12 + t23))
        t = np.linspace(0, 1, m, endpoint=False)[:, None]
        out.append((2 * p1 - 2 * p2 + m1 + m2) * t ** 3 + (-3 * p1 + 3 * p2 - 2 * m1 - m2) * t ** 2 + m1 * t + p1)
    d = np.concatenate(out + [p[:1] if closed else p[-1:]])
    if not even:
        idx = np.linspace(0, len(d) - 1, n + (1 if closed else 0))
        r = np.stack([np.interp(idx, np.arange(len(d)), d[:, c]) for c in range(d.shape[1])], 1)
        return r[:-1] if closed else r
    return resample(d, n + (1 if closed else 0), dims)[: n if closed else None]


def resample(d, n, dims=None):
    d = np.asarray(d, float)
    dims = dims or min(3, d.shape[1])
    l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(d[:, :dims], axis=0), axis=1))])
    t = np.linspace(0, l[-1], n)
    return np.stack([np.interp(t, l, d[:, c]) for c in range(d.shape[1])], 1)


def round_poly(pts, r, seg=2, closed=False):
    """Polyline with rounded corners. pts: (x, y) or (x, y, tag); r: one radius or one per point. Returns
    points (k, 2) and the tag of the stretch that starts at each point."""
    P = [np.array(p[:2], float) for p in pts]
    tag = [p[2] if len(p) > 2 else 0 for p in pts]
    n = len(P)
    R = r if hasattr(r, "__len__") else [r] * n
    out, tags = [], []
    for i in range(n):
        if (not closed and i in (0, n - 1)) or R[i] <= 0:
            out.append(P[i])
            tags.append(tag[i])
            continue
        a, b, c = P[i - 1], P[i], P[(i + 1) % n]
        la, lc = np.linalg.norm(a - b), np.linalg.norm(c - b)
        d = min(R[i], la * 0.49, lc * 0.49)
        p0, p2 = b + (a - b) / la * d, b + (c - b) / lc * d
        for k in range(seg + 1):
            t = k / seg
            # a shade fuller than a plain parabola, close to a circle arc
            w = 0.8
            den = (1 - t) ** 2 + 2 * w * t * (1 - t) + t * t
            out.append(((1 - t) ** 2 * p0 + 2 * w * t * (1 - t) * b + t * t * p2) / den)
            tags.append(tag[i - 1] if k < (seg + 1) // 2 else tag[i])
    return np.array(out), tags


def curve_from_bend(kappa, length, n=400):
    """Integrate a bend-per-length function (s in 0..1, returns radians per unit) into a plane curve."""
    s = np.linspace(0, 1, n)
    k = kappa(s)
    a = np.concatenate([[0], np.cumsum((k[1:] + k[:-1]) / 2 * np.diff(s) * length)])
    ds = length / (n - 1)
    x = np.concatenate([[0], np.cumsum((np.cos(a[1:]) + np.cos(a[:-1])) / 2 * ds)])
    y = np.concatenate([[0], np.cumsum((np.sin(a[1:]) + np.sin(a[:-1])) / 2 * ds)])
    return np.stack([x, y], 1)


def scroll(a, b, turn_a=1.3, turn_b=1.3, bow=0.6, s_shape=False, flip=False, n=48, tight=0.12):
    """An ironwork scroll whose two curled ends sit at a and b (2D). turn_*: turns of each curl, 0 for a
    plain end. s_shape: the curls wind opposite ways."""
    sa, sb = tight, tight
    ka = turn_a * TAU / max(sa * 1.6, 1e-3)
    kb = turn_b * TAU / max(sb * 1.6, 1e-3)

    def kap(s):
        k = bow * 2.2 + ka * np.exp(-(s / sa) ** 1.15) + (-1 if s_shape else 1) * kb * np.exp(-((1 - s) / sb) ** 1.15)
        if s_shape:
            k = k - bow * 2.2 + bow * 2.2 * (1 - 2 * s)
        return k

    c = curve_from_bend(kap, 1.0, 900)
    # centres of the curls
    ca = c[: max(3, int(900 * sa * 0.35))].mean(0) if turn_a > 0 else c[0]
    cb = c[-max(3, int(900 * sb * 0.35)):].mean(0) if turn_b > 0 else c[-1]
    if flip:
        c, ca, cb = c * [1, -1], ca * [1, -1], cb * [1, -1]
    a, b = np.asarray(a, float), np.asarray(b, float)
    u, v = cb - ca, b - a
    z = complex(*v) / complex(*u)
    w = (c - ca)[:, 0] + 1j * (c - ca)[:, 1]
    w = w * z
    p = np.stack([w.real, w.imag], 1) + a
    return resample(p, n, 2)


# ------------------------------------------------------------------ geometry
class Geo:
    """Loose geometry with metre-sized UV islands and a paint number on every face. Kept as chunks of arrays:
    V (k, 3) points, F (k, 4) corners with -1 as the fourth of a triangle, UV (k, 4, 2), M (k,) paint, I (k,) island."""

    def __init__(self):
        self.V, self.F, self.UV, self.M, self.I = [], [], [], [], []
        self.nv = 0
        self.ni = 0

    @staticmethod
    def _tidy(F, U, M, I):
        """Quads with a corner twice become triangles; what is thinner still goes."""
        F, U = F.copy(), U.copy()
        tri = F[:, 3] < 0
        e01, e12 = F[:, 0] == F[:, 1], F[:, 1] == F[:, 2]
        e23, e30 = (F[:, 2] == F[:, 3]) & ~tri, (F[:, 3] == F[:, 0]) & ~tri
        diag = (F[:, 0] == F[:, 2]) | ((F[:, 1] == F[:, 3]) & ~tri)
        many = e01.astype(int) + e12 + e23 + e30
        bad = diag | (many > 1) | (tri & (many > 0))
        for e, order in ((e01, (0, 2, 3)), (e12, (0, 1, 3)), (e23, (0, 1, 2)), (e30, (0, 1, 2))):
            r = np.nonzero(e & ~bad)[0]
            if len(r):
                F[r, :3], U[r, :3] = F[r][:, order], U[r][:, order]
                F[r, 3] = -1
        if bad.any():
            F, U, M, I = F[~bad], U[~bad], M[~bad], I[~bad]
        return F, U, M, I

    def _put(self, F, U, M, I):
        self.F.append(F.astype(np.int32))
        self.UV.append(U.astype(np.float32))
        self.M.append(M.astype(np.int32))
        self.I.append(I.astype(np.int32))

    def grid(self, P, closed=False, ring=False, mat=0, flip=False, uv=None, dens=1.0, gores=1, mask=None):
        """P[i, j, 3]: i along, j around. closed: j wraps. ring: i wraps as well (torus). mat: a number or one
        per row. uv: (i, j, 2) in metres, or made from arc lengths."""
        P = np.asarray(P, float)
        m, n = P.shape[:2]
        base = self.nv
        pole = np.ptp(P, axis=1).max(1) < 1e-9
        count = np.where(pole, 1, n)
        start = base + np.concatenate([[0], np.cumsum(count)[:-1]])
        index = start[:, None] + np.where(pole[:, None], 0, np.arange(n)[None])
        take = np.ones((m, n), bool)
        take[pole, 1:] = False
        vs = P[take]
        self.V.append(vs)
        self.nv += len(vs)
        nj = n if closed else n - 1
        mi = m if ring else m - 1
        per = max(1, int(math.ceil(nj / gores)))
        jj, ii = (x.ravel() for x in np.meshgrid(np.arange(nj), np.arange(mi), indexing="ij"))
        if mask is not None:
            k = np.asarray(mask, bool)[ii, jj]
            ii, jj = ii[k], jj[k]
        j1, i1 = (jj + 1) % n, (ii + 1) % m
        g = jj // per
        F = np.stack([index[ii, jj], index[ii, j1], index[i1, j1], index[i1, jj]], 1)
        if uv is None:
            # arc-length UVs, one centred strip per gore
            Pw = np.concatenate([P, P[:, :1]], 1) if closed else P
            s = np.concatenate([np.zeros((m, 1)), np.cumsum(np.linalg.norm(np.diff(Pw, axis=1), axis=2), 1)], 1)
            Pv = np.concatenate([P, P[:1]], 0) if ring else P
            vv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Pv, axis=0), axis=2).mean(1))])
            if ring:
                s = np.concatenate([s, s[:1]], 0)
            pl = np.concatenate([pole, pole[:1]]) if ring else pole
            a, b = np.minimum(g * per, nj), np.minimum((g + 1) * per, nj)
            c0, c1 = (s[ii, a] + s[ii, b]) / 2, (s[ii + 1, a] + s[ii + 1, b]) / 2
            z0, z1 = pl[ii], pl[ii + 1]
            u = [np.where(z0, 0, s[ii, jj] - c0), np.where(z0, 0, s[ii, jj + 1] - c0), np.where(z1, 0, s[ii + 1, jj + 1] - c1), np.where(z1, 0, s[ii + 1, jj] - c1)]
            U = np.stack([np.stack(u, 1), np.stack([vv[ii], vv[ii], vv[ii + 1], vv[ii + 1]], 1)], 2)
        else:
            uv = np.asarray(uv, float)
            jr = jj + 1 if uv.shape[1] > n else j1
            U = np.stack([uv[ii, jj], uv[ii, jr], uv[i1, jr], uv[i1, jj]], 1)
        if flip:
            F, U = F[:, ::-1], U[:, ::-1] * [-1, 1]
        if getattr(mat, "ndim", 0) == 2:
            mm = np.asarray(mat)[ii, jj]
        elif hasattr(mat, "__len__"):
            mm = np.asarray(list(mat))[ii]
        else:
            mm = np.full(len(ii), int(mat))
        self._put(*self._tidy(F, U * dens, mm, self.ni + g))
        self.ni += gores
        return self

    # ---------------- made from grids
    def lathe(self, prof, n, M=None, c=(0, 0, 0), mat=None, fn=None, a0=0.0, a1=None, dens=1.0, gores=1, flip=False, r=0.0, seg=1):
        """prof: list of (radius, height[, mat]) going up. r, seg: corner rounding. a0, a1: degrees, for a part
        of a turn. fn(P, ang, k): last touch on the points."""
        if r or (len(prof[0]) > 2):
            pr, tags = round_poly(prof, r, seg)
        else:
            pr, tags = np.asarray(prof, float), [0] * len(prof)
        if mat is not None:
            tags = mat
        full = a1 is None
        a = np.radians(a0) + (np.linspace(0, TAU, n, endpoint=False) if full else np.linspace(0, math.radians(a1 - a0), n))
        P = np.stack([pr[:, :1] * np.cos(a), pr[:, :1] * np.sin(a), np.repeat(pr[:, 1:2], n, 1)], -1)
        if fn is not None:
            P = fn(P, a, pr)
        M = np.eye(3) if M is None else M
        P = P @ np.asarray(M).T + np.asarray(c, float)
        return self.grid(P, closed=full, mat=tags, dens=dens, gores=gores, flip=flip)

    def tube(self, path, rad, n, up=None, shape=None, cap="round", mat=0, capseg=2, caplen=1.0, dens=1.0, ring=False, twist=None):
        """Sweep. rad: number, (m,) or (m, 2): half width across (along up) and sideways. cap: round, flat, open
        or a pair of these. shape(ang) -> (x, y) replaces the circle."""
        p = np.asarray(path, float)
        m = len(p)
        rad = np.broadcast_to(np.asarray(rad, float), (m,)) if np.ndim(rad) < 2 else np.asarray(rad, float)
        if rad.ndim == 1:
            rad = np.stack([rad, rad], 1)
        if ring:
            T = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0))
        else:
            T = unit(np.gradient(p, axis=0))
        N = np.zeros_like(p)
        if up is not None:
            U = np.broadcast_to(np.asarray(up, float), p.shape)
            N = unit(U - T * np.sum(U * T, 1, keepdims=True))
        else:
            v = A(0, 0, 1) if abs(T[0][2]) < 0.9 else A(0, 1, 0)
            v = unit(v - T[0] * (v @ T[0]))
            for i in range(m):
                v = unit(v - T[i] * (v @ T[i]))
                N[i] = v
        B = np.cross(T, N)
        ang = np.linspace(0, TAU, n, endpoint=False)
        sx, sy = (np.cos(ang), np.sin(ang)) if shape is None else shape(ang)
        if twist is not None:
            tw = np.radians(np.broadcast_to(np.asarray(twist, float), (m,)))[:, None]
            N, B = N * np.cos(tw) + B * np.sin(tw), B * np.cos(tw) - N * np.sin(tw)
        P = p[:, None] + rad[:, :1, None] * sx[None, :, None] * N[:, None] + rad[:, 1:2, None] * sy[None, :, None] * B[:, None]
        rows = [P[i] for i in range(m)]
        mats = list(mat) if hasattr(mat, "__len__") else [mat] * m
        if not ring:
            c0, c1 = (cap, cap) if isinstance(cap, str) else cap
            for end, kind in ((0, c0), (1, c1)):
                i = 0 if end == 0 else m - 1
                d = -T[i] if end == 0 else T[i]
                ctr, r = p[i], rad[i].mean() * caplen
                extra = []
                if kind == "round":
                    for k in range(1, capseg + 1):
                        f = k / capseg * math.pi / 2
                        extra.append(ctr + (P[i] - ctr) * max(math.cos(f), 0.0) + d * r * math.sin(f) if k < capseg else np.repeat((ctr + d * r)[None], n, 0))
                elif kind == "flat":
                    extra = [np.repeat(ctr[None], n, 0)]
                if end == 0:
                    rows = extra[::-1] + rows
                    mats = [mats[0]] * len(extra) + mats
                else:
                    rows = rows + extra
                    mats = mats + [mats[-1]] * len(extra)
        return self.grid(np.array(rows), closed=True, ring=ring, mat=mats, dens=dens)

    def strip(self, inner, outer, prof, mapf, mat=0, closed=True, ring=False, dens=1.0, planar=True, flip=False):
        """A frame between two outlines (n, 2) on a surface: prof lists (s, h): s 0 at the inner outline, 1 at the
        outer, h the height over the surface. Outlines run anticlockwise seen from outside."""
        inner, outer = np.asarray(inner, float), np.asarray(outer, float)
        rows, uv, d = [], [], 0.0
        prev = None
        for s, h in prof:
            q = inner + (outer - inner) * s
            rows.append(mapf(q[:, 0], q[:, 1], np.full(len(q), float(h))))
            if prev is not None:
                d += abs(h - prev)
            prev = h
            # walls are laid flat outside / inside the outline
            nrm = unit(outer - inner)
            uv.append(q + nrm * 0)
        rows = np.array(rows)
        # rings run from inside to outside, which faces inwards: turn over
        return self.grid(rows, closed=closed, ring=ring, mat=mat, flip=not flip, dens=dens)

    def patch(self, G, mapf, h, mat=0, dens=1.0, planar=True, flip=False):
        """A sheet: G (i, j, 2) surface coordinates, i up, j to the right; h number or (i, j)."""
        G = np.asarray(G, float)
        P = mapf(G[..., 0], G[..., 1], np.broadcast_to(np.asarray(h, float), G.shape[:2]))
        return self.grid(P, mat=mat, uv=G if planar else None, dens=dens, flip=flip)

    def slab(self, o, mapf, top, thick, bevel, mat=0, bseg=1, rings=3, back=True, dens=1.0, backdens=0.35, wall=None):
        """A thick plate with bevelled edges on a surface. o (n, 2): its outline, anticlockwise seen from outside, any
        shape that can be seen whole from its middle. top: height of its face. The face is laid in rings round the middle."""
        o = np.asarray(o, float)
        ctr = (o.min(0) + o.max(0)) / 2
        e0, e1 = unit(o - np.roll(o, 1, 0)), unit(np.roll(o, -1, 0) - o)
        n0, n1 = np.stack([e0[:, 1], -e0[:, 0]], 1), np.stack([e1[:, 1], -e1[:, 0]], 1)
        # mitred: every side moves in by the same amount
        m = unit(n0 + n1)
        out = m / np.maximum(np.sum(m * n0, 1, keepdims=True), 0.5)
        io = o - out * bevel
        # neighbours that would run past a corner stop at it
        n = len(o)
        for c in np.nonzero(np.sum(e0 * e1, 1) < 0.85)[0]:
            for d in (1, -1):
                w = e1[c] if d == 1 else -e0[c]
                for k in range(1, n // 4):
                    j = (c + d * k) % n
                    if (io[j] - io[c]) @ w > 1e-6:
                        break
                    io[j] = io[c]
        ks = np.linspace(1, 0, rings + 1)
        G = np.array([ctr + (io - ctr) * k for k in ks])
        wrap = lambda U: np.concatenate([U, U[:, :1]], 1)
        self.grid(mapf(G[..., 0], G[..., 1], np.full(G.shape[:2], float(top))), closed=True, mat=mat, uv=wrap(G), dens=dens)
        isl = self.ni - 1
        bot = top - thick
        rows, uvs = [mapf(io[:, 0], io[:, 1], np.full(len(o), float(top)))], [io]
        for k in range(1, bseg + 1):
            f = k / bseg * math.pi / 2
            q = io + out * bevel * math.sin(f)
            rows.append(mapf(q[:, 0], q[:, 1], np.full(len(o), top - bevel * (1 - math.cos(f)))))
            uvs.append(io + out * bevel * f)
        rows.append(mapf(o[:, 0], o[:, 1], np.full(len(o), bot)))
        uvs.append(io + out * (bevel * math.pi / 2 + max(top - bevel - bot, 0.0)))
        self.grid(np.array(rows), closed=True, mat=mat if wall is None else wall, uv=wrap(np.array(uvs)) * [-1, 1], dens=dens, flip=True)
        # one island with the face
        self.I[-1][self.I[-1] == self.ni - 1] = isl
        if back:
            R = np.array([ctr + (o - ctr) * k for k in (1.0, 0.5, 0.0)])
            self.grid(mapf(R[..., 0], R[..., 1], np.full(R.shape[:2], bot)), closed=True, mat=mat if wall is None else wall, uv=wrap(R), dens=dens * backdens, flip=True)
        return self

    def dome(self, a, b, r, mapf, n=8, rings=2, h=0.6, mat=0, base=0.0, dens=1.0, flange=0.0):
        """A rivet head on a surface at (a, b)."""
        ang = np.linspace(0, TAU, n, endpoint=False)
        rows = []
        prof = [(1.0, 0.0)]
        if flange:
            prof = [(1 + flange, -0.05), (1 + flange * 0.5, flange * 0.18), (1.0, flange * 0.4)]
        for k in range(1, rings + 1):
            f = k / rings * math.pi / 2
            prof.append((math.cos(f), math.sin(f) * h + (flange * 0.4 if flange else 0)))
        for s, z in prof:
            rows.append(mapf(a + np.cos(ang) * r * s, b + np.sin(ang) * r * s, np.full(n, base + z * r)))
        rows[-1] = np.repeat(rows[-1].mean(0)[None], n, 0)
        return self.grid(np.array(rows), closed=True, mat=mat, dens=dens)

    def surf_tube(self, path, rad, mapf, n=8, flat=0.7, sink=0.0, mat=0, cap="round", capseg=2, ring=False, dens=1.0):
        """Raised ironwork: a tube that follows a path (m, 2) drawn on a surface."""
        path = np.asarray(path, float)
        rad = np.broadcast_to(np.asarray(rad, float), (len(path),))
        z = np.zeros(len(path))
        p = mapf(path[:, 0], path[:, 1], z - sink * rad)
        up = unit(mapf(path[:, 0], path[:, 1], z + 1e-3) - mapf(path[:, 0], path[:, 1], z))
        return self.tube(p, np.stack([rad * flat, rad], 1), n, up=up, cap=cap, capseg=capseg, mat=mat, ring=ring, dens=dens)

    # ---------------- whole-geometry edits
    def verts(self):
        return np.concatenate(self.V) if self.V else np.zeros((0, 3))

    def edit(self, fn):
        v = fn(self.verts())
        self.V = [v]
        return self

    def compact(self):
        """Everything as one chunk: V, F, UV, M, I."""
        if len(self.F) != 1:
            self.F = [np.concatenate(self.F) if self.F else np.zeros((0, 4), np.int32)]
            self.UV = [np.concatenate(self.UV) if self.UV else np.zeros((0, 4, 2), np.float32)]
            self.M = [np.concatenate(self.M) if self.M else np.zeros(0, np.int32)]
            self.I = [np.concatenate(self.I) if self.I else np.zeros(0, np.int32)]
        if len(self.V) != 1:
            self.V = [self.verts()]
        return self.V[0], self.F[0], self.UV[0], self.M[0], self.I[0]

    def paint(self, m):
        """New paint for the chunk put down last: a number or (rows, columns) of numbers in grid order."""
        x = self.M[-1]
        x[:] = m if np.ndim(m) == 0 else np.asarray(m).T.ravel()
        return self

    def weld(self, eps=1e-5):
        """Join points that lie on top of each other, so that shading runs across patch borders."""
        v, F, U, M, I = self.compact()
        _, first, inv = np.unique(np.round(v / eps).astype(np.int64), axis=0, return_index=True, return_inverse=True)
        inv = inv.ravel()
        self.V = [v[first]]
        self.nv = len(first)
        F = np.where(F >= 0, inv[F], -1)
        F, U, M, I = self._tidy(F, U, M, I)
        self.F, self.UV, self.M, self.I = [F.astype(np.int32)], [U], [M], [I]
        return self

    def move(self, M=None, t=(0, 0, 0)):
        M = np.eye(3) if M is None else np.asarray(M)
        return self.edit(lambda v: v @ M.T + np.asarray(t, float))

    def add(self, o):
        b, i = self.nv, self.ni
        self.V += [v.copy() for v in o.V]
        self.F += [np.where(f >= 0, f + b, -1).astype(np.int32) for f in o.F]
        self.UV += [u.copy() for u in o.UV]
        self.M += [m.copy() for m in o.M]
        self.I += [x + i for x in o.I]
        self.nv += o.nv
        self.ni += o.ni
        return self

    def mirrored(self):
        v, F, U, M, I = self.compact()
        tri = F[:, 3] < 0
        order = np.where(tri[:, None], [2, 1, 0, 3], [3, 2, 1, 0])
        g = Geo()
        g.V = [v * [-1, 1, 1]]
        g.F = [np.take_along_axis(F, order, 1)]
        g.UV = [np.take_along_axis(U, order[..., None], 1)]
        g.M, g.I, g.nv, g.ni = [M.copy()], [I.copy()], self.nv, self.ni
        return g

    def tris(self):
        return int(sum((f[:, 3] >= 0).sum() + len(f) for f in self.F))

    def triangles(self):
        """Triangles for baking and export: corners (t, 3), uv (t, 3, 2), paint, island, polygon number. Quads are
        cut along the shorter diagonal."""
        v, F, U, M, I = self.compact()
        q = F[:, 3] >= 0
        d02 = np.linalg.norm(v[F[:, 0]] - v[F[:, 2]], axis=1)
        d13 = np.linalg.norm(v[F[:, 1]] - v[F[:, 3]], axis=1)
        alt = q & (d13 < d02 * 0.999)
        c1 = np.where(alt[:, None], [0, 1, 3], [0, 1, 2])
        c2 = np.where(alt[:, None], [1, 2, 3], [0, 2, 3])
        p = np.arange(len(F))
        pick = np.concatenate([p, p[q]])
        co = np.concatenate([c1, c2[q]])
        o = np.argsort(pick, kind="stable")
        pick, co = pick[o], co[o]
        return F[pick[:, None], co], U[pick[:, None], co], M[pick], I[pick], pick

    def mesh(self, name, normals=None):
        """Blender mesh. normals: optional (faces, 4, 3) corner normals."""
        v, F, U, M, I = self.compact()
        old = bpy.data.meshes.get(name)
        me = bpy.data.meshes.new(name + "_new" if old else name)
        use = F >= 0
        nl = use.sum(1)
        me.vertices.add(len(v))
        me.vertices.foreach_set("co", v.astype(np.float32).ravel())
        loops = F[use].astype(np.int32)
        me.loops.add(len(loops))
        me.loops.foreach_set("vertex_index", loops)
        me.polygons.add(len(nl))
        me.polygons.foreach_set("loop_start", np.concatenate([[0], np.cumsum(nl)[:-1]]).astype(np.int32))
        uvl = me.uv_layers.new(name="UVMap")
        uvl.data.foreach_set("uv", U[use].astype(np.float32).ravel())
        for an, x in (("mid", M), ("isl", I)):
            at = me.attributes.new(an, "INT", "FACE")
            at.data.foreach_set("value", x.astype(np.int32))
        me.update(calc_edges=True)
        me.validate(clean_customdata=False)
        me.shade_smooth()
        if normals is not None and len(me.loops) == len(loops):
            me.normals_split_custom_set(normals[use].astype(np.float32))
        if old:
            old.user_remap(me)
            bpy.data.meshes.remove(old)
            me.name = name
        return me


class Q:
    """Detail switch: q(lo, hi). fine: how much rounder the game mesh is than the numbers written in the parts."""

    def __init__(self, hi, fine=1.0):
        self.hi = hi
        self.fine = fine

    def __call__(self, lo, hi):
        if self.hi:
            return hi
        if self.fine != 1.0:
            if isinstance(lo, int) and lo >= 5:
                return int(round(lo * self.fine))
            if isinstance(lo, tuple):
                return tuple(int(round(x * self.fine)) if isinstance(x, int) and x >= 5 else x for x in lo)
        return lo


# ------------------------------------------------------------------ surfaces to draw on
class Rev:
    """A surface of revolution round the vertical through c, with radius rf(z). Coordinates: a = arc length from
    the front (towards his left, +X), b = height, h = distance off the surface."""

    def __init__(self, prof, ref=None, c=(0, 0, 0), n=400, M=None):
        p = catmull(prof, n, dims=2)
        o = np.argsort(p[:, 1])
        self.z, self.r = p[o, 1], p[o, 0]
        self.ref = ref or self.r.max()
        self.c = np.asarray(c, float)
        self.M = np.eye(3) if M is None else np.asarray(M, float)

    def rad(self, z):
        return np.interp(z, self.z, self.r)

    def slope(self, z):
        e = (self.z[-1] - self.z[0]) * 0.004
        return (self.rad(np.asarray(z) + e) - self.rad(np.asarray(z) - e)) / (2 * e)

    def __call__(self, a, b, h=0.0):
        a, b, h = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float), np.asarray(h, float))
        f = a / self.ref
        r, s = self.rad(b), self.slope(b)
        k = 1 / np.sqrt(1 + s * s)
        rr = r + h * k
        return np.stack([rr * np.sin(f), -rr * np.cos(f), b - h * k * s], -1) @ self.M.T + self.c

    def normal(self, a, b):
        return unit(self(a, b, 1e-3) - self(a, b, 0))


class Ball:
    """A sphere: a and b are arc lengths from the pole direction M[:, 2]; good for caps."""

    def __init__(self, c, R, M):
        self.c, self.R, self.M = np.asarray(c, float), R, np.asarray(M, float)

    def __call__(self, a, b, h=0.0):
        a, b, h = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float), np.asarray(h, float))
        d = np.hypot(a, b)
        t = d / self.R
        k = np.where(d > 1e-9, np.sin(t) / np.maximum(d, 1e-9), 1 / self.R)
        n = np.stack([a * k, b * k, np.cos(t)], -1)
        return n * (self.R + h)[..., None] @ self.M.T + self.c


class Flat:
    """A plane through c: a along x, b along y, h along z of the 3x3 M."""

    def __init__(self, c, M):
        self.c, self.M = np.asarray(c, float), np.asarray(M, float)

    def __call__(self, a, b, h=0.0):
        a, b, h = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float), np.asarray(h, float))
        return self.c + a[..., None] * self.M[:, 0] + b[..., None] * self.M[:, 1] + h[..., None] * self.M[:, 2]


def coons(bottom, right, top, left, m, n):
    """Grid (m, n, 2) filling four border curves, each given as points; bottom and top run left to right,
    left and right run upwards."""
    b, t = resample(bottom, n, 2), resample(top, n, 2)
    l, r = resample(left, m, 2), resample(right, m, 2)
    u, v = np.linspace(0, 1, n)[None, :, None], np.linspace(0, 1, m)[:, None, None]
    g = (1 - v) * b[None] + v * t[None] + (1 - u) * l[:, None] + u * r[:, None]
    g -= (1 - u) * (1 - v) * b[0] + u * (1 - v) * b[-1] + (1 - u) * v * t[0] + u * v * t[-1]
    return g


def arch(w, h, n, spring=0.45, corner=0.14, c=(0, 0), top=1.0, start=0.0):
    """Round-topped opening, w wide, h high, its bottom middle at c. n points anticlockwise, evenly spaced."""
    x = w / 2
    k = corner * w
    p = [(-x + k, 0), (0, 0), (x - k, 0)]
    for a in (0.33, 0.67):
        p.append((x - k + k * math.sin(a * math.pi / 2), k - k * math.cos(a * math.pi / 2)))
    p.append((x, k))
    ys = h * spring
    if ys > k * 1.2:
        p.append((x, ys))
    for a in np.linspace(0, math.pi, 13)[1:-1]:
        p.append((x * math.cos(a), ys + (h - ys) * math.sin(a) ** top))
    if ys > k * 1.2:
        p.append((-x, ys))
    p.append((-x, k))
    for a in (0.67, 0.33):
        p.append((-x + k - k * math.sin(a * math.pi / 2), k - k * math.cos(a * math.pi / 2)))
    q = catmull(p, 720, closed=True, dims=2)
    i0 = int(np.argmin(np.hypot(q[:, 0], q[:, 1]))) + int(start * 720)
    q = np.roll(q, -i0, 0)
    q = resample(np.concatenate([q, q[:1]]), n + 1, 2)[:-1]
    return q + np.asarray(c, float)


def polar_match(outline, centre, angles):
    """Points of a star-shaped outline at given angles round a centre."""
    o = np.asarray(outline, float) - centre
    a = np.unwrap(np.arctan2(o[:, 1], o[:, 0]))
    if a[-1] < a[0]:
        o, a = o[::-1], a[::-1]
    r = np.hypot(o[:, 0], o[:, 1])
    a3 = np.concatenate([a - TAU, a, a + TAU])
    r3 = np.concatenate([r, r, r])
    s = np.argsort(a3)
    rr = np.interp(angles, a3[s], r3[s])
    return np.stack([np.cos(angles) * rr, np.sin(angles) * rr], -1) + centre


# ------------------------------------------------------------------ scene, light, pictures
def hexc(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def scene(name):
    return bpy.data.scenes.get(name) or bpy.data.scenes.new(name)


def wipe(sc, prefix, kinds=None):
    """Remove my own objects (names starting with prefix) from the file."""
    for o in [o for o in bpy.data.objects if o.name.startswith(prefix)]:
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.cameras, bpy.data.lights, bpy.data.curves):
        for d in [d for d in coll if d.name.startswith(prefix) and d.users == 0]:
            coll.remove(d)


def put(sc, name, data, parent=None):
    o = bpy.data.objects.get(name)
    if o is None:
        o = bpy.data.objects.new(name, data)
    elif o.data is not data:
        o.data = data
    if name not in sc.collection.objects:
        try:
            sc.collection.objects.link(o)
        except RuntimeError:
            pass
    if parent is not None:
        o.parent = parent
    return o


def look_at(o, eye, target):
    from mathutils import Vector
    o.location = eye
    o.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()


def stage(sc, pre, size=1.0, sun=4.2, sky=0.85, ground=True, sun_dir=(-0.75, -0.62, 0.52), res=640, dusk=False):
    """Camera, low warm sun, blue sky fill, snow floor."""
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0
    try:
        sc.eevee.taa_render_samples = 24
        sc.eevee.use_raytracing = False
    except AttributeError:
        pass
    w = bpy.data.worlds.get(pre + "_world") or bpy.data.worlds.new(pre + "_world")
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    mr = nt.nodes.new("ShaderNodeMapRange")
    nt.links.new(geo.outputs["Incoming"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    mr.inputs["From Min"].default_value = 1
    mr.inputs["From Max"].default_value = -1
    nt.links.new(mr.outputs[0], ramp.inputs[0])
    e = ramp.color_ramp.elements
    if dusk:
        cols = [(0.0, "#4a5488"), (0.47, "#6d78b4"), (0.5, "#f0a878"), (0.6, "#8a86bd"), (1.0, "#33427f")]
    else:
        cols = [(0.0, "#8f9fd0"), (0.47, "#aebbe0"), (0.5, "#f3dcc4"), (0.62, "#a9bfe6"), (1.0, "#4c6db8")]
    e[0].position, e[0].color = cols[0][0], (*hexc(cols[0][1]), 1)
    e[1].position, e[1].color = cols[-1][0], (*hexc(cols[-1][1]), 1)
    for p, c in cols[1:-1]:
        x = e.new(p)
        x.color = (*hexc(c), 1)
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = sky
    nt.links.new(bg.outputs[0], out.inputs[0])
    ld = bpy.data.lights.get(pre + "_sun") or bpy.data.lights.new(pre + "_sun", "SUN")
    ld.energy = sun
    ld.angle = math.radians(2)
    ld.color = hexc("#ffd9a0") if not dusk else hexc("#ffb070")
    so = put(sc, pre + "_sun", ld)
    look_at(so, tuple(10 * x for x in sun_dir), (0, 0, 0))
    cd = bpy.data.cameras.get(pre + "_cam") or bpy.data.cameras.new(pre + "_cam")
    cd.clip_end = 1000
    cam = put(sc, pre + "_cam", cd)
    sc.camera = cam
    g = bpy.data.objects.get(pre + "_floor")
    if ground:
        if g is None:
            me = bpy.data.meshes.new(pre + "_floor")
            s = 60 * size
            me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
            g = put(sc, pre + "_floor", me)
            m = bpy.data.materials.get(pre + "_snow") or bpy.data.materials.new(pre + "_snow")
            m.use_nodes = True
            b = m.node_tree.nodes.get("Principled BSDF")
            b.inputs["Base Color"].default_value = (*hexc("#dfe4f5"), 1)
            b.inputs["Roughness"].default_value = 0.9
            me.materials.append(m)
        g.hide_render = False
    elif g:
        g.hide_render = True
    return cam


def snap(sc, pre, path, eye, target, lens=50, res=None):
    cam = bpy.data.objects[pre + "_cam"]
    cam.data.lens = lens
    look_at(cam, eye, target)
    if res:
        sc.render.resolution_x, sc.render.resolution_y = (res, res) if isinstance(res, int) else res
    sc.render.filepath = path
    with bpy.context.temp_override(scene=sc, view_layer=sc.view_layers[0]):
        bpy.ops.render.render(write_still=True, scene=sc.name)


def views(sc, pre, folder, tag, target, dist, names="front,q,side,back,low,qb", lens=60, res=512, height=None):
    """A set of stills round a target."""
    t = np.asarray(target, float)
    d = dist
    V = {
        "front": (0, -1, 0.12), "q": (-0.72, -0.72, 0.18), "ql": (0.72, -0.72, 0.18), "side": (1, 0, 0.1), "sider": (-1, 0, 0.1),
        "back": (0, 1, 0.15), "qb": (0.7, 0.75, 0.3), "top": (0.02, -0.35, 1.0), "under": (-0.3, -0.8, -0.35),
    }
    out = []
    for n in names.split(","):
        if n == "low":
            eye = t + A(-0.35, -0.9, 0) * d * 0.62
            eye[2] = height if height is not None else t[2] * 0.25
            snap(sc, pre, f"{folder}\\{tag}_{n}.png", eye, t + A(0, 0, 0.1 * d * 0.2), 32, res)
        else:
            snap(sc, pre, f"{folder}\\{tag}_{n}.png", t + unit(V[n]) * d, t, lens, res)
        out.append(f"{tag}_{n}.png")
    return out


# ------------------------------------------------------------------ quick look material: paint numbers to plain colours
PAINT = {
    0: ("#4a4753", 0.45, 0.55, 0),      # iron
    1: ("#c9973f", 0.9, 0.38, 0),       # brass
    2: ("#2a2026", 0.2, 0.8, 0),        # inner drum
    3: ("#e8dcc0", 0.0, 0.35, 0),       # enamel
    4: ("#17141a", 0.0, 0.95, 0),       # soot
    5: ("#ff7a2a", 0.0, 1.0, 6),        # fire
    6: ("#4d5f92", 0.7, 0.35, 0),       # blued steel
    7: ("#f4f6ff", 0.0, 0.8, 0),        # snow
    8: ("#b9b3ae", 0.0, 0.95, 0),       # ash
    9: ("#7a4128", 0.2, 0.85, 0),       # rust
    10: ("#2f4a43", 0.0, 0.40, 0),      # green enamel
}


def quick_materials(pre):
    """One plain material per paint number, for block-outs."""
    out = []
    for k in sorted(PAINT):
        c, met, ro, em = PAINT[k]
        n = f"{pre}_quick{k}"
        m = bpy.data.materials.get(n) or bpy.data.materials.new(n)
        m.use_nodes = True
        b = m.node_tree.nodes.get("Principled BSDF")
        b.inputs["Base Color"].default_value = (*hexc(c), 1)
        b.inputs["Metallic"].default_value = met
        b.inputs["Roughness"].default_value = ro
        b.inputs["Emission Color"].default_value = (*hexc(c), 1)
        b.inputs["Emission Strength"].default_value = em
        out.append(m)
    return out


def use_quick(me, pre):
    me.materials.clear()
    for m in quick_materials(pre):
        me.materials.append(m)
    a = np.zeros(len(me.polygons), np.int32)
    me.attributes["mid"].data.foreach_get("value", a)
    me.polygons.foreach_set("material_index", a)
    me.update()
