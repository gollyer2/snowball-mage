# Shared helpers for the valley kit. Every other kit_*.py runs this file first.
#
# Geometry is authored in glTF axes (x right, y up, z towards the viewer) as plain arrays, then handed
# to Blender, which stores it Z up; the exporter turns it back.
import math
import os
import time

import numpy as np

try:
    import bpy
except ImportError:          # plain Python is enough to build and write the models
    bpy = None

ROOT = r"D:\snowball-mage"
SHOTS = os.path.join(ROOT, "shots", "kit")
MODELS = os.path.join(ROOT, "public", "models")
os.makedirs(SHOTS, exist_ok=True)
TAU = math.pi * 2


# ------------------------------------------------------------------------------------------ maths

def sstep(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def norm(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def rot(axis, a):
    """3x3 turning column vectors by a about x, y or z."""
    c, s = math.cos(a), math.sin(a)
    if axis == 'x':
        return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], float)
    if axis == 'y':
        return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], float)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], float)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def _h3(ix, iy, iz, seed):
    u = np.uint32
    h = (ix.astype(np.int64).astype(u) * u(374761393)) ^ (iy.astype(np.int64).astype(u) * u(668265263)) \
        ^ (iz.astype(np.int64).astype(u) * u(2246822519)) ^ u((seed * 3266489917 + 12345) & 0xffffffff)
    h = (h ^ (h >> u(13))) * u(1274126177)
    h = (h ^ (h >> u(16))) * u(2654435769)
    return h ^ (h >> u(15))


_G = norm(np.array([[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
                    [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1], [1, 1, 1], [-1, 1, -1], [1, -1, -1], [-1, -1, 1]], float))


def noise(P, seed=0):
    """Gradient noise, about -1..1."""
    P = np.asarray(P, float)
    with np.errstate(over='ignore'):
        i = np.floor(P)
        f = P - i
        w = f * f * f * (f * (f * 6 - 15) + 10)
        ix, iy, iz = i[..., 0], i[..., 1], i[..., 2]
        out = 0
        for dx in (0, 1):
            wx = w[..., 0] if dx else 1 - w[..., 0]
            for dy in (0, 1):
                wy = w[..., 1] if dy else 1 - w[..., 1]
                for dz in (0, 1):
                    wz = w[..., 2] if dz else 1 - w[..., 2]
                    g = _G[_h3(ix + dx, iy + dy, iz + dz, seed) & np.uint32(15)]
                    d = g[..., 0] * (f[..., 0] - dx) + g[..., 1] * (f[..., 1] - dy) + g[..., 2] * (f[..., 2] - dz)
                    out = out + d * wx * wy * wz
    return out * 1.7


def fbm(P, oct=3, seed=0, gain=0.5):
    P = np.asarray(P, float)
    a, s, t = 1.0, 0.0, 0.0
    for o in range(oct):
        t = t + noise(P * (2 ** o) + o * 17.3, seed + o * 31) * a
        s += a
        a *= gain
    return t / s


# ------------------------------------------------------------------------------- distance fields

def sd_box(P, half, r=0.0):
    q = np.abs(P) - (np.asarray(half, float) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(axis=-1), 0) - r


def sd_ellipsoid(P, c, rad):
    p = (P - np.asarray(c, float))
    rad = np.asarray(rad, float)
    k0 = np.linalg.norm(p / rad, axis=-1)
    k1 = np.linalg.norm(p / (rad * rad), axis=-1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def sd_plane(P, n, d):
    """Negative on the side the normal points away from; n.p = d is the surface."""
    n = norm(np.asarray(n, float))
    return P @ n - d


def sd_capsule(P, a, b, ra, rb=None):
    a, b = np.asarray(a, float), np.asarray(b, float)
    rb = ra if rb is None else rb
    ab = b - a
    t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
    return np.linalg.norm(P - a - t[..., None] * ab, axis=-1) - (ra + (rb - ra) * t)


def grad(f, P, e=0.01):
    k = np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]], float)
    g = 0
    for q in k:
        g = g + q * f(P + q * e)[..., None]
    return norm(g)


def project(f, V, steps=6, e=0.004, rate=1.0, limit=0.2):
    V = np.array(V, float)
    for _ in range(steps):
        V = V - np.clip(f(V), -limit, limit)[:, None] * grad(f, V, e) * rate
    return V


def tangents(N):
    a = np.where(np.abs(N[:, :1]) < 0.7, np.array([[1.0, 0, 0]]), np.array([[0, 1.0, 0]]))
    t = norm(np.cross(N, a))
    return t, np.cross(N, t)


def wear_ao(f, V, N, rw=0.05, ra=0.16, gain=2.4, ao=1.0):
    """Edge wear from how fast the surface falls away around a point; occlusion from what stands over it."""
    t, b = tangents(N)
    c = 0
    for k in range(8):
        a = k / 8 * TAU
        c = c + f(V + (t * math.cos(a) + b * math.sin(a)) * rw)
    c = c / 8 / rw
    wear = np.clip(c * gain, 0, 1)
    o = np.zeros(len(V))
    ws = 0
    for h, w in ((0.25, 1.0), (0.5, 0.8), (1.0, 0.6)):
        for s in (0, 1, 2, 3, 4):
            d = N if s == 0 else norm(N + (t * math.cos(s * TAU / 4) + b * math.sin(s * TAU / 4)) * 0.9)
            o += w * np.clip((h * ra - f(V + d * h * ra)) / (h * ra), 0, 1)
            ws += w
    occ = np.clip(1 - ao * 1.6 * o / ws, 0.35, 1)
    return wear, occ


# ---------------------------------------------------------------------------------- mesh pieces

class Geo:
    """A pile of chunks. Inside a chunk normals are smooth; between chunks everything is split."""

    def __init__(self):
        self.V, self.T, self.N, self.C, self.n = [], [], [], [], 0

    def add(self, V, T, col=(0, 1, 0), N=None, flat=False, sharp=None):
        V = np.asarray(V, float).reshape(-1, 3)
        T = np.asarray(T, int).reshape(-1, 3)
        C = np.asarray(col, float)
        if C.ndim == 1:
            C = np.tile(C, (len(V), 1))
        if C.shape[1] == 3:
            C = np.concatenate([C, np.ones((len(C), 1))], 1)
        if flat or sharp is not None:
            V, T, C, N = split(V, T, C, 0.0 if flat else sharp)
        elif N is None:
            N = weighted_normals(V, T)
        self.V.append(V)
        self.T.append(T + self.n)
        self.C.append(C)
        self.N.append(norm(N))
        self.n += len(V)
        return self

    def merge(self, other, M=None, t=(0, 0, 0)):
        V, T, N, C = other.arrays()
        if M is not None:
            V = V @ np.asarray(M).T
            N = N @ np.linalg.inv(np.asarray(M))
            if np.linalg.det(np.asarray(M)) < 0:
                T = T[:, ::-1]
        self.V.append(V + np.asarray(t, float))
        self.T.append(T + self.n)
        self.C.append(C)
        self.N.append(norm(N))
        self.n += len(V)
        return self

    def arrays(self):
        return np.concatenate(self.V), np.concatenate(self.T), np.concatenate(self.N), np.concatenate(self.C)

    def tris(self):
        return sum(len(t) for t in self.T)


def face_normals(V, T):
    c = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    return c


def corner_angles(V, T):
    out = np.zeros((len(T), 3))
    for k in range(3):
        a = norm(V[T[:, (k + 1) % 3]] - V[T[:, k]])
        b = norm(V[T[:, (k + 2) % 3]] - V[T[:, k]])
        out[:, k] = np.arccos(np.clip((a * b).sum(1), -1, 1))
    return out


def weighted_normals(V, T, power=1.0):
    c = face_normals(V, T)
    ang = corner_angles(V, T)
    A = np.linalg.norm(c, axis=1, keepdims=True)
    n = c / np.maximum(A, 1e-12) * A ** power
    N = np.zeros_like(V)
    for k in range(3):
        np.add.at(N, T[:, k], n * ang[:, k:k + 1])
    return norm(N)


def split(V, T, C, angle):
    """Unshare vertices where neighbouring faces meet at more than angle (radians); 0 = all flat."""
    fn = norm(face_normals(V, T))
    if angle <= 0:
        idx = T.reshape(-1)
        return V[idx], np.arange(len(idx)).reshape(-1, 3), C[idx], np.repeat(fn, 3, axis=0)
    c = face_normals(V, T)
    ang = corner_angles(V, T)
    around = [[] for _ in range(len(V))]
    for i, t in enumerate(T):
        for k in range(3):
            around[t[k]].append((i, k))
    NV, NC, NN, NT = [], [], [], np.zeros_like(T)
    ca = math.cos(angle)
    for v, fans in enumerate(around):
        groups = []
        for (i, k) in fans:
            hit = [g for g in groups if any(fn[i] @ fn[j] > ca for j, _ in g)]
            if not hit:
                groups.append([(i, k)])
            else:
                hit[0].append((i, k))
                for g in hit[1:]:
                    hit[0].extend(g)
                    groups.remove(g)
        for g in groups:
            n = sum(c[i] * ang[i, k] for i, k in g)
            for i, k in g:
                NT[i, k] = len(NV)
            NV.append(V[v])
            NC.append(C[v])
            NN.append(n)
    return np.array(NV), NT, np.array(NC), norm(np.array(NN))


def box_grid(xs, ys, zs):
    """Surface of a box cut along the given lines. Returns points, outward quads and the side of each
    quad (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z)."""
    nx, ny, nz = len(xs) - 1, len(ys) - 1, len(zs) - 1
    ids, V = {}, []

    def at(i, j, k):
        key = (i, j, k)
        if key not in ids:
            ids[key] = len(V)
            V.append((xs[i], ys[j], zs[k]))
        return ids[key]

    Q, S = [], []
    for j in range(ny):
        for k in range(nz):
            Q.append((at(nx, j, k), at(nx, j + 1, k), at(nx, j + 1, k + 1), at(nx, j, k + 1)))
            Q.append((at(0, j, k), at(0, j, k + 1), at(0, j + 1, k + 1), at(0, j + 1, k)))
            S += [0, 1]
    for k in range(nz):
        for i in range(nx):
            Q.append((at(i, ny, k), at(i, ny, k + 1), at(i + 1, ny, k + 1), at(i + 1, ny, k)))
            Q.append((at(i, 0, k), at(i + 1, 0, k), at(i + 1, 0, k + 1), at(i, 0, k + 1)))
            S += [2, 3]
    for i in range(nx):
        for j in range(ny):
            Q.append((at(i, j, nz), at(i + 1, j, nz), at(i + 1, j + 1, nz), at(i, j + 1, nz)))
            Q.append((at(i, j, 0), at(i, j + 1, 0), at(i + 1, j + 1, 0), at(i + 1, j, 0)))
            S += [4, 5]
    return np.array(V, float), np.array(Q, int), np.array(S, int)


def tri_quads(V, Q, f=None):
    """Two triangles per quad, cut along the diagonal that hugs the surface (or the shorter one)."""
    Q = np.asarray(Q, int)
    a, b, c, d = (V[Q[:, k]] for k in range(4))
    if f is not None:
        e1, e2 = np.abs(f((a + c) / 2)), np.abs(f((b + d) / 2))
        tie = np.abs(e1 - e2) < 1e-4
        e1 = np.where(tie, np.linalg.norm(a - c, axis=1), e1)
        e2 = np.where(tie, np.linalg.norm(b - d, axis=1), e2)
    else:
        e1, e2 = np.linalg.norm(a - c, axis=1), np.linalg.norm(b - d, axis=1)
    ac = e1 <= e2
    T = np.empty((len(Q) * 2, 3), int)
    T[0::2] = np.where(ac[:, None], Q[:, [0, 1, 2]], Q[:, [0, 1, 3]])
    T[1::2] = np.where(ac[:, None], Q[:, [0, 2, 3]], Q[:, [1, 2, 3]])
    return T


def lathe(prof, n, close_top=True, close_bottom=True, phase=0.0, wob=None):
    """Turn a profile [(radius, y), ...] listed from the bottom up about y. wob(a, y, r) -> r."""
    prof = [tuple(p) for p in prof]
    V, Q, T = [], [], []
    for r, y in prof:
        for i in range(n):
            a = phase + i / n * TAU
            rr = wob(a, y, r) if wob else r
            V.append((math.cos(a) * rr, y, math.sin(a) * rr))
    for j in range(len(prof) - 1):
        for i in range(n):
            i2 = (i + 1) % n
            Q.append((j * n + i, (j + 1) * n + i, (j + 1) * n + i2, j * n + i2))
    V = np.array(V, float)
    T = tri_quads(V, Q)
    V = list(map(tuple, V))
    if close_top:
        c = len(V)
        top = (len(prof) - 1) * n
        V.append((0, prof[-1][1], 0))
        T = np.concatenate([T, [(top + i, c, top + (i + 1) % n) for i in range(n)]])
    if close_bottom:
        c = len(V)
        V.append((0, prof[0][1], 0))
        T = np.concatenate([T, [(i, (i + 1) % n, c) for i in range(n)]])
    return np.array(V, float), np.array(T, int)


# ----------------------------------------------------------------------------------- carved solids

def carve(planes, box=1.0):
    """Convex solid left by cutting a big box with planes [(normal, d, tag)], keeping n.p <= d.
    Returns points and faces as (tag, [point ids]) in outward order."""
    b = box
    c = [(-b, -b, -b), (b, -b, -b), (b, b, -b), (-b, b, -b), (-b, -b, b), (b, -b, b), (b, b, b), (-b, b, b)]
    faces = [('box', [np.array(c[i], float) for i in q]) for q in
             ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5))]
    for n, d, tag in planes:
        n = np.asarray(n, float)
        ln = np.linalg.norm(n)
        n, d = n / ln, d
        out, cut_pts = [], []
        for t, poly in faces:
            sd = [p @ n - d for p in poly]
            if max(sd) <= 1e-9:
                out.append((t, poly))
                continue
            if min(sd) >= -1e-9:
                continue
            q = []
            for i in range(len(poly)):
                j = (i + 1) % len(poly)
                if sd[i] <= 0:
                    q.append(poly[i])
                if (sd[i] < 0 < sd[j]) or (sd[j] < 0 < sd[i]):
                    x = poly[i] + (poly[j] - poly[i]) * (sd[i] / (sd[i] - sd[j]))
                    q.append(x)
                    cut_pts.append(x)
                elif sd[i] == 0:
                    cut_pts.append(poly[i])
            if len(q) >= 3:
                out.append((t, q))
        faces = out
        if len(cut_pts) >= 3:
            pts = np.array(cut_pts)
            _, k = np.unique(np.round(pts, 6), axis=0, return_index=True)
            pts = pts[k]
            if len(pts) >= 3:
                m = pts.mean(0)
                u = norm(np.cross(n, [0.123, 0.77, 0.51]))
                v = np.cross(n, u)
                a = np.arctan2((pts - m) @ v, (pts - m) @ u)
                faces.append((tag, [pts[i] for i in np.argsort(a)]))
    V, ids, F = [], {}, []
    for t, poly in faces:
        f = []
        for p in poly:
            k = tuple(np.round(p, 5))
            if k not in ids:
                ids[k] = len(V)
                V.append(p)
            if not f or f[-1] != ids[k]:
                f.append(ids[k])
        if len(f) > 1 and f[0] == f[-1]:
            f.pop()
        if len(f) >= 3:
            F.append((t, f))
    return np.array(V), F


def tri_poly(P, ids):
    """Triangulate a nearly flat convex polygon with the shortest diagonals."""
    n = len(ids)
    if n == 3:
        return [tuple(ids)]
    X = P[ids]
    cost, cut = {}, {}
    for i in range(n - 1):
        cost[i, i + 1] = 0.0
    L = lambda i, j: 0.0 if abs(i - j) in (1, n - 1) else float(np.linalg.norm(X[i] - X[j]))
    for g in range(2, n):
        for i in range(n - g):
            j = i + g
            best = None
            for k in range(i + 1, j):
                c = cost[i, k] + cost[k, j] + L(i, k) + L(k, j)
                if best is None or c < best:
                    best, cut[i, j] = c, k
            cost[i, j] = best
    out, st = [], [(0, n - 1)]
    while st:
        i, j = st.pop()
        if j - i < 2:
            continue
        k = cut[i, j]
        out.append((ids[i], ids[k], ids[j]))
        st += [(i, k), (k, j)]
    return out


def inset(P, ids, amount, n, lift=0.0):
    """Shrink a convex polygon by a constant margin (or a margin per edge). Same vertex count."""
    X = P[ids]
    m = len(ids)
    amount = np.broadcast_to(amount, (m,))
    out = np.empty((m, 3))
    for i in range(m):
        a, b, c = X[i - 1], X[i], X[(i + 1) % m]
        e1, e2 = norm(b - a), norm(c - b)
        n1, n2 = np.cross(n, e1), np.cross(n, e2)
        A = np.stack([n1, n2, n])
        r = np.array([n1 @ b + amount[i - 1], n2 @ b + amount[i], n @ b + lift])
        if abs(np.linalg.det(A)) < 0.05:
            out[i] = b + (n1 * amount[i - 1] + n2 * amount[i]) * 0.5 + n * lift
        else:
            out[i] = np.linalg.solve(A, r)
    return out


# --------------------------------------------------------------------------- surfaces from fields

def surface_nets(f, lo, hi, cell, chunk=48):
    """Quad mesh of f = 0 on a grid (dual method): even, clean quads, good food for decimation."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.ceil((hi - lo) / cell).astype(int) + 1
    xs = [lo[k] + np.arange(n[k]) * cell for k in range(3)]
    F = np.empty(tuple(n), np.float32)
    for i in range(0, n[0], chunk):
        X, Y, Z = np.meshgrid(xs[0][i:i + chunk], xs[1], xs[2], indexing='ij')
        F[i:i + chunk] = f(np.stack([X, Y, Z], -1).reshape(-1, 3)).reshape(X.shape)
    F = np.where(F == 0, 1e-7, F)
    I = F < 0
    cn = np.zeros((n[0] - 1, n[1] - 1, n[2] - 1), np.float32)
    acc = np.zeros(cn.shape + (3,), np.float32)
    grids = np.meshgrid(*[np.arange(n[k] - 1) for k in range(3)], indexing='ij')
    corner = lambda A, d: A[d[0]:n[0] - 1 + d[0], d[1]:n[1] - 1 + d[1], d[2]:n[2] - 1 + d[2]]
    for ax in range(3):
        o1, o2 = [k for k in range(3) if k != ax]
        for u in (0, 1):
            for v in (0, 1):
                a = [0, 0, 0]
                a[o1], a[o2] = u, v
                b = list(a)
                b[ax] = 1
                fa, fb = corner(F, a), corner(F, b)
                s = corner(I, a) != corner(I, b)
                t = np.where(s, fa / np.where(s, fa - fb, 1), 0)
                cn += s
                for k in range(3):
                    acc[..., k] += np.where(s, (t if k == ax else a[k]), 0)
    has = cn > 0
    vid = np.full(cn.shape, -1, int)
    vid[has] = np.arange(has.sum())
    P = np.stack([(grids[k][has] + acc[..., k][has] / cn[has]) * cell + lo[k] for k in range(3)], -1)
    Q = []
    for ax in range(3):
        o1, o2 = (ax + 1) % 3, (ax + 2) % 3
        sl = [slice(1, n[k] - 1) for k in range(3)]
        sl[ax] = slice(0, n[ax] - 1)
        s2 = list(sl)
        s2[ax] = slice(1, n[ax])
        a, b = I[tuple(sl)], I[tuple(s2)]
        idx = np.argwhere(a != b)
        if not len(idx):
            continue
        out = a[tuple(idx.T)]
        base = idx.copy()
        base[:, o1] += 1
        base[:, o2] += 1

        def cellv(d1, d2):
            c = base.copy()
            c[:, o1] -= d1
            c[:, o2] -= d2
            return vid[tuple(c.T)]
        q = np.stack([cellv(1, 1), cellv(0, 1), cellv(0, 0), cellv(1, 0)], 1)
        q[~out] = q[~out][:, ::-1]
        Q.append(q)
    return P, np.concatenate(Q)


# --------------------------------------------------------------------------------- Blender side

def kit_scene():
    sc = bpy.data.scenes.get("kit") or bpy.data.scenes.new("kit")
    return sc


def collection(name, clear=False):
    sc = kit_scene()
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in sc.collection.children:
        sc.collection.children.link(col)
    if clear:
        for o in list(col.objects):
            drop(o)
    return col


def drop(o):
    d = o.data
    bpy.data.objects.remove(o, do_unlink=True)
    if d is not None and d.users == 0 and d.name.startswith("kit_") or (d is not None and d.users == 0 and isinstance(d, bpy.types.Mesh)):
        if isinstance(d, bpy.types.Mesh):
            bpy.data.meshes.remove(d)
        elif isinstance(d, bpy.types.Camera):
            bpy.data.cameras.remove(d)
        elif isinstance(d, bpy.types.Light):
            bpy.data.lights.remove(d)


def yup_to_blender(V):
    V = np.asarray(V, float)
    return np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1)


def blender_to_yup(V):
    V = np.asarray(V, float)
    return np.stack([V[:, 0], V[:, 2], -V[:, 1]], 1)


def make_mesh(name, V, T, N, C, uv=None):
    """Mesh datablock from y-up arrays, with custom normals and a linear colour layer."""
    me = bpy.data.meshes.new(name)
    v = yup_to_blender(V).astype(np.float32)
    T = np.asarray(T, np.int32)
    me.vertices.add(len(v))
    me.vertices.foreach_set("co", v.reshape(-1))
    me.loops.add(len(T) * 3)
    me.loops.foreach_set("vertex_index", T.reshape(-1))
    me.polygons.add(len(T))
    me.polygons.foreach_set("loop_start", np.arange(len(T), dtype=np.int32) * 3)
    me.polygons.foreach_set("use_smooth", np.ones(len(T), bool))
    me.update(calc_edges=True)
    ca = me.color_attributes.new(name="Color", type='FLOAT_COLOR', domain='POINT')
    ca.data.foreach_set("color", np.clip(C, 0, 1).astype(np.float32).reshape(-1))
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = 0
    if uv is not None:
        ul = me.uv_layers.new(name="UVMap")
        ul.data.foreach_set("uv", np.asarray(uv, np.float32)[T.reshape(-1)].reshape(-1))
    me.normals_split_custom_set_from_vertices(yup_to_blender(N).astype(np.float32).tolist())
    return me


def put_piece(name, geo, colname="kit_pieces"):
    """Store a finished piece as object kit_<name>, replacing the old one."""
    col = collection(colname)
    full = "kit_" + name
    old = bpy.data.objects.get(full)
    if old is not None:
        drop(old)
    V, T, N, C = geo.arrays()
    V, T, N, C = clean(V, T, N, C)
    me = make_mesh(full, V, T, N, C)
    ob = bpy.data.objects.new(full, me)
    col.objects.link(ob)
    return len(T)


def clean(V, T, N, C):
    """Drop slivers without area and points nothing uses."""
    V = np.round(V, 6)
    A = np.linalg.norm(face_normals(V, T), axis=1)
    T = T[A > 1e-9]
    used = np.unique(T)
    m = np.full(len(V), -1)
    m[used] = np.arange(len(used))
    return V[used], m[T], N[used], C[used]


def read_piece(name):
    """Back from Blender: y-up arrays of a stored piece."""
    me = bpy.data.objects["kit_" + name].data
    n = len(me.vertices)
    co = np.empty(n * 3, np.float32)
    me.vertices.foreach_get("co", co)
    T = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", T)
    C = np.empty(n * 4, np.float32)
    me.color_attributes["Color"].data.foreach_get("color", C)
    ln = np.empty(len(me.loops) * 3, np.float32)
    me.corner_normals.foreach_get("vector", ln)
    N = np.zeros((n, 3))
    N[T] = ln.reshape(-1, 3)
    return blender_to_yup(co.reshape(-1, 3)), T.reshape(-1, 3), blender_to_yup(N), C.reshape(-1, 4)


def decimate(V, T, target, keep=None, planar=None, sym=False):
    """Blender's collapse decimation on plain arrays (y-up in, y-up out)."""
    me = bpy.data.meshes.new("kit_tmp_dec")
    me.from_pydata(np.asarray(V, float).tolist(), [], np.asarray(T, int).tolist())
    ob = bpy.data.objects.new("kit_tmp_dec", me)
    sc = kit_scene()
    sc.collection.objects.link(ob)
    if keep is not None:
        vg = ob.vertex_groups.new(name="w")
        w = np.asarray(keep, float)
        for lv in np.linspace(0, 1, 9):
            idx = np.nonzero(np.abs(w - lv) <= 0.0626)[0]
            if len(idx):
                vg.add(idx.tolist(), float(lv), 'REPLACE')
    md = ob.modifiers.new("d", 'DECIMATE')
    nt = sum(len(p) - 2 for p in T) if np.asarray(T).ndim != 2 else len(T) * (np.asarray(T).shape[1] - 2)
    md.ratio = min(1.0, target / max(nt, 1))
    md.use_collapse_triangulate = True
    if keep is not None:
        md.vertex_group = "w"
        md.vertex_group_factor = 1.0
    vl = sc.view_layers[0]
    vl.update()
    ev = ob.evaluated_get(vl.depsgraph)
    m2 = ev.to_mesh()
    m2.calc_loop_triangles()
    v = np.empty(len(m2.vertices) * 3, np.float32)
    m2.vertices.foreach_get("co", v)
    t = np.empty(len(m2.loop_triangles) * 3, np.int32)
    m2.loop_triangles.foreach_get("vertices", t)
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    return v.reshape(-1, 3).astype(float), t.reshape(-1, 3).astype(int)


def quads_to_tris(Q):
    Q = np.asarray(Q, int)
    return np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])


def export(names, path, scene_name="kit"):
    """Write pieces stored in Blender to one GLB."""
    return write_glb({n: read_piece(n) for n in names}, path, scene_name)


def write_glb(pieces, path, scene_name="kit"):
    """{name: (V, T, N, C)} to one GLB: position, normal, COLOR_0 (linear, RGBA) and indices, each mesh
    and node named exactly as given, no transforms."""
    import json
    import struct
    blob, views, acc, meshes, nodes = bytearray(), [], [], [], []

    def view(a, target):
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes, "target": target})
        blob.extend(a.tobytes())
        return len(views) - 1

    def accessor(a, comp, typ, target, **kw):
        acc.append({"bufferView": view(a, target), "componentType": comp, "count": len(a), "type": typ, **kw})
        return len(acc) - 1

    for n, (V, T, N, C) in pieces.items():
        V, N = np.asarray(V).astype(np.float32), norm(N).astype(np.float32)
        assert np.isfinite(V).all() and np.isfinite(N).all() and np.isfinite(C).all(), n
        order = vertex_order(T, len(V))
        V, N, C = V[order], N[order], np.asarray(C)[order]
        back = np.empty(len(order), int)
        back[order] = np.arange(len(order))
        T = back[T]
        at = {
            "POSITION": accessor(V, 5126, "VEC3", 34962, min=V.min(0).tolist(), max=V.max(0).tolist()),
            "NORMAL": accessor(N, 5126, "VEC3", 34962),
            "COLOR_0": accessor(np.round(np.clip(C, 0, 1) * 255).astype(np.uint8), 5121, "VEC4", 34962, normalized=True),
        }
        big = len(V) > 65535
        idx = accessor(T.reshape(-1).astype(np.uint32 if big else np.uint16), 5125 if big else 5123, "SCALAR", 34963)
        meshes.append({"name": n, "primitives": [{"attributes": at, "indices": idx, "mode": 4}]})
        nodes.append({"name": n, "mesh": len(meshes) - 1})
    while len(blob) % 4:
        blob.append(0)
    doc = {"asset": {"version": "2.0", "generator": "Snowball Mage kit"}, "scene": 0,
           "scenes": [{"name": scene_name, "nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
           "accessors": acc, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob))
    out += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
    if os.path.exists(path):                               # straight into it: the game's server holds it open, so no renaming
        with open(path, "r+b") as fh:
            fh.write(out)
            fh.truncate()
    else:
        with open(path, "wb") as fh:
            fh.write(out)
    return len(out)


def vertex_order(T, n):
    """First-use order, kinder to the vertex cache."""
    seen, first = np.unique(T.reshape(-1), return_index=True)
    o = seen[np.argsort(first)]
    rest = np.setdiff1d(np.arange(n), o)
    return np.concatenate([o, rest]).astype(int)
