"""A small renderer of its own for quick looks at poses, clips and textures without Blender."""
import sys, os, math, pickle, time
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import numpy as np
from numba import njit, prange
sys.path.insert(0, r"D:\snowball-mage\blender")
from mage_lib import V, unit, WORK, smooth_normals
import mage_model as G
import mage_pose as P
import mage_glb as B

SHOTS = r"D:\snowball-mage\shots\mage"


@njit(cache=True, fastmath=True)
def gbuf(S, T, w, h):
    """Depth buffer: S = screen x, y, 1/depth. Returns triangle index and perspective-correct corner weights."""
    tri = -np.ones((h, w), np.int32)
    z = np.zeros((h, w), np.float32)
    bc = np.zeros((h, w, 3), np.float32)
    for t in range(len(T)):
        a, b, c = T[t]
        x0, y0, x1, y1, x2, y2 = S[a, 0], S[a, 1], S[b, 0], S[b, 1], S[c, 0], S[c, 1]
        if S[a, 2] <= 0 or S[b, 2] <= 0 or S[c, 2] <= 0:
            continue
        det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if det >= -1e-9:                                  # seen from behind
            continue
        i0, i1 = max(0, int(min(x0, x1, x2))), min(w - 1, int(max(x0, x1, x2)) + 1)
        j0, j1 = max(0, int(min(y0, y1, y2))), min(h - 1, int(max(y0, y1, y2)) + 1)
        for j in range(j0, j1 + 1):
            for i in range(i0, i1 + 1):
                px, py = i + 0.5, j + 0.5
                l1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / det
                l2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / det
                l0 = 1 - l1 - l2
                if l0 < 0 or l1 < 0 or l2 < 0:
                    continue
                q = l0 * S[a, 2] + l1 * S[b, 2] + l2 * S[c, 2]
                if q > z[j, i]:
                    z[j, i] = q
                    tri[j, i] = t
                    bc[j, i, 0], bc[j, i, 1], bc[j, i, 2] = l0 * S[a, 2] / q, l1 * S[b, 2] / q, l2 * S[c, 2] / q
    return tri, z, bc


@njit(cache=True, fastmath=True)
def depthmap(S, T, n):
    """Nearest height along the light, both sides of the surface count."""
    z = np.full((n, n), -1e9, np.float32)
    for t in range(len(T)):
        a, b, c = T[t]
        x0, y0, x1, y1, x2, y2 = S[a, 0], S[a, 1], S[b, 0], S[b, 1], S[c, 0], S[c, 1]
        det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(det) < 1e-9:
            continue
        i0, i1 = max(0, int(min(x0, x1, x2))), min(n - 1, int(max(x0, x1, x2)) + 1)
        j0, j1 = max(0, int(min(y0, y1, y2))), min(n - 1, int(max(y0, y1, y2)) + 1)
        for j in range(j0, j1 + 1):
            for i in range(i0, i1 + 1):
                px, py = i + 0.5, j + 0.5
                l1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / det
                l2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / det
                l0 = 1 - l1 - l2
                if l0 < -1e-3 or l1 < -1e-3 or l2 < -1e-3:
                    continue
                q = l0 * S[a, 2] + l1 * S[b, 2] + l2 * S[c, 2]
                if q > z[j, i]:
                    z[j, i] = q
    return z


@njit(cache=True, fastmath=True)
def _lit(Z, n, u, v, d):
    """Softly filtered shadow test: 1 = in the light."""
    s = 0.0
    for j in range(-2, 3):
        for i in range(-2, 3):
            a, b = int(u + i * 1.4), int(v + j * 1.4)
            if 0 <= a < n and 0 <= b < n:
                if Z[b, a] <= d + 0.006:
                    s += 1.0
            else:
                s += 1.0
    return s / 25.0


@njit(cache=True, fastmath=True)
def _tex(im, u, v, o):
    h, w = im.shape[0], im.shape[1]
    x, y = u * w - 0.5, (1 - v) * h - 0.5
    i, j = int(math.floor(x)), int(math.floor(y))
    fx, fy = x - i, y - j
    i0, i1 = min(max(i, 0), w - 1), min(max(i + 1, 0), w - 1)
    j0, j1 = min(max(j, 0), h - 1), min(max(j + 1, 0), h - 1)
    for k in range(3):
        o[k] = (im[j0, i0, k] * (1 - fx) + im[j0, i1, k] * fx) * (1 - fy) + (im[j1, i0, k] * (1 - fx) + im[j1, i1, k] * fx) * fy


@njit(cache=True, parallel=True, fastmath=True)
def shade(tri, bc, X, N, T, U, M, mat, tex, base, nrm, orm, cam, f, Lf, c0, sc, Z, KEY, FILL, SKY, GND, bg0, bg1, ground, out):
    """Colours of all pixels, linear. mat: per piece r g b metal rough glow. cam: rows o r u d. Lf: rows L lr lu R."""
    h, w = tri.shape
    ns = Z.shape[0]
    for j in prange(h):
        e = np.empty(3)
        yy = j / max(h - 1, 1)
        for i in range(w):
            t = tri[j, i]
            if t < 0:
                for k in range(3):
                    out[j, i, k] = bg1[k] * (1 - yy) + bg0[k] * yy
                if ground:
                    dx, dy = (i + 0.5 - w / 2) / f, -(j + 0.5 - h / 2) / f
                    rx, ry, rz = -cam[3, 0] + dx * cam[1, 0] + dy * cam[2, 0], -cam[3, 1] + dx * cam[1, 1] + dy * cam[2, 1], -cam[3, 2] + dx * cam[1, 2] + dy * cam[2, 2]
                    if rz < -1e-3:
                        s = -cam[0, 2] / rz
                        gx, gy = cam[0, 0] + rx * s, cam[0, 1] + ry * s
                        far = min(math.sqrt(gx * gx + gy * gy) / 9, 1.0)
                        px, py, pz = gx - c0[0], gy - c0[1], 0.01 - c0[2]
                        lt = _lit(Z, ns, ns / 2 + (px * Lf[1, 0] + py * Lf[1, 1] + pz * Lf[1, 2]) * sc, ns / 2 + (px * Lf[2, 0] + py * Lf[2, 1] + pz * Lf[2, 2]) * sc, px * Lf[0, 0] + py * Lf[0, 1] + pz * Lf[0, 2])
                        gr = 0.88 if abs((gx * 2) % 1 - 0.5) > 0.485 or abs((gy * 2) % 1 - 0.5) > 0.485 else 1.0
                        for k in range(3):
                            sn = 0.85 if k == 0 else (0.89 if k == 1 else 1.0)
                            c_ = sn * (KEY[k] * Lf[0, 2] * lt + SKY[k] * 0.8) * gr * 0.62
                            out[j, i, k] = c_ * (1 - far) + out[j, i, k] * far
                continue
            a, b, c = T[t]
            l0, l1, l2 = bc[j, i, 0], bc[j, i, 1], bc[j, i, 2]
            px, py, pz = X[a, 0] * l0 + X[b, 0] * l1 + X[c, 0] * l2, X[a, 1] * l0 + X[b, 1] * l1 + X[c, 1] * l2, X[a, 2] * l0 + X[b, 2] * l1 + X[c, 2] * l2
            nx, ny, nz = N[a, 0] * l0 + N[b, 0] * l1 + N[c, 0] * l2, N[a, 1] * l0 + N[b, 1] * l1 + N[c, 1] * l2, N[a, 2] * l0 + N[b, 2] * l1 + N[c, 2] * l2
            q = 1 / (math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-9)
            nx, ny, nz = nx * q, ny * q, nz * q
            g1, g2, g3 = nx, ny, nz
            m = M[t]
            r0, g0, b0, me, ro, gl = mat[m, 0], mat[m, 1], mat[m, 2], mat[m, 3], mat[m, 4], mat[m, 5]
            ao = 1.0
            if tex and gl < 0.5:
                u, v = U[a, 0] * l0 + U[b, 0] * l1 + U[c, 0] * l2, U[a, 1] * l0 + U[b, 1] * l1 + U[c, 1] * l2
                _tex(base, u, v, e)
                r0, g0, b0 = e[0], e[1], e[2]
                _tex(orm, u, v, e)
                ao, ro, me = e[0] / 255, min(max(e[1] / 255, 0.06), 1.0), e[2] / 255
                _tex(nrm, u, v, e)
                tx, ty, tz = e[0] / 127.5 - 1, e[1] / 127.5 - 1, max(e[2] / 127.5 - 1, 0.05)
                x1, y1, z1 = X[b, 0] - X[a, 0], X[b, 1] - X[a, 1], X[b, 2] - X[a, 2]
                x2, y2, z2 = X[c, 0] - X[a, 0], X[c, 1] - X[a, 1], X[c, 2] - X[a, 2]
                u1, v1, u2, v2 = U[b, 0] - U[a, 0], U[b, 1] - U[a, 1], U[c, 0] - U[a, 0], U[c, 1] - U[a, 1]
                sg = 1.0 if u1 * v2 - u2 * v1 > 0 else -1.0
                ax, ay, az = (x1 * v2 - x2 * v1) * sg, (y1 * v2 - y2 * v1) * sg, (z1 * v2 - z2 * v1) * sg
                k0 = ax * nx + ay * ny + az * nz
                ax, ay, az = ax - nx * k0, ay - ny * k0, az - nz * k0
                q = 1 / (math.sqrt(ax * ax + ay * ay + az * az) + 1e-12)
                ax, ay, az = ax * q, ay * q, az * q
                bx, by, bz = (x2 * u1 - x1 * u2) * sg, (y2 * u1 - y1 * u2) * sg, (z2 * u1 - z1 * u2) * sg
                k0 = bx * nx + by * ny + bz * nz
                bx, by, bz = bx - nx * k0, by - ny * k0, bz - nz * k0
                q = 1 / (math.sqrt(bx * bx + by * by + bz * bz) + 1e-12)
                bx, by, bz = bx * q, by * q, bz * q
                nx, ny, nz = ax * tx + bx * ty + nx * tz, ay * tx + by * ty + ny * tz, az * tx + bz * ty + nz * tz
                q = 1 / (math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-9)
                nx, ny, nz = nx * q, ny * q, nz * q
            ox, oy, oz = px + g1 * 0.010 - c0[0], py + g2 * 0.010 - c0[1], pz + g3 * 0.010 - c0[2]
            lt = _lit(Z, ns, ns / 2 + (ox * Lf[1, 0] + oy * Lf[1, 1] + oz * Lf[1, 2]) * sc, ns / 2 + (ox * Lf[2, 0] + oy * Lf[2, 1] + oz * Lf[2, 2]) * sc, ox * Lf[0, 0] + oy * Lf[0, 1] + oz * Lf[0, 2])
            ndl = max(nx * Lf[0, 0] + ny * Lf[0, 1] + nz * Lf[0, 2], 0.0)
            vx, vy, vz = cam[0, 0] - px, cam[0, 1] - py, cam[0, 2] - pz
            q = 1 / math.sqrt(vx * vx + vy * vy + vz * vz)
            vx, vy, vz = vx * q, vy * q, vz * q
            hx, hy, hz = vx + Lf[0, 0], vy + Lf[0, 1], vz + Lf[0, 2]
            q = 1 / (math.sqrt(hx * hx + hy * hy + hz * hz) + 1e-9)
            hx, hy, hz = hx * q, hy * q, hz * q
            nh = max(nx * hx + ny * hy + nz * hz, 0.0)
            nv = min(max(nx * vx + ny * vy + nz * vz, 1e-3), 1.0)
            vh = min(max(vx * hx + vy * hy + vz * hz, 0.0), 1.0)
            al = max(ro, 0.08) ** 2
            D = al * al / (math.pi * (nh * nh * (al * al - 1) + 1) ** 2)
            kk = al / 2
            vis = 0.25 / max((nv * (1 - kk) + kk) * (max(ndl, 1e-3) * (1 - kk) + kk), 1e-3)
            fr5 = (1 - vh) ** 5
            fv5 = (1 - nv) ** 5
            fil = max(nx * Lf[3, 0] + ny * Lf[3, 1] + nz * Lf[3, 2], 0.0) ** 1.2
            hem = 0.5 + 0.5 * nz
            rz = 2 * nv * nz - vz
            en = min(max(0.5 + 0.8 * rz, 0.0), 1.0)
            for k in range(3):
                ab = r0 if k == 0 else (g0 if k == 1 else b0)
                f0 = ab * me + 0.04 * (1 - me)
                sp = (f0 + (1 - f0) * fr5) * D * vis * 1.6
                x = (ab * (1 - me) + sp) * KEY[k] * ndl * lt
                x += ab * (1 - 0.7 * me) * FILL[k] * fil
                x += ab * (1 - 0.55 * me) * (GND[k] * (1 - hem) + SKY[k] * hem) * ao
                x += (GND[k] * 0.7 * (1 - en) + SKY[k] * 1.5 * en) * (f0 + max(1 - ro - f0, 0.0) * fv5) * ao * (1 - 0.6 * ro)
                if gl > 0.5:
                    x = x * 0.6 + (0.27 if k == 0 else (0.75 if k == 1 else 1.0)) * (0.75 + 0.5 * nv)
                out[j, i, k] = x * 0.62


def lin(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


class Figure:
    """The whole mage as arrays, ready to be bent."""

    def __init__(s, parts=None, tex=None):
        parts = [p for p in (parts if parts is not None else G.stored()[0]) if p.obj]
        Ps, Ns, Js, Ws, Ts, Ms, Us = [], [], [], [], [], [], []
        base = 0
        s.names = []
        for k, p in enumerate(parts):
            t = p.tris()
            if p.flat:
                n = np.zeros_like(p.P)
                fn = unit(np.cross(p.P[t[:, 1]] - p.P[t[:, 0]], p.P[t[:, 2]] - p.P[t[:, 0]]))
                for i in range(3):
                    n[t[:, i]] = fn
            else:
                n = p.N if p.N is not None else smooth_normals(p.P, t)
            J, W = B.four(p.W, len(p.P))
            Ps.append(p.P); Ns.append(n); Js.append(J); Ws.append(W / 255.0); Ts.append(t + base)
            Ms.append(np.full(len(t), k))
            Us.append(getattr(p, "st", p.uv))
            s.names.append(p.name)
            base += len(p.P)
        s.P, s.N, s.J, s.W, s.T, s.M, s.U = (np.concatenate(a) for a in (Ps, Ns, Js, Ws, Ts, Ms, Us))
        s.mat = np.array([[*lin([int(B.COL[p.mat][i:i + 2], 16) / 255 for i in (0, 2, 4)]), p.mat == "brass", 0.34 if p.mat == "brass" else 0.72, p.mat == "crystal"] for p in parts], float)
        s.obj = np.array([p.obj for p in parts])
        s.tex = tex                                       # see textures()
        s.parts = parts

    def bent(s, pose=None, extra=None):
        """Vertices and normals for local turns {bone: (quaternion, shift)}; extra: more bones, also local."""
        if pose is None:
            return s.P, s.N, None
        X, D = {"Root": V(0, 0, 0)}, {"Root": np.eye(3)}
        pose = {**pose, **(extra or {})}
        for n in P.ORDER[1:]:
            p = P.PARENT[n]
            R = P.RESTM[n]
            if n in pose:
                q, sh = pose[n]
                D[n] = D[p] @ R @ P.mat(q) @ R.T
                X[n] = X[p] + D[p] @ (P.HEAD[n] - P.HEAD[p] + R @ np.asarray(sh, float))
            else:
                D[n] = D[p]
                X[n] = X[p] + D[p] @ (P.HEAD[n] - P.HEAD[p])
        M = np.stack([D[n] for n in P.ORDER])
        t = np.stack([X[n] - D[n] @ P.HEAD[n] for n in P.ORDER])
        A = np.zeros((len(s.P), 3, 3))
        q = np.zeros((len(s.P), 3))
        for k in range(4):
            A += M[s.J[:, k]] * s.W[:, k, None, None]
            q += t[s.J[:, k]] * s.W[:, k, None]
        return np.einsum("nij,nj->ni", A, s.P) + q, unit(np.einsum("nij,nj->ni", A, s.N)), X


def camera(az, el, dist, at, lens, w, h):
    a, e = math.radians(az), math.radians(el)
    d = V(math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))
    r = unit(np.cross(V(0, 0, 1), d))
    u = np.cross(d, r)
    f = lens / 36.0 * max(w, h)
    return dict(o=V(*at) + d * dist, r=r, u=u, d=d, f=f, w=w, h=h)


def sundir(az, el):
    a, e = math.radians(az), math.radians(el)
    return V(math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))


KEY, FILL, SKY, GND = lin([1.0, 0.86, 0.66]) * 3.0, lin([0.62, 0.75, 1.0]) * 0.55, lin([0.52, 0.62, 0.95]) * 0.85, lin([0.62, 0.62, 0.82]) * 0.55
_T1 = np.zeros((1, 1, 3), np.float32)


def textures(base, normal, orm):
    """Images as the shader reads them: base in linear light, the others 0..255."""
    lut = lin(np.arange(256) / 255.0).astype(np.float32)
    return dict(base=lut[np.asarray(base)], normal=np.asarray(normal, np.float32), orm=np.asarray(orm, np.float32))


def render(fig, cam, X=None, N=None, key=(60, 30), ss=2, ground=True, bg=((0.62, 0.68, 0.86), (0.36, 0.44, 0.72)), shadow=1024, show=None):
    """One picture. show: names of the objects to draw (None = all)."""
    X = fig.P if X is None else X
    N = fig.N if N is None else N
    T, M = fig.T, fig.M
    if show is not None:
        k = np.isin(fig.obj[M], show)
        T, M = T[k], M[k]
    w, h = cam["w"] * ss, cam["h"] * ss
    q = X - cam["o"]
    z = -(q @ cam["d"])
    iz = np.where(z > 0.05, 1 / np.maximum(z, 0.05), 0)
    S = np.stack([w / 2 + (q @ cam["r"]) * iz * cam["f"] * ss, h / 2 - (q @ cam["u"]) * iz * cam["f"] * ss, iz], 1)
    T = np.ascontiguousarray(T, np.int64)
    M = np.ascontiguousarray(M, np.int64)
    tri, zb, bc = gbuf(S, T, w, h)
    L = sundir(*key)
    lr = unit(np.cross(V(0, 0, 1), L))
    lu = np.cross(L, lr)
    c0 = X.mean(0) * V(1, 1, 0) + V(0, 0, 0.9)
    sc = shadow / 3.6
    d = X - c0
    Z = depthmap(np.stack([shadow / 2 + (d @ lr) * sc, shadow / 2 + (d @ lu) * sc, d @ L], 1), T, shadow)
    out = np.empty((h, w, 3), np.float32)
    t = fig.tex
    f4 = lambda a: np.ascontiguousarray(a, np.float32)
    shade(tri, bc, f4(X), f4(N), T, f4(fig.U), M, f4(fig.mat), t is not None, t["base"] if t else _T1, t["normal"] if t else _T1, t["orm"] if t else _T1,
          np.stack([cam["o"], cam["r"], cam["u"], cam["d"]]), float(cam["f"] * ss), np.stack([L, lr, lu, unit(sundir(key[0] - 150, 25))]), c0, float(sc), Z, KEY, FILL, SKY, GND, lin(np.array(bg[0])), lin(np.array(bg[1])), ground, out)
    img = out / (1 + 0.18 * out)                          # shoulder
    img = srgb(img).astype(np.float32).reshape(cam["h"], ss, cam["w"], ss, 3).mean((1, 3))
    return (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)


def label(im, text):
    from PIL import Image, ImageDraw
    i = Image.fromarray(im)
    ImageDraw.Draw(i).text((5, 3), text, fill=(20, 24, 50))
    return np.asarray(i)


def grid(ims, cols):
    h, w = ims[0].shape[:2]
    rows = (len(ims) + cols - 1) // cols
    M = np.full((rows * h, cols * w, 3), 255, np.uint8)
    for i, im in enumerate(ims):
        r, c = divmod(i, cols)
        M[r * h:r * h + h, c * w:c * w + w] = im
    return M


def save(im, path):
    from PIL import Image
    Image.fromarray(im).save(path)
    return path


def slerp4(a, b, t):
    if a @ b < 0:
        b = -b
    q = a * (1 - t) + b * t
    return q / np.linalg.norm(q)


def pose_at(c, t):
    """Local turns of a stored clip at time t."""
    ts = c["t"]
    i = int(np.clip(np.searchsorted(ts, t, side="right") - 1, 0, len(ts) - 2))
    f = (t - ts[i]) / (ts[i + 1] - ts[i])
    f = min(max(f, 0), 1)
    o = {}
    for n, q in c["q"].items():
        s = c["s"].get(n)
        o[n] = (slerp4(q[i], q[i + 1], f), s[i] * (1 - f) + s[i + 1] * f if s is not None else V(0, 0, 0))
    return o


def stored_clips():
    return pickle.load(open(os.path.join(WORK, "clips.pkl"), "rb"))


SIDES = ((152, 14), (-58, 8))


def clip_sheet(fig, clips, name, n=8, w=230, h=300, sides=SIDES, dist=5.6, at=(0, 0, 1.08), lens=50, times=None, out=None, show=None, ss=2):
    c = clips[name]
    T = c["t"][-1]
    ts = times if times is not None else (np.linspace(0, T, n + 1)[:-1] if c["loop"] else np.linspace(0, T, n))
    ims = []
    bent = [fig.bent(pose_at(c, t)) for t in ts]
    for s in sides:
        az, el = s[:2]
        cam = camera(az, el, dist, at, lens, w, h)
        for t, (X, N, _) in zip(ts, bent):
            ims.append(label(render(fig, cam, X, N, key=(az + 60, 38), ss=ss, shadow=700, show=show if len(s) < 3 else s[2]), f"{name} {t:.2f}"))
    return save(grid(ims, len(ts)), os.path.join(SHOTS, out or f"clip_{name}.png"))


VIEWS = dict(back=(180, 8, 5.6, (0, 0, 1.12)), front=(0, 4, 5.6, (0, 0, 1.12)), left=(90, 5, 5.6, (0, 0, 1.12)), right=(-90, 5, 5.6, (0, 0, 1.12)), tq=(35, 8, 5.6, (0, 0, 1.12)), tqb=(215, 14, 5.6, (0, 0, 1.12)),
             tqb2=(145, 14, 5.6, (0, 0, 1.12)), tqr=(-35, 8, 5.6, (0, 0, 1.12)), game=(180, 22, 7.0, (0, 0, 1.2)), face=(12, 3, 2.1, (0, 0, 1.50)))


def views(fig, names, out, w=440, h=620, cols=4, pose=None, lens=50, ss=2, show=None, light=(58, 34), shadow=1024):
    X, N, _ = fig.bent(pose)
    ims = []
    for v in names:
        az, el, d, at = VIEWS[v] if isinstance(v, str) else v
        ims.append(render(fig, camera(az, el, d, at, lens, w, h), X, N, key=(az + light[0], light[1]), ss=ss, show=show, shadow=shadow))
    return save(grid(ims, min(cols, len(ims))), os.path.join(SHOTS, out))
