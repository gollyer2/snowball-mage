# Quick tools in compiled Python: mesh simplification, ray casting, baked occlusion, and a preview that
# lights things with the same formulas the game uses (src/render/glsl.js), so what is judged here is
# what the player gets.
import math

import numpy as np
from numba import njit, prange

TAU = math.pi * 2


# -------------------------------------------------------------------------------- simplification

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
                        if l0 > 1e-12 and (dd < flip * l0 * l1 or l1 < 0.035 * big):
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


# --------------------------------------------------------------------------------------- ray casting

@njit(cache=True)
def _build(lo, hi, cen, leaf):
    n = len(cen)
    idx = np.arange(n)
    N = 2 * n + 1
    nlo, nhi = np.empty((N, 3), np.float32), np.empty((N, 3), np.float32)
    kid, st, ct = np.full(N, -1, np.int64), np.zeros(N, np.int64), np.zeros(N, np.int64)
    stack = [(0, 0, n)]
    used = 1
    while stack:
        q, a, b = stack.pop()
        l0, h0 = lo[idx[a]].copy(), hi[idx[a]].copy()
        cl, ch = cen[idx[a]].copy(), cen[idx[a]].copy()
        for i in range(a + 1, b):
            j = idx[i]
            for k in range(3):
                l0[k] = min(l0[k], lo[j, k])
                h0[k] = max(h0[k], hi[j, k])
                cl[k] = min(cl[k], cen[j, k])
                ch[k] = max(ch[k], cen[j, k])
        nlo[q], nhi[q] = l0, h0
        ext = ch - cl
        ax = int(np.argmax(ext))
        if b - a <= leaf or ext[ax] <= 0:
            st[q], ct[q] = a, b - a
            continue
        s = idx[a:b]
        o = np.argsort(cen[s, ax])
        idx[a:b] = s[o]
        m = (a + b) // 2
        kid[q] = used
        stack.append((used, a, m))
        stack.append((used + 1, m, b))
        used += 2
    return nlo[:used], nhi[:used], kid[:used], st[:used], ct[:used], idx


class Bvh:
    """Triangles ready for rays. two: 1 where both sides count, 0 where the back is see-through."""

    def __init__(self, V, T, two=None):
        V, T = np.asarray(V, np.float64), np.asarray(T, np.int64)
        X = V[T]
        lo, hi = X.min(1), X.max(1)
        nlo, nhi, kid, st, ct, idx = _build(lo, hi, (lo + hi) * 0.5, 4)
        X = X[idx]
        self.idx = idx
        two = np.ones(len(T), np.uint8) if two is None else np.asarray(two, np.uint8)
        self.a = (nlo, nhi, kid, st, ct, X[:, 0].astype(np.float32), (X[:, 1] - X[:, 0]).astype(np.float32), (X[:, 2] - X[:, 0]).astype(np.float32), two[idx])


@njit(cache=True, fastmath=True)
def _cast(o0, o1, o2, d0, d1, d2, tmax, anyhit, nlo, nhi, kid, st, ct, A, E1, E2, two):
    i0 = 1 / d0 if abs(d0) > 1e-9 else 1e9
    i1 = 1 / d1 if abs(d1) > 1e-9 else 1e9
    i2 = 1 / d2 if abs(d2) > 1e-9 else 1e9
    stack = np.empty(64, np.int64)
    sp = 1
    stack[0] = 0
    best, tri, bu, bv = tmax, -1, 0.0, 0.0
    while sp > 0:
        sp -= 1
        q = stack[sp]
        t1, t2 = (nlo[q, 0] - o0) * i0, (nhi[q, 0] - o0) * i0
        tn, tf = min(t1, t2), max(t1, t2)
        t1, t2 = (nlo[q, 1] - o1) * i1, (nhi[q, 1] - o1) * i1
        tn, tf = max(tn, min(t1, t2)), min(tf, max(t1, t2))
        t1, t2 = (nlo[q, 2] - o2) * i2, (nhi[q, 2] - o2) * i2
        tn, tf = max(tn, min(t1, t2)), min(tf, max(t1, t2))
        if tf < max(tn, 0.0) or tn > best:
            continue
        if kid[q] >= 0:
            stack[sp] = kid[q]
            stack[sp + 1] = kid[q] + 1
            sp += 2
            continue
        for i in range(st[q], st[q] + ct[q]):
            e10, e11, e12 = E1[i, 0], E1[i, 1], E1[i, 2]
            e20, e21, e22 = E2[i, 0], E2[i, 1], E2[i, 2]
            p0, p1, p2 = d1 * e22 - d2 * e21, d2 * e20 - d0 * e22, d0 * e21 - d1 * e20
            det = e10 * p0 + e11 * p1 + e12 * p2
            if abs(det) < 1e-14 or (det < 0 and two[i] == 0):
                continue
            iv = 1 / det
            s0, s1, s2 = o0 - A[i, 0], o1 - A[i, 1], o2 - A[i, 2]
            u = (s0 * p0 + s1 * p1 + s2 * p2) * iv
            if u < 0 or u > 1:
                continue
            q0, q1, q2 = s1 * e12 - s2 * e11, s2 * e10 - s0 * e12, s0 * e11 - s1 * e10
            v = (d0 * q0 + d1 * q1 + d2 * q2) * iv
            if v < 0 or u + v > 1:
                continue
            t = (e20 * q0 + e21 * q1 + e22 * q2) * iv
            if t > 1e-5 and t < best:
                best, tri, bu, bv = t, i, u, v
                if anyhit:
                    return best, tri, bu, bv
    return best, tri, bu, bv


@njit(cache=True, parallel=True, fastmath=True)
def _occlude(P, N, D, tmax, eps, both, nlo, nhi, kid, st, ct, A, E1, E2, two):
    out = np.zeros(len(P))
    m = len(D)
    for i in prange(len(P)):
        s = w = 0.0
        for k in range(m):
            d0, d1, d2 = D[k, 0], D[k, 1], D[k, 2]
            c = d0 * N[i, 0] + d1 * N[i, 1] + d2 * N[i, 2]
            if both:
                g = 0.35 + 0.65 * abs(c)
                sg = 1.0 if c >= 0 else -1.0
            else:
                if c <= 0:
                    continue
                g, sg = c, 1.0
            o0, o1, o2 = P[i, 0] + N[i, 0] * eps * sg, P[i, 1] + N[i, 1] * eps * sg, P[i, 2] + N[i, 2] * eps * sg
            t, tri, u, v = _cast(o0, o1, o2, d0, d1, d2, tmax, False, nlo, nhi, kid, st, ct, A, E1, E2, two)
            q = g * (0.55 + 0.45 * d1)                     # more sky above than below
            s += q * (1.0 if tri < 0 else (t / tmax) ** 1.0 * 0.85)
            w += q
        out[i] = s / max(w, 1e-9)
    return out


def sphere_dirs(n):
    i = np.arange(n) + 0.5
    y = 1 - 2 * i / n
    a = i * math.pi * (3 - math.sqrt(5))
    r = np.sqrt(1 - y * y)
    return np.stack([np.cos(a) * r, y, np.sin(a) * r], 1)


def occlusion(P, N, bvh, reach=1.0, rays=128, eps=0.004, both=False):
    """Share of the surroundings each point can see, 0..1; distant blockers count for less."""
    return _occlude(np.asarray(P, float), np.asarray(N, float), sphere_dirs(rays), float(reach), float(eps), bool(both), *bvh.a)


# ------------------------------------------------------------------------------------- the picture

SUN = np.array([-0.761, 0.2588, -0.595])
SUN = SUN / np.linalg.norm(SUN)
GOLD = dict(sun=(3.9, 2.652, 1.404), zen=(0.258, 0.4042, 0.86), bounce=(0.2852, 0.276, 0.368), glow=(0.46, 0.253, 0.1196),
            fog=(0.2838, 0.43, 0.7912), fogsun=(1.75, 1.05, 0.49), A=(0.048, 0.216, 0.736), B=(0.2, 0.64, 1.376), C=(0.961, 1.178, 1.4725), W=(2.0, 1.12, 0.48), exp=0.5)


@njit(cache=True, fastmath=True)
def _sat(x):
    return 0.0 if x < 0 else 1.0 if x > 1 else x


@njit(cache=True, fastmath=True)
def _ss(a, b, x):
    t = _sat((x - a) / (b - a))
    return t * t * (3 - 2 * t)


@njit(cache=True, fastmath=True)
def _sky(n0, n1, n2, S, L):
    k = _ss(0.12, 0.95, n1 * 0.5 + 0.5)
    sl = math.sqrt(S[0] ** 2 + S[2] ** 2)
    a = max((n0 * S[0] + n2 * S[2]) / sl, 0.0)
    g = a * a * (1 - abs(n1) * 0.5)
    return (L[2, 0] + (L[1, 0] - L[2, 0]) * k + L[3, 0] * g, L[2, 1] + (L[1, 1] - L[2, 1]) * k + L[3, 1] * g, L[2, 2] + (L[1, 2] - L[2, 2]) * k + L[3, 2] * g)


@njit(cache=True, fastmath=True)
def _snow(al, n, v, S, L, ao, sh):
    nl = n[0] * S[0] + n[1] * S[1] + n[2] * S[2]
    d = _sat((nl + 0.32) / 1.32)
    d = d * d * 0.35 + d * 0.65
    sk = _sky(n[0], n[1], n[2], S, L)
    bl = L[0, 1] * _sat(0.42 - abs(nl - 0.02)) * 0.55 * (0.35 + 0.65 * sh)
    b0, b1, b2 = S[0] + n[0] * 0.35, S[1] + n[1] * 0.35, S[2] + n[2] * 0.35
    bl2 = math.sqrt(b0 * b0 + b1 * b1 + b2 * b2)
    back = _sat(-(v[0] * b0 + v[1] * b1 + v[2] * b2) / bl2) ** 4 * 0.16 * sh * ao
    nv = _sat(n[0] * v[0] + n[1] * v[1] + n[2] * v[2])
    r = 2 * (n[0] * v[0] + n[1] * v[1] + n[2] * v[2])
    rf = _sky(n[0] * r - v[0], n[1] * r - v[1], n[2] * r - v[2], S, L)
    fr = (1 - nv) ** 5 * 0.22 * ao
    aa = ao + (1 - ao) * 0.12
    return (al[0] * (L[0, 0] * (d * sh + back) + 0.16 * bl + sk[0] * aa) + rf[0] * fr,
            al[1] * (L[0, 1] * (d * sh + back * 0.78) + 0.30 * bl + sk[1] * aa) + rf[1] * fr,
            al[2] * (L[0, 2] * (d * sh + back * 0.62) + 0.62 * bl + sk[2] * aa) + rf[2] * fr)


@njit(cache=True, fastmath=True)
def _lit(al, n, v, S, L, rough, metal, ao, sh, wrap, inner):
    h0, h1, h2 = S[0] + v[0], S[1] + v[1], S[2] + v[2]
    hl = math.sqrt(h0 * h0 + h1 * h1 + h2 * h2) + 1e-9
    h0, h1, h2 = h0 / hl, h1 / hl, h2 / hl
    nl = n[0] * S[0] + n[1] * S[1] + n[2] * S[2]
    d = _sat((nl + wrap) / (1 + wrap))
    nv = _sat(n[0] * v[0] + n[1] * v[1] + n[2] * v[2]) + 1e-3
    nh = _sat(n[0] * h0 + n[1] * h1 + n[2] * h2)
    lh = _sat(S[0] * h0 + S[1] * h1 + S[2] * h2)
    a = max(rough * rough, 0.02)
    k = (rough + 1) ** 2 / 8
    nlc = _sat(nl)
    G = 1 / (nv * (1 - k) + k) / (max(nlc, 1e-3) * (1 - k) + k)
    a2 = a * a
    dd = nh * nh * (a2 - 1) + 1
    D = a2 / (math.pi * dd * dd)
    sk = _sky(n[0], n[1], n[2], S, L)
    r = 2 * (n[0] * v[0] + n[1] * v[1] + n[2] * v[2])
    rr = rough * rough
    q0, q1, q2 = (n[0] * r - v[0]) * (1 - rr) + n[0] * rr, (n[1] * r - v[1]) * (1 - rr) + n[1] * rr, (n[2] * r - v[2]) * (1 - rr) + n[2] * rr
    ql = math.sqrt(q0 * q0 + q1 * q1 + q2 * q2) + 1e-9
    rs = _sky(q0 / ql, q1 / ql, q2 / ql, S, L)
    fl, fe = (1 - lh) ** 5, (1 - _sat(nv)) ** 5
    rim = (1 - _sat(nv)) ** 4 * _sat(-(v[0] * S[0] + v[1] * S[1] + v[2] * S[2]) * 0.5 + 0.5) ** 3 * 0.16 * sh * ao
    o0 = o1 = o2 = 0.0
    for c in range(3):
        F0 = 0.04 + (al[c] - 0.04) * metal
        F = F0 + (1 - F0) * fl
        dif = al[c] * (1 - metal)
        x = (dif / math.pi * (d + inner[c] * _sat(wrap - nl) * 0.5) + F * D * G * 0.25 * nlc) * L[0, c] * sh * math.pi
        x += dif * sk[c] * ao
        Fe = F0 + (max(1 - rough, F0) - F0) * fe
        x += Fe * rs[c] * ao * (1.35 + (1 - 1.35) * rough)
        x += al[c] * L[0, c] * rim
        if c == 0:
            o0 = x
        elif c == 1:
            o1 = x
        else:
            o2 = x
    return o0, o1, o2


@njit(cache=True, fastmath=True)
def _haze(r0, r1, r2, S, L):
    s = max(r0 * S[0] + r1 * S[1] + r2 * S[2], 0.0)
    l = math.sqrt(r0 * r0 + r2 * r2) + 1e-6
    sl = math.sqrt(S[0] ** 2 + S[2] ** 2)
    k = s ** 5 * 0.75 + max((r0 * S[0] + r2 * S[2]) / (l * sl), 0.0) ** 3 * 0.18 * (1 - _sat(r1 * 2))
    return (L[4, 0] + (L[5, 0] - L[4, 0]) * k, L[4, 1] + (L[5, 1] - L[4, 1]) * k, L[4, 2] + (L[5, 2] - L[4, 2]) * k)


@njit(cache=True, fastmath=True)
def _fog(c, r, dist, camy, S, L, dens):
    q = 0.022 * r[1]
    f = dens * math.exp(-0.022 * max(camy + 2, 0)) * ((1 - math.exp(-q * dist)) / q if abs(q) > 1e-4 else dist) + 0.0005 * dist
    hz = _haze(r[0], r[1], r[2], S, L)
    t0, t1, t2 = math.exp(-f * 0.82), math.exp(-f), math.exp(-f * 1.28)
    return c[0] * t0 + hz[0] * (1 - t0), c[1] * t1 + hz[1] * (1 - t1), c[2] * t2 + hz[2] * (1 - t2)


@njit(cache=True, fastmath=True)
def _heaven(r0, r1, r2, S, L):
    h = max(r1, 0.0)
    sd = max(r0 * S[0] + r1 * S[1] + r2 * S[2], 0.0)
    l, sl = math.sqrt(r0 * r0 + r2 * r2) + 1e-6, math.sqrt(S[0] ** 2 + S[2] ** 2)
    az = max((r0 * S[0] + r2 * S[2]) / (l * sl), 0.0)
    k1, k2 = 1 - math.exp(-h * 5.2), 1 - math.exp(-h * 1.75)
    k3 = math.exp(-h * 4.6) * (0.06 + 0.80 * az ** 4)
    g = sd ** 6 * 0.30 + sd ** 40 * 0.55 + sd ** 400 * 1.6
    hz = _haze(r0, 0.04, r2, S, L)
    k4 = math.exp(-h * 26) * 0.92
    o = np.empty(3)
    for c in range(3):
        x = L[8, c] + (L[7, c] - L[8, c]) * k1
        x = x + (L[6, c] - x) * k2
        x = x + (L[9, c] - x) * k3
        x += L[9, c] * g
        o[c] = x + (hz[c] - x) * k4
    return o[0], o[1], o[2]


@njit(cache=True, parallel=True, fastmath=True)
def _render(cam, R, U, Fw, w, h, tanf, spp, S, L, dens, groundy, TV, TN, TC, TK, idx, nlo, nhi, kid, st, ct, A, E1, E2, two, rnd):
    out = np.zeros((h, w, 3), np.float32)
    asp = w / h
    nr = len(rnd)
    for y in prange(h):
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
                # sun, a little soft
                a1 = ja * TAU
                r1 = math.sqrt(jb) * 0.012
                l0, l1, l2 = S[0] + r1 * math.cos(a1), S[1] + r1 * math.sin(a1), S[2] + r1 * math.cos(a1 + 2)
                if i < 0 and tg > 900:
                    c = _heaven(d0, d1, d2, S, L)
                else:
                    if tg < t:
                        p0, p1, p2 = cam[0] + d0 * tg, groundy, cam[2] + d2 * tg
                        e0, e2 = 0.05 * math.sin(p0 * 0.31 + 1.7 * math.sin(p2 * 0.17)) + 0.03 * math.sin(p2 * 0.9 + p0 * 0.4), 0.05 * math.cos(p2 * 0.27 + 1.3 * math.sin(p0 * 0.21))
                        nn = math.sqrt(1 + e0 * e0 + e2 * e2)
                        N = (e0 / nn, 1 / nn, e2 / nn)
                        t2, i2, u2, v2 = _cast(p0, p1 + 0.01, p2, l0, l1, l2, 400.0, True, nlo, nhi, kid, st, ct, A, E1, E2, two)
                        sh = 1.0 if i2 < 0 else 0.0
                        c = _snow((0.85, 0.885, 0.955), N, V, S, L, 1.0, sh)
                        t = tg
                    else:
                        f = idx[i]
                        ia, ib, ic = TV[f, 0], TV[f, 1], TV[f, 2]
                        k0 = 1 - u - v
                        n0 = TN[ia, 0] * k0 + TN[ib, 0] * u + TN[ic, 0] * v
                        n1 = TN[ia, 1] * k0 + TN[ib, 1] * u + TN[ic, 1] * v
                        n2 = TN[ia, 2] * k0 + TN[ib, 2] * u + TN[ic, 2] * v
                        nn = math.sqrt(n0 * n0 + n1 * n1 + n2 * n2) + 1e-9
                        n0, n1, n2 = n0 / nn, n1 / nn, n2 / nn
                        g0, g1, g2 = E1[i, 1] * E2[i, 2] - E1[i, 2] * E2[i, 1], E1[i, 2] * E2[i, 0] - E1[i, 0] * E2[i, 2], E1[i, 0] * E2[i, 1] - E1[i, 1] * E2[i, 0]
                        if g0 * d0 + g1 * d1 + g2 * d2 > 0:
                            n0, n1, n2 = -n0, -n1, -n2
                        N = (n0, n1, n2)
                        cr = TC[ia, 0] * k0 + TC[ib, 0] * u + TC[ic, 0] * v
                        ao = TC[ia, 1] * k0 + TC[ib, 1] * u + TC[ic, 1] * v
                        pt = TC[ia, 2] * k0 + TC[ib, 2] * u + TC[ic, 2] * v
                        p0, p1, p2 = cam[0] + d0 * t, cam[1] + d1 * t, cam[2] + d2 * t
                        b = 0.03 * (0.6 + 1.6 * (1 - _sat(n0 * S[0] + n1 * S[1] + n2 * S[2])))
                        t2, i2, u2, v2 = _cast(p0 + n0 * b, p1 + n1 * b, p2 + n2 * b, l0, l1, l2, 400.0, True, nlo, nhi, kid, st, ct, A, E1, E2, two)
                        sh = 1.0 if i2 < 0 else 0.0
                        kind = TK[f, 0]
                        hue = TK[f, 1]
                        if kind < 0.5:            # tree
                            if pt > 0.75:
                                c = _snow((0.88, 0.915, 0.975), N, V, S, L, 0.55 + 0.45 * ao, sh)
                            elif pt > 0.25:
                                q = 0.8 + 0.45 * hue
                                g = ((0.022 + 0.043 * cr) * q, (0.060 + 0.068 * cr) * q, (0.052 + 0.026 * cr) * q)
                                c = _lit(g, N, V, S, L, 0.72, 0.0, ao, sh, 0.45, (0.35, 0.5, 0.12))
                                z = _sat(d0 * S[0] + d1 * S[1] + d2 * S[2]) ** 4 * 1.5 * sh * ao
                                c = (c[0] + g[0] * L[0, 0] * z, c[1] + g[1] * L[0, 1] * z, c[2] + g[2] * L[0, 2] * z)
                            else:
                                c = _lit((0.125, 0.0865, 0.065), N, V, S, L, 0.9, 0.0, ao, sh, 0.1, (0.0, 0.0, 0.0))
                                if kind > 0.2:     # birch, as it should be: pale where R is high
                                    q = _ss(0.35, 0.8, cr)
                                    g = (0.07 + 0.50 * q, 0.05 + 0.46 * q, 0.045 + 0.41 * q)
                                    c = _lit(g, N, V, S, L, 0.85, 0.0, ao, sh, 0.1, (0.0, 0.0, 0.0))
                        else:                      # stone and the like, without its picture
                            q = 1 + cr * cr * 0.55 * 0.5
                            z = 0.62 + 0.38 * ao
                            g = (0.30 * q * z, 0.285 * q * z, 0.315 * q * z)
                            c = _lit(g, N, V, S, L, 0.86, 0.0, ao, sh, 0.06, (0.0, 0.0, 0.0))
                    c = _fog(c, (d0, d1, d2), t, cam[1], S, L, dens)
                acc0 += c[0]
                acc1 += c[1]
                acc2 += c[2]
            out[y, x, 0], out[y, x, 1], out[y, x, 2] = acc0 / spp, acc1 / spp, acc2 / spp
    return out


def film(c):
    """The game's grade, without bloom."""
    pk = c.max(-1, keepdims=True)
    t = np.clip((pk - 1.4) / 7.6, 0, 1)
    c = c + ((c * [0.3, 0.55, 0.15]).sum(-1, keepdims=True) - c) * (t * t * (3 - 2 * t)) * 0.55
    m, S0, S1 = 0.22, 0.532, 0.532
    q = np.clip(c / m, 0, 1)
    w0 = 1 - q * q * (3 - 2 * q)
    w2 = (c >= S0).astype(float)
    x = m * np.maximum(c, 1e-6) ** 1.3 / m ** 1.3 * w0 + c * (1 - w0 - w2) + (1 - (1 - S1) * np.exp(-(c - S0) / (1 - S0))) * w2
    lw = [0.2126, 0.7152, 0.0722]
    l = (x * lw).sum(-1, keepdims=True)
    x = np.clip(l + (x - l) * 1.10, 0, 1)
    l = (x * lw).sum(-1, keepdims=True)
    k = np.clip(l / 0.35, 0, 1)
    x = x + np.array([-0.004, 0, 0.012]) * (1 - k * k * (3 - 2 * k))
    k = np.clip((l - 0.4) / 0.55, 0, 1)
    x = x * (1 + (np.array([1.025, 1.0, 0.968]) - 1) * (k * k * (3 - 2 * k)))
    x = np.maximum(x, 1e-6)
    return np.where(x < 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def picture(items, path, eye, look, size=(1100, 700), fov=45, spp=4, ground=0.0, sun=None, dens=0.0017, mood=GOLD):
    """items: list of (V, T, N, C, kind, hue) already in the world. kind 0 tree, 0.25 birch, 1 stone."""
    from PIL import Image
    Vs, Ts, Ns, Cs, Ks, two = [], [], [], [], [], []
    o = 0
    for V, T, N, C, kind, hue in items:
        Vs.append(V)
        Ts.append(np.asarray(T) + o)
        Ns.append(N)
        Cs.append(np.asarray(C)[:, :3])
        Ks.append(np.tile([float(kind), float(hue)], (len(T), 1)))
        two.append(np.full(len(T), 1 if kind < 0.5 else 0, np.uint8))
        o += len(V)
    V, T, N, C, K, two = (np.concatenate(q) for q in (Vs, Ts, Ns, Cs, Ks, two))
    b = Bvh(V, T, two)
    S = SUN if sun is None else np.asarray(sun, float) / np.linalg.norm(sun)
    L = np.array([mood[k] for k in ("sun", "zen", "bounce", "glow", "fog", "fogsun", "A", "B", "C", "W")])
    eye, look = np.asarray(eye, float), np.asarray(look, float)
    F = look - eye
    F /= np.linalg.norm(F)
    R = np.cross(F, [0, 1, 0])
    R /= np.linalg.norm(R)
    U = np.cross(R, F)
    rnd = np.random.default_rng(1).uniform(0, 1, (4096, 2))
    im = _render(eye, R, U, F, size[0], size[1], math.tan(math.radians(fov) / 2), spp, S, L, float(dens), float(ground), T.astype(np.int64),
                 N.astype(np.float64), C.astype(np.float64), K, b.idx, *b.a, rnd)
    im = film(im.astype(float) * mood["exp"])
    Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=92)
    return path


def put(mesh, pos=(0, 0, 0), yaw=0.0, scale=1.0, kind=0, hue=0.5):
    V, T, N, C = mesh
    c, s = math.cos(yaw), math.sin(yaw)
    M = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    sc = np.asarray(scale, float) * np.ones(3)
    Nn = np.asarray(N) / sc
    Nn = Nn / np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-9)
    return (np.asarray(V) * sc) @ M.T + np.asarray(pos, float), T, Nn @ M.T, C, kind, hue
