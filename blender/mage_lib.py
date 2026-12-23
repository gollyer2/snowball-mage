"""Geometry helpers for the mage: splines, sheets, swept tubes, signed distance volumes, fur, charts.

Everything works on plain numpy arrays in Blender axes (metres, Z up, the mage faces -Y, his left is +X).
"""
import math
import numpy as np

TAU = math.tau
WORK = r"D:\snowball-mage\shots\mage\work"


# ---------------------------------------------------------------- small maths

def V(*a):
    return np.array(a, float)


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def dot(a, b):
    return (a * b).sum(-1)


def sstep(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def bump(x, c, w):
    """1 at c, 0 beyond c +- w, smooth."""
    t = np.clip(1 - np.abs((np.asarray(x, float) - c) / w), 0, 1)
    return t * t * (3 - 2 * t)


def pchip(xp, yp):
    """Monotone cubic through the points; returns a function."""
    xp = np.asarray(xp, float)
    yp = np.asarray(yp, float)
    one = yp.ndim == 1
    if one:
        yp = yp[:, None]
    h = np.diff(xp)[:, None]
    d = np.diff(yp, axis=0) / h
    m = np.zeros_like(yp)
    m[0], m[-1] = d[0], d[-1]
    if len(xp) > 2:
        w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
        with np.errstate(all="ignore"):
            hm = (w1 + w2) / (w1 / d[:-1] + w2 / d[1:])
        m[1:-1] = np.where(d[:-1] * d[1:] > 0, hm, 0)

    def f(x):
        x = np.asarray(x, float)
        sh = x.shape
        x = x.ravel()
        i = np.clip(np.searchsorted(xp, x, side="right") - 1, 0, len(xp) - 2)
        t = np.clip((x - xp[i]) / (xp[i + 1] - xp[i]), 0, 1)[:, None]
        H = h[i]
        y = ((2 * t**3 - 3 * t**2 + 1) * yp[i] + (t**3 - 2 * t**2 + t) * H * m[i]
             + (-2 * t**3 + 3 * t**2) * yp[i + 1] + (t**3 - t**2) * H * m[i + 1])
        return y.reshape(sh) if one else y.reshape(sh + (yp.shape[1],))
    return f


def cubic(xp, yp, closed=False):
    """C2 cubic spline (natural or periodic) through points of any dimension; returns a function."""
    xp = np.asarray(xp, float)
    yp = np.asarray(yp, float)
    one = yp.ndim == 1
    if one:
        yp = yp[:, None]
    n = len(xp)
    h = np.diff(xp)
    A_, r = np.zeros((n, n)), np.zeros_like(yp)
    d = np.diff(yp, axis=0) / h[:, None]
    for i in range(1, n - 1):
        A_[i, i - 1], A_[i, i], A_[i, i + 1] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        r[i] = 6 * (d[i] - d[i - 1])
    if closed:
        A_[0, 0], A_[0, -1] = 1, -1
        A_[-1, 0], A_[-1, 1] = 2 * h[0], h[0]
        A_[-1, -2], A_[-1, -1] = h[-1], 2 * h[-1]
        r[-1] = 6 * (d[0] - d[-1])
    else:
        A_[0, 0] = A_[-1, -1] = 1
    M = np.linalg.solve(A_, r)

    def f(x):
        x = np.asarray(x, float)
        sh = x.shape
        x = x.ravel()
        i = np.clip(np.searchsorted(xp, x, side="right") - 1, 0, n - 2)
        H = h[i][:, None]
        a = ((xp[i + 1] - x)[:, None]) / H
        b = 1 - a
        y = a * yp[i] + b * yp[i + 1] + ((a**3 - a) * M[i] + (b**3 - b) * M[i + 1]) * H * H / 6
        return y.reshape(sh) if one else y.reshape(sh + (yp.shape[1],))
    return f


class Waves:
    """Smooth pseudo noise in any dimension: a handful of sines. Returns about -1..1."""

    def __init__(self, seed, scale=1.0, dim=3, n=9, out=1):
        r = np.random.default_rng(seed)
        k = r.normal(size=(out, n, dim))
        k = k / np.linalg.norm(k, axis=-1, keepdims=True) * r.uniform(0.6, 1.7, (out, n, 1))
        self.k = k * TAU / scale
        self.p = r.uniform(0, TAU, (out, n))
        self.a = 1.35 / math.sqrt(n)

    def __call__(self, P):
        P = np.asarray(P, float)
        if P.ndim == 0 or self.k.shape[-1] == 1 and P.shape[-1] != 1:
            P = P[..., None]
        o = [np.sin(P @ self.k[j].T + self.p[j]).sum(-1) * self.a for j in range(len(self.k))]
        return o[0] if len(o) == 1 else np.stack(o, -1)


_wob = Waves(5, 0.33, 3, 9, 3)


def wobble(P, amp=0.003):
    """The hand of the maker: the same slow drift for every part, so touching parts keep touching."""
    return P + _wob(P) * amp


class Curve:
    """Spline through points with arc-length parameter s in 0..1."""

    def __init__(self, pts, closed=False, n=800):
        pts = np.asarray(pts, float)
        P = np.vstack([pts, pts[:1]]) if closed else pts
        t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1) ** 0.75)])
        f = cubic(t, P, closed)
        u = np.linspace(0, t[-1], n + 1)
        self.Q = f(u)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(self.Q, axis=0), axis=1))])
        self.len, self.S, self.closed = L[-1], L / L[-1], closed
        self.knots = np.interp(t, u, self.S)

    def at(self, s):
        s = np.asarray(s, float)
        s = s % 1.0 if self.closed else np.clip(s, 0, 1)
        return np.stack([np.interp(s, self.S, self.Q[:, k]) for k in range(3)], -1)

    def tan(self, s, e=0.004):
        s = np.asarray(s, float)
        if self.closed:
            return unit(self.at(s + e) - self.at(s - e))
        return unit(self.at(np.clip(s + e, 0, 1)) - self.at(np.clip(s - e, 0, 1)))

    def frames(self, s, up):
        """T, N, B along s (sorted); N starts nearest to `up` and is carried without twist."""
        s = np.asarray(s, float)
        fine = np.unique(np.concatenate([s, np.linspace(s.min(), s.max(), 160)]))
        T = self.tan(fine)
        N = np.zeros_like(T)
        up = np.asarray(up, float)
        N[0] = unit(up - T[0] * (up @ T[0]))
        for i in range(1, len(fine)):
            v = N[i - 1]
            a = np.cross(T[i - 1], T[i])
            c = float(np.clip(T[i - 1] @ T[i], -1, 1))
            if np.linalg.norm(a) > 1e-9:
                v = v * c + np.cross(a, v) + a * (a @ v) / (1 + c)
            N[i] = unit(v - T[i] * (v @ T[i]))
        if self.closed and abs(s.max() - s.min() - 1) < 1e-6:
            a, b = N[-1], N[0]
            ang = math.atan2(np.cross(a, b) @ T[0], a @ b)
            w = (fine - fine[0]) / (fine[-1] - fine[0]) * ang
            N = N * np.cos(w)[:, None] + np.cross(T, N) * np.sin(w)[:, None]
        i = np.searchsorted(fine, s)
        i = np.clip(i, 0, len(fine) - 1)
        T, N = T[i], N[i]
        return T, N, np.cross(T, N)


# ---------------------------------------------------------------- parts

class Part:
    """A piece of surface: vertices (already split at chart borders), quads or tris, chart uv in metres."""

    def __init__(self, name, mat, P, F, uv, island=None, **attr):
        self.name, self.mat = name, mat
        self.P = np.asarray(P, float)
        F = np.asarray(F, int)
        if F.shape[1] == 3:
            F = np.hstack([F, -np.ones((len(F), 1), int)])
        self.F = F
        self.uv = np.asarray(uv, float)
        self.isl = np.zeros(len(self.P), int) if island is None else np.asarray(island, int)
        self.attr = {k: np.asarray(v, float) for k, v in attr.items()}
        self.W = {}
        self.N = None
        self.density = 1.0
        self.share = None      # name of the part whose texels this one uses
        self.obj = "Mage_Body"
        self.flat = False
        self.info = {}
        if "pq" not in self.attr:
            self.attr["pq"] = self.uv.copy()

    # weights ------------------------------------------------------
    def weigh(s, W):
        s.W = {k: np.broadcast_to(np.asarray(v, float), (len(s.P),)).copy() for k, v in W.items()}
        return s

    def to(s, obj=None, density=None, share=None):
        if obj:
            s.obj = obj
        if density:
            s.density = density
        if share:
            s.share = share
        return s

    def copy(s, name=None):
        q = Part(name or s.name, s.mat, s.P.copy(), s.F.copy(), s.uv.copy(), s.isl.copy(),
                 **{k: v.copy() for k, v in s.attr.items()})
        q.W = {k: v.copy() for k, v in s.W.items()}
        q.N = None if s.N is None else s.N.copy()
        q.density, q.obj, q.flat, q.share, q.info = s.density, s.obj, s.flat, s.share, dict(s.info)
        return q

    def mirror(s, name):
        """The same piece on the other side. Uses the texels of the original."""
        q = s.copy(name)
        q.P[:, 0] *= -1
        if q.N is not None:
            q.N[:, 0] *= -1
        f = q.F.copy()
        tri = f[:, 3] < 0
        q.F = np.where(tri[:, None], f[:, [2, 1, 0, 3]], f[:, [3, 2, 1, 0]])
        q.W = {swap(k): v for k, v in q.W.items()}
        q.share = s.share or s.name
        return q

    def move(s, M, t=(0, 0, 0)):
        M = np.asarray(M, float)
        s.P = s.P @ M.T + np.asarray(t, float)
        if s.N is not None:
            s.N = unit(s.N @ np.linalg.inv(M))
        if np.linalg.det(M) < 0:
            f = s.F.copy()
            tri = f[:, 3] < 0
            s.F = np.where(tri[:, None], f[:, [2, 1, 0, 3]], f[:, [3, 2, 1, 0]])
        return s

    def tris(s):
        """Triangles; quads are cut along the shorter diagonal."""
        F, P = s.F, s.P
        t = F[F[:, 3] < 0][:, :3]
        q = F[F[:, 3] >= 0]
        if not len(q):
            return t
        d0 = np.linalg.norm(P[q[:, 0]] - P[q[:, 2]], axis=1)
        d1 = np.linalg.norm(P[q[:, 1]] - P[q[:, 3]], axis=1)
        a = (d0 <= d1 * 1.0001)[:, None]
        t1 = np.where(a, q[:, [0, 1, 2]], q[:, [0, 1, 3]])
        t2 = np.where(a, q[:, [0, 2, 3]], q[:, [1, 2, 3]])
        T = np.vstack([t, t1, t2])
        ar = np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1)
        return T[ar > 1e-11]


def swap(b):
    """Name of the bone on the other side."""
    for a in ("Shoulder", "UpperArm", "LowerArm", "Hand", "Fingers", "Thumb", "Thigh", "Shin", "Foot", "Toe"):
        if b == a + "L":
            return a + "R"
        if b == a + "R":
            return a + "L"
    if b.startswith("Cloak"):
        c, r = b[5:].split("_")
        return f"Cloak{6 - int(c)}_{r}"
    if b.startswith("Skirt"):
        c, r = b[5:].split("_")
        return f"Skirt{(8 - int(c)) % 8}_{r}"
    return b


def grid_faces(nu, nv, flip=False):
    i, j = np.meshgrid(np.arange(nu - 1), np.arange(nv - 1), indexing="ij")
    a = (i * nv + j).ravel()
    f = np.stack([a, a + nv, a + nv + 1, a + 1], 1)
    return f[:, ::-1] if flip else f


def grid_uv(P):
    """Rectangular chart for a grid (nu, nv, 3): mean arc length along both directions."""
    du = np.linalg.norm(np.diff(P, axis=0), axis=2)
    dv = np.linalg.norm(np.diff(P, axis=1), axis=2)
    w = np.sqrt((du**2).mean(1))
    h = dv.mean(0)
    u = np.concatenate([[0], np.cumsum(w)])
    v = np.concatenate([[0], np.cumsum(h)])
    U, W_ = np.meshgrid(u, v, indexing="ij")
    return np.stack([U, W_], -1).reshape(-1, 2)


def sheet(name, mat, P, flip=False, uv=None, **attr):
    """Part from a grid of points (nu, nv, 3). Normal is du x dv unless flipped."""
    nu, nv = P.shape[:2]
    at = {k: np.asarray(v, float).reshape(nu * nv, -1).squeeze() for k, v in attr.items()}
    p = Part(name, mat, P.reshape(-1, 3), grid_faces(nu, nv, flip), grid_uv(P) if uv is None else uv.reshape(-1, 2), **at)
    p.info["grid"] = (nu, nv)
    return p


def grid_normals(P, flip=False, wrap=False):
    Q = P
    if wrap:
        Q = np.concatenate([P[-2:-1], P, P[1:2]], 0)
        du = (Q[2:] - Q[:-2])
    else:
        du = np.gradient(P, axis=0)
    dv = np.gradient(P, axis=1)
    n = np.cross(du, dv)
    return unit(-n if flip else n)


def sweep(curve, s, th, sec, up, twist=None):
    """Points (ns, nt, 3): section sec(s, th) -> (x, y) in the carried frame (N, B)."""
    s, th = np.asarray(s, float), np.asarray(th, float)
    T, N, B = curve.frames(s, up)
    if twist is not None:
        w = twist(s) if callable(twist) else np.asarray(twist)
        N, B = N * np.cos(w)[:, None] + B * np.sin(w)[:, None], B * np.cos(w)[:, None] - N * np.sin(w)[:, None]
    C = curve.at(s)
    S, H = np.meshgrid(s, th, indexing="ij")
    x, y = sec(S, H)
    return C[:, None] + x[..., None] * N[:, None] + y[..., None] * B[:, None]


def weld(P, tol=2e-5):
    """Index of the first vertex at each place."""
    k = np.round(P / tol).astype(np.int64)
    _, first, inv = np.unique(k, axis=0, return_index=True, return_inverse=True)
    return inv.ravel(), len(first)


def smooth_normals(P, T, tol=2e-5):
    """Area weighted normals that ignore chart seams."""
    inv, n = weld(P, tol)
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    A_ = np.zeros((n, 3))
    for k in range(3):
        np.add.at(A_, inv[T[:, k]], fn)
    return unit(A_)[inv]


def curvature(P, T, N, tol=2e-5):
    """Mean curvature estimate, positive on ridges, in 1/m, ignoring chart seams."""
    inv, n = weld(P, tol)
    e = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    a, b = e[:, 0], e[:, 1]
    d = P[a] - P[b]
    l2 = np.maximum((d * d).sum(1), 1e-10)
    ka = 2 * (N[a] * d).sum(1) / l2
    kb = -2 * (N[b] * d).sum(1) / l2
    s, c = np.zeros(n), np.zeros(n)
    np.add.at(s, inv[a], ka)
    np.add.at(s, inv[b], kb)
    np.add.at(c, inv[a], 1)
    np.add.at(c, inv[b], 1)
    return (s / np.maximum(c, 1))[inv]


# ---------------------------------------------------------------- signed distances

def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def sd_ball(P, c, r):
    return np.sqrt(sum((P[k] - c[k]) ** 2 for k in range(3))) - r


def sd_ell(P, c, r, R=None):
    """Ellipsoid; R rows are its axes."""
    d = [P[k] - c[k] for k in range(3)]
    if R is not None:
        d = [d[0] * R[i][0] + d[1] * R[i][1] + d[2] * R[i][2] for i in range(3)]
    k0 = np.sqrt(sum((d[k] / r[k]) ** 2 for k in range(3)))
    k1 = np.sqrt(sum((d[k] / (r[k] * r[k])) ** 2 for k in range(3)))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def sd_cone(P, a, b, ra, rb):
    """Capsule whose radius changes from ra to rb."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = sum((P[k] - a[k]) * ab[k] for k in range(3)) / max(ab @ ab, 1e-12)
    t = np.clip(t, 0, 1)
    return np.sqrt(sum((P[k] - a[k] - ab[k] * t) ** 2 for k in range(3))) - (ra + (rb - ra) * t)


def sd_box(P, c, h, r, R=None):
    d = [P[k] - c[k] for k in range(3)]
    if R is not None:
        d = [d[0] * R[i][0] + d[1] * R[i][1] + d[2] * R[i][2] for i in range(3)]
    q = [np.abs(d[k]) - (h[k] - r) for k in range(3)]
    o = np.sqrt(sum(np.maximum(q[k], 0) ** 2 for k in range(3)))
    return o + np.minimum(np.maximum(q[0], np.maximum(q[1], q[2])), 0) - r


class Vol:
    """A dense signed distance grid."""

    def __init__(s, lo, hi, h, far=0.05):
        s.lo, s.h = np.asarray(lo, float), float(h)
        s.n = np.ceil((np.asarray(hi, float) - s.lo) / h).astype(int) + 1
        s.D = np.full(s.n, far, np.float32)

    def box(s, lo, hi):
        a = np.clip(np.floor((np.asarray(lo, float) - s.lo) / s.h).astype(int), 0, s.n - 1)
        b = np.clip(np.ceil((np.asarray(hi, float) - s.lo) / s.h).astype(int) + 1, 1, s.n)
        ax = [(s.lo[k] + s.h * np.arange(a[k], b[k])).astype(np.float32) for k in range(3)]
        P = (ax[0][:, None, None], ax[1][None, :, None], ax[2][None, None, :])
        return tuple(slice(a[k], b[k]) for k in range(3)), P

    def _go(s, f, lo, hi):
        if lo is None:
            lo, hi = s.lo, s.lo + s.h * (s.n - 1)
        sl, P = s.box(lo, hi)
        return sl, np.asarray(f(P), np.float32)

    def add(s, f, k=0.0, lo=None, hi=None):
        sl, d = s._go(f, lo, hi)
        s.D[sl] = smin(s.D[sl], d, k)
        return s

    def cut(s, f, k=0.0, lo=None, hi=None):
        sl, d = s._go(f, lo, hi)
        s.D[sl] = -smin(-s.D[sl], d, k)
        return s

    def keep(s, f, k=0.0, lo=None, hi=None):
        sl, d = s._go(f, lo, hi)
        s.D[sl] = -smin(-s.D[sl], -d, k)
        return s

    def push(s, f, lo=None, hi=None):
        """Displace: positive values swell the surface."""
        sl, d = s._go(f, lo, hi)
        s.D[sl] -= d
        return s

    def blur(s, n=1):
        for _ in range(n):
            for ax in range(3):
                D = s.D
                a = np.concatenate([D.take([0], ax), D.take(range(D.shape[ax] - 1), ax)], ax)
                b = np.concatenate([D.take(range(1, D.shape[ax]), ax), D.take([-1], ax)], ax)
                s.D = (a + 2 * D + b) * 0.25
        return s

    def sample(s, P):
        q = (np.asarray(P, float) - s.lo) / s.h
        q = np.clip(q, 0, s.n - 1.001)
        i = q.astype(int)
        f = q - i
        r = 0
        for a in (0, 1):
            for b in (0, 1):
                for c in (0, 1):
                    w = (f[..., 0] if a else 1 - f[..., 0]) * (f[..., 1] if b else 1 - f[..., 1]) * (f[..., 2] if c else 1 - f[..., 2])
                    r = r + w * s.D[i[..., 0] + a, i[..., 1] + b, i[..., 2] + c]
        return r

    def grad(s, P, e=None):
        e = e or s.h
        P = np.asarray(P, float)
        g = []
        for k in range(3):
            d = np.zeros(3)
            d[k] = e
            g.append(s.sample(P + d) - s.sample(P - d))
        return unit(np.stack(g, -1))

    def snap(s, P, it=3, iso=0.0):
        for _ in range(it):
            P = P - s.grad(P) * np.clip(s.sample(P) - iso, -s.h * 2, s.h * 2)[..., None]
        return P

    def quads(s):
        """Mesh of the zero surface, faces outwards."""
        import mage_fast
        p, q = mage_fast.surface_nets(np.ascontiguousarray(s.D, np.float32))
        return p * s.h + s.lo, q.astype(int)

    def save(s, name):
        np.savez(WORK + "\\vol_" + name + ".npz", D=s.D.astype(np.float16), lo=s.lo, h=s.h)


# ---------------------------------------------------------------- charts for free-form pieces

def _neighbours(T, P):
    inv, _ = weld(P)
    e = {}
    for f, t in enumerate(T):
        a, b, c = inv[t[0]], inv[t[1]], inv[t[2]]
        for x, y in ((a, b), (b, c), (c, a)):
            e.setdefault((x, y) if x < y else (y, x), []).append(f)
    nb = [[] for _ in T]
    for k, fs in e.items():
        for i in fs:
            for j in fs:
                if i != j:
                    nb[i].append((j, float(np.linalg.norm(P[T[i][0]] - P[T[j][0]]))))
    return [[j for j, _ in n] for n in nb]


BOX6 = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]


def unwrap(P, T, dirs=None, smooth=6, small=10, keep=0.25):
    """Cut a triangle mesh into charts by facing. Returns P, T, uv, island, source vertex."""
    dirs = unit(np.array(BOX6 if dirs is None else dirs, float))
    fn = unit(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]))
    cs = fn @ dirs.T
    lab = cs.argmax(1)
    nb = _neighbours(T, P)
    for _ in range(smooth):
        new = lab.copy()
        for f, n in enumerate(nb):
            if len(n) < 2:
                continue
            l = [lab[j] for j in n]
            best = max(set(l), key=l.count)
            if best != lab[f] and l.count(best) >= 2 and cs[f, best] > keep:
                new[f] = best
        if (new == lab).all():
            break
        lab = new

    def comps(lab):
        c = -np.ones(len(T), int)
        n = 0
        for f in range(len(T)):
            if c[f] >= 0:
                continue
            st = [f]
            c[f] = n
            while st:
                x = st.pop()
                for y in nb[x]:
                    if c[y] < 0 and lab[y] == lab[x]:
                        c[y] = n
                        st.append(y)
            n += 1
        return c, n

    for _ in range(4):
        c, n = comps(lab)
        size = np.bincount(c, minlength=n)
        ch = False
        for k in np.argsort(size):
            if size[k] >= small:
                break
            fs = np.where(c == k)[0]
            around = [lab[y] for f in fs for y in nb[f] if c[y] != k]
            if around:
                cand = sorted(set(around), key=lambda l: -around.count(l))
                for l in cand:
                    if cs[fs, l].min() > 0.05:
                        lab[fs] = l
                        ch = True
                        break
        if not ch:
            break
    c, n = comps(lab)
    key = np.stack([T.ravel(), np.repeat(c, 3)], 1)
    uq, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.ravel()
    src, isl = uq[:, 0], uq[:, 1]
    Tn = inv.reshape(-1, 3)
    Pn = P[src]
    uv = np.zeros((len(src), 2))
    for k in range(n):
        vs = np.where(isl == k)[0]
        fs = np.where(c == k)[0]
        a = np.linalg.norm(np.cross(P[T[fs, 1]] - P[T[fs, 0]], P[T[fs, 2]] - P[T[fs, 0]]), axis=1)
        d = unit((fn[fs] * a[:, None]).sum(0))
        ref = V(0, 0, 1) if abs(d[2]) < 0.8 else V(0, -1, 0)
        x = unit(np.cross(ref, d))
        y = np.cross(d, x)
        q = np.stack([Pn[vs] @ x, Pn[vs] @ y], 1)
        best = None
        for ang in np.linspace(0, math.pi / 2, 19)[:-1]:
            ca, sa = math.cos(ang), math.sin(ang)
            r = np.stack([q[:, 0] * ca - q[:, 1] * sa, q[:, 0] * sa + q[:, 1] * ca], 1)
            e = r.max(0) - r.min(0)
            if best is None or e[0] * e[1] < best[0] - 1e-9:
                best = (e[0] * e[1], r - r.min(0))
        uv[vs] = best[1]
    return Pn, Tn, uv, isl, src


# ---------------------------------------------------------------- fur

class Tuft:
    __slots__ = ("P", "Wd", "Nd", "rw", "rn", "id", "side", "R")

    def __init__(s, P, Wd, Nd, rw, rn, id, side=0):
        s.P, s.Wd, s.Nd, s.rw, s.rn, s.id, s.side = P, Wd, Nd, rw, rn, id, side


_TW = pchip([0, 0.12, 0.34, 0.62, 0.84, 1.0], [0.62, 0.86, 1.0, 0.80, 0.42, 0.05])
_TN = pchip([0, 0.15, 0.40, 0.70, 0.90, 1.0], [0.70, 0.95, 1.0, 0.72, 0.36, 0.08])


def tuft(base, flow, up, L, W, H, lift=0.10, curl=0.0, lean=0.0, sbend=0.0, id=0, K=8, side=0, wave=None):
    """One chunky lock. flow: where it points; up: away from the surface; curl lifts the tip, lean bends it sideways."""
    flow, up = unit(flow), np.asarray(up, float)
    up = unit(up - flow * (up @ flow))
    sd = np.cross(up, flow)
    t = np.linspace(0, 1, K)
    x = t
    P = (base + np.outer(x * L, flow) + np.outer(L * (lift * np.sin(math.pi * np.minimum(t * 1.05, 1)) + curl * t**2.2), up)
         + np.outer(L * (lean * t**1.8 + sbend * np.sin(TAU * t) * 0.5), sd))
    T = unit(np.gradient(P, axis=0))
    Wd = unit(sd - T * (T @ sd)[:, None])
    Nd = np.cross(T, Wd)
    Nd = np.where((Nd @ up)[:, None] < 0, -Nd, Nd)
    return Tuft(P, Wd, Nd, np.maximum(_TW(t) * W / 2, 0.0016), np.maximum(_TN(t) * H / 2, 0.0014), id, side)


def tuft_field(tf):
    def f(P):
        best = None
        for i in range(len(tf.P) - 1):
            a, ab = tf.P[i], tf.P[i + 1] - tf.P[i]
            t = np.clip(sum((P[k] - a[k]) * ab[k] for k in range(3)) / max(ab @ ab, 1e-12), 0, 1)
            d = [P[k] - a[k] - ab[k] * t for k in range(3)]
            wd, nd, td = tf.Wd[i] + tf.Wd[i + 1], tf.Nd[i] + tf.Nd[i + 1], unit(ab)
            wd, nd = unit(wd), unit(nd)
            rw = tf.rw[i] + (tf.rw[i + 1] - tf.rw[i]) * t
            rn = tf.rn[i] + (tf.rn[i + 1] - tf.rn[i]) * t
            x = sum(d[k] * wd[k] for k in range(3))
            y = sum(d[k] * nd[k] for k in range(3))
            z = sum(d[k] * td[k] for k in range(3))
            k0 = np.sqrt((x / rw) ** 2 + (y / rn) ** 2 + (z / rn) ** 2)
            k1 = np.sqrt((x / rw**2) ** 2 + (y / rn**2) ** 2 + (z / rn**2) ** 2)
            q = k0 * (k0 - 1) / np.maximum(k1, 1e-9)
            best = q if best is None else np.minimum(best, q)
        return best
    return f


def tufts_volume(tufts, h=0.0032, k=0.006, base=None, pad=0.014, kbase=0.012):
    """Union of tufts (and an optional core given as [(f, lo, hi)])."""
    P = np.vstack([t.P for t in tufts])
    r = max(float(t.rw.max()) for t in tufts) + pad
    lo, hi = P.min(0) - r, P.max(0) + r
    if base:
        for _, a, b in base:
            lo, hi = np.minimum(lo, np.asarray(a) - pad), np.maximum(hi, np.asarray(b) + pad)
    v = Vol(lo, hi, h)
    for t in tufts:
        q = float(t.rw.max()) + pad
        v.add(tuft_field(t), k, t.P.min(0) - q, t.P.max(0) + q)
    for f, a, b in base or []:
        v.add(f, kbase, np.asarray(a) - pad, np.asarray(b) + pad)
    return v


def tuft_table(tufts):
    """Flat arrays the painter reads."""
    return dict(P=np.stack([t.P for t in tufts]), Wd=np.stack([t.Wd for t in tufts]), Nd=np.stack([t.Nd for t in tufts]),
                rw=np.stack([t.rw for t in tufts]), rn=np.stack([t.rn for t in tufts]),
                id=np.array([t.id for t in tufts], float), side=np.array([t.side for t in tufts], float))


# ---------------------------------------------------------------- packing

def pack(sizes, side, pad):
    """Skyline packing of (w, h) in pixels into a square. Returns positions and turned flags, or None."""
    order = sorted(range(len(sizes)), key=lambda i: (-max(sizes[i]), -min(sizes[i])))
    sky = [(0, 0, side)]
    pos, rot = [None] * len(sizes), [False] * len(sizes)
    for i in order:
        best = None
        for r in (False, True):
            w, h = (sizes[i][1], sizes[i][0]) if r else sizes[i]
            w, h = int(math.ceil(w)) + pad, int(math.ceil(h)) + pad
            if w > side or h > side:
                continue
            for a in range(len(sky)):
                x = sky[a][0]
                if x + w > side:
                    break
                y, left, b = 0, w, a
                waste = 0
                while left > 0:
                    if b >= len(sky):
                        y = None
                        break
                    y = max(y, sky[b][1])
                    left -= sky[b][2]
                    b += 1
                if y is None or y + h > side:
                    continue
                left, b = w, a
                while left > 0:
                    ww = min(left, sky[b][2])
                    waste += ww * (y - sky[b][1])
                    left -= sky[b][2]
                    b += 1
                score = (y + h + waste / side * 0.5, x)
                if best is None or score < best[0]:
                    best = (score, x, y, w, h, r)
        if best is None:
            return None
        _, x, y, w, h, r = best
        pos[i], rot[i] = (x, y), r
        new = []
        for sx, sy, sw in sky:
            if sx + sw <= x or sx >= x + w:
                new.append((sx, sy, sw))
            else:
                if sx < x:
                    new.append((sx, sy, x - sx))
                if sx + sw > x + w:
                    new.append((x + w, sy, sx + sw - x - w))
        new.append((x, y + h, w))
        new.sort()
        sky = []
        for q in new:
            if sky and sky[-1][1] == q[1] and sky[-1][0] + sky[-1][2] == q[0]:
                sky[-1] = (sky[-1][0], q[1], sky[-1][2] + q[2])
            else:
                sky.append(q)
    return pos, rot


def lay_out(parts, side=2048, pad=8, start=None):
    """Give every chart its place in the atlas. Writes p.st (0..1, v up) and returns pixels per metre."""
    rects = []
    for p in parts:
        if p.share:
            continue
        for k in np.unique(p.isl):
            m = p.isl == k
            lo, hi = p.uv[m].min(0), p.uv[m].max(0)
            rects.append((p, k, lo, np.maximum(hi - lo, 1e-4) * p.density))
    lo_s, hi_s, good = 50.0, 4000.0, None
    if start:
        lo_s, hi_s = start * 0.8, start * 1.25
    for _ in range(13):
        s = math.sqrt(lo_s * hi_s)
        r = pack([(q[3][0] * s, q[3][1] * s) for q in rects], side - pad, pad)
        if r:
            good, lo_s = (s, r), s
        else:
            hi_s = s
        if hi_s / lo_s < 1.004 and good:
            break
    s, (pos, rot) = good
    byname = {}
    for p in parts:
        if not p.share:
            p.st = np.zeros_like(p.uv)
            byname[p.name] = p
    for (p, k, lo, sz), (x, y), r in zip(rects, pos, rot):
        m = p.isl == k
        q = (p.uv[m] - lo) * p.density * s
        if r:
            q = np.stack([sz[1] * s - q[:, 1], q[:, 0]], 1)
        p.st[m] = (q + (x + pad, y + pad)) / side
    for p in parts:
        if p.share:
            r = byname[p.share]
            p.st = r.st[p.attr["vid"].astype(int)] if "vid" in p.attr else r.st.copy()
    return s


# ---------------------------------------------------------------- meshes from volumes

def decimate(P, F, target, even=2e-4):
    """Thin a quad or triangle mesh to about `target` triangles."""
    import mage_fast
    return mage_fast.decimate(P, F, target, even)


def from_volume(name, mat, vol, target, dirs=None, small=10, snap=True, iso=0.0):
    """Mesh a volume, thin it out, put it back on the surface, cut charts."""
    P, Q = vol.quads()
    P, T = decimate(P, Q, target)
    if snap:
        P = vol.snap(P, 3, iso)
    N = vol.grad(P, vol.h * 1.2)
    P2, T2, uv, isl, src = unwrap(P, T, dirs, small=small)
    p = Part(name, mat, P2, T2, uv, isl)
    p.N = N[src]
    return p
