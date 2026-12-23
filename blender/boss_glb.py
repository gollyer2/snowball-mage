"""Assembles the game file from what the build scripts dump (mesh, skeleton, clips) and the painted pictures.
Runs outside Blender: python boss_glb.py cinder | boss

Axes: Blender (x, y, z) -> glTF (x, z, -y). Bones keep their own +Y from head to tail, as Blender's exporter does."""
import boss_cpu  # noqa: F401  (before numpy)
import os
import json
import os
import struct
import sys

import numpy as np

HERE = r"D:\snowball-mage\blender"
WORK = HERE + r"\boss_work"
C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)


def q_mul(a, b):
    aw, ax, ay, az = np.moveaxis(a, -1, 0)
    bw, bx, by, bz = np.moveaxis(b, -1, 0)
    return np.stack([aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw], -1)


def q_from(m):
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1) * 2
        q = [s / 4, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s]
    else:
        i = int(np.argmax(np.diag(m)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s = np.sqrt(m[i, i] - m[j, j] - m[k, k] + 1) * 2
        q = [0, 0, 0, 0]
        q[0] = (m[k, j] - m[j, k]) / s
        q[1 + i] = s / 4
        q[1 + j] = (m[j, i] + m[i, j]) / s
        q[1 + k] = (m[k, i] + m[i, k]) / s
    q = np.array(q)
    return q / np.linalg.norm(q)


class Out:
    def __init__(self):
        self.j = {"asset": {"version": "2.0", "generator": "snowball-mage blender/boss_glb.py"}, "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "accessors": [], "bufferViews": [], "buffers": [{}]}
        self.b = bytearray()

    def view(self, data, target=None):
        while len(self.b) % 4:
            self.b.append(0)
        v = {"buffer": 0, "byteOffset": len(self.b), "byteLength": len(data)}
        if target:
            v["target"] = target
        self.b += data
        self.j["bufferViews"].append(v)
        return len(self.j["bufferViews"]) - 1

    def acc(self, a, kind, target=None, norm=False, bounds=False):
        a = np.ascontiguousarray(a)
        ct = {np.dtype(np.float32): 5126, np.dtype(np.uint16): 5123, np.dtype(np.uint32): 5125, np.dtype(np.uint8): 5121}[a.dtype]
        x = {"bufferView": self.view(a.tobytes(), target), "componentType": ct, "count": len(a), "type": kind}
        if norm:
            x["normalized"] = True
        if bounds:
            r = a.reshape(len(a), -1)
            x["min"], x["max"] = [float(v) for v in r.min(0)], [float(v) for v in r.max(0)]
        self.j["accessors"].append(x)
        return len(self.j["accessors"]) - 1

    def node(self, **k):
        self.j["nodes"].append(k)
        return len(self.j["nodes"]) - 1

    def prim(self, pos, nrm, uv, joint, tri, mat):
        """Corner data (3 per triangle) to an indexed primitive."""
        key = np.concatenate([np.round(pos, 5), np.round(nrm, 3), np.round(uv, 6), joint[:, None]], 1)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        inv = inv.ravel()
        order = np.argsort(first)          # keep the order in which corners first appear: kind to the vertex cache
        rank = np.empty_like(order)
        rank[order] = np.arange(len(order))
        first, inv = first[order], rank[inv]
        P, N, U, J = pos[first] @ C.T, nrm[first] @ C.T, uv[first], joint[first]
        N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        U = np.stack([U[:, 0], 1 - U[:, 1]], 1)
        at = {"POSITION": self.acc(P.astype(np.float32), "VEC3", 34962, bounds=True), "NORMAL": self.acc(N.astype(np.float32), "VEC3", 34962), "TEXCOORD_0": self.acc(U.astype(np.float32), "VEC2", 34962)}
        if J.min() >= 0:
            j4 = np.zeros((len(J), 4), np.uint8)
            j4[:, 0] = J
            w4 = np.zeros((len(J), 4), np.uint8)
            w4[:, 0] = 255
            at["JOINTS_0"] = self.acc(j4, "VEC4", 34962)
            at["WEIGHTS_0"] = self.acc(w4, "VEC4", 34962, norm=True)
        idx = inv.astype(np.uint16 if len(first) < 65535 else np.uint32)
        return {"attributes": at, "indices": self.acc(idx, "SCALAR", 34963), "material": mat, "mode": 4}

    def save(self, path):
        while len(self.b) % 4:
            self.b.append(0)
        self.j["buffers"][0]["byteLength"] = len(self.b)
        js = json.dumps(self.j, separators=(",", ":")).encode()
        js += b" " * (-len(js) % 4)
        tmp = path + ".tmp"
        with open(tmp, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(self.b)))
            f.write(struct.pack("<I4s", len(js), b"JSON") + js)
            f.write(struct.pack("<I4s", len(self.b), b"BIN\0") + bytes(self.b))
        # the game's server may still be reading the old one: move that aside, it can finish with it
        old = path + ".old"
        for f in (old,):
            try:
                os.remove(f)
            except OSError:
                pass
        try:
            os.replace(tmp, path)
        except PermissionError:
            os.rename(path, old)
            os.rename(tmp, path)
            try:
                os.remove(old)
            except OSError:
                pass
        return os.path.getsize(path)


def build(pre, path, arm_name, textures=None, plain=None):
    d = np.load(f"{WORK}\\{pre}_dump.npz", allow_pickle=False)
    meta = json.loads(str(d["meta"]))
    o = Out()
    j = o.j
    bones = meta["bones"]                     # [[name, parent index]]
    rest = d["rest"]                          # (n, 4, 4) armature space
    # materials
    mats, images = [], []
    if textures:
        j["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}]
        j["images"], j["textures"] = [], []

        def tex(k):
            data = open(textures[k], "rb").read()
            j["images"].append({"name": f"{pre}_{k}", "mimeType": "image/jpeg", "bufferView": o.view(data)})
            j["textures"].append({"sampler": 0, "source": len(j["images"]) - 1, "name": f"{pre}_{k}"})
            return len(j["textures"]) - 1

        t = {k: tex(k) for k in ("base", "normal", "orm", "emissive")}
        mats.append({"name": pre, "pbrMetallicRoughness": {"baseColorTexture": {"index": t["base"]}, "metallicRoughnessTexture": {"index": t["orm"]}, "metallicFactor": 1, "roughnessFactor": 1}, "normalTexture": {"index": t["normal"]}, "occlusionTexture": {"index": t["orm"]}, "emissiveTexture": {"index": t["emissive"]}, "emissiveFactor": [1, 1, 1], "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 2.5}}})
    fire = {"name": "fire", "pbrMetallicRoughness": {"baseColorFactor": [0.02, 0.005, 0.0, 1], "metallicFactor": 0, "roughnessFactor": 1}, "emissiveFactor": [1, 0.36, 0.07], "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": 4}}}
    j["extensionsUsed"] = ["KHR_materials_emissive_strength"]
    plain_index = {}
    if not textures:
        for k, (c, met, ro, em) in plain.items():
            plain_index[k] = len(mats)
            m = {"name": f"{pre}_{k}", "pbrMetallicRoughness": {"baseColorFactor": [*c, 1], "metallicFactor": met, "roughnessFactor": ro}}
            if em:
                m["emissiveFactor"] = c
            mats.append(m)
    fire_i = len(mats)
    mats.append(fire)
    j["materials"] = mats
    # skeleton
    root = o.node(name=arm_name, children=[])
    j["scenes"][0]["nodes"].append(root)
    bn = []
    loc_rest = []
    for i, (name, p) in enumerate(bones):
        M = rest[i]
        L = np.linalg.inv(rest[p]) @ M if p >= 0 else np.block([[C @ M[:3, :3], (C @ M[:3, 3])[:, None]], [np.zeros((1, 3)), np.ones((1, 1))]])
        q = q_from(L[:3, :3])
        loc_rest.append((L[:3, 3], q))
        n = o.node(name=name, translation=[float(x) for x in L[:3, 3]], rotation=[float(q[1]), float(q[2]), float(q[3]), float(q[0])])
        bn.append(n)
        up = bn[p] if p >= 0 else root
        j["nodes"][up].setdefault("children", []).append(n)
    ibm = np.stack([np.linalg.inv(np.block([[C @ m[:3, :3], (C @ m[:3, 3])[:, None]], [np.zeros((1, 3)), np.ones((1, 1))]])) for m in rest])
    j["skins"] = [{"name": arm_name, "inverseBindMatrices": o.acc(np.swapaxes(ibm, 1, 2).reshape(-1, 16).astype(np.float32), "MAT4"), "joints": bn, "skeleton": bn[0]}]
    # meshes
    for m in meta["meshes"]:
        k = m["name"]
        pos, nrm, uv, jo, mid = (d[f"{k}_{x}"] for x in ("pos", "nrm", "uv", "joint", "mid"))
        prims = []
        if m["material"] == "fire":
            groups = [(np.ones(len(mid), bool), fire_i)]
        elif textures:
            groups = [(np.ones(len(mid), bool), 0)]
        else:
            groups = [(mid == v, plain_index[int(v)]) for v in np.unique(mid)]
        for s, mi in groups:
            c = np.repeat(s, 3)
            prims.append(o.prim(pos[c], nrm[c], uv[c], jo[c], None, mi))
        j["meshes"].append({"name": k, "primitives": prims})
        if m.get("bone") is None:
            n = o.node(name=k, mesh=len(j["meshes"]) - 1, skin=0)
            j["nodes"][root]["children"].append(n)
        else:
            # a loose piece hung on one bone, its origin at its own centre
            i = [b[0] for b in bones].index(m["bone"])
            Rw, t = rest[i][:3, :3], rest[i][:3, 3]
            # its own axes stay the world's axes (glTF), so turn it back by the bone
            L = np.linalg.inv(C @ Rw)
            q = q_from(L)
            o_ = Rw.T @ (np.array(m["origin"]) - t)
            n = o.node(name=k, mesh=len(j["meshes"]) - 1, translation=[float(x) for x in o_], rotation=[float(q[1]), float(q[2]), float(q[3]), float(q[0])])
            j["nodes"][bn[i]].setdefault("children", []).append(n)
    # clips
    j["animations"] = []
    for c in meta["clips"]:
        name = c["name"]
        F = c["frames"] + 1
        times = o.acc((np.arange(F) / 30).astype(np.float32), "SCALAR", bounds=True)
        ends = None
        a = {"name": name, "samplers": [], "channels": []}

        def put(node, path, v, kind):
            nonlocal ends
            v = v.astype(np.float32)
            if np.abs(v - v[0]).max() < 1e-5:
                if ends is None:
                    ends = o.acc(np.array([0, (F - 1) / 30], np.float32), "SCALAR", bounds=True)
                inp, v = ends, v[[0, -1]]
            else:
                inp = times
            a["samplers"].append({"input": inp, "output": o.acc(v, kind), "interpolation": "LINEAR"})
            a["channels"].append({"sampler": len(a["samplers"]) - 1, "target": {"node": node, "path": path}})

        Q, T, S = d[f"q_{name}"], d[f"t_{name}"], d[f"s_{name}"]     # (F, bones, 4 | 3 | 3) in the bone's own axes
        for i, (bname, p) in enumerate(bones):
            if bname == "Root":
                continue
            t0, q0 = loc_rest[i]
            q = q_mul(np.broadcast_to(q0, (F, 4)), Q[:, i])
            for f in range(1, F):
                if q[f] @ q[f - 1] < 0:
                    q[f] = -q[f]
            put(bn[i], "rotation", q[:, [1, 2, 3, 0]], "VEC4")
            w, x, y, z = q0
            R0 = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
            if meta["moves"][i]:
                put(bn[i], "translation", t0 + T[:, i] @ R0.T, "VEC3")
            if meta["scales"][i]:
                put(bn[i], "scale", S[:, i], "VEC3")
        j["animations"].append(a)
    return o.save(path)


if __name__ == "__main__":
    pre = sys.argv[1]
    path = {"cinder": r"D:\snowball-mage\public\models\cinderling.glb", "boss": r"D:\snowball-mage\public\models\boss.glb"}[pre]
    arm = {"cinder": "Cinderling", "boss": "Boss"}[pre]
    tx = {k: f"{WORK}\\{pre}_{k}.jpg" for k in ("base", "normal", "orm", "emissive")}
    if len(sys.argv) > 2 and sys.argv[2] == "plain" or not all(os.path.exists(p) for p in tx.values()):
        def lin(h):
            c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
            return [round(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4, 5) for x in c]
        pl = {0: ("#4a4753", 0.45, 0.55, 0), 1: ("#c9973f", 0.9, 0.38, 0), 2: ("#2a2026", 0.2, 0.8, 0), 3: ("#e8dcc0", 0, 0.35, 0), 4: ("#17141a", 0, 0.95, 0), 5: ("#ff7a2a", 0, 1, 1), 6: ("#4d5f92", 0.7, 0.35, 0), 7: ("#f4f6ff", 0, 0.8, 0), 8: ("#b9b3ae", 0, 0.95, 0), 9: ("#7a4128", 0.2, 0.85, 0), 10: ("#2f4a43", 0.0, 0.40, 0)}
        print(build(pre, path, arm, plain={k: (lin(v[0]), *v[1:]) for k, v in pl.items()}))
    else:
        print(build(pre, path, arm, textures=tx))
