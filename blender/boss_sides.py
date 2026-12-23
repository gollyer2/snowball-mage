"""Finds surfaces that show their back: python boss_sides.py boss|cinder [hi]
Looks at the resting creature from 26 sides and counts, island by island, how much of what is seen is seen from behind."""
import boss_cpu  # noqa: F401  (before numpy)
import os
import sys

import numpy as np

import boss_make as mk
from boss_kern import raster


def look(T, tag, size=900):
    """T (t, 3, 3), tag (t,) integer. Returns front and back pixel counts per tag."""
    n = tag.max() + 1
    fr, bk = np.zeros(n), np.zeros(n)
    c = (T.reshape(-1, 3).min(0) + T.reshape(-1, 3).max(0)) / 2
    r = np.linalg.norm(np.ptp(T.reshape(-1, 3), axis=0)) / 2
    nn = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    for z in (-0.7, -0.25, 0.25, 0.8):
        for a in np.arange(0, 360, 60) + z * 40:
            e = np.array([np.cos(np.radians(a)), np.sin(np.radians(a)), z])
            e /= np.linalg.norm(e)
            x = np.cross([0, 0, 1], e)
            x /= np.linalg.norm(x)
            R = np.stack([x, np.cross(e, x), e])
            Q = (T - c) @ R.T
            S = np.stack([Q[..., 0] / r * size / 2 + size / 2, -Q[..., 1] / r * size / 2 + size / 2, Q[..., 2] / r + 2], -1)
            zb, ib = np.zeros((size, size)), np.full((size, size), -1, np.int64)
            raster(np.ascontiguousarray(S), size, size, zb, ib, np.zeros((size, size)), np.zeros((size, size)), False)
            t = ib[ib >= 0]
            f = nn[t] @ e > 0
            fr += np.bincount(tag[t[f]], minlength=n)
            bk += np.bincount(tag[t[~f]], minlength=n)
    return fr, bk


if __name__ == "__main__":
    K = mk.KIND[sys.argv[1]]()
    hi = "hi" in sys.argv[2:]
    P, G, names, k = [], [], [], 0
    for name, bone, g in K.castings(hi):
        for w, (node, b, o) in enumerate(K.place(name, bone, g)):
            T, _, M, I, _ = o.triangles()
            P.append(o.verts()[T])
            G.append(I + k)
            for i in range(I.max() + 1):
                m = M[I == i]
                names.append((name, w, i, int(np.bincount(m).argmax()) if len(m) else -1))
            k += I.max() + 1
    fr, bk = look(np.concatenate(P), np.concatenate(G))
    by = {}
    for (name, w, i, m), a, b in zip(names, fr, bk):
        if b > 40 and b > 0.03 * a:
            by.setdefault((name, w), []).append(f"{i}(paint {m}) back {int(b)} front {int(a)}")
    for key, v in by.items():
        print(key, len(v), "islands:", "; ".join(v[:7]))
    print("seen from behind in all:", f"{bk.sum() / (fr.sum() + bk.sum()):.2%}")
