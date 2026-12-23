"""Puts the clips of mage_anim.py and mage_anim2.py into public/models/mage.glb; figure and textures stay as they are.

    python mage_more.py
"""
import sys, os
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import numpy as np
sys.path.insert(0, r"D:\snowball-mage\blender")
import mage_glb as B
import mage_pose as P


def sole(j, b):
    """The left sole out of the finished figure, so that feet stand on the snow and not in it."""
    n = next(q for q in j["nodes"] if q["name"] == "Mage_Body")
    a = j["meshes"][n["mesh"]]["primitives"][0]["attributes"]
    X, J, W = (B.array(j, b, a[k]).astype(float) for k in ("POSITION", "JOINTS_0", "WEIGHTS_0"))
    X = X @ B.C                                                     # back to Blender axes
    w = {k: ((J == P.ORDER.index(k)) * W).sum(1) / 255 for k in ("FootL", "ToeL")}
    on = (w["FootL"] + w["ToeL"] > 0.9) & (X[:, 2] < 0.05)
    P.SOLE_P, P.SOLE_T = X[on], w["ToeL"][on]
    return int(on.sum())


def write(path=B.OUT):
    j, b = B.read(path)
    print("sole", sole(j, b))
    import mage_anim as A, mage_anim2 as A2
    A.CLIPS.update(A2.MORE)
    g = B.Glb()
    n = g.j
    # everything that is not movement, copied over
    views, accs = {}, {}

    def view(i):
        if i not in views:
            v = j["bufferViews"][i]
            views[i] = g.view(b[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]], v.get("target"))
        return views[i]

    def acc(i):
        if i not in accs:
            a = dict(j["accessors"][i])
            a["bufferView"] = view(a["bufferView"])
            n["accessors"].append(a)
            accs[i] = len(n["accessors"]) - 1
        return accs[i]
    for k in ("samplers", "textures", "materials", "nodes", "scenes"):
        n[k] = j[k]
    n["scene"] = j.get("scene", 0)
    n["images"] = [{**i, "bufferView": view(i["bufferView"])} for i in j["images"]]
    n["skins"] = [{**s, "inverseBindMatrices": acc(s["inverseBindMatrices"])} for s in j["skins"]]
    n["meshes"] = [{**m, "primitives": [{**p, "indices": acc(p["indices"]), "attributes": {k: acc(v) for k, v in p["attributes"].items()}} for p in m["primitives"]]} for m in j["meshes"]]
    first = 1
    R, T = B.rest_local()
    for name, (L, loop, f) in A.CLIPS.items():
        ts, Q, S, use, X = A.bake(name)
        ti = g.acc(B.f32(ts), "SCALAR", span=True)
        a = dict(name=name, channels=[], samplers=[])

        def chan(bone, what, val, kind):
            a["samplers"].append(dict(input=ti, output=g.acc(B.f32(val), kind), interpolation="LINEAR"))
            a["channels"].append(dict(sampler=len(a["samplers"]) - 1, target=dict(node=first + P.ORDER.index(bone), path=what)))
        for q in P.KEYED:
            if q != "StaffTip":
                chan(q, "rotation", B.xyzw(B.qmul(P.quat(R[q]), Q[q])), "VEC4")
        for q in ("Hips", "Staff"):
            chan(q, "translation", T[q] + S[q] @ R[q].T, "VEC3")
        n["animations"].append(a)
        step = {k: np.degrees(2 * np.arccos(np.clip(np.abs((v[1:] * v[:-1]).sum(1)), 0, 1))).max() for k, v in Q.items()}
        over = {k: round(v, 2) for k, v in use.items() if v > (0.99 if k.startswith("leg") else 1.02)}
        print(f"{name:9s} {ts[-1]:.3f} s  out of reach {over}  fastest {[(k, round(v)) for k, v in sorted(step.items(), key=lambda a: -a[1])[:3]]}")
    g.save(path)
    print("size", os.path.getsize(path))


if __name__ == "__main__":
    write()
