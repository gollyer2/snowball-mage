"""Puts Old Cinderbelly together: game mesh, loose plates, skeleton, clips; films clips; dumps the arrays for boss_glb.py."""
import importlib
import os
import sys

import bpy
import numpy as np

HERE = r"D:\snowball-mage\blender"
SHOTS = r"D:\snowball-mage\shots\boss"
WORK = HERE + r"\boss_work"
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import boss_model
import boss_clips

importlib.reload(boss_model)
importlib.reload(boss_clips)
from boss_lib import *  # noqa
from boss_model import PARTS, PLATES, BOTH, Q, bones, fire, build_parts, other, mirror_uneven, FIS, REF
from boss_clips import *  # noqa

PRE = "boss"


def game_parts(uvs=None):
    """[(casting, node or None, bone, Geo)] for the whole creature, both sides."""
    out = []
    for name, bone, g in build_parts(False):
        if uvs is not None:
            g.UV = uvs[name]
        loose = name if name.startswith("Plate") else None
        out.append((name, loose, bone, g))
        if name in BOTH:
            r = mirror_uneven(g.mirrored())
            out.append((name, other(name) if loose else None, other(bone), r))
    return out


def plate_origin(name):
    """Middle of a plate, on the surface it covers."""
    left = name if name in PLATES else f"Plate{int(name[5:]) - 1:02d}"
    p = PLATES[left]
    o = p["map"](np.array(p["at"][0]), np.array(p["at"][1]), np.array(p.get("top", 0.34) - 0.09))
    from boss_model import uneven
    o = uneven(o[None])[0]
    return o if left == name else o * [-1, 1, 1]


def sort_parts(parts):
    G = Geo()
    who, plates = [], {}
    for casting, node, bone, g in parts:
        if node:
            plates[node] = (bone, g)
        else:
            G.add(g)
            who += [bone] * g.nv
    return G, np.array(who), plates


def everything(parts):
    """All points with their bones, plates included, for contact tests."""
    v, w = [], []
    for casting, node, bone, g in parts:
        v.append(g.verts())
        w += [bone] * g.nv
    return np.concatenate(v), np.array(w)


def fire_material(name="fire"):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*hexc("#ff7a2a"), 1)
    b.inputs["Emission Color"].default_value = (*hexc("#ff8a32"), 1)
    b.inputs["Emission Strength"].default_value = 3.0
    return m


def skin(sc, me, name, who, arm):
    ob = bpy.data.objects.get(name)
    if ob:
        bpy.data.objects.remove(ob, do_unlink=True)
    ob = bpy.data.objects.new(name, me)
    sc.collection.objects.link(ob)
    who = np.asarray(who)
    for b in dict.fromkeys(who.tolist()):
        vg = ob.vertex_groups.new(name=b)
        vg.add(np.nonzero(who == b)[0].tolist(), 1.0, "REPLACE")
    ob.parent = arm
    m = ob.modifiers.new("Armature", "ARMATURE")
    m.object = arm
    return ob


def build(quick=True, uvs=None, material=None):
    from mathutils import Matrix, Vector
    sc = scene("boss")
    sc.render.fps = 30
    wipe(sc, "boss_")
    wipe(sc, "Boss")
    wipe(sc, "Plate")
    arm = make_armature(sc, "Boss", bones(), PRE)
    parts = game_parts(uvs)
    G, who, plates = sort_parts(parts)

    def dress(me):
        if quick:
            use_quick(me, PRE)
        else:
            me.materials.clear()
            me.materials.append(material)

    me = G.mesh("Boss_Body")
    dress(me)
    body = skin(sc, me, "Boss_Body", who, arm)
    fg = fire(Q(False))
    fm = fg.mesh("Boss_Fire")
    fm.materials.clear()
    fm.materials.append(fire_material("fire"))
    fo = skin(sc, fm, "Boss_Fire", ["Belly"] * fg.nv, arm)
    pl = {}
    tris = G.tris() + fg.tris()
    for node in sorted(plates):
        bone, g = plates[node]
        o = plate_origin(node)
        tris += g.tris()
        g.move(t=-o)
        me = g.mesh(node)
        dress(me)
        ob = put(sc, node, me)
        ob.parent = arm
        ob.parent_type = "BONE"
        ob.parent_bone = bone
        b = arm.data.bones[bone]
        # keep it where it is: undo the bone (Blender hangs children on the bone's tail)
        ob.matrix_parent_inverse = Matrix.Identity(4)
        ob.matrix_basis = (b.matrix_local @ Matrix.Translation((0, b.length, 0))).inverted() @ Matrix.Translation(Vector(o))
        pl[node] = (ob, bone, o)
    v, w = everything(game_parts(uvs))
    return dict(sc=sc, arm=arm, body=body, fire=fo, plates=pl, tris=tris, who=who, verts=v, allwho=w)


def prepare(rig, c, verts, who):
    """Lift feet and planted fists clear of the snow. Climb starts below ground on purpose."""
    limbs = {k: v for k, v in FLOOR.items() if k.startswith("Leg") or k + ".w" in c.ch}
    if c.name == "Climb":
        return c
    if c.name == "Swipe":
        rein(rig, c, "ArmR")
    stand(rig, c, verts, who, limbs, passes=4)
    bend_clear(rig, c, verts, who, {"FistL": ("ForearmL", "ArmL"), "FistR": ("ForearmR", "ArmR")})
    return c


def report(rig, c, G, verts, who):
    lo = lows(rig, G, verts, who)
    r = {b: (round(float(v.min()), 2), round(float(v.argmin()) / 30, 2)) for b, v in lo.items() if v.min() < -0.03}
    out = dict(length=c.length, reach=c.report.get("reach"), under=r)
    if c.loop:
        out["gap"] = loop_gap(rig, c, G)
    return out


def animate(b, only=None):
    rig = boss_rig(bones(), FIS)
    cl = clips(rig)
    acts, rep = {}, {}
    b["rig"], b["solved"] = rig, {}
    for n, c in cl.items():
        if only and n not in only:
            continue
        prepare(rig, c, b["verts"], b["allwho"])
        act, slot, G = bake(b["arm"], rig, c, PRE)
        acts[n] = (act, slot)
        b["solved"][n] = (c, c.solved)
        rep[n] = report(rig, c, G, b["verts"], b["allwho"])
    return acts, rep


DIRS = {"front": (-0.42, -1, 0.02), "side": (-1, -0.10, 0.04), "back": (0.4, 1, 0.25), "q": (0.85, -0.85, 0.12), "low": (-0.55, -1, -0.20)}


def film(b, acts, name, frames=8, res=300, views_=("front", "side"), dist=44, target=(0, -1.2, 7.0), times=None, lens=52):
    sc = b["sc"]
    act, slot = acts[name]
    show(b["arm"], act, slot)
    n = int(act.frame_end)
    out = []
    cyc = act.use_cyclic
    if times is None:
        times = [i * n / (frames if cyc else frames - 1) / 30 for i in range(frames)]
    for v in views_:
        for i, t in enumerate(times):
            f = t * 30
            sc.frame_set(int(f), subframe=f - int(f))
            p = f"{SHOTS}\\f_{name}_{v}_{i}.png"
            snap(sc, PRE, p, A(*target) + unit(DIRS[v]) * dist, target, lens, res)
            out.append(p)
    return out


def dump_all(b):
    os.makedirs(WORK, exist_ok=True)
    ms = [
        dict(name="Boss_Body", mesh=b["body"].data, material="boss", joint=b["who"]),
        dict(name="Boss_Fire", mesh=b["fire"].data, material="fire", joint=["Belly"] * len(b["fire"].data.vertices)),
    ]
    for node, (ob, bone, o) in b["plates"].items():
        ms.append(dict(name=node, mesh=ob.data, material="boss", bone=bone, origin=(0, 0, 0), at=[float(x) for x in o]))
    dump(WORK + r"\boss_dump.npz", b["arm"], b["rig"], b["solved"], ms)


def save(path=HERE + r"\boss.blend"):
    bpy.data.libraries.write(path, {bpy.data.scenes["boss"]}, fake_user=True)
    return os.path.getsize(path)
