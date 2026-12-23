# The fourteen material tiles of the valley. python kit_tiles.py [names...]
import sys
import time

from scipy.interpolate import LinearNDInterpolator

from kit_tilelib import *

TILES = {}


def tile(fn):
    TILES[fn.__name__] = fn
    return fn


def patches(rng, n, spread=0.35, base=0.0):
    """Regions that share a tool direction. Returns angle(x, y)."""
    P = scatter(rng, n)
    A = base + rng.normal(size=n) * spread

    def f(x, y):
        d = np.abs(P - [x, y])
        d = np.minimum(d, FINAL - d)
        return A[(d ** 2).sum(1).argmin()] + rng.normal() * 0.06
    return f


def crumple(rng, nx, ny, warp=0.0, jitter=0.46, seed=1):
    """A sheet folded along straight lines: flat planes between scattered points, the way stone breaks
    under the point. Seamless, about -1..1."""
    i, j = np.meshgrid(np.arange(nx), np.arange(ny))
    p = np.stack([(i + 0.5 * (j % 2) + rng.uniform(-jitter, jitter, i.shape)) / nx, (j + rng.uniform(-jitter, jitter, i.shape)) / ny], -1).reshape(-1, 2) % 1
    h = rng.uniform(-1, 1, len(p))
    P, Z = np.concatenate([p + [a, b] for a in (-1, 0, 1) for b in (-1, 0, 1)]), np.tile(h, 9)
    m = 2.4 / min(nx, ny)
    k = np.all((P > -m) & (P < 1 + m), axis=1)
    x, y = U / FINAL, V / FINAL
    if warp:
        x, y = x + warp / FINAL * pnoise(6, 6, seed * 7 + 1), y + warp / FINAL * pnoise(6, 6, seed * 7 + 2)
    f = LinearNDInterpolator(P[k], Z[k])
    return np.concatenate([f(x[r:r + 128], y[r:r + 128]) for r in range(0, S, 128)]).astype(F)


def chips(rng, pts, size, angle, depth, H, rough=0.24):
    """Shards knocked off: each leaves a flat, ragged scar that bites in at one end and runs out at the other."""
    M = np.zeros((S, S), F)
    for i, (x, y) in enumerate(pts):
        L, W = size(i) if callable(size) else size
        p = Patch(x, y, angle(x, y) if callable(angle) else angle, L * 1.5, W * 1.5)
        f, n = ragged(rng, int(rng.integers(10, 16)), rough, 0), line_noise(rng, 48)
        th = np.arctan2(p.v / W, p.u / L)
        e = (f(th) * (1 + 0.045 * n(th * 4 + 9) + 0.018 * n(th * 13 + 30)) - np.hypot(p.u / (L / 2), p.v / (W / 2))) * min(L, W) / 2
        old = H[p.ix]
        if not (e > 0).any():
            continue
        d = depth * rng.uniform(0.55, 1.0) * min(1.0, W / 60)
        plane = float(np.median(old[e > 0])) - d * (0.35 + 1.5 * p.u / L) + d * rng.uniform(-0.8, 0.8) * p.v / W
        new = np.minimum(old, mix(old, plane, np.clip(e / (2.0 + 0.045 * min(L, W)), 0, 1) ** 0.8))
        H[p.ix] = new
        M[p.ix] = np.maximum(M[p.ix], np.clip((old - new) / d * 4, 0, 1))
    return H, M


def facing(H, k):
    """Which way each plane leans, as flat light and dark: -1 turned down, 1 turned up."""
    return np.tanh(normal_from(H, 1.0)[1] / k)


@tile
def stone(rng):
    # Dressed stone: calm planes that meet in worn ridges, smaller ones where the mason worked harder,
    # scars of knocked-off shards, short pecks of the point leaning one way, a few cracks.
    way = patches(rng, 7, 0.30, -0.80)
    A, B = crumple(rng, 6, 9, 14, seed=3), crumple(rng, 15, 23, 6, seed=5)
    worked = sstep(-0.10, 0.28, pfbm(3, 4, 9, 2))
    H = 9.5 * A + 4.0 * B * (0.30 + 0.70 * worked)
    H = blur(H, 0.8)
    fa, fb = facing(blur(A, 1.2), 0.010), facing(blur(B, 1.0), 0.035)
    H, Sc = chips(rng, scatter(rng, 27), lambda i: (rng.uniform(50, 165), rng.uniform(40, 100)), way, 4.6, H, 0.13)
    P = [q for q in grid_points(rng, 26, 40, 1.5) if worked[int(q[1] * K) % S, int(q[0] * K) % S] > rng.uniform(0.45, 1.6)]
    H, M = grooves(rng, P, lambda i: (rng.uniform(9, 30), rng.uniform(5.0, 9.5)), lambda x, y: way(x, y) + rng.normal() * 0.16, 1.7, H, wander=0.8)
    H = pits(rng, scatter(rng, 14), (2, 6), 24, (1.4, 4.6), H, 0.42)
    cr = []
    for x, y in scatter(rng, 4):
        q, a = crack_path(rng, x, y, rng.uniform(0, TAU), int(rng.integers(7, 14)), 17, 0.55)
        cr.append(q)
        if len(q) > 6:
            cr.append(crack_path(rng, *q[4], a + rng.choice([-1, 1]) * 0.9, 4, 13, 0.4)[0])
    C = draw_lines(cr, 2.3)
    H -= C * 2.2
    wash = kuwahara(0.62 * pfbm(5, 6, 21, 3) + 0.50 * pfbm(15, 17, 23, 2), 6.5)
    paint = dabs(rng, grid_points(rng, 12, 14), lambda i: (rng.uniform(90, 210), rng.uniform(44, 96)), way, bristle=0.12, edge=0.45)
    tone = 0.056 * fa + 0.036 * fb * (0.3 + 0.7 * worked) + 0.125 * wash + 0.026 * paint + 0.050 * Sc - 0.060 * M - 0.09 * C
    hue = 0.5 + 0.36 * pfbm(3, 3, 41, 3) + 0.22 * wash + 0.05 * fa + 0.10 * Sc
    rough = 0.84 - 0.12 * edges(H, 4, 0.4) + 0.06 * Sc + 0.04 * paint
    save('stone', H, tone, hue, rough, bump=0.62, ridge=0.32, cav=0.30, ridge_r=3.2, light=0.03, tone_gain=1.45)


@tile
def wood(rng):
    # Painted straight first, then bent round the knots.
    H, _ = cuts(rng, grid_points(rng, 5, 11), lambda i: (rng.uniform(260, 420), rng.uniform(100, 150)), 2.6, lambda x, y: rng.normal() * 0.05, height=1.2, tilt=2.5, power=2.2)
    H = blur(H, 1.2)
    row = line_noise(rng, 23)
    band = row(V / FINAL * 23) * 0.6 + line_noise(rng, 61)(V / FINAL * 61) * 0.4
    H += band * 0.8
    H, G1 = grooves(rng, grid_points(rng, 9, 30, 1.0), lambda i: (rng.uniform(170, 460), rng.uniform(4, 10)), lambda x, y: rng.normal() * 0.012, 2.3, H, wander=2.2)
    H, G2 = grooves(rng, grid_points(rng, 16, 60, 1.0), lambda i: (rng.uniform(70, 220), rng.uniform(2.2, 4.0)), lambda x, y: rng.normal() * 0.02, 0.9, H, wander=1.2)
    H, G3 = grooves(rng, scatter(rng, 7), lambda i: (rng.uniform(120, 260), rng.uniform(6, 10)), lambda x, y: rng.normal() * 0.02, 4.6, H, wander=3.0)
    fib = dabs(rng, grid_points(rng, 9, 70, 1.0), lambda i: (rng.uniform(120, 330), rng.uniform(5, 13)), lambda x, y: rng.normal() * 0.012, bristle=0.7)
    broad = dabs(rng, grid_points(rng, 6, 16, 1.0), lambda i: (rng.uniform(220, 460), rng.uniform(30, 64)), lambda x, y: rng.normal() * 0.02, bristle=0.6)
    tone = 0.055 * band + 0.050 * fib + 0.050 * broad - 0.085 * G1 - 0.05 * G2 - 0.15 * G3
    hue = 0.52 + 0.20 * blur(band, 2) + 0.16 * broad + 0.10 * pfbm(3, 4, 5, 2)
    dy = 9.0 * pnoise(2, 3, 71) + 5.0 * pnoise(4, 5, 73)
    KN = []
    for x, y in scatter(rng, 5):
        r = rng.uniform(13, 27)
        KN.append((x, y, r))
        dx = (U - x + FINAL / 2) % FINAL - FINAL / 2
        t = (V + dy - y + FINAL / 2) % FINAL - FINAL / 2
        g = np.exp(-np.abs(dx / (2.6 * r)) ** 1.7) * np.exp(-(t / (6.0 * r)) ** 2)
        push = 1.25 * r * g
        dy = dy + t * (np.abs(t) + 0.22 * r) / (np.abs(t) + 0.22 * r + push) - t
    H, tone, hue = (warp(a, 0, dy) for a in (H, tone, hue))
    for x, y, r in KN:
        p = Patch(x, y - 0.0, rng.normal() * 0.2, r * 4.6, r * 3.4)
        n = line_noise(rng, 20)
        th = np.arctan2(p.v, p.u)
        d = np.hypot(p.u / 1.25, p.v) * (1 + 0.09 * n(th * 2.2 + 9))
        m = 1 - sstep(r * 0.86, r * 1.12, d)
        ring = np.cos(d / r * 11 + n(th * 1.1) * 1.2)
        dish = -2.2 * np.exp(-(d / (r * 0.42)) ** 2) + 1.3 * np.exp(-((d - r) / (r * 0.16)) ** 2)
        cr = np.clip(1 - np.abs(np.sin(th + n(d * 0.10) * 0.45 + r)) * d / 1.7, 0, 1) * (d < r * (0.45 + 0.25 * np.cos(th * 0.5 + r)))
        H[p.ix] = mix(H[p.ix], 1.2 + 0.45 * ring + dish - 2.4 * cr, m) + 1.4 * np.exp(-((d - r * 1.16) / (r * 0.18)) ** 2) * (1 - m)
        tone[p.ix] = mix(tone[p.ix], -0.10 + 0.045 * ring - 0.13 * np.exp(-(d / (r * 0.4)) ** 2) - 0.12 * cr, m)
        hue[p.ix] = mix(hue[p.ix], 0.66, m)
    fade = pfbm(3, 3, 19, 2)
    rough = 0.80 + 0.08 * fade - 0.12 * edges(H, 3, 0.5)
    save('wood', H, tone, hue, rough, bump=0.55, ridge=0.17, cav=0.40, light=0.05)


@tile
def plaster(rng):
    # Lime put on with a trowel: sweeps over sweeps, each leaving a burr at its edge.
    H = np.zeros((S, S), F)
    T = np.zeros((S, S), F)
    for i, (x, y) in enumerate(np.concatenate([grid_points(rng, 9, 11, 1.0), scatter(rng, 70)])):
        L, W = rng.uniform(170, 320), rng.uniform(58, 118)
        a, curl = rng.normal() * 0.7 + rng.choice([0.3, 2.6]), rng.uniform(-0.26, 0.26)
        p = Patch(x, y, a, L, W + abs(curl) * L * 0.6)
        n = line_noise(rng)
        v = p.v - curl * ((p.u / L) ** 2 - 0.08) * L
        q = v / (W / 2) + 0.05 * n(p.u * 0.05 + 3)
        t = p.u / (L / 2) + 0.10 * n(v * 0.10 + 9)
        m = sstep(-1.0, -0.80, q) * (1 - sstep(0.93, 1.0, q)) * sstep(-1.0, -0.55, t) * (1 - sstep(0.7, 1.0, t))
        lev = rng.uniform(-0.7, 0.9) + rng.uniform(-1.1, 1.1) * q + 0.13 * n(v * 0.55 + 20) + 0.07 * n(v * 1.6 + 44)
        H[p.ix] = mix(H[p.ix], lev, m) + 0.55 * np.exp(-((q - 0.95) / 0.05) ** 2) * sstep(-0.9, -0.3, t) * (1 - sstep(0.4, 0.95, t))
        T[p.ix] = mix(T[p.ix], rng.uniform(-1, 1) + 0.3 * n(v * 0.4 + 60), m * 0.85)
    H = blur(H, 0.7) + 1.2 * pfbm(3, 3, 8, 2)
    cr = []
    for x, y in scatter(rng, 6):
        a = rng.uniform(0, TAU)
        P, a2 = crack_path(rng, x, y, a, int(rng.integers(9, 17)), 13, 0.42)
        cr.append(P)
        for _ in range(rng.integers(1, 4)):
            q = P[rng.integers(2, len(P) - 1)]
            cr.append(crack_path(rng, q[0], q[1], a + rng.choice([-1, 1]) * rng.uniform(0.6, 1.3), int(rng.integers(3, 8)), 11, 0.45)[0])
    C = draw_lines(cr, 1.5)
    H -= 1.3 * C
    # flakes gone from the top coat
    fl = np.zeros((S, S), F)
    for x, y in scatter(rng, 4):
        r = rng.uniform(4, 9)
        p = Patch(x, y, rng.uniform(0, 3), r * 4, r * 3)
        n = line_noise(rng, 14)
        d = np.hypot(p.u / 1.35, p.v) * (1 + 0.30 * n(np.arctan2(p.v, p.u) * 2.2 + 7))
        fl[p.ix] = np.maximum(fl[p.ix], 1 - sstep(r * 0.88, r, d))
    H -= 1.9 * fl
    drip = dabs(rng, grid_points(rng, 9, 4, 1.0), lambda i: (rng.uniform(220, 420), rng.uniform(16, 60)), lambda x, y: math.pi / 2 + rng.normal() * 0.03, bristle=0.6)
    paint = dabs(rng, grid_points(rng, 11, 12, 1.0), lambda i: (rng.uniform(90, 200), rng.uniform(30, 70)), lambda x, y: rng.uniform(0, 3), bristle=0.6)
    tone = 0.046 * T + 0.012 * drip + 0.034 * paint - 0.11 * C - 0.05 * fl
    hue = 0.5 + 0.24 * pfbm(3, 3, 12, 2) + 0.03 * drip + 0.08 * T + 0.12 * fl
    save('plaster', tone_gain=1.55, H=H, tone=tone, hue=hue, rough= 0.90 - 0.04 * T, bump=0.62, ridge=0.10, cav=0.30, light=0.05)


@tile
def clay(rng):
    # Terracotta: wiped down the slope with wet hands (picture y), so the skin is smooth and softly waved;
    # clouds from the fire, sand torn out of the skin, chips that show the raw body, lime and soot.
    down_ = lambda x, y: math.pi / 2 + rng.normal() * 0.09
    H, I = cuts(rng, grid_points(rng, 11, 5, 1.0), lambda i: (rng.uniform(260, 460), rng.uniform(84, 140)), 3.4, down_, height=1.0, tilt=4.0, power=2.0)
    H = blur(H, 6.0)
    wipe = dabs(rng, grid_points(rng, 13, 7, 1.0), lambda i: (rng.uniform(150, 330), rng.uniform(40, 86)), down_, bristle=0.35, edge=0.45)
    H += 0.55 * blur2(wipe, 2.0, 7.0)
    H, Sc = chips(rng, scatter(rng, 26), lambda i: (rng.uniform(24, 84), rng.uniform(18, 54)), lambda x, y: rng.uniform(0, TAU), 3.4, H, 0.15)
    H = pits(rng, scatter(rng, 70), (1, 5), 24, (1.0, 3.4), H, 0.5)
    grit = np.zeros((S, S), F)
    for x, y in grid_points(rng, 22, 22, 1.5)[:160]:
        r = rng.uniform(1.6, 3.8)
        q = Patch(x, y, rng.uniform(0, 3), r * 3.0, r * 2.4)
        grit[q.ix] = np.maximum(grit[q.ix], np.clip(1 - np.hypot(q.u / (r * 1.4), q.v / (r * 1.1)), 0, 1) * r * 0.22)
    H += grit
    cr = [crack_path(rng, x, y, math.pi / 2 + rng.normal() * 0.8, int(rng.integers(6, 12)), 15, 0.5)[0] for x, y in scatter(rng, 5)]
    C = draw_lines(cr, 2.0)
    H -= 1.6 * C
    cloud = kuwahara(0.62 * pfbm(6, 5, 40, 3) + 0.42 * pfbm(15, 12, 43, 2), 6.5)
    lime = bloom(rng, pfbm(5, 5, 36, 3) + 0.10 * wipe, 0.16, 0.36, 90, 0.8)
    soot = bloom(rng, pfbm(6, 6, 39, 3), 0.24, 0.42, 91, 0.9) * (1 - lime)
    H += lime * 0.45 + soot * 0.5
    tone = 0.040 * wipe + 0.190 * cloud + 0.085 * Sc + 0.13 * lime - 0.11 * soot - 0.10 * C + 0.02 * np.clip(grit, 0, 1)
    hue = 0.42 - 0.75 * cloud + 0.45 * lime + 0.50 * soot - 0.30 * Sc
    save('clay', H, tone, hue, 0.80 + 0.10 * lime + 0.08 * Sc - 0.05 * wipe, bump=0.66, ridge=0.22, cav=0.30, ridge_r=3.2)


@tile
def slate(rng):
    # Split stone: ragged thin leaves lying on one another, all torn along one lie of the grain.
    d = 1.05
    way = lambda x, y: d + rng.normal() * 0.10
    pts = np.concatenate([grid_points(rng, 4, 4, 1.0), grid_points(rng, 5, 5, 1.0), scatter(rng, 14)])
    n = len(pts)
    H, I, D = flakes(rng, pts, lambda i: (rng.uniform(420, 640), rng.uniform(170, 290)) if i < 41 else (rng.uniform(120, 300), rng.uniform(50, 110)), way, 3.4, tilt=3.2, lip=(5.0, 15.0), rough=0.20, corners=22, leaves=3)
    H = H + 1.8 * pfbm(3, 3, 51, 2)
    H, G = grooves(rng, grid_points(rng, 10, 12, 1.0), lambda i: (rng.uniform(80, 300), rng.uniform(2.6, 5.0)), lambda x, y: d + rng.normal() * 0.045, 0.7, H, wander=2.4)
    H, G2 = grooves(rng, scatter(rng, 9), lambda i: (rng.uniform(50, 130), rng.uniform(4, 7)), lambda x, y: d + 1.45 + rng.normal() * 0.3, 1.5, H, wander=5.0)
    H = pits(rng, scatter(rng, 14), (1, 5), 18, (1.0, 2.6), H, 0.4)
    paint = dabs(rng, grid_points(rng, 12, 13, 1.0), lambda i: (rng.uniform(100, 260), rng.uniform(18, 42)), way, bristle=0.8)
    fine = dabs(rng, grid_points(rng, 22, 34, 1.0), lambda i: (rng.uniform(60, 170), rng.uniform(5, 11)), way, bristle=0.8)
    leaf = blur(rng.uniform(-1, 1, n).astype(F)[I], 0.8)
    rim = np.exp(-D / 9.0)
    rust = sstep(0.12, 0.42, pfbm(4, 4, 57, 3) + 0.22 * rim)
    tone = 0.070 * leaf + 0.055 * paint + 0.030 * fine - 0.05 * G - 0.08 * G2 + 0.035 * rim + 0.02 * rust
    hue = 0.40 + 0.20 * leaf + 0.14 * pfbm(3, 3, 58, 2) + 0.42 * rust + 0.06 * paint
    save('slate', H, tone, hue, 0.58 + 0.08 * paint + 0.18 * rust - 0.10 * edges(H, 2.5, 0.5), bump=0.66, ridge=0.22, cav=0.44, ridge_r=2.2, ridge_gain=0.7)


@tile
def snow(rng):
    # Wind-packed: long low swells, a brushed grain, crumbs and crystals. Almost nothing, but alive.
    a = -0.35
    way = lambda x, y: a + rng.normal() * 0.16
    big = pfbm(2, 2, 61, 2)
    H1, _ = cuts(rng, grid_points(rng, 7, 11, 1.0), lambda i: (rng.uniform(210, 380), rng.uniform(80, 130)), 2.6, way, height=0.8, tilt=2.0, power=2.0)
    H = 1.6 * big + blur(H1, 12) * 0.55
    H, M = scrapes(rng, grid_points(rng, 9, 13, 1.0), lambda i: (rng.uniform(90, 230), rng.uniform(16, 36)), way, 0.60, H, bristle=0.7, hard=0.35)
    H = blur(H, 1.4)
    crumbs = np.zeros((S, S), F)
    lee = pfbm(7, 7, 63, 2)
    for x, y in grid_points(rng, 40, 40, 1.4):
        if lee[int(y * K) % S, int(x * K) % S] < 0.16 + rng.uniform(0, 0.5):
            continue
        r = rng.uniform(1.2, 3.2) * (1.5 if rng.random() < 0.06 else 1)
        p = Patch(x, y, a + rng.normal() * 0.5, r * 4.4, r * 3.0)
        n = line_noise(rng, 12)
        q = np.clip(1 - np.hypot(p.u / (r * 1.8), p.v / (r * 1.0)) * (1 + 0.45 * n(np.arctan2(p.v, p.u) * 1.9 + 7)), 0, 1)
        crumbs[p.ix] = np.maximum(crumbs[p.ix], sstep(0, 0.9, q) * r * 0.20)
    H += blur(crumbs, 0.5)
    grain = ndi.gaussian_filter(np.random.default_rng(5).normal(size=(S, S)).astype(F), 1.3 * K, mode='wrap') * 1.3 * K * 3.5
    soft = ndi.gaussian_filter(np.random.default_rng(6).normal(size=(S, S)).astype(F), 4.0 * K, mode='wrap') * 4.0 * K * 3.5
    H += 0.045 * grain + 0.16 * soft
    paint = dabs(rng, grid_points(rng, 10, 13, 1.0), lambda i: (rng.uniform(120, 260), rng.uniform(26, 60)), way, bristle=0.6)
    tone = 0.012 * paint + 0.010 * grain * 0.6 - 0.010 * M + 0.016 * unit(H1)
    hue = 0.5 + 0.16 * big + 0.12 * paint + 0.05 * np.clip(crumbs, 0, 1)
    glint = sstep(1.9, 2.6, grain)
    save('snow', H, tone, hue, 0.80 + 0.06 * paint - 0.45 * glint, bump=0.52, ridge=0.05, cav=0.16, light=0.02, cav_strength=0.10)


@tile
def brick(rng):
    # Eight courses, four to a course, thrown in wooden moulds: nothing square, nothing twice.
    bh, bl = FINAL / 8, FINAL / 4
    mort = 9.0
    H = 0.55 * pfbm(24, 24, 71, 3) * 2.0 + 0.8 * pfbm(6, 8, 72, 2)
    grit = ndi.gaussian_filter(np.random.default_rng(9).normal(size=(S, S)).astype(F), 1.1 * K, mode='wrap') * 1.1 * K * 3.5
    H += 0.22 * grit
    tone = 0.10 + 0.03 * pfbm(8, 8, 73, 2) + 0.018 * grit
    hue = np.full((S, S), 0.30, F)
    rough = np.full((S, S), 0.95, F)
    B = np.zeros((S, S), F)
    skin, _ = cuts(rng, grid_points(rng, 18, 20, 1.0), lambda i: (rng.uniform(50, 100), rng.uniform(30, 52)), 1.0, lambda x, y: rng.normal() * 0.3, height=0.4, tilt=1.4, power=2.2)
    skin = blur(skin, 1.0)
    dab = dabs(rng, grid_points(rng, 20, 24, 1.0), lambda i: (rng.uniform(40, 110), rng.uniform(9, 20)), lambda x, y: rng.normal() * 0.15, bristle=0.8)
    for j in range(8):
        for i in range(4):
            cx, cy = (i + 0.5 + 0.5 * (j % 2)) * bl + rng.normal() * 2.2, (j + 0.5) * bh + rng.normal() * 1.4
            L, W = bl - mort - rng.uniform(0, 7), bh - mort - rng.uniform(0, 6)
            p = Patch(cx, cy, rng.normal() * 0.009, L + 8, W + 8)
            n1, n2 = line_noise(rng), line_noise(rng)
            hl = L / 2 + 1.8 * n1(p.v * 0.045 + 3) + 0.8 * n1(p.v * 0.2 + 31)
            hw = W / 2 + 1.8 * n2(p.u * 0.035 + 5) + 0.8 * n2(p.u * 0.16 + 37)
            r = rng.uniform(7, 13)
            qx, qy = np.abs(p.u) - hl + r, np.abs(p.v) - hw + r
            d = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r
            # corners knocked off
            if rng.random() < 0.55:
                sx, sy, dd = rng.choice([-1, 1]), rng.choice([-1, 1]), rng.uniform(8, 20)
                d = np.maximum(d, (sx * p.u / L * W * 1.2 + sy * p.v) * 0.76 - (W * 0.84 - dd) + 1.5 * n1(p.u * 0.2))
            m = 1 - sstep(-1.0, 1.0, d)
            dome = 6.4 * (1 - np.clip(1 + d / 11.0, 0, 1) ** 2.4)
            tilt = rng.uniform(-1, 1) * p.u / L * 2.4 + rng.uniform(-1, 1) * p.v / W * 2.0
            fold = 0.0
            for _ in range(rng.integers(0, 3)):
                a0, o0 = rng.normal() * 0.5, rng.uniform(-0.3, 0.3) * W
                q = p.v * math.cos(a0) + p.u * math.sin(a0) * 0.3 - o0 + 4 * n2(p.u * 0.03 + 60)
                fold = fold - 0.9 * np.exp(-(q / 2.2) ** 2) * sstep(1.0, 0.4, np.abs(p.u / (L / 2) + rng.uniform(-0.4, 0.4)))
            h = dome + tilt + fold + skin[p.ix] * 0.9 + rng.uniform(-0.8, 1.2)
            H[p.ix] = mix(H[p.ix], h, m)
            t0 = rng.normal() * 0.055 - (0.10 if rng.random() < 0.12 else 0)
            tone[p.ix] = mix(tone[p.ix], t0 + 0.045 * dab[p.ix] + 0.03 * n1(p.u * 0.02 + 90) - 0.02 * p.v / W, m)
            hue[p.ix] = mix(hue[p.ix], np.clip(0.55 + rng.normal() * 0.14, 0.2, 0.9) + 0.08 * dab[p.ix], m)
            rough[p.ix] = mix(rough[p.ix], 0.80 + rng.normal() * 0.04, m)
            B[p.ix] = np.maximum(B[p.ix], m)
    H = pits(rng, scatter(rng, 60), (1, 6), 22, (1.2, 3.8), H, 0.45)
    # lime smeared over a few faces
    sm = dabs(rng, scatter(rng, 46), lambda i: (rng.uniform(30, 90), rng.uniform(10, 26)), lambda x, y: rng.normal() * 0.3, value=lambda x, y, i: 1.0, bristle=1.0, opacity=0.8)
    sm *= sstep(0.0, 0.4, pfbm(5, 5, 74, 2))
    H += 0.5 * sm
    tone = tone + 0.07 * sm
    hue = hue - 0.25 * sm
    save('brick', H, tone, hue, rough, bump=0.42, ridge=0.13, cav=0.36, cav_strength=0.09)


@tile
def iron(rng):
    # Forged plate: every blow left a shallow bowl, the bowls meet in soft ridges worn bright, soot sits
    # in the hollows and rust starts there in freckles.
    spin = lambda x, y: rng.uniform(0, math.pi)
    n1 = 460
    H1, I1 = cuts(rng, scatter(rng, n1), lambda i: (rng.uniform(48, 124), rng.uniform(40, 92)), 2.6, spin, height=1.3, tilt=2.0, power=2.0)
    H1 = blur(H1, 1.5)
    calm = 0.45 + 0.55 * sstep(-0.25, 0.25, pfbm(4, 4, 86, 2))
    bowl = np.clip((blur(H1, 9) - H1) * 0.9 + 0.35, 0, 1)            # deep in a blow
    H = H1 * calm + 3.0 * pfbm(3, 3, 81, 2)
    way = patches(rng, 9, 0.6, -0.9)
    H, G = grooves(rng, scatter(rng, 26), lambda i: (rng.uniform(50, 190), rng.uniform(2.0, 3.6)), way, 0.6, H, wander=2.5)
    H = pits(rng, scatter(rng, 44), (2, 8), 20, (0.9, 2.8), H, 0.5)
    each = blur(rng.uniform(-1, 1, n1).astype(F)[I1], 1.4)
    drag = dabs(rng, grid_points(rng, 13, 15, 1.0), lambda i: (rng.uniform(70, 170), rng.uniform(30, 64)), way, bristle=0.3, edge=0.4)
    where = pfbm(4, 4, 82, 3)
    rust = bloom(rng, where + 0.05 * (0.5 - bowl), 0.29, 0.46, 84, 1.2)
    H = H + rust * (0.5 * pfbm(60, 60, 83, 2) + 0.35)
    halo = np.clip(blur(rust, 9) * 1.5, 0, 1) * (1 - rust)
    tone = 0.080 * each + 0.070 * drag - 0.070 * (bowl - 0.35) + 0.05 * G - 0.05 * rust - 0.05 * halo
    hue = 0.08 + 0.06 * drag + 0.40 * rust + 0.26 * halo
    rough = 0.46 + 0.10 * bowl + 0.05 * drag + 0.40 * rust + 0.12 * halo - 0.16 * edges(H, 4, 0.7)
    save('iron', H, tone, hue, rough, bump=0.86, ridge=0.17, cav=0.40, ridge_gain=0.7, ridge_r=3.0, tone_gain=1.3)


@tile
def hay(rng):
    # Straw laid along x, every stalk its own round thing on top of the others.
    H = np.full((S, S), -9.0, F)
    tone = np.full((S, S), -0.13, F)
    hue = np.full((S, S), 0.62, F)
    order = np.concatenate([grid_points(rng, 9, 62, 1.0), grid_points(rng, 7, 34, 1.0), grid_points(rng, 5, 18, 1.0)])
    N = len(order)
    for i, (x, y) in enumerate(order):
        L, W = rng.uniform(150, 430), rng.uniform(8, 14)
        a = rng.normal() * (0.07 if i < N * 0.6 else 0.13) + (rng.choice([-1, 1]) * rng.uniform(0.25, 0.6) if rng.random() < 0.05 else 0)
        curl = rng.normal() * 0.018
        p = Patch(x, y, a, L, W + abs(curl) * L + 4)
        n = line_noise(rng)
        v = p.v - curl * (p.u / L) ** 2 * L * 2 - 1.2 * n(p.u * 0.012 + 3)
        q = v / (W / 2)
        t = p.u / (L / 2)
        end = 1 - sstep(0.985, 1.0, np.abs(t) + 0.02 * n(v * 0.8 + 9))
        m = (np.abs(q) < 1) * end
        if not m.any():
            continue
        z = -8 + 9.5 * i / N + rng.normal() * 0.8 + t * rng.normal() * 1.2
        crease = 0.7 * np.exp(-((q - rng.uniform(-0.4, 0.4)) / 0.16) ** 2) if rng.random() < 0.55 else 0
        h = z + np.sqrt(np.clip(1 - q * q, 0, 1)) * W * 0.36 - crease
        node = sum(np.exp(-((p.u - o) / 2.2) ** 2) for o in np.arange(-L / 2 + rng.uniform(20, 90), L / 2, rng.uniform(95, 150)))
        h = h + 0.8 * node
        put = m > 0.5
        H[p.ix] = np.where(put, h, H[p.ix])
        t0 = rng.normal() * 0.075 + 0.07 * (i / N - 0.5)
        tone[p.ix] = np.where(put, t0 + 0.05 * n(p.u * 0.02 + 50) + 0.03 * n(v * 0.9 + 70) - 0.10 * node, tone[p.ix])
        hue[p.ix] = np.where(put, np.clip(0.55 + rng.normal() * 0.16, 0.1, 1), hue[p.ix])
    H = blur(H, 0.5)
    save('hay', H, tone, hue, 0.78 + 0.0 * H, bump=0.50, ridge=0.10, cav=0.40, cav_strength=0.075, radii=(4, 10, 22))


@tile
def cloth(rng):
    # A thick two-by-two twill, fulled until the nap has half closed over it.
    n = 72
    pitch = FINAL / n
    u = U + 2.2 * pnoise(9, 9, 91) + 0.9 * pnoise(27, 27, 92)
    v = V + 2.2 * pnoise(9, 9, 93) + 0.9 * pnoise(27, 27, 94)
    i, j = np.floor(u / pitch).astype(int), np.floor(v / pitch).astype(int)
    a, b = u / pitch - i, v / pitch - j
    fat1, fat2 = rng.uniform(0.86, 1.12, n), rng.uniform(0.86, 1.12, n)
    t1, t2 = rng.normal(size=n), rng.normal(size=n)
    i, j = i % n, j % n
    ph = (i - j) % 4
    over = ph < 2
    along_w = np.where(over, (a + ph) / 2, (b + (3 - ph) % 4 * 1.0) / 2)
    wa = np.sqrt(np.clip(1 - ((b - 0.5) * 2 / fat1[j]) ** 2, 0, 1))
    wb = np.sqrt(np.clip(1 - ((a - 0.5) * 2 / fat2[i]) ** 2, 0, 1))
    f1 = np.sin(np.clip((a + np.where(over, ph, 0)) / 2, 0, 1) * math.pi)
    h1 = wa * (0.35 + 0.65 * np.where(over, f1, 0.0))
    ph2 = (ph - 2) % 4
    f2 = np.sin(np.clip((b + (1 - np.clip(ph2, 0, 1))) / 2, 0, 1) * math.pi)
    h2 = wb * (0.35 + 0.65 * np.where(~over, f2, 0.0))
    top = h1 >= h2
    H = np.maximum(h1, h2).astype(F) * 3.4
    ply = np.where(top, np.sin((a * 1.0 + b * 1.6 + i) * TAU * 1.0), np.sin((b * 1.0 + a * 1.6 + j) * TAU * 1.0)).astype(F)
    H += 0.22 * ply
    H = blur(H, 0.9)
    H += 2.4 * pfbm(4, 4, 95, 3)
    fz = np.zeros((S, S), F)
    for x, y in grid_points(rng, 62, 62, 1.3):
        L = rng.uniform(16, 42)
        p = Patch(x, y, rng.uniform(0, TAU), L, 12)
        c = rng.uniform(-0.25, 0.25)
        q = np.abs(p.v - c * (p.u / L * 2) ** 2 * L * 0.5) / 1.25
        fz[p.ix] = np.maximum(fz[p.ix], np.clip(1 - q, 0, 1) * np.clip(1.6 - np.abs(p.u) / (L / 2) * 1.6, 0, 1))
    H += 0.75 * fz
    wear = pfbm(3, 3, 96, 3)
    th = np.where(top, t1[j], t2[i]).astype(F)
    paint = dabs(rng, grid_points(rng, 10, 11, 1.0), lambda i: (rng.uniform(90, 200), rng.uniform(40, 80)), lambda x, y: rng.normal() * 0.8, bristle=0.6)
    tone = 0.022 * th + 0.05 * fz + 0.05 * wear + 0.035 * paint
    hue = 0.5 + 0.22 * wear + 0.05 * th + 0.08 * paint
    save('cloth', H, tone, hue, 0.92 + 0.0 * H, bump=0.50, ridge=0.10, cav=0.42, cav_strength=0.14)


@tile
def ice(rng):
    # Looking into it: clouded depths, sheets of old fractures catching light, strings of bubbles, frost at the skin.
    deep = pfbm(3, 3, 101, 3)
    H, I = cuts(rng, grid_points(rng, 6, 7, 1.0), lambda i: (rng.uniform(190, 330), rng.uniform(130, 210)), 2.2, lambda x, y: rng.uniform(0, 3), height=1.0, tilt=3.0, power=2.0)
    H = blur(H, 5.0) + 1.5 * pfbm(4, 4, 102, 2)
    # fracture sheets: a bright broken edge, and a fan of conchoidal ribs fading away on one side of it
    veil, dark = np.zeros((S, S), F), np.zeros((S, S), F)
    rims = []
    for k, (x, y) in enumerate(scatter(rng, 30)):
        big = k < 13
        L = rng.uniform(150, 330) if big else rng.uniform(50, 130)
        W = L * rng.uniform(0.35, 0.75)
        a = rng.choice([0.45, 1.75, 2.6]) + rng.normal() * 0.3
        bow = rng.uniform(-0.28, 0.28)
        p = Patch(x, y, a, L * 1.1, W * 2 + abs(bow) * L)
        n, n2 = line_noise(rng, 40), line_noise(rng, 90)
        t = p.u / (L / 2)
        edge = bow * (t * t - 0.4) * L * 0.5 + 5.0 * n(p.u * 0.030 + 4) + 1.6 * n(p.u * 0.13 + 40)
        q = p.v - edge
        reach = W * np.clip(1 - np.abs(t) ** 2.4, 0, 1) * (0.72 + 0.28 * n(p.u * 0.055 + 11)) + 1e-3
        side = np.clip(q / reach, 0, 1)
        body = (q > 0) * (1 - side) ** 1.5 * (np.abs(t) < 1)
        ribs = 0.62 + 0.38 * n2(p.u * 0.10 + 4.0 * side + 7)                       # rays running away from the edge
        waves = 0.80 + 0.20 * np.cos((q / W * 26 + 3 * n(p.u * 0.02)) * (1 - 0.3 * side))    # ripple marks across them
        s_ = (0.62 if big else 0.8) * body * ribs * waves
        rim = np.exp(-np.abs(q) / 1.5) * np.clip(1.15 - np.abs(t) ** 6, 0, 1) * (np.abs(t) < 1.02)
        veil[p.ix] = 1 - (1 - veil[p.ix]) * (1 - np.clip(s_, 0, 1))
        dark[p.ix] = np.maximum(dark[p.ix], np.exp(q / 16.0) * (q < 0) * np.clip(1 - np.abs(t) ** 2, 0, 1) * 0.8)
        C0 = np.clip(rim, 0, 1)
        rims.append((p.ix, C0))
    C = np.zeros((S, S), F)
    for ix, r in rims:
        C[ix] = np.maximum(C[ix], r)
    hair = draw_lines([crack_path(rng, x, y, rng.uniform(0, TAU), int(rng.integers(5, 12)), 13, 0.33)[0] for x, y in scatter(rng, 26)], 1.0)
    bub = np.zeros((S, S), F)
    for x, y in scatter(rng, 24):
        sx = rng.normal() * 3
        for k in range(rng.integers(4, 13)):
            r = rng.uniform(1.4, 6.4) * (1 - 0.04 * k)
            p = Patch(x + sx * k * 0.3 + rng.normal() * 5, y + k * rng.uniform(9, 19), 0, r * 2.6, r * 3.2)
            d = np.hypot(p.u, p.v / 1.15) / r
            g = np.exp(-((d - 0.80) / 0.22) ** 2) * (0.45 + 0.55 * sstep(0.5, -0.6, p.v / r)) + 0.9 * np.exp(-(((p.u + r * 0.3) ** 2 + (p.v + r * 0.35) ** 2) / (r * 0.26) ** 2))
            bub[p.ix] = np.maximum(bub[p.ix], np.clip(g, 0, 1))
    f = pfbm(4, 4, 105, 3)
    fr = bloom(rng, f, 0.12, 0.44, 106, 0.55)
    fern = np.zeros((S, S), F)
    for x, y in grid_points(rng, 40, 40, 1.2):
        a = rng.choice([0, 1, 2]) * math.pi / 3 + 0.4 + rng.normal() * 0.1
        L = rng.uniform(16, 52)
        p = Patch(x, y, a, L, 5)
        t = np.clip(p.u / L + 0.5, 0, 1)
        fern[p.ix] = np.maximum(fern[p.ix], np.clip(1 - np.abs(p.v) / (2.0 * (1.1 - t)), 0, 1))
    frost = np.clip(fr * (0.40 + 0.60 * fern), 0, 1)
    H += 0.55 * fern * fr - 0.9 * C - 0.35 * hair + 0.4 * frost
    paint = dabs(rng, grid_points(rng, 8, 9, 1.0), lambda i: (rng.uniform(130, 300), rng.uniform(40, 100)), lambda x, y: 0.5 + rng.normal() * 0.5, bristle=0.5)
    tone = -0.115 + 0.20 * deep + 0.060 * paint + 0.34 * veil - 0.075 * dark + 0.26 * C + 0.10 * hair + 0.24 * bub + 0.14 * frost
    hue = 0.40 + 0.30 * deep - 0.12 * veil - 0.1 * frost + 0.06 * paint
    rough = 0.15 + 0.60 * frost + 0.12 * C
    save('ice', H, tone, hue, rough, bump=0.50, ridge=0.05, cav=0.15, light=0.02, cav_strength=0.06)


@tile
def rock(rng):
    # A cliff: beds of blocks, each broken to its own plane, some fast to their neighbours, some parted.
    lie = -0.16
    wx = 13 * pnoise(5, 5, 111) + 4.5 * pnoise(15, 15, 112) + 1.6 * pnoise(44, 44, 117)
    wy = 11 * pnoise(5, 5, 113) + 4.0 * pnoise(15, 15, 114) + 1.6 * pnoise(44, 44, 118)
    P1 = scatter(rng, 30, 5)
    I1, J1, D1 = blocks(P1, lie, 2.1, wx, wy)
    P2 = scatter(rng, 170, 5)
    I2, J2, D2 = blocks(P2, lie + 0.1, 1.7, wx * 0.8, wy * 0.8)
    n1, n2 = len(P1), len(P2)
    lev = rng.uniform(0, 1, n1).astype(F) * 15
    H = lev[I1] + facets(rng, P1, I1, 4, tilt=5.0, reach=70, drop=3.5)
    # which joints are open
    pair = lambda I, J, k: ((np.minimum(I, J) * 7919 + np.maximum(I, J) * 104729 + k) % 997) / 997.0
    open1 = sstep(0.30, 0.42, pair(I1, J1, 3)).astype(F)
    H -= open1 * (7.5 * (1 - sstep(0.0, 5.5, D1)) + 3.0 * (1 - sstep(2.0, 24.0, D1)))
    busy = sstep(-0.10, 0.12, pfbm(4, 4, 119, 2) + 0.05)
    H2 = facets(rng, P2, I2, 3, tilt=2.3, reach=34, drop=2.2) + rng.uniform(0, 2.4, n2).astype(F)[I2]
    open2 = sstep(0.62, 0.70, pair(I2, J2, 11)).astype(F)
    H2 -= open2 * 2.6 * (1 - sstep(0.0, 3.2, D2))
    H = H + H2 * (0.18 + 0.82 * busy)
    H = kuwahara(H, 2.6)
    way = lambda x, y: lie + rng.normal() * 0.20
    H, G2 = grooves(rng, grid_points(rng, 9, 13, 1.0), lambda i: (rng.uniform(60, 220), rng.uniform(4, 8)), way, 1.5, H, wander=4.0)
    H = pits(rng, scatter(rng, 30), (2, 8), 24, (1.4, 4.6), H, 0.42)
    t1, t2 = rng.uniform(-1, 1, n1).astype(F)[I1], rng.uniform(-1, 1, n2).astype(F)[I2] * (0.25 + 0.75 * busy)
    paint = dabs(rng, grid_points(rng, 11, 12, 1.0), lambda i: (rng.uniform(100, 230), rng.uniform(26, 56)), way, bristle=0.8)
    fine = dabs(rng, grid_points(rng, 22, 30, 1.0), lambda i: (rng.uniform(40, 100), rng.uniform(8, 16)), way, bristle=0.8)
    crack = open1 * (1 - sstep(0.5, 6.0, D1))
    tone = 0.050 * t1 + 0.036 * t2 + 0.058 * paint + 0.032 * fine - 0.11 * crack - 0.03 * G2
    moss = bloom(rng, pfbm(3, 3, 115, 3), 0.16, 0.44, 120, 0.7)
    hue = 0.44 + 0.24 * pfbm(3, 3, 116, 3) + 0.32 * moss + 0.08 * t1
    save('rock', H, tone - 0.02 * moss, hue, 0.86 - 0.10 * edges(H, 3, 0.4) + 0.04 * paint, bump=0.44, ridge=0.22, cav=0.46, cav_strength=0.075)


@tile
def grass(rng):
    # Winter grass combed flat by snow: tufts, each a fan of blades laid over the last.
    H = -7.0 + 1.6 * pfbm(8, 8, 121, 3)
    tone = -0.20 + 0.05 * pfbm(10, 10, 122, 2)
    hue = np.full((S, S), 0.75, F)
    flow = lambda x, y: 2.2 * float(pn_at(x, y, 123)) + 0.9
    tufts = np.concatenate([grid_points(rng, 21, 21, 1.1), grid_points(rng, 16, 16, 1.2)])
    N = len(tufts)
    for i, (x, y) in enumerate(tufts):
        lie = flow(x, y) + rng.normal() * 0.5
        dead, t0 = rng.normal() * 0.5, rng.normal() * 0.035
        m0 = rng.integers(12, 20)
        for k in range(m0):
            a = lie + rng.normal() * 0.42
            L, W = rng.uniform(44, 104), rng.uniform(3.6, 6.4)
            bx, by = x + rng.normal() * 7, y + rng.normal() * 7
            curl = rng.normal() * 0.14
            p = Patch(bx + math.cos(a) * L / 2, by + math.sin(a) * L / 2, a, L, W + abs(curl) * L * 1.6)
            t = p.u / L + 0.5
            v = p.v - curl * (t * t - 0.33) * L
            w = W / 2 * np.clip(np.minimum(1, t * 6 + 0.35) * (1 - np.clip(t, 0, 1) ** 2.2), 0, 1)
            q = v / np.maximum(w, 0.25)
            put = (np.abs(q) < 1) & (t > 0) & (t < 1)
            if not put.any():
                continue
            z = -6 + 5.0 * i / N + 3.6 * np.sin(np.clip(t, 0, 1) * 2.4) + k * 0.05
            h = z + (1 - np.abs(q)) * W * 0.20
            H[p.ix] = np.where(put, h, H[p.ix])
            tone[p.ix] = np.where(put, t0 + rng.normal() * 0.05 - 0.13 * (1 - np.clip(t * 1.7, 0, 1)) + 0.07 * t + 0.035 * np.sign(q), tone[p.ix])
            hue[p.ix] = np.where(put, np.clip(0.52 + 0.20 * dead + rng.normal() * 0.10 + 0.15 * t, 0, 1), hue[p.ix])
    H = blur(H, 0.45)
    big = pfbm(3, 3, 124, 2)
    save('grass', H, tone + 0.03 * big, hue + 0.12 * big, 0.86 + 0.0 * H, bump=0.55, ridge=0.08, cav=0.55, cav_strength=0.10, radii=(3, 8, 20))


def pn_at(x, y, seed):
    return pnoise(3, 3, seed, np.array([[x]], F), np.array([[y]], F))[0, 0]


@tile
def dirt(rng):
    # Frozen earth: clods heaved up by frost, pebbles set in it like nuts, rime in the seams.
    wx, wy = 9 * pnoise(8, 8, 131) + 4 * pnoise(18, 18, 132), 9 * pnoise(8, 8, 133) + 4 * pnoise(18, 18, 134)
    n1 = 90
    F1, F2, I = cells(scatter(rng, n1, 6), 150)
    g = warp(F2 - F1, wx, wy)
    clod = warp(rng.uniform(-1, 1, n1).astype(F)[I], wx, wy, 0)
    dome = 1 - np.exp(-g / 13.0)
    H = 6.5 * dome + 1.6 * blur(clod, 1.5)
    lump, I3 = cuts(rng, grid_points(rng, 24, 25, 1.0), lambda i: (rng.uniform(40, 80), rng.uniform(30, 54)), 1.9, lambda x, y: rng.uniform(0, 3), height=0.9, tilt=2.0, power=2.2)
    H += kuwahara(lump, 2.2) * 0.95 + 1.0 * pfbm(26, 26, 135, 2)
    paint = dabs(rng, grid_points(rng, 20, 21, 1.0), lambda i: (rng.uniform(40, 110), rng.uniform(16, 38)), lambda x, y: rng.uniform(0, 3), bristle=0.8)
    tone = 0.035 * clod + 0.055 * paint - 0.10 * (1 - dome) + 0.03 * blur(rng.uniform(-1, 1, 600).astype(F)[I3], 1)
    hue = 0.55 + 0.16 * clod + 0.12 * pfbm(3, 3, 136, 2)
    rough = np.full((S, S), 0.93, F)
    P = np.concatenate([scatter(rng, 90), scatter(rng, 60) + 0.5])
    for i, (x, y) in enumerate(P):
        r = rng.uniform(5, 11) if i < 120 else rng.uniform(12, 22)
        p = Patch(x, y, rng.uniform(0, 3), r * 3.4, r * 2.9)
        n = line_noise(rng, 14)
        d = np.hypot(p.u / 1.28, p.v) / r * (1 + 0.13 * n(np.arctan2(p.v, p.u) * 1.7 + 6))
        m = 1 - sstep(0.93, 1.02, d)
        c1, c2 = rng.uniform(-0.5, 0.5, 2)
        face = np.minimum(1.0, np.minimum(1.25 + c1 * p.u / r + c2 * p.v / r, 1.15 - c2 * p.u / r + c1 * p.v / r))
        h = (np.sqrt(np.clip(1 - d ** 2.6, 0, 1)) * face * 0.62 + 0.10) * r + 3.0
        H[p.ix] = np.where(m > 0.5, np.maximum(h, H[p.ix] * 0.4 + h * 0.6), H[p.ix] - 2.6 * np.exp(-((d - 1.06) / 0.10) ** 2))
        t0 = rng.uniform(0.04, 0.24)
        tone[p.ix] = mix(tone[p.ix], t0 + 0.04 * n(p.u * 0.1 + 20) - 0.05 * p.v / r, m)
        hue[p.ix] = mix(hue[p.ix], rng.uniform(0.05, 0.6), m)
        rough[p.ix] = mix(rough[p.ix], 0.70, m)
    rime = np.clip((1 - dome) * 1.3 + 0.2, 0, 1) * sstep(0.0, 0.4, pfbm(5, 5, 137, 3))
    tone = tone + 0.16 * rime
    hue = hue - 0.42 * rime
    save('dirt', H, tone, hue, rough, bump=0.50, ridge=0.12, cav=0.50, cav_strength=0.08)


if __name__ == "__main__":
    want = [a for a in sys.argv[1:] if not a.startswith('-')] or list(TILES)
    for k, n in enumerate(want):
        t = time.time()
        seed = 1000 + list(TILES).index(n) * 37
        TILES[n](np.random.default_rng(seed))
        p = show(n)
        print("  %.1f s  %s" % (time.time() - t, p))
