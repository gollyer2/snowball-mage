"""Puts the cinderling together: game mesh, skeleton, clips. Run after loading; see build(), film(), export()."""
import importlib
import os
import sys

import bpy
import numpy as np

HERE = r"D:\snowball-mage\blender"
SHOTS = r"D:\snowball-mage\shots\boss"
OUT = r"D:\snowball-mage\public\models\cinderling.glb"
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import cinder_model
import cinder_anim

importlib.reload(cinder_model)
importlib.reload(cinder_anim)
from boss_lib import *  # noqa
from cinder_model import PARTS, LEGS, Q, bones, fire, legs_from
from cinder_anim import *  # noqa

PRE = "cinder"


def game_parts():
    """[(part, bone, Geo)] for the whole creature; the four legs are copies of one."""
    out = []
    q = Q(False)
    for name, bone, fn in PARTS:
        g = fn(q)
        if name == "leg":
            for k, o in legs_from(g).items():
                out.append(("leg", "Leg" + k, o))
        else:
            out.append((name, bone, g))
    return out


def joined(parts, name, uvs=None):
    """One mesh from many parts, every point tied to one bone."""
    G = Geo()
    who = []
    for i, (part, bone, g) in enumerate(parts):
        if uvs is not None:
            g.UV = uvs[part]
        G.add(g)
        who += [bone] * g.nv
    me = G.mesh(name)
    return me, np.array(who), G


def skin(sc, me, name, who, arm):
    ob = bpy.data.objects.get(name)
    if ob:
        bpy.data.objects.remove(ob, do_unlink=True)
    ob = bpy.data.objects.new(name, me)
    sc.collection.objects.link(ob)
    for b in dict.fromkeys(who):
        vg = ob.vertex_groups.new(name=b)
        vg.add(np.nonzero(who == b)[0].tolist(), 1.0, "REPLACE")
    ob.parent = arm
    m = ob.modifiers.new("Armature", "ARMATURE")
    m.object = arm
    return ob


def fire_material(name="fire"):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*hexc("#ff7a2a"), 1)
    b.inputs["Emission Color"].default_value = (*hexc("#ff8a32"), 1)
    b.inputs["Emission Strength"].default_value = 3.0
    b.inputs["Roughness"].default_value = 1
    return m


def build(quick=True, uvs=None, material=None):
    sc = scene("cinder")
    sc.render.fps = 30
    wipe(sc, "cinder_")
    wipe(sc, "Cinderling")
    arm = make_armature(sc, "Cinderling", bones(), PRE)
    parts = game_parts()
    me, who, G = joined(parts, "Cinderling_Body", uvs)
    if quick:
        use_quick(me, PRE)
    else:
        me.materials.append(material)
    body = skin(sc, me, "Cinderling_Body", who, arm)
    fg = fire(Q(False))
    fm = fg.mesh("Cinderling_Fire")
    fm.materials.clear()
    fm.materials.append(fire_material("fire"))
    fo = skin(sc, fm, "Cinderling_Fire", np.array(["Body"] * fg.nv), arm)
    return dict(sc=sc, arm=arm, body=body, fire=fo, tris=G.tris() + fg.tris(), who=who, verts=G.verts())


def animate(b, only=None):
    rig = cinder_rig(bones(), LEGS)
    cl = clips(rig)
    acts, rep = {}, {}
    b["rig"], b["solved"] = rig, {}
    for n, c in cl.items():
        if only and n not in only:
            continue
        stand(rig, c, b["verts"], b["who"], {"Leg" + k: ["Leg" + k] for k in LEG})
        act, slot, G = bake(b["arm"], rig, c, PRE)
        acts[n] = (act, slot)
        b["solved"][n] = (c, c.solved)
        lo = lows(rig, G, b["verts"], b["who"])
        k = min(lo, key=lambda x: lo[x].min())
        rep[n] = dict(length=c.length, low=round(float(lo[k].min()), 4), low_part=k, low_at=round(float(lo[k].argmin()) / 30, 2))
        if c.loop:
            rep[n]["gap"] = loop_gap(rig, c, G)
    return acts, rep


def film(b, acts, name, frames=8, res=300, views_=("front", "side"), dist=2.5, target=(0, 0, 0.42)):
    """Contact sheet stills of one clip."""
    sc = b["sc"]
    act, slot = acts[name]
    show(b["arm"], act, slot)
    n = int(act.frame_end)
    dirs = {"front": (-0.35, -1, 0.10), "side": (-1, -0.12, 0.08), "back": (0.4, 1, 0.3), "q": (0.8, -0.9, 0.3)}
    out = []
    cyc = act.use_cyclic
    for v in views_:
        for i in range(frames):
            f = i * n / (frames if cyc else frames - 1)
            sc.frame_set(int(f), subframe=f - int(f))
            p = f"{SHOTS}\\f_{name}_{v}_{i}.png"
            snap(sc, PRE, p, A(*target) + unit(dirs[v]) * dist, target, 62, res)
            out.append(p)
    return out


def dump_all(b):
    """Arrays for boss_glb.py, which writes the game file outside Blender."""
    os.makedirs(HERE + r"\boss_work", exist_ok=True)
    f = b["fire"].data
    dump(HERE + r"\boss_work\cinder_dump.npz", b["arm"], b["rig"], b["solved"], [
        dict(name="Cinderling_Body", mesh=b["body"].data, material="cinder", joint=b["who"]),
        dict(name="Cinderling_Fire", mesh=f, material="fire", joint=["Body"] * len(f.vertices)),
    ])


def save(path=r"D:\snowball-mage\blender\cinder.blend"):
    """My scene only, next to the scripts."""
    bpy.data.libraries.write(path, {bpy.data.scenes["cinder"]}, fake_user=True)
    return os.path.getsize(path)


def export(b, acts, path=OUT):
    sc = b["sc"]
    tracks(b["arm"], acts)
    for pb in b["arm"].pose.bones:
        pb.matrix_basis.identity()
    sc.frame_set(0)
    vl = sc.view_layers[0]
    objs = [b["arm"], b["body"], b["fire"]]
    for o in sc.objects:
        o.select_set(o in objs, view_layer=vl)
    vl.objects.active = b["arm"]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if bpy.context.window is None:
        # the exporter needs a window; forcing one on the shared server brings it down
        raise RuntimeError("export only from a private Blender: see cinder_make.py")
    with bpy.context.temp_override(scene=sc, view_layer=vl, active_object=b["arm"], object=b["arm"], selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.export_scene.gltf(
            filepath=path, export_format="GLB", use_selection=True, use_active_scene=True, export_yup=True, export_apply=False,
            export_animations=True, export_animation_mode="NLA_TRACKS", export_force_sampling=True, export_frame_range=False,
            export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=False, export_anim_slide_to_zero=True,
            export_skins=True, export_def_bones=False, export_influence_nb=4, export_image_format="JPEG", export_jpeg_quality=91,
            export_materials="EXPORT", export_cameras=False, export_lights=False, export_extras=False, export_tangents=False,
            export_morph=False, export_attributes=False, export_vertex_color="NONE",
        )
    return os.path.getsize(path)
