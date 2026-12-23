"""Compiled helpers for painting on texels: noise by place, cracks, runs that follow gravity, a brush filter. Kept apart
because every change to this file means compiling again."""
import math

import numba as nb
import numpy as np

_r = np.random.default_rng(4)
PERM = np.concatenate([_r.permutation(256)] * 2).astype(np.int32)
_g = _r.normal(size=(256, 3))
GRAD = (_g / np.linalg.norm(_g, axis=1, keepdims=True)).astype(np.float32)


@nb.njit(cache=True, fastmath=True)
def _n(x, y, z, seed):
    i, j, k = math.floor(x), math.floor(y), math.floor(z)
    fx, fy, fz = x - i, y - j, z - k
    i, j, k = int(i) & 255, int(j) & 255, (int(k) + seed * 37) & 255
    u, v, w = fx * fx * fx * (fx * (fx * 6 - 15) + 10), fy * fy * fy * (fy * (fy * 6 - 15) + 10), fz * fz * fz * (fz * (fz * 6 - 15) + 10)
    s = 0.0
    for a in range(2):
        wa = u if a else 1 - u
        pa = PERM[(i + a) & 255]
        for b in range(2):
            wb = v if b else 1 - v
            pb = PERM[(pa + ((j + b) & 255)) & 511]
            for c in range(2):
                wc = w if c else 1 - w
                h = PERM[(pb + ((k + c) & 255)) & 511]
                s += wa * wb * wc * (GRAD[h, 0] * (fx - a) + GRAD[h, 1] * (fy - b) + GRAD[h, 2] * (fz - c))
    return s * 1.6


@nb.njit(parallel=True, cache=True, fastmath=True)
def fbm(P, sx, sy, sz, seed, octaves, gain):
    """Layered noise, about -1..1. sx, sy, sz: features per metre along each axis."""
    n = len(P)
    out = np.empty(n, np.float32)
    for i in nb.prange(n):
        a, s, t, f = 1.0, 0.0, 0.0, 1.0
        for o in range(octaves):
            s += a * _n(P[i, 0] * sx * f + 13.7 * o + 100, P[i, 1] * sy * f + 7.1 * o + 100, P[i, 2] * sz * f + 3.3 * o + 100, seed)
            t += a
            a *= gain
            f *= 2.03
        out[i] = s / t
    return out


@nb.njit(cache=True, fastmath=True)
def _h(i, j, k, c):
    h = (i * 73856093) ^ (j * 19349663) ^ (k * 83492791) ^ (c * 2654435761)
    h = (h ^ (h >> 13)) * 1274126177
    return ((h ^ (h >> 16)) & 0xFFFFFF) / 16777216.0


@nb.njit(parallel=True, cache=True, fastmath=True)
def cells(P, f, jitter, seed):
    """Broken-plate pattern: distance to the nearest crack (in metres) and a random number per piece."""
    n = len(P)
    edge, who = np.empty(n, np.float32), np.empty(n, np.float32)
    for q in nb.prange(n):
        x, y, z = P[q, 0] * f, P[q, 1] * f, P[q, 2] * f
        i0, j0, k0 = int(math.floor(x)), int(math.floor(y)), int(math.floor(z))
        best, bx, by, bz, bi, bj, bk = 1e9, 0.0, 0.0, 0.0, 0, 0, 0
        for i in range(i0 - 1, i0 + 2):
            for j in range(j0 - 1, j0 + 2):
                for k in range(k0 - 1, k0 + 2):
                    dx = i + 0.5 + (_h(i, j, k, seed) - 0.5) * jitter - x
                    dy = j + 0.5 + (_h(i, j, k, seed + 1) - 0.5) * jitter - y
                    dz = k + 0.5 + (_h(i, j, k, seed + 2) - 0.5) * jitter - z
                    d = dx * dx + dy * dy + dz * dz
                    if d < best:
                        best, bx, by, bz, bi, bj, bk = d, dx, dy, dz, i, j, k
        e = 1e9
        for i in range(bi - 2, bi + 3):
            for j in range(bj - 2, bj + 3):
                for k in range(bk - 2, bk + 3):
                    if i == bi and j == bj and k == bk:
                        continue
                    dx = i + 0.5 + (_h(i, j, k, seed) - 0.5) * jitter - x
                    dy = j + 0.5 + (_h(i, j, k, seed + 1) - 0.5) * jitter - y
                    dz = k + 0.5 + (_h(i, j, k, seed + 2) - 0.5) * jitter - z
                    ex, ey, ez = dx - bx, dy - by, dz - bz
                    l = math.sqrt(ex * ex + ey * ey + ez * ez)
                    if l > 1e-9:
                        d = ((dx + bx) * ex + (dy + by) * ey + (dz + bz) * ez) * 0.5 / l
                        if d < e:
                            e = d
        edge[q], who[q] = max(e, 0.0) / f, _h(bi, bj, bk, seed + 7)
    return edge, who


@nb.njit(parallel=True, cache=True)
def runs(px, size, lut, z, src, reach):
    """What has run down from above: for every texel climb the slope in the texture and take the strongest source met,
    fading with distance. reach: how many texels a run may be long, per texel of the target."""
    n = len(px)
    out = np.zeros(n, np.float32)
    for i in nb.prange(n):
        x, y = float(px[i] % size) + 0.5, float(px[i] // size) + 0.5
        L = reach[i]
        cur = i
        best = 0.0
        s = 0
        while s < L:
            xi, yi = int(px[cur] % size), int(px[cur] // size)
            a = lut[yi, xi + 1] if xi + 1 < size else -1
            b = lut[yi, xi - 1] if xi > 0 else -1
            c = lut[yi + 1, xi] if yi + 1 < size else -1
            d = lut[yi - 1, xi] if yi > 0 else -1
            gx = (z[a] if a >= 0 else z[cur]) - (z[b] if b >= 0 else z[cur])
            gy = (z[c] if c >= 0 else z[cur]) - (z[d] if d >= 0 else z[cur])
            l = math.sqrt(gx * gx + gy * gy)
            if l < 1e-7:
                break
            x += gx / l
            y += gy / l
            xi, yi = int(x), int(y)
            if xi < 0 or yi < 0 or xi >= size or yi >= size:
                break
            cur = lut[yi, xi]
            if cur < 0:
                break
            s += 1
            v = src[cur] * (1 - s / L)
            if v > best:
                best = v
        out[i] = best
    return out


@nb.njit(parallel=True, cache=True, fastmath=True)
def slopes(px, size, lut, h):
    """Rise of a height per texel to the right and up."""
    n = len(px)
    out = np.zeros((n, 2), np.float32)
    for i in nb.prange(n):
        x, y = px[i] % size, px[i] // size
        a = lut[y, x + 1] if x + 1 < size else -1
        b = lut[y, x - 1] if x > 0 else -1
        c = lut[y + 1, x] if y + 1 < size else -1
        d = lut[y - 1, x] if y > 0 else -1
        ha, hb = h[a] if a >= 0 else h[i], h[b] if b >= 0 else h[i]
        hc, hd = h[c] if c >= 0 else h[i], h[d] if d >= 0 else h[i]
        out[i, 0] = (ha - hb) / max(1, (a >= 0) + (b >= 0))
        out[i, 1] = (hc - hd) / max(1, (c >= 0) + (d >= 0))
    return out


@nb.njit(parallel=True, cache=True, fastmath=True)
def brush(I, M, r, sharp):
    """Kuwahara filter with eight soft sectors: small noise melts into strokes, edges stay. I (h, w, 3), M mask."""
    h, w = M.shape
    out = np.empty_like(I)
    for y in nb.prange(h):
        m = np.empty((8, 3))
        s = np.empty(8)
        c = np.empty(8)
        for x in range(w):
            if not M[y, x]:
                out[y, x] = I[y, x]
                continue
            m[:], s[:], c[:] = 0.0, 0.0, 0.0
            for dy in range(-r, r + 1):
                yy = y + dy
                if yy < 0 or yy >= h:
                    continue
                for dx in range(-r, r + 1):
                    d2 = dx * dx + dy * dy
                    if d2 > r * r + 0.5:
                        continue
                    xx = x + dx
                    if xx < 0 or xx >= w or not M[yy, xx]:
                        continue
                    g = math.exp(-d2 / (0.6 * r * r))
                    a, b, cc = I[yy, xx, 0], I[yy, xx, 1], I[yy, xx, 2]
                    l = 0.3 * a + 0.6 * b + 0.1 * cc
                    if d2 == 0:
                        lo, hi = 0, 8
                    else:
                        k = int((math.atan2(dy, dx) + math.pi) / (math.pi / 4)) % 8
                        lo, hi = k, k + 1
                    for k in range(lo, hi):
                        m[k, 0] += a * g
                        m[k, 1] += b * g
                        m[k, 2] += cc * g
                        s[k] += l * l * g
                        c[k] += g
            t0 = t1 = t2 = tw = 0.0
            for k in range(8):
                if c[k] > 0:
                    a, b, cc = m[k, 0] / c[k], m[k, 1] / c[k], m[k, 2] / c[k]
                    l = 0.3 * a + 0.6 * b + 0.1 * cc
                    v = max(0.0, s[k] / c[k] - l * l)
                    q = 1.0 / (1.0 + (v * 65025.0) ** (0.5 * sharp))
                    t0 += a * q
                    t1 += b * q
                    t2 += cc * q
                    tw += q
            out[y, x, 0], out[y, x, 1], out[y, x, 2] = t0 / tw, t1 / tw, t2 / tw
    return out
