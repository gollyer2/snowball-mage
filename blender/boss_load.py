"""Puts a creature made by boss_make.py into its Blender scene: meshes, skeleton, clips, materials; films it.
In Blender:  import boss_load; S = boss_load.load("boss"); boss_load.film(S, "Walk")"""
import importlib
import json
import os
import sys

import bpy
import numpy as np

HERE = r"D:\snowball-mage\blender"
WORK = HERE + r"\boss_work"
SHOTS = r"D:\snowball-mage\shots\boss"
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import boss_lib

importlib.reload(boss_lib)
from boss_lib import *  # noqa

ARM = {"boss": "Boss", "cinder": "Cinderling"}


def blend_mesh(name, V, F, U, M, N, pre):
    old = bpy.data.meshes.get(name)
    me = bpy.data.meshes.new(name + "_new" if old else name)
    me.vertices.add(len(V))
    me.vertices.foreach_set("co", V.astype(np.float32).ravel())
    me.loops.add(F.size)
    me.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
    me.polygons.add(len(F))
    me.polygons.foreach_set("loop_start", np.arange(0, F.size, 3, dtype=np.int32))
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", U.astype(np.float32).ravel())
    me.attributes.new("mid", "INT", "FACE").data.foreach_set("value", M.astype(np.int32))
    me.update(calc_edges=True)
    me.shade_smooth()
    me.normals_split_custom_set(N.reshape(-1, 3).astype(np.float32))
    if old:
        old.user_remap(me)
        bpy.data.meshes.remove(old)
        me.name = name
    return me


def fire_material(name="fire"):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*hexc("#ff7a2a"), 1)
    b.inputs["Emission Color"].default_value = (*hexc("#ff8a32"), 1)
    b.inputs["Emission Strength"].default_value = 3.0
    return m


def painted(pre):
    """The creature's one material from the four pictures."""
    m = bpy.data.materials.get(pre) or bpy.data.materials.new(pre)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])

    def img(k, raw):
        p = f"{WORK}\\{pre}_{k}.jpg"
        n = f"{pre}_{k}"
        i = bpy.data.images.get(n)
        if i is None:
            i = bpy.data.images.load(p)
            i.name = n
        else:
            i.filepath = p
            i.reload()
        i.colorspace_settings.name = "Non-Color" if raw else "sRGB"
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = i
        return t

    base, orm, nrm, em = img("base", False), img("orm", True), img("normal", True), img("emissive", False)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(orm.outputs[0], sep.inputs[0])
    # occlusion only dims the sky light in the game; here a little of it goes into the paint
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.45
    nt.links.new(base.outputs[0], mix.inputs["A"])
    nt.links.new(sep.outputs[0], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    nt.links.new(sep.outputs[1], b.inputs["Roughness"])
    nt.links.new(sep.outputs[2], b.inputs["Metallic"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(nrm.outputs[0], nm.inputs["Color"])
    nt.links.new(nm.outputs[0], b.inputs["Normal"])
    nt.links.new(em.outputs[0], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 2.5
    return m


def skin(sc, me, name, who, arm):
    ob = bpy.data.objects.get(name)
    if ob:
        bpy.data.objects.remove(ob, do_unlink=True)
    ob = bpy.data.objects.new(name, me)
    sc.collection.objects.link(ob)
    who = np.asarray(who)
    for b in dict.fromkeys(who.tolist()):
        ob.vertex_groups.new(name=b).add(np.nonzero(who == b)[0].tolist(), 1.0, "REPLACE")
    ob.parent = arm
    m = ob.modifiers.new("Armature", "ARMATURE")
    m.object = arm
    return ob


def load(pre, quick=None, clips=True):
    from mathutils import Matrix, Vector
    from boss_anim import make_armature
    sc = scene(pre)
    sc.render.fps = 30
    wipe(sc, pre + "_")
    wipe(sc, ARM[pre])
    if pre == "boss":
        wipe(sc, "Plate")
    d = np.load(f"{WORK}\\{pre}_geo.npz", allow_pickle=False)
    meta = json.loads(str(d["meta"]))
    names = [b[0] for b in meta["bones"]]
    bones = {b[0]: (names[b[1]] if b[1] >= 0 else None, tuple(b[2]), tuple(b[3])) for b in meta["bones"]}
    arm = make_armature(sc, ARM[pre], bones, pre)
    off = max(np.abs(np.array(arm.data.bones[n].matrix_local) - d["rest"][i]).max() for i, n in enumerate(names))
    if quick is None:
        quick = not all(os.path.exists(f"{WORK}\\{pre}_{k}.jpg") for k in ("base", "normal", "orm", "emissive"))
    mat = None if quick else painted(pre)
    obs, tris = {}, 0
    for n in meta["nodes"]:
        k = n["name"]
        me = blend_mesh(k, d[k + "_V"], d[k + "_F"], d[k + "_U"], d[k + "_M"], d[k + "_N"], pre)
        tris += len(d[k + "_F"])
        me.materials.clear()
        if n["material"] == "fire":
            me.materials.append(fire_material())
        elif quick:
            use_quick(me, pre)
        else:
            me.materials.append(mat)
        if n["bone"] is None:
            obs[k] = skin(sc, me, k, np.array(names)[d[k + "_J"]], arm)
        else:
            ob = put(sc, k, me)
            ob.parent, ob.parent_type, ob.parent_bone = arm, "BONE", n["bone"]
            b = arm.data.bones[n["bone"]]
            # children hang on a bone's tail in Blender: undo that, so the piece stays where it belongs
            ob.matrix_parent_inverse = Matrix.Identity(4)
            ob.matrix_basis = (b.matrix_local @ Matrix.Translation((0, b.length, 0))).inverted() @ Matrix.Translation(Vector(n["origin"]))
            obs[k] = ob
    S = dict(pre=pre, sc=sc, arm=arm, obs=obs, tris=tris, names=names, acts={}, bone_error=float(off), quick=quick)
    if clips:
        load_clips(S)
    return S


def load_clips(S, only=None):
    pre, arm, names = S["pre"], S["arm"], S["names"]
    d = np.load(f"{WORK}\\{pre}_clips.npz", allow_pickle=False)
    for c in json.loads(str(d["meta"]))["clips"]:
        n = c["name"]
        if only and n not in only:
            continue
        an = f"{pre}_{n}"
        old = bpy.data.actions.get(an)
        if old:
            bpy.data.actions.remove(old)
        act = bpy.data.actions.new(an)
        act.use_fake_user = True
        slot = act.slots.new(id_type="OBJECT", name=arm.name)
        cb = act.layers.new("Base").strips.new(type="KEYFRAME").channelbag(slot, ensure=True)
        F = c["frames"] + 1
        fr = np.arange(F, dtype=np.float32)
        for path, key, still in (("rotation_quaternion", "q_", None), ("location", "t_", 0.0), ("scale", "s_", 1.0)):
            X = d[key + n]
            for i, b in enumerate(names):
                if b == "Root" or (still is not None and abs(X[:, i] - still).max() < 1e-5):
                    continue
                for a in range(X.shape[2]):
                    fc = cb.fcurves.new(f'pose.bones["{b}"].{path}', index=a, group_name=b)
                    fc.keyframe_points.add(F)
                    co = np.empty(2 * F, np.float32)
                    co[0::2], co[1::2] = fr, X[:, i, a]
                    fc.keyframe_points.foreach_set("co", co)
                    fc.keyframe_points.foreach_set("interpolation", [1] * F)
                    fc.update()
        act.frame_start, act.frame_end = 0, F - 1
        act.use_frame_range = True
        act.use_cyclic = c["loop"]
        S["acts"][n] = (act, slot)


def rest(S):
    if S["arm"].animation_data:
        S["arm"].animation_data.action = None
    for pb in S["arm"].pose.bones:
        pb.matrix_basis.identity()


def pose(S, name, t):
    act, slot = S["acts"][name]
    if S["arm"].animation_data is None:
        S["arm"].animation_data_create()
    S["arm"].animation_data.action = act
    S["arm"].animation_data.action_slot = slot
    f = t * 30
    S["sc"].frame_set(int(f), subframe=f - int(f))


DIRS = {"front": (-0.42, -1, 0.02), "side": (-1, -0.10, 0.04), "back": (0.4, 1, 0.25), "q": (0.85, -0.85, 0.12), "low": (-0.55, -1, -0.20), "left": (1, -0.1, 0.04)}
VIEW = {"boss": dict(dist=44, target=(0, -1.2, 7.0), lens=52), "cinder": dict(dist=2.5, target=(0, 0, 0.42), lens=62)}


def film(S, name, frames=8, res=300, views_=("front", "side"), times=None, tag="f", **kw):
    """Stills of one clip from some sides."""
    v0 = {**VIEW[S["pre"]], **kw}
    act = S["acts"][name][0]
    n = act.frame_end / 30
    if times is None:
        times = [i * n / (frames if act.use_cyclic else frames - 1) for i in range(frames)]
    out = []
    for v in views_:
        for i, t in enumerate(times):
            pose(S, name, t)
            p = f"{SHOTS}\\{tag}_{name}_{v}_{i}.png"
            snap(S["sc"], S["pre"], p, A(*v0["target"]) + unit(DIRS[v]) * v0["dist"], v0["target"], v0["lens"], res)
            out.append(p)
    return out


def save(S):
    path = f"{HERE}\\{S['pre']}.blend"
    bpy.data.libraries.write(path, {S["sc"]}, fake_user=True)
    return os.path.getsize(path)
