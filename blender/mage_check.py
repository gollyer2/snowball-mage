"""Looks for staff and hands that run through the body, and for anything below the ground, in every clip."""
import numpy as np
from scipy.spatial import cKDTree
import mage_look as K

BODY = dict(coat=("coat",), skirt=("skirt",), belt=("belt", "pouch"), arms=("sleeveL",), legs=("trouserL", "trouserR", "seat", "bootL", "bootR"), head=("head", "hair"), brim=("brim", "brim_in"), fur=("brimfur_roll",),
            cone=("cone", "hatband"), scarf=("scarf_lo", "scarf_up"), collar=("collar_roll",))
_W = np.array([[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4], [3, 3, .3], [.3, 3, 3], [3, .3, 3]], float)
_W /= _W.sum(1, keepdims=True)


def near(X, T, A, reach):
    """Triangles whose middle is within reach of one of the points A."""
    c = X[T].mean(1)
    k = np.flatnonzero(((c > A.min(0) - reach) & (c < A.max(0) + reach)).all(1))
    if not len(k):
        return k
    d = ((c[k][:, None] - A[None]) ** 2).sum(2).min(1)
    return k[d < reach * reach]


def surface(X, T):
    """Points all over the triangles with the normals of their faces, about 2 cm apart."""
    q = X[T]
    n = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    return np.einsum("wc,tcx->twx", _W, q).reshape(-1, 3), np.repeat(n, len(_W), 0)


def depth(A, r, S, N, side=0.024):
    """How deep balls of radius r at A sit in the surface (metres, > 0 = touching)."""
    if not len(S):
        return -1.0, 0
    d, i = cKDTree(S).query(A, distance_upper_bound=0.16)
    ok = np.isfinite(d)
    if not ok.any():
        return -1.0, 0
    v = A[ok] - S[i[ok]]
    p = (v * N[i[ok]]).sum(1)
    l = np.sqrt(np.maximum((v * v).sum(1) - p * p, 0))
    q = np.where(l < side, np.broadcast_to(r, len(A))[ok] - p, -1)
    q = np.where(p < -0.13, -1, q)
    return float(q.max()), int(np.flatnonzero(ok)[q.argmax()])


def clash(fig, clips, names=None, step=1, limit=0.006):
    P = {p.name: p for p in fig.parts}
    at = dict(zip(fig.names, np.cumsum([0] + [len(p.P) for p in fig.parts])))
    nu, nv = P["shaft"].info["grid"]
    sh = np.arange(nu * nv).reshape(nu, nv) + at["shaft"]
    sole = np.concatenate([np.arange(len(P[n].P)) + at[n] for n in ("soleL", "soleR")])
    hand = {n: (np.arange(len(P["mitten" + n].P)) + at["mitten" + n])[::3] for n in "LR"}
    tri = {g: fig.T[np.isin(fig.M, [i for i, n in enumerate(fig.names) if n in ns])] for g, ns in BODY.items()}
    for n in names or clips:
        c = clips[n]
        low, out = [], {}
        for t in c["t"][::step]:
            X, _, _ = fig.bent(K.pose_at(c, t))
            q = X[sh]
            cen = q[1:-1, :-1].mean(1)
            r = np.linalg.norm(q[1:-1, :-1] - cen[:, None], axis=2).mean(1)
            far = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(cen, axis=0), axis=1))])
            low.append((X[sole, 2].min(), (cen[:, 2] - r).min(), min(X[h, 2].min() for h in hand.values())))
            for g, T in tri.items():
                e, i = depth(cen, r, *surface(X, T[near(X, T, cen, 0.19)]))
                if e > limit:
                    out.setdefault("staff in " + g, []).append((e, t, far[i]))
                for s, h in hand.items():
                    if g in ("arms", "fur", "scarf", "belt", "collar"):
                        continue
                    e, i = depth(X[h], 0.0, *surface(X, T[near(X, T, X[h][::8], 0.17)]))
                    if e > limit + 0.004:
                        out.setdefault(f"hand{s} in {g}", []).append((e, t, 0))
        low = np.array(low) * 1000
        print(f"{n:9s} lowest: feet {low[:, 0].min():.0f}, staff {low[:, 1].min():.0f} (t {c['t'][::step][low[:, 1].argmin()]:.2f}), hands {low[:, 2].min():.0f} mm", flush=True)
        for k, v in out.items():
            w = max(v)
            print(f"      {k:16s} {len(v):3d} of {len(low)} frames, {w[0] * 1000:4.0f} mm at t {w[1]:.2f}" + (f", {w[2]:.2f} m up the shaft" if "staff" in k else "") + f"   ({v[0][1]:.2f} to {v[-1][1]:.2f})", flush=True)
