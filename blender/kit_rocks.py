# Boulders: tilted beds that step in and out as ledges, a few big broken faces, chipped rims, a crack.
# Unit cube, so the game can stretch them.
import sys

sys.path.insert(0, r"D:\snowball-mage\blender")
from kit_rockfield import rockfield
import kit_simplify
from kit_trees import *

# beds: (thickness, reach, sideways shift x, z). A bed that reaches less than the one below makes a ledge.
ROCKS = {
    # broad and shelved: two long ledges on the open side
    "rock_a": dict(seed=21, tilt=(0.16, -0.10), sides=7, beds=[(0.30, 0.50, 0, 0), (0.16, 0.40, 0.05, 0.02), (0.24, 0.45, 0.07, 0.05), (0.20, 0.27, 0.13, 0.09)], big=3, cracks=[(0.9, 0.06, 0.026, 0.10)], tris=(620, 88)),
    # a leaning wedge, high at one end, deeply undercut at the other
    "rock_b": dict(seed=58, tilt=(-0.36, 0.14), sides=6, beds=[(0.30, 0.45, -0.06, 0), (0.10, 0.415, -0.07, 0.03), (0.32, 0.455, 0.02, 0.0), (0.22, 0.36, 0.10, -0.03)], big=4, cracks=[(2.2, 0.10, 0.026, 0.09)], tris=(600, 86)),
    # blocky, split down one side, stepped top
    "rock_c": dict(seed=90, tilt=(0.07, 0.17), sides=8, beds=[(0.22, 0.45, 0, 0), (0.30, 0.50, 0.02, 0.0), (0.14, 0.40, -0.05, 0.0), (0.20, 0.34, -0.10, 0.05), (0.12, 0.20, -0.14, 0.08)], big=3, cracks=[(1.6, -0.05, 0.030, 0.13)], tris=(660, 92)),
}


def rock_field(spec, cracks=True):
    rng = np.random.default_rng(spec["seed"])
    d = norm(np.array([spec["tilt"][0], 1.0, spec["tilt"][1]]))
    m = spec["sides"]
    az = (np.arange(m) + rng.uniform(-0.25, 0.25, m)) / m * TAU + rng.uniform(0, TAU)
    face = rng.uniform(0.88, 1.10, m)
    lean = rng.uniform(-0.10, 0.22, m)
    LY, PL, s0 = [], [], -0.50
    for i, (th, reach, sx, sz) in enumerate(spec["beds"]):
        c = np.array([sx, 0, sz])
        for j in range(m):
            a = az[j] + rng.normal() * 0.09
            n = norm(np.array([math.cos(a), lean[j] + rng.normal() * 0.05, math.sin(a)]))
            PL.append((*n, reach * face[j] * rng.uniform(0.94, 1.06) + n @ c, i))
        top = s0 + th
        # chipped rim: short bevels where the top meets the sides
        for j in rng.choice(m, 3, replace=False):
            a = az[j] + rng.uniform(-0.35, 0.35)
            n = norm(np.array([math.cos(a), rng.uniform(0.75, 1.5), math.sin(a)]))
            rim = np.array([math.cos(a) * reach * face[j], 0, math.sin(a) * reach * face[j]]) + c
            rim = rim + d * (top - rim @ d)
            PL.append((*n, n @ rim - rng.uniform(0.025, 0.065), i))
        LY.append((s0 - (0.0 if i == 0 else 0.04), top))
        s0 = top
    BIG = []
    for i in range(spec["big"]):
        a = i * TAU / spec["big"] + rng.uniform(-0.5, 0.5) + spec["seed"]
        n = norm(np.array([math.cos(a), rng.uniform(0.25, 0.8), math.sin(a)]))
        BIG.append((*n, rng.uniform(0.41, 0.46)))
    BIG.append((0, -1.0, 0, 0.46))                          # sits flat
    CR = [(*norm(np.array([math.cos(a), 0.25, math.sin(a)])), off, w, dep) for a, off, w, dep in spec["cracks"]]
    A = [np.array(q, float) for q in (LY, PL, BIG, CR)]
    if not cracks:
        A[3] = A[3][:0]
    return lambda P: rockfield(np.ascontiguousarray(np.asarray(P, float).reshape(-1, 3)), *A, d, 0.014, 0.012, 0.014, 0.0032)


def reduce(P, T, n):
    """Down to n triangles, allowing rougher moves only when the careful ones run out."""
    V, F = P, T
    for flip in (0.3, 0.1, -0.2, -0.9):
        V, F = kit_simplify.simplify(V, F, n, reg=2e-6, flip=flip)
        if len(F) <= n * 1.03:
            break
    return V, F


def body_only(P, T):
    """The one big piece, without crumbs or bubbles."""
    lab = np.arange(len(P))
    while True:
        m = np.minimum(np.minimum(lab[T[:, 0]], lab[T[:, 1]]), lab[T[:, 2]])
        new = lab.copy()
        for k in range(3):
            np.minimum.at(new, T[:, k], m)
        new = new[new]
        if (new == lab).all():
            break
        lab = new
    v, c = np.unique(lab[T[:, 0]], return_counts=True)
    T = T[lab[T[:, 0]] == v[c.argmax()]]
    u = np.unique(T)
    k = np.full(len(P), -1)
    k[u] = np.arange(len(u))
    return P[u], k[T], len(v)


def rock(name):
    spec = ROCKS[name]
    out = {}
    for tag, n in (("", spec["tris"][0]), ("_lo", spec["tris"][1])):
        f = rock_field(spec, cracks=tag == "")
        P, Q = surface_nets(f, (-0.86, -0.53, -0.86), (0.86, 0.72, 0.86), 0.0155 if tag == "" else 0.021)
        P, T, parts = body_only(project(f, P, 2, 0.003, 0.9, 0.012), quads_to_tris(Q))
        V, F = reduce(P, T, n)
        l2, h2 = V.min(0), V.max(0)
        C = np.tile([0.0, 1, 0, 0], (len(V), 1))
        V, F, C, N = split(V, F, C, math.radians(22 if tag == "" else 30))
        w, o = wear_ao(f, V, norm(grad(f, V, 0.02)), rw=0.035, ra=0.13, gain=2.2)
        C[:, 0], C[:, 1] = np.clip(w * 0.95, 0, 1), o
        V = (V - (l2 + h2) / 2) / (h2 - l2) * 0.996
        N = norm(N * (h2 - l2))
        b = kf.Bvh(V, F, np.zeros(len(F)))
        C[:, 1] = np.clip(np.minimum(C[:, 1], 0.25 + 0.95 * kf.occlusion(V + N * 0.004, N, b, 0.6, 96, 0.004)), 0.35, 1)
        C[:, 3] = 1
        out[name + tag] = clean(V, F, N, C)
        print("  ", name + tag, "from", len(T), "in", parts, "parts to", len(F), "size", np.round(h2 - l2, 2), flush=True)
    return out
