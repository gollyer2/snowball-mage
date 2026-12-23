# Grows window frost: ferns of ice that start somewhere, put out barbs on both sides, and stop where they meet.
# Writes public/tex/frost_n.jpg (relief, height in blue) and frost_c.jpg (red: when each spot froze, green: how thick
# the rime lies, blue: cracks in the clear ice between). The picture repeats without a seam.
#   python tools/frost.py [seed]
import math
import random
import sys
from array import array

import numpy as np
from PIL import Image
from scipy import ndimage as nd

S = 2048
OUT = 1024
rnd = random.Random(int(sys.argv[1]) if len(sys.argv) > 1 else 7)

#         gap ahead, speed, distance of the barbs, their angle, how wide the line is, how high it stands
LEVEL = [(9, 1.00, 19, 0.86, 3.6, 1.00), (7, 0.86, 8.5, 0.92, 2.2, 0.82), (4, 0.72, 5.2, 0.95, 1.5, 0.64), (3, 0.60, 0, 0, 1.0, 0.50)]

occ = array('i', [0]) * (S * S)
pts = []            # y, x, level, taper, time
active = []
count = 0


class Tip:
    __slots__ = ('x', 'y', 'a', 'c', 'dc', 'l', 's', 'n', 'id', 'mum', 'born', 'next', 'acc', 'side')

    def __init__(self, x, y, a, l, n, mum, curl=0.0, side=0):
        global count
        count += 1
        self.x, self.y, self.a, self.l, self.n, self.mum, self.side = x, y, a, l, n, mum, side
        self.c = curl
        self.dc = 0.0
        self.s = 0.0
        self.id = count
        self.next = LEVEL[l][2] * (0.35 + 0.4 * rnd.random())
        self.acc = rnd.random()


def step(t, now):
    """One pixel further. False when it is over."""
    gap, speed, dist, ang, _, _ = LEVEL[t.l]
    t.acc += speed
    if t.acc < 1:
        return True
    t.acc -= 1
    if t.l == 0:      # the long stems wander
        t.dc += (rnd.random() - 0.5) * 0.00022
        t.dc *= 0.985
        t.c = max(-0.0052, min(0.0052, t.c + t.dc))
    t.a += t.c
    cx, cy = math.cos(t.a), math.sin(t.a)
    t.x += cx
    t.y += cy
    t.s += 1
    if t.s > t.n:
        return False
    if t.s > (5 if t.l else 2):
        for g in (gap * 0.5, gap):
            for w in ((0,) if t.l > 1 else (-0.35, 0, 0.35)):
                k = occ[(int(t.y + math.sin(t.a + w) * g) % S) * S + int(t.x + math.cos(t.a + w) * g) % S]
                if k and k != t.id and k != t.mum:
                    return False
    ix, iy = int(t.x) % S, int(t.y) % S
    occ[iy * S + ix] = t.id
    left = 1 - t.s / t.n
    pts.append((iy, ix, t.l, left, now))
    if dist and t.s >= t.next and left > 0.03:
        t.next += dist * (0.86 + 0.28 * rnd.random())
        u = t.s / t.n
        if t.l == 0:          # lance-shaped: longest a third of the way up
            n = min(330, t.n * 0.42) * (math.sin(min(1, u / 0.36) * math.pi / 2) ** 0.8 if u < 0.36 else (1 - (u - 0.36) / 0.64) ** 0.85) + 9
        elif t.l == 1:
            n = (6 + 34 * min(1, t.n / 170)) * (1 - u) ** 0.75 + 4
        else:
            n = 4.5 * (1 - u * 0.5) + 1
        for side in (1, -1):
            if t.l == 1 and side != t.side and rnd.random() < 0.25:
                continue
            m = n * (0.82 + 0.36 * rnd.random())
            if m < 2.5:
                continue
            active.append(Tip(t.x, t.y, t.a + side * ang * (0.93 + 0.14 * rnd.random()), t.l + 1, m, t.id, -side * (0.0022 if t.l == 0 else 0.004), side))
    return True


def fern(x, y, a, n):
    active.append(Tip(x, y, a, 0, n, 0, (rnd.random() - 0.5) * 0.005))


def grow(now):
    while active:
        now += 1
        i = 0
        while i < len(active):
            if step(active[i], now):
                i += 1
            else:
                active[i] = active[-1]
                active.pop()
    return now


def room():
    """The emptiest spot and how far it is to the next line."""
    o = (np.frombuffer(occ, dtype=np.int32).reshape(S, S) == 0)[::4, ::4]
    p = np.pad(o, 128, mode='wrap')
    d = nd.distance_transform_edt(p)[128:-128, 128:-128]
    k = int(np.argmax(d))
    return (k % d.shape[1]) * 4 + 2, (k // d.shape[1]) * 4 + 2, d.flat[k] * 4


# A few big ones, each a small bunch out of one point, then smaller and smaller ones where there is still room.
now = 0
for _ in range(5):
    x, y, r = room() if count else (rnd.random() * S, rnd.random() * S, 999)
    a = rnd.random() * 6.283
    for k in range(rnd.choice((3, 4, 5))):
        fern(x, y, a + k * 6.283 / 4.4 + (rnd.random() - 0.5) * 0.5, 560 + 420 * rnd.random())
    for _ in range(170):          # they start one after another, not all at once
        now += 1
        i = 0
        while i < len(active):
            if step(active[i], now):
                i += 1
            else:
                active[i] = active[-1]
                active.pop()
now = grow(now)
for _ in range(90):
    x, y, r = room()
    if r < 46:
        break
    a = rnd.random() * 6.283
    k = 3 if r > 100 else rnd.choice((1, 1, 2, 3))     # a single one starts at the edge of the gap and crosses it
    for j in range(k):
        b = a + j * 6.283 / k + (rnd.random() - 0.5) * 1.1
        back = r * 0.7 if k == 1 else 0
        fern(x - math.cos(b) * back, y - math.sin(b) * back, b, r * (1.9 if k == 1 else 0.8 + 0.9 * rnd.random()))
    now = grow(now) - 60
print('lines', count, 'pixels', len(pts), 'ticks', now)

# ---------------------------------------------------------------------------------------------- the pictures

p = np.array(pts, dtype=np.float64)
H = np.zeros((S, S), np.float32)
for l, (_, _, _, _, wide, high) in enumerate(LEVEL):
    for lo, hi, k in ((0.5, 9, 1.0), (0.18, 0.5, 0.74), (-1, 0.18, 0.5)):
        m = (p[:, 2] == l) & (p[:, 3] > lo) & (p[:, 3] <= hi)
        if not m.any():
            continue
        L = np.zeros((S, S), np.float32)
        L[p[m, 0].astype(int), p[m, 1].astype(int)] = 1
        w = max(1.0, wide * k)
        d = nd.distance_transform_edt(np.pad(L == 0, 16, mode='wrap'))[16:-16, 16:-16]
        H = np.maximum(H, high * (0.55 + 0.45 * k) * np.clip(1.25 - d / (w + 0.9), 0, 1) ** 0.8)
soft = nd.gaussian_filter(H, 7, mode='wrap')
body = nd.gaussian_filter(H, 22, mode='wrap')
grain = nd.gaussian_filter(np.random.default_rng(3).random((S, S)).astype(np.float32), 1.6, mode='wrap')
grain = (grain - grain.mean()) / (grain.std() * 3)
T = np.full((S, S), np.nan, np.float32)
order = np.argsort(-p[:, 4])
T[p[order, 0].astype(int), p[order, 1].astype(int)] = p[order, 4]
pad = 96
q = np.pad(T, pad, mode='wrap')
idx = nd.distance_transform_edt(np.isnan(q), return_distances=False, return_indices=True)
T = q[idx[0], idx[1]][pad:-pad, pad:-pad]
T = nd.gaussian_filter(T, 2.2, mode='wrap')
rank = np.argsort(np.argsort(T.ravel())).reshape(S, S) / (S * S - 1.0)   # the same share freezes in every moment

# Cracks in the clear ice: the borders between cells, some of them only.
r2 = np.random.default_rng(11)
n = 46
seeds = r2.random((n, 2)) * S
all_ = np.concatenate([seeds + [dx * S, dy * S] for dx in (-1, 0, 1) for dy in (-1, 0, 1)])
from scipy.spatial import cKDTree
yy, xx = np.mgrid[0:S:2, 0:S:2]
wx = nd.gaussian_filter(r2.standard_normal((S // 2, S // 2)), 14, mode='wrap')
wy = nd.gaussian_filter(r2.standard_normal((S // 2, S // 2)), 14, mode='wrap')
d, i = cKDTree(all_).query(np.stack([(yy + wx / wx.std() * 16).ravel(), (xx + wy / wy.std() * 16).ravel()], 1), k=2)
edge = (d[:, 1] - d[:, 0]).reshape(S // 2, S // 2)
pick = ((i[:, 0] % n) * 7 + (i[:, 1] % n) * 7).reshape(S // 2, S // 2) % 5 < 3
crack = np.clip(1 - edge / 3.2, 0, 1) * pick


def small(a):
    return np.asarray(Image.fromarray(a.astype(np.float32)).resize((OUT, OUT), Image.BOX if a.shape[0] % OUT == 0 else Image.BICUBIC))


h = small(np.clip(H * 0.80 + soft * 0.55 + grain * 0.05 * (soft > 0.05), 0, 1))
hb = nd.gaussian_filter(h, 0.55, mode='wrap')
gx = (np.roll(hb, -1, 1) - np.roll(hb, 1, 1)) * 2.6
gy = (np.roll(hb, -1, 0) - np.roll(hb, 1, 0)) * 2.6
nl = np.sqrt(gx * gx + gy * gy + 1)
thick = small(np.clip(soft * 0.75 + body * 0.45, 0, 1))
im = lambda *c: Image.fromarray(np.stack([np.clip(x * 255 + 0.5, 0, 255).astype(np.uint8) for x in c], -1))
im(0.5 - gx / nl * 0.5, 0.5 + gy / nl * 0.5, h).save('public/tex/frost_n.jpg', quality=86, subsampling=0)
im(small(rank), thick, small(crack)).save('public/tex/frost_c.jpg', quality=88, subsampling=0)
print('covered', round(float((h > 0.3).mean()), 3), 'thick', round(float(thick.mean()), 3))
