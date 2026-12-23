"""Compiled noise for the painter: smooth value noise in space, cell noise in the plane, nearest points."""
import math
import numpy as np
from numba import njit, prange


@njit(cache=True)
def _h(i, j, k, s):
    h = (i * 73856093) ^ (j * 19349663) ^ (k * 83492791) ^ (s * 2654435761)
    h = (h ^ ((h >> 13) & 0x7ffffffff)) * 1274126177
    h = h ^ ((h >> 16) & 0xffffffffff)
    return (h & 0xffffff) / 16777215.0


@njit(cache=True, fastmath=True)
def _v3(x, y, z, s):
    i, j, k = int(math.floor(x)), int(math.floor(y)), int(math.floor(z))
    f, g, h = x - i, y - j, z - k
    f = f * f * f * (f * (f * 6 - 15) + 10)
    g = g * g * g * (g * (g * 6 - 15) + 10)
    h = h * h * h * (h * (h * 6 - 15) + 10)
    r = 0.0
    for a in range(2):
        wa = f if a else 1 - f
        for b in range(2):
            wb = wa * (g if b else 1 - g)
            r += wb * ((1 - h) * _h(i + a, j + b, k, s) + h * _h(i + a, j + b, k + 1, s))
    return r * 2 - 1


@njit(cache=True, parallel=True, fastmath=True)
def _fbm(P, fx, fy, fz, octaves, seed, gain):
    n = len(P)
    o = np.empty(n, np.float32)
    for q in prange(n):
        a, t, w, m = 1.0, 0.0, 0.0, 1.0
        for k in range(octaves):
            t += a * _v3(P[q, 0] * fx * m + 17.3 * k + 0.37, P[q, 1] * fy * m - 9.1 * k + 0.61, P[q, 2] * fz * m + 5.7 * k + 0.13, seed + k * 101)
            w += a
            a *= gain
            m *= 2.07
        o[q] = t / w * 1.35
    return o


def noise(P, f, octaves=3, seed=0, gain=0.5):
    """Smooth noise about -1..1 at places P (n, 3) or (n, 2). f: waves per metre, one number or one per axis."""
    P = np.asarray(P, np.float32)
    if P.shape[1] == 2:
        P = np.concatenate([P, np.zeros((len(P), 1), np.float32)], 1)
    f = np.broadcast_to(np.asarray(f, float), (3,))
    return _fbm(np.ascontiguousarray(P), float(f[0]), float(f[1]), float(f[2]), octaves, seed, gain)


@njit(cache=True, parallel=True, fastmath=True)
def cells(U, jitter, seed):
    """Cell noise in units of cells: distance to the nearest and the second point, offset to the nearest, its random number."""
    n = len(U)
    o = np.empty((n, 5), np.float32)
    for q in prange(n):
        x, y = U[q, 0], U[q, 1]
        i, j = int(math.floor(x)), int(math.floor(y))
        b1, b2, bx, by, br = 1e9, 1e9, 0.0, 0.0, 0.0
        for a in range(-1, 2):
            for b in range(-1, 2):
                cx = i + a + 0.5 + jitter * (_h(i + a, j + b, 1, seed) - 0.5)
                cy = j + b + 0.5 + jitter * (_h(i + a, j + b, 2, seed) - 0.5)
                d = (x - cx) ** 2 + (y - cy) ** 2
                if d < b1:
                    b2, b1, bx, by, br = b1, d, x - cx, y - cy, _h(i + a, j + b, 3, seed)
                elif d < b2:
                    b2 = d
        o[q, 0], o[q, 1], o[q, 2], o[q, 3], o[q, 4] = math.sqrt(b1), math.sqrt(b2), bx, by, br
    return o


@njit(cache=True)
def pick(i, j, k, seed):
    """Random number 0..1 for whole numbers (arrays)."""
    o = np.empty(len(i), np.float32)
    for q in range(len(i)):
        o[q] = _h(i[q], j[q], k, seed)
    return o
