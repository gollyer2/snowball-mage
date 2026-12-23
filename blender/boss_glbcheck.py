"""Reads a GLB and prints what is in it: python boss_glbcheck.py file.glb"""
import boss_cpu  # noqa: F401  (before numpy)
import os
import io
import json
import struct
import sys

import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load(path):
    d = open(path, "rb").read()
    assert d[:4] == b"glTF"
    n = struct.unpack("<I", d[12:16])[0]
    j = json.loads(d[20:20 + n])
    b = d[20 + n + 8:]
    return j, b, len(d)


def acc(j, b, i):
    a = j["accessors"][i]
    v = j["bufferViews"][a["bufferView"]]
    o = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    t, c = CT[a["componentType"]], NC[a["type"]]
    st = v.get("byteStride")
    if st and st != np.dtype(t).itemsize * c:
        r = np.stack([np.frombuffer(b, t, c, o + k * st) for k in range(a["count"])])
    else:
        r = np.frombuffer(b, t, a["count"] * c, o).reshape(a["count"], c)
    return r


def world(j):
    N = j["nodes"]
    par = {c: i for i, n in enumerate(N) for c in n.get("children", [])}

    def local(n):
        if "matrix" in n:
            return np.array(n["matrix"], float).reshape(4, 4).T
        t, q, s = n.get("translation", [0, 0, 0]), n.get("rotation", [0, 0, 0, 1]), n.get("scale", [1, 1, 1])
        x, y, z, w = q
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        m = np.eye(4)
        m[:3, :3] = R * np.array(s)
        m[:3, 3] = t
        return m

    W = {}

    def get(i):
        if i not in W:
            W[i] = (get(par[i]) if i in par else np.eye(4)) @ local(N[i])
        return W[i]

    for i in range(len(N)):
        get(i)
    return W, par


def main(path, brief=False):
    j, b, size = load(path)
    print(f"{path}: {size / 1e6:.2f} MB  generator: {j['asset'].get('generator')}  extensions: {j.get('extensionsUsed')}")
    W, par = world(j)
    N = j["nodes"]
    total = 0
    for i, n in enumerate(N):
        if "mesh" in n:
            m = j["meshes"][n["mesh"]]
            t = 0
            info = []
            for p in m["primitives"]:
                idx = acc(j, b, p["indices"])
                t += len(idx) // 3
                at = p["attributes"]
                pos = acc(j, b, at["POSITION"])
                bad = sum(int((~np.isfinite(acc(j, b, a))).sum()) for k, a in at.items() if k in ("POSITION", "NORMAL", "TEXCOORD_0"))
                s = f"verts {len(pos)} attrs {'+'.join(at)} mat {j['materials'][p['material']]['name'] if 'material' in p else None} nan {bad}"
                if "WEIGHTS_0" in at:
                    w = acc(j, b, at["WEIGHTS_0"]).astype(float)
                    s += f" weights/vertex max {int((w > 0).sum(1).max())} sum {w.sum(1).min():.3f}..{w.sum(1).max():.3f} sets {sum(k.startswith('WEIGHTS') for k in at)}"
                if "TEXCOORD_0" in at:
                    uv = acc(j, b, at["TEXCOORD_0"])
                    s += f" uv {uv.min(0).round(3).tolist()}..{uv.max(0).round(3).tolist()}"
                info.append(s)
            total += t
            up = N[par[i]]["name"] if i in par else None
            print(f"  mesh node {n['name']} (parent {up}, skin {n.get('skin')}) tris {t} at {W[i][:3, 3].round(3).tolist()} | " + " | ".join(info))
    print("  triangles in total:", total)
    for s in j.get("skins", []):
        print(f"  skin {s.get('name')}: {len(s['joints'])} joints:", ", ".join(f"{N[k]['name']}<{N[par[k]]['name'] if k in par else '-'}" for k in s["joints"]))
    if not brief:
        for s in j.get("skins", []):
            for k in s["joints"]:
                print(f"    {N[k]['name']:12s} world {W[k][:3, 3].round(3).tolist()}")
    for a in j.get("animations", []):
        t0 = min(j["accessors"][s["input"]]["min"][0] for s in a["samplers"])
        t1 = max(j["accessors"][s["input"]]["max"][0] for s in a["samplers"])
        ip = {s.get("interpolation", "LINEAR") for s in a["samplers"]}
        nan = sum(int((~np.isfinite(acc(j, b, s["output"]))).sum()) for s in a["samplers"])
        print(f"  clip {a['name']:10s} {t0:.3f}..{t1:.3f} s  channels {len(a['channels'])}  {ip} nan {nan}")
    for im in j.get("images", []):
        v = j["bufferViews"][im["bufferView"]]
        d = b[v.get("byteOffset", 0): v.get("byteOffset", 0) + v["byteLength"]]
        try:
            from PIL import Image
            sz = Image.open(io.BytesIO(d)).size
        except Exception as e:
            sz = e
        print(f"  image {im.get('name')} {im.get('mimeType')} {sz} {len(d) / 1e3:.0f} kB")
    for m in j.get("materials", []):
        print("  material", json.dumps(m)[:400])


if __name__ == "__main__":
    main(sys.argv[1], len(sys.argv) > 2)
