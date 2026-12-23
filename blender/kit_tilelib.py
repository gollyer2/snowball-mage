# Tools for painting seamless material tiles: everything is laid down as cuts, dabs and strokes on a
# canvas that wraps round, the way a carver and a painter would, never as raw noise.
# Lengths are in pixels of the finished 1024 picture; the canvas itself is larger.
import io
import math
import os
import sys

import numba
import numpy as np
from PIL import Image, ImageFile
from scipy import fft as sfft
from scipy import ndimage as ndi

from kit_adopt import overwrite

ImageFile.MAXBLOCK = 1 << 24            # room for dense pictures in one go
ROOT = r"D:\snowball-mage"
OUT = os.path.join(ROOT, "shots", "kit", "tex") if os.environ.get('KIT_DRAFT') else os.path.join(ROOT, "public", "tex")   # drafts stay out of the game
SHOTS = os.path.join(ROOT, "shots", "kit")
os.makedirs(OUT, exist_ok=True)
os.makedirs(SHOTS, exist_ok=True)

FINAL = 1024
S = 1024 if os.environ.get('KIT_DRAFT') else 2048      # draft canvas for quick looks
K = S / FINAL
TAU = math.pi * 2
F = np.float32

_yy, _xx = np.mgrid[0:S, 0:S].astype(F)
U, V = _xx / K, _yy / K               # finished-picture pixels, y down


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


_fy = sfft.fftfreq(S).astype(F)[:, None]
_fx = sfft.rfftfreq(S).astype(F)[None, :]
FFT = dict(workers=4)


def blur2(a, sx, sy):
    """Wrapping Gaussian blur; radii in finished pixels."""
    if max(sx, sy) * K < 3.5:
        return ndi.gaussian_filter(a.astype(F), (sy * K, sx * K), mode='wrap', truncate=3.0)
    g = np.exp(-2 * math.pi ** 2 * ((sy * K * _fy) ** 2 + (sx * K * _fx) ** 2)).astype(F)
    return sfft.irfft2(sfft.rfft2(a.astype(F), **FFT) * g, s=(S, S), **FFT).astype(F)


def blur(a, s):
    return blur2(a, s, s) if s > 0 else a


def unit(a):
    a = a - a.min()
    return a / max(a.max(), 1e-9)


def pnoise(fx, fy, seed=0, u=None, v=None):
    """Seamless gradient noise with fx by fy cells over the tile, about -1..1."""
    u = U if u is None else u
    v = V if v is None else v
    g = np.random.default_rng(seed).uniform(0, TAU, (fy, fx))
    gx, gy = np.cos(g).astype(F), np.sin(g).astype(F)
    x, y = u / FINAL * fx, v / FINAL * fy
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    a, b = (x - ix).astype(F), (y - iy).astype(F)
    wa, wb = a * a * a * (a * (a * 6 - 15) + 10), b * b * b * (b * (b * 6 - 15) + 10)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            i, j = (iy + dy) % fy, (ix + dx) % fx
            d = gx[i, j] * (a - dx) + gy[i, j] * (b - dy)
            out = out + d * (wa if dx else 1 - wa) * (wb if dy else 1 - wb)
    return (out * 1.5).astype(F)


def pfbm(fx, fy, seed=0, oct=3, gain=0.5, u=None, v=None):
    s, a, t = 0, 1.0, 0
    for o in range(oct):
        s = s + pnoise(fx * 2 ** o, fy * 2 ** o, seed + o * 101, u, v) * a
        t += a
        a *= gain
    return s / t


def line_noise(rng, n=64):
    """Smooth 1D noise as a function, for bristles and wobbly edges."""
    t = rng.uniform(-1, 1, n).astype(F)

    def f(x):
        x = np.asarray(x, F)
        i = np.floor(x).astype(int)
        a = x - i
        a = a * a * (3 - 2 * a)
        return t[i % n] * (1 - a) + t[(i + 1) % n] * a
    return f


class Patch:
    """Pixels under one stroke: wrapped indices and the stroke's own coordinates (u along, v across)."""
    __slots__ = ('ix', 'u', 'v')

    def __init__(self, cx, cy, ang, L, W, pad=2.0):
        c, s = math.cos(ang), math.sin(ang)
        hw = (abs(c) * L + abs(s) * W) / 2 + pad
        hh = (abs(s) * L + abs(c) * W) / 2 + pad
        xs = np.arange(math.floor((cx - hw) * K), math.ceil((cx + hw) * K) + 1)
        ys = np.arange(math.floor((cy - hh) * K), math.ceil((cy + hh) * K) + 1)
        xs, ys = xs[:S], ys[:S]
        X = (xs / K - cx).astype(F)[None, :]
        Y = (ys / K - cy).astype(F)[:, None]
        self.u = X * c + Y * s
        self.v = -X * s + Y * c
        self.ix = np.ix_(ys % S, xs % S)


def scatter(rng, n, tries=12):
    """n points spread evenly over the wrapping tile (best candidate)."""
    P = np.zeros((n, 2))
    P[0] = rng.uniform(0, FINAL, 2)
    for i in range(1, n):
        c = rng.uniform(0, FINAL, (tries, 2))
        lo = max(0, i - 4000)
        d = np.abs(c[:, None] - P[None, lo:i])
        d = np.minimum(d, FINAL - d)
        P[i] = c[(d ** 2).sum(-1).min(1).argmax()]
    return P


def grid_points(rng, nx, ny, jitter=0.8):
    """A jittered lattice: cheaper than scatter for thousands of marks, in random order."""
    x, y = np.meshgrid(np.arange(nx), np.arange(ny))
    P = np.stack([x, y], -1).reshape(-1, 2).astype(float)
    P[:, 0] += (P[:, 1] % 2) * 0.5
    P += rng.uniform(-0.5, 0.5, P.shape) * jitter + 0.5
    P = P / [nx, ny] * FINAL % FINAL
    return P[rng.permutation(len(P))]


def cuts(rng, pts, size, curve, angle, height=0.0, tilt=0.0, power=2.0, ids=None, H=None, sign=1, reach=1.6, wob=0.0):
    """Overlapping scoops (sign 1: hollows meeting in crisp ridges; -1: swellings meeting in creases).
    size: (length, width) or function(i) of it; angle: function(x, y) or number. Returns height and the
    number of the cut that owns each pixel."""
    big = 1e9
    A = np.full((S, S), big, F) if H is None else H
    I = np.zeros((S, S), np.int32) if ids is None else ids
    for i, (x, y) in enumerate(pts):
        L, W = size(i) if callable(size) else size
        a = angle(x, y) if callable(angle) else angle
        p = Patch(x, y, a, L * reach, W * reach)
        h0 = rng.uniform(-1, 1) * height
        t1, t2 = rng.uniform(-1, 1, 2) * tilt
        q = (np.abs(p.u) / (L / 2)) ** power + (np.abs(p.v) / (W / 2)) ** power
        h = h0 + curve * q + t1 * p.u / L + t2 * p.v / W
        old = A[p.ix]
        m = h < old
        A[p.ix] = np.where(m, h, old)
        I[p.ix] = np.where(m, i, I[p.ix])
    A = np.where(A > big / 2, height + curve, A)
    return A * sign, I


def kuwahara(a, r, sectors=8, sharp=8.0, guide=None):
    """Painterly smoothing: each pixel takes the calmest of eight wedges round it. Turns grain into
    dabs with clean edges."""
    r = r * K
    n = int(math.ceil(r * 1.5))
    y, x = np.mgrid[-n:n + 1, -n:n + 1].astype(F)
    g = np.exp(-(x * x + y * y) / (2 * (r / 2) ** 2))
    th = np.arctan2(y, x)
    g0 = a if guide is None else guide
    a, g0 = a.astype(F), g0.astype(F)
    mean = float(g0.mean())
    g0 = g0 - mean
    fa = sfft.rfft2(a, **FFT)
    fg = sfft.rfft2(g0, **FFT)
    fgg = sfft.rfft2(g0 * g0, **FFT)
    num, den = 0, 0
    scale = None
    for k in range(sectors):
        d = np.angle(np.exp(1j * (th - k / sectors * TAU)))
        w = g * np.exp(-(d / (TAU / sectors * 0.55)) ** 2)
        w[n, n] = g[n, n]
        w = w / w.sum()
        ker = np.zeros((S, S), F)
        ker[:2 * n + 1, :2 * n + 1] = w
        ker = np.roll(ker, (-n, -n), (0, 1))
        fk = sfft.rfft2(ker, **FFT)
        m = sfft.irfft2(fa * fk, s=(S, S), **FFT)
        mg = sfft.irfft2(fg * fk, s=(S, S), **FFT)
        v = np.maximum(sfft.irfft2(fgg * fk, s=(S, S), **FFT) - mg * mg, 0)
        if scale is None:
            scale = max(float(np.sqrt(v.mean())), 1e-6)
        c = 1.0 / (1e-3 + (np.sqrt(v) / scale)) ** sharp
        num = num + m * c
        den = den + c
    return (num / den).astype(F)


def dabs(rng, pts, size, angle, amount=1.0, bristle=0.35, edge=0.22, T=None, opacity=1.0, value=None, curl=0.0):
    """Flat brush dabs laid over one another; each has its own tone. Returns a -1..1 paint layer."""
    A = np.zeros((S, S), F) if T is None else T
    for i, (x, y) in enumerate(pts):
        L, W = size(i) if callable(size) else size
        a = angle(x, y) if callable(angle) else angle
        p = Patch(x, y, a, L, W + abs(curl) * L)
        n = line_noise(rng)
        v = p.v - curl * (p.u / L) ** 2 * L
        vv = v / (W / 2)
        ends = 1 - sstep(1 - edge - 0.12, 1.0, np.abs(p.u) / (L / 2) + 0.16 * n(v * 0.55 + 7))
        side = 1 - sstep(1 - edge, 1.0, np.abs(vv) + 0.06 * n(p.u * 0.12 + 31))
        m = ends * side * opacity * (1 - bristle * (0.5 + 0.5 * n(v * 0.9 + 3)) * sstep(-0.2, 1.0, p.u / (L / 2)))
        t = (rng.uniform(-1, 1) if value is None else value(x, y, i)) * amount
        A[p.ix] = A[p.ix] * (1 - m) + t * m
    return A


def grooves(rng, pts, size, angle, depth, H, wander=0.0, lip=0.0, over=False):
    """Chisel or gouge strokes: a tapered V with one steep side, cut into H."""
    M = np.zeros((S, S), F)
    for i, (x, y) in enumerate(pts):
        L, W = size(i) if callable(size) else size
        a = angle(x, y) if callable(angle) else angle
        p = Patch(x, y, a, L, W * 2.4 + wander * 2)
        n = line_noise(rng)
        v = p.v + wander * n(p.u / max(L, 1) * 3 + 5)
        t = np.clip(1 - np.abs(p.u) / (L / 2), 0, 1)
        w = W / 2 * np.minimum(1, t * 3.2) ** 0.6 + 1e-3
        q = v / w
        prof = np.where(q < 0, np.clip(1 + q, 0, 1), np.clip(1 - q * 2.6, 0, 1))
        prof = prof * prof * (3 - 2 * prof)
        d = depth * rng.uniform(0.55, 1.0) * prof * np.minimum(1, t * 3)
        ridge = lip * depth * np.exp(-((q - 0.75) / 0.35) ** 2) * np.minimum(1, t * 3) if lip else 0
        H[p.ix] = np.minimum(H[p.ix], H[p.ix] - d) + ridge
        M[p.ix] = np.maximum(M[p.ix], prof * np.minimum(1, t * 3))
    return H, M


def crack_path(rng, x, y, a, n, step, turn=0.35, drift=0.0):
    P = [(x, y)]
    for _ in range(n):
        a += rng.normal() * turn + drift
        x += math.cos(a) * step
        y += math.sin(a) * step
        P.append((x, y))
    return P, a


def draw_lines(paths, width, taper=True, M=None):
    """Distance-based hairlines along polylines. width in pixels. Returns 0..1 coverage and signed side."""
    A = np.zeros((S, S), F) if M is None else M
    for P in paths:
        n = len(P) - 1
        for i in range(n):
            (x0, y0), (x1, y1) = P[i], P[i + 1]
            L = math.hypot(x1 - x0, y1 - y0)
            if L < 1e-3:
                continue
            f0, f1 = (1 - i / n, 1 - (i + 1) / n) if taper else (1, 1)
            w = width if np.isscalar(width) else width(i / n)
            p = Patch((x0 + x1) / 2, (y0 + y1) / 2, math.atan2(y1 - y0, x1 - x0), L + w * 4, w * 4)
            t = np.clip(p.u / L + 0.5, 0, 1)
            d = np.hypot(p.u - (t - 0.5) * L, p.v)
            ww = w * (0.35 + 0.65 * (f0 + (f1 - f0) * t))
            m = np.clip(1 - d / np.maximum(ww, 0.3), 0, 1)
            m = m * m * (3 - 2 * m)
            A[p.ix] = np.maximum(A[p.ix], m)
    return A


def warp(a, du, dv, order=1):
    """Look a wrapping picture up through a displacement (in finished pixels)."""
    return ndi.map_coordinates(a, [(V + dv) * K, (U + du) * K], order=order, mode='grid-wrap').astype(F)


def normal_from(H, strength):
    """H in finished pixels of height. Returns nx, ny (y up, OpenGL)."""
    h = H * K
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    nx, ny = -gx * strength, gy * strength
    l = np.sqrt(nx * nx + ny * ny + 1)
    return nx / l, ny / l


def cavity(H, radii=(3, 9, 24), gains=(1.0, 0.9, 0.7), strength=0.12):
    """1 on open ground, falling off in hollows."""
    o = 0
    for r, g in zip(radii, gains):
        o = o + g * np.maximum(blur(H, r) - H, 0) / (r ** 0.5)
    return np.clip(1 - o * strength * 3, 0, 1)


def edges(H, r=2.5, gain=0.5):
    """Convex ridges, where paint wears thin and light catches."""
    return np.clip((H - blur(H, r)) * gain, 0, 1)


def down(a):
    """Canvas to finished size."""
    k = int(K)
    return a.reshape(FINAL, k, FINAL, k).mean((1, 3)) if k > 1 else a


def save(name, H, tone, hue, rough, bump=1.0, occ=None, light=0.05, ridge=0.16, cav=0.30, cav_strength=0.12, ridge_r=2.5, ridge_gain=0.5, tone_gain=1.0, radii=(3, 9, 24)):
    """Finish a tile: normals and cavities from the height, painted light on ridges and shade in the
    hollows, then the two JPEGs."""
    H = H.astype(F)
    nx, ny = normal_from(H, bump)
    o = cavity(H, radii=radii, strength=cav_strength) if occ is None else occ
    e = edges(H, ridge_r, ridge_gain)
    r = 0.5 + tone * tone_gain + ridge * e - cav * (1 - o) + light * ny
    n = np.stack([down(nx) * 0.5 + 0.5, down(ny) * 0.5 + 0.5, down(o)], -1)
    c = np.stack([down(np.clip(r, 0, 1)), down(np.clip(hue, 0, 1)), down(np.clip(rough, 0, 1))], -1)
    for suf, im in (('n', n), ('c', c)):
        a = np.clip(im * 255 + 0.5, 0, 255).astype(np.uint8)
        path = os.path.join(OUT, "%s_%s.jpg" % (name, suf))
        out = io.BytesIO()
        Image.fromarray(a).save(out, format='JPEG', quality=91, subsampling=0, optimize=True)
        overwrite(path, out.getvalue())
    lum = down(np.clip(r, 0, 1))
    print("%-8s bright mean %.3f sd %.3f min %.2f max %.2f | slope sd %.3f | cavity mean %.3f | rough %.2f | seam %.4f / %.4f" % (
        name, lum.mean(), lum.std(), lum.min(), lum.max(), float(np.sqrt((down(nx) ** 2 + down(ny) ** 2).mean())), float(o.mean()), float(np.mean(rough)),
        float(np.abs(lum[0] - lum[-1]).mean()), float(np.abs(lum[1:] - lum[:-1]).mean())))
    sys.stdout.flush()


def scrapes(rng, pts, size, angle, depth, H, bristle=0.5, hard=0.16):
    """Flat chisel drags: shallow, broad, with a crisp near edge, a soft far edge and tooth lines
    along the stroke."""
    M = np.zeros((S, S), F)
    for i, (x, y) in enumerate(pts):
        L, W = size(i) if callable(size) else size
        a = angle(x, y) if callable(angle) else angle
        p = Patch(x, y, a, L, W * 1.3)
        n = line_noise(rng)
        q = p.v / (W / 2) + 0.12 * n(p.u * 0.06 + 11)
        near = sstep(-1.0, -1.0 + hard, q)
        far = 1 - sstep(0.1, 1.0, q)
        t = p.u / (L / 2) + 0.18 * n(p.v * 0.35 + 3)
        ends = sstep(-1.0, -0.72, t) * (1 - sstep(0.25, 1.0, t))
        m = near * far * ends
        d = depth * rng.uniform(0.6, 1.0) * m * (1 + bristle * 0.5 * n(p.v * 0.6 + 40))
        H[p.ix] -= d
        M[p.ix] = np.maximum(M[p.ix], m)
    return H, M


def tooling(rng, runs, H, depth, way, count=(4, 9), size=((70, 130), (15, 25)), curve=1.0, cross=0.0):
    """Droved work: runs of parallel gouge strokes laid side by side, meeting in crisp little ridges.
    Returns the new height and a mask of the worked ground."""
    A = np.full((S, S), 1.0, F)
    for x, y in runs:
        a = way(x, y) + (cross if rng.random() < 0.3 else 0) + rng.normal() * 0.15
        k = rng.integers(*count)
        W = rng.uniform(*size[1])
        slip = rng.normal() * 0.25
        for j in range(k):
            o = (j - (k - 1) / 2) * W * 0.80
            q = rng.normal() * W * 0.45 + slip * o
            L = rng.uniform(*size[0])
            w = W * rng.uniform(0.85, 1.2)
            px, py = x - math.sin(a) * o + math.cos(a) * q, y + math.cos(a) * o + math.sin(a) * q
            p = Patch(px, py, a + rng.normal() * 0.05, L * 1.1, w * 1.7)
            n = line_noise(rng, 24)
            t = p.u / (L / 2)
            v = p.v / (w / 2) + 0.16 * n(p.u * 0.05 + 4)
            h = v * v + np.where(t < 0, (np.abs(t) / 1.0) ** 5, np.abs(t) ** 2.2) + rng.uniform(-0.1, 0.25)
            A[p.ix] = np.minimum(A[p.ix], h)
    M = np.clip(1 - A, 0, 1.2)
    return H - depth * M ** curve, np.clip(M * 1.4, 0, 1)


def craze(rng, n, step=3.0, reach=(30, 170), bend=0.10, branch=0.8, gap=3, starts=None):
    """Glaze and mud cracks: each line runs until it meets another, new ones start square off old ones.
    Returns polylines."""
    G = FINAL // 2
    occ = np.zeros((G, G), bool)
    paths, pool = [], []
    for i in range(n):
        if pool and rng.random() < branch:
            x, y, a = pool[rng.integers(len(pool))]
            a += rng.choice([-1, 1]) * (math.pi / 2 + rng.normal() * 0.25)
        else:
            x, y = rng.uniform(0, FINAL, 2)
            a = rng.uniform(0, TAU)
            if occ[int(y / 2) % G, int(x / 2) % G]:
                continue
        P = [(x, y)]
        L = rng.uniform(*reach)
        own = []
        wob = rng.normal() * bend * 0.3
        for k in range(int(L / step)):
            a += rng.normal() * bend + wob
            x += math.cos(a) * step
            y += math.sin(a) * step
            c = (int(y / 2) % G, int(x / 2) % G)
            P.append((x, y))
            if k * step > gap * 2 and occ[c] and c not in own[-6:]:
                break
            own.append(c)
        for c in own:
            occ[c] = True
        if len(P) > 4:
            paths.append(P)
            for q in range(2, len(P) - 1, 3):
                pool.append((P[q][0], P[q][1], math.atan2(P[q][1] - P[q - 1][1], P[q][0] - P[q - 1][0])))
    return paths


def ragged(rng, n=18, rough=0.22, bites=2):
    """Outline of a broken flake: distance factor as a function of angle, straight runs between corners,
    a few conchoidal bites."""
    r = 1 + rng.uniform(-rough, rough, n)
    for _ in range(bites):
        r[rng.integers(n)] *= rng.uniform(0.62, 0.82)
    x = (np.arange(n) + rng.uniform(-0.38, 0.38, n)) / n * TAU
    x, r = np.concatenate([x - TAU, x, x + TAU]), np.concatenate([r, r, r])
    # corner points joined by straight lines, sampled finely
    px, py = np.cos(x) * r, np.sin(x) * r
    t = np.linspace(0, 1, 9)[:-1]
    X = np.concatenate([px[i] + (px[i + 1] - px[i]) * t for i in range(len(px) - 1)])
    Y = np.concatenate([py[i] + (py[i + 1] - py[i]) * t for i in range(len(py) - 1)])
    A = np.unwrap(np.arctan2(Y, X))
    R = np.hypot(X, Y)
    o = np.argsort(A)
    A, R = A[o], R[o]
    A = A - TAU * round(float(A.mean()) / TAU)
    return lambda th: np.interp(th, A, R).astype(F)


def flakes(rng, pts, size, angle, step, H=None, tilt=1.0, lip=(3.0, 8.0), rough=0.22, corners=18, fray=0.02, leaves=2):
    """Leaves of split stone lying on one another. Each is a flat, ragged plate; its rim breaks down
    in a few thin steps. Returns height, number of the leaf on top, and the distance in from its rim."""
    A = np.zeros((S, S), F) if H is None else H
    I = np.zeros((S, S), np.int32)
    D = np.full((S, S), 60.0, F)
    for i, (x, y) in enumerate(pts):
        L, W = size(i) if callable(size) else size
        a = angle(x, y) if callable(angle) else angle
        p = Patch(x, y, a, L * 1.5, W * 1.5)
        f, n = ragged(rng, corners, rough), line_noise(rng, 40)
        th = np.arctan2(p.v / W, p.u / L)
        rr = np.hypot(p.u / (L / 2), p.v / (W / 2))
        lim = f(th) * (1 + fray * n(th * 14 + 20) + fray * 0.5 * n(th * 37 + 3))
        e = (lim - rr) * min(L, W) / 2                 # pixels in from the rim, roughly
        lift = 0.0
        o = 0.0
        for k in range(leaves):
            lift = lift + sstep(-0.6, 0.8, e - o) / leaves
            o = o + rng.uniform(*lip) * (0.6 + 0.4 * n(th * 6 + 11 * k)) * np.clip(1.4 * n(th * 2.2 + 5 * k + 1) + 0.5, 0, 1)
        h0 = rng.uniform(0.55, 1.0) * step
        t1, t2 = rng.uniform(-1, 1, 2) * tilt
        top = A[p.ix].mean() * 0.35 + h0 + t1 * p.u / L + t2 * p.v / W
        m = e > -0.6
        new = A[p.ix] * (1 - lift) + (np.maximum(top, A[p.ix] * 0.45 + h0 * 0.55)) * lift
        A[p.ix] = np.where(m, new, A[p.ix])
        I[p.ix] = np.where(e > 0, i, I[p.ix])
        D[p.ix] = np.where(e > 0, e, np.minimum(D[p.ix], np.maximum(-e, 0) + 60 * (e < -12)))
    return A, I, D


def cells(pts, reach, jitter=None):
    """Distances to the nearest and second nearest point, and which point is nearest."""
    F1 = np.full((S, S), 1e6, F)
    F2 = np.full((S, S), 1e6, F)
    I = np.zeros((S, S), np.int32)
    for i, (x, y) in enumerate(pts):
        p = Patch(x, y, 0, reach * 2, reach * 2)
        d = np.hypot(p.u, p.v)
        a, b = F1[p.ix], F2[p.ix]
        m = d < a
        F2[p.ix] = np.where(m, a, np.minimum(b, d))
        F1[p.ix] = np.where(m, d, a)
        I[p.ix] = np.where(m, i, I[p.ix])
    return F1, F2, I


@numba.njit(cache=True, parallel=True, fastmath=True)
def _blocks(X, Y, px, py, ca, sa, asp, R):
    h, w = X.shape
    n = len(px)
    I = np.zeros((h, w), np.int32)
    J = np.zeros((h, w), np.int32)
    D = np.zeros((h, w), np.float32)
    for i in numba.prange(h):
        for j in range(w):
            b1 = b2 = 1e18
            k1 = k2 = 0
            u1 = v1 = u2 = v2 = 0.0
            for k in range(n):
                dx = X[i, j] - px[k]
                dy = Y[i, j] - py[k]
                dx -= R * math.floor(dx / R + 0.5)
                dy -= R * math.floor(dy / R + 0.5)
                u = (dx * ca + dy * sa) / asp
                v = -dx * sa + dy * ca
                d = u * u + v * v
                if d < b1:
                    b2, k2, u2, v2 = b1, k1, u1, v1
                    b1, k1, u1, v1 = d, k, u, v
                elif d < b2:
                    b2, k2, u2, v2 = d, k, u, v
            I[i, j], J[i, j] = k1, k2
            ex, ey = u1 - u2, v1 - v2                 # from one seed to the other, in stretched space
            L = math.sqrt(ex * ex + ey * ey) + 1e-9
            # distance to the line half way between, measured back in the picture
            t = ((u1 + u2) * 0.5 * ex + (v1 + v2) * 0.5 * ey) / L
            g = math.sqrt((ex / asp) ** 2 + ey * ey) / L
            D[i, j] = abs(t) / max(g, 1e-6)
    return I, J, D


def blocks(pts, angle=0.0, aspect=1.0, du=0.0, dv=0.0):
    """Break the tile into blocks with straight joints. Returns the block at each pixel, its neighbour
    over the nearest joint, and the distance to that joint."""
    P = np.asarray(pts, np.float64)
    return _blocks((U + du).astype(np.float64), (V + dv).astype(np.float64), P[:, 0], P[:, 1], math.cos(angle), math.sin(angle), float(aspect), float(FINAL))


def rel(pts, I):
    """Offset of every pixel from the centre of its block, wrapping."""
    P = np.asarray(pts, F)
    dx, dy = U - P[I, 0], V - P[I, 1]
    return dx - FINAL * np.floor(dx / FINAL + 0.5), dy - FINAL * np.floor(dy / FINAL + 0.5)


def facets(rng, pts, I, planes=3, tilt=1.0, reach=80.0, drop=2.0):
    """Each block dressed to a few flat planes: the lowest of them wins, so they meet in ridges."""
    n = len(pts)
    x, y = rel(pts, I)
    A = None
    for k in range(planes):
        a, m = rng.uniform(0, TAU, n).astype(F), (rng.uniform(0.15, 1.0, n) * tilt).astype(F)
        h = (rng.uniform(0, 1, n) * drop).astype(F)
        z = h[I] + (x * np.cos(a)[I] + y * np.sin(a)[I]) / reach * m[I]
        A = z if A is None else np.minimum(A, z)
    return A


def dents(rng, pts, size, depth, H, angle=None, rim=0.0, soft=1.7):
    """Hammer blows: shallow bowls that overlap here and there and leave flats between."""
    A = np.zeros((S, S), F)
    for i, (x, y) in enumerate(pts):
        L, W = size(i) if callable(size) else size
        a = rng.uniform(0, math.pi) if angle is None else angle(x, y)
        p = Patch(x, y, a, L * 1.35, W * 1.35)
        q = np.hypot(p.u / (L / 2), p.v / (W / 2))
        d = depth * rng.uniform(0.45, 1.0)
        b = -d * np.clip(1 - q * q, 0, 1) ** soft + d * rim * np.exp(-((q - 1.06) / 0.10) ** 2)
        k = np.clip(1.25 - q, 0, 1) * 4
        k = np.clip(k, 0, 1)
        A[p.ix] = A[p.ix] * (1 - k * 0.72) + b
    return H + A, np.clip(-A / depth, 0, 1)


def bloom(rng, field, lo, hi, seed=0, grain=0.5):
    """Growth such as rust or moss: a soft field broken into ragged islands and freckles."""
    a = pfbm(26, 26, seed + 1, 3)
    b = pfbm(70, 70, seed + 2, 2)
    g = field + grain * (0.55 * a + 0.35 * b) * (hi - lo) * 2.2
    return sstep(lo, hi, g)


def pits(rng, centres, per, spread, radius, H, depth=0.5):
    """Families of small broken hollows, never round."""
    for x, y in centres:
        for _ in range(rng.integers(*per)):
            r = rng.uniform(*radius)
            p = Patch(x + rng.normal() * spread, y + rng.normal() * spread * 0.8, rng.uniform(0, 3), r * 4.2, r * 3.0)
            n = line_noise(rng, 16)
            th = np.arctan2(p.v, p.u)
            e = 1 + 0.32 * n(th * 1.6 + 8)
            q = np.clip(1.15 - np.hypot(p.u / (r * 1.5), p.v / r) * e, 0, 1)
            H[p.ix] -= sstep(0, 0.55, q) * r * depth
    return H


# ------------------------------------------------------------------------------------------ looking

BASE = {'stone': '#8d8a94', 'brick': '#a5583f', 'wood': '#7d5232', 'plaster': '#e3cfa9', 'clay': '#a8492f', 'slate': '#4c566e', 'iron': '#46434f',
        'hay': '#d2a552', 'cloth': '#8c4038', 'ice': '#8fd4f0', 'snow': '#eef2ff', 'rock': '#7f7f8e', 'grass': '#8f8f58', 'dirt': '#5b4a3e'}


# the game's own pairs of colours (linear) and strength of relief, see src/render/blocks.js
PAIR = {'stone': ((0.285, 0.275, 0.315), (0.36, 0.315, 0.29), 0.85), 'brick': ((0.36, 0.145, 0.095), (0.25, 0.115, 0.10), 0.8),
        'wood': ((0.285, 0.165, 0.088), (0.36, 0.235, 0.135), 0.85), 'plaster': ((0.70, 0.59, 0.44), (0.60, 0.46, 0.34), 0.6),
        'clay': ((0.42, 0.125, 0.062), (0.33, 0.150, 0.105), 0.8), 'slate': ((0.130, 0.150, 0.225), (0.180, 0.165, 0.210), 0.9),
        'iron': ((0.100, 0.096, 0.112), (0.230, 0.110, 0.060), 0.8), 'hay': ((0.54, 0.38, 0.135), (0.43, 0.285, 0.105), 1.0),
        'snow': ((0.86, 0.895, 0.96), (0.80, 0.85, 0.95), 0.6), 'cloth': ((0.50, 0.050, 0.045), (0.34, 0.035, 0.045), 0.5),
        'ice': ((0.36, 0.63, 0.78), (0.62, 0.84, 0.93), 0.5)}


def lin(h):
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def lit(name, reps=3, size=900, az=205, el=26, zoom=None, spec=None, bump=1.0):
    """Tile it reps x reps and light it from one low side (az: compass angle in the picture)."""
    n = Image.open(os.path.join(OUT, name + "_n.jpg")).convert('RGB')
    c = Image.open(os.path.join(OUT, name + "_c.jpg")).convert('RGB')
    if zoom:
        x, y, w = zoom
        n, c = (np.roll(np.asarray(i), (-y, -x), (0, 1))[:w, :w] for i in (n, c))
        n, c = (Image.fromarray(i).resize((size, size), Image.BICUBIC) for i in (n, c))
    else:
        k = size // reps
        n, c = (np.tile(np.asarray(i.resize((k, k), Image.LANCZOS)), (reps, reps, 1)) for i in (n, c))
    n, c = np.asarray(n, F) / 255, np.asarray(c, F) / 255
    if name in PAIR:
        bump = bump * PAIR[name][2]
    nx, ny = (n[..., 0] * 2 - 1) * bump, (n[..., 1] * 2 - 1) * bump
    nz = np.sqrt(np.clip(1 - nx * nx - ny * ny, 0.02, 1))
    a, e = math.radians(az), math.radians(el)
    L = [math.cos(a) * math.cos(e), -math.sin(a) * math.cos(e), math.sin(e)]
    d = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
    base = lin(BASE[name]).astype(F) * (0.42 + c[..., :1] * 1.16)
    warm, cool = np.array([1.18, 1.0, 0.78], F), np.array([0.86, 0.97, 1.16], F)
    base = base * (cool + (warm - cool) * c[..., 1:2])
    if name in PAIR:
        A, B = np.array(PAIR[name][0], F), np.array(PAIR[name][1], F)
        base = (A + (B - A) * np.clip((c[..., 1:2] - 0.5) * 1.1 + 0.26, 0, 1)) * (0.42 + c[..., :1] * 1.16)
    occ = 0.3 + 0.7 * n[..., 2:3]
    H = np.array([L[0], L[1], L[2] + 1.0])
    H = H / np.linalg.norm(H)
    g = np.clip(nx * float(H[0]) + ny * float(H[1]) + nz * float(H[2]), 0, 1)
    sh = np.clip(2 / np.maximum(c[..., 2], 0.12) ** 4 - 2, 1, 400)
    sp = g ** sh * (sh + 8) / 40 * d * (0.04 if spec is None else spec)
    sun, sky = np.array([1.0, 0.77, 0.48], F) * 3.3, np.array([0.40, 0.52, 0.90], F) * 0.62
    col = base * (sun * d[..., None] + sky * occ * (0.75 + 0.25 * ny[..., None])) + sp[..., None] * sun
    flat = lin(BASE[name]) * (sun * L[2] + sky * 0.75)        # expose so that plain ground sits well inside the range
    col = col * (0.42 / float(flat.max())) ** 0.75
    return Image.fromarray((srgb(col) * 255).astype(np.uint8))


def show(name, zoom=(200, 260, 420), size=900, bump=1.0):
    """Side by side: the 3x3 tiling, and a close crop at more than life size."""
    a, b = lit(name, size=size, bump=bump), lit(name, size=size, zoom=zoom, bump=bump)
    im = Image.new('RGB', (size * 2 + 12, size), (20, 20, 26))
    im.paste(a, (0, 0))
    im.paste(b, (size + 12, 0))
    p = os.path.join(SHOTS, "tex_%s.jpg" % name)
    im.save(p, quality=90)
    return p
