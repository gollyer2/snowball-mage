# Parse an exported GLB and check what the game relies on. python kit_check.py kit.glb [--table]
import json
import struct
import sys

import numpy as np

path = sys.argv[1]
raw = open(path, "rb").read()
jl = struct.unpack("<I", raw[12:16])[0]
doc = json.loads(raw[20:20 + jl])
bin0 = 20 + jl + 8
DT = {5126: np.float32, 5121: np.uint8, 5123: np.uint16, 5125: np.uint32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read(i):
    a = doc["accessors"][i]
    v = doc["bufferViews"][a["bufferView"]]
    n = a["count"] * NC[a["type"]]
    return np.frombuffer(raw, DT[a["componentType"]], n, bin0 + v["byteOffset"] + a.get("byteOffset", 0)).reshape(a["count"], -1)


unit = "trees" not in path
bad = 0
total = 0
for node in doc["nodes"]:
    m = doc["meshes"][node["mesh"]]
    p = m["primitives"][0]
    V, N, C, T = read(p["attributes"]["POSITION"]), read(p["attributes"]["NORMAL"]), read(p["attributes"]["COLOR_0"]) / 255.0, read(p["indices"]).reshape(-1, 3)
    lo, hi = V.min(0), V.max(0)
    fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    ar = np.linalg.norm(fn, axis=1)
    agree = (fn * (N[T].sum(1))).sum(1)
    flips = int((agree < 0).sum())
    vol = (V[T[:, 0]] * np.cross(V[T[:, 1]], V[T[:, 2]])).sum() / 6
    # closed: every edge used twice, once in each direction (after welding)
    _, w = np.unique(np.round(V, 5), axis=0, return_inverse=True)
    w = w.reshape(-1)
    e = np.concatenate([w[T[:, [0, 1]]], w[T[:, [1, 2]]], w[T[:, [2, 0]]]])
    key = e[:, 0].astype(np.int64) * (len(V) + 1) + e[:, 1]
    rev = e[:, 1].astype(np.int64) * (len(V) + 1) + e[:, 0]
    u, c = np.unique(key, return_counts=True)
    ur, cr = np.unique(rev, return_counts=True)
    openedges = int(len(np.setxor1d(u, ur)))
    notes = []
    lim = 0.5605 if m["name"].startswith(("cap", "hay")) else 0.5005
    if unit and (np.abs(V).max() > lim):
        notes.append("OUT %.3f" % np.abs(V).max())
    if not np.isfinite(V).all() or not np.isfinite(N).all():
        notes.append("NAN")
    if abs(np.linalg.norm(N, axis=1) - 1).max() > 0.02:
        notes.append("NORMAL")
    if flips:
        notes.append("flip %d" % flips)
    if (ar < 1e-9).any():
        notes.append("zero area %d" % (ar < 1e-9).sum())
    if vol <= 0:
        notes.append("INSIDE OUT")
    if openedges:
        notes.append("open edges %d" % openedges)
    total += len(T)
    bad += bool(notes)
    parts = sorted(set(np.round(C[:, 2], 1)))
    print("%-12s %5d tris %5d verts  x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f  R %.2f-%.2f G %.2f-%.2f B %s A %.2f-%.2f  %s" % (
        m["name"], len(T), len(V), lo[0], hi[0], lo[1], hi[1], lo[2], hi[2], C[:, 0].min(), C[:, 0].max(), C[:, 1].min(), C[:, 1].max(),
        ",".join("%g" % q for q in parts), C[:, 3].min(), C[:, 3].max(), "; ".join(notes)))
print("%d meshes, %d triangles, %.1f KB, %d with notes" % (len(doc["nodes"]), total, len(raw) / 1024, bad))
