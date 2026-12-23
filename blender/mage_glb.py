"""Writes public/models/mage.glb from the pieces, the skeleton, the clips and the textures, and checks the file.

    python mage_glb.py          textured (needs mage_paint.py to have run)
    python mage_glb.py plain    flat colours, for a quick look in the game
    python mage_glb.py check    only read the file back and report
"""
import sys, os, io, json, struct, pickle, math
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import numpy as np
sys.path.insert(0, r"D:\snowball-mage\blender")
from mage_lib import WORK, unit, smooth_normals
import mage_model as G
import mage_pose as P

OUT = r"D:\snowball-mage\public\models\mage.glb"
OBJECTS = ("Mage_Body", "Mage_Cloak", "Mage_Scarf", "Mage_Staff", "Mage_Crystal")
C = np.array([[1.0, 0, 0], [0, 0, 1], [0, -1, 0]])                 # Blender axes -> glTF axes

COL = dict(felt="2f5fae", felt_in="24488c", leather="7a4a2b", brass="c9973f", fur="efe3cf", snow="f4f6ff", skin="f0b795", skin_lid="eaaa88", eye="ffffff",
           hair="7b4325", knit="c8372d", fringe="efe3cf", cloak="1c2f63", lining="a5522f", coat="6f9dd0", coat_in="4b6f9f", coat_trim="4f7db8", cord="efe3cf", horn="d9b98a",
           mitten="efe3cf", trousers="2c2f45", boot="6b4327", sole="33241c", wood="4d3426", ice="9fe6ff", crystal="9fe6ff")


def four(W, n):
    """The four strongest bones of each vertex, weights as bytes that add up to 255."""
    names = [k for k in W if np.max(W[k]) > 1e-4]
    A = np.stack([W[k] for k in names], 1)
    A = np.where(A < 0.004, 0, A)
    k = min(4, A.shape[1])
    ix = np.argsort(-A, 1, kind="stable")[:, :k]
    w = np.take_along_axis(A, ix, 1)
    w = w / w.sum(1, keepdims=True)
    J = np.zeros((n, 4), np.uint8)
    B = np.zeros((n, 4), np.uint8)
    id_ = np.array([P.ORDER.index(x) for x in names], np.uint8)
    q = np.floor(w * 255).astype(int)
    rest = 255 - q.sum(1)
    fr = np.argsort(-(w * 255 - q), 1, kind="stable")
    for j in range(k):
        q[np.arange(n), fr[:, j]] += rest > j
    J[:, :k] = np.where(q > 0, id_[ix], 0)
    B[:, :k] = q
    return J, B


def merged(parts, uv_of):
    """Arrays of one mesh. uv_of(part) -> texture coordinates, v down as glTF wants."""
    Ps, Ns, Us, Js, Bs, Ts = [], [], [], [], [], []
    base = 0
    for p in parts:
        t = p.tris()
        N = p.N
        if p.flat:
            N = np.zeros_like(p.P)
            fn = unit(np.cross(p.P[t[:, 1]] - p.P[t[:, 0]], p.P[t[:, 2]] - p.P[t[:, 0]]))
            for k in range(3):
                N[t[:, k]] = fn
        elif N is None:
            N = smooth_normals(p.P, t)
        J, B = four(p.W, len(p.P))
        used = np.unique(t)
        mp = np.zeros(len(p.P), int)
        mp[used] = np.arange(len(used))
        Ps.append(p.P[used])
        Ns.append(unit(N[used]))
        Us.append(uv_of(p)[used])
        Js.append(J[used])
        Bs.append(B[used])
        Ts.append(mp[t] + base)
        base += len(used)
    return [np.concatenate(a) for a in (Ps, Ns, Us, Js, Bs, Ts)]


class Glb:
    def __init__(s):
        s.bin = bytearray()
        s.j = dict(asset=dict(version="2.0", generator="mage_glb.py"), scene=0, scenes=[], nodes=[], meshes=[], skins=[], materials=[], textures=[], images=[], samplers=[], accessors=[], bufferViews=[], animations=[])

    def view(s, data, target=None):
        while len(s.bin) % 4:
            s.bin.append(0)
        v = dict(buffer=0, byteOffset=len(s.bin), byteLength=len(data))
        if target:
            v["target"] = target
        s.bin += data
        s.j["bufferViews"].append(v)
        return len(s.j["bufferViews"]) - 1

    def acc(s, a, kind, target=None, norm=False, span=False):
        a = np.ascontiguousarray(a)
        ct = {np.dtype("float32"): 5126, np.dtype("uint16"): 5123, np.dtype("uint32"): 5125, np.dtype("uint8"): 5121}[a.dtype]
        d = dict(bufferView=s.view(a.tobytes(), target), componentType=ct, count=len(a), type=kind)
        if norm:
            d["normalized"] = True
        if span:
            b = a.reshape(len(a), -1)
            d["min"], d["max"] = b.min(0).tolist(), b.max(0).tolist()
        s.j["accessors"].append(d)
        return len(s.j["accessors"]) - 1

    def image(s, data, name, mime="image/jpeg"):
        s.j["images"].append(dict(bufferView=s.view(data), mimeType=mime, name=name))
        s.j["textures"].append(dict(sampler=0, source=len(s.j["images"]) - 1, name=name))
        return len(s.j["textures"]) - 1

    def save(s, path):
        j = {k: v for k, v in s.j.items() if v or v == 0}
        while len(s.bin) % 4:
            s.bin.append(0)
        j["buffers"] = [dict(byteLength=len(s.bin))]
        t = json.dumps(j, separators=(",", ":")).encode()
        t += b" " * (-len(t) % 4)
        d = struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(t) + 8 + len(s.bin)) + struct.pack("<I4s", len(t), b"JSON") + t + struct.pack("<I4s", len(s.bin), b"BIN\0") + bytes(s.bin)
        if os.path.exists(path):                          # in place: a reader may hold the old file open
            with open(path, "r+b") as f:
                f.write(d)
                f.truncate()
        else:
            with open(path, "wb") as f:
                f.write(d)


def f32(a):
    return np.asarray(a, np.float32)


def rest_local():
    """Local rest turn and place of every bone (bone axes: +Y head to tail)."""
    R, T = {}, {}
    for n in P.ORDER:
        p = P.PARENT[n]
        if p:
            R[n] = P.RESTM[p].T @ P.RESTM[n]
            T[n] = P.RESTM[p].T @ (P.HEAD[n] - P.HEAD[p])
        else:
            R[n], T[n] = C @ P.RESTM[n], C @ P.HEAD[n]
    return R, T


def xyzw(q):
    q = np.asarray(q, float)
    return np.concatenate([q[..., 1:], q[..., :1]], -1)


def qmul(a, b):
    w, x, y, z = a
    B = np.asarray(b)
    bw, bx, by, bz = B[..., 0], B[..., 1], B[..., 2], B[..., 3]
    return np.stack([w * bw - x * bx - y * by - z * bz, w * bx + x * bw + y * bz - z * by, w * by - x * bz + y * bw + z * bx, w * bz + x * by - y * bx + z * bw], -1)


def write(parts, clips, uv_of, tex, path=OUT):
    """tex: dict base, normal, orm -> (bytes, mime)."""
    g = Glb()
    j = g.j
    j["samplers"].append(dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497))
    m = dict(name="mage", pbrMetallicRoughness=dict(baseColorTexture=dict(index=g.image(*tex["base"][:1], "mage_base", tex["base"][1])), metallicFactor=1.0 if "orm" in tex else 0.0, roughnessFactor=1.0 if "orm" in tex else 0.8))
    if "orm" in tex:
        k = g.image(tex["orm"][0], "mage_orm", tex["orm"][1])
        m["pbrMetallicRoughness"]["metallicRoughnessTexture"] = dict(index=k)
        m["occlusionTexture"] = dict(index=k)
    if "normal" in tex:
        m["normalTexture"] = dict(index=g.image(tex["normal"][0], "mage_normal", tex["normal"][1]))
    j["materials"] = [m, dict(name="crystal", pbrMetallicRoughness=dict(baseColorFactor=[0.42, 0.80, 1.0, 1.0], metallicFactor=0.0, roughnessFactor=0.12), emissiveFactor=[0.30, 0.68, 0.95])]

    # skeleton
    R, T = rest_local()
    nodes = j["nodes"]
    nodes.append(dict(name="Mage", children=[]))
    first = 1
    for n in P.ORDER:
        q = P.quat(R[n])
        d = dict(name=n, translation=[float(x) for x in T[n]], rotation=[float(x) for x in xyzw(q)])
        ch = [first + P.ORDER.index(c) for c in P.ORDER if P.PARENT[c] == n]
        if ch:
            d["children"] = ch
        nodes.append(d)
    nodes[0]["children"].append(first)
    ibm = []
    for n in P.ORDER:
        A = np.eye(4)
        A[:3, :3], A[:3, 3] = C @ P.RESTM[n], C @ P.HEAD[n]
        ibm.append(np.linalg.inv(A).T.ravel())
    j["skins"].append(dict(name="Mage", joints=[first + i for i in range(len(P.ORDER))], skeleton=first, inverseBindMatrices=g.acc(f32(ibm), "MAT4")))

    # meshes
    rep = {}
    for name in OBJECTS:
        ps = [p for p in parts if p.obj == name]
        X, N, U, J, B, F = merged(ps, uv_of)
        at = dict(POSITION=g.acc(f32(X @ C.T), "VEC3", 34962, span=True), NORMAL=g.acc(f32(N @ C.T), "VEC3", 34962), TEXCOORD_0=g.acc(f32(U), "VEC2", 34962),
                  JOINTS_0=g.acc(J, "VEC4", 34962), WEIGHTS_0=g.acc(B, "VEC4", 34962, norm=True))
        ix = F.astype(np.uint16 if len(X) < 65536 else np.uint32).ravel()
        j["meshes"].append(dict(name=name, primitives=[dict(attributes=at, indices=g.acc(ix, "SCALAR", 34963), material=1 if name == "Mage_Crystal" else 0)]))
        nodes.append(dict(name=name, mesh=len(j["meshes"]) - 1, skin=0))
        nodes[0]["children"].append(len(nodes) - 1)
        rep[name] = (len(F), len(X))
    j["scenes"].append(dict(name="mage", nodes=[0]))

    # clips
    for name, c in clips.items():
        ti = g.acc(f32(c["t"]), "SCALAR", span=True)
        a = dict(name=name, channels=[], samplers=[])

        def chan(bone, path_, val, kind):
            a["samplers"].append(dict(input=ti, output=g.acc(f32(val), kind), interpolation="LINEAR"))
            a["channels"].append(dict(sampler=len(a["samplers"]) - 1, target=dict(node=first + P.ORDER.index(bone), path=path_)))
        for b in P.KEYED:
            if b == "StaffTip":
                continue
            chan(b, "rotation", xyzw(qmul(P.quat(R[b]), c["q"][b])), "VEC4")
        for b in ("Hips", "Staff"):
            chan(b, "translation", T[b] + c["s"][b] @ R[b].T, "VEC3")
        j["animations"].append(a)
    g.save(path)
    return rep


# ---------------------------------------------------------------- flat colours

def plain_texture(parts):
    """A small table of colours, one cell for each material, lighter towards the top of the figure."""
    from PIL import Image
    n = 8
    names = sorted({p.mat for p in parts})
    im = np.zeros((256, 256, 3), np.uint8)
    cell = 256 // n
    for i, m in enumerate(names):
        c = np.array([int(COL[m][k:k + 2], 16) for k in (0, 2, 4)], float)
        r, q = divmod(i, n)
        g = np.linspace(1.08, 0.74, cell)[:, None, None]
        im[r * cell:(r + 1) * cell, q * cell:(q + 1) * cell] = np.clip(c * g, 0, 255)
    b = io.BytesIO()
    Image.fromarray(im).save(b, "JPEG", quality=95, subsampling=0)

    def uv(p):
        r, q = divmod(names.index(p.mat), n)
        z = np.clip(p.P[:, 2] / 2.3, 0, 1)
        return np.stack([np.full(len(z), (q + 0.5) / n), (r + 0.12 + 0.76 * (1 - z)) / n], 1)
    return dict(base=(b.getvalue(), "image/jpeg")), uv


# ---------------------------------------------------------------- reading it back

def read(path=OUT):
    d = open(path, "rb").read()
    n = struct.unpack("<I", d[12:16])[0]
    j = json.loads(d[20:20 + n])
    return j, d[20 + n + 8:]


def array(j, b, i):
    a = j["accessors"][i]
    v = j["bufferViews"][a["bufferView"]]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a["componentType"]]
    k = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4, MAT4=16)[a["type"]]
    return np.frombuffer(b, dt, a["count"] * k, v["byteOffset"]).reshape(a["count"], k)


def check(path=OUT):
    from PIL import Image
    j, b = read(path)
    print("size", round(os.path.getsize(path) / 1e6, 2), "MB")
    bad = [i for i in range(len(j["accessors"])) if array(j, b, i).dtype == np.float32 and not np.isfinite(array(j, b, i)).all()]
    print("not finite:", bad)
    tot = 0
    for n in j["nodes"]:
        if "mesh" in n:
            pr = j["meshes"][n["mesh"]]["primitives"]
            t = sum(j["accessors"][p["indices"]]["count"] // 3 for p in pr)
            tot += t
            for p in pr:
                w = array(j, b, p["attributes"]["WEIGHTS_0"]).astype(int)
                x = array(j, b, p["attributes"]["POSITION"])
                nn = np.linalg.norm(array(j, b, p["attributes"]["NORMAL"]), axis=1)
                u = array(j, b, p["attributes"]["TEXCOORD_0"])
                print(f"  {n['name']:13s} {t:6d} triangles {len(x):6d} vertices  weights add up {bool((w.sum(1) == 255).all())}  normals {nn.min():.3f}-{nn.max():.3f}  uv {u.min():.3f}-{u.max():.3f}  box {x.min(0).round(3)} {x.max(0).round(3)}  {j['materials'][p['material']]['name']}")
    print("triangles", tot, " bones", len(j["skins"][0]["joints"]))
    for a in j["animations"]:
        T = max(j["accessors"][s["input"]]["max"][0] for s in a["samplers"])
        nm = {j["nodes"][c["target"]["node"]]["name"] for c in a["channels"]}
        print(f"  {a['name']:9s} {T:.3f} s  {len(a['channels'])} channels", "  WRONG BONES" if any(x.startswith(("Root", "Cloak", "Skirt", "Scarf", "Hat_")) for x in nm) else "")
    for im in j.get("images", []):
        v = j["bufferViews"][im["bufferView"]]
        q = Image.open(io.BytesIO(b[v["byteOffset"]:v["byteOffset"] + v["byteLength"]]))
        print("  image", im["name"], q.size, q.format, round(v["byteLength"] / 1e6, 2), "MB")
    tr = {}
    par = {c: i for i, n in enumerate(j["nodes"]) for c in n.get("children", [])}

    def world(i):
        n = j["nodes"][i]
        q = n.get("rotation", [0, 0, 0, 1])
        A = np.eye(4)
        A[:3, :3], A[:3, 3] = P.mat([q[3], *q[:3]]), n.get("translation", [0, 0, 0])
        return world(par[i]) @ A if i in par else A
    for i, n in enumerate(j["nodes"]):
        if n["name"] in ("StaffTip", "HandR", "Staff"):
            print("  rest place of", n["name"], world(i)[:3, 3].round(4))


if __name__ == "__main__":
    a = sys.argv[1] if len(sys.argv) > 1 else ""
    if a != "check":
        parts, _ = G.stored()
        clips = pickle.load(open(os.path.join(WORK, "clips.pkl"), "rb"))
        if a == "plain":
            tex, uv = plain_texture(parts)
        else:
            import mage_paint
            tex, uv = mage_paint.finished(parts)
        print(write(parts, clips, uv, tex))
    check()
