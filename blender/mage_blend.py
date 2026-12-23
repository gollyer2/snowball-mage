"""Builds the finished mage in the scene "mage" of Blender: meshes with weights and painted textures, armature,
one action per clip; and stores the scene as mage.blend.

    in the worker:   mage_blend.pack(parts)            writes work/final.pkl
    in Blender:      import mage_blend; mage_blend.build(); mage_blend.save()
"""
import sys, os, pickle
import numpy as np
sys.path.insert(0, r"D:\snowball-mage\blender")
from mage_lib import WORK

FINAL = os.path.join(WORK, "final.pkl")
HERE = r"D:\snowball-mage\blender"


def pack(parts, tex):
    """What Blender needs, as plain arrays, and the three textures as files next to the .blend."""
    import mage_glb as B
    out = {}
    for name in B.OBJECTS:
        ps = [p for p in parts if p.obj == name]
        X, N, U, J, W, F = B.merged(ps, lambda p: p.st)
        out[name] = dict(P=X, N=N, UV=U, J=np.asarray(J), W=np.asarray(W), T=F)
    pickle.dump(out, open(FINAL, "wb"))
    for k, v in tex.items():
        with open(os.path.join(HERE, f"mage_tex_{k}.jpg"), "wb") as f:
            f.write(v[0])
    return {k: len(v["T"]) for k, v in out.items()}


def material():
    import bpy
    m = bpy.data.materials.get("mage") or bpy.data.materials.new("mage")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    new = lambda t, x, y: (lambda n: (setattr(n, "location", (x, y)), n)[1])(nt.nodes.new(t))
    im = {}
    for k, cs in (("base", "sRGB"), ("normal", "Non-Color"), ("orm", "Non-Color")):
        p = os.path.join(HERE, f"mage_tex_{k}.jpg")
        i = bpy.data.images.get(f"mage_tex_{k}")
        if i is None:
            i = bpy.data.images.load(p)
            i.name = f"mage_tex_{k}"
        else:
            i.filepath = p
            i.reload()
        i.colorspace_settings.name = cs
        im[k] = new("ShaderNodeTexImage", -800, {"base": 300, "normal": -400, "orm": -50}[k])
        im[k].image = i
    b, o = new("ShaderNodeBsdfPrincipled", 100, 100), new("ShaderNodeOutputMaterial", 420, 100)
    se, nm = new("ShaderNodeSeparateColor", -450, -50), new("ShaderNodeNormalMap", -450, -400)
    mx = new("ShaderNodeMix", -200, 300)
    mx.data_type, mx.blend_type = "RGBA", "MULTIPLY"
    mx.inputs["Factor"].default_value = 0.6
    L = nt.links.new
    L(im["orm"].outputs["Color"], se.inputs[0])
    A, B_ = [s for s in mx.inputs if s.type == "RGBA"][:2]
    L(im["base"].outputs["Color"], A)
    L(se.outputs[0], B_)
    L([s for s in mx.outputs if s.type == "RGBA"][0], b.inputs["Base Color"])
    L(se.outputs[1], b.inputs["Roughness"])
    L(se.outputs[2], b.inputs["Metallic"])
    L(im["normal"].outputs["Color"], nm.inputs["Color"])
    L(nm.outputs[0], b.inputs["Normal"])
    L(b.outputs[0], o.inputs[0])
    m.use_backface_culling = True
    c = bpy.data.materials.get("crystal") or bpy.data.materials.new("crystal")
    c.use_nodes = True
    p = next(x for x in c.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (0.42, 0.80, 1.0, 1)
    p.inputs["Roughness"].default_value = 0.12
    p.inputs["Emission Color"].default_value = (0.30, 0.68, 0.95, 1)
    p.inputs["Emission Strength"].default_value = 1.0
    return m, c


def mesh(name, d, mat):
    import bpy, mage_view
    me = bpy.data.meshes.new(name)
    P, T = d["P"], d["T"]
    me.vertices.add(len(P))
    me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    me.loops.add(T.size)
    me.loops.foreach_set("vertex_index", T.astype(np.int32).ravel())
    me.polygons.add(len(T))
    me.polygons.foreach_set("loop_start", np.arange(0, T.size, 3, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", np.ones(len(T), bool))
    me.update(calc_edges=True)
    uv = me.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", d["UV"][T.ravel()].astype(np.float32).ravel())
    me.normals_split_custom_set_from_vertices(d["N"].astype(np.float32))
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    mage_view.scene().collection.objects.link(ob)
    return ob


def build():
    import bpy, mage_view, mage_rig, mage_pose
    final = pickle.load(open(FINAL, "rb"))
    mage_view.drop("Mage")
    for me in [m for m in bpy.data.meshes if m.name.startswith("Mage_") and m.users == 0]:
        bpy.data.meshes.remove(me)
    mat, cry = material()
    arm, err = mage_rig.armature()
    tris = {}
    for name, d in final.items():
        ob = mesh(name, d, cry if name == "Mage_Crystal" else mat)
        for i, n in enumerate(mage_pose.ORDER):
            vi, k = np.nonzero((d["J"] == i) & (d["W"] > 0))
            if len(vi):
                g = ob.vertex_groups.new(name=n)
                w = d["W"][vi, k]
                for b in np.unique(w):
                    g.add(vi[w == b].tolist(), float(b) / 255.0, "REPLACE")
        ob.parent = arm
        md = ob.modifiers.new("Armature", "ARMATURE")
        md.object = arm
        tris[name] = len(d["T"])
    n = mage_rig.actions(arm, pickle.load(open(os.path.join(WORK, "clips.pkl"), "rb")))
    sc = mage_view.scene()
    sc.render.fps = 30
    return dict(bones=len(arm.data.bones), rest_error=err, clips=n, triangles=tris)


def save():
    import bpy, mage_view
    sc = mage_view.scene()
    p = os.path.join(HERE, "mage.blend")
    bpy.data.libraries.write(p, {sc}, fake_user=True, compress=True)
    return os.path.getsize(p)
