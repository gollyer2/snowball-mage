# The valley's real buildings, piece by piece, drawn the way the game draws them: its stretch, colours,
# painted tiles, light and snow blankets. Run node blender/kit_dump.mjs first, then
#   python kit_wallview.py cottage tower snowman ...      -> shots/kit/w_*.jpg
import json
import math
import os
import struct
import sys
import time

import numpy as np
from numba import njit, prange
from PIL import Image

from kit_fast import GOLD, SUN, Bvh, _cast, _fog, _heaven, _lit, _sat, _snow, _ss, film

ROOT = r"D:\snowball-mage"
SHOTS = os.path.join(ROOT, "shots", "kit")
LAYS = ["stone", "brick", "wood", "plaster", "clay", "slate", "iron", "hay", "cloth", "ice", "snow"]
#        colour                  second colour           tile     scale relief rough metal   (src/render/blocks.js)
LOOK = [((0.285, 0.275, 0.315), (0.36, 0.315, 0.29), "stone", 0.42, 0.85, 0.86, 0),
        ((0.36, 0.145, 0.095), (0.25, 0.115, 0.10), "brick", 0.62, 0.8, 0.85, 0),
        ((0.170, 0.092, 0.050), (0.245, 0.140, 0.075), "wood", 0.42, 0.9, 0.78, 0),
        ((0.285, 0.165, 0.088), (0.36, 0.235, 0.135), "wood", 0.40, 0.8, 0.80, 0),
        ((0.70, 0.59, 0.44), (0.60, 0.46, 0.34), "plaster", 0.40, 0.6, 0.90, 0),
        ((0.42, 0.125, 0.062), (0.33, 0.150, 0.105), "clay", 0.52, 0.8, 0.74, 0),
        ((0.130, 0.150, 0.225), (0.180, 0.165, 0.210), "slate", 0.5, 0.9, 0.62, 0),
        ((0.115, 0.075, 0.048), (0.150, 0.100, 0.060), "wood", 0.5, 0.6, 0.6, 0),
        ((0.100, 0.096, 0.112), (0.230, 0.110, 0.060), "iron", 0.5, 0.8, 0.52, 0.7),
        ((0.205, 0.098, 0.052), (0.150, 0.075, 0.045), "wood", 0.42, 0.9, 0.72, 0),
        ((0.54, 0.38, 0.135), (0.43, 0.285, 0.105), "hay", 0.6, 1.0, 0.92, 0),
        ((0.86, 0.895, 0.96), (0.80, 0.85, 0.95), "snow", 0.6, 0.6, 0.9, 0),
        ((0.50, 0.050, 0.045), (0.34, 0.035, 0.045), "cloth", 0.8, 0.5, 0.95, 0),
        ((0.36, 0.63, 0.78), (0.62, 0.84, 0.93), "ice", 0.3, 0.5, 0.16, 0),
        ((0.55, 0.335, 0.115), (0.30, 0.260, 0.130), "iron", 0.5, 0.5, 0.36, 1)]
BASE, ALT = np.array([l[0] for l in LOOK]), np.array([l[1] for l in LOOK])
SURF, LAYER = np.array([l[3:] for l in LOOK], float), np.array([LAYS.index(l[2]) for l in LOOK])


def load_glb(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    J, o = json.loads(b[20:20 + n]), 20 + n + 8

    def acc(i):
        a = J["accessors"][i]
        v = J["bufferViews"][a["bufferView"]]
        dt = {5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32, 5120: np.int8}[a["componentType"]]
        c = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        at, step = o + v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride") or c * dt().nbytes
        raw = np.frombuffer(b, np.uint8, (a["count"] - 1) * step + c * dt().nbytes, at)
        idx = (np.arange(a["count"])[:, None] * step + np.arange(c * dt().nbytes)[None])
        x = raw[idx].copy().view(dt).reshape(a["count"], c).astype(float)
        return x / np.iinfo(dt).max if a.get("normalized") else x

    out = {}
    for nd in J["nodes"]:
        if "mesh" not in nd:
            continue
        p = J["meshes"][nd["mesh"]]["primitives"][0]
        at = p["attributes"]
        out[nd.get("name") or J["meshes"][nd["mesh"]]["name"]] = (acc(at["POSITION"]), acc(p["indices"]).astype(int).reshape(-1, 3), acc(at["NORMAL"]), acc(at["COLOR_0"]))
    return out


def mips(folder):
    """Tiles as one flat table per material: every size of the picture, six channels."""
    L, off = [], []
    for name in LAYS:
        a = [np.asarray(Image.open(os.path.join(folder, "%s_%s.jpg" % (name, s))).convert("RGB")).astype(np.float32) for s in "nc"]
        a = np.concatenate(a, -1)
        lv = []
        while a.shape[0] >= 32:
            lv.append(a.reshape(-1, 6))
            a = (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
        off = np.cumsum([0] + [len(x) for x in lv])[:-1]
        L.append((np.concatenate(lv) + 0.5).astype(np.uint8))
    return np.stack(L), off.astype(np.int64)


def rotation(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def mesh_name(b):
    m, s, q = b["m"], b["s"], int(b["seed"] * 997)
    pick = lambda n, k: "%s_%s" % (n, "abcd"[q % k])
    return {0: pick("brick", 2) if m == 1 else pick("stone", 4), 1: pick("beam", 2), 2: pick("plank", 2), 3: "panel", 4: pick("slate", 2) if m == 6 else pick("tile", 3), 5: "window",
            6: "door", 7: "pillar" if m == 0 else "hay" if m == 10 else "barrel", 19: "log", 8: "ball", 9: "crate", 10: "hearth", 11: "bell", 12: "hat", 13: "carrot", 14: "sail", 15: "flag", 16: "wheel", 17: pick("shard", 4)}.get(s, "stone_a")


SLICED = ("stone", "brick", "beam", "plank", "panel", "tile", "slate", "window", "door", "crate")


def stretch(V, N, h, taper, sliced):
    f = h * 2
    if sliced:
        s, a, c = np.sign(V), np.abs(V), np.minimum(0.15, f * 0.32)
        hi = a >= 0.35
        l = s * np.where(hi, h - (0.5 - a) / 0.15 * c, a / 0.35 * (h - c))
        k = np.where(hi, c / 0.15, (h - c) / 0.35)
        n = N / np.maximum(k, 0.02)
    else:
        l, n = V * f, N / np.maximum(f, 0.02)
    l[:, 0] *= 1 + taper * (l[:, 2] / f[2])
    return l, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def hush(x, z):
    return 0.5 * np.sin(x * 2.1 + 1.3 * np.sin(z * 1.7)) + 0.5 * np.sin(z * 2.6 + 1.1 * np.sin(x * 1.3 + 2))


def blanket(b, R, cap, op, nx=16, nz=12):
    """The game's snow over a ledge."""
    h, p = np.array(b["h"]), np.array(b["p"])
    nx, nz = max(4, min(nx, int(h[0] * 14) + 4)), max(4, min(nz, int(h[2] * 14) + 4))
    ux, uz = np.meshgrid(np.linspace(-1, 1, nx + 1), np.linspace(-1, 1, nz + 1), indexing="ij")
    ux, uz = (np.sign(u) * (1 - (1 - np.abs(u)) ** 1.7) for u in (ux, uz))
    gx = h[0] + np.where((bool(op & 1) & (ux > 0)) | (bool(op & 2) & (ux < 0)), 0.055, 0.012)
    gz = h[2] + np.where((bool(op & 4) & (uz > 0)) | (bool(op & 8) & (uz < 0)), 0.055, 0.012)

    def hgt(a, c):
        e = np.full(a.shape, 1e3)
        for bit, d in ((1, (1 - a) * gx), (2, (1 + a) * gx), (4, (1 - c) * gz), (8, (1 + c) * gz)):
            if op & bit:
                e = np.minimum(e, d)
        t = np.clip(e / max(cap * 1.25, 0.10), 0, 1)
        w = np.stack([a * h[0], np.full(a.shape, h[1]), c * h[2]], -1) @ R.T + p
        return cap * np.sqrt(np.maximum(1 - (1 - t) ** 2, 0)) * (1 + 0.26 * hush(w[..., 0] * 1.3 + w[..., 1] * 0.7, w[..., 2] * 1.3 + w[..., 1] * 0.7) + 0.12 * hush(w[..., 0] * 3.7, w[..., 2] * 3.7))
    y, e = hgt(ux, uz), 0.035
    y1, y2 = hgt(ux + e / gx, uz), hgt(ux, uz + e / gz)
    l = np.stack([ux * gx, h[1] + y - 0.015, uz * gz], -1)
    n = np.stack([-(y1 - y) / e, np.ones_like(y), -(y2 - y) / e], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    q = np.clip(y / max(cap, 0.01) / 0.35, 0, 1)
    rim = 1 - q * q * (3 - 2 * q)
    ox = np.where((ux > 0.9) & bool(op & 1), 1.0, np.where((ux < -0.9) & bool(op & 2), -1.0, 0.0))
    oz = np.where((uz > 0.9) & bool(op & 4), 1.0, np.where((uz < -0.9) & bool(op & 8), -1.0, 0.0))
    n = n + np.stack([ox * rim * 1.6, -rim * 0.35, oz * rim * 1.6], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    l[..., 1] -= rim * 0.035 * (np.abs(ox) + np.abs(oz) > 0.5)
    l[..., 0] *= 1 + b["taper"] * (l[..., 2] / (2 * h[2]))
    i, j = np.meshgrid(np.arange(nx), np.arange(nz), indexing="ij")
    a = (i * (nz + 1) + j).ravel()
    T = np.concatenate([np.stack([a, a + 1, a + nz + 2], 1), np.stack([a, a + nz + 2, a + nz + 1], 1)])
    return l.reshape(-1, 3) @ R.T + p, T, n.reshape(-1, 3) @ R.T, np.stack([rim.ravel(), np.ones(rim.size), np.zeros(rim.size)], 1)


@njit(cache=True, fastmath=True)
def _tex(TX, la, OF, u, v, lod):
    n = 1024 >> lod
    x, y = (u - math.floor(u)) * n - 0.5, (v - math.floor(v)) * n - 0.5
    x0, y0 = math.floor(x), math.floor(y)
    fx, fy = x - x0, y - y0
    i0, j0 = int(x0) % n, int(y0) % n
    i1, j1 = (i0 + 1) % n, (j0 + 1) % n
    b = OF[lod]
    p, q, r, s = b + j0 * n + i0, b + j0 * n + i1, b + j1 * n + i0, b + j1 * n + i1
    w0, w1, w2, w3 = (1 - fx) * (1 - fy) / 255, fx * (1 - fy) / 255, (1 - fx) * fy / 255, fx * fy / 255
    return (TX[la, p, 0] * w0 + TX[la, q, 0] * w1 + TX[la, r, 0] * w2 + TX[la, s, 0] * w3, TX[la, p, 1] * w0 + TX[la, q, 1] * w1 + TX[la, r, 1] * w2 + TX[la, s, 1] * w3,
            TX[la, p, 2] * w0 + TX[la, q, 2] * w1 + TX[la, r, 2] * w2 + TX[la, s, 2] * w3, TX[la, p, 3] * w0 + TX[la, q, 3] * w1 + TX[la, r, 3] * w2 + TX[la, s, 3] * w3,
            TX[la, p, 4] * w0 + TX[la, q, 4] * w1 + TX[la, r, 4] * w2 + TX[la, s, 4] * w3, TX[la, p, 5] * w0 + TX[la, q, 5] * w1 + TX[la, r, 5] * w2 + TX[la, s, 5] * w3)


@njit(cache=True, parallel=True, fastmath=True)
def _shoot(cam, R, U, Fw, w, h, tanf, spp, S, L, dens, groundy, TV, VL, NL, VC, TK, PR, PM, TX, OF, BA, AL, SF, LA, idx, nlo, nhi, kid, st, ct, A, E1, E2, two, rnd):
    out = np.zeros((h, w, 3), np.float32)
    asp, nr, pix = w / h, len(rnd), 2 * tanf / h
    for y in prange(h):
        n0, nl, al = np.zeros(3), np.zeros(3), np.zeros(3)
        N, G, lo = np.zeros(3), np.zeros(3), np.zeros(3)
        for x in range(w):
            acc0 = acc1 = acc2 = 0.0
            for s in range(spp):
                j = (x * 7919 + y * 104729 + s * 1299709) % nr
                jx, jy, ja, jb = rnd[j, 0], rnd[j, 1], rnd[(j + 17) % nr, 0], rnd[(j + 17) % nr, 1]
                px = ((x + (s + jx) / spp) / w * 2 - 1) * tanf * asp
                py = (1 - (y + jy) / h * 2) * tanf
                d0, d1, d2 = Fw[0] + R[0] * px + U[0] * py, Fw[1] + R[1] * px + U[1] * py, Fw[2] + R[2] * px + U[2] * py
                l = math.sqrt(d0 * d0 + d1 * d1 + d2 * d2)
                d0, d1, d2 = d0 / l, d1 / l, d2 / l
                t, i, u, v = _cast(cam[0], cam[1], cam[2], d0, d1, d2, 1e6, False, nlo, nhi, kid, st, ct, A, E1, E2, two)
                tg = (groundy - cam[1]) / d1 if d1 < -1e-6 else 1e9
                V = (-d0, -d1, -d2)
                a1, r1 = ja * math.tau, math.sqrt(jb) * 0.012
                l0, l1, l2 = S[0] + r1 * math.cos(a1), S[1] + r1 * math.sin(a1), S[2] + r1 * math.cos(a1 + 2)
                if i < 0 and tg > 900:
                    c = _heaven(d0, d1, d2, S, L)
                    acc0, acc1, acc2 = acc0 + c[0], acc1 + c[1], acc2 + c[2]
                    continue
                if tg < t:
                    p0, p1, p2 = cam[0] + d0 * tg, groundy, cam[2] + d2 * tg
                    e0, e2 = 0.05 * math.sin(p0 * 0.31 + 1.7 * math.sin(p2 * 0.17)) + 0.03 * math.sin(p2 * 0.9 + p0 * 0.4), 0.05 * math.cos(p2 * 0.27 + 1.3 * math.sin(p0 * 0.21))
                    lod = int(_sat(math.log2(max(tg * pix * 0.36 * 1024 / max(-d1, 0.1), 1.0)) / 5) * 5)
                    q = _tex(TX, 10, OF, p0 * 0.36, p2 * 0.36, lod)
                    e0, e2 = e0 + (q[0] * 2 - 1) * 0.3, e2 - (q[1] * 2 - 1) * 0.3
                    nn = math.sqrt(1 + e0 * e0 + e2 * e2)
                    t2, i2, u2, v2 = _cast(p0, p1 + 0.01, p2, l0, l1, l2, 200.0, True, nlo, nhi, kid, st, ct, A, E1, E2, two)
                    c = _snow((0.85, 0.885, 0.955), (e0 / nn, 1 / nn, e2 / nn), V, S, L, 1.0, 1.0 if i2 < 0 else 0.0)
                    t = tg
                else:
                    f = idx[i]
                    pc = TK[f]
                    ia, ib, ic = TV[f, 0], TV[f, 1], TV[f, 2]
                    k0 = 1 - u - v
                    for a in range(3):
                        n0[a] = NL[ia, a] * k0 + NL[ib, a] * u + NL[ic, a] * v
                        lo[a] = VL[ia, a] * k0 + VL[ib, a] * u + VL[ic, a] * v
                    nn = math.sqrt(n0[0] ** 2 + n0[1] ** 2 + n0[2] ** 2) + 1e-9
                    n0 /= nn
                    vr, vg, vb = (VC[ia, 0] * k0 + VC[ib, 0] * u + VC[ic, 0] * v, VC[ia, 1] * k0 + VC[ib, 1] * u + VC[ic, 1] * v, VC[ia, 2] * k0 + VC[ib, 2] * u + VC[ic, 2] * v)
                    p0, p1, p2 = cam[0] + d0 * t, cam[1] + d1 * t, cam[2] + d2 * t
                    for a in range(3):
                        G[a] = PR[pc, a, 0] * n0[0] + PR[pc, a, 1] * n0[1] + PR[pc, a, 2] * n0[2]
                    g0, g1, g2 = E1[i, 1] * E2[i, 2] - E1[i, 2] * E2[i, 1], E1[i, 2] * E2[i, 0] - E1[i, 0] * E2[i, 2], E1[i, 0] * E2[i, 1] - E1[i, 1] * E2[i, 0]
                    gl = math.sqrt(g0 * g0 + g1 * g1 + g2 * g2) + 1e-12
                    sg = -1.0 if g0 * d0 + g1 * d1 + g2 * d2 > 0 else 1.0
                    b = 0.006 * sg / gl
                    t2, i2, u2, v2 = _cast(p0 + g0 * b, p1 + g1 * b, p2 + g2 * b, l0, l1, l2, 200.0, True, nlo, nhi, kid, st, ct, A, E1, E2, two)
                    sh = 1.0 if i2 < 0 else 0.0
                    kind = PM[pc, 3]
                    if kind > 1.5:                  # tree
                        G *= sg
                        n = (G[0], G[1], G[2])
                        if vb > 0.75:
                            c = _snow((0.88, 0.915, 0.975), n, V, S, L, 0.55 + 0.45 * vg, sh)
                        elif vb > 0.25:
                            q0 = 0.8 + 0.45 * PM[pc, 1]
                            g = ((0.022 + 0.043 * vr) * q0, (0.060 + 0.068 * vr) * q0, (0.052 + 0.026 * vr) * q0)
                            c = _lit(g, n, V, S, L, 0.72, 0.0, vg, sh, 0.45, (0.35, 0.5, 0.12))
                        else:
                            c = _lit((0.125, 0.0865, 0.065), n, V, S, L, 0.9, 0.0, vg, sh, 0.1, (0.0, 0.0, 0.0))
                    elif kind > 0.5:                # snow blanket
                        lod = int(_sat(math.log2(max(t * pix * 0.55 * 1024, 1.0)) / 5) * 5)
                        q = _tex(TX, 10, OF, p0 * 0.55 + p1 * 0.3, p2 * 0.55 + p1 * 0.3, lod)
                        N[0], N[1], N[2] = G[0] + (q[0] * 2 - 1) * 0.22, G[1], G[2] - (q[1] * 2 - 1) * 0.22
                        N /= math.sqrt(N[0] ** 2 + N[1] ** 2 + N[2] ** 2)
                        e = vr * 0.6
                        c = _snow((0.88 - 0.08 * e, 0.915 - 0.055 * e, 0.975 - 0.005 * e), (N[0], N[1], N[2]), V, S, L, 1 - vr * 0.3, sh)
                    else:
                        m, lg = int(PM[pc, 0]), int(PM[pc, 2])
                        a0, a1_, a2 = abs(n0[0]), abs(n0[1]), abs(n0[2])
                        fx = 0 if a0 > a1_ and a0 > a2 else (1 if a1_ > a2 else 2)
                        wood = m == 2 or m == 3 or m == 9 or m == 7 or m == 10
                        if wood and fx != lg:
                            ui, vi = lg, 3 - fx - lg
                        else:
                            ui, vi = 2 if fx == 0 else 0, 2 if fx == 1 else 1
                        sc = SF[m, 0]
                        fc = max(abs(d0 * G[0] + d1 * G[1] + d2 * G[2]), 0.3)
                        lod = int(_sat(math.log2(max(t * pix * sc * 1024 / fc, 1.0)) / 5) * 5)
                        q = _tex(TX, LA[m], OF, lo[ui] * sc, lo[vi] * sc, lod)
                        nl[0], nl[1], nl[2] = n0[0], n0[1], n0[2]
                        nl[ui] += (q[0] * 2 - 1) * SF[m, 1]
                        nl[vi] -= (q[1] * 2 - 1) * SF[m, 1]
                        nn = math.sqrt(nl[0] ** 2 + nl[1] ** 2 + nl[2] ** 2) + 1e-9
                        for a in range(3):
                            N[a] = (PR[pc, a, 0] * nl[0] + PR[pc, a, 1] * nl[1] + PR[pc, a, 2] * nl[2]) / nn
                        n = (N[0], N[1], N[2])
                        s1 = PM[pc, 1]
                        s2, s3 = s1 * 17.3 % 1.0, s1 * 41.7 % 1.0
                        z = _sat((q[4] - 0.5) * 1.1 + s2 * 0.75)
                        ao = vg * (1 + (q[2] - 1) * 0.75)
                        wr = vr * vr * 0.55 * (0.4 + q[3])
                        for a in range(3):
                            k = (BA[m, a] + (AL[m, a] - BA[m, a]) * z) * (0.42 + q[3] * 1.16) * (0.84 + 0.34 * s1)
                            k *= 1 + ((1.05 if a == 0 else 0.98 if a == 1 else 0.92) - 1) * s3
                            if wood and fx == lg:
                                k *= 0.62
                            al[a] = (k + (k * 0.55 + 0.025) * wr) * (0.62 + 0.38 * ao)
                        rough, metal = SF[m, 2] * (0.72 + q[5] * 0.42), SF[m, 3]
                        e0 = e1 = e2 = 0.0
                        tag = int(PM[pc, 6])
                        if m == 7 and vb > 0.75:
                            k = 1.7 + 1.6 * (0.55 + 0.45 * math.sin(p0 * 3 + p2 * 3) * math.sin(p1 * 3 + 1))
                            al[0], al[1], al[2] = 0.12, 0.067, 0.024
                            e0, e1, e2 = k * PM[pc, 5], 0.56 * k * PM[pc, 5], 0.20 * k * PM[pc, 5]
                            rough = 0.18
                        elif m == 7 and vb > 0.25:
                            al[:] = 0.09
                            rough, metal = 0.5, 0.8
                        elif (m == 9 or m == 2 or m == 3) and vb > 0.75:
                            k = 0.6 + q[3] * 0.8
                            al[0], al[1], al[2] = 0.10 * k, 0.095 * k, 0.11 * k
                            rough, metal = 0.5, 0.75
                        elif m == 10 and vb > 0.75:
                            al[0], al[1], al[2] = 0.22, 0.15, 0.08
                        if m == 12 and tag == 0 and vb < 0.25 and PM[pc, 7] > 0.5:
                            k = 0.6 + q[3] * 0.9
                            al[0], al[1], al[2] = 0.05 * k, 0.05 * k, 0.065 * k
                        if m == 10 and PM[pc, 8] < 0.3:
                            k = 0.7 + q[3] * 0.5
                            al[0], al[1], al[2] = 0.92 * k, 0.30 * k, 0.05 * k
                        ac = (al[0], al[1], al[2])
                        if m == 11:
                            c = _snow(ac, n, V, S, L, ao, sh)
                        else:
                            c = _lit(ac, n, V, S, L, rough, metal, ao, sh, 0.06, (0.0, 0.0, 0.0))
                            if PM[pc, 4] > 0.001:
                                k = _ss(0.2, 0.7, _ss(0.45, 0.8, G[1] + (q[3] - 0.5) * 0.7))
                                if k > 0.01:
                                    q0 = _snow((0.88, 0.91, 0.97), (G[0], G[1], G[2]), V, S, L, 1.0, sh)
                                    c = (c[0] + (q0[0] - c[0]) * k, c[1] + (q0[1] - c[1]) * k, c[2] + (q0[2] - c[2]) * k)
                        c = (c[0] + e0, c[1] + e1, c[2] + e2)
                c = _fog(c, (d0, d1, d2), t, cam[1], S, L, dens)
                acc0, acc1, acc2 = acc0 + c[0], acc1 + c[1], acc2 + c[2]
            out[y, x, 0], out[y, x, 1], out[y, x, 2] = acc0 / spp, acc1 / spp, acc2 / spp
    return out


class View:
    def __init__(self):
        self.kit = load_glb(os.path.join(ROOT, "public", "models", "kit.glb"))
        self.trees = load_glb(os.path.join(ROOT, "public", "models", "trees.glb"))
        self.all = json.load(open(os.path.join(SHOTS, "_blocks.json")))
        self.W, self.VL, self.NL, self.C, self.T, self.K, self.R, self.M, self.o = [], [], [], [], [], [], [], [], 0

    def add(self, world, local, normal, colour, T, R, props):
        self.W.append(world)
        self.VL.append(local)
        self.NL.append(normal)
        self.C.append(np.asarray(colour)[:, :3])
        self.T.append(np.asarray(T) + self.o)
        self.K.append(np.full(len(T), len(self.R)))
        self.R.append(R)
        self.M.append(props)
        self.o += len(world)

    def tree(self, name, pos, yaw=0.0, hue=0.5, scale=1.0):
        V, T, N, C = self.trees[name]
        c, s = math.cos(yaw), math.sin(yaw)
        R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        self.add((V * scale) @ R.T + pos, V, N, C, T, R, [0, hue, 0, 2, 0, 0, 0, 0, 1])

    def rock(self, name, pos, s, yaw=0.0, seed=0.4):
        V, T, N, C = self.trees[name]
        self.block(dict(m=0, s=99, p=pos, q=[0, math.sin(yaw / 2), 0, math.cos(yaw / 2)], h=[s, s * 0.72, s * 0.85], taper=0, seed=seed, tag=0), 0, (V, T, N, C))

    def block(self, b, cap, mesh=None):
        name = mesh_name(b)
        V, T, N, C = mesh or self.kit[name]
        h, R = np.array(b["h"], float), rotation(b["q"])
        l, n = stretch(V, N, h, b["taper"], mesh is None and name.startswith(SLICED))
        sd = b["seed"]
        lg = 0 if h[0] >= h[1] and h[0] >= h[2] else (1 if h[1] >= h[2] else 2)
        self.add(l @ R.T + np.array(b["p"], float), l + np.array([sd * 7.3, sd * 3.1, sd * 11.7]), n, C, T, R,
                 [b["m"], sd, lg, 0, cap, 0.55, b["tag"], 1.0 if h[1] > max(h[0], h[2]) * 0.55 else 0.0, max(h[0], h[2])])

    def building(self, name, pos=(0, 0, 0), yaw=0.0, snow=1.0, keep=None):
        q = [0, math.sin(yaw / 2), 0, math.cos(yaw / 2)]
        Q = rotation(q)
        B = []
        for b in self.all[name]:
            b = dict(b)
            x, y, z, w = b["q"]
            a, c = q[1], q[3]
            b["p"] = list(Q @ np.array(b["p"]) + np.array(pos, float))
            b["q"] = [c * x + a * z, c * y + a * w, c * z - a * x, c * w - a * y]
            if keep is None or keep(b):
                B.append(b)
        rots = [rotation(b["q"]) for b in B]
        # which tops lie open to the sky, as in src/world/layout.js
        boxV = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float)
        boxT = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
        VV = np.concatenate([(boxV * b["h"]) @ R.T + b["p"] for b, R in zip(B, rots)])
        bv = Bvh(VV, np.concatenate([boxT + 8 * i for i in range(len(B))]))
        caps = []
        for b, R in zip(B, rots):
            s, h, wish = b["s"], b["h"], b["cap"]
            cap = 0.0
            if wish != 0 and b["m"] not in (7, 9, 12, 14) and R[1, 1] >= (0.42 if s == 4 else 0.96):
                n = 0
                for u in (-0.55, 0.55):
                    for v in (-0.55, 0.55):
                        p = R @ np.array([h[0] * u, 0, h[2] * v]) + b["p"] + np.array([0, h[1] / R[1, 1] + 0.03, 0])
                        t = _cast(p[0], p[1], p[2], 1e-7, 1.0, 1e-7, 5.0, False, *bv.a)
                        n += t[1] < 0 or (s == 4 and t[0] < 0.3)
                if n >= 3:
                    base = 0.23 if s == 4 else 0.1 if s in (1, 2) else 0.16 if s in (7, 9) else 0.2
                    cap = base * 0.95 * (min(1, wish + 0.1) if wish > 0 else 1) * min(1, 0.45 + min(h[0], h[2]) * 1.4) * snow
            caps.append(cap)
        P, H = np.array([b["p"] for b in B]), np.array([b["h"] for b in B])
        RR, cp = np.array(rots), np.array(caps)
        for i, (b, R, cap) in enumerate(zip(B, rots, caps)):
            self.block(b, cap)
            if cap <= 0:
                continue
            op = 15
            for k, (a, c) in enumerate(((1, 0), (-1, 0), (0, 1), (0, -1))):
                e = R @ np.array([a * (H[i, 0] + 0.1), H[i, 1], c * (H[i, 2] + 0.1)]) + P[i]
                l = np.einsum("nji,nj->ni", RR, e - P)
                m = (np.abs(l[:, 0]) < H[:, 0] + 0.05) & (np.abs(l[:, 2]) < H[:, 2] + 0.05) & (np.abs(l[:, 1] - H[:, 1]) < 0.16) & (cp > 0)
                m[i] = False
                if m.any():
                    op &= ~(1 << k)
            W, T, N, C = blanket(b, R, cap, op)
            self.add(W, W, N, C, T, np.eye(3), [11, 0.5, 0, 1, 0, 0, 0, 0, 1])

    def shoot(self, path, eye, look, size=(1200, 760), fov=46, spp=4, ground=0.0, tiles=None):
        t0 = time.time()
        W, VL, NL, C, T, K = (np.concatenate(q) for q in (self.W, self.VL, self.NL, self.C, self.T, self.K))
        PR, PM = np.array(self.R), np.array(self.M, float)
        b = Bvh(W, T, np.where(PM[K, 3] > 0.5, 1, 1).astype(np.uint8))
        TX, OF = mips(tiles or os.path.join(ROOT, "public", "tex"))
        L = np.array([GOLD[k] for k in ("sun", "zen", "bounce", "glow", "fog", "fogsun", "A", "B", "C", "W")])
        eye, look = np.asarray(eye, float), np.asarray(look, float)
        F = (look - eye) / np.linalg.norm(look - eye)
        R = np.cross(F, [0, 1, 0])
        R /= np.linalg.norm(R)
        rnd = np.random.default_rng(1).uniform(0, 1, (4096, 2))
        im = _shoot(eye, R, np.cross(R, F), F, size[0], size[1], math.tan(math.radians(fov) / 2), spp, SUN, L, 0.0017, float(ground), T.astype(np.int64), VL.astype(float), NL.astype(float), C.astype(float), K.astype(np.int64),
                    PR, PM, TX, OF, BASE, ALT, SURF, LAYER, b.idx, *b.a, rnd)
        im = film(im.astype(float) * GOLD["exp"])
        Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=92)
        print("%s  %d pieces, %d triangles, %.0f s" % (path, len(PM), len(T), time.time() - t0))
        sys.stdout.flush()


def cottage(v):
    v.building("cottage", yaw=math.pi)
    v.building("woodpile", (6.4, 0, -3.2), yaw=0.5)
    v.building("snowman", (3.4, 0, -6.2), yaw=2.7)
    v.tree("pine_b_0", (-8.5, 0, 4.5), 1.0)
    v.tree("pine_a_0", (9.5, 0, 5.0), 2.0, 0.2)
    v.tree("birch_0", (-7.2, 0, -3.0), 0.7)
    return (5.0, 1.75, -11.5), (0.2, 2.75, 0), 48


def wall(v):
    """The foot of the watch tower from a few steps away: stones of all sizes, joints, chips."""
    v.building("tower", yaw=2.4)
    v.rock("rock_a", (3.1, 0.35, -5.0), 0.75, 0.8)
    return (2.6, 1.65, -8.2), (-0.4, 2.3, -1.5), 46


def roof(v):
    """The same cottage swept clear, for the tiles and the timber frame."""
    v.building("cottage", yaw=math.pi, snow=0.0)
    return (-1.2, 3.4, -9.2), (-2.2, 4.0, 0), 40


def snowman(v):
    v.building("snowman", (0, 0, 0), yaw=2.6)
    v.building("cart", (2.4, 0, 1.6), yaw=0.6)
    v.building("well", (-3.2, 0, 2.2), yaw=0.4)
    v.rock("rock_b", (1.5, 0.2, -1.2), 0.42, 2.0)
    v.tree("pine_a_0", (0.8, 0, 6.0), 2.0)
    return (0.7, 1.5, -4.4), (0.1, 1.0, 0.4), 46


def barn(v):
    v.building("barn", yaw=math.pi)
    v.tree("pine_c_0", (10.5, 0, 2.0), 1.0)
    return (6.5, 1.8, -13.5), (0, 2.8, 0), 46


VIEWS = {f.__name__: f for f in (cottage, wall, roof, snowman, barn)}

if __name__ == "__main__":
    draft = "draft" in sys.argv
    for n in [a for a in sys.argv[1:] if a in VIEWS] or list(VIEWS):
        v = View()
        eye, look, fov = VIEWS[n](v)
        v.shoot(os.path.join(SHOTS, "w_%s.jpg" % n), eye, look, fov=fov)
