"""Carries the dense castings over to the game mesh's texture: python boss_bake.py boss|cinder [part,part...]

For every texel (four rays each) the dense surface is found along the game mesh's normal; what is stored per texel in
boss_work/<pre>_bake.npz: tangent normal (OpenGL, in the frame the browser derives from the texture), object normal, place,
height over the game mesh, curvature, small and large occlusion, light from the fire, and how much of each paint."""
import boss_cpu  # noqa: F401  (before numpy)
import os
import json
import math
import sys
import time

import numpy as np

import boss_make as mk
from boss_make import WORK
from boss_rays import _texels, _tree, cast, gather

F4 = np.float32


class Tree:
    """Triangles (t, 3, 3) ready for rays."""

    def __init__(self, T, leaf=4):
        T = np.ascontiguousarray(T, F4)
        idx, self.lo, self.hi, self.first, self.count = _tree(T.min(1), T.max(1), leaf)
        self.idx = idx
        self.T = np.concatenate([T[idx, 0], T[idx, 1] - T[idx, 0], T[idx, 2] - T[idx, 0]], 1)

    def args(self):
        return self.lo, self.hi, self.first, self.count, self.T


# ------------------------------------------------------------------ texels of the game mesh
def texels(uv, size):
    n = _texels(uv, size, True, np.empty(0, np.int64), np.empty(0, np.int32), np.empty((0, 2), F4))
    px, tr, bc = np.empty(n, np.int64), np.empty(n, np.int32), np.empty((n, 2), F4)
    _texels(uv, size, False, px, tr, bc)
    # one owner per sample, should islands of twins overlap
    _, f = np.unique(px, return_index=True)
    return px[f], tr[f], bc[f]


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def point_normals(v, F):
    """Smooth normals of a dense mesh, by area and corner."""
    n = mk.poly_normals(v, F)
    out = np.zeros_like(v)
    for c in range(4):
        ok = F[:, c] >= 0
        for a in range(3):
            out[:, a] += np.bincount(F[ok, c], n[ok, a], len(v))
    return unit(out)


def curvature(v, F, N):
    """Bend per metre at every point: positive on edges, negative in grooves."""
    a, b = [], []
    k = np.where(F[:, 3] >= 0, 4, 3)
    for c in range(4):
        ok = F[:, c] >= 0
        a.append(F[ok, c])
        b.append(F[np.nonzero(ok)[0], (c + 1) % k[ok]])
    a, b = np.concatenate(a), np.concatenate(b)
    d = v[b] - v[a]
    l2 = np.maximum((d * d).sum(1), 1e-10)
    x = ((N[b] - N[a]) * d).sum(1) / l2
    w = np.bincount(a, minlength=len(v)) + np.bincount(b, minlength=len(v))
    s = np.bincount(a, x, len(v)) + np.bincount(b, x, len(v))
    return s / np.maximum(w, 1)


def run(K, only=None, ss=2, rays=(28, 28)):
    if os.environ.get("FINE"):
        ss, rays = 3, (64, 64)
    t00 = time.time()
    d, meta = mk.load_geo(K)
    big = 1.0 if K.pre == "boss" else 0.115         # the cinderling is small, but his ornament is bolder
    out_, in_ = (0.17 if K.pre == "boss" else 0.27) * big, 0.26 * big
    size = K.size
    # everything at game detail, for the large shadows; the loose plates left out
    P, H = [], []
    for name, bone, g in K.castings(False):
        if name.startswith("Plate"):
            continue
        for node, b, o in K.place(name, bone, g):
            T, _, M, _, _ = o.triangles()
            P.append(o.verts()[T])
            H.append(np.where(M == 9, 0.55, 0.0) if name == "throat" or K.pre == "cinder" else np.zeros(len(T)))
    fg = K.firegeo()
    T, *_ = fg.triangles()
    P.append(fg.verts()[T])
    H.append(np.ones(len(T)))
    world = Tree(np.concatenate(P))
    heat = np.concatenate(H)[world.idx].astype(F4)
    P = H = None
    res = {}
    path = f"{WORK}\\{K.pre}_bake.npz"
    parts = [c for c in meta["castings"] if not only or c[0] in only]
    for name, bone in parts:
        t0 = time.time()
        V, F, U, M, N = (d[f"c_{name}_{x}"] for x in "VFUMN")
        lo = mk.Geo()
        lo.V, lo.F, lo.UV, lo.M, lo.I, lo.nv = [V], [F], [U.astype(F4)], [M], [np.zeros(len(F), np.int32)], len(V)
        T, TU, TM, _, TP = lo.triangles()
        at = np.argmax(F[TP][:, None, :] == T[:, :, None], axis=2)
        TN = N[TP[:, None], at]
        # smooth normals over hard edges, for aiming
        S = np.zeros_like(V)
        for a in range(3):
            S[:, a] = sum(np.bincount(T[:, c], TN[:, c, a], len(V)) for c in range(3))
        S = unit(S)
        uv = U[TP[:, None], at].astype(float)
        px, tr, bc = texels(uv * [size * ss, size * ss], size * ss)
        w = np.concatenate([1 - bc.sum(1, keepdims=True), bc], 1).astype(float)
        mix = lambda X: np.einsum("nc,nca->na", w, X)
        Pl = mix(V[T[tr]])
        Nl = unit(mix(TN[tr]))
        aim = unit(mix(S[T[tr]]))
        # keep the start of the rays clear of neighbours
        own = Tree(V[T])
        n = len(px)
        t, k, _ = cast((Pl + aim * 0.012 * big).astype(F4), aim.astype(F4), np.full(n, out_ * 2, F4), 0, *own.args())
        start = np.where(k >= 0, np.clip(t * 0.45 + 0.012 * big, 0.015 * big, out_), out_)
        own = None
        # the dense casting
        hg = K.castings(True, [name])[0][2]
        hv, hF, _, hM, _ = hg.compact()
        hN = point_normals(hv, hF)
        hK = curvature(hv, hF, hN)
        hT, _, hTM, _, _ = hg.triangles()
        dense = Tree(hv[hT])
        t, k, b = cast((Pl + aim * start[:, None]).astype(F4), (-aim).astype(F4), (start + in_).astype(F4), 1, *dense.args())
        hit = k >= 0
        ti = dense.idx[np.maximum(k, 0)]
        c = hT[ti]
        wb = np.concatenate([1 - b.sum(1, keepdims=True), b], 1).astype(float)
        Nh = np.where(hit[:, None], unit(np.einsum("nc,nca->na", wb, hN[c])), Nl)
        Ph = np.where(hit[:, None], Pl + aim * (start - t)[:, None], Pl)
        cu = np.where(hit, (wb * hK[c]).sum(1), 0)
        paint = np.where(hit, hTM[ti], TM[tr])
        height = np.where(hit, start - t, 0)
        # tangent frame exactly as the browser makes it from the texture coordinates
        p0, p1, p2 = V[T[tr, 0]], V[T[tr, 1]], V[T[tr, 2]]
        e1, e2 = p1 - p0, p2 - p0
        a1, a2 = (uv[tr, 1] - uv[tr, 0]), (uv[tr, 2] - uv[tr, 0])
        q1, q0 = np.cross(e2, Nl), np.cross(Nl, e1)
        Tx, Bx = q1 * a1[:, :1] + q0 * a2[:, :1], q1 * a1[:, 1:] + q0 * a2[:, 1:]
        sgn = np.sign(np.einsum("na,na->n", np.cross(e1, e2), Nl))[:, None]
        k_ = 1 / np.sqrt(np.maximum(np.maximum((Tx ** 2).sum(1), (Bx ** 2).sum(1)), 1e-30))[:, None]
        Tx, Bx = Tx * k_ * sgn, Bx * k_ * sgn
        # invert the frame (its two axes need not be square to each other)
        tt, tb, bb_ = (Tx * Tx).sum(1), (Tx * Bx).sum(1), (Bx * Bx).sum(1)
        nt, nb_, nn = (Nh * Tx).sum(1), (Nh * Bx).sum(1), (Nh * Nl).sum(1)
        det = np.maximum(tt * bb_ - tb * tb, 1e-9)
        nts = np.stack([(nt * bb_ - nb_ * tb) / det, (nb_ * tt - nt * tb) / det, np.maximum(nn, 0.02)], 1)
        nts = unit(nts)
        # shadows: fine from the casting itself, large from the whole creature
        coarse = (px // (size * ss)) % ss == 0
        coarse &= (px % (size * ss)) % ss == 0
        qi = np.nonzero(coarse)[0]
        a_small, _ = gather(Ph[qi].astype(F4), Nh[qi].astype(F4), rays[0], 0.004 * big, 0.55 * big, 1.0, np.zeros(len(hT), F4), 1, *dense.args())
        # off the fine relief first, to not hit the coarse copy of the same surface
        a_big, glow = gather((Pl[qi] + Nl[qi] * 0.09 * big).astype(F4), unit(Nl[qi] * 0.6 + Nh[qi] * 0.4).astype(F4), rays[1], 0.0, 4.2 * big, 1.6, heat, 7, *world.args())
        dense = None
        # samples to texels
        tx = (px // (size * ss)) // ss * size + (px % (size * ss)) // ss
        u, inv = np.unique(tx, return_inverse=True)
        cnt = np.bincount(inv)
        avg = lambda x: (np.bincount(inv, x, len(u)) / cnt).astype(F4)
        r = dict(px=u.astype(np.int32), nt=np.stack([avg(nts[:, a]) for a in range(3)], 1), no=np.stack([avg(Nh[:, a]) for a in range(3)], 1), P=np.stack([avg(Ph[:, a]) for a in range(3)], 1), h=avg(height), k=avg(cu))
        r["m"] = (np.stack([np.bincount(inv, paint == m, len(u)) / cnt for m in range(12)], 1) * 255 + 0.5).astype(np.uint8)
        # occlusion was taken once per texel
        s = np.full(len(u), -1)
        s[inv[qi]] = np.arange(len(qi))
        for key, x, dv in (("as", a_small, 1.0), ("ab", a_big, 1.0), ("g", glow, 0.0)):
            y = np.full(len(u), np.nan, F4)
            ok = s >= 0
            y[ok] = x[s[ok]]
            r[key] = np.where(np.isnan(y), np.float32(dv) if not ok.any() else np.nanmedian(y), y).astype(F4)
        for key, x in r.items():
            res[f"{name}_{key}"] = x
        print(f"{name:10s} {len(hT):8d} tris  {len(u):7d} texels  missed {1 - hit.mean():.2%}  {time.time() - t0:5.1f} s", flush=True)
    if only and os.path.exists(path):
        old = dict(np.load(path, allow_pickle=False))
        for name, _ in parts:
            for key in [x for x in old if x.rsplit("_", 1)[0] == name]:
                del old[key]
        res = {**old, **res}
    res["names"] = json.dumps([c[0] for c in meta["castings"]])
    np.savez(path, **res)
    print(f"baked in {time.time() - t00:.0f} s")


if __name__ == "__main__":
    K = mk.KIND[sys.argv[1]]()
    run(K, sys.argv[2].split(",") if len(sys.argv) > 2 else None)
