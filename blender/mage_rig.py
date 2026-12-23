"""Armature, skinned meshes and actions of the mage in the scene "mage", and contact sheets of the clips."""
import sys, os, math, pickle, importlib
import numpy as np
import bpy
sys.path.insert(0, r"D:\snowball-mage\blender")
import mage_lib, mage_skel, mage_model, mage_pose, mage_view
from mage_lib import WORK, V, unit

SHOTS = mage_view.SHOTS


def armature():
    sc = mage_view.scene()
    old = bpy.data.objects.get("Mage")
    if old:
        d = old.data
        bpy.data.objects.remove(old, do_unlink=True)
        if d.users == 0:
            bpy.data.armatures.remove(d)
    ad = bpy.data.armatures.new("Mage")
    ob = bpy.data.objects.new("Mage", ad)
    sc.collection.objects.link(ob)
    vl = sc.view_layers[0]
    vl.objects.active = ob
    ob.select_set(True, view_layer=vl)
    with bpy.context.temp_override(scene=sc, view_layer=vl, active_object=ob, object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
        bpy.ops.object.mode_set(mode="EDIT")
        for n in mage_pose.ORDER:
            e = ad.edit_bones.new(n)
            e.head, e.tail = mage_pose.HEAD[n], mage_pose.TAIL[n]
            e.align_roll(mage_pose.RESTM[n][:, 2])
            p = mage_pose.PARENT[n]
            if p:
                e.parent = ad.edit_bones[p]
                e.use_connect = False
            e.use_deform = True
        bpy.ops.object.mode_set(mode="OBJECT")
    err = max(np.abs(np.array(ad.bones[n].matrix_local.to_3x3()) - mage_pose.RESTM[n]).max() for n in mage_pose.ORDER)
    for pb in ob.pose.bones:
        pb.rotation_mode = "QUATERNION"
    ad.display_type = "STICK"
    ob.hide_render = True
    return ob, float(err)


def skin(obs, parts, arm):
    """Vertex groups (at most four bones each, as in the GLB) and the armature modifier."""
    import mage_glb
    for name, ob in obs.items():
        ps = [p for p in parts if p.obj == name]
        J = np.concatenate([np.stack(mage_glb.four(p.W, len(p.P)), 2) for p in ps])           # vertices x 4 x (bone, weight)
        ob.vertex_groups.clear()
        for i, n in enumerate(mage_pose.ORDER):
            m = (J[:, :, 0] == i) & (J[:, :, 1] > 0)
            vi, k = np.nonzero(m)
            if not len(vi):
                continue
            g = ob.vertex_groups.new(name=n)
            w = J[vi, k, 1]
            for b in np.unique(w):
                g.add(vi[w == b].tolist(), float(b) / 255.0, "REPLACE")
        ob.parent = arm
        md = ob.modifiers.new("Armature", "ARMATURE")
        md.object = arm
        md.use_deform_preserve_volume = False


def actions(arm, clips):
    """One action and one muted NLA track per clip."""
    ad = arm.animation_data or arm.animation_data_create()
    ad.action = None
    for t in list(ad.nla_tracks):
        ad.nla_tracks.remove(t)
    for a in [a for a in bpy.data.actions if a.name.startswith("mage_")]:
        bpy.data.actions.remove(a)
    for name, c in clips.items():
        a = bpy.data.actions.new("mage_" + name)
        slot = a.slots.new(id_type="OBJECT", name="Mage")
        cb = a.layers.new("Layer").strips.new(type="KEYFRAME").channelbag(slot, ensure=True)
        fr = np.asarray(c["t"], float) * 30
        n = len(fr)

        def curves(path, val):
            for k in range(val.shape[1]):
                fc = cb.fcurves.new(path, index=k)
                fc.keyframe_points.add(n)
                fc.keyframe_points.foreach_set("co", np.stack([fr, val[:, k]], 1).ravel())
                fc.keyframe_points.foreach_set("interpolation", np.full(n, 1))            # linear
                fc.update()
        for b in mage_pose.KEYED:
            if b != "StaffTip":
                curves(f'pose.bones["{b}"].rotation_quaternion', c["q"][b])
        for b in ("Hips", "Staff"):
            curves(f'pose.bones["{b}"].location', c["s"][b])
        a.use_frame_range = True
        a.frame_start, a.frame_end = 0, float(fr[-1])
        a.use_cyclic = bool(c["loop"])
        a.use_fake_user = True
        tr = ad.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 0, a)
        st.name = name
        try:
            st.action_slot = slot
        except Exception:
            pass
        tr.mute = True
    return len(clips)


def play(arm, name):
    ad = arm.animation_data
    a = bpy.data.actions["mage_" + name]
    ad.action = a
    ad.action_slot = a.slots[0]
    return a


def rest(arm):
    if arm.animation_data:
        arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.matrix_basis.identity()


def build(clips=True):
    parts = mage_view.load_parts()
    obs = mage_view.show(parts)
    arm, err = armature()
    skin(obs, parts, arm)
    n = 0
    if clips:
        n = actions(arm, pickle.load(open(os.path.join(WORK, "clips.pkl"), "rb")))
    sc = mage_view.scene()
    sc.render.fps = 30
    return dict(bones=len(arm.data.bones), rest_error=err, clips=n)


VIEW2 = ((150, 12, 5.2, (0, 0, 1.12)), (-52, 8, 5.2, (0, 0, 1.12)))


def sheet(names, n=8, w=250, h=320, view=VIEW2, out=None, frames=None, lens=50):
    """Contact sheets: one file per clip, n moments from two sides."""
    arm = bpy.data.objects["Mage"]
    sc = mage_view.scene()
    done = []
    for name in names:
        a = play(arm, name)
        T = a.frame_end
        fs = frames or np.linspace(0, T, n + 1)[:-1] if a.use_cyclic else (frames or np.linspace(0, T, n))
        ps = []
        for v in view:
            az, el, d, at = v
            mage_view.key_from(az + 55, 34)
            mage_view.look(az, el, d, at, lens)
            for f in fs:
                sc.frame_set(int(f), subframe=float(f) % 1.0)
                ps.append(mage_view.shot(os.path.join(WORK, f"s_{len(ps)}.png"), w, h))
        done.append(mage_view.montage(ps, len(fs), os.path.join(SHOTS, out or f"clip_{name}.png")))
    rest(arm)
    return done


def save():
    sc = mage_view.scene()
    bpy.data.libraries.write(r"D:\snowball-mage\blender\mage.blend", {sc}, fake_user=True)


def fresh():
    for m in (mage_lib, mage_skel, mage_model, mage_pose, mage_view):
        importlib.reload(m)
