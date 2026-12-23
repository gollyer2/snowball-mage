"""A small picture maker for looking at the creatures outside Blender: sun with shadow, sky and snow light, metal and
rough paint, the four texture maps. Contact sheets:
python boss_rast.py boss|cinder sheet Walk[,Idle...] [views front,side] [frames 8] [cell 300]
python boss_rast.py boss|cinder look  out.png  view[,view]  [res] [clip time]
Reads boss_work/<pre>_geo.npz and _clips.npz; with paint when <pre>_base.jpg and the others are there."""
import boss_cpu  # noqa: F401  (before numpy)
import os
import json
import math
import sys

import numpy as np
from PIL import Image, ImageDraw

from boss_kern import SUN, raster, shade

HERE = r"D:\snowball-mage\blender"
WORK = HERE + r"\boss_work"
SHOTS = r"D:\snowball-mage\shots\boss"


def lin(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


PLAIN = {0: ("#4a4753", 0.45, 0.55, 0), 1: ("#c9973f", 0.9, 0.38, 0), 2: ("#2a2026", 0.2, 0.8, 0), 3: ("#e8dcc0", 0, 0.35, 0), 4: ("#17141a", 0, 0.95, 0), 5: ("#ff7a2a", 0, 1, 2.2), 6: ("#4d5f92", 0.7, 0.35, 0), 7: ("#f4f6ff", 0, 0.8, 0), 8: ("#b9b3ae", 0, 0.95, 0), 9: ("#7a4128", 0.2, 0.85, 0), 10: ("#2f4a43", 0.0, 0.40, 0)}


def mips(path, srgb):
    im = Image.open(path).convert("RGB")
    a = np.asarray(im, np.float32) / 255
    if srgb:
        a = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).astype(np.float32)
    N = a.shape[0]
    L = 7
    T = np.zeros((L, N, N, 3), np.float32)
    T[0] = a
    for l in range(1, L):
        a = (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
        T[l, : a.shape[0], : a.shape[1]] = a
    return T


class Look:
    def __init__(self, pre, paint=True, folder=WORK):
        d = np.load(f"{folder}\\{pre}_geo.npz", allow_pickle=False)
        self.pre = pre
        self.meta = json.loads(str(d["meta"]))
        self.names = [b[0] for b in self.meta["bones"]]
        P, N, U, M, J, W = [], [], [], [], [], []
        for n in self.meta["nodes"]:
            k = n["name"]
            F = d[k + "_F"]
            v = d[k + "_V"] + np.array(n["origin"])
            j = np.full(len(v), self.names.index(n["bone"])) if n["bone"] else d[k + "_J"]
            P.append(v[F])
            J.append(j[F[:, 0]])
            N.append(d[k + "_N"])
            U.append(d[k + "_U"])
            M.append(np.full(len(F), 5) if n["material"] == "fire" else d[k + "_M"])
            W += [k] * len(F)
        self.P, self.N, self.U, self.M, self.J = (np.concatenate(x) for x in (P, N, U, M, J))
        self.node = np.array(W)
        self.clips = np.load(f"{folder}\\{pre}_clips.npz", allow_pickle=False) if os.path.exists(f"{folder}\\{pre}_clips.npz") else None
        self.info = {c["name"]: c for c in json.loads(str(self.clips["meta"]))["clips"]} if self.clips is not None else {}
        fs = [f"{folder}\\{pre}_{k}.jpg" for k in ("base", "normal", "orm", "emissive")]
        self.tex = np.stack([mips(f, i in (0, 3)) for i, f in enumerate(fs)]) if paint and all(map(os.path.exists, fs)) else None
        self.plain = np.array([[*lin(PLAIN[k][0]), *PLAIN[k][1:]] for k in sorted(PLAIN)])
        self.size = float(np.ptp(self.P[..., 2])) or 1
        self.hide = set()

    def posed(self, clip=None, t=0.0):
        keep = ~np.isin(self.node, list(self.hide)) if self.hide else slice(None)
        P, N, J = self.P[keep], self.N[keep], self.J[keep]
        if clip is None:
            return P, N, keep
        f = min(int(round(t * 30)), self.info[clip]["frames"])
        M, w = self.clips["M_" + clip][f], self.clips["w_" + clip][f]
        return np.einsum("tij,tkj->tki", M[J], P) + w[J][:, None], np.einsum("tij,tkj->tki", M[J], N), keep

    def shot(self, eye, target, lens=50, res=512, clip=None, t=0.0, ss=2, ground=True, mood=0, expo=1.0, floor="#dfe4f5", shadow=1536):
        W, H = (res, res) if isinstance(res, int) else res
        W, H = W * ss, H * ss
        P, N, keep = self.posed(clip, t)
        P, N = np.ascontiguousarray(P, float), np.ascontiguousarray(N, float)
        eye, target = np.asarray(eye, float), np.asarray(target, float)
        z = eye - target
        z = z / np.linalg.norm(z)
        x = np.cross([0, 0, 1], z)
        x = x / np.linalg.norm(x)
        R = np.stack([x, np.cross(z, x), z])
        f = lens / 36 * max(W, H)
        C = (P - eye) @ R.T
        dz = -C[..., 2]
        iw = np.where(dz > 0.02, 1 / np.maximum(dz, 0.02), -1)
        S = np.stack([W / 2 + f * C[..., 0] * iw, H / 2 - f * C[..., 1] * iw, iw], -1)
        zb, ib = np.zeros((H, W)), np.full((H, W), -1, np.int64)
        ba, bb = np.zeros((H, W)), np.zeros((H, W))
        raster(S, W, H, zb, ib, ba, bb, False)
        # shadow map along the sun
        sz = SUN
        sx = np.cross([0, 0, 1], sz)
        sx = sx / np.linalg.norm(sx)
        sR = np.stack([sx, np.cross(sz, sx), sz])
        Q = P @ sR.T
        q = Q.reshape(-1, 3)
        c = (q.min(0) + q.max(0)) / 2
        ext = max(np.ptp(q[:, 0]), np.ptp(q[:, 1])) * 1.05
        sc = shadow / ext
        lift = np.abs(q[:, 2]).max() + 1
        Sx = np.stack([(Q[..., 0] - c[0]) * sc + shadow / 2, (Q[..., 1] - c[1]) * sc + shadow / 2, Q[..., 2] + lift], -1)
        sm, si = np.zeros((shadow, shadow)), np.full((shadow, shadow), -1, np.int64)
        raster(Sx, shadow, shadow, sm, si, np.zeros((shadow, shadow)), np.zeros((shadow, shadow)), False)
        sm[si < 0] = -1e9
        so = np.array([c[0], c[1], -lift, self.size / 15 * 1.5])
        dens = self.meta["px"] if self.tex is not None else 1.0
        tex = self.tex if self.tex is not None else np.zeros((4, 1, 1, 1, 3), np.float32)
        im = shade(W, H, zb, ib, ba, bb, P, N, self.U[keep].astype(float), self.M[keep].astype(np.int64), eye, R, f, self.plain, tex, self.tex is not None, dens, sm, sR, sc, so, ground, mood, lin(floor), expo)
        im = im.reshape(H // ss, ss, W // ss, ss, 3).mean((1, 3))
        # soft shoulder, then display curve
        im = np.where(im > 0.8, 0.8 + 0.2 * (1 - np.exp(-(im - 0.8) / 0.45)), im)
        im = np.clip(im, 0, 1)
        im = np.where(im <= 0.0031308, im * 12.92, 1.055 * im ** (1 / 2.4) - 0.055)
        return Image.fromarray((im * 255 + 0.5).astype(np.uint8))


VIEWS = {  # direction from the target to the eye
    "front": (-0.42, -1, 0.02), "side": (-1, -0.10, 0.04), "left": (1, -0.10, 0.04), "back": (0.4, 1, 0.25), "q": (0.85, -0.85, 0.12),
    "dead": (0, -1, 0.05), "qb": (0.8, 0.8, 0.25), "high": (-0.5, -0.9, 0.7), "sun": (-0.9, -0.7, 0.1),
}
FRAME = {"boss": dict(dist=38.0, target=(0, -1.0, 6.4), lens=68), "cinder": dict(dist=2.5, target=(0, 0, 0.42), lens=62)}


def sheet(L, clip, views=("front", "side"), frames=8, cell=300, times=None, path=None, cols=None, **kw):
    fr = {**FRAME[L.pre], **kw}
    n = L.info[clip]["frames"] / 30
    times = times or [i * n / (frames if L.info[clip]["loop"] else frames - 1) for i in range(frames)]
    cols = cols or len(times)
    rows = math.ceil(len(times) / cols) * len(views)
    S = Image.new("RGB", (cols * cell, rows * cell))
    d = ImageDraw.Draw(S)
    tg = np.array(fr["target"], float)
    for vi, v in enumerate(views):
        e = np.array(VIEWS[v], float)
        e = tg + e / np.linalg.norm(e) * fr["dist"]
        for i, t in enumerate(times):
            im = L.shot(e, tg, fr["lens"], cell, clip, t)
            x, y = i % cols, i // cols + vi * (rows // len(views))
            S.paste(im, (x * cell, y * cell))
            d.text((x * cell + 5, y * cell + 4), f"{clip} {t:.2f} s" if i == 0 else f"{t:.2f}", fill=(20, 20, 30))
    path = path or f"{SHOTS}\\s_{L.pre}_{clip}.png"
    S.save(path)
    return path


if __name__ == "__main__":
    L = Look(sys.argv[1])
    if sys.argv[2] == "sheet":
        names = list(L.info) if sys.argv[3] == "all" else sys.argv[3].split(",")
        vs = sys.argv[4].split(",") if len(sys.argv) > 4 else ("front", "side")
        fn = int(sys.argv[5]) if len(sys.argv) > 5 else 8
        cell = int(sys.argv[6]) if len(sys.argv) > 6 else 300
        for n in names:
            print(sheet(L, n, vs, fn, cell, cols=4 if fn > 6 else fn))
    else:
        out, vs = sys.argv[3], sys.argv[4].split(",")
        res = int(sys.argv[5]) if len(sys.argv) > 5 else 700
        clip, t = (sys.argv[6], float(sys.argv[7])) if len(sys.argv) > 7 else (None, 0)
        fr = FRAME[L.pre]
        S = Image.new("RGB", (res * len(vs), res))
        for i, v in enumerate(vs):
            e = np.array(VIEWS[v], float)
            tg = np.array(fr["target"], float)
            S.paste(L.shot(tg + e / np.linalg.norm(e) * fr["dist"], tg, fr["lens"], res, clip, t), (i * res, 0))
        S.save(out)
        print(out)
