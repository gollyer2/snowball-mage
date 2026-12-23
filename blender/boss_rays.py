"""Compiled helpers: a tree of boxes with rays, texels of triangles, packing. Kept apart because every change to this
file means compiling again."""
import numba as nb
import numpy as np


# ------------------------------------------------------------------ a tree of boxes over triangles
@nb.njit(cache=True, fastmath=True)
def _tree(lo, hi, leaf):
    n = len(lo)
    idx = np.arange(n).astype(np.int32)
    cen = (lo + hi) * 0.5
    cap = max(4, 2 * n)
    nlo, nhi = np.empty((cap, 3), np.float32), np.empty((cap, 3), np.float32)
    first, count = np.zeros(cap, np.int32), np.zeros(cap, np.int32)
    st = np.empty((128, 3), np.int64)
    st[0] = (0, 0, n)
    sp, used = 1, 1
    B = 12
    bc = np.zeros(B, np.int64)
    bl, bh = np.empty((B, 3), np.float32), np.empty((B, 3), np.float32)
    ra = np.empty(B, np.float64)
    while sp:
        sp -= 1
        node, a, b = st[sp]
        l, h = np.full(3, np.float32(1e30)), np.full(3, np.float32(-1e30))
        cl, ch = np.full(3, np.float32(1e30)), np.full(3, np.float32(-1e30))
        for k in range(a, b):
            i = idx[k]
            for c in range(3):
                l[c], h[c] = min(l[c], lo[i, c]), max(h[c], hi[i, c])
                cl[c], ch[c] = min(cl[c], cen[i, c]), max(ch[c], cen[i, c])
        nlo[node], nhi[node] = l, h
        if b - a <= leaf:
            first[node], count[node] = a, b - a
            continue
        ax = 0
        for c in range(1, 3):
            if ch[c] - cl[c] > ch[ax] - cl[ax]:
                ax = c
        w = ch[ax] - cl[ax]
        mid = -1
        if w > 1e-9:
            bc[:] = 0
            bl[:], bh[:] = 1e30, -1e30
            for k in range(a, b):
                i = idx[k]
                j = min(B - 1, int((cen[i, ax] - cl[ax]) / w * B))
                bc[j] += 1
                for c in range(3):
                    bl[j, c], bh[j, c] = min(bl[j, c], lo[i, c]), max(bh[j, c], hi[i, c])
            tl, th = np.full(3, np.float32(1e30)), np.full(3, np.float32(-1e30))
            cnt = 0
            for j in range(B - 1, 0, -1):
                cnt += bc[j]
                for c in range(3):
                    tl[c], th[c] = min(tl[c], bl[j, c]), max(th[c], bh[j, c])
                d0, d1, d2 = max(0.0, th[0] - tl[0]), max(0.0, th[1] - tl[1]), max(0.0, th[2] - tl[2])
                ra[j] = (d0 * d1 + d1 * d2 + d2 * d0) * cnt
            tl[:], th[:] = 1e30, -1e30
            cnt = 0
            best, bj = 1e300, -1
            for j in range(0, B - 1):
                cnt += bc[j]
                for c in range(3):
                    tl[c], th[c] = min(tl[c], bl[j, c]), max(th[c], bh[j, c])
                d0, d1, d2 = max(0.0, th[0] - tl[0]), max(0.0, th[1] - tl[1]), max(0.0, th[2] - tl[2])
                s = (d0 * d1 + d1 * d2 + d2 * d0) * cnt + ra[j + 1]
                if cnt > 0 and cnt < b - a and s < best:
                    best, bj = s, j
            if bj >= 0:
                i, j = a, b - 1
                while i <= j:
                    if min(B - 1, int((cen[idx[i], ax] - cl[ax]) / w * B)) <= bj:
                        i += 1
                    else:
                        idx[i], idx[j] = idx[j], idx[i]
                        j -= 1
                mid = i
        if mid <= a or mid >= b:
            mid = (a + b) // 2
        first[node], count[node] = used, 0
        st[sp] = (used, a, mid)
        st[sp + 1] = (used + 1, mid, b)
        used += 2
        sp += 2
    return idx, nlo[:used].copy(), nhi[:used].copy(), first[:used].copy(), count[:used].copy()


@nb.njit(cache=True, fastmath=True, inline="never")
def _ray(ox, oy, oz, dx, dy, dz, tmax, front, lo, hi, first, count, T, st):
    """Nearest hit: (t, slot, b1, b2); slot -1 for none. front: skip faces seen from behind. any hit when front == 2."""
    ix = 1.0 / dx if abs(dx) > 1e-12 else 1e12
    iy = 1.0 / dy if abs(dy) > 1e-12 else 1e12
    iz = 1.0 / dz if abs(dz) > 1e-12 else 1e12
    best, slot, u0, v0 = tmax, -1, 0.0, 0.0
    sp = 1
    st[0] = 0
    while sp:
        sp -= 1
        n = st[sp]
        a, b = (lo[n, 0] - ox) * ix, (hi[n, 0] - ox) * ix
        t0, t1 = min(a, b), max(a, b)
        a, b = (lo[n, 1] - oy) * iy, (hi[n, 1] - oy) * iy
        t0, t1 = max(t0, min(a, b)), min(t1, max(a, b))
        a, b = (lo[n, 2] - oz) * iz, (hi[n, 2] - oz) * iz
        t0, t1 = max(t0, min(a, b)), min(t1, max(a, b))
        if t1 < max(t0, 0.0) or t0 > best:
            continue
        c = count[n]
        if c == 0:
            f = first[n]
            # nearer child last, so that it is taken first
            m0 = (lo[f, 0] + hi[f, 0] - lo[f + 1, 0] - hi[f + 1, 0]) * dx + (lo[f, 1] + hi[f, 1] - lo[f + 1, 1] - hi[f + 1, 1]) * dy + (lo[f, 2] + hi[f, 2] - lo[f + 1, 2] - hi[f + 1, 2]) * dz
            if m0 > 0:
                st[sp], st[sp + 1] = f, f + 1
            else:
                st[sp], st[sp + 1] = f + 1, f
            sp += 2
            continue
        for k in range(first[n], first[n] + c):
            e1x, e1y, e1z, e2x, e2y, e2z = T[k, 3], T[k, 4], T[k, 5], T[k, 6], T[k, 7], T[k, 8]
            px, py, pz = dy * e2z - dz * e2y, dz * e2x - dx * e2z, dx * e2y - dy * e2x
            det = e1x * px + e1y * py + e1z * pz
            if front == 1 and det <= 1e-14:
                continue
            if abs(det) < 1e-14:
                continue
            inv = 1.0 / det
            sx, sy, sz = ox - T[k, 0], oy - T[k, 1], oz - T[k, 2]
            u = (sx * px + sy * py + sz * pz) * inv
            if u < -1e-5 or u > 1.00001:
                continue
            qx, qy, qz = sy * e1z - sz * e1y, sz * e1x - sx * e1z, sx * e1y - sy * e1x
            v = (dx * qx + dy * qy + dz * qz) * inv
            if v < -1e-5 or u + v > 1.00001:
                continue
            t = (e2x * qx + e2y * qy + e2z * qz) * inv
            if t > 0 and t < best:
                best, slot, u0, v0 = t, k, u, v
                if front == 2:
                    return best, slot, u0, v0
    return best, slot, u0, v0


@nb.njit(parallel=True, cache=True, fastmath=True)
def cast(O, D, tmax, front, lo, hi, first, count, T):
    n = len(O)
    t, k, b = np.empty(n, np.float32), np.empty(n, np.int32), np.empty((n, 2), np.float32)
    for c in nb.prange((n + 1023) // 1024):
        st = np.empty(96, np.int32)
        for i in range(c * 1024, min(n, c * 1024 + 1024)):
            t[i], k[i], b[i, 0], b[i, 1] = _ray(O[i, 0], O[i, 1], O[i, 2], D[i, 0], D[i, 1], D[i, 2], tmax[i], front, lo, hi, first, count, T, st)
    return t, k, b


@nb.njit(parallel=True, cache=True, fastmath=True)
def gather(P, N, rays, near, far, power, heat, seed, lo, hi, first, count, T):
    """Open sky over a point (1 = free) with hits fading out towards far, and the warmth seen: heat per triangle slot."""
    n = len(P)
    ao, gl = np.empty(n, np.float32), np.empty(n, np.float32)
    gr = 0.6180339887498949
    for c in nb.prange((n + 255) // 256):
        st = np.empty(96, np.int32)
        for i in range(c * 256, min(n, c * 256 + 256)):
            nx, ny, nz = N[i, 0], N[i, 1], N[i, 2]
            # a frame round the normal
            s = 1.0 if nz >= 0 else -1.0
            a = -1.0 / (s + nz)
            b = nx * ny * a
            tx, ty, tz = 1.0 + s * nx * nx * a, s * b, -s * nx
            ux, uy, uz = b, s + ny * ny * a, -ny
            h = np.sin((i + seed) * 12.9898) * 43758.5453
            r0 = h - np.floor(h)
            h = np.sin((i + seed) * 78.233) * 12543.123
            r1 = h - np.floor(h)
            occ, g = 0.0, 0.0
            for k in range(rays):
                u = (k + r0) / rays
                f = 2 * np.pi * ((k * gr + r1) % 1.0)
                r, z = np.sqrt(u), np.sqrt(max(0.0, 1 - u))
                x, y = r * np.cos(f), r * np.sin(f)
                dx, dy, dz = tx * x + ux * y + nx * z, ty * x + uy * y + ny * z, tz * x + uz * y + nz * z
                t, sl, _, _ = _ray(P[i, 0] + nx * near, P[i, 1] + ny * near, P[i, 2] + nz * near, dx, dy, dz, far, 0, lo, hi, first, count, T, st)
                if sl >= 0:
                    fade = 1 - t / far
                    occ += fade ** power
                    g += heat[sl] * (1 - (t / far) ** 2)
            ao[i], gl[i] = 1 - occ / rays, g / rays
    return ao, gl


# ------------------------------------------------------------------ texels of the game mesh
@nb.njit(cache=True)
def _texels(uv, size, count_only, px, tr, bc):
    """Sample points (texel centres of the fine grid) inside triangles uv (t, 3, 2) given in fine pixels."""
    n = 0
    for t in range(len(uv)):
        ax, ay, bx, by, cx, cy = uv[t, 0, 0], uv[t, 0, 1], uv[t, 1, 0], uv[t, 1, 1], uv[t, 2, 0], uv[t, 2, 1]
        d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if abs(d) < 1e-9:
            continue
        for y in range(max(0, int(np.floor(min(ay, by, cy)))), min(size - 1, int(np.ceil(max(ay, by, cy)))) + 1):
            for x in range(max(0, int(np.floor(min(ax, bx, cx)))), min(size - 1, int(np.ceil(max(ax, bx, cx)))) + 1):
                u = ((x + 0.5 - ax) * (cy - ay) - (y + 0.5 - ay) * (cx - ax)) / d
                v = ((bx - ax) * (y + 0.5 - ay) - (by - ay) * (x + 0.5 - ax)) / d
                if u >= -1e-7 and v >= -1e-7 and u + v <= 1 + 1e-7:
                    if not count_only:
                        px[n], tr[n], bc[n, 0], bc[n, 1] = y * size + x, t, u, v
                    n += 1
    return n


# ------------------------------------------------------------------ packing
@nb.njit(cache=True)
def _fill(tri, m):
    """Cells touched by triangles (t, 3, 2), generously."""
    h, w = m.shape
    for t in range(len(tri)):
        ax, ay, bx, by, cx, cy = tri[t, 0, 0], tri[t, 0, 1], tri[t, 1, 0], tri[t, 1, 1], tri[t, 2, 0], tri[t, 2, 1]
        x0, x1 = int(max(0, np.floor(min(ax, bx, cx) - 0.5))), int(min(w - 1, np.ceil(max(ax, bx, cx) + 0.5)))
        y0, y1 = int(max(0, np.floor(min(ay, by, cy) - 0.5))), int(min(h - 1, np.ceil(max(ay, by, cy) + 0.5)))
        d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if d < 0:
            bx, by, cx, cy = cx, cy, bx, by
        la, lb, lc = np.hypot(bx - ax, by - ay) + 1e-9, np.hypot(cx - bx, cy - by) + 1e-9, np.hypot(ax - cx, ay - cy) + 1e-9
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                px, py = x + 0.5, y + 0.5
                if ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / la > -0.75 and ((cx - bx) * (py - by) - (cy - by) * (px - bx)) / lb > -0.75 and ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) / lc > -0.75:
                    m[y, x] = 1


@nb.njit(cache=True)
def _grow(m, r):
    h, w = m.shape
    o = np.zeros_like(m)
    for y in range(h):
        for x in range(w):
            if m[y, x]:
                for dy in range(-r, r + 1):
                    for dx in range(-r, r + 1):
                        if dx * dx + dy * dy <= r * r + 1 and 0 <= y + dy < h and 0 <= x + dx < w:
                            o[y + dy, x + dx] = 1
    return o


@nb.njit(cache=True)
def _spot(prev, a, b, h, w, top):
    """First free place, low rows first. a, b: filled span of every row of the piece (rows may have holes, which
    are not used). prev[y, x]: nearest taken cell at or left of x."""
    N = prev.shape[0]
    for y in range(0, min(N - h, top) + 1):
        x = 0
        while x <= N - w:
            hit = False
            for r in range(h):
                if b[r] > a[r]:
                    p = prev[y + r, x + b[r] - 1]
                    if p >= x + a[r]:
                        x = p - a[r] + 1
                        hit = True
                        break
            if not hit:
                return y, x
    return -1, -1


@nb.njit(cache=True)
def _take(prev, a, b, y, x):
    N = prev.shape[1]
    for r in range(len(a)):
        if b[r] <= a[r]:
            continue
        lo, hi = x + a[r], x + b[r]
        for c in range(lo, hi):
            prev[y + r, c] = c
        for c in range(hi, N):
            if prev[y + r, c] >= hi:
                break
            prev[y + r, c] = hi - 1
