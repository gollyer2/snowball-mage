"""The workshop outside Blender: game geometry, normals, unwrapping, clips, and the arrays for the game file.

python boss_make.py boss|cinder geo      game mesh, normals, texture layout        -> boss_work/<pre>_geo.npz
python boss_make.py boss|cinder clips    poses solved frame by frame, with report  -> boss_work/<pre>_clips.npz
python boss_make.py boss|cinder dump     both together for boss_glb.py             -> boss_work/<pre>_dump.npz
boss_load.py puts the same arrays into a Blender scene."""
import boss_cpu  # noqa: F401  (before numpy)
import os
import json
import math
import os
import sys
import time
import types

import numpy as np

try:
    import bpy  # noqa
except ImportError:
    sys.modules["bpy"] = types.ModuleType("bpy")
HERE = r"D:\snowball-mage\blender"
WORK = HERE + r"\boss_work"
if HERE not in sys.path:
    sys.path.insert(0, HERE)
from boss_lib import *  # noqa
from boss_lib import Q  # noqa


# ------------------------------------------------------------------ what is made: one recipe per creature
class Boss:
    pre, arm, body, fire, fire_bone, size = "boss", "Boss", "Boss_Body", "Boss_Fire", "Belly", 2048
    # texel density of each casting against the average
    weight = dict(door=1.30, frame=1.10, facework=1.20, eyes=1.15, nose=1.2, tache=1.15, browL=1.15, browR=1.15, foot=1.15, shin=1.10, throat=0.45, hips=0.55, back=0.8, drum=0.85, upperarm=0.85)
    edge = 62

    def __init__(self):
        import boss_model
        self.m = boss_model

    def castings(self, hi=False, only=None):
        return self.m.build_parts(hi, only)

    def place(self, name, bone, g):
        """[(node or None, bone, Geo)]: where a casting is used."""
        m = self.m
        loose = name if name.startswith("Plate") else None
        out = [(loose, bone, g)]
        if name in m.BOTH:
            out.append((m.other(name) if loose else None, m.other(bone), m.mirror_uneven(g.mirrored())))
        return out

    def origin(self, node):
        m = self.m
        left = node if node in m.PLATES else f"Plate{int(node[5:]) - 1:02d}"
        p = m.PLATES[left]
        o = p["map"](np.array(p["at"][0]), np.array(p["at"][1]), np.array(p.get("top", 0.34) - 0.09))
        o = m.uneven(o[None])[0]
        return o if left == node else o * [-1, 1, 1]

    def firegeo(self):
        return self.m.fire(Q(False))

    def bones(self):
        return self.m.bones()

    def clips(self, V, who, only=None):
        import boss_clips as c
        from boss_anim import solve, stand, bend_clear, rein
        rig = c.boss_rig(self.bones(), self.m.FIS)
        for n, cl in c.clips(rig).items():
            if only and n not in only:
                continue
            if n != "Climb":
                if n == "Swipe":
                    rein(rig, cl, "ArmR")
                stand(rig, cl, V, who, {k: v for k, v in c.FLOOR.items() if k.startswith("Leg") or k + ".w" in cl.ch}, passes=4)
                bend_clear(rig, cl, V, who, {"FistL": ("ForearmL", "ArmL"), "FistR": ("ForearmR", "ArmR")})
            yield rig, n, cl, solve(rig, cl)


class Cinder:
    pre, arm, body, fire, fire_bone, size = "cinder", "Cinderling", "Cinderling_Body", "Cinderling_Fire", "Body", 1024
    weight = dict(door=1.35, eyes=1.25, brows=1.15)
    edge = 62

    def __init__(self):
        import cinder_model
        self.m = cinder_model

    def castings(self, hi=False, only=None):
        return [(n, b, fn(Q(hi))) for n, b, fn in self.m.PARTS if not only or n in only]

    def place(self, name, bone, g):
        if name == "leg":
            return [(None, "Leg" + k, o) for k, o in self.m.legs_from(g).items()]
        return [(None, bone, g)]

    def origin(self, node):
        return np.zeros(3)

    def firegeo(self):
        return self.m.fire(Q(False))

    def bones(self):
        return self.m.bones()

    def clips(self, V, who, only=None):
        import cinder_anim as c
        from boss_anim import solve, stand
        rig = c.cinder_rig(self.bones(), self.m.LEGS)
        for n, cl in c.clips(rig).items():
            if only and n not in only:
                continue
            stand(rig, cl, V, who, {"Leg" + k: ["Leg" + k] for k in c.LEG})
            yield rig, n, cl, solve(rig, cl)


KIND = {"boss": Boss, "cinder": Cinder}


# ------------------------------------------------------------------ bones as Blender lays them (roll 0)
def bone_matrix(head, tail):
    head, tail = np.asarray(head, float), np.asarray(tail, float)
    x, y, z = unit(tail - head)
    th = 1 + y
    alt = x * x + z * z
    if th > 6.1e-3 or alt > (2.5e-4) ** 2:
        if th <= 6.1e-3:
            th = alt * 0.5 + alt * alt * 0.125
        R = np.array([[1 - x * x / th, x, -x * z / th], [-x, y, -z], [-x * z / th, z, 1 - z * z / th]])
    else:
        R = np.diag([-1.0, -1.0, 1.0])
    m = np.eye(4)
    m[:3, :3], m[:3, 3] = R, head
    return m


# ------------------------------------------------------------------ normals
def poly_normals(v, F):
    """Area vectors (length = area) of quads and triangles."""
    a, b, c = v[F[:, 0]], v[F[:, 1]], v[F[:, 2]]
    d = np.where((F[:, 3] >= 0)[:, None], v[F[:, 3]], a)
    return np.cross(c - a, d - b) / 2


def corner_normals(v, F, edge=62.0):
    """Weighted normals: big faces lead, bevels follow; hard only where two faces meet at more than `edge` degrees."""
    n = poly_normals(v, F)
    area = np.linalg.norm(n, axis=1)
    un_ = n / np.maximum(area, 1e-12)[:, None]
    k = np.where(F[:, 3] >= 0, 4, 3)
    f, c = np.nonzero(F >= 0)
    vi = F[f, c]
    nx, pv = F[f, (c + 1) % k[f]], F[f, (c - 1) % k[f]]
    e1, e2 = unit(v[nx] - v[vi]), unit(v[pv] - v[vi])
    ang = np.arccos(np.clip(np.sum(e1 * e2, 1), -1, 1))
    w = ang * area[f]
    o = np.argsort(vi, kind="stable")
    vi, f, c, w = vi[o], f[o], c[o], w[o]
    start = np.flatnonzero(np.r_[True, vi[1:] != vi[:-1]])
    val = np.diff(np.r_[start, len(vi)])
    out = np.zeros(F.shape + (3,))
    lim = math.cos(math.radians(edge))
    for q in np.unique(val):
        s = start[val == q]
        ix = s[:, None] + np.arange(q)
        U = un_[f[ix]]
        W = w[ix]
        same = (np.einsum("aik,ajk->aij", U, U) >= lim) | np.eye(q, dtype=bool)
        N = np.einsum("aij,aj,ajk->aik", same.astype(float), W, U)
        l = np.linalg.norm(N, axis=-1, keepdims=True)
        N = np.where(l > 1e-12, N / np.maximum(l, 1e-12), U)
        out[f[ix], c[ix]] = N
    return out


# ------------------------------------------------------------------ texture layout
def _raster(tri, h, w):
    m = np.zeros((h, w), np.uint8)
    _fill(tri, m)
    return m


try:
    from boss_rays import _fill, _grow, _spot, _take
except ImportError:            # inside Blender: no numba there, and no need
    pass


def upright(P):
    """Turn (degrees) that gives an island its smallest box; 0 unless it pays."""
    best, ba = 0.0, None
    P = P.reshape(-1, 2)
    if len(P) > 4000:
        P = P[:: len(P) // 4000 + 1]
    for d in np.arange(0, 90, 3.0):
        c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
        q = P @ np.array([[c, s], [-s, c]])
        a = np.prod(np.ptp(q, axis=0))
        if ba is None or a < ba * 0.94:
            best, ba = d, a
    return best


def pack(islands, size, pad=4, cell=2, tries=5, guess=None):
    """islands: list of (t, 3, 2) in weighted metres. Returns scale (px per metre) and one 2x3 matrix each to pixels."""
    turn = [upright(P) for P in islands]
    base = []
    for P, d in zip(islands, turn):
        c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
        R = np.array([[c, -s], [s, c]])
        q = P @ R.T
        o = q.reshape(-1, 2).min(0)
        base.append((R, o, q - o, np.ptp(q.reshape(-1, 2), axis=0)))
    order = np.argsort([-(b[3].max() ** 1.0) * 4 - b[3].prod() ** 0.5 for b in base])

    def attempt(k, cell):
        N = size // cell
        r = max(1, int(math.ceil(pad / 2 / cell)))
        prev = np.full((N, N), -1, np.int32)
        place = [None] * len(base)
        top = 0
        for i in order:
            R, o, q, ext = base[i]
            f = k / cell
            best = None
            seen = {}
            for t in range(4):
                a = math.radians(90 * t)
                T = np.round(np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]))
                p = q @ T.T
                off = p.reshape(-1, 2).min(0)
                p = (p - off) * f + r + 1
                w_, h_ = (np.ceil(p.reshape(-1, 2).max(0)) + r + 1).astype(int)
                if w_ > N or h_ > N:
                    continue
                m = _grow(_raster(p, h_, w_), r)
                key = m.tobytes() if m.size < 4096 else None
                if key and key in seen:
                    continue
                if key:
                    seen[key] = 1
                any_ = m.any(1)
                a_, b_ = np.where(any_, m.argmax(1), 0), np.where(any_, m.shape[1] - m[:, ::-1].argmax(1), 0)
                y, x = _spot(prev, a_.astype(np.int64), b_.astype(np.int64), h_, w_, N if best is None else best[0])
                if y < 0:
                    continue
                score = y + h_ * 0.5
                if best is None or score < best[0]:
                    best = (score, y, x, T, off, a_, b_, h_)
            if best is None:
                return None
            _, y, x, T, off, a_, b_, h_ = best
            _take(prev, a_.astype(np.int64), b_.astype(np.int64), y, x)
            top = max(top, y + h_)
            # pixel = ((T (R p - o) - off) f + r + 1 + (x, y)) cell
            L = T @ R * k
            place[i] = np.concatenate([L, (-(T @ o) * k - off * k + (np.array([x, y]) + r + 1) * cell)[:, None]], 1)
        return place, top

    cr = lambda a, b: a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
    area = sum(np.abs(cr(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])).sum() / 2 for P in islands)
    top_ = size / math.sqrt(area)
    lo, hi, best = top_ * 0.55, top_ * 0.96, None
    for _ in range(tries):              # quick, on a coarse grid (which wastes a little at the borders)
        k = (lo + hi) / 2
        if attempt(k, cell * 2):
            lo = k
        else:
            hi = k
    k = lo * 1.035
    for _ in range(12):                 # then step down on the fine one until it fits
        a = attempt(k, cell)
        if a:
            best = (k, a[0], a[1])
            break
        k *= 0.985
    k, place, top = best
    return k, place, area * k * k / size ** 2


# ------------------------------------------------------------------ steps
def geo(K):
    t0 = time.time()
    parts = K.castings(False)
    isl, where = [], []
    for name, bone, g in parts:
        v, F, U, M, I = g.compact()
        T, TU, TM, TI, TP = g.triangles()
        w = K.weight.get(name, 1.0)
        for i in np.unique(TI):
            isl.append(TU[TI == i].astype(float) * w)
            where.append((name, i))
    k, place, used = pack(isl, K.size)
    lay = {}
    for (name, i), m in zip(where, place):
        lay[(name, i)] = m
    d, meta = {}, dict(castings=[], nodes=[], size=K.size, px=k)
    body, bw, plates = [], [], {}
    tri_total = 0
    for name, bone, g in parts:
        v, F, U, M, I = g.compact()
        w = K.weight.get(name, 1.0)
        Un = np.zeros(U.shape)
        for i in np.unique(I):
            m = lay[(name, i)]
            s = I == i
            Un[s] = (U[s].astype(float) * w) @ m[:, :2].T + m[:, 2]
        g.UV = [Un / K.size]
        N = corner_normals(v, F, K.edge)
        d[f"c_{name}_V"], d[f"c_{name}_F"], d[f"c_{name}_U"], d[f"c_{name}_M"], d[f"c_{name}_N"] = v, F, g.UV[0], M, N
        meta["castings"].append([name, bone])
        for node, b, o in K.place(name, bone, g):
            (plates.setdefault(node, []) if node else body).append((b, o))
    names = list(K.bones())

    def store(node, items, origin, loose):
        V, F, U, M, N, J, nv = [], [], [], [], [], [], 0
        for b, o in items:
            v, f, u, m, _ = o.compact()
            n = corner_normals(v, f, K.edge)
            o.F, o.UV = [f], [u]
            # triangles with their corners' normals
            T, TU, TM, TI, TP = o.triangles()
            fi = f[TP]
            at = np.argmax(fi[:, None, :] == T[:, :, None], axis=2)
            V.append(v - origin)
            F.append(T + nv)
            U.append(TU)
            M.append(TM)
            N.append(n[TP[:, None], at])
            J.append(np.full(len(v), names.index(b)))
            nv += len(v)
        d[node + "_V"], d[node + "_F"], d[node + "_U"], d[node + "_M"], d[node + "_N"], d[node + "_J"] = (np.concatenate(x) for x in (V, F, U, M, N, J))
        meta["nodes"].append(dict(name=node, bone=items[0][0] if loose else None, origin=[float(x) for x in origin], material=K.pre, tris=int(sum(map(len, F)))))
        return sum(map(len, F))

    tri_total += store(K.body, body, np.zeros(3), False)
    fg = K.firegeo()
    tri_total += store(K.fire, [(K.fire_bone, fg)], np.zeros(3), False)
    meta["nodes"][-1]["material"] = "fire"
    for node in sorted(plates):
        tri_total += store(node, plates[node], K.origin(node), True)
    b = K.bones()
    meta["bones"] = [[n, names.index(x[0]) if x[0] else -1, [float(c) for c in x[1]], [float(c) for c in x[2]]] for n, x in b.items()]
    d["rest"] = np.stack([bone_matrix(x[1], x[2]) for x in b.values()])
    d["meta"] = json.dumps(meta)
    os.makedirs(WORK, exist_ok=True)
    np.savez(f"{WORK}\\{K.pre}_geo.npz", **d)
    print(f"{K.pre}: {tri_total} triangles, {len(isl)} islands, {k:.1f} px per metre, layout {used:.0%} full, {time.time() - t0:.1f} s")
    return meta


def load_geo(K):
    d = dict(np.load(f"{WORK}\\{K.pre}_geo.npz", allow_pickle=False))
    return d, json.loads(str(d["meta"]))


def all_points(d, meta):
    """Every point with its bone, loose pieces included, for contact tests."""
    V, W = [], []
    names = [b[0] for b in meta["bones"]]
    for n in meta["nodes"]:
        v = d[n["name"] + "_V"] + np.array(n["origin"])
        V.append(v)
        W.append(np.array([n["bone"]] * len(v)) if n["bone"] else np.array(names)[d[n["name"] + "_J"]])
    return np.concatenate(V), np.concatenate(W)


def clips(K, only=None):
    from boss_anim import quat, lows, loop_gap
    d, meta = load_geo(K)
    V, who = all_points(d, meta)
    rest = d["rest"]
    path = f"{WORK}\\{K.pre}_clips.npz"
    out = dict(np.load(path, allow_pickle=False)) if only and os.path.exists(path) else {}
    info = {c["name"]: c for c in json.loads(str(out["meta"]))["clips"]} if "meta" in out else {}
    order = []
    t0 = time.time()
    for rig, name, clip, (D, G) in K.clips(V, who, only):
        F = len(clip.t)
        names = rig.names
        Qn, T, S = np.zeros((F, len(names), 4)), np.zeros((F, len(names), 3)), np.ones((F, len(names), 3))
        for i, b in enumerate(names):
            B = rest[i][:3, :3]
            x = D[b]
            Qn[:, i] = quat(B.T @ x["R"] @ B)
            T[:, i] = x["loc"] @ B
            if x["S"] is not None:
                S[:, i] = np.einsum("ji,fjk,ki->fi", B, x["S"], B)
        out["q_" + name], out["t_" + name], out["s_" + name] = Qn, T, S
        out["M_" + name] = np.stack([G[b][0] for b in names], 1)
        out["w_" + name] = np.stack([G[b][1] for b in names], 1)
        info[name] = dict(name=name, frames=F - 1, loop=bool(clip.loop))
        order.append(name)
        lo = lows(rig, G, V, who)
        r = {b: (round(float(v.min()), 2), round(float(v.argmin()) / 30, 2)) for b, v in lo.items() if v.min() < -0.03 * (1 if K.pre == "boss" else 0.1)}
        rep = dict(s=clip.length, reach=clip.report.get("reach") or "ok", under=r or "ok")
        if name == "Climb":
            rep["under"] = f"starts at {max(float((np.einsum('j,vj->v', G[b][0][0, 2], V[who == b]) + G[b][1][0, 2]).max()) for b in set(who)):.2f} (highest point)"
        if clip.loop:
            rep["gap"] = loop_gap(rig, clip, G)
        print(name, rep)
    keep = list(info) if only else order
    out["meta"] = json.dumps(dict(clips=[info[n] for n in keep]))
    np.savez(path, **out)
    print(f"clips in {time.time() - t0:.1f} s")


def dump(K):
    d, meta = load_geo(K)
    c = np.load(f"{WORK}\\{K.pre}_clips.npz", allow_pickle=False)
    cm = json.loads(str(c["meta"]))["clips"]
    o = {"rest": d["rest"]}
    nb_ = len(meta["bones"])
    moves, scales = np.zeros(nb_, bool), np.zeros(nb_, bool)
    for x in cm:
        n = x["name"]
        for k in "qts":
            o[f"{k}_{n}"] = c[f"{k}_{n}"]
        moves |= abs(o["t_" + n]).max((0, 2)) > 1e-5
        scales |= abs(o["s_" + n] - 1).max((0, 2)) > 1e-4
    ms = []
    for n in meta["nodes"]:
        k = n["name"]
        F = d[k + "_F"]
        o[k + "_pos"] = d[k + "_V"][F].reshape(-1, 3)
        o[k + "_nrm"] = d[k + "_N"].reshape(-1, 3)
        o[k + "_uv"] = d[k + "_U"].reshape(-1, 2)
        o[k + "_mid"] = d[k + "_M"]
        o[k + "_joint"] = np.full(len(F) * 3, -1) if n["bone"] else d[k + "_J"][F].ravel()
        ms.append(dict(name=k, material=n["material"], bone=n["bone"], origin=n["origin"]))
    o["meta"] = json.dumps(dict(bones=[[b[0], b[1]] for b in meta["bones"]], meshes=ms, clips=cm, moves=[bool(x) for x in moves], scales=[bool(x) for x in scales]))
    np.savez(f"{WORK}\\{K.pre}_dump.npz", **o)


if __name__ == "__main__":
    K = KIND[sys.argv[1]]()
    only = sys.argv[3].split(",") if len(sys.argv) > 3 else None
    for step in sys.argv[2].split("+"):
        dict(geo=lambda: geo(K), clips=lambda: clips(K, only), dump=lambda: dump(K))[step]()
