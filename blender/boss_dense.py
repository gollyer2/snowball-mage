"""Pictures of the dense castings the texture is baked from.
python boss_dense.py boss|cinder out.png view[,view...] res [part,part...] [zoom=dist,x,y,z] [lens=50]
Goes casting by casting and keeps only what is seen, so that it needs little memory."""
import boss_cpu  # noqa: F401  (before numpy)
import os
import sys
import time

import numpy as np
from PIL import Image

import boss_make as mk
from boss_kern import SUN, raster, shade
from boss_rast import FRAME, PLAIN, VIEWS, lin


def point_normals(v, F):
    n = mk.poly_normals(v, F)
    out = np.zeros_like(v)
    for c in range(4):
        ok = F[:, c] >= 0
        for a in range(3):
            out[:, a] += np.bincount(F[ok, c], n[ok, a], len(v))
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def frame(d, up=(0, 0, 1)):
    d = np.asarray(d, float) / np.linalg.norm(d)
    x = np.cross(up, d)
    x /= np.linalg.norm(x)
    return np.stack([x, np.cross(d, x), d])


def dense(K, cams, res, only=None, hi=True, ss=2, shadow=2048, bounds=None):
    """cams: list of (eye, target, lens). Returns pictures and triangle counts."""
    n = res * ss
    st = []
    for eye, target, lens in cams:
        eye = np.asarray(eye, float)
        st.append(dict(eye=eye, R=frame(eye - np.asarray(target, float)), f=lens / 36 * n, zb=np.zeros((n, n)), ib=np.full((n, n), -1, np.int64), ba=np.zeros((n, n)), bb=np.zeros((n, n)), P=[], N=[], M=[], k=0))
    sR = frame(SUN)
    lo, hi_ = bounds
    c8 = np.array([[(lo, hi_)[(i >> a) & 1][a] for a in range(3)] for i in range(8)]) @ sR.T
    c = (c8.min(0) + c8.max(0)) / 2
    sc = shadow / (max(np.ptp(c8[:, 0]), np.ptp(c8[:, 1])) * 1.02)
    lift = np.abs(c8[:, 2]).max() + 1
    sm, si = np.zeros((shadow, shadow)), np.full((shadow, shadow), -1, np.int64)
    s0, s1 = np.zeros((shadow, shadow)), np.zeros((shadow, shadow))
    counts = {}
    names = [x[0] for x in K.castings(False)] if only is None else only
    for name in names:
        for nm, bone, g in K.castings(hi, [name]):
            for node, b, o in K.place(nm, bone, g):
                T, _, M, _, _ = o.triangles()
                v = o.verts()
                N = point_normals(v, o.compact()[1])
                counts[nm] = counts.get(nm, 0) + len(T)
                for a in range(0, len(T), 400000):
                    t = T[a:a + 400000]
                    P = v[t]
                    Q = P @ sR.T
                    raster(np.ascontiguousarray(np.stack([(Q[..., 0] - c[0]) * sc + shadow / 2, (Q[..., 1] - c[1]) * sc + shadow / 2, Q[..., 2] + lift], -1)), shadow, shadow, sm, si, s0, s1, False)
                    for s in st:
                        C = (P - s["eye"]) @ s["R"].T
                        dz = -C[..., 2]
                        iw = np.where(dz > 0.02, 1 / np.maximum(dz, 0.02), -1)
                        S = np.stack([n / 2 + s["f"] * C[..., 0] * iw, n / 2 - s["f"] * C[..., 1] * iw, iw], -1)
                        loc = np.full((n, n), -1, np.int64)
                        raster(np.ascontiguousarray(S), n, n, s["zb"], loc, s["ba"], s["bb"], False)
                        seen = loc >= 0
                        if seen.any():
                            u, inv = np.unique(loc[seen], return_inverse=True)
                            s["ib"][seen] = inv.ravel() + s["k"]
                            s["k"] += len(u)
                            s["P"].append(P[u])
                            s["N"].append(N[t[u]])
                            s["M"].append(M[a + u])
    sm[si < 0] = -1e9
    plain = np.array([[*lin(PLAIN[k][0]), *PLAIN[k][1:]] for k in sorted(PLAIN)])
    out = []
    size = hi_[2] - lo[2]
    for s in st:
        P, N, M = (np.concatenate(s[k]) for k in "PNM")
        so = np.array([c[0], c[1], -lift, size / 15])
        im = shade(n, n, s["zb"], s["ib"], s["ba"], s["bb"], np.ascontiguousarray(P), np.ascontiguousarray(N), np.zeros((len(P), 3, 2)), M.astype(np.int64), s["eye"], s["R"], s["f"], plain, np.zeros((4, 1, 1, 1, 3), np.float32), False, 1.0, sm, sR, sc, so, True, 0, lin("#dfe4f5"), 1.0)
        im = im.reshape(res, ss, res, ss, 3).mean((1, 3))
        im = np.where(im > 0.8, 0.8 + 0.2 * (1 - np.exp(-(im - 0.8) / 0.45)), im)
        im = np.clip(im, 0, 1)
        im = np.where(im <= 0.0031308, im * 12.92, 1.055 * im ** (1 / 2.4) - 0.055)
        out.append(Image.fromarray((im * 255 + 0.5).astype(np.uint8)))
    return out, counts


if __name__ == "__main__":
    t0 = time.time()
    K = mk.KIND[sys.argv[1]]()
    out, vs, res = sys.argv[2], sys.argv[3].split(","), int(sys.argv[4])
    rest = [a for a in sys.argv[5:] if "=" not in a]
    opt = dict(a.split("=") for a in sys.argv[5:] if "=" in a)
    fr = FRAME[K.pre]
    dist, tg, lens = fr["dist"], np.array(fr["target"], float), float(opt.get("lens", fr["lens"]))
    if "zoom" in opt:
        z = [float(x) for x in opt["zoom"].split(",")]
        dist, tg = z[0], np.array(z[1:4])
    cams = []
    for v in vs:
        if v[0] == "@":          # @eye/target/lens
            z = [float(x) for x in v[1:].split("/")]
            cams.append((tuple(z[:3]), tuple(z[3:6]), z[6]))
            continue
        e = np.array(VIEWS[v], float)
        cams.append((tg + e / np.linalg.norm(e) * dist, tg, lens))
    b = (np.array([-7.2, -5.2, 0.0]), np.array([7.2, 4.4, 15.2])) if K.pre == "boss" else (np.array([-0.45, -0.45, 0]), np.array([0.45, 0.45, 1.0]))
    ims, counts = dense(K, cams, res, rest[0].split(",") if rest else None, hi=opt.get("hi", "1") == "1", bounds=b)
    S = Image.new("RGB", (res * len(ims), res))
    for i, im in enumerate(ims):
        S.paste(im, (i * res, 0))
    S.save(out)
    print(out, "tris", sum(counts.values()), {k: v for k, v in sorted(counts.items(), key=lambda x: -x[1])[:12]}, f"{time.time() - t0:.0f} s")
