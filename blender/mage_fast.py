"""Compiled helpers (numba, system Python): fur fields, surface nets, mesh thinning, texture raster, occlusion rays."""
import math
import numpy as np
from numba import njit, prange


# ---------------------------------------------------------------- fur

@njit(cache=True, fastmath=True)
def _tuft_d(px, py, pz, P, W, N, rw, rn):
    """Distance to one lock; also returns the place along it (0..1) and the offset across it (-1..1)."""
    best, bt, bx, by = 1e9, 0.0, 0.0, 0.0
    K = P.shape[0]
    for i in range(K - 1):
        ax, ay, az = P[i, 0], P[i, 1], P[i, 2]
        dx, dy, dz = P[i + 1, 0] - ax, P[i + 1, 1] - ay, P[i + 1, 2] - az
        l2 = dx * dx + dy * dy + dz * dz + 1e-14
        t = ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / l2
        t = 0.0 if t < 0 else (1.0 if t > 1 else t)
        qx, qy, qz = px - ax - dx * t, py - ay - dy * t, pz - az - dz * t
        wx, wy, wz = W[i, 0] + W[i + 1, 0], W[i, 1] + W[i + 1, 1], W[i, 2] + W[i + 1, 2]
        nx, ny, nz = N[i, 0] + N[i + 1, 0], N[i, 1] + N[i + 1, 1], N[i, 2] + N[i + 1, 2]
        lw = math.sqrt(wx * wx + wy * wy + wz * wz) + 1e-14
        ln = math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-14
        ll = math.sqrt(l2)
        a = rw[i] + (rw[i + 1] - rw[i]) * t
        b = rn[i] + (rn[i + 1] - rn[i]) * t
        x = (qx * wx + qy * wy + qz * wz) / lw
        y = (qx * nx + qy * ny + qz * nz) / ln
        z = (qx * dx + qy * dy + qz * dz) / ll
        k0 = math.sqrt((x / a) ** 2 + (y / b) ** 2 + (z / b) ** 2)
        k1 = math.sqrt((x / (a * a)) ** 2 + (y / (b * b)) ** 2 + (z / (b * b)) ** 2)
        d = k0 * (k0 - 1) / max(k1, 1e-9)
        if d < best:
            best, bt, bx, by = d, (i + t) / (K - 1), x / a, y / b
    return best, bt, bx, by


@njit(cache=True, parallel=True, fastmath=True)
def add_tufts(D, lo, h, P, W, N, rw, rn, k, pad):
    """Smooth union of all locks into the grid D."""
    n = P.shape[0]
    a = np.empty((n, 3), np.int64)
    b = np.empty((n, 3), np.int64)
    for i in range(n):
        r = rw[i].max() + pad
        for c in range(3):
            a[i, c] = max(0, int(math.floor((P[i, :, c].min() - r - lo[c]) / h)))
            b[i, c] = min(D.shape[c], int(math.ceil((P[i, :, c].max() + r - lo[c]) / h)) + 1)
    for x in prange(D.shape[0]):
        px = lo[0] + h * x
        for i in range(n):
            if x < a[i, 0] or x >= b[i, 0]:
                continue
            for y in range(a[i, 1], b[i, 1]):
                py = lo[1] + h * y
                for z in range(a[i, 2], b[i, 2]):
                    d = _tuft_d(px, py, lo[2] + h * z, P[i], W[i], N[i], rw[i], rn[i])[0]
                    o = D[x, y, z]
                    e = k - abs(o - d)
                    D[x, y, z] = min(o, d) - (e * e / (4 * k) if e > 0 else 0.0)


@njit(cache=True, parallel=True, fastmath=True)
def add_cones(D, lo, h, A, B, ra, rb, k, pad):
    """Smooth union of a string of capsules; the string itself is a hard union, so it stays even."""
    n = A.shape[0]
    for x in prange(D.shape[0]):
        px = lo[0] + h * x
        for y in range(D.shape[1]):
            py = lo[1] + h * y
            for z in range(D.shape[2]):
                pz = lo[2] + h * z
                best = 1e9
                for i in range(n):
                    dx, dy, dz = B[i, 0] - A[i, 0], B[i, 1] - A[i, 1], B[i, 2] - A[i, 2]
                    ex, ey, ez = px - A[i, 0], py - A[i, 1], pz - A[i, 2]
                    r = max(ra[i], rb[i])
                    if ex * ex + ey * ey + ez * ez > (r + pad + math.sqrt(dx * dx + dy * dy + dz * dz)) ** 2:
                        continue
                    t = (ex * dx + ey * dy + ez * dz) / (dx * dx + dy * dy + dz * dz + 1e-14)
                    t = 0.0 if t < 0 else (1.0 if t > 1 else t)
                    d = math.sqrt((ex - dx * t) ** 2 + (ey - dy * t) ** 2 + (ez - dz * t) ** 2) - (ra[i] + (rb[i] - ra[i]) * t)
                    if d < best:
                        best = d
                if best < pad:
                    o = D[x, y, z]
                    e = k - abs(o - best)
                    D[x, y, z] = min(o, best) - (e * e / (4 * k) if e > 0 else 0.0)


@njit(cache=True, parallel=True, fastmath=True)
def nearest_tuft(X, P, W, N, rw, rn):
    """For each point: index of the lock it lies on, place along, across, above, second best distance."""
    m = X.shape[0]
    o = np.empty((m, 5), np.float32)
    n = P.shape[0]
    c = np.empty((n, 3))
    r = np.empty(n)
    for i in range(n):
        for k in range(3):
            c[i, k] = P[i, :, k].mean()
        q = 0.0
        for j in range(P.shape[1]):
            q = max(q, math.sqrt((P[i, j, 0] - c[i, 0]) ** 2 + (P[i, j, 1] - c[i, 1]) ** 2 + (P[i, j, 2] - c[i, 2]) ** 2))
        r[i] = q + rw[i].max() + 0.02
    for a in prange(m):
        b1, b2, bi, bt, bx, by = 1e9, 1e9, 0, 0.0, 0.0, 0.0
        for i in range(n):
            if (X[a, 0] - c[i, 0]) ** 2 + (X[a, 1] - c[i, 1]) ** 2 + (X[a, 2] - c[i, 2]) ** 2 > r[i] ** 2:
                continue
            d, t, x, y = _tuft_d(X[a, 0], X[a, 1], X[a, 2], P[i], W[i], N[i], rw[i], rn[i])
            if d < b1:
                b2 = b1
                b1, bi, bt, bx, by = d, i, t, x, y
            elif d < b2:
                b2 = d
        o[a, 0], o[a, 1], o[a, 2], o[a, 3], o[a, 4] = bi, bt, bx, by, b2 - b1
    return o


# ---------------------------------------------------------------- meshing

@njit(cache=True)
def surface_nets(D):
    """Quads of the zero surface of D (index space). Outside is positive; faces look outwards."""
    nx, ny, nz = D.shape
    idx = -np.ones((nx, ny, nz), np.int32)
    n = 0
    for i in range(nx - 1):
        for j in range(ny - 1):
            for k in range(nz - 1):
                s = 0
                for a in range(2):
                    for b in range(2):
                        for c in range(2):
                            s += D[i + a, j + b, k + c] < 0
                if 0 < s < 8:
                    idx[i, j, k] = n
                    n += 1
    V = np.empty((n, 3), np.float64)
    for i in range(nx - 1):
        for j in range(ny - 1):
            for k in range(nz - 1):
                q = idx[i, j, k]
                if q < 0:
                    continue
                sx = sy = sz = 0.0
                m = 0
                for a in range(2):
                    for b in range(2):
                        u, v = D[i, j + a, k + b], D[i + 1, j + a, k + b]
                        if (u < 0) != (v < 0):
                            sx += u / (u - v)
                            sy += a
                            sz += b
                            m += 1
                        u, v = D[i + a, j, k + b], D[i + a, j + 1, k + b]
                        if (u < 0) != (v < 0):
                            sx += a
                            sy += u / (u - v)
                            sz += b
                            m += 1
                        u, v = D[i + a, j + b, k], D[i + a, j + b, k + 1]
                        if (u < 0) != (v < 0):
                            sx += a
                            sy += b
                            sz += u / (u - v)
                            m += 1
                V[q, 0], V[q, 1], V[q, 2] = i + sx / m, j + sy / m, k + sz / m
    f = 0
    F = np.empty((3 * n + 8, 4), np.int32)
    for i in range(1, nx - 1):
        for j in range(1, ny - 1):
            for k in range(1, nz - 1):
                a = D[i, j, k] < 0
                if a != (D[i + 1, j, k] < 0):
                    q = (idx[i, j - 1, k - 1], idx[i, j, k - 1], idx[i, j, k], idx[i, j - 1, k])
                    F[f, 0], F[f, 1], F[f, 2], F[f, 3] = q if a else (q[3], q[2], q[1], q[0])
                    f += 1
                if a != (D[i, j + 1, k] < 0):
                    q = (idx[i - 1, j, k - 1], idx[i - 1, j, k], idx[i, j, k], idx[i, j, k - 1])
                    F[f, 0], F[f, 1], F[f, 2], F[f, 3] = q if a else (q[3], q[2], q[1], q[0])
                    f += 1
                if a != (D[i, j, k + 1] < 0):
                    q = (idx[i - 1, j - 1, k], idx[i, j - 1, k], idx[i, j, k], idx[i - 1, j, k])
                    F[f, 0], F[f, 1], F[f, 2], F[f, 3] = q if a else (q[3], q[2], q[1], q[0])
                    f += 1
    return V, F[:f]


# ---------------------------------------------------------------- thinning (quadric edge collapse)

@njit(cache=True, fastmath=True)
def _cost(Q, V, a, b, out):
    q0 = Q[a, 0] + Q[b, 0]
    q1 = Q[a, 1] + Q[b, 1]
    q2 = Q[a, 2] + Q[b, 2]
    q3 = Q[a, 3] + Q[b, 3]
    q4 = Q[a, 4] + Q[b, 4]
    q5 = Q[a, 5] + Q[b, 5]
    q6 = Q[a, 6] + Q[b, 6]
    q7 = Q[a, 7] + Q[b, 7]
    q8 = Q[a, 8] + Q[b, 8]
    q9 = Q[a, 9] + Q[b, 9]
    c00 = q4 * q7 - q5 * q5
    c01 = q2 * q5 - q1 * q7
    c02 = q1 * q5 - q2 * q4
    det = q0 * c00 + q1 * c01 + q2 * c02
    mx, my, mz = (V[a, 0] + V[b, 0]) / 2, (V[a, 1] + V[b, 1]) / 2, (V[a, 2] + V[b, 2]) / 2
    ex, ey, ez = V[a, 0] - V[b, 0], V[a, 1] - V[b, 1], V[a, 2] - V[b, 2]
    l2 = ex * ex + ey * ey + ez * ez
    x, y, z = mx, my, mz
    tr = q0 + q4 + q7
    if det > 1e-5 * tr * tr * tr:
        c11 = q0 * q7 - q2 * q2
        c12 = q1 * q2 - q0 * q5
        c22 = q0 * q4 - q1 * q1
        x = -(c00 * q3 + c01 * q6 + c02 * q8) / det
        y = -(c01 * q3 + c11 * q6 + c12 * q8) / det
        z = -(c02 * q3 + c12 * q6 + c22 * q8) / det
        if (x - mx) ** 2 + (y - my) ** 2 + (z - mz) ** 2 > 2.2 * l2:
            x, y, z = mx, my, mz
    out[0], out[1], out[2] = x, y, z
    e = (q0 * x * x + 2 * q1 * x * y + 2 * q2 * x * z + 2 * q3 * x + q4 * y * y + 2 * q5 * y * z + 2 * q6 * y + q7 * z * z + 2 * q8 * z + q9)
    return max(e, 0.0), l2


@njit(cache=True)
def _push(hc, ha, hb, hs, n, c, a, b, s):
    i = n
    while i > 0:
        p = (i - 1) >> 1
        if hc[p] <= c:
            break
        hc[i], ha[i], hb[i], hs[i] = hc[p], ha[p], hb[p], hs[p]
        i = p
    hc[i], ha[i], hb[i], hs[i] = c, a, b, s
    return n + 1


@njit(cache=True)
def _pop(hc, ha, hb, hs, n):
    c, a, b, s = hc[0], ha[0], hb[0], hs[0]
    n -= 1
    C, A, B, S = hc[n], ha[n], hb[n], hs[n]
    i = 0
    while True:
        l = 2 * i + 1
        if l >= n:
            break
        if l + 1 < n and hc[l + 1] < hc[l]:
            l += 1
        if hc[l] >= C:
            break
        hc[i], ha[i], hb[i], hs[i] = hc[l], ha[l], hb[l], hs[l]
        i = l
    hc[i], ha[i], hb[i], hs[i] = C, A, B, S
    return c, a, b, s, n


@njit(cache=True)
def thin(V, T, target, even):
    """Collapse edges until about `target` triangles are left. `even` > 0 favours well shaped triangles."""
    V = V.copy()
    T = T.copy()
    nv, nt = len(V), len(T)
    Q = np.zeros((nv, 10))
    head = -np.ones(nv, np.int64)
    tail = -np.ones(nv, np.int64)
    nxt = -np.ones(3 * nt, np.int64)
    dead = np.zeros(nt, np.bool_)
    gone = np.zeros(nv, np.bool_)
    stamp = np.zeros(nv, np.int64)
    fn = np.empty(3)
    for t in range(nt):
        a, b, c = T[t]
        ux, uy, uz = V[b, 0] - V[a, 0], V[b, 1] - V[a, 1], V[b, 2] - V[a, 2]
        wx, wy, wz = V[c, 0] - V[a, 0], V[c, 1] - V[a, 1], V[c, 2] - V[a, 2]
        nx, ny, nz = uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx
        l = math.sqrt(nx * nx + ny * ny + nz * nz)
        if l < 1e-16:
            l = 1e-16
        nx, ny, nz = nx / l, ny / l, nz / l
        d = -(nx * V[a, 0] + ny * V[a, 1] + nz * V[a, 2])
        w = l * 0.5
        for k in range(3):
            v = T[t, k]
            Q[v, 0] += w * nx * nx
            Q[v, 1] += w * nx * ny
            Q[v, 2] += w * nx * nz
            Q[v, 3] += w * nx * d
            Q[v, 4] += w * ny * ny
            Q[v, 5] += w * ny * nz
            Q[v, 6] += w * ny * d
            Q[v, 7] += w * nz * nz
            Q[v, 8] += w * nz * d
            Q[v, 9] += w * d * d
            q = 3 * t + k
            if head[v] < 0:
                head[v] = q
            else:
                nxt[tail[v]] = q
            tail[v] = q
    mark = np.zeros(nv, np.int64)
    tick = 1
    cap = 64 * nv + 1024
    hc = np.empty(cap)
    ha = np.empty(cap, np.int64)
    hb = np.empty(cap, np.int64)
    hs = np.empty(cap, np.int64)
    n = 0
    pos = np.empty(3)
    # open borders get walls that hold them in place
    for t in range(nt):
        for k in range(3):
            a, b = T[t, k], T[t, (k + 1) % 3]
            cnt = 0
            q = head[a]
            while q >= 0:
                f = q // 3
                if T[f, 0] == b or T[f, 1] == b or T[f, 2] == b:
                    cnt += 1
                q = nxt[q]
            if cnt == 1:
                c = T[t, (k + 2) % 3]
                ux, uy, uz = V[b, 0] - V[a, 0], V[b, 1] - V[a, 1], V[b, 2] - V[a, 2]
                wx, wy, wz = V[c, 0] - V[a, 0], V[c, 1] - V[a, 1], V[c, 2] - V[a, 2]
                nx, ny, nz = uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx
                mx, my, mz = ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux
                l = math.sqrt(mx * mx + my * my + mz * mz) + 1e-18
                mx, my, mz = mx / l, my / l, mz / l
                d = -(mx * V[a, 0] + my * V[a, 1] + mz * V[a, 2])
                w = 3.0 * (ux * ux + uy * uy + uz * uz)
                for v in (a, b):
                    Q[v, 0] += w * mx * mx
                    Q[v, 1] += w * mx * my
                    Q[v, 2] += w * mx * mz
                    Q[v, 3] += w * mx * d
                    Q[v, 4] += w * my * my
                    Q[v, 5] += w * my * mz
                    Q[v, 6] += w * my * d
                    Q[v, 7] += w * mz * mz
                    Q[v, 8] += w * mz * d
                    Q[v, 9] += w * d * d
    for t in range(nt):
        for k in range(3):
            a, b = T[t, k], T[t, (k + 1) % 3]
            if a < b or True:
                if a > b:
                    # only push once per edge when the twin exists
                    twin = False
                    q = head[a]
                    while q >= 0:
                        f = q // 3
                        if f != t and (T[f, 0] == b or T[f, 1] == b or T[f, 2] == b):
                            twin = True
                            break
                        q = nxt[q]
                    if twin:
                        continue
                e, l2 = _cost(Q, V, a, b, pos)
                n = _push(hc, ha, hb, hs, n, e + even * l2 * l2, a, b, 0)
    left = nt
    while left > target and n > 0:
        c, a, b, s, n = _pop(hc, ha, hb, hs, n)
        if gone[a] or gone[b] or stamp[a] + stamp[b] != s:
            continue
        # common neighbours
        tick += 1
        q = head[a]
        while q >= 0:
            f = q // 3
            if not dead[f]:
                for k in range(3):
                    mark[T[f, k]] = tick
            q = nxt[q]
        mark[a] = mark[b] = 0
        common = 0
        shared = 0
        tick2 = tick
        q = head[b]
        seen = tick + 1
        tick += 1
        while q >= 0:
            f = q // 3
            if not dead[f]:
                if T[f, 0] == a or T[f, 1] == a or T[f, 2] == a:
                    shared += 1
                for k in range(3):
                    v = T[f, k]
                    if mark[v] == tick2:
                        mark[v] = seen
                        common += 1
            q = nxt[q]
        if common != shared or shared == 0:
            continue
        _cost(Q, V, a, b, pos)
        ok = True
        for v in (a, b):
            q = head[v]
            while q >= 0 and ok:
                f = q // 3
                if not dead[f]:
                    x, y, z = T[f]
                    ha_ = (x == a or y == a or z == a)
                    hb_ = (x == b or y == b or z == b)
                    if not (ha_ and hb_):
                        k = q % 3
                        p1, p2 = T[f, (k + 1) % 3], T[f, (k + 2) % 3]
                        e1x, e1y, e1z = V[p1, 0] - pos[0], V[p1, 1] - pos[1], V[p1, 2] - pos[2]
                        e2x, e2y, e2z = V[p2, 0] - pos[0], V[p2, 1] - pos[1], V[p2, 2] - pos[2]
                        nx, ny, nz = e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x
                        o1x, o1y, o1z = V[p1, 0] - V[v, 0], V[p1, 1] - V[v, 1], V[p1, 2] - V[v, 2]
                        o2x, o2y, o2z = V[p2, 0] - V[v, 0], V[p2, 1] - V[v, 1], V[p2, 2] - V[v, 2]
                        mx, my, mz = o1y * o2z - o1z * o2y, o1z * o2x - o1x * o2z, o1x * o2y - o1y * o2x
                        ln = math.sqrt(nx * nx + ny * ny + nz * nz)
                        lm = math.sqrt(mx * mx + my * my + mz * mz)
                        if nx * mx + ny * my + nz * mz < 0.25 * ln * lm:
                            ok = False
                        l1 = e1x * e1x + e1y * e1y + e1z * e1z
                        l2 = e2x * e2x + e2y * e2y + e2z * e2z
                        if ln < 0.04 * max(l1, l2):
                            ok = False
                q = nxt[q]
        if not ok:
            continue
        # collapse b into a
        V[a, 0], V[a, 1], V[a, 2] = pos[0], pos[1], pos[2]
        for k in range(10):
            Q[a, k] += Q[b, k]
        q = head[b]
        while q >= 0:
            f = q // 3
            if not dead[f]:
                if T[f, 0] == a or T[f, 1] == a or T[f, 2] == a:
                    dead[f] = True
                    left -= 1
                else:
                    T[f, q % 3] = a
            q = nxt[q]
        nxt[tail[a]] = head[b]
        tail[a] = tail[b]
        gone[b] = True
        stamp[a] += 1
        tick += 1
        q = head[a]
        while q >= 0:
            f = q // 3
            if not dead[f]:
                for k in range(3):
                    v = T[f, k]
                    if v != a and mark[v] != tick:
                        mark[v] = tick
                        if n < cap - 2:
                            e, l2 = _cost(Q, V, a, v, pos)
                            n = _push(hc, ha, hb, hs, n, e + even * l2 * l2, a, v, stamp[a] + stamp[v])
            q = nxt[q]
    mp = -np.ones(nv, np.int64)
    m = 0
    out = np.empty((left, 3), np.int64)
    r = 0
    for t in range(nt):
        if not dead[t]:
            for k in range(3):
                v = T[t, k]
                if mp[v] < 0:
                    mp[v] = m
                    m += 1
                out[r, k] = mp[v]
            r += 1
    Vo = np.empty((m, 3))
    for v in range(nv):
        if mp[v] >= 0:
            Vo[mp[v]] = V[v]
    return Vo, out[:r]


def decimate(P, F, target, even=0.0):
    F = np.asarray(F)
    T = np.vstack([F[:, [0, 1, 2]], F[:, [0, 2, 3]]]) if F.shape[1] == 4 else F
    s = 1.0 / max(np.ptp(P, 0).max(), 1e-9)
    c = P.mean(0)
    v, t = thin((np.asarray(P, np.float64) - c) * s, T.astype(np.int64), int(target), even)
    return v / s + c, t


# ---------------------------------------------------------------- texture raster

@njit(cache=True)
def raster(ST, T, A, size, prio, pad):
    """Interpolate vertex attributes A over the triangles in texture space.
    ST in pixels (x right, y up). Returns attributes, triangle index (-1 = empty). Higher prio wins."""
    m = A.shape[1]
    out = np.zeros((size[1], size[0], m), np.float32)
    tri = -np.ones((size[1], size[0]), np.int32)
    best = np.full((size[1], size[0]), -1e9, np.float32)
    for t in range(len(T)):
        a, b, c = T[t]
        x0, y0, x1, y1, x2, y2 = ST[a, 0], ST[a, 1], ST[b, 0], ST[b, 1], ST[c, 0], ST[c, 1]
        det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(det) < 1e-9:
            continue
        i0 = max(0, int(math.floor(min(x0, x1, x2) - pad)))
        i1 = min(size[0] - 1, int(math.ceil(max(x0, x1, x2) + pad)))
        j0 = max(0, int(math.floor(min(y0, y1, y2) - pad)))
        j1 = min(size[1] - 1, int(math.ceil(max(y0, y1, y2) + pad)))
        e0 = math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2) / abs(det) * pad
        e1 = math.sqrt((x2 - x0) ** 2 + (y2 - y0) ** 2) / abs(det) * pad
        e2 = math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2) / abs(det) * pad
        for j in range(j0, j1 + 1):
            py = j + 0.5
            for i in range(i0, i1 + 1):
                px = i + 0.5
                l1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / det
                l2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / det
                l0 = 1 - l1 - l2
                if l0 < -e0 or l1 < -e1 or l2 < -e2:
                    continue
                inside = min(l0 / max(e0, 1e-9), l1 / max(e1, 1e-9), l2 / max(e2, 1e-9), 0.0)
                s = inside * 1000 + prio[t]
                if tri[j, i] >= 0 and s <= best[j, i]:
                    continue
                best[j, i] = s
                tri[j, i] = t
                for k in range(m):
                    out[j, i, k] = l0 * A[a, k] + l1 * A[b, k] + l2 * A[c, k]
    return out, tri


# ---------------------------------------------------------------- rays

@njit(cache=True)
def _build(lo, hi, cen):
    """Median split tree over boxes. Leaves hold up to 4 triangles."""
    n = len(cen)
    order = np.arange(n)
    nlo = np.empty((2 * n + 1, 3))
    nhi = np.empty((2 * n + 1, 3))
    left = -np.ones(2 * n + 1, np.int64)
    first = np.zeros(2 * n + 1, np.int64)
    count = np.zeros(2 * n + 1, np.int64)
    st = np.empty((128, 3), np.int64)
    sp = 1
    st[0] = np.array([0, 0, n])
    used = 1
    while sp > 0:
        sp -= 1
        nd, a, b = st[sp]
        for k in range(3):
            nlo[nd, k] = 1e18
            nhi[nd, k] = -1e18
        cl = np.full(3, 1e18)
        ch = np.full(3, -1e18)
        for i in range(a, b):
            q = order[i]
            for k in range(3):
                nlo[nd, k] = min(nlo[nd, k], lo[q, k])
                nhi[nd, k] = max(nhi[nd, k], hi[q, k])
                cl[k] = min(cl[k], cen[q, k])
                ch[k] = max(ch[k], cen[q, k])
        if b - a <= 4:
            first[nd], count[nd] = a, b - a
            continue
        ax = 0
        for k in range(1, 3):
            if ch[k] - cl[k] > ch[ax] - cl[ax]:
                ax = k
        sub = order[a:b].copy()
        o = np.argsort(cen[sub, ax])
        order[a:b] = sub[o]
        m = (a + b) // 2
        left[nd] = used
        st[sp] = np.array([used, a, m])
        st[sp + 1] = np.array([used + 1, m, b])
        sp += 2
        used += 2
    return nlo[:used], nhi[:used], left[:used], first[:used], count[:used], order


@njit(cache=True, fastmath=True)
def _hit(o, d, tmax, V0, E1, E2, nlo, nhi, left, first, count, order, skip, grp, mask):
    st = np.empty(64, np.int64)
    sp = 1
    st[0] = 0
    ix, iy, iz = 1 / (d[0] if abs(d[0]) > 1e-12 else 1e-12), 1 / (d[1] if abs(d[1]) > 1e-12 else 1e-12), 1 / (d[2] if abs(d[2]) > 1e-12 else 1e-12)
    best = tmax
    while sp > 0:
        sp -= 1
        nd = st[sp]
        a, b = (nlo[nd, 0] - o[0]) * ix, (nhi[nd, 0] - o[0]) * ix
        t0, t1 = min(a, b), max(a, b)
        a, b = (nlo[nd, 1] - o[1]) * iy, (nhi[nd, 1] - o[1]) * iy
        t0, t1 = max(t0, min(a, b)), min(t1, max(a, b))
        a, b = (nlo[nd, 2] - o[2]) * iz, (nhi[nd, 2] - o[2]) * iz
        t0, t1 = max(t0, min(a, b)), min(t1, max(a, b))
        if t1 < max(t0, 0) or t0 > best:
            continue
        if left[nd] >= 0:
            st[sp] = left[nd]
            st[sp + 1] = left[nd] + 1
            sp += 2
            continue
        for i in range(first[nd], first[nd] + count[nd]):
            q = order[i]
            if q == skip or not mask[grp[q]]:
                continue
            px = d[1] * E2[q, 2] - d[2] * E2[q, 1]
            py = d[2] * E2[q, 0] - d[0] * E2[q, 2]
            pz = d[0] * E2[q, 1] - d[1] * E2[q, 0]
            det = E1[q, 0] * px + E1[q, 1] * py + E1[q, 2] * pz
            if abs(det) < 1e-14:
                continue
            inv = 1 / det
            sx, sy, sz = o[0] - V0[q, 0], o[1] - V0[q, 1], o[2] - V0[q, 2]
            u = (sx * px + sy * py + sz * pz) * inv
            if u < 0 or u > 1:
                continue
            qx = sy * E1[q, 2] - sz * E1[q, 1]
            qy = sz * E1[q, 0] - sx * E1[q, 2]
            qz = sx * E1[q, 1] - sy * E1[q, 0]
            v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv
            if v < 0 or u + v > 1:
                continue
            t = (E2[q, 0] * qx + E2[q, 1] * qy + E2[q, 2] * qz) * inv
            if 1e-5 < t < best:
                best = t
    return best


@njit(cache=True, parallel=True, fastmath=True)
def occlusion(X, N, tri, V0, E1, E2, tree, grp, masks, mask_of, rays, reach, seed):
    """Openness of each point, 0..1, with a soft distance falloff, and openness towards the sky."""
    nlo, nhi, left, first, count, order = tree
    n = len(X)
    out = np.empty((n, 2), np.float32)
    ga = math.pi * (3 - math.sqrt(5))
    for i in prange(n):
        nx, ny, nz = N[i]
        if abs(nz) < 0.9:
            tx, ty, tz = -ny, nx, 0.0
        else:
            tx, ty, tz = 0.0, -nz, ny
        l = math.sqrt(tx * tx + ty * ty + tz * tz)
        tx, ty, tz = tx / l, ty / l, tz / l
        bx, by, bz = ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx
        rot = ((i * 0.61803398875 + seed) % 1.0) * math.tau
        o = np.array([X[i, 0] + nx * 8e-4, X[i, 1] + ny * 8e-4, X[i, 2] + nz * 8e-4])
        d = np.empty(3)
        s = 0.0
        k = 0.0
        kw = 1e-6
        mask = masks[mask_of[i]]
        for r in range(rays):
            u = (r + 0.5) / rays
            a = r * ga + rot
            q = math.sqrt(u)
            z = math.sqrt(1 - u)
            c, e = q * math.cos(a), q * math.sin(a)
            d[0], d[1], d[2] = tx * c + bx * e + nx * z, ty * c + by * e + ny * z, tz * c + bz * e + nz * z
            t = _hit(o, d, reach, V0, E1, E2, nlo, nhi, left, first, count, order, tri[i], grp, mask)
            v = 1.0 if t >= reach else (t / reach) ** 0.6 * 0.85
            s += v
            w = max(d[2] + 0.25, 0.0)
            k += v * w
            kw += w
        out[i, 0] = s / rays
        out[i, 1] = k / rays * 2.0
    return out


def rays_setup(P, T, grp):
    V0, E1, E2 = P[T[:, 0]], P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]
    q = P[T]
    lo, hi = q.min(1), q.max(1)
    return V0, E1, E2, _build(lo, hi, (lo + hi) / 2), np.asarray(grp, np.int64)
