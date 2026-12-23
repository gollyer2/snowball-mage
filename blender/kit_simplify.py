# Edge collapse by quadric error for hard-edged shapes: thin triangles that are already there do not
# stop it, only new or thinner ones are refused.
import math

import numpy as np
from numba import njit


@njit(cache=True)
def _qcost(q, x, y, z):
    return (q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y
            + q[7] * z * z + 2 * q[8] * z + q[9])


@njit(cache=True)
def _best(P, Q, a, b, reg):
    q = Q[a] + Q[b]
    ax, ay, az = P[a, 0], P[a, 1], P[a, 2]
    bx, by, bz = P[b, 0], P[b, 1], P[b, 2]
    mx, my, mz = (ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5
    l2 = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2
    bc, x, y, z = _qcost(q, mx, my, mz), mx, my, mz
    for (u, v, w) in ((ax, ay, az), (bx, by, bz)):
        c = _qcost(q, u, v, w)
        if c < bc:
            bc, x, y, z = c, u, v, w
    det = q[0] * (q[4] * q[7] - q[5] * q[5]) - q[1] * (q[1] * q[7] - q[5] * q[2]) + q[2] * (q[1] * q[5] - q[4] * q[2])
    s = (q[0] + q[4] + q[7]) / 3
    if abs(det) > 1e-4 * s * s * s and s > 0:
        u = -(q[3] * (q[4] * q[7] - q[5] * q[5]) - q[1] * (q[6] * q[7] - q[5] * q[8]) + q[2] * (q[6] * q[5] - q[4] * q[8])) / det
        v = -(q[0] * (q[6] * q[7] - q[8] * q[5]) - q[3] * (q[1] * q[7] - q[5] * q[2]) + q[2] * (q[1] * q[8] - q[6] * q[2])) / det
        w = -(q[0] * (q[4] * q[8] - q[5] * q[6]) - q[1] * (q[1] * q[8] - q[6] * q[2]) + q[3] * (q[1] * q[5] - q[4] * q[2])) / det
        if (u - mx) ** 2 + (v - my) ** 2 + (w - mz) ** 2 < l2 * 2.0:
            c = _qcost(q, u, v, w)
            if c < bc:
                bc, x, y, z = c, u, v, w
    return max(bc, 0.0) + reg * l2, x, y, z


@njit(cache=True)
def _push(hc, hi, n, c, a, b, sa, sb):
    i = n
    while i > 0:
        p = (i - 1) >> 1
        if hc[p] <= c:
            break
        hc[i] = hc[p]
        hi[i] = hi[p]
        i = p
    hc[i] = c
    hi[i, 0], hi[i, 1], hi[i, 2], hi[i, 3] = a, b, sa, sb
    return n + 1


@njit(cache=True)
def _pop(hc, hi, n):
    n -= 1
    c = hc[n]
    a, b, sa, sb = hi[n, 0], hi[n, 1], hi[n, 2], hi[n, 3]
    i = 0
    while True:
        k = 2 * i + 1
        if k >= n:
            break
        if k + 1 < n and hc[k + 1] < hc[k]:
            k += 1
        if hc[k] >= c:
            break
        hc[i] = hc[k]
        hi[i] = hi[k]
        i = k
    hc[i] = c
    hi[i, 0], hi[i, 1], hi[i, 2], hi[i, 3] = a, b, sa, sb
    return n


@njit(cache=True)
def _simplify(P, T, W, B, target, bw, reg, flip):
    n, m = len(P), len(T)
    P, T = P.copy(), T.copy()
    Q = np.zeros((n, 10))
    alive = np.ones(m, np.bool_)
    head, tail = np.full(n, -1, np.int64), np.full(n, -1, np.int64)
    nxt = np.full(3 * m, -1, np.int64)
    for t in range(m):
        for k in range(3):
            v, c = T[t, k], 3 * t + k
            if head[v] < 0:
                head[v] = c
            else:
                nxt[tail[v]] = c
            tail[v] = c
    pl = np.zeros(4)
    qq = np.zeros(10)
    for t in range(m):
        a, b, c = P[T[t, 0]], P[T[t, 1]], P[T[t, 2]]
        nn = np.cross(b - a, c - a)
        L = math.sqrt(nn[0] ** 2 + nn[1] ** 2 + nn[2] ** 2)
        if L < 1e-14:
            continue
        nn = nn / L
        d = -(nn[0] * a[0] + nn[1] * a[1] + nn[2] * a[2])
        qq[0], qq[1], qq[2], qq[3], qq[4] = nn[0] * nn[0], nn[0] * nn[1], nn[0] * nn[2], nn[0] * d, nn[1] * nn[1]
        qq[5], qq[6], qq[7], qq[8], qq[9] = nn[1] * nn[2], nn[1] * d, nn[2] * nn[2], nn[2] * d, d * d
        for k in range(3):
            Q[T[t, k]] += qq * (L * 0.5 * W[T[t, k]])
    for i in range(len(B)):
        t, k = B[i, 0], B[i, 1]
        ia, ib = T[t, k], T[t, (k + 1) % 3]
        a, b = P[ia], P[ib]
        nn = np.cross(P[T[t, 1]] - P[T[t, 0]], P[T[t, 2]] - P[T[t, 0]])
        e = b - a
        nn = np.cross(e, nn)
        L = math.sqrt(nn[0] ** 2 + nn[1] ** 2 + nn[2] ** 2)
        if L < 1e-14:
            continue
        nn = nn / L
        d = -(nn[0] * a[0] + nn[1] * a[1] + nn[2] * a[2])
        w = bw * (e[0] ** 2 + e[1] ** 2 + e[2] ** 2)
        qq[0], qq[1], qq[2], qq[3], qq[4] = nn[0] * nn[0], nn[0] * nn[1], nn[0] * nn[2], nn[0] * d, nn[1] * nn[1]
        qq[5], qq[6], qq[7], qq[8], qq[9] = nn[1] * nn[2], nn[1] * d, nn[2] * nn[2], nn[2] * d, d * d
        Q[ia] += qq * w
        Q[ib] += qq * w
    ver = np.zeros(n, np.int64)
    cap = 3 * m + 14 * n + 64
    hc, hi = np.empty(cap), np.empty((cap, 4), np.int64)
    hn = 0
    mark = np.zeros(n, np.int64)
    stamp = 0
    for a in range(n):
        stamp += 1
        c = head[a]
        while c >= 0:
            t = c // 3
            for k in range(3):
                b = T[t, k]
                if b > a and mark[b] != stamp:
                    mark[b] = stamp
                    co, x, y, z = _best(P, Q, a, b, reg)
                    hn = _push(hc, hi, hn, co, a, b, 0, 0)
            c = nxt[c]
    left = m
    while left > target and hn > 0:
        a, b, sa, sb = hi[0, 0], hi[0, 1], hi[0, 2], hi[0, 3]
        hn = _pop(hc, hi, hn)
        if ver[a] != sa or ver[b] != sb:
            continue
        co, x, y, z = _best(P, Q, a, b, reg)
        # neighbours in common must be exactly those across the shared faces
        stamp += 1
        c = head[a]
        shared = 0
        while c >= 0:
            t = c // 3
            if alive[t]:
                hb = False
                for k in range(3):
                    mark[T[t, k]] = stamp
                    hb |= T[t, k] == b
                shared += hb
            c = nxt[c]
        if shared == 0:
            continue
        common = 0
        c = head[b]
        s2 = stamp + 1
        while c >= 0:
            t = c // 3
            if alive[t]:
                for k in range(3):
                    v = T[t, k]
                    if v != a and v != b and mark[v] == stamp:
                        mark[v] = s2
                        common += 1
            c = nxt[c]
        stamp = s2
        if common > shared:
            continue
        ok = True
        for who, oth in ((a, b), (b, a)):
            c = head[who]
            while c >= 0 and ok:
                t = c // 3
                if alive[t]:
                    i0, i1, i2 = T[t, 0], T[t, 1], T[t, 2]
                    if i0 != oth and i1 != oth and i2 != oth:
                        k = c % 3
                        p1, p2 = P[T[t, (k + 1) % 3]], P[T[t, (k + 2) % 3]]
                        ex, ey, ez = p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]
                        o = P[who]
                        ux, uy, uz = o[0] - p1[0], o[1] - p1[1], o[2] - p1[2]
                        vx, vy, vz = x - p1[0], y - p1[1], z - p1[2]
                        nx, ny, nz = ey * uz - ez * uy, ez * ux - ex * uz, ex * uy - ey * ux
                        mx, my, mz = ey * vz - ez * vy, ez * vx - ex * vz, ex * vy - ey * vx
                        l0, l1 = math.sqrt(nx * nx + ny * ny + nz * nz), math.sqrt(mx * mx + my * my + mz * mz)
                        dd = nx * mx + ny * my + nz * mz
                        el = ex * ex + ey * ey + ez * ez
                        w1 = vx * vx + vy * vy + vz * vz
                        w2 = (vx - ex) ** 2 + (vy - ey) ** 2 + (vz - ez) ** 2
                        big = max(el, max(w1, w2))
                        w1 = ux * ux + uy * uy + uz * uz
                        w2 = (ux - ex) ** 2 + (uy - ey) ** 2 + (uz - ez) ** 2
                        was = max(el, max(w1, w2))
                        if l0 > 1e-12 and (dd < flip * l0 * l1 or (l1 < 0.03 * big and l1 * was < l0 * big)):
                            ok = False
                c = nxt[c]
            if not ok:
                break
        if not ok:
            continue
        P[a, 0], P[a, 1], P[a, 2] = x, y, z
        Q[a] += Q[b]
        c = head[b]
        while c >= 0:
            t = c // 3
            if alive[t]:
                if T[t, 0] == a or T[t, 1] == a or T[t, 2] == a:
                    alive[t] = False
                    left -= 1
                else:
                    T[t, c % 3] = a
            c = nxt[c]
        nxt[tail[a]] = head[b]
        tail[a] = tail[b]
        ver[a] += 1
        ver[b] = -1
        stamp += 1
        c = head[a]
        while c >= 0:
            t = c // 3
            if alive[t]:
                for k in range(3):
                    v = T[t, k]
                    if v != a and mark[v] != stamp:
                        mark[v] = stamp
                        co, x, y, z = _best(P, Q, a, v, reg)
                        if hn < cap - 1:
                            hn = _push(hc, hi, hn, co, a, v, ver[a], ver[v])
            c = nxt[c]
    return P, T[alive]


def simplify(V, T, target, weight=None, border=4.0, reg=1e-5, flip=0.15):
    """Edge collapse by quadric error, cheapest first. border holds open edges in place."""
    V, T = np.asarray(V, np.float64), np.asarray(T, np.int64)
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    key = np.minimum(E[:, 0], E[:, 1]) * len(V) + np.maximum(E[:, 0], E[:, 1])
    _, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
    k = np.nonzero(cnt[inv] == 1)[0]
    B = np.stack([k % len(T), k // len(T)], 1).astype(np.int64) if len(k) else np.zeros((0, 2), np.int64)
    W = np.ones(len(V)) if weight is None else np.asarray(weight, np.float64)
    P, T = _simplify(V, T, W, B, int(target), float(border), float(reg), float(flip))
    u = np.unique(T)
    m = np.full(len(P), -1)
    m[u] = np.arange(len(u))
    return P[u], m[T]
