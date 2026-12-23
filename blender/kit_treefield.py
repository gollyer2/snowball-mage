# The snow of the pines as a distance field, compiled (kept apart from kit_trees.py so that editing
# the trees does not mean compiling again).
import math

import numpy as np
from numba import njit, prange

TAU = math.pi * 2
BX, BZ, HH, CA, SA, LL, RISE, DROOP, WW, TT, SIDE, BEND, LOB, PH1, PH2, AMP, U0, SNOWW = range(18)


@njit(cache=True, fastmath=True)
def _hash(i, j, k, s):
    h = (i * 374761393 + j * 668265263 + k * 2147483647 + s * 1274126177) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
    h = ((h ^ (h >> 16)) * 1540483477) & 0xffffffff
    return (h ^ (h >> 15)) / 4294967296.0


@njit(cache=True, fastmath=True)
def vn(x, y, z, s):
    """Smooth value noise, -1..1."""
    i, j, k = math.floor(x), math.floor(y), math.floor(z)
    a, b, c = x - i, y - j, z - k
    a, b, c = a * a * (3 - 2 * a), b * b * (3 - 2 * b), c * c * (3 - 2 * c)
    i, j, k = int(i), int(j), int(k)
    o = 0.0
    for d in range(2):
        for e in range(2):
            for f in range(2):
                o += _hash(i + d, j + e, k + f, s) * (a if d else 1 - a) * (b if e else 1 - b) * (c if f else 1 - c)
    return o * 2 - 1


@njit(cache=True, fastmath=True)
def outline(u):
    """Half width of a bough along its length, 0..1: narrow at the trunk, broad, blunt at the tip."""
    if u < 0:
        u = 0.0
    if u > 1:
        return 0.0
    if u < 0.60:
        return 0.24 + 0.76 * math.sin(u / 0.60 * math.pi * 0.5) ** 1.15
    return math.sqrt(max(1 - ((u - 0.60) / 0.40) ** 2.3, 0.0))


@njit(cache=True, fastmath=True)
def surf(b, u, v):
    """Height of the bough's surface at u along it and v metres to the side."""
    w = b[WW]
    q = v / w
    if q > 1.6:
        q = 1.6
    if q < -1.6:
        q = -1.6
    return b[HH] + b[LL] * (b[RISE] * u - b[DROOP] * u * u) - b[SIDE] * w * q * q


@njit(cache=True, fastmath=True)
def _pillow(b, x, y, z, seed):
    dx, dz = x - b[BX], z - b[BZ]
    L = b[LL]
    al, la = dx * b[CA] + dz * b[SA], -dx * b[SA] + dz * b[CA]
    u = al / L
    if u < -0.25 or u > 1.3 or abs(la) > b[WW] * 1.8 + 0.25 or abs(y - b[HH]) > L * 1.3 + 0.7:
        return 1.0
    uc = min(max(u, b[U0]), 0.995)
    v = la - b[BEND] * L * uc * uc
    o = outline(uc)
    W = b[WW] * b[SNOWW] * o * (1 + b[AMP] * math.sin(TAU * (uc * b[LOB] + (b[PH1] if v > 0 else b[PH2])))) + 1e-4
    n = vn(x * 2.6, y * 2.6, z * 2.6, seed)
    T = b[TT] * o ** 0.7 * (1 + 0.30 * n) + 1e-4
    if u < b[U0] + 0.12:                                   # thins out towards the trunk
        T *= 0.55 + 0.45 * max(u - b[U0], 0.0) / 0.12
    w = y - surf(b, uc, v)
    a = abs(v) / W
    c = 0.30 * T                                           # widest a little above the needles: the rim rolls over
    if w > c:
        f = ((a ** 2.6 + ((w - c) / (T - c)) ** 2.1) ** (1 / 2.3) - 1) * min(W, T)
    else:
        f = ((a ** 2.6 + ((c - w) / (0.46 * T)) ** 2.1) ** (1 / 2.3) - 1) * min(W, 0.5 * T)
        f = max(f, -w - 0.02)
    e = max(u - uc, uc - u) * L
    if e > 0:
        f = f + e if f > 0 else max(f, e)
    return f


@njit(cache=True, parallel=True, fastmath=True)
def _snowfield(P, B, E, seed, k, amp):
    out = np.empty(len(P))
    for i in prange(len(P)):
        x, y, z = P[i, 0], P[i, 1], P[i, 2]
        f = 1.0
        for j in range(len(B)):
            g = _pillow(B[j], x, y, z, seed)
            if g < 1.0:
                h = max(k - abs(f - g), 0.0) / k
                f = min(f, g) - h * h * k * 0.25
        for j in range(len(E)):
            a, b, c = (x - E[j, 0]) / E[j, 3], (y - E[j, 1]) / E[j, 4], (z - E[j, 2]) / E[j, 5]
            r = math.sqrt(a * a + b * b + c * c)
            if r < 3:
                g = (r - 1) * min(E[j, 3], min(E[j, 4], E[j, 5]))
                h = max(k - abs(f - g), 0.0) / k
                f = min(f, g) - h * h * k * 0.25
        out[i] = f + amp * vn(x * 5.0, y * 5.0, z * 5.0, seed + 5)
    return out


@njit(cache=True, parallel=True)
def _lowest(P, B):
    """Height over the nearest bough surface."""
    out = np.full(len(P), 9.0)
    for i in prange(len(P)):
        best = 9.0
        for j in range(len(B)):
            b = B[j]
            dx, dz = P[i, 0] - b[BX], P[i, 2] - b[BZ]
            u = (dx * b[CA] + dz * b[SA]) / b[LL]
            if u < -0.05 or u > 1.02:
                continue
            u = min(max(u, 0.0), 1.0)
            v = -dx * b[SA] + dz * b[CA] - b[BEND] * b[LL] * u * u
            if abs(v) < b[WW] * outline(u) * 1.2 + 0.04:
                w = P[i, 1] - surf(b, u, v)
                if abs(w) < abs(best):
                    best = w
        out[i] = best
    return out
