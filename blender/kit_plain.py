# First usable kit: every name in place with simple bevelled shapes, so the game can start using it.
# Each piece is replaced by its real model from kit_pieces.py.
exec(compile(open(r"D:\snowball-mage\blender\kit_lib.py", encoding="utf-8").read(), "kit_lib.py", "exec"))


def rbox(bev=0.06, half=(0.5, 0.5, 0.5), c=(0, 0, 0), part=0.0, low=False):
    h = np.array(half, float)
    if low:
        V, Q, S = box_grid(*[[-h[k], h[k]] for k in range(3)])
        g = Geo()
        T = tri_quads(V, Q)
        g.add(V + c, T, (0.3, 1, part), flat=True)
        return g
    b = np.minimum(bev, h * 0.45)
    V, Q, S = box_grid(*[[-h[k], -h[k] + b[k], h[k] - b[k], h[k]] for k in range(3)])
    q = np.abs(V) - (h - b)
    d = np.maximum(q, 0)
    out = (q > 1e-6).sum(1) > 1
    U = V.copy()
    n = norm(d / b * np.sign(V))
    U[out] = (np.sign(V) * np.minimum(np.abs(V), h - b) + n * b)[out]
    C = np.zeros((len(U), 3))
    C[:, 0] = out
    C[:, 1] = 1
    C[:, 2] = part
    g = Geo()
    g.add(U + c, tri_quads(U, Q), C)
    return g


def turned(prof, n, part=0.0, wear=0.2):
    V, T = lathe(prof, n)
    g = Geo()
    g.add(V, T, (wear, 1, part), sharp=0.9)
    return g


def join(*gs):
    g = Geo()
    for x in gs:
        g.merge(x)
    return g


P = {}
for n in ("stone_a", "stone_b", "stone_c", "stone_d"):
    P[n] = lambda lo: rbox(0.07, low=lo)
for n in ("brick_a", "brick_b"):
    P[n] = lambda lo: rbox(0.05, low=lo)
for n in ("beam_a", "beam_b"):
    P[n] = lambda lo: rbox(0.05, low=lo)
for n in ("plank_a", "plank_b"):
    P[n] = lambda lo: rbox((0.02, 0.12, 0.03), low=lo)
P["panel"] = lambda lo: rbox((0.03, 0.03, 0.1), low=lo)


def shingles(lo, k=3, th=0.36):
    g = Geo()
    for i in range(k):
        w = 1 / k
        x = -0.5 + (i + 0.5) * w
        s = rbox((0.03, 0.12, 0.05), (w / 2 - 0.006, th / 2, 0.5), low=lo)
        V, T, N, C = s.arrays()
        V[:, 1] += (0.5 - th / 2) - (0.5 - V[:, 2]) * 0.45
        V[:, 0] += x
        g.add(V, T, C, sharp=0.6)
    return g


for n in ("tile_a", "tile_b", "tile_c"):
    P[n] = lambda lo: shingles(lo)
for n in ("slate_a", "slate_b"):
    P[n] = lambda lo: shingles(lo, 3, 0.25)


def framed(lo, w=0.12):
    f = [rbox(0.03, (0.5, w / 2, 0.5), (0, s * (0.5 - w / 2), 0), low=lo) for s in (1, -1)]
    f += [rbox(0.03, (w / 2, 0.5 - w, 0.5), (s * (0.5 - w / 2), 0, 0), low=lo) for s in (1, -1)]
    f.append(rbox(0.01, (0.5 - w, 0.5 - w, 0.06), part=1.0, low=True))
    if not lo:
        f += [rbox(0.01, (0.02, 0.5 - w, 0.2), (s * 0.13, 0, 0), part=0.5, low=True) for s in (1, -1)]
        f += [rbox(0.01, (0.5 - w, 0.02, 0.2), (0, s * 0.13, 0), part=0.5, low=True) for s in (1, -1)]
    return join(*f)


P["window"] = framed
P["door"] = lambda lo: rbox((0.03, 0.03, 0.15), low=True) if lo else join(
    *[rbox((0.02, 0.02, 0.15), (0.097, 0.5, 0.35), (-0.4 + i * 0.2, 0, 0)) for i in range(5)],
    *[rbox(0.02, (0.46, 0.03, 0.47), (0, s * 0.3, 0), part=1.0, low=True) for s in (1, -1)])
P["barrel"] = lambda lo: turned([(0.4, -0.5), (0.5, 0), (0.4, 0.5)], 8 if lo else 16)
P["log"] = lambda lo: turned([(0.49, -0.5), (0.49, 0.5)], 6 if lo else 12)
P["pillar"] = lambda lo: turned([(0.5, -0.5), (0.5, 0.5)] if lo else [(0.46, -0.5), (0.5, -0.45), (0.5, 0.45), (0.46, 0.5)], 8 if lo else 16)
P["hay"] = lambda lo: turned([(0.45, -0.5), (0.5, -0.4), (0.5, 0.4), (0.45, 0.5)], 7 if lo else 14)
P["crate"] = lambda lo: rbox(0.04, low=lo)


def blob(lo, seed=0, amp=0.0, sq=2.0):
    n = 6 if lo else 12
    m = 4 if lo else 8
    prof = [(math.cos(a) * 0.5, math.sin(a) * 0.5) for a in np.linspace(-math.pi / 2, math.pi / 2, m + 1)[1:-1]]
    V, T = lathe(prof, n)
    V[-2] = (0, 0.5, 0)
    V[-1] = (0, -0.5, 0)
    V = V * (1 + amp * noise(V * 2.2 + seed * 7.1, seed))[:, None]
    V = np.clip(V, -0.5, 0.5)
    return Geo().add(V, T, (0.2, 1, 0))


P["ball"] = lambda lo: blob(lo)
P["hearth"] = lambda lo: join(rbox(0.08, (0.42, 0.36, 0.4), (0, 0, 0), low=lo), rbox(0.03, (0.5, 0.05, 0.48), (0, 0.4, 0), low=lo),
                              rbox(0.02, (0.24, 0.2, 0.02), (0, 0, 0.41), part=1.0, low=True))
P["bell"] = lambda lo: join(turned([(0.5, -0.5), (0.4, -0.35), (0.28, 0.1), (0.2, 0.3)], 8 if lo else 16), rbox(0.03, (0.3, 0.08, 0.08), (0, 0.4, 0), part=1.0, low=lo))
P["hat"] = lambda lo: join(turned([(0.5, -0.5), (0.5, -0.44)], 8 if lo else 16), turned([(0.3, -0.44), (0.34, 0.5)], 8 if lo else 16), turned([(0.32, -0.42), (0.33, -0.25)], 8 if lo else 16, part=1.0))


def carrot(lo):
    V, T = lathe([(0.3, -0.5), (0.5, -0.4), (0.3, 0.1), (0.05, 0.5)], 5 if lo else 9)
    return Geo().add(V @ rot('x', math.pi / 2).T, T, (0.2, 1, 0))


P["carrot"] = carrot
P["sail"] = lambda lo: join(rbox(0.02, (0.5, 0.05, 0.3), (0, 0, 0), low=lo), rbox(0.02, (0.42, 0.45, 0.06), (0.08, 0, 0.2), part=1.0, low=lo))


def flag(lo):
    n = 3 if lo else 12
    m = 1 if lo else 3
    V, Q, S = box_grid(np.linspace(-0.5, 0.5, n + 1), np.linspace(-0.5, 0.5, m + 1), [-0.2, 0.2])
    V[:, 0] -= np.where(V[:, 0] > 0.49, (0.5 - np.abs(V[:, 1])) * 0.3, 0)
    V[:, 2] += np.sin(V[:, 0] * 9) * 0.2 * (V[:, 0] + 0.5)
    return Geo().add(V, tri_quads(V, Q), (0.1, 1, 0), sharp=0.8)


P["flag"] = flag
P["wheel"] = lambda lo: join(turned([(0.5, -0.4), (0.5, 0.4)], 8 if lo else 16), turned([(0.12, -0.5), (0.12, 0.5)], 6 if lo else 10))


def cap(lo, seed=0):
    k = 0.12
    xs = [-0.5, 0.5] if lo else [-0.5, -0.4, -0.15, 0.15, 0.4, 0.5]
    V, Q, S = box_grid(xs, [-0.5, 0.0, 0.5] if not lo else [-0.5, 0.5], xs)
    e = np.maximum(np.abs(V[:, 0]), np.abs(V[:, 2]))
    top = V[:, 1] > 0.4
    V[:, 1] -= np.where(top, sstep(0.3, 0.5, e) * 0.35, 0)
    V[:, [0, 2]] *= np.where(top, 0.96, np.where(V[:, 1] > -0.1, 1.1, 1.0))[:, None]
    return Geo().add(V, tri_quads(V, Q), (0.2, 1, 0))


for i, n in enumerate(("cap_a", "cap_b", "cap_c")):
    P[n] = lambda lo, i=i: cap(lo, i)
for i, n in enumerate(("clump_a", "clump_b", "clump_c")):
    P[n] = lambda lo, i=i: blob(True, i, 0.25)


def shard(lo, seed):
    r = np.random.default_rng(seed)
    n = 4 if lo else 6
    a = np.sort(r.uniform(0, TAU, n)) * 0.3 + np.arange(n) / n * TAU * 0.85
    rad = r.uniform(0.32, 0.48, n)
    B = np.stack([np.cos(a) * rad, np.full(n, -0.5), np.sin(a) * rad], 1)
    U = B * [0.8, 0, 0.8]
    U[:, 1] = 0.12 + U[:, 0] * 0.5
    V = np.concatenate([B, U, [[0.05, 0.5, 0.02], [0, -0.5, 0]]])
    T = []
    for i in range(n):
        j = (i + 1) % n
        T += [(i, n + i, n + j), (i, n + j, j), (n + i, 2 * n, n + j), (i, j, 2 * n + 1)]
    return Geo().add(V, T, (0.5, 1, 0), flat=True)


for i, n in enumerate(("shard_a", "shard_b", "shard_c", "shard_d")):
    P[n] = lambda lo, i=i: shard(lo, i + 3)
P["icicle"] = lambda lo: turned([(0.03, -0.5), (0.2, -0.1), (0.35, 0.3), (0.5, 0.5)], 4 if lo else 6)

NAMES = list(P)
tri = {}
for n in NAMES:
    tri[n] = put_piece(n, P[n](False))
    tri[n + "_lo"] = put_piece(n + "_lo", P[n](True))
size = export([x for n in NAMES for x in (n, n + "_lo")], os.path.join(MODELS, "kit.glb"))
result = {"tris": tri, "bytes": size, "count": len(tri)}
