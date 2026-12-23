"""Compiled heart of boss_rast.py. Kept apart because every change to this file means compiling again."""
import math

import numba as nb
import numpy as np

SUN = np.array([-0.75, -0.62, 0.52]) / np.linalg.norm([-0.75, -0.62, 0.52])


@nb.njit(cache=True)
def raster(S, W, H, zb, ib, ba, bb, cull):
    """S (t, 3, 3): screen x, y and 1/depth. Bigger 1/depth is nearer."""
    for t in range(len(S)):
        x0, y0, w0, x1, y1, w1, x2, y2, w2 = S[t, 0, 0], S[t, 0, 1], S[t, 0, 2], S[t, 1, 0], S[t, 1, 1], S[t, 1, 2], S[t, 2, 0], S[t, 2, 1], S[t, 2, 2]
        if w0 <= 0 or w1 <= 0 or w2 <= 0:
            continue
        d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)
        if d == 0 or (cull and d > 0):
            continue
        xa, xb = max(0, int(np.floor(min(x0, x1, x2)))), min(W - 1, int(np.ceil(max(x0, x1, x2))))
        ya, yb = max(0, int(np.floor(min(y0, y1, y2)))), min(H - 1, int(np.ceil(max(y0, y1, y2))))
        for y in range(ya, yb + 1):
            for x in range(xa, xb + 1):
                px, py = x + 0.5, y + 0.5
                b1 = ((px - x0) * (y2 - y0) - (py - y0) * (x2 - x0)) / d
                b2 = ((x1 - x0) * (py - y0) - (y1 - y0) * (px - x0)) / d
                b0 = 1 - b1 - b2
                if b0 < 0 or b1 < 0 or b2 < 0:
                    continue
                w = b0 * w0 + b1 * w1 + b2 * w2
                if w > zb[y, x]:
                    zb[y, x] = w
                    ib[y, x] = t
                    ba[y, x] = b1 * w1 / w
                    bb[y, x] = b2 * w2 / w


@nb.njit(cache=True)
def _smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


@nb.njit(cache=True)
def env(dx, dy, dz, rough, mood, out):
    """Sky light from a direction, blurred by roughness. mood 0 golden day, 1 dusk."""
    k = 0.10 + 0.9 * rough
    up = _smooth(-k, k + 0.25, dz)
    hz = math.exp(-abs(dz) / (0.10 + 0.35 * rough))
    sd = max(0.0, dx * SUN[0] + dy * SUN[1] + dz * SUN[2])
    if mood == 0:
        z, h, g, s = (0.30, 0.45, 0.86), (0.98, 0.83, 0.66), (0.62, 0.70, 0.96), (1.0, 0.72, 0.42)
    else:
        z, h, g, s = (0.10, 0.12, 0.30), (0.75, 0.40, 0.28), (0.20, 0.24, 0.46), (1.0, 0.45, 0.20)
    glow = sd ** (6 + 40 * (1 - rough)) * (0.5 + 1.2 * (1 - rough))
    for c in range(3):
        out[c] = (g[c] * (1 - up) + z[c] * up) * (1 - 0.55 * hz) + h[c] * 0.55 * hz + s[c] * glow


@nb.njit(cache=True)
def fetch(T, u, v, lod, out):
    """Bilinear from a stack of mips packed in one array: T[level] of size N >> level kept in the corner."""
    L = T.shape[0]
    l = int(min(L - 1, max(0, lod + 0.35)))
    N = T.shape[1] >> l
    x, y = u * N - 0.5, (1 - v) * N - 0.5
    x0, y0 = int(np.floor(x)), int(np.floor(y))
    fx, fy = x - x0, y - y0
    xa, xb = min(N - 1, max(0, x0)), min(N - 1, max(0, x0 + 1))
    ya, yb = min(N - 1, max(0, y0)), min(N - 1, max(0, y0 + 1))
    for c in range(3):
        out[c] = (T[l, ya, xa, c] * (1 - fx) + T[l, ya, xb, c] * fx) * (1 - fy) + (T[l, yb, xa, c] * (1 - fx) + T[l, yb, xb, c] * fx) * fy


@nb.njit(parallel=True, cache=True)
def shade(W, H, zb, ib, ba, bb, P, N, UV, MI, eye, R, f, plain, tex, has_tex, dens, sm, sR, sc, so, ground, mood, floor_col, expo):
    out = np.zeros((H, W, 3), np.float32)
    SN = sm.shape[0]
    sun_c = (4.2 * 1.0 / 3.14159, 4.2 * 0.694 / 3.14159, 4.2 * 0.352 / 3.14159) if mood == 0 else (1.6 / 3.14159, 0.7 / 3.14159, 0.3 / 3.14159)
    for y in nb.prange(H):
        e1, e2, t1, t2, t3, t4 = np.zeros(3), np.zeros(3), np.zeros(3), np.zeros(3), np.zeros(3), np.zeros(3)
        for x in range(W):
            cx, cy = (x + 0.5 - W / 2) / f, -(y + 0.5 - H / 2) / f
            dx, dy, dz = R[0, 0] * cx + R[1, 0] * cy - R[2, 0], R[0, 1] * cx + R[1, 1] * cy - R[2, 1], R[0, 2] * cx + R[1, 2] * cy - R[2, 2]
            depth = 1 / zb[y, x] if ib[y, x] >= 0 else 1e9
            gd = -eye[2] / dz if (ground and dz < 0) else 1e9
            ln = math.sqrt(dx * dx + dy * dy + dz * dz)
            vx, vy, vz = -dx / ln, -dy / ln, -dz / ln
            if min(depth, gd) > 1e8:
                env(dx / ln, dy / ln, dz / ln, 0.35, mood, e1)
                for c in range(3):
                    out[y, x, c] = e1[c] * 0.9
                continue
            emr, emg, emb, ao = 0.0, 0.0, 0.0, 1.0
            if gd < depth:
                px, py, pz = eye[0] + dx * gd, eye[1] + dy * gd, 0.0
                nx, ny, nz = 0.0, 0.0, 1.0
                gx, gy, gz = nx, ny, nz
                ar, ag, ab, met, rou = floor_col[0], floor_col[1], floor_col[2], 0.0, 0.9
            else:
                t = ib[y, x]
                b1, b2 = ba[y, x], bb[y, x]
                b0 = 1 - b1 - b2
                px = b0 * P[t, 0, 0] + b1 * P[t, 1, 0] + b2 * P[t, 2, 0]
                py = b0 * P[t, 0, 1] + b1 * P[t, 1, 1] + b2 * P[t, 2, 1]
                pz = b0 * P[t, 0, 2] + b1 * P[t, 1, 2] + b2 * P[t, 2, 2]
                nx = b0 * N[t, 0, 0] + b1 * N[t, 1, 0] + b2 * N[t, 2, 0]
                ny = b0 * N[t, 0, 1] + b1 * N[t, 1, 1] + b2 * N[t, 2, 1]
                nz = b0 * N[t, 0, 2] + b1 * N[t, 1, 2] + b2 * N[t, 2, 2]
                l = 1 / math.sqrt(nx * nx + ny * ny + nz * nz + 1e-20)
                nx, ny, nz = nx * l, ny * l, nz * l
                gx, gy, gz = nx, ny, nz
                m = MI[t]
                if has_tex and m >= 0 and m != 5:
                    u = b0 * UV[t, 0, 0] + b1 * UV[t, 1, 0] + b2 * UV[t, 2, 0]
                    v = b0 * UV[t, 0, 1] + b1 * UV[t, 1, 1] + b2 * UV[t, 2, 1]
                    lod = math.log2(max(1e-6, dens * depth / f))
                    fetch(tex[0], u, v, lod, t1)
                    fetch(tex[1], u, v, lod, t2)
                    fetch(tex[2], u, v, lod, t3)
                    fetch(tex[3], u, v, lod, t4)
                    # the same tangent frame the browser builds from the texture's own directions
                    e1x, e1y, e1z = P[t, 1, 0] - P[t, 0, 0], P[t, 1, 1] - P[t, 0, 1], P[t, 1, 2] - P[t, 0, 2]
                    e2x, e2y, e2z = P[t, 2, 0] - P[t, 0, 0], P[t, 2, 1] - P[t, 0, 1], P[t, 2, 2] - P[t, 0, 2]
                    u1, v1 = UV[t, 1, 0] - UV[t, 0, 0], UV[t, 1, 1] - UV[t, 0, 1]
                    u2, v2 = UV[t, 2, 0] - UV[t, 0, 0], UV[t, 2, 1] - UV[t, 0, 1]
                    # cotangent frame: q1perp = e2 x N, q0perp = N x e1
                    q1x, q1y, q1z = e2y * nz - e2z * ny, e2z * nx - e2x * nz, e2x * ny - e2y * nx
                    q0x, q0y, q0z = ny * e1z - nz * e1y, nz * e1x - nx * e1z, nx * e1y - ny * e1x
                    Tx, Ty, Tz = q1x * u1 + q0x * u2, q1y * u1 + q0y * u2, q1z * u1 + q0z * u2
                    Bx, By, Bz = q1x * v1 + q0x * v2, q1y * v1 + q0y * v2, q1z * v1 + q0z * v2
                    k = max(Tx * Tx + Ty * Ty + Tz * Tz, Bx * Bx + By * By + Bz * Bz)
                    k = 0.0 if k == 0 else 1 / math.sqrt(k)
                    a, b, c_ = (t2[0] * 2 - 1) * k, (t2[1] * 2 - 1) * k, t2[2] * 2 - 1
                    nx, ny, nz = Tx * a + Bx * b + nx * c_, Ty * a + By * b + ny * c_, Tz * a + Bz * b + nz * c_
                    l = 1 / math.sqrt(nx * nx + ny * ny + nz * nz + 1e-20)
                    nx, ny, nz = nx * l, ny * l, nz * l
                    ar, ag, ab = t1[0], t1[1], t1[2]
                    ao, rou, met = t3[0], t3[1], t3[2]
                    emr, emg, emb = t4[0] * 2.5, t4[1] * 2.5, t4[2] * 2.5
                else:
                    ar, ag, ab, met, rou = plain[m, 0], plain[m, 1], plain[m, 2], plain[m, 3], plain[m, 4]
                    emr, emg, emb = ar * plain[m, 5], ag * plain[m, 5], ab * plain[m, 5]
            # shadow
            qx, qy, qz = px + gx * 0.02 * so[3], py + gy * 0.02 * so[3], pz + gz * 0.02 * so[3]
            sx = (sR[0, 0] * qx + sR[0, 1] * qy + sR[0, 2] * qz - so[0]) * sc + SN / 2
            sy = (sR[1, 0] * qx + sR[1, 1] * qy + sR[1, 2] * qz - so[1]) * sc + SN / 2
            sz = sR[2, 0] * qx + sR[2, 1] * qy + sR[2, 2] * qz - so[2]
            lit = 0.0
            for jy in range(-1, 2):
                for jx in range(-1, 2):
                    ix, iy = int(np.floor(sx + jx)), int(np.floor(sy + jy))
                    if 0 <= ix < SN and 0 <= iy < SN and sm[iy, ix] > sz + 0.01 * so[3]:
                        continue
                    lit += 1 / 9
            nl = nx * SUN[0] + ny * SUN[1] + nz * SUN[2]
            gl = gx * SUN[0] + gy * SUN[1] + gz * SUN[2]
            nl = max(0.0, nl) * _smooth(-0.05, 0.12, gl) * lit
            nv = max(1e-3, nx * vx + ny * vy + nz * vz)
            hx, hy, hz = SUN[0] + vx, SUN[1] + vy, SUN[2] + vz
            l = 1 / math.sqrt(hx * hx + hy * hy + hz * hz + 1e-20)
            hx, hy, hz = hx * l, hy * l, hz * l
            nh = max(0.0, nx * hx + ny * hy + nz * hz)
            vh = max(0.0, vx * hx + vy * hy + vz * hz)
            a2 = max(rou, 0.05) ** 4
            D = a2 / (3.14159 * ((nh * nh) * (a2 - 1) + 1) ** 2)
            kk = (rou + 1) ** 2 / 8
            G = 1 / ((max(nl, 1e-3) * (1 - kk) + kk) * (nv * (1 - kk) + kk)) / 4
            fr = (1 - vh) ** 5
            # sky: soft light from the side the surface faces, and its mirror image
            env(nx, ny, nz, 1.0, mood, e1)
            rx_, ry_, rz_ = 2 * nv * nx - vx, 2 * nv * ny - vy, 2 * nv * nz - vz
            env(rx_, ry_, rz_, rou, mood, e2)
            fe = (1 - nv) ** 5
            alb = (ar, ag, ab)
            em = (emr, emg, emb)
            for c in range(3):
                f0 = 0.04 * (1 - met) + alb[c] * met
                Fs = f0 + (1 - f0) * fr
                sp = D * G * Fs * nl * sun_c[c] * 3.14159
                df = alb[c] * (1 - met) * (1 - Fs) * nl * sun_c[c]
                Fe = f0 + (max(1 - rou, f0) - f0) * fe
                am = (alb[c] * (1 - met) * e1[c] * 0.85 + Fe * e2[c] * (1 - 0.35 * rou)) * ao
                out[y, x, c] = (sp + df + am) * expo + em[c]
    return out
