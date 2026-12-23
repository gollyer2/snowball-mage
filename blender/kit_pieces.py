# The breakable pieces of the valley: hewn stone, brick, timber, tiles, snow caps, ice and props.
# Run through the Blender MCP; set WANT to a list of names to rebuild only those.
exec(compile(open(r"D:\snowball-mage\blender\kit_lib.py", encoding="utf-8").read(), "kit_lib.py", "exec"))

PIECES = {}


def piece(*names):
    def deco(fn):
        for i, n in enumerate(names):
            PIECES[n] = (fn, i)
        return fn
    return deco


def fit(V, lo=-0.5, hi=0.5, axes=(0, 1, 2)):
    """Stretch a point cloud so it touches the unit cube on every side."""
    V = V.copy()
    for k in axes:
        a, b = V[:, k].min(), V[:, k].max()
        V[:, k] = lo + (V[:, k] - a) / (b - a) * (hi - lo)
    return V


def from_field(f, xs, ys, zs, part=0.0, steps=7, ne=0.02, rw=0.05, gain=2.6, start=None, wear_floor=0.0, soft=0.0):
    """Box grid pushed onto a distance field, with normals, wear and occlusion read from the field."""
    V, Q, S = box_grid(xs, ys, zs)
    P = project(f, V if start is None else start(V), steps)
    T = tri_quads(P, Q, f)
    N = grad(f, P, ne)
    if soft:
        N = norm(N * (1 - soft) + weighted_normals(P, T) * soft)
    wear, occ = wear_ao(f, P, N, rw=rw, gain=gain)
    return P, T, N, np.stack([np.maximum(wear, wear_floor), occ, np.full(len(P), part)], 1), Q, S


# ----------------------------------------------------------------------------- things cut by planes

AX = np.eye(3)


def edge_plane(ax, s1, s2, w, lean=0.0, tilt=0.0, half=(0.5, 0.5, 0.5), at=0.0):
    """Chamfer along the box edge that runs along ax. w: width taken off each face (a number or a
    pair), lean: how much more one face loses than the other, tilt: change of width along the edge."""
    o1, o2 = (ax + 1) % 3, (ax + 2) % 3
    w1, w2 = (w, w) if np.isscalar(w) else w
    w1, w2 = w1 * (1 + lean), w2 * (1 - lean)
    n = AX[o1] * s1 / w1 + AX[o2] * s2 / w2
    c = AX[o1] * s1 * half[o1] + AX[o2] * s2 * half[o2] + AX[ax] * at
    ln = np.linalg.norm(n)
    n = n / ln + AX[ax] * tilt
    return n, (n / np.linalg.norm(n)) @ (c - AX[o1] * s1 * w1), 'edge'


def corner_plane(s, dep, n=(1, 1, 1), half=(0.5, 0.5, 0.5)):
    s = np.asarray(s, float)
    v = norm(s * np.asarray(n, float))
    return v, v @ (s * np.asarray(half)) - dep, 'corner'


def face_plane(ax, s, tilt=(0, 0), half=0.5):
    n = AX[ax] * s + AX[(ax + 1) % 3] * tilt[0] + AX[(ax + 2) % 3] * tilt[1]
    return n, half / np.linalg.norm(n), 'main'


def inner_rect(X, n, o1, o2, h1, h2, margin):
    """Four points just inside a carved face, near the box lines, pulled in where corners were cut."""
    m = len(X)
    c = X.mean(0)
    out = []
    for s1, s2 in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        q = np.array([s1 * h1, s2 * h2], float)
        for _ in range(12):
            worst = 0
            for i in range(m):
                a, b = X[i][[o1, o2]], X[(i + 1) % m][[o1, o2]]
                e = b - a
                L = np.linalg.norm(e)
                if L < 1e-6:
                    continue
                nn = np.array([-e[1], e[0]]) / L
                d = (q - a) @ nn - margin
                if d < worst - 1e-9:
                    worst = d
                    push = nn
            if worst > -1e-6:
                break
            q = q - push * worst
        p = np.zeros(3)
        p[o1], p[o2] = q
        ax = 3 - o1 - o2
        p[ax] = c[ax] - (n[o1] * (q[0] - c[o1]) + n[o2] * (q[1] - c[o2])) / n[ax]
        out.append(p)
    return np.array(out)


def bridge(A, B, ia, ib):
    """Triangles between an outer and an inner convex loop, both listed the same way round."""
    c = B.mean(0)
    aa, ab = (np.unwrap(np.arctan2((Z - c)[:, 1], (Z - c)[:, 0])) for Z in (A, B))
    na, nb = len(A), len(B)
    j = int(np.argmin([np.linalg.norm(A[0] - q) for q in B]))
    i, T = 0, []
    ca = cb = 0
    while ca < na or cb < nb:
        i1, j1 = (i + 1) % na, (j + 1) % nb
        if cb >= nb:
            step_a = True
        elif ca >= na:
            step_a = False
        else:
            step_a = np.linalg.norm(A[i1] - B[j]) <= np.linalg.norm(A[i] - B[j1])
        if step_a:
            T.append((ia[i], ia[i1], ib[j]))
            i, ca = i1, ca + 1
        else:
            T.append((ia[i], ib[j1], ib[j]))
            j, cb = j1, cb + 1
    return T


def solid(planes, ring=0.07, lift=0.010, part=0.0, wear=None, weights=None, shade=0.12, power=1.0, crown=0.0, fit_to=True, ends=None):
    """Mesh of a carved solid. Big faces get an inner ring, so wear and rounding stay near the edges.
    ends = (axis, part) marks both faces across that axis with another part number."""
    V, F = carve(planes)
    pts = [p for p in V]
    T, W, tag_of = [], [], []
    inner = set()
    weights = {'main': 3.0, 'edge': 1.0, 'corner': 1.4, **(weights or {})}
    for tag, ids in F:
        base = tag.split(':')[0]
        X = V[ids]
        n = norm(np.sum(np.cross(X - X[0], np.roll(X, -1, 0) - X[0]), 0))
        if base == 'main' and ring:
            ax = int(np.abs(n).argmax())
            rg = ring if np.isscalar(ring) else ring[ax]
            o1, o2 = (ax + 1) % 3, (ax + 2) % 3
            if n[ax] < 0:
                o1, o2 = o2, o1
            r1, r2 = (rg, rg) if np.isscalar(rg) else (rg[(ax + 1) % 3], rg[(ax + 2) % 3]) if len(rg) == 3 else rg
            if n[ax] < 0 and not np.isscalar(rg):
                r1, r2 = r2, r1
            I = inner_rect(X, n, o1, o2, 0.5 - r1, 0.5 - r2, 0.028) + n * lift
            k0 = len(pts)
            pts += list(I)
            inner.update(range(k0, k0 + 4))
            t = bridge(X[:, [o1, o2]], I[:, [o1, o2]], ids, list(range(k0, k0 + 4)))
            T += t
            W += [weights['main']] * len(t)
            tag_of += [tag] * len(t)
            P = np.array(pts)
            if crown:
                k = len(pts)
                pts.append(I.mean(0) + n * crown)
                inner.add(k)
                t = [(k0 + i, k0 + (i + 1) % 4, k) for i in range(4)]
            else:
                t = tri_poly(P, list(range(k0, k0 + 4)))
        else:
            t = tri_poly(V, ids)
        T += t
        W += [weights.get(base, 1.0)] * len(t)
        tag_of += [tag] * len(t)
    P, T, W = np.array(pts), np.array(T, int), np.array(W)
    if fit_to:
        P = fit(P)
    c = face_normals(P, T)
    A = np.linalg.norm(c, axis=1, keepdims=True)
    fn = c / np.maximum(A, 1e-12)
    ang = corner_angles(P, T)
    N = np.zeros_like(P)
    for k in range(3):
        np.add.at(N, T[:, k], fn * A ** power * W[:, None] * ang[:, k:k + 1])
    N = norm(N)
    r = np.random.default_rng(len(P) * 7 + 3)
    C = np.zeros((len(P), 3))
    edge_wear = r.uniform(0.72, 1.0, len(P))
    for i in range(len(P)):
        C[i, 0] = 0.0 if i in inner else edge_wear[i]
    C[:, 1] = 1 - shade * sstep(0.25, -0.5, P[:, 1])
    C[:, 2] = part
    if wear is not None:
        C[:, 0] = np.clip(wear(P, C[:, 0]), 0, 1)
    g = Geo()
    mains = np.array([t.startswith('main') for t in tag_of])
    groups = [(np.ones(len(T), bool), part, None)]
    if not ring and wear is None:
        groups = [(mains, part, 0.12), (~mains, part, None)]
    if ends is not None:
        ax, p2 = ends
        is_end = mains & (np.abs(fn[:, ax]) > 0.8)
        groups = [(sel & ~is_end, prt, w) for sel, prt, w in groups] + [(is_end, p2, 0.12 if not ring and wear is None else None)]
    for sel, prt, w in groups:
        if not sel.any():
            continue
        C2 = C.copy()
        C2[:, 2] = prt
        if w is not None:
            C2[:, 0] = w
        g.add(P, T[sel], C2, N)
    return g


# --------------------------------------------------------------------------------- small carpentry

def unslice(P, size, corner=0.15):
    """Real metres (centred) to the unit cube, undoing the game's stretch at a typical size."""
    P = np.asarray(P, float)
    out = np.empty_like(P)
    for k in range(3):
        h = size[k] / 2
        c = min(corner, 0.34 * size[k])
        a = np.abs(P[:, k])
        out[:, k] = np.sign(P[:, k]) * np.where(a <= h - c, a / (h - c) * 0.35, 0.5 - (h - a) / c * 0.15)
    return out


def remap(g, fn):
    """Move every point of a Geo through fn; normals follow the bend."""
    V, T, N, C = g.arrays()
    e = 1e-4
    J = np.stack([(fn(V + np.eye(3)[k] * e) - fn(V - np.eye(3)[k] * e)) / (2 * e) for k in range(3)], -1)
    J = J + np.eye(3) * 1e-6
    out = Geo()
    out.V, out.T, out.C, out.n = [fn(V)], [T], [C], len(V)
    out.N = [norm(np.einsum('nij,nj->ni', np.linalg.inv(J).transpose(0, 2, 1), N))]
    return out


def oriented(V, T):
    v = (V[T[:, 0]] * np.cross(V[T[:, 1]], V[T[:, 2]])).sum()
    return T if v > 0 else T[:, ::-1]


def frame_of(d, up=(0, 0, 1)):
    d = norm(np.asarray(d, float))
    up = np.asarray(up, float)
    if abs(d @ norm(up)) > 0.98:
        up = np.array([1.0, 0, 0])
    side = norm(np.cross(up, d))
    return side, np.cross(d, side), d


def bar(a, b, w, h, up=(0, 0, 1), bev=0.0, part=0.0, r=0.7, flat=0.12, g=1.0, w2=None, h2=None, caps=(True, True), G=None):
    """Timber or iron from a to b. w across, h along up. bev > 0 rounds the four long arrises."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    s, u, d = frame_of(b - a, up)
    w2, h2 = w if w2 is None else w2, h if h2 is None else h2

    def ring(c, w, h):
        x, y = w / 2, h / 2
        if not bev:
            q = [(-x, -y), (x, -y), (x, y), (-x, y)]
        else:
            e = min(bev, x * 0.8, y * 0.8)
            q = [(-x + e, -y), (x - e, -y), (x, -y + e), (x, y - e), (x - e, y), (-x + e, y), (-x, y - e), (-x, -y + e)]
        return np.array([c + s * i + u * j for i, j in q])
    A, B = ring(a, w, h), ring(b, w2, h2)
    n = len(A)
    V = np.concatenate([A, B])
    out = G or Geo()
    N = weighted_normals_box(V, n)
    for i in range(n):
        j = (i + 1) % n
        T = np.array([(i, j, n + j), (i, n + j, n + i)])
        main = (not bev) or i % 2 == 0
        idx = [i, j, n + j, n + i]
        P = V[idx]
        fnn = norm(np.cross(P[1] - P[0], P[3] - P[0]))
        out.add(P, [(0, 1, 2), (0, 2, 3)], ((flat if (main and bev) else r), g, part), np.tile(fnn, (4, 1)) if not bev else (np.tile(fnn, (4, 1)) * 0.9 + N[idx] * 0.35 if main else N[idx]))
    for k, (R0, dirn) in enumerate(((A, -d), (B, d))):
        if not caps[k]:
            continue
        ids = list(range(n))
        t = tri_poly(R0, ids)
        t = [q[::-1] for q in t] if k == 0 else t
        out.add(R0, t, (r * 0.6, g, part), np.tile(dirn, (n, 1)))
    return out


def weighted_normals_box(V, n):
    """Normals half way between neighbouring sides of a prism."""
    N = np.zeros_like(V)
    for i in range(n):
        j = (i + 1) % n
        f = norm(np.cross(V[j] - V[i], V[n + i] - V[i]))
        for k in (i, j, n + i, n + j):
            N[k] += f
    return norm(N)


def studs(points, r, h, n=(0, 0, 1), sides=4, part=1.0, G=None, turn=0.78):
    """Hammered nail heads: little pyramids."""
    out = G or Geo()
    s, u, d = frame_of(n, (0, 1, 0))
    for p in points:
        p = np.asarray(p, float)
        V = [p + (s * math.cos(turn + k / sides * TAU) + u * math.sin(turn + k / sides * TAU)) * r for k in range(sides)] + [p + d * h]
        V = np.array(V)
        T = [(k, (k + 1) % sides, sides) for k in range(sides)]
        fn = face_normals(V, np.array(T))
        if (fn @ d).sum() < 0:
            T = [t[::-1] for t in T]
        out.add(V, T, (0.9, 1.0, part), flat=True)
    return out


def plate(outline, z0, z1, bev=0.0, part=1.0, r=0.8, back=False, G=None, face=0.2):
    """Flat iron cut to an outline in x,y (anticlockwise seen from +z), raised from z0 to z1."""
    out = G or Geo()
    O = np.asarray(outline, float)
    m = len(O)
    if bev:
        I = inset(np.column_stack([O, np.full(m, z1)]), list(range(m)), bev, np.array([0, 0, 1.0]))[:, :2]
        zmid = z1 - (z1 - z0) * 0.45
    else:
        I, zmid = O, z1
    base, mid, top = np.column_stack([O, np.full(m, z0)]), np.column_stack([O, np.full(m, zmid)]), np.column_stack([I, np.full(m, z1)])
    out.add(top, tri_poly(top, list(range(m))), (face, 1.0, part), np.tile([0, 0, 1.0], (m, 1)))
    rings = [(base, mid)] + ([(mid, top)] if bev else [])
    for A, B in rings:
        for i in range(m):
            j = (i + 1) % m
            P = np.array([A[i], A[j], B[j], B[i]])
            f = norm(np.cross(P[1] - P[0], P[2] - P[0]))
            out.add(P, [(0, 1, 2), (0, 2, 3)], (r, 1.0, part), np.tile(f, (4, 1)))
    if back:
        out.add(base, [t[::-1] for t in tri_poly(base, list(range(m)))], (0.2, 0.7, part), np.tile([0, 0, -1.0], (m, 1)))
    return out


def sweep(path, section, closed=False, up=(0, 0, 1), col=(0.5, 1, 0), caps=True, smooth=True, scale=None, frames=None, G=None, colf=None):
    """Run a cross section (k x 2, any winding) along a path."""
    path = np.asarray(path, float)
    section = np.asarray(section, float)
    m, k = len(path), len(section)
    V = []
    for i in range(m):
        if closed:
            d = path[(i + 1) % m] - path[i - 1]
        else:
            d = path[min(i + 1, m - 1)] - path[max(i - 1, 0)]
        s, u, d = frame_of(d, up if frames is None else frames[i])
        sc = 1.0 if scale is None else scale[i]
        sc = np.broadcast_to(sc, (2,))
        for x, y in section:
            V.append(path[i] + s * x * sc[0] + u * y * sc[1])
    V = np.array(V)
    T = []
    for i in range(m if closed else m - 1):
        a, b = i * k, ((i + 1) % m) * k
        for j in range(k):
            j2 = (j + 1) % k
            T += [(a + j, a + j2, b + j2), (a + j, b + j2, b + j)]
    if caps and not closed:
        t = tri_poly(V[:k], list(range(k)))
        T += [q[::-1] for q in t]
        T += [tuple(x + (m - 1) * k for x in q) for q in tri_poly(V[(m - 1) * k:], list(range(k)))]
    T = oriented(V, np.array(T, int))
    out = G or Geo()
    C = np.tile(np.asarray(col, float), (len(V), 1)) if colf is None else colf(V)
    out.add(V, T, C, sharp=None if smooth else 0.7)
    return out


# ----------------------------------------------------------------------------------------- stone

def stone_planes(seed, w=(0.035, 0.062), corner=(0.055, 0.10), tilt=0.05, face=0.012, double=0.4, through=0.020, extra=()):
    """Six faces, twelve arrises, eight corners, none of them quite true. The arrises that run through
    the wall (along z) stay tight, or daylight would show at every joint."""
    r = np.random.default_rng(seed)
    P = []
    for ax in range(3):
        for s in (1, -1):
            P.append(face_plane(ax, s, r.uniform(-face, face, 2)))
    for ax in range(3):
        for s1 in (1, -1):
            for s2 in (1, -1):
                if ax == 2:
                    P.append(edge_plane(ax, s1, s2, through * r.uniform(0.8, 1.2), r.uniform(-0.2, 0.2)))
                    continue
                a = r.uniform(*w)
                P.append(edge_plane(ax, s1, s2, a, r.uniform(-0.3, 0.3), r.uniform(-tilt, tilt) * 0.5))
                if r.random() < double:
                    P.append(edge_plane(ax, s1, s2, a * r.uniform(0.75, 0.95), r.uniform(-0.45, 0.45), r.uniform(0.05, 0.10) * r.choice([-1, 1])))
    for sx in (1, -1):
        for sy in (1, -1):
            for sz in (1, -1):
                P.append(corner_plane((sx, sy, sz), r.uniform(*corner), (r.uniform(0.8, 1.25), r.uniform(0.8, 1.25), r.uniform(0.9, 1.5))))
    return P + list(extra)


STONES = [
    dict(seed=11, extra=[corner_plane((1, 1, 1), 0.135, (1, 1.2, 1.1)), corner_plane((-1, -1, -1), 0.125, (1.2, 0.8, 1)),
                         edge_plane(0, -1, 1, 0.078, 0.35, -0.06), corner_plane((-1, 1, -1), 0.130, (0.8, 1.3, 1.1)), edge_plane(1, 1, -1, 0.070, 0.2, 0.06),
                         edge_plane(1, -1, 1, 0.074, -0.35, 0.05), corner_plane((1, -1, 1), 0.122, (1.1, 1.0, 1.3)), corner_plane((-1, 1, 1), 0.118, (0.9, 1.3, 1.0)),
                         edge_plane(0, 1, -1, 0.072, 0.3, 0.07), edge_plane(1, -1, -1, 0.076, 0.35, -0.07)]),
    dict(seed=24, w=(0.03, 0.055), extra=[edge_plane(0, 1, 1, 0.082, 0.25, 0.05), corner_plane((-1, -1, 1), 0.14, (1, 1.1, 1.2)), corner_plane((1, 1, -1), 0.13, (1, 1, 1))]),
    dict(seed=37, w=(0.055, 0.085), corner=(0.085, 0.125), double=0.9, through=0.028),
    dict(seed=58, w=(0.024, 0.044), corner=(0.035, 0.08), extra=[edge_plane(1, 1, 1, 0.075, -0.2, 0.07), corner_plane((-1, 1, 1), 0.15, (0.9, 1.2, 1.2)), corner_plane((1, -1, -1), 0.13, (1, 1, 1.2)),
                                                                            edge_plane(0, 1, -1, 0.066, 0.3, -0.05), corner_plane((-1, -1, 1), 0.125, (1.3, 0.9, 1.0)), edge_plane(1, -1, -1, 0.060, -0.3, -0.06),
                                                                            corner_plane((1, 1, 1), 0.12, (1.2, 1.0, 1.0)), corner_plane((-1, 1, -1), 0.118, (1.0, 1.2, 1.1)), corner_plane((1, -1, 1), 0.112, (1.2, 1.1, 0.9)),
                                                                            edge_plane(0, -1, 1, 0.058, 0.3, 0.05), edge_plane(0, 1, 1, 0.062, -0.35, 0.07)]),
]


def low_box(w=0.05, part=0.0, wear=0.35, half=(0.5, 0.5, 0.5), ends=None, through=None):
    """44 triangles: a box with bevelled arrises, for the distance and for shadows."""
    P = [face_plane(ax, s, half=half[ax]) for ax in range(3) for s in (1, -1)]
    P += [edge_plane(ax, a, b, w, half=half) for ax in range(3) for a in (1, -1) for b in (1, -1)]
    P += [corner_plane((a, b, c), w * 2 / math.sqrt(3), half=half) for a in (1, -1) for b in (1, -1) for c in (1, -1)]
    return solid(P, ring=0, lift=0, wear=lambda P, w: w * 0 + wear, ends=ends, part=part, fit_to=half == (0.5, 0.5, 0.5))


@piece("stone_a", "stone_b", "stone_c", "stone_d")
def stone(i, lo):
    if lo:
        return low_box([0.05, 0.045, 0.075, 0.036][i])
    return solid(stone_planes(**STONES[i]), ring=0.135, lift=0.012, crown=0.004)



# --------------------------------------------------------------------------- brick, timber, plaster

@piece("brick_a", "brick_b")
def brick(i, lo):
    if lo:
        return low_box([0.045, 0.06][i])
    pl = stone_planes(seed=[71, 83][i], w=[(0.035, 0.055), (0.05, 0.075)][i], corner=[(0.06, 0.085), (0.08, 0.115)][i],
                      double=0.0, face=0.008, through=0.022)
    return solid(pl, ring=0.13, lift=0.010)


def beam_planes(seed, w=(0.05, 0.085), double=1.0, corner=(0.06, 0.10), face=0.010, half=(0.5, 0.5, 0.5)):
    r = np.random.default_rng(seed)
    P = [face_plane(ax, s, r.uniform(-face, face, 2), half[ax]) for ax in range(3) for s in (1, -1)]
    for ax in range(3):
        for s1 in (1, -1):
            for s2 in (1, -1):
                a = r.uniform(*w) * (1.0 if ax == 0 else 0.75)
                if ax == 0 and r.random() < double:
                    # adze flats: two strokes that meet somewhere along the arris
                    t = r.uniform(0.035, 0.065) * r.choice([-1, 1])
                    l = r.uniform(-0.25, 0.25)
                    P.append(edge_plane(ax, s1, s2, a, l, t, half))
                    P.append(edge_plane(ax, s1, s2, a * r.uniform(0.85, 1.05), l + r.uniform(-0.3, 0.3), -t * r.uniform(0.6, 1.2), half))
                else:
                    P.append(edge_plane(ax, s1, s2, a, r.uniform(-0.25, 0.25), r.uniform(-0.03, 0.03), half))
    for sx in (1, -1):
        for sy in (1, -1):
            for sz in (1, -1):
                P.append(corner_plane((sx, sy, sz), r.uniform(*corner), (r.uniform(0.9, 1.5), 1, 1), half))
    return P


@piece("beam_a", "beam_b")
def beam(i, lo):
    if lo:
        return low_box([0.06, 0.075][i], ends=(0, 0.5))
    return solid(beam_planes([311, 327][i], w=[(0.05, 0.08), (0.065, 0.10)][i], double=[0.75, 1.0][i]), ring=(0.10, 0.17, 0.17), lift=0.006, ends=(0, 0.5))


@piece("plank_a", "plank_b")
def plank(i, lo):
    """Long side x, thin y. The ends cup and split a little."""
    if lo:
        g = low_box(0.0, wear=0.35) if False else solid(
            [face_plane(ax, s) for ax in range(3) for s in (1, -1)]
            + [edge_plane(0, a, b, (0.16, 0.026)) for a in (1, -1) for b in (1, -1)], ring=0)
        return g
    r = np.random.default_rng([401, 433][i])
    xs = [[-0.5, -0.40, -0.05, 0.40, 0.5], [-0.5, -0.42, 0.10, 0.38, 0.5]][i]
    zs = [-0.5, -0.47, 0.47, 0.5]
    # end splits: a crack line that opens towards the end
    crack = [(1, 0.17, 0.030), (-1, -0.22, 0.022)] if i == 0 else [(-1, 0.12, 0.034), (1, -0.05, 0.018)]
    g = Geo()
    cup = [0.10, -0.12][i]

    def shape(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        e = sstep(0.34, 0.5, np.abs(x))
        # cupping across the ends, a lazy twist, and edges that wander
        dy = e * cup * (np.abs(z) * 2) ** 1.5 * 0.9 + 0.07 * np.sin(x * 5.0 + i * 2) * z * 2 * e
        half = 0.5 - 0.10 * e * np.abs(np.sin(z * 7 + i))
        y2 = np.clip(y * 0.90 + dy * 0.6, -half, half)
        z2 = z + 0.010 * np.sin(x * 9.0 + 1.3 + i) * np.sign(z) * (np.abs(z) > 0.45) - 0.006 * np.sign(z)
        return np.stack([x + 0.012 * np.sin(z * 9 + i * 3 + np.sign(x)) * e - 0.012 * np.sign(x) * e, y2, z2], 1)

    def seg(z0, z1, cols, notch0=None):
        pass
    # Cross section: chamfered rectangle, eight points, run through the x stations.
    sec = [(-0.47, -0.5), (0.47, -0.5), (0.5, -0.30), (0.5, 0.30), (0.47, 0.5), (-0.47, 0.5), (-0.5, 0.30), (-0.5, -0.30)]
    V = np.array([(x, y, z) for x in xs for z, y in sec], float)
    n, m = len(sec), len(xs)
    P = shape(V)
    P = fit(P)
    F = []
    for a in range(m - 1):
        for j in range(n):
            k = (j + 1) % n
            F.append((a * n + j, a * n + k, (a + 1) * n + k, (a + 1) * n + j))
    T = tri_quads(P, np.array(F))
    T = oriented(P, np.concatenate([T, [q[::-1] for q in tri_poly(P[:n], list(range(n)))], [tuple(x + (m - 1) * n for x in q) for q in tri_poly(P[(m - 1) * n:], list(range(n)))]]))
    fn = norm(face_normals(P, T))
    N = weighted_normals(P, T, 1.0)
    end = np.abs(fn[:, 0]) > 0.8
    flat = np.abs(fn[:, 1]) > 0.8
    C = np.zeros((len(P), 3))
    C[:, 1] = 1
    C[:, 0] = 0.95
    g.add(P, T[~end & ~flat], C, N)
    Cf = C.copy()
    Cf[:, 0] = np.where(np.abs(V[:, 0]) > 0.45, 0.8, 0.10)
    g.add(P, T[flat], Cf, N)
    Ce = C.copy()
    Ce[:, 0], Ce[:, 2] = 0.35, 0.5
    g.add(P, T[end], Ce, np.where(np.abs(V[:, :1]) > 0.45, np.sign(V[:, :1]) * np.array([[1.0, 0, 0]]), N))
    # cracks: thin dark wedges let into the face near the ends
    for sx, zc, w in crack:
        for sy in (1, -1):
            y = sy * 0.5
            q = np.array([(sx * 0.5, y, zc - w / 2), (sx * 0.5, y, zc + w / 2), (sx * 0.31, y, zc + 0.02 * sx)])
            P3 = q.copy()
            P3[:, 1] = sy * (0.5 - 0.10 * sstep(0.34, 0.5, np.abs(q[:, 0])))
            P3[:, 1] = surface_y(P, T[flat], q[:, [0, 2]], sy) + sy * 0.015
            P3[:, 1] = np.clip(P3[:, 1], -0.5, 0.5)
            t = np.array([(0, 1, 2)])
            if face_normals(P3, t)[0][1] * sy < 0:
                t = t[:, ::-1]
            g.add(P3, t, (0.0, 0.25, 0.0), np.tile([0, sy, 0], (3, 1)))
    return g


def surface_y(P, T, Q, s):
    """Height of the mesh's upper (s=1) or lower (s=-1) side under points (x, z)."""
    out = np.zeros(len(Q))
    for i, (x, z) in enumerate(Q):
        x = np.clip(x, P[:, 0].min() + 1e-3, P[:, 0].max() - 1e-3)
        best = None
        for t in T:
            a, b, c = P[t]
            d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])
            if abs(d) < 1e-9:
                continue
            u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d
            v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d
            if u >= -0.02 and v >= -0.02 and u + v <= 1.02:
                y = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1])
                if best is None or y * s > best * s:
                    best = y
        out[i] = best if best is not None else s * 0.5
    return out


@piece("panel")
def panel(i, lo):
    """Wall plaster: bulges a little, thins towards the timbers."""
    if lo:
        return solid([face_plane(ax, s) for ax in range(3) for s in (1, -1)], ring=0, wear=lambda P, w: w * 0 + 0.1)
    xs, ys = [-0.5, -0.40, 0.03, 0.41, 0.5], [-0.5, -0.41, 0.40, 0.5]
    V, Q, S = box_grid(xs, ys, [-0.5, 0.5])
    P = V.copy()
    ex, ey = np.abs(V[:, 0]), np.abs(V[:, 1])
    rim = (ex > 0.49) | (ey > 0.49)
    mid = np.abs(V[:, 0]) < 0.1
    s = np.sign(V[:, 2])
    z = np.where(rim, 0.34, np.where(mid, 0.5, 0.455))
    z = z + 0.02 * np.sin(V[:, 0] * 11 + V[:, 1] * 7 + s) * (~rim)
    P[:, 2] = s * np.clip(z, 0, 0.5)
    T = tri_quads(P, Q)
    N = weighted_normals(P, T, 1.0)
    C = np.stack([rim * 0.35, np.where(rim, 0.62, 1.0), np.zeros(len(P))], 1)
    return Geo().add(P, T, C, N)


# --------------------------------------------------------------------------------- roof coverings

def shingle(x0, w, z_end, cols, ytop, y0=-0.20, base=-0.36, camber=0.06, side=0.20, bev=0.045, drop=0.12, yaw=0.0, r=None, lip=1.0, seg=(0.0,)):
    """One tile of a course: high rounded lip at +z, tucked low at -z."""
    cols = np.asarray(cols, float)
    m = len(cols)
    ze = np.array([z_end(u) for u in cols])
    prof = -camber * np.abs(cols) ** 2 - np.where(np.abs(cols) > 0.99, side - camber, 0)
    x = cols * w / 2
    rows, R, G = [], [], []

    def y_at(z):
        t = (z + 0.5)
        return y0 + (ytop - y0) * t ** 0.9

    def row(z, dy, wear, occ, y_abs=None):
        yy = (y_at(z) + prof * (0.55 + 0.45 * (z + 0.5)) + dy) if y_abs is None else np.full(m, y_abs)
        rows.append(np.stack([x0 + x + yaw * z, yy, z], 1))
        R.append(np.broadcast_to(wear, (m,)).copy())
        G.append(np.broadcast_to(occ, (m,)).copy())
    side_dark = np.where(np.abs(cols) > 0.99, 0.55, 1.0)
    row(np.full(m, -0.5), 0, 0, 0.42)
    row(np.full(m, -0.36), 0, 0.0, side_dark)
    row(ze - bev, 0, 0.30, side_dark)
    row(ze, -drop, np.where(np.abs(cols) > 0.99, 0.7, 1.0) * lip, np.minimum(side_dark + 0.25, 1))
    row(ze + 0.0, 0, 0.0, 0.40, base)
    V = np.concatenate(rows)
    Q = []
    for a in range(len(rows) - 1):
        for j in range(m - 1):
            Q.append((a * m + j, (a + 1) * m + j, (a + 1) * m + j + 1, a * m + j + 1))
    k = len(V)
    # sides drop to the bed
    left, right = [], []
    for a in range(len(rows) - 1):
        for j, L in ((0, left), (m - 1, right)):
            p = rows[a][j].copy()
            p[1] = base
            L.append(p)
    V = np.concatenate([V, left, right])
    n1 = len(rows) - 1
    lb = [k + a for a in range(n1)] + [(len(rows) - 1) * m]
    rb = [k + n1 + a for a in range(n1)] + [(len(rows) - 1) * m + m - 1]
    T = list(tri_quads(V, np.array(Q)))
    for a in range(n1):
        if a < n1 - 1:
            T += [(a * m, lb[a], lb[a + 1]), (a * m, lb[a + 1], (a + 1) * m)]
            T += [(a * m + m - 1, rb[a + 1], rb[a]), (a * m + m - 1, (a + 1) * m + m - 1, rb[a + 1])]
        else:
            T += [(a * m, lb[a], (a + 1) * m), (a * m + m - 1, (a + 1) * m + m - 1, rb[a])]
    back = [lb[0]] + list(range(m)) + [rb[0]]
    T += tri_poly(V, back)
    C = np.zeros((len(V), 3))
    C[:, 1] = 0.40
    C[:len(rows) * m, 0] = np.concatenate(R)
    C[:len(rows) * m, 1] = np.concatenate(G)
    T = np.array(T, int)
    N = weighted_normals(V, T, 1.0)
    return V, T, C, N


def bed(y1=-0.36, z=0.5, occ=0.55):
    """The board the tiles are pegged to: closes the course from below."""
    g = Geo()
    V, Q, S = box_grid([-0.5, 0.5], [-0.5, y1], [-0.5, z])
    T = tri_quads(V, Q)
    C = np.tile([0.0, occ, 0.0], (len(V), 1))
    return g.add(V, T, C, flat=True)


def course(lo, tiles, **kw):
    g = bed(y1=-0.30, occ=0.85) if lo else bed()
    if lo:
        for x0, w, ze, top in tiles:
            z = max(ze(u) for u in (-0.5, 0, 0.5))
            z2 = 0.45 * min(ze(-1.0), ze(1.0)) + 0.55 * z
            hw = w / 2 - 0.004
            zz = [(-hw, z2), (-hw * 0.45, z), (hw * 0.45, z), (hw, z2)]
            V = [(x0 - hw, -0.22, -0.5), (x0 + hw, -0.22, -0.5)] + [(x0 + x, top - 0.06, q) for x, q in zz] + [(x0 + x, -0.36, q) for x, q in zz]
            T = [(0, 2, 3), (0, 3, 1), (1, 3, 4), (1, 4, 5), (2, 6, 7), (2, 7, 3), (3, 7, 8), (3, 8, 4), (4, 8, 9), (4, 9, 5)]
            C = np.tile([0.35, 1, 0], (10, 1))
            C[6:, 1] = 0.62
            C[:2, 1] = 0.6
            V, T = np.array(V), np.array(T)
            up = norm(np.array([[(v[0] - x0) / hw * 0.28, 1.0, 0.25] for v in V[:6]]))
            g.add(V[:6], T[:4], C[:6], up)
            g.add(V[2:], T[4:] - 2, C[2:], np.tile(norm(np.array([0, 0.15, 1.0])), (8, 1)))
        return g
    for x0, w, ze, top in tiles:
        g.add(*shingle(x0, w - 0.008, ze, ytop=top, **kw))
    return clamp_unit(g)


def clamp_unit(g, m=0.5):
    for k in range(len(g.V)):
        g.V[k] = np.clip(g.V[k], -m, m)
    return g


def tail(z, drop, p=2.3, skew=0.0, bite=None):
    """Lower edge of a hand-made tile: rounded, a little askew, sometimes chipped."""
    def f(u):
        v = z - drop * abs(u) ** p + skew * u
        if bite and (u - bite[0]) * bite[1] > 0:
            v -= bite[2] * min(1.0, abs(u - bite[0]) / 0.5)
        return v
    return f


@piece("tile_a", "tile_b", "tile_c")
def tile(i, lo):
    W = [[0.336, 0.330, 0.334], [0.322, 0.346, 0.332], [0.345, 0.325, 0.330]][i]
    ze = [[tail(0.485, 0.15, skew=0.010), tail(0.450, 0.14, skew=-0.012), tail(0.495, 0.16)],
          [tail(0.460, 0.14, skew=-0.015), tail(0.500, 0.16, skew=0.006), tail(0.470, 0.13, bite=(0.25, 1, 0.13))],
          [tail(0.500, 0.17), tail(0.425, 0.13, skew=0.02), tail(0.480, 0.15, skew=-0.008)]][i]
    top = [[0.47, 0.42, 0.50], [0.44, 0.50, 0.41], [0.50, 0.40, 0.46]][i]
    x, T = -0.5, []
    for w, z, t in zip(W, ze, top):
        T.append((x + w / 2, w, z, t))
        x += w
    return course(lo, T, cols=[-1, -0.70, 0, 0.70, 1])


@piece("slate_a", "slate_b")
def slate(i, lo):
    rng = np.random.default_rng([511, 547][i])
    W = [[0.262, 0.238, 0.268, 0.232], [0.350, 0.300, 0.350]][i]
    top = [[0.40, 0.49, 0.36, 0.45], [0.49, 0.38, 0.45]][i]
    x, T = -0.5, []
    for j, (w, t) in enumerate(zip(W, top)):
        z = rng.uniform(0.44, 0.50)
        cut = rng.uniform(0.0, 0.035, 4)
        cut[rng.integers(0, 2) * 3] = rng.uniform(0.06, 0.10)
        T.append((x + w / 2, w, (lambda u, z=z, cut=cut: z - np.interp(u, [-1, -0.62, 0.5, 1], cut)), t))
        x += w
    return course(lo, T, cols=[-1, -0.62, 0.5, 1] if i == 0 else [-1, -0.7, 0.1, 0.72, 1], camber=0.02, side=0.12, bev=0.022, drop=0.14)


# ----------------------------------------------------------------------------- windows and doors

def clip2(poly, n, d):
    out = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        da, db = a @ n - d, b @ n - d
        if da <= 1e-9:
            out.append(a)
        if (da < -1e-9 and db > 1e-9) or (da > 1e-9 and db < -1e-9):
            out.append(a + (b - a) * da / (da - db))
    return out


@piece("window")
def window(i, lo):
    h = 0.385                       # half size of the glazed opening
    g = Geo()
    if lo:
        for s in (1, -1):
            bar((-0.5, s * 0.443, 0), (0.5, s * 0.443, 0), 0.115, 0.94, G=g)
            bar((s * 0.443, -h, 0), (s * 0.443, h, 0), 0.115, 0.84, caps=(False, False), G=g)
        for s in (1, -1):
            V = np.array([(-h, -h, s * 0.3), (h, -h, s * 0.3), (h, h, s * 0.3), (-h, h, s * 0.3)])
            T = [(0, 1, 2), (0, 2, 3)]
            g.add(V, T if s > 0 else [t[::-1] for t in T], (0.45, 0.85, 1.0), np.tile([0, 0, s], (4, 1)))
        return g
    r = np.random.default_rng(17)
    # rails run through, stiles stand between them, the sill is the heaviest
    bar((-0.5, 0.444, 0), (0.5, 0.444, 0), 0.112, 0.94, bev=0.022, G=g)
    bar((-0.5, -0.440, 0), (0.5, -0.440, 0), 0.120, 1.0, bev=0.026, G=g)
    for s in (1, -1):
        bar((s * 0.444, -h, 0), (s * 0.444, h, 0), 0.112, 0.86, bev=0.022, caps=(False, False), G=g)
    p = 2 * h / 3 * 1.0
    zg, zl = 0.27, 0.40
    for s in (1, -1):
        for a in range(-3, 3):
            for b in range(-3, 3):
                n1, n2 = np.array([1.0, 1.0]), np.array([1.0, -1.0])
                q = [np.array(v, float) for v in ((-9, -9), (9, -9), (9, 9), (-9, 9))]
                for n, d in ((n1, (a + 1) * p), (-n1, -a * p), (n2, (b + 1) * p), (-n2, -b * p),
                             (np.array([1.0, 0]), h), (np.array([-1.0, 0]), h), (np.array([0, 1.0]), h), (np.array([0, -1.0]), h)):
                    q = clip2(q, n, d)
                    if len(q) < 3:
                        break
                if len(q) < 3:
                    continue
                q = [v for k, v in enumerate(q) if np.linalg.norm(v - q[k - 1]) > 1e-5]
                if len(q) < 3:
                    continue
                q = np.array(q)
                c = q.mean(0)
                tilt = r.uniform(-0.10, 0.10, 2)
                V = np.column_stack([np.vstack([q, c]), np.full(len(q) + 1, s * zg)])
                m = len(q)
                T = [(k, (k + 1) % m, m) for k in range(m)]
                if face_normals(V, np.array(T))[0][2] * s < 0:
                    T = [t[::-1] for t in T]
                C = np.tile([1.0, 0.55, 1.0], (m + 1, 1))
                C[m] = (0.0, 1.0, 1.0)
                g.add(V, T, C, np.tile(norm(np.array([tilt[0], tilt[1], s])), (m + 1, 1)))
        w = 0.017
        for sg in (1, -1):
            for k in range(-2, 3):
                # the line x + sg*y = k p inside the opening
                pts = []
                for x in (-h, h):
                    y = (k * p - x) * sg
                    if abs(y) <= h + 1e-9:
                        pts.append((x, y))
                for y in (-h, h):
                    x = k * p - sg * y
                    if abs(x) < h - 1e-9:
                        pts.append((x, y))
                a, b = np.array(pts[0]), np.array(pts[1])
                d = norm(b - a)
                e = np.array([-d[1], d[0]]) * w
                V = np.array([[*(a - e), s * zg], [*a, s * zl], [*(a + e), s * zg], [*(b - e), s * zg], [*b, s * zl], [*(b + e), s * zg]])
                T = np.array([(0, 3, 4), (0, 4, 1), (1, 4, 5), (1, 5, 2)])
                if face_normals(V, T)[:, 2].sum() * s < 0:
                    T = T[:, ::-1]
                C = np.array([(0.2, 0.6, 0.5), (0.9, 1, 0.5), (0.2, 0.6, 0.5)] * 2)
                g.add(V, T, C, sharp=0.5)
    return g


DOOR = (1.5, 2.6, 0.14)


@piece("door")
def door(i, lo):
    if lo:
        g = low_box(0.03, wear=0.3)
        g = Geo()
        bar((0, -0.5, 0), (0, 0.5, 0), 1.0, 0.62, up=(0, 0, 1), G=g)
        for y in (0.30, -0.29):
            bar((-0.5, y, 0.31), (0.36, y, 0.31), 0.034, 0.22, up=(0, 0, 1), part=1.0, G=g)
        return g
    r = np.random.default_rng(29)
    g = Geo()
    W = np.array([0.205, 0.188, 0.222, 0.182, 0.203])
    W = W / W.sum()
    x = -0.5
    for k, w in enumerate(W):
        a, b = x + 0.0035, x + w - 0.0035
        zf, zb = 0.24 + r.uniform(0, 0.10), -0.24 - r.uniform(0, 0.06)
        top, bot = 0.5 - r.uniform(0, 0.006), -0.5 + r.uniform(0, 0.010)
        ln = r.uniform(-0.004, 0.004)
        bar(((a + b) / 2 + ln, bot, (zf + zb) / 2), ((a + b) / 2 - ln, top, (zf + zb) / 2), b - a, zf - zb, up=(0, 0, 1), bev=0.022, G=g, flat=0.05, r=0.75)
        x += w
    # two long straps with spear ends, forged a little unevenly
    for y, L in ((0.300, 0.40), (-0.292, 0.385)):
        t = 0.0145
        O = [(-0.5, y - t), (-0.2, y - t * 0.92), (L - 0.13, y - t * 0.80), (L - 0.075, y - t * 1.55), (L, y), (L - 0.075, y + t * 1.55), (L - 0.13, y + t * 0.80), (-0.2, y + t * 0.92), (-0.5, y + t)]
        plate(O, 0.22, 0.42, bev=0.004, G=g, r=0.85, face=0.35)
        studs([(-0.40, y, 0.41), (-0.20, y, 0.41), (0.005, y, 0.41), (0.19, y, 0.41)], 0.0145, 0.08, G=g)
    # ring and its rose, sized for the squeeze the middle of the piece gets
    cx, cy, sy = 0.335, -0.02, 0.42
    a = np.linspace(0, TAU, 6, endpoint=False)
    plate(np.stack([cx + np.cos(a) * 0.042, cy + 0.030 + np.sin(a) * 0.042 * sy], 1), 0.24, 0.38, bev=0.008, G=g, r=0.8, face=0.4)
    a = np.linspace(0, TAU, 9, endpoint=False) + 0.2
    ring = np.stack([cx + np.cos(a) * 0.052, cy + np.sin(a) * 0.052 * sy, np.full(9, 0.42) - 0.02 * np.sin(a)], 1)
    sec = np.array([(0.011, 0.0), (0.0, 0.075), (-0.011, 0.0)])
    V, T = [], []
    for k in range(9):
        d = np.array([math.cos(a[k]), math.sin(a[k]) * sy, 0])
        for u, v in sec:
            V.append(ring[k] + d * u / 1.0 + np.array([0, 0, v]))
    for k in range(9):
        k2 = (k + 1) % 9
        for j in range(3):
            j2 = (j + 1) % 3
            T += [(k * 3 + j, k2 * 3 + j, k2 * 3 + j2), (k * 3 + j, k2 * 3 + j2, k * 3 + j2)]
    V = np.array(V)
    V[:, 2] = np.minimum(V[:, 2], 0.5)
    g.add(V, oriented(V, np.array(T)), (0.9, 1, 1.0))
    # ledges across the back
    for y in (0.33, -0.31):
        bar((-0.46, y, -0.38), (0.46, y, -0.38), 0.048, 0.22, up=(0, 0, 1), bev=0.03, G=g, r=0.7)
    return clamp_unit(g)


# ------------------------------------------------------------------------------------- round things

def turned(prof, n, col, phase=0.0, rad=None, close=(True, True), sharp=None, G=None):
    """Turned shape listed from the bottom up. col(a, y, r, row) -> colour; rad(a, y, r, row) -> radius."""
    V, C = [], []
    for k, (r, y) in enumerate(prof):
        for i in range(n):
            a = phase + i / n * TAU
            rr = rad(a, y, r, k, i) if rad else r
            V.append((math.sin(a) * rr, y, math.cos(a) * rr))
            C.append(col(a, y, r, k, i) if callable(col) else col)
    Q = []
    for j in range(len(prof) - 1):
        for i in range(n):
            i2 = (i + 1) % n
            Q.append((j * n + i, j * n + i2, (j + 1) * n + i2, (j + 1) * n + i))
    V, C = np.array(V, float), np.array(C, float)
    T = tri_quads(V, np.array(Q))
    if close[0]:
        T = np.concatenate([T, [t[::-1] for t in tri_poly(V[:n], list(range(n)))]])
    if close[1]:
        o = (len(prof) - 1) * n
        T = np.concatenate([T, [tuple(x + o for x in t) for t in tri_poly(V[o:], list(range(n)))]])
    g = G or Geo()
    g.add(V, T, C, sharp=sharp)
    return g


def disc(y, r, n, up, col, centre=None, phase=0.0, G=None, cy=0.0, rim=None):
    """Fan with a centre point, facing up (1) or down (-1)."""
    V = [(math.sin(phase + i / n * TAU) * (r if rim is None else rim[i]), y, math.cos(phase + i / n * TAU) * (r if rim is None else rim[i])) for i in range(n)] + [(0, y + cy, 0)]
    T = [(i, (i + 1) % n, n) for i in range(n)]
    T = T if up > 0 else [t[::-1] for t in T]
    C = np.tile(np.asarray(col, float), (n + 1, 1))
    if centre is not None:
        C[n] = centre
    g = G or Geo()
    return g.add(np.array(V), T, C, np.tile([0, float(up), 0], (n + 1, 1)))


@piece("barrel")
def barrel(i, lo):
    R = lambda y: 0.405 + 0.092 * (1 - (2 * y) ** 2)
    g = Geo()
    if lo:
        turned([(R(y), y) for y in (-0.5, 0.0, 0.5)], 8, (0.35, 0.95, 0), close=(True, True), sharp=0.9, G=g)
        return g
    n = 10
    rng = np.random.default_rng(5)
    jut = rng.uniform(-0.006, 0.006, n)
    endw = rng.uniform(0, 0.012, n)

    def rad(a, y, r, k, c):
        return r + jut[c // 2] - (0.017 if c % 2 else 0.0)

    def col(a, y, r, k, c):
        e = abs(y) > 0.45
        return (0.95 if e and c % 2 == 0 else 0.22 if c % 2 == 0 else 0.0, 0.42 if c % 2 else 1.0, 0)
    ys = [-0.5, -0.26, 0.0, 0.26, 0.5]
    turned([(R(y), y) for y in ys], 2 * n, col, rad=rad, close=(False, False), G=g)
    # chime, croze and head at both ends
    for s in (1, -1):
        y = 0.5 * s
        ri, yh = 0.350, 0.452 * s
        A = np.array([(math.sin(k / (2 * n) * TAU) * rad(0, y, R(y), 0, k), y, math.cos(k / (2 * n) * TAU) * rad(0, y, R(y), 0, k)) for k in range(2 * n)])
        B = np.array([(math.sin(k / n * TAU) * ri, y, math.cos(k / n * TAU) * ri) for k in range(n)])
        D = B.copy()
        D[:, 1] = yh
        T = []
        for k in range(n):
            a0, a1, a2 = 2 * k, 2 * k + 1, (2 * k + 2) % (2 * n)
            b0, b1 = 2 * n + k, 2 * n + (k + 1) % n
            T += [(a0, a1, b0), (a1, b1, b0), (a1, a2, b1)]
        V = np.vstack([A, B])
        T = np.array(T)
        T = T if s > 0 else T[:, ::-1]
        g.add(V, T, np.concatenate([np.tile([1.0, 1, 0], (2 * n, 1)), np.tile([0.5, 0.8, 0], (n, 1))]), np.tile([0, s, 0], (len(V), 1)))
        V = np.vstack([B, D])
        T = []
        for k in range(n):
            j = (k + 1) % n
            T += [(k, j, n + j), (k, n + j, n + k)]
        T = np.array(T)
        T = T if s > 0 else T[:, ::-1]
        fn = -norm(np.column_stack([V[:, 0], np.zeros(len(V)), V[:, 2]]))
        g.add(V, T, np.concatenate([np.tile([0.4, 0.7, 0], (n, 1)), np.tile([0, 0.35, 0], (n, 1))]), fn)
        # head: three boards, the middle one a hair proud
        t = tri_poly(D, list(range(n)))
        t = t if (np.cross(D[t[0][1]] - D[t[0][0]], D[t[0][2]] - D[t[0][0]])[1] * s > 0) else [q[::-1] for q in t]
        g.add(D, t, np.array([(0.05, 0.62 + 0.2 * (k % 3 == 0), 0) for k in range(n)]), np.tile([0, s, 0], (n, 1)))
    for y, hw, wide in ((0.425, 0.040, True), (0.215, 0.030, False), (-0.215, 0.030, False), (-0.425, 0.040, True)):
        up = 0.0175
        if wide:
            pr = [(R(y - hw) - 0.004, y - hw), (R(y - hw) + up, y - hw * 0.72), (R(y + hw) + up, y + hw * 0.72), (R(y + hw) - 0.004, y + hw)]
        else:
            pr = [(R(y - hw) - 0.002, y - hw), (R(y) + up + 0.002, y), (R(y + hw) - 0.002, y + hw)]
        turned(pr, n, lambda a, y0, r, k, c, m=len(pr): (0.25 if k in (0, m - 1) else 0.85, 0.7 if k in (0, m - 1) else 1.0, 1.0), close=(False, False), G=g)
        studs([(math.sin(0.33) * (R(y) + up) * 0.985, y, math.cos(0.33) * (R(y) + up) * 0.985)], 0.016, 0.010, n=(math.sin(0.33), 0, math.cos(0.33)), G=g)
    return clamp_unit(g)


@piece("log")
def log(i, lo):
    g = Geo()
    if lo:
        turned([(0.485, -0.5), (0.485, 0.5)], 6, (0.3, 0.9, 0), close=(False, False), G=g)
        for s in (1, -1):
            disc(0.5 * s, 0.485, 6, s, (0.4, 0.9, 0.5), G=g)
        return g
    rng = np.random.default_rng(8)
    n = 9
    base = 0.462 + rng.uniform(-0.022, 0.030, n)
    off = rng.uniform(-0.012, 0.012, (4, n))

    def rad(a, y, r, k, c):
        return min(0.498, base[c] + off[k, c]) * (0.985 if k in (0, 3) else 1.0)
    prof = [(1, -0.5), (1, -0.18), (1, 0.21), (1, 0.5)]
    turned(prof, n, lambda a, y, r, k, c: (0.85 if k in (0, 3) else 0.15 + 0.35 * (base[c] > 0.47), 0.72 + 0.28 * (base[c] > 0.455), 0), rad=rad, close=(False, False), G=g)
    for s, k in ((1, 3), (-1, 0)):
        o = np.array([rad(0, 0, 0, k, c) for c in range(n)])
        # bark rim, then the pale cut with its rings: light sapwood, darker heart
        rings = [(o, (0.9, 0.8, 0.0)), (o * 0.90, (0.3, 0.7, 0.0))]
        cut = [(o * 0.90, (0.55, 0.75, 0.5)), (o * 0.46, (0.15, 1.0, 0.5))]
        for (ra, ca), (rb, cb) in (rings, cut):
            A = [(math.sin(c / n * TAU) * ra[c], 0.5 * s, math.cos(c / n * TAU) * ra[c]) for c in range(n)]
            B = [(math.sin(c / n * TAU) * rb[c], (0.5 if ra is o else 0.494) * s, math.cos(c / n * TAU) * rb[c]) for c in range(n)]
            V = np.array(A + B)
            T = []
            for c in range(n):
                j = (c + 1) % n
                T += [(c, j, n + j), (c, n + j, n + c)]
            T = np.array(T) if s > 0 else np.array(T)[:, ::-1]
            g.add(V, T, np.array([ca] * n + [cb] * n), np.tile([0, s, 0], (2 * n, 1)))
        disc(0.494 * s, 0, n, s, (0.15, 1.0, 0.5), (0.0, 0.55, 0.5), G=g, rim=o * 0.46)
    # the stump of a branch
    d = norm(np.array([0.55, 0.42, 0.75]))
    p0 = np.array([0.20, 0.02, 0.33])
    sweep([p0, p0 + d * 0.13], [(math.cos(q) * 0.075, math.sin(q) * 0.085) for q in np.linspace(0, TAU, 5, endpoint=False)], col=(0.7, 0.9, 0), smooth=False, scale=[1.25, 0.85], G=g)
    return clamp_unit(g)


@piece("pillar")
def pillar(i, lo):
    if lo:
        return turned([(0.485, -0.5), (0.485, 0.5)], 10, (0.25, 0.95, 0), sharp=0.9)
    rng = np.random.default_rng(12)
    n = 16
    ys = [-0.5, -0.455, -0.365, 0.360, 0.452, 0.5]
    chip = {(5, 3): 0.045, (5, 4): 0.055, (0, 9): 0.05, (0, 10): 0.03, (5, 12): 0.035}
    wob = rng.uniform(-0.006, 0.006, (6, n))

    def rad(a, y, r, k, c):
        flute = 0.048 if c % 2 else 0.0
        band = k in (1, 4)
        rr = 0.5 - (0.030 if k in (0, 5) else 0.0) - flute * (0.18 if k in (0, 1, 4, 5) else 1.0)
        return min(0.5, rr + wob[k, c] - chip.get((k, c), 0))

    def col(a, y, r, k, c):
        arris = c % 2 == 0
        return ((0.85 if k in (1, 4) else 0.6 if k in (0, 5) else 0.7) if arris else (0.55 if k in (1, 4) else 0.0), 1.0 if arris or k in (0, 1, 4, 5) else 0.68, 0)
    g = turned([(0.5, y) for y in ys], n, col, rad=rad, close=(False, False))
    for s, k in ((1, 5), (-1, 0)):
        o = np.array([rad(0, 0, 0, k, c) for c in range(n)])
        V = np.array([(math.sin(c / n * TAU) * o[c], 0.5 * s, math.cos(c / n * TAU) * o[c]) for c in range(n)])
        t = tri_poly(V, list(range(n)))
        t = t if s > 0 else [q[::-1] for q in t]
        g.add(V, t, (0.2, 0.9, 0), np.tile([0, s, 0], (n, 1)))
    return g


@piece("hay")
def hay(i, lo):
    if lo:
        return turned([(0.44, -0.47), (0.475, 0.0), (0.44, 0.47)], 8, (0.3, 0.95, 0), sharp=1.0)
    rng = np.random.default_rng(21)
    n = 14
    rows = [(0.400, -0.49), (0.462, -0.440), (0.452, -0.285), (0.484, -0.11), (0.482, 0.12), (0.450, 0.285), (0.464, 0.445), (0.395, 0.49)]
    wob = rng.uniform(-0.013, 0.013, (len(rows), n))

    def rad(a, y, r, k, c):
        return min(0.488, r + wob[k, c] * (0.5 if k in (2, 5) else 1.0) + 0.008 * math.sin(a * 3 + k))

    def col(a, y, r, k, c):
        return ((0.95 if k in (1, 6) else 0.65 if k in (3, 4) else 0.0) * (0.7 + 0.3 * ((c * 7 + k) % 3 == 0)), 0.42 if k in (2, 5) else 0.8 if k in (0, 7) else 1.0, 0)
    g = turned(rows, n, col, rad=rad, close=(False, False))
    for s, k in ((1, 7), (-1, 0)):
        rim = np.array([rad(c / n * TAU, 0, rows[k][0], k, c) for c in range(n)])
        # the rolled end: dished, with the coil showing as light and dark
        disc(0.49 * s, 0, n, s, (0.55, 0.95, 0), (0.0, 0.45, 0), G=g, rim=rim, cy=-0.045 * s)
    for y in (-0.285, 0.285):
        r0 = 0.458
        for dy, tilt in ((0.0, 0.012),):
            pr = [(r0 - 0.018, y - 0.016), (r0 + 0.010, y), (r0 - 0.018, y + 0.016)]
            turned(pr, 10, lambda a, yy, r, k, c: (0.7 if k == 1 else 0.1, 1.0 if k == 1 else 0.5, 1.0), close=(False, False), G=g, phase=0.2)
        a = 0.5 if y > 0 else 2.4
        p = np.array([math.sin(a) * (r0 + 0.004), y, math.cos(a) * (r0 + 0.004)])
        studs([p], 0.034, 0.030, n=(math.sin(a), 0, math.cos(a)), G=g)
    # stray stalks, each a two-sided blade
    for k in range(15):
        a = rng.uniform(0, TAU)
        y = rng.choice([-0.44, 0.44, 0.0, 0.12, -0.12]) + rng.uniform(-0.03, 0.03)
        r0 = 0.44 if abs(y) > 0.3 else 0.465
        p = np.array([math.sin(a) * r0, y, math.cos(a) * r0])
        t = np.array([math.cos(a), 0, -math.sin(a)]) * rng.choice([-1, 1])
        o = np.array([math.sin(a), 0, math.cos(a)])
        d = norm(t * rng.uniform(0.5, 1.0) + o * rng.uniform(0.3, 0.55) + np.array([0, rng.uniform(-0.7, 0.7), 0]))
        w = norm(np.cross(d, o)) * 0.011
        tip = p + d * rng.uniform(0.11, 0.17)
        V = np.array([p - w, p + w, tip])
        V = np.clip(V, -0.5, 0.5)
        nn = norm(np.cross(V[1] - V[0], V[2] - V[0]))
        for q, nv in (([(0, 1, 2)], nn), ([(0, 2, 1)], -nn)):
            g.add(V, q, np.array([(0.3, 0.7, 0), (0.3, 0.7, 0), (1, 1, 0)]), np.tile(norm(nv * 0.4 + o), (3, 1)))
    return g


@piece("crate")
def crate(i, lo):
    if lo:
        g = low_box(0.03, wear=0.4)
        return g
    g = Geo()
    c = 0.455
    # boards: grooves run round the box, so the four sides match at the corners
    ys = [-c, -0.222, 0.016, 0.246, c]
    gd, gw = 0.026, 0.013

    def side_rows(ys):
        out = [(ys[0], 0.0, 0.8, 1.0)]
        for y in ys[1:-1]:
            out += [(y - gw, 0.0, 0.8, 1.0), (y, -gd, 0.0, 0.3), (y + gw, 0.0, 0.8, 1.0)]
        return out + [(ys[-1], 0.0, 0.8, 1.0)]
    rows = side_rows(ys)
    jut = [0.0, 0.010, -0.006, 0.006]
    for ax, sg in ((2, 1), (0, 1), (2, -1), (0, -1)):
        o = 2 - ax
        for k in range(len(rows) - 1):
            (y0, d0, r0, g0), (y1, d1, r1, g1) = rows[k], rows[k + 1]
            b = k // 3
            V, C = [], []
            for y, d, r, gg in ((y0, d0, r0, g0), (y1, d1, r1, g1)):
                for u in (-c, c):
                    p = np.zeros(3)
                    p[ax], p[1], p[o] = sg * (c + d + (jut[b] if d == 0 else 0)), y, u
                    V.append(p)
                    C.append((r if k % 3 else 0.12, gg, 0))
            V = np.array(V)
            T = np.array([(0, 1, 3), (0, 3, 2)])
            f = face_normals(V, T)[0]
            if f[ax] * sg < 0:
                T = T[:, ::-1]
                f = -f
            g.add(V, T, C, np.tile(norm(norm(f) + 0), (4, 1)))
    xs = [-c, -0.150, 0.158, c]
    for sg in (1, -1):
        rr = side_rows(xs)
        for k in range(len(rr) - 1):
            (x0, d0, r0, g0), (x1, d1, r1, g1) = rr[k], rr[k + 1]
            V = np.array([(x0, sg * (c + d0), -c), (x1, sg * (c + d1), -c), (x1, sg * (c + d1), c), (x0, sg * (c + d0), c)])
            T = np.array([(0, 2, 1), (0, 3, 2)]) if sg > 0 else np.array([(0, 1, 2), (0, 2, 3)])
            C = [(r0 if k % 3 else 0.12, g0, 0), (r1 if k % 3 else 0.12, g1, 0), (r1 if k % 3 else 0.12, g1, 0), (r0 if k % 3 else 0.12, g0, 0)]
            g.add(V, T, C, np.tile(norm(face_normals(V, T)[0]), (4, 1)))
    # corner posts and rails, one batten thick, each cut by hand
    b0, w = 0.5, 0.115
    for sx in (1, -1):
        for sz in (1, -1):
            e = 0.030
            sec = [(b0 - e, b0), (b0, b0 - e), (b0, b0 - w), (c - 0.02, b0 - w), (b0 - w, c - 0.02), (b0 - w, b0)]
            sec = [(x * sx, z * sz) for x, z in sec]
            y0, y1 = -0.5, 0.5
            m = len(sec)
            for k in range(m):
                if k == 3:
                    continue
                j = (k + 1) % m
                V = np.array([(sec[k][0], y0, sec[k][1]), (sec[j][0], y0, sec[j][1]), (sec[j][0], y1, sec[j][1]), (sec[k][0], y1, sec[k][1])])
                T = np.array([(0, 1, 2), (0, 2, 3)])
                f = face_normals(V, T)[0]
                ctr = np.array([(b0 - w * 0.6) * sx, 0, (b0 - w * 0.6) * sz])
                if f @ (V.mean(0) - ctr) < 0:
                    T, f = T[:, ::-1], -f
                g.add(V, T, (0.95 if k == 0 else 0.35, 1, 1.0), np.tile(norm(f), (4, 1)))
            for y, s in ((0.5, 1), (-0.5, -1)):
                V = np.array([(x, y, z) for x, z in sec])
                T = np.array(tri_poly(V, list(range(m))))
                if face_normals(V, T)[0][1] * s < 0:
                    T = T[:, ::-1]
                g.add(V, T, (0.7, 1, 1.0), np.tile([0, s, 0], (m, 1)))
    for ax, sg in ((2, 1), (0, 1), (2, -1), (0, -1)):
        o = 2 - ax
        for yc in (0.437, -0.437):
            a, b = np.zeros(3), np.zeros(3)
            a[ax] = b[ax] = sg * 0.472
            a[1] = b[1] = yc
            a[o], b[o] = -(b0 - w), b0 - w
            up = np.zeros(3)
            up[ax] = sg
            s_, u_, d_ = frame_of(b - a, up)
            h, t = 0.105, 0.046
            V = np.array([p + s_ * x * h / 2 + u_ * y * t / 2 for p in (a, b) for x, y in ((-1, -1), (-1, 1), (1, 1), (1, -1))])
            for q in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6)):
                P = V[list(q)]
                f = norm(np.cross(P[1] - P[0], P[2] - P[0]))
                T = np.array([(0, 1, 2), (0, 2, 3)])
                if f @ (P.mean(0) - (a + b) / 2) < 0:
                    T, f = T[:, ::-1], -f
                g.add(P, T, (0.4 if q[0] == 1 else 0.9, 1, 1.0), np.tile(f, (4, 1)))
    for ax, sg in ((2, 1), (0, 1), (2, -1), (0, -1)):
        o = 2 - ax
        pts = []
        for y in (0.437, -0.437):
            for u in (-0.443, 0.443):
                p = np.zeros(3)
                p[ax], p[1], p[o] = sg * 0.4985, y, u
                pts.append(p)
        nn = np.zeros(3)
        nn[ax] = sg
        studs(np.array(pts) - nn * 0.010, 0.017, 0.011, n=nn, G=g)
    return clamp_unit(g)


# ------------------------------------------------------------------------------------------- snow

def geodesic(f):
    """Icosahedron cut into 20 f^2 even triangles on the unit sphere."""
    p = (1 + 5 ** 0.5) / 2
    V0 = norm(np.array([(-1, p, 0), (1, p, 0), (-1, -p, 0), (1, -p, 0), (0, -1, p), (0, 1, p), (0, -1, -p), (0, 1, -p), (p, 0, -1), (p, 0, 1), (-p, 0, -1), (-p, 0, 1)], float))
    F0 = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
          (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    ids, V, T = {}, [], []

    def at(q):
        q = norm(q)
        k = tuple(np.round(q, 5))
        if k not in ids:
            ids[k] = len(V)
            V.append(q)
        return ids[k]
    for a, b, c in F0:
        A, B, C = V0[a], V0[b], V0[c]
        g = lambda i, j: at(A * (f - i - j) + B * i + C * j)
        for i in range(f):
            for j in range(f - i):
                T.append((g(i, j), g(i + 1, j), g(i, j + 1)))
                if i + j < f - 1:
                    T.append((g(i + 1, j), g(i + 1, j + 1), g(i, j + 1)))
    return np.array(V), np.array(T)


def ball_radius(D, seed=3):
    """Packed and rolled until it is round: only the faintest unevenness is left."""
    return 0.4965 + 0.0035 * np.clip(noise(D * 1.5 + 3.1, seed), -1, 1)


def ball_mesh(freq):
    """Clean snow: smooth normals all round, no baked shade, so the light alone models it."""
    D, T = geodesic(freq)
    e = 0.05
    t, b = tangents(D)
    f = lambda Q: ball_radius(norm(Q))[:, None] * norm(Q)
    N = norm(np.cross(f(D + t * e) - f(D - t * e), f(D + b * e) - f(D - b * e)))
    N = np.where((N * D).sum(1, keepdims=True) < 0, -N, N)
    return Geo().add(D * ball_radius(D)[:, None], T, (0, 1, 0), N)


def low_ball():
    """Its corners stay just under the skin of the full one, so it can cast that one's shadow."""
    D, T = geodesic(2)
    return Geo().add(D * 0.4925, T, (0, 1, 0), D)


@piece("ball")
def ball(i, lo):
    return low_ball() if lo else ball_mesh(8)


@piece("ball_big")
def ball_big(i, lo):
    """The same snowball with more triangles, for when it is the size of a house."""
    return low_ball() if lo else ball_mesh(12)


def oriented_down(P, T):
    up = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])[:, 1] > 0
    T[up] = T[up][:, ::-1]
    return T


def pillow(i, lo):
    r = np.random.default_rng([61, 67, 79][i])
    if lo:
        V, Q, S = box_grid([-0.5, -0.33, 0.33, 0.5], [-0.5, 0.5], [-0.5, 0.0, 0.5]) if False else box_grid([-0.5, 0.5], [-0.5, -0.05, 0.5], [-0.5, 0.5])
        V = V.copy()
        y = V[:, 1].copy()
        k = np.where(y > 0.4, 0.36, np.where(y > -0.2, 0.53, 0.49))
        V[:, 0], V[:, 2] = np.sign(V[:, 0]) * k, np.sign(V[:, 2]) * k
        T = tri_quads(V, Q)
        return Geo().add(V, T, (0.3, 1, 0), norm(V * [1, 1.3, 1] + [0, 0.25, 0]))
    xs = [-0.5, -0.36, -0.10 + 0.05 * i, 0.17 - 0.04 * i, 0.36, 0.5]
    zs = [-0.5, -0.365, -0.14 + 0.03 * i, 0.12 + 0.04 * i, 0.365, 0.5]
    V, Q, S = box_grid(xs, [-0.5, -0.16, 0.5], zs)
    P = V.copy()
    x, y, z = V[:, 0], V[:, 1], V[:, 2]
    top, mid, low = y > 0.4, np.abs(y + 0.16) < 0.01, y < -0.4
    ex, ez = np.abs(x) > 0.49, np.abs(z) > 0.49
    rim = ex | ez
    corner = ex & ez
    a = np.arctan2(z, x)
    # the outline wanders: lobes where snow has crept over the edge
    lobe = 0.5 * noise(np.stack([np.cos(a) * 1.7 + i * 5, np.sin(a) * 1.7, a * 0 + i], -1), 11 + i) + 0.5 * noise(np.stack([np.cos(a) * 3.4 + i * 5, np.sin(a) * 3.4, a * 0 + i], -1), 17 + i)
    out = np.where(mid, 0.532 + 0.030 * lobe, np.where(low, 0.488 + 0.008 * lobe, 0.462 + 0.022 * lobe))
    dirx, dirz = np.sign(x), np.sign(z)
    P[:, 0] = np.where(ex, dirx * out, x)
    P[:, 2] = np.where(ez, dirz * out, z)
    k = 0.90 if True else 1
    P[corner, 0] *= np.where(low[corner], 0.965, 0.90)
    P[corner, 2] *= np.where(low[corner], 0.965, 0.90)
    # height of the crown: plump, uneven, never a plane
    bump = noise(np.stack([x * 2.1 + i * 7.7, z * 2.1, x * 0 + i], -1), 23 + i)
    ring = (np.abs(x) > 0.34) | (np.abs(z) > 0.34)
    h = np.where(rim, 0.13 + 0.10 * lobe, np.where(ring, 0.375 + 0.05 * bump, 0.465 + 0.05 * bump))
    if i == 1:
        h = h + (~rim) * 0.05 * np.clip(-z * 2, -1, 1)
    if i == 2:
        h = h - (~rim) * 0.09 * np.exp(-((x - 0.02) / 0.16) ** 2) + (~rim) * 0.02
    P[:, 1] = np.where(top, np.minimum(h, 0.5), np.where(mid, -0.17 + 0.05 * lobe, -0.5))
    P[corner & top, 1] -= 0.07
    P[:, 1] = np.where(top, P[:, 1] + (0.5 - P[top, 1].max()), P[:, 1])
    T = tri_quads(P, Q)
    fn = norm(face_normals(P, T))
    under = S[np.arange(len(T)) // 2] == 3
    T1 = T[~under]
    N = weighted_normals(P, T1, 0.6)
    C = np.zeros((len(P), 3))
    C[:, 0] = np.where(rim & top, 0.75, np.where(mid, 0.55, np.where(low, 0.0, 0.10 + 0.3 * np.clip(bump, 0, 1))))
    C[:, 1] = np.where(low, 0.55, np.where(mid, 0.88, 1.0))
    if i == 2:
        C[:, 1] -= 0.18 * np.exp(-((x - 0.02) / 0.12) ** 2) * (top & ~rim)
    g = Geo().add(P, T1, C, N)
    rim_ids = [k for k in np.nonzero(low & rim)[0]]
    rim_ids = sorted(rim_ids, key=lambda k: math.atan2(P[k, 0], P[k, 2]))
    t = tri_poly(P, rim_ids)
    t = oriented_down(P, np.array(t))
    g.add(P, t, (0, 0.5, 0), np.tile([0, -1.0, 0], (len(P), 1)))
    return g


piece("cap_a", "cap_b", "cap_c")(pillow)


@piece("clump_a", "clump_b", "clump_c")
def clump(i, lo):
    """Broken packed snow: a few flat breaks, the rest worn soft."""
    r = np.random.default_rng([91, 104, 119][i])
    n = 11 if lo else 25
    P = []
    k = np.arange(n) + 0.5
    phi = np.arccos(1 - 2 * k / n)
    th = math.pi * (1 + 5 ** 0.5) * k + i
    D = np.stack([np.cos(th) * np.sin(phi), np.cos(phi), np.sin(th) * np.sin(phi)], 1)
    D = norm(D + r.normal(size=D.shape) * 0.16)
    sc = np.array([[1.0, 0.80, 0.92], [0.86, 1.0, 0.80], [1.0, 0.68, 0.78]][i])
    for q, d in enumerate(D):
        P.append((d / sc, (0.5 * r.uniform(0.86, 1.06)) * np.linalg.norm(d / sc) * 0 + 0.5 * r.uniform(0.84, 1.05) / np.linalg.norm(d / sc) * np.linalg.norm(d / sc), 'edge'))
    P = [(norm(n_), 0.5 * r.uniform(0.86, 1.05), 'edge') for n_, _, _ in P]
    P = [(n_ / sc, d_ / np.linalg.norm(n_ / sc), 'edge') for n_, d_, _ in P]
    g = solid(P, ring=0, wear=lambda P, w: 0.25 + 0.5 * w * (P[:, 1] > -0.1), shade=0.30, weights={'edge': 1.0}, power=1.0)
    return g


# -------------------------------------------------------------------------------------------- ice

def crystal(seed, base, lean, r, h, n=6, blunt=0.35, tip=3):
    """One six-sided needle of ice, broken off at a slant, standing in the ground at a lean."""
    q = np.random.default_rng(seed)
    P = []
    a0 = q.uniform(0, TAU)
    for k in range(n):
        a = a0 + k / n * TAU + q.uniform(-0.20, 0.20)
        d = np.array([math.cos(a), q.uniform(0.05, 0.13), math.sin(a)])
        P.append((d, r * q.uniform(0.70, 1.0) / np.linalg.norm(d), 'edge'))
    a1 = q.uniform(0, TAU)
    for k in range(tip):
        a = a1 + k / tip * TAU + q.uniform(-0.3, 0.3)
        d = norm(np.array([math.cos(a), q.uniform(0.35, 0.8) if k else 1.5, math.sin(a)]))
        apex = np.array([math.cos(a1) * r * blunt * 0.5, h, math.sin(a1) * r * blunt * 0.5])
        P.append((d, d @ apex, 'corner'))
    R = rot('x', lean[1]) @ rot('z', -lean[0])
    b = np.asarray(base, float)
    P = [(R @ norm(n_), d_ / np.linalg.norm(n_) + (R @ norm(n_)) @ b, t) for n_, d_, t in P]
    return carve(P + [(np.array([0, -1.0, 0]), 0.5, 'main')], box=3.0)


SHARDS = [
    [((0, -0.5, 0), (0.05, 0.04), 0.31, 1.0), ((0.27, -0.5, 0.10), (0.42, 0.10), 0.15, 0.50), ((-0.20, -0.5, 0.20), (-0.35, 0.40), 0.13, 0.36)],
    [((-0.05, -0.5, 0.02), (-0.10, 0.05), 0.27, 1.0), ((0.22, -0.5, -0.14), (0.24, -0.20), 0.19, 0.66)],
    [((0.02, -0.5, 0), (0.12, -0.06), 0.34, 0.98), ((-0.28, -0.5, 0.08), (-0.40, 0.05), 0.15, 0.55)],
    [((0.04, -0.5, 0.03), (0.02, 0.10), 0.24, 1.0), ((-0.20, -0.5, -0.06), (-0.22, -0.06), 0.20, 0.74), ((0.24, -0.5, 0.18), (0.40, 0.42), 0.12, 0.34)],
]


@piece("shard_a", "shard_b", "shard_c", "shard_d")
def shard(i, lo):
    parts = SHARDS[i][:2] if lo else SHARDS[i]
    VV, FF = [], []
    o = 0
    for k, (b, l, r, h) in enumerate(parts):
        V, F = crystal(700 + i * 31 + k * 7, b, l, r, h, n=(5 if k else 6) if not lo else (4 if k else 5), tip=(2 if k else 3) if not lo else 1)
        FF += [(t, [x + o for x in f]) for t, f in F]
        VV.append(V)
        o += len(V)
    V = np.concatenate(VV)
    lo_, hi_ = V.min(0), V.max(0)
    V[:, 1] = -0.5 + (V[:, 1] - lo_[1]) / (hi_[1] - lo_[1])
    for ax in (0, 2):
        c, w = (lo_[ax] + hi_[ax]) / 2, max(hi_[0] - lo_[0], hi_[2] - lo_[2])
        V[:, ax] = (V[:, ax] - c) / w
    g = Geo()
    for t, f in FF:
        T = tri_poly(V, f)
        X = V[f]
        n = norm(np.sum(np.cross(X - X[0], np.roll(X, -1, 0) - X[0]), 0))
        y = X[:, 1]
        broken = t == 'corner'
        C = np.stack([np.clip(0.25 + 0.75 * sstep(-0.3, 0.45, y) + 0.25 * broken, 0, 1), 0.45 + 0.55 * sstep(-0.5, 0.05, y), np.zeros(len(f))], 1)
        idx = {v: k for k, v in enumerate(f)}
        g.add(X, [tuple(idx[v] for v in tt) for tt in T], C, np.tile(n, (len(f), 1)))
    return g


@piece("icicle")
def icicle(i, lo):
    rows = [(0.02, -0.5), (0.30, 0.10), (0.5, 0.5)] if lo else [(0.0, -0.5), (0.115, -0.30), (0.20, -0.08), (0.265, 0.09), (0.36, 0.26), (0.5, 0.5)]
    n = 5 if lo else 6
    V, C, F = [], [], []
    r = np.random.default_rng(44)
    if not lo:
        rows = [(0.0, -0.5), (0.120, -0.315), (0.165, -0.175), (0.255, -0.02), (0.265, 0.12), (0.40, 0.30), (0.5, 0.5)]
    V.append((0.02, -0.5, -0.01))
    C.append((1.0, 1.0, 0))
    for k, (rr, y) in enumerate(rows[1:]):
        for j in range(n):
            a = j / n * TAU + k * 0.12
            q = rr * (1 + r.uniform(-0.07, 0.07) * (k < len(rows) - 2))
            V.append((math.sin(a) * q + 0.03 * math.sin(y * 5), y, math.cos(a) * q * 0.94))
            C.append((0.8 if k % 2 else 0.25, 1.0 if k < len(rows) - 2 else 0.6, 0))
    for j in range(n):
        F.append((0, 1 + (j + 1) % n, 1 + j))
    m = len(rows) - 1
    for k in range(m - 1):
        for j in range(n):
            a, b, c, d = 1 + k * n + j, 1 + k * n + (j + 1) % n, 1 + (k + 1) * n + (j + 1) % n, 1 + (k + 1) * n + j
            F += [(a, b, c), (a, c, d)]
    V = np.clip(np.array(V), -0.5, 0.5)
    F += [tuple(1 + (m - 1) * n + x for x in t) for t in tri_poly(V[1 + (m - 1) * n:], list(range(n)))]
    V = fit(V)
    T = oriented(V, np.array(F))
    return Geo().add(V, T, C, sharp=1.1)


# ------------------------------------------------------------------------------------------ stove

def punch(V, T, N, C, poly):
    """Cut a convex hole, given in x,y, out of the front (z > 0) of a surface."""
    A = np.hstack([V, N, C])
    P = np.asarray(poly, float)
    m = len(P)
    E = []
    for i in range(m):
        d = P[(i + 1) % m] - P[i]
        n = norm(np.array([d[1], -d[0]]))
        E.append((n, n @ P[i]))
    out = []

    def cut(poly, n, d, keep_out):
        res = []
        k = len(poly)
        for i in range(k):
            a, b = poly[i], poly[(i + 1) % k]
            da, db = a[:2] @ n - d, b[:2] @ n - d
            if keep_out:
                da, db = -da, -db
            if da <= 1e-9:
                res.append(a)
            if (da < -1e-9 and db > 1e-9) or (da > 1e-9 and db < -1e-9):
                res.append(a + (b - a) * da / (da - db))
        return res
    for t in T:
        tri = [A[i] for i in t]
        if min(q[2] for q in tri) <= 0.02:
            out.append(tri)
            continue
        inside = tri
        for n, d in E:
            inside = cut(inside, n, d, False)
            if len(inside) < 3:
                break
        if len(inside) < 3:
            out.append(tri)
            continue
        rest = tri
        for n, d in E:
            o = cut(rest, n, d, True)
            if len(o) >= 3:
                out.append(o)
            rest = cut(rest, n, d, False)
            if len(rest) < 3:
                break
    VV, TT = [], []
    for poly in out:
        k = len(VV)
        VV += poly
        TT += [(k, k + i, k + i + 1) for i in range(1, len(poly) - 1)]
    VV = np.array(VV)
    return VV[:, :3], np.array(TT, int), norm(VV[:, 3:6]), np.clip(VV[:, 6:9], 0, 1)


def knob(p, axis, r, L, G, part=0.5, n=7):
    """A turned knob on a short neck."""
    prof = [(r * 0.45, 0.0), (r * 0.42, L * 0.34), (r * 0.98, L * 0.55), (r * 0.9, L * 0.82), (r * 0.36, L)]
    g = turned(prof, n, lambda a, y, rr, k, c: (0.95 if k in (2, 3) else 0.4, 0.55 if k == 0 else 1.0, part), close=(False, True))
    s, u, d = frame_of(axis, (0, 1, 0))
    M = np.stack([s, d, np.cross(s, d)], 1)
    G.merge(g, M, p)


STOVE = [(0.300, -0.335), (0.352, -0.285), (0.400, -0.185), (0.424, -0.060), (0.420, 0.060), (0.388, 0.165), (0.332, 0.238), (0.290, 0.262)]


def stove_r(y):
    return float(np.interp(y, [q[1] for q in STOVE], [q[0] for q in STOVE]))


@piece("hearth")
def hearth(i, lo):
    g = Geo()
    if lo:
        turned([(0.30, -0.36), (0.42, -0.03), (0.30, 0.27)], 6, (0.35, 0.9, 0), close=(True, False), sharp=1.0, G=g)
        turned([(0.40, 0.27), (0.40, 0.33)], 6, (0.7, 1, 0), close=(False, True), G=g, sharp=0.8)
        V = np.array([(-0.21, -0.21, 0.43), (0.21, -0.21, 0.43), (0.21, 0.02, 0.43), (0.0, 0.17, 0.43), (-0.21, 0.02, 0.43)])
        g.add(V, [(0, 1, 2), (0, 2, 4), (4, 2, 3)], (0.8, 1, 1.0), np.tile([0, 0, 1.0], (5, 1)))
        bar((0, 0.33, -0.1), (0, 0.5, -0.1), 0.2, 0.2, G=g, caps=(False, True))
        return g
    n = 20
    # belly: gadrooned iron, twenty soft lobes
    Y = [q[1] for q in STOVE]

    def rad(a, y, r, k, c):
        return r + (0.010 if c % 2 == 0 else -0.012) * (1 if 0 < k < len(STOVE) - 1 else 0.3)

    def col(a, y, r, k, c):
        return ((0.62 if c % 2 == 0 else 0.0) if 0 < k < 7 else 0.5, (1.0 if c % 2 == 0 else 0.55) * (0.72 if k in (0, 7) else 1.0), 0)
    b = turned([(q[0], q[1]) for q in STOVE], n, col, rad=rad, close=(False, False))
    w, y0, y1, h = 0.205, -0.225, 0.000, 0.155
    arc = [(-w, y0), (w, y0), (w, y1)] + [(w * math.cos(t), y1 + h * math.sin(t)) for t in np.linspace(0, math.pi, 9)[1:-1]] + [(-w, y1)]
    V, T, N, C = b.arrays()
    g.add(*(lambda q: (q[0], q[1], q[3], q[2]))(punch(V, T, N, C[:, :3], arc)))
    zs = lambda x, y: math.sqrt(max(stove_r(y) ** 2 - x * x, 0.01))
    # throat: glowing walls running back to the fire
    m = len(arc)
    F0 = np.array([(x, y, zs(x, y) + 0.004) for x, y in arc])
    B0 = np.array([(x * 0.90, y * 0.9 + (0.0 if y > y0 + 0.01 else -0.0), 0.13) for x, y in arc])
    for k in range(m):
        j = (k + 1) % m
        P = np.array([F0[k], F0[j], B0[j], B0[k]])
        f = norm(np.cross(P[1] - P[0], P[2] - P[0]))
        ctr = np.array([0, -0.04, 0.3])
        t = [(0, 1, 2), (0, 2, 3)]
        if f @ (ctr - P.mean(0)) < 0:
            t, f = [q[::-1] for q in t], -f
        g.add(P, t, np.array([(0.15, 0.55, 1.0), (0.15, 0.55, 1.0), (0.8, 1, 1.0), (0.8, 1, 1.0)]), np.tile(f, (4, 1)))
    t = tri_poly(B0, list(range(m)))
    t = t if np.cross(B0[t[0][1]] - B0[t[0][0]], B0[t[0][2]] - B0[t[0][0]])[2] > 0 else [q[::-1] for q in t]
    g.add(B0, t, np.array([(1.0 if y < -0.05 else 0.45, 1, 1.0) for x, y, z in B0]), np.tile([0, 0, 1.0], (m, 1)))
    # a heap of embers and two charred logs
    r = np.random.default_rng(6)
    gx, gz = np.linspace(-0.185, 0.185, 6), np.linspace(0.13, 0.375, 4)
    E = np.array([(x, y0 + 0.012 + 0.055 * (1 - (x / 0.21) ** 2) * math.sin((k + 0.6) / 4 * math.pi) + r.uniform(-0.014, 0.014), z) for k, z in enumerate(gz) for x in gx])
    Q = [(a * 6 + c, (a + 1) * 6 + c, (a + 1) * 6 + c + 1, a * 6 + c + 1) for a in range(3) for c in range(5)]
    g.add(E, tri_quads(E, np.array(Q)), np.array([(r.uniform(0.55, 1.0), r.uniform(0.7, 1), 1.0) for _ in E]), sharp=0.35)
    for a_, b_, rr in (((-0.165, -0.150, 0.20), (0.120, -0.128, 0.335), 0.034), ((0.170, -0.140, 0.19), (-0.075, -0.082, 0.315), 0.030)):
        sweep([a_, b_], [(math.cos(q) * rr, math.sin(q) * rr) for q in np.linspace(0, TAU, 5, endpoint=False)], col=(0.35, 0.6, 0.0), smooth=False, G=g)
    # brass surround riding on the curve of the belly
    path, ups = [], []
    for k in range(m):
        x, y = arc[k]
        c = np.array([x * 1.075, (y - (-0.03)) * 1.075 - 0.03])
        z = zs(c[0], c[1])
        e = 1e-3
        nn = norm(np.array([c[0], 0.35 * (0.0 if abs(c[1]) < 0.05 else c[1]), z]))
        path.append((c[0], c[1], z + 0.008))
        ups.append(nn)
    sec = [(-0.030, -0.03), (-0.026, 0.012), (0.0, 0.030), (0.026, 0.012), (0.030, -0.03)]
    sweep(path, sec, closed=True, frames=ups, G=g, colf=lambda V: np.array([[(0.15, 0.6, 0.5), (0.75, 1, 0.5), (1.0, 1, 0.5), (0.75, 1, 0.5), (0.15, 0.6, 0.5)][k % 5] for k in range(len(V))]))
    # the lower lip: a hearthstone of iron on two brackets
    bar((-0.255, -0.262, 0.418), (0.255, -0.262, 0.418), 0.150, 0.036, up=(0, 1, 0), bev=0.013, G=g, r=1.0, flat=0.3)
    # fire dogs: three crooked iron teeth
    for x, hh, tl in ((-0.105, 0.115, 0.012), (0.005, 0.090, -0.010), (0.112, 0.125, -0.014)):
        z = zs(x, -0.2) - 0.022
        bar((x, -0.235, z), (x + tl, -0.235 + hh * 0.7, z), 0.030, 0.026, G=g, r=0.6, caps=(True, False))
        q = np.array([(x + tl + sx * 0.015, -0.235 + hh * 0.7, z + sz * 0.013) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] + [(x + tl * 1.6, -0.235 + hh, z)])
        tt = np.array([(k, (k + 1) % 4, 4) for k in range(4)])
        if face_normals(q, tt)[0] @ (q[tt[0]].mean(0) - q[:4].mean(0)) < 0:
            tt = tt[:, ::-1]
        g.add(q, tt, (0.9, 1, 0), flat=True)
    # two draught dampers above the mouth, half shut
    for sx in (1, -1):
        c = np.array([0.128 * sx, 0.192])
        z = zs(*c)
        nn = norm(np.array([c[0], 0.27, z]))
        d = turned([(0.062, -0.012), (0.062, 0.014), (0.050, 0.026), (0.040, 0.012)], 9, lambda a, y, r, k, c: ([0.2, 0.9, 1.0, 0.3][k], [0.6, 1, 1, 0.55][k], 0.5), close=(False, False))
        disc(0.012, 0.040, 9, 1, (0.1, 0.55, 0), (0.3, 0.8, 0), G=d)
        for o in (-0.014, 0.012):
            Vv = np.array([(-0.026, 0.0145, o - 0.0048), (0.026, 0.0145, o - 0.0048), (0.026, 0.0145, o + 0.0048), (-0.026, 0.0145, o + 0.0048)])
            d.add(Vv, [(0, 2, 1), (0, 3, 2)], (0.9, 1, 1.0), np.tile([0, 1.0, 0], (4, 1)))
        s_, u_, d_ = frame_of(nn, (0, 1, 0))
        tw = 0.30 * sx
        s2, u2 = s_ * math.cos(tw) + u_ * math.sin(tw), u_ * math.cos(tw) - s_ * math.sin(tw)
        g.merge(d, np.stack([s2, d_, np.cross(s2, d_)], 1), np.array([c[0], c[1], z]) - nn * 0.006)
    # foot ring, bands and top plate
    turned([(0.19, -0.372), (0.345, -0.372), (0.375, -0.350), (0.355, -0.322), (0.300, -0.318)], 16, lambda a, y, r, k, c: ([0, 0.6, 1.0, 0.7, 0][k], [0.5, 0.7, 1, 0.8, 0.5][k], 0), close=(True, False), G=g)
    turned([(0.298, 0.236), (0.342, 0.250), (0.300, 0.272)], 16, lambda a, y, r, k, c: ([0.2, 1.0, 0.2][k], [0.55, 1, 0.55][k], 0.5), close=(False, False), G=g)
    turned([(0.290, 0.262), (0.392, 0.283), (0.412, 0.306), (0.392, 0.330), (0.08, 0.342)], 16, lambda a, y, r, k, c: ([0, 0.55, 1.0, 0.75, 0.0][k], [0.45, 0.75, 1, 1, 0.7][k], 0), close=(False, False), G=g)
    # lid ring and crooked stub of pipe
    pipe = turned([(0.150, 0.0), (0.146, 0.022), (0.104, 0.030), (0.100, 0.095), (0.122, 0.106), (0.120, 0.136), (0.094, 0.137)], 10,
                  lambda a, y, r, k, c: ([0.3, 1.0, 0.1, 0.1, 0.9, 1.0, 0.3][k], [0.6, 1, 0.55, 0.8, 1, 1, 0.5][k], 0.5 if False else 0), close=(False, False))
    disc(0.120, 0.094, 10, 1, (0.0, 0.35, 0), G=pipe)
    g.merge(pipe, rot('z', 0.07) @ rot('x', -0.05), (0.0, 0.3375, -0.085))
    for a, rr in ((0.9, 0.24), (-0.9, 0.24)):
        studs([(math.sin(a) * rr, 0.334, math.cos(a) * rr)], 0.026, 0.018, n=(0, 1, 0), sides=6, part=0.5, G=g)
    # handles and legs
    for sx in (1, -1):
        knob((0.405 * sx, 0.045, 0.02), (sx, 0.10, 0.05), 0.044, 0.098, g)
    for a in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4):
        o = np.array([math.sin(a), 0, math.cos(a)])
        pr = [(0.270, -0.335), (0.352, -0.352), (0.392, -0.395), (0.368, -0.440), (0.402, -0.478), (0.462, -0.486)]
        path = [o * rr + np.array([0, y, 0]) for rr, y in pr]
        sweep(path, [(math.cos(q) * 0.5, math.sin(q) * 0.5) for q in np.linspace(0.3, TAU + 0.3, 5, endpoint=False)], up=(0, 1, 0), G=g,
              scale=[(0.10, 0.06), (0.105, 0.085), (0.070, 0.062), (0.050, 0.046), (0.074, 0.042), (0.040, 0.026)], colf=lambda V: np.stack([0.25 + 0.75 * sstep(-0.42, -0.34, V[:, 1]) * 0.8 + 0.4 * (V[:, 1] < -0.47), 0.6 + 0.4 * sstep(-0.5, -0.38, V[:, 1]), np.zeros(len(V))], 1))
    return clamp_unit(g)


# ------------------------------------------------------------------------------- bell, hat, carrot

@piece("bell")
def bell(i, lo):
    g = Geo()
    if lo:
        turned([(0.50, -0.48), (0.37, -0.12), (0.29, 0.16), (0.08, 0.22)], 6, (0.4, 0.95, 0), close=(True, True), G=g, sharp=1.2)
        bar((-0.42, 0.40, 0), (0.42, 0.40, 0), 0.16, 0.18, up=(0, 1, 0), part=1.0, G=g)
        return g
    n = 12
    prof = [(0.448, -0.490), (0.497, -0.478), (0.492, -0.425), (0.432, -0.335), (0.447, -0.312), (0.398, -0.265), (0.345, -0.060), (0.318, 0.075), (0.330, 0.098), (0.286, 0.150), (0.080, 0.205)]
    turned(prof, n, lambda a, y, r, k, c: ([0.7, 1.0, 0.7, 0.15, 0.95, 0.2, 0.05, 0.1, 0.9, 0.3, 0.1][k], [0.8, 1, 1, 0.7, 1, 0.75, 1, 0.8, 1, 0.9, 0.55][k], 0), close=(False, False), G=g)
    ins = [(0.448, -0.490), (0.395, -0.400), (0.290, -0.020), (0.10, 0.12)]
    V, C = [], []
    for k, (r, y) in enumerate(ins):
        for c in range(n):
            a = c / n * TAU
            V.append((math.sin(a) * r, y, math.cos(a) * r))
            C.append(([0.7, 0.2, 0, 0][k], [0.8, 0.55, 0.4, 0.35][k], 0))
    V = np.array(V)
    T = []
    for k in range(3):
        for c in range(n):
            j = (c + 1) % n
            a, b, e, f = k * n + c, k * n + j, (k + 1) * n + j, (k + 1) * n + c
            T += [(a, e, b), (a, f, e)]
    o = 3 * n
    T += [q[::-1] for q in tri_poly(V[o:], list(range(n)))] if False else [tuple(x + o for x in q)[::-1] for q in tri_poly(V[o:], list(range(n)))]
    g.add(V, np.array(T), np.array(C))
    # clapper
    bar((0.0, 0.10, 0.0), (0.035, -0.33, 0.0), 0.040, 0.040, G=g, part=0.0, r=0.4, g=0.5)
    c = turned([(0.02, -0.075), (0.062, -0.040), (0.066, 0.0), (0.030, 0.050)], 6, (0.6, 0.8, 0), close=(True, True))
    g.merge(c, None, (0.038, -0.385, 0))
    # headstock: a stout piece of oak, iron straps, gudgeon pins
    bar((-0.37, 0.405, 0), (0.0, 0.415, 0), 0.170, 0.150, up=(0, 1, 0), bev=0.030, part=1.0, G=g, w2=0.20, h2=0.178, caps=(True, False))
    bar((0.0, 0.415, 0), (0.37, 0.405, 0), 0.20, 0.178, up=(0, 1, 0), bev=0.030, part=1.0, G=g, w2=0.170, h2=0.150, caps=(False, True))
    for sx in (1, -1):
        bar((0.155 * sx, 0.195, 0), (0.175 * sx, 0.5, 0), 0.226, 0.040, up=(1, 0, 0), part=0.0, G=g, r=0.8)
        bar((0.36 * sx, 0.40, 0), (0.5 * sx, 0.40, 0), 0.055, 0.055, up=(0, 1, 0), part=0.0, G=g, r=0.9)
    # canon loop tying bell to headstock
    turned([(0.080, 0.200), (0.105, 0.235), (0.075, 0.335)], 6, (0.5, 0.75, 0), close=(False, False), G=g)
    return clamp_unit(g)


@piece("hat")
def hat(i, lo):
    """Old top hat, sat on more than once. Sits on its brim; the crown leans."""
    lean = lambda y: np.array([0.045 * (y + 0.4) + 0.05 * max(y, 0) ** 2, 0, -0.03 * (y + 0.4)])
    if lo:
        g = Geo()
        turned([(0.5, -0.46), (0.47, -0.40), (0.29, -0.38), (0.34, 0.48)], 14, (0.3, 0.9, 0), G=g, sharp=0.8)
        turned([(0.312, -0.37), (0.318, -0.20)], 14, (0.3, 1, 1.0), close=(False, False), G=g)
        return g
    n = 36                                                         # seen up close when it flies off its snowman
    g = Geo()
    curl = lambda a: 0.085 * math.sin(a) ** 2 - 0.030 * math.cos(a) ** 2 + 0.018 * math.sin(3 * a + 0.6)
    flap = lambda a: 1 - 0.07 * math.exp(-((((a - 2.3) + math.pi) % TAU - math.pi) / 0.22) ** 2)
    V, C = [], []
    rows = [(0.285, -0.440, 0.0), (0.440, -0.455, 0.7), (0.500, -0.425, 1.0), (0.450, -0.422, 0.8), (0.300, -0.398, 0.0)]
    for k, (r, y, u) in enumerate(rows):
        for c in range(n):
            a = c / n * TAU
            rr = r * (flap(a) if u else 1)
            V.append((math.sin(a) * rr, y + curl(a) * u, math.cos(a) * rr * 0.96))
            C.append(([0, 0.3, 1.0, 0.45, 0][k], [0.45, 0.8, 1, 1, 0.5][k], 0))
    Q = []
    for k in range(4):
        for c in range(n):
            j = (c + 1) % n
            Q.append((k * n + c, k * n + j, (k + 1) * n + j, (k + 1) * n + c))
    V = np.array(V)
    T = tri_quads(V, np.array(Q))
    T = np.concatenate([T, [q[::-1] for q in tri_poly(V[:n], list(range(n)))]])
    g.add(V, T, np.array(C))
    # crown: waisted, one side pushed in, the top fallen
    V, C = [], []
    rows = [(0.300, -0.398), (0.292, -0.20), (0.298, 0.08), (0.328, 0.385), (0.318, 0.452), (0.262, 0.440)]
    dent = lambda a, y: 0.055 * math.exp(-((((a - 0.9) + math.pi) % TAU - math.pi) / 0.55) ** 2 - ((y - 0.14) / 0.17) ** 2)
    for k, (r, y) in enumerate(rows):
        for c in range(n):
            a = c / n * TAU
            rr = r - dent(a, y)
            yy = y + (0.035 * math.sin(a + 1.0) + 0.012 * math.sin(3 * a) if k >= 3 else 0)
            V.append(np.array([math.sin(a) * rr, yy, math.cos(a) * rr * 0.96]) + lean(yy))
            C.append(([0, 0.05, 0.15, 0.8, 1.0, 0.2][k] + 0.2 * (dent(a, y) > 0.02), [0.45, 0.9, 1 - 5 * dent(a, y), 1, 1, 0.8][k], 0))
    Q = []
    for k in range(5):
        for c in range(n):
            j = (c + 1) % n
            Q.append((k * n + c, k * n + j, (k + 1) * n + j, (k + 1) * n + c))
    V = np.array(V)
    T = tri_quads(V, np.array(Q))
    c0 = len(V)
    V = np.vstack([V, V[5 * n:].mean(0) - [0, 0.050, 0]])
    C.append((0.0, 0.62, 0))
    T = np.concatenate([T, [(5 * n + c, 5 * n + (c + 1) % n, c0) for c in range(n)]])
    g.add(V, T, np.clip(np.array(C), 0, 1))
    # ribbon, wrinkled, with a flat knot
    V, C = [], []
    for k, (r, y) in enumerate([(0.306, -0.392), (0.322, -0.372), (0.316, -0.205), (0.294, -0.190)]):
        for c in range(n):
            a = c / n * TAU
            yy = y + 0.012 * math.sin(2 * a + 1)
            V.append(np.array([math.sin(a) * r, yy, math.cos(a) * r * 0.96]) + lean(yy))
            C.append(([0.1, 0.8, 0.8, 0.1][k], [0.6, 1, 1, 0.6][k], 1.0))
    Q = [(k * n + c, k * n + (c + 1) % n, (k + 1) * n + (c + 1) % n, (k + 1) * n + c) for k in range(3) for c in range(n)]
    V = np.array(V)
    g.add(V, tri_quads(V, np.array(Q)), np.array(C))
    for (w0, w1, dx, dy) in ((0.030, 0.062, 0.115, 0.045), (0.030, 0.058, 0.105, -0.055)):
        a = 0.75
        p = np.array([math.sin(a) * 0.322, -0.29, math.cos(a) * 0.31]) + lean(-0.29)
        t = np.array([math.cos(a), 0, -math.sin(a)])
        o = np.array([math.sin(a), 0, math.cos(a)])
        q = np.array([p + o * 0.022 + [0, w0, 0], p + o * 0.022 - [0, w0, 0], p + t * dx + o * 0.010 + [0, dy - w1, 0], p + t * dx + o * 0.010 + [0, dy + w1, 0]])
        tt = np.array([(0, 1, 2), (0, 2, 3)])
        f = norm(face_normals(q, tt)[0])
        if f @ o < 0:
            tt, f = tt[:, ::-1], -f
        g.add(q, tt, (0.6, 1, 1.0), np.tile(f, (4, 1)))
        g.add(q, tt[:, ::-1], (0.3, 0.6, 1.0), np.tile(-f, (4, 1)))
    return clamp_unit(g)


@piece("carrot")
def carrot_(i, lo):
    rows = [(0.44, -0.42), (0.27, 0.10), (0.0, 0.5)] if lo else [(0.26, -0.5), (0.485, -0.38), (0.415, -0.19), (0.385, -0.165), (0.300, 0.05), (0.272, 0.075), (0.150, 0.315)]
    n = 5 if lo else 7
    bend = lambda z: np.array([0.05 * math.sin(z * 3.0), 0.07 * (z + 0.5) ** 2 - 0.02])
    V, C = [], []
    rows_ = rows[:-1] if lo else rows
    for k, (r, z) in enumerate(rows_):
        for c in range(n):
            a = c / n * TAU + 0.3 * k * 0.2
            o = bend(z)
            V.append((math.sin(a) * r + o[0], math.cos(a) * r + o[1], z))
            C.append((0.3 if lo else [0.3, 0.9, 0.8, 0.0, 0.8, 0.0, 0.6][k], 1.0 if lo else [0.6, 1, 1, 0.5, 1, 0.55, 1][k], 0))
    o = bend(0.5)
    V.append((o[0], o[1], 0.5))
    C.append((1.0, 1, 0))
    m = len(rows_)
    T = []
    for k in range(m - 1):
        for c in range(n):
            j = (c + 1) % n
            T += [(k * n + c, k * n + j, (k + 1) * n + j), (k * n + c, (k + 1) * n + j, (k + 1) * n + c)]
    T += [((m - 1) * n + c, (m - 1) * n + (c + 1) % n, len(V) - 1) for c in range(n)]
    V = np.array(V)
    T += [q[::-1] for q in tri_poly(V[:n], list(range(n)))]
    V = fit(V)
    return Geo().add(V, oriented(V, np.array(T)), np.array(C), sharp=1.2)


# ------------------------------------------------------------------------------ sail, flag, wheel

@piece("sail")
def sail(i, lo):
    """Common sail: a long whip, lattice behind, patched canvas laced on the wide side."""
    g = Geo()
    if lo:
        bar((-0.5, -0.20, 0), (0.5, -0.20, 0), 0.10, 0.7, G=g)
        for s in (1, -1):
            V = np.array([(-0.27, -0.16, 0.12 * s), (0.47, -0.16, 0.12 * s), (0.47, 0.47, 0.12 * s), (-0.27, 0.47, 0.12 * s)])
            g.add(V, [(0, 1, 2), (0, 2, 3)] if s > 0 else [(0, 2, 1), (0, 3, 2)], (0.3, 0.95, 1.0), np.tile([0, 0, s], (4, 1)))
        bar((-0.27, -0.40, 0), (0.47, -0.40, 0), 0.16, 0.2, G=g)
        return g
    r = np.random.default_rng(33)
    # whip: heavy at the hub, slimmer at the tip
    bar((-0.5, -0.20, -0.08), (-0.05, -0.20, -0.08), 0.125, 0.82, bev=0.03, G=g, w2=0.108, h2=0.72, caps=(True, False))
    bar((-0.05, -0.20, -0.08), (0.5, -0.20, -0.08), 0.108, 0.72, bev=0.03, G=g, w2=0.080, h2=0.52, caps=(False, True))
    xs = np.linspace(-0.285, 0.470, 10)
    for k, x in enumerate(xs):
        t = 0.0118 * r.uniform(0.85, 1.15)
        d = r.uniform(-0.004, 0.004)
        bar((x + d, -0.495 + r.uniform(0, 0.02), 0.06), (x - d, 0.495 - r.uniform(0, 0.02), 0.06), t, 0.24, up=(0, 0, 1), G=g, r=0.55, flat=0.3)
    for y, x0 in ((0.462, -0.30), (0.150, -0.30), (-0.455, -0.30)):
        bar((x0, y, -0.10), (0.490, y + r.uniform(-0.006, 0.006), -0.10), 0.034, 0.16, up=(0, 0, 1), G=g, r=0.5, flat=0.25)
    # windboard on the narrow side
    for a, b in ((-0.285, 0.10), (0.106, 0.47)):
        bar((a, -0.335, 0.22), (b, -0.335 + r.uniform(-0.004, 0.004), 0.22), 0.150, 0.10, up=(0, 0, 1), G=g, r=0.8, bev=0.02, flat=0.2)
    # canvas, slack between the bars; the last panel is torn down to the lath
    nx, ny = 18, 3
    X = np.linspace(-0.285, 0.470, nx + 1)
    Yv = [-0.155, 0.045, 0.255, 0.462]
    P, Cc = [], []
    for j, y in enumerate(Yv):
        for k, x in enumerate(X):
            on = k % 2 == 0
            sag = 0.0 if on else 0.13
            edge = j in (0, ny)
            z = 0.215 + sag * (0.45 if edge else 1.0) + 0.02 * math.sin(k * 1.7 + j)
            yy = y - (0.018 if (not on and j == ny) else 0) + (0.012 if (not on and j == 0) else 0)
            P.append((x, yy, z))
            Cc.append(((0.75 if on else 0.25) if not edge else 0.9, (0.72 if on else 1.0), 1.0))
    P, Cc = np.array(P), np.array(Cc)
    Q = []
    gone = {(17, 2), (16, 2), (17, 1)}
    for j in range(ny):
        for k in range(nx):
            if (k, j) in gone:
                continue
            a = j * (nx + 1) + k
            Q.append((a, a + 1, a + nx + 2, a + nx + 1))
    T = tri_quads(P, np.array(Q))
    N = weighted_normals(P, T)
    g.add(P, T, Cc, N)
    B = P.copy()
    B[:, 2] -= 0.02
    Cb = Cc.copy()
    Cb[:, 1] *= 0.75
    g.add(B, T[:, ::-1], Cb, -N)
    for x, y, w, h, a in ((-0.12, 0.33, 0.036, 0.085, 0.15), (0.13, 0.06, 0.030, 0.10, -0.2), (0.29, 0.34, 0.026, 0.070, 0.1)):
        c, s_ = math.cos(a), math.sin(a)
        q = np.array([(x + (u * c - v * s_ * 0.25) * w, y + (u * s_ + v * c) * h, 0.385) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        g.add(q, [(0, 1, 2), (0, 2, 3)], (1.0, 1, 1.0), np.tile([0, 0, 1.0], (4, 1)))
    return clamp_unit(g)


@piece("flag")
def flag_(i, lo):
    nx, ny = (4, 2) if lo else (12, 4)
    g = Geo()
    X = np.linspace(0, 1, nx + 1)
    P, C = [], []
    for j in range(ny + 1):
        v = j / ny * 2 - 1
        for k, u in enumerate(X):
            tip = 1 - 0.30 * (1 - abs(v)) ** 1.15
            x = u * tip
            taper = 1 - 0.13 * x
            y = v * 0.5 * taper - 0.03 * math.sin(x * 5.0) * x
            z = (0.30 * math.sin(x * 7.2 + v * 0.7) + 0.12 * math.sin(x * 13.0 - v * 1.4)) * min(1, x * 1.8)
            P.append((x - 0.5, y, z))
            e = abs(v) > 0.99 or k in (0, nx)
            C.append((0.95 if e else 0.12, 1.0 if not (k == 1 and not lo) else 0.8, 0))
    P, C = np.array(P), np.array(C)
    P = fit(P, axes=(1,))
    P[:, 2] *= 0.42 / max(np.abs(P[:, 2]).max(), 1e-6)
    Q = [(j * (nx + 1) + k, j * (nx + 1) + k + 1, (j + 1) * (nx + 1) + k + 1, (j + 1) * (nx + 1) + k) for j in range(ny) for k in range(nx)]
    T = tri_quads(P, np.array(Q))
    N = weighted_normals(P, T)
    F_ = P + [0, 0, 0.05]
    B = P - [0, 0, 0.05]
    g.add(F_, T, C, N)
    g.add(B, T[:, ::-1], C, -N)
    return g


@piece("wheel")
def wheel(i, lo):
    """Cart wheel, axle along y."""
    g = Geo()
    n = 10 if lo else 16
    if lo:
        turned([(0.5, -0.36), (0.5, 0.36)], n, (0.6, 1, 1.0), close=(False, False), G=g)
        for s in (1, -1):
            ring_(g, 0.5, 0.39, 0.36 * s, s, n, (0.4, 0.9, 0))
        return g
    h = 0.37
    # tyre
    turned([(0.478, -h), (0.5, -h * 0.75), (0.5, h * 0.75), (0.478, h)], n, lambda a, y, r, k, c: (0.9 if k in (0, 3) else 0.45, 1, 1.0), close=(False, False), G=g)
    for s in (1, -1):
        ring_(g, 0.478, 0.458, h * s, s, n, (0.8, 0.9, 1.0))
        ring_(g, 0.458, 0.378, h * 0.92 * s, s, n, None, cols=((0.35, 0.65, 0), (0.95, 1.0, 0)))
    V, T = [], []
    for y in (-h * 0.92, h * 0.92):
        for c in range(n):
            a = c / n * TAU
            V.append((math.sin(a) * 0.378, y, math.cos(a) * 0.378))
    for c in range(n):
        j = (c + 1) % n
        T += [(c, n + j, j), (c, n + c, n + j)]
    V = np.array(V)
    g.add(V, np.array(T), (0.6, 0.8, 0), norm(-V * [1, 0, 1]))
    r = np.random.default_rng(3)
    m = 8
    for k in range(m):
        a = (k + 0.5) / m * TAU + r.normal() * 0.02
        d = np.array([math.sin(a), 0, math.cos(a)])
        bar(d * 0.095, d * 0.385, 0.062, 0.46, up=(0, 1, 0), G=g, r=0.55, flat=0.3, w2=0.044, h2=0.40, caps=(False, False))
    turned([(0.050, -0.5), (0.082, -0.485), (0.098, -0.33), (0.120, -0.20), (0.120, 0.20), (0.098, 0.33), (0.082, 0.485), (0.050, 0.5)], 9,
           lambda a, y, r, k, c: ([0.5, 1.0, 0.3, 0.6, 0.6, 0.3, 1.0, 0.5][k], [0.6, 1, 0.8, 0.9, 0.9, 0.8, 1, 0.6][k], 0), close=(True, True), G=g)
    return g


def ring_(g, r0, r1, y, s, n, col, cols=None):
    V = [(math.sin(c / n * TAU) * r, y, math.cos(c / n * TAU) * r) for r in (r0, r1) for c in range(n)]
    T = []
    for c in range(n):
        j = (c + 1) % n
        T += [(c, j, n + j), (c, n + j, n + c)]
    T = np.array(T) if s > 0 else np.array(T)[:, ::-1]
    C = np.tile(col, (2 * n, 1)) if cols is None else np.array([cols[0]] * n + [cols[1]] * n)
    g.add(np.array(V), T, C, np.tile([0, float(s), 0], (2 * n, 1)))


# ----------------------------------------------------------------------------------------- build

def build(names=None):
    tri = {}
    for n in names or list(PIECES):
        fn, i = PIECES[n]
        tri[n] = put_piece(n, fn(i, False))
        tri[n + "_lo"] = put_piece(n + "_lo", fn(i, True))
    return tri
