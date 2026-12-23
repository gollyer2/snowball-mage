"""Puts the pieces of the mage into the scene "mage", lights them and renders check pictures."""
import sys, os, math, time, pickle, importlib
import numpy as np
import bpy
sys.path.insert(0, r"D:\snowball-mage\blender")
import mage_lib
from mage_lib import WORK, smooth_normals, curvature, unit, V

SHOTS = r"D:\snowball-mage\shots\mage"
os.makedirs(WORK, exist_ok=True)

COL = dict(felt="2f5fae", felt_in="24488c", leather="7a4a2b", brass="c9973f", fur="efe3cf", snow="f4f6ff", skin="f0b795", skin_lid="eaaa88", eye="ffffff",
           hair="7b4325", knit="c8372d", fringe="efe3cf", cloak="1c2f63", lining="a5522f", coat="6f9dd0", coat_in="4b6f9f", coat_trim="4f7db8", cord="efe3cf", horn="d9b98a",
           mitten="efe3cf", trousers="2c2f45", boot="6b4327", sole="33241c", wood="4d3426", ice="9fe6ff", crystal="9fe6ff")


def lin(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055)**2.4)


def scene():
    sc = bpy.data.scenes.get("mage") or bpy.data.scenes.new("mage")
    return sc


def flat_mat(name):
    n = "mage_flat_" + name
    m = bpy.data.materials.get(n) or bpy.data.materials.new(n)
    m.use_nodes = True
    b = next((x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED"), None)
    if b is None:
        m.node_tree.nodes.clear()
        b = m.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
        o = m.node_tree.nodes.new("ShaderNodeOutputMaterial")
        m.node_tree.links.new(b.outputs[0], o.inputs[0])
    b.inputs["Base Color"].default_value = (*lin(COL.get(name, "ff00ff")), 1)
    b.inputs["Roughness"].default_value = {"brass": 0.35, "eye": 0.15, "ice": 0.15, "crystal": 0.1}.get(name, 0.75)
    b.inputs["Metallic"].default_value = 1.0 if name == "brass" else 0.0
    if name == "crystal":
        b.inputs["Emission Color"].default_value = (*lin("9fe6ff"), 1)
        b.inputs["Emission Strength"].default_value = 1.6
    m.use_backface_culling = True
    return m


def drop(prefix):
    sc = scene()
    for o in [o for o in sc.collection.all_objects if o.name.startswith(prefix)]:
        d = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if d is not None and d.users == 0:
            if isinstance(d, bpy.types.Mesh):
                bpy.data.meshes.remove(d)
            elif isinstance(d, bpy.types.Armature):
                bpy.data.armatures.remove(d)


def mesh_from(name, parts, mats=None):
    """One mesh object out of many parts; returns the object and the merged arrays."""
    P, N, UV, T, M = [], [], [], [], []
    base = 0
    names = mats or sorted({p.mat for p in parts})
    for p in parts:
        t = p.tris()
        if p.N is None:
            p.N = smooth_normals(p.P, t) if not p.flat else None
        if p.flat:
            fn = unit(np.cross(p.P[t[:, 1]] - p.P[t[:, 0]], p.P[t[:, 2]] - p.P[t[:, 0]]))
            n = np.zeros_like(p.P)
            for k in range(3):
                n[t[:, k]] = fn
            p.N = n
        P.append(p.P)
        N.append(p.N)
        UV.append(getattr(p, "st", p.uv))
        T.append(t + base)
        M.append(np.full(len(t), names.index(p.mat) if not mats or p.mat in names else 0))
        base += len(p.P)
    P, N, UV, T, M = map(np.concatenate, (P, N, UV, T, M))
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(P))
    me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    me.loops.add(T.size)
    me.loops.foreach_set("vertex_index", T.astype(np.int32).ravel())
    me.polygons.add(len(T))
    me.polygons.foreach_set("loop_start", np.arange(0, T.size, 3, dtype=np.int32))
    me.polygons.foreach_set("material_index", M.astype(np.int32))
    me.polygons.foreach_set("use_smooth", np.ones(len(T), bool))
    me.update(calc_edges=True)
    uv = me.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", UV[T.ravel()].astype(np.float32).ravel())
    me.normals_split_custom_set_from_vertices(N.astype(np.float32))
    ob = bpy.data.objects.new(name, me)
    scene().collection.objects.link(ob)
    return ob, dict(P=P, N=N, UV=UV, T=T, M=M)


def show(parts):
    drop("Mage")
    drop("mage_flat")
    obs = {}
    for nm in ("Mage_Body", "Mage_Cloak", "Mage_Scarf", "Mage_Staff", "Mage_Crystal"):
        ps = [p for p in parts if p.obj == nm]
        if not ps:
            continue
        mats = sorted({p.mat for p in ps})
        ob, _ = mesh_from(nm, ps, mats)
        for m in mats:
            ob.data.materials.append(flat_mat(m))
        obs[nm] = ob
    return obs


def stage():
    """Lights, ground and camera of the check pictures."""
    sc = scene()
    drop("mage_stage")
    w = bpy.data.worlds.get("mage_world") or bpy.data.worlds.new("mage_world")
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    bg, out = nt.nodes.new("ShaderNodeBackground"), nt.nodes.new("ShaderNodeOutputWorld")
    tc, mp, rp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(tc.outputs["Generated"], mp.inputs[0])
    nt.links.new(mp.outputs["Z"], rp.inputs[0])
    nt.links.new(rp.outputs[0], bg.inputs[0])
    nt.links.new(bg.outputs[0], out.inputs[0])
    rp.color_ramp.elements[0].position, rp.color_ramp.elements[1].position = 0.0, 0.6
    rp.color_ramp.elements[0].color = (0.40, 0.42, 0.62, 1)
    rp.color_ramp.elements[1].color = (0.16, 0.27, 0.62, 1)
    bg.inputs[1].default_value = 0.85
    sc.world = w

    def sun(name, e, col, el, az, ang=2.0):
        l = bpy.data.lights.new("mage_stage_" + name, "SUN")
        l.energy, l.color, l.angle = e, col, math.radians(ang)
        o = bpy.data.objects.new("mage_stage_" + name, l)
        d = V(math.cos(math.radians(el)) * math.sin(math.radians(az)), -math.cos(math.radians(el)) * math.cos(math.radians(az)), math.sin(math.radians(el)))
        import mathutils
        o.rotation_mode = "QUATERNION"
        o.rotation_quaternion = mathutils.Vector(d).to_track_quat("Z", "Y")
        sc.collection.objects.link(o)
        return o
    sun("key", 3.4, tuple(lin("ffd9a0") ** 0.6), 30, 60)
    sun("rim", 1.2, tuple(lin("9fc4ff")), 25, 215)
    me = bpy.data.meshes.new("mage_stage_ground")
    s = 14
    me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new("mage_stage_ground", me)
    m = bpy.data.materials.get("mage_flat_ground") or bpy.data.materials.new("mage_flat_ground")
    m.use_nodes = True
    b = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.62, 0.66, 0.80, 1)
    b.inputs["Roughness"].default_value = 0.9
    me.materials.append(m)
    sc.collection.objects.link(g)
    cam = bpy.data.cameras.get("mage_stage_cam") or bpy.data.cameras.new("mage_stage_cam")
    c = bpy.data.objects.new("mage_stage_cam", cam)
    c.rotation_mode = "QUATERNION"
    sc.collection.objects.link(c)
    sc.camera = c
    sc.render.engine = "BLENDER_EEVEE"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0
    try:
        sc.eevee.taa_render_samples = 24
        sc.eevee.use_shadows = True
        sc.eevee.use_raytracing = False
    except Exception:
        pass
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    return sc


def key_from(az, el=30):
    import mathutils
    o = bpy.data.objects.get("mage_stage_key")
    d = V(math.cos(math.radians(el)) * math.sin(math.radians(az)), -math.cos(math.radians(el)) * math.cos(math.radians(az)), math.sin(math.radians(el)))
    o.rotation_quaternion = mathutils.Vector(d).to_track_quat("Z", "Y")


def look(az, el, dist, at=(0, 0, 1.1), lens=60):
    """Camera at azimuth az (0 = in front of him, 90 = at his left, 180 = behind)."""
    import mathutils
    sc = scene()
    c = sc.camera
    a, e = math.radians(az), math.radians(el)
    d = V(math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))
    c.location = V(*at) + d * dist
    c.rotation_quaternion = mathutils.Vector(d).to_track_quat("Z", "Y")
    c.data.lens = lens
    c.data.clip_start, c.data.clip_end = 0.02, 100


def shot(path, w=512, h=768):
    sc = scene()
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=sc.name)
    return path


def montage(paths, cols, out):
    import OpenImageIO as oiio
    ims = []
    for p in paths:
        b = oiio.ImageBuf(p)
        ims.append(np.asarray(b.get_pixels(oiio.UINT8))[..., :3])
    h, w = ims[0].shape[:2]
    rows = (len(ims) + cols - 1) // cols
    M = np.zeros((rows * h, cols * w, 3), np.uint8)
    for i, im in enumerate(ims):
        r, c = divmod(i, cols)
        M[r * h:r * h + h, c * w:c * w + w] = im
    o = oiio.ImageOutput.create(out)
    o.open(out, oiio.ImageSpec(M.shape[1], M.shape[0], 3, oiio.UINT8))
    o.write_image(M)
    o.close()
    return out


VIEWS = dict(back=(180, 8, 6.4, (0, 0, 1.12)), front=(0, 4, 6.4, (0, 0, 1.12)), left=(90, 5, 6.4, (0, 0, 1.12)), right=(-90, 5, 6.4, (0, 0, 1.12)),
             tq=(35, 8, 6.4, (0, 0, 1.12)), tqb=(215, 14, 6.4, (0, 0, 1.12)), tqb2=(145, 14, 6.4, (0, 0, 1.12)), tqr=(-35, 8, 6.4, (0, 0, 1.12)), game=(180, 22, 7.5, (0, 0, 1.3)))


def views(names, out, w=440, h=660, cols=4, key=True, lens=60):
    ps = []
    for n in names:
        az, el, d, at = VIEWS[n] if isinstance(n, str) else n
        if key:
            key_from(az + 55, 32)
        look(az, el, d, at, lens)
        ps.append(shot(os.path.join(WORK, f"v_{len(ps)}.png"), w, h))
    return montage(ps, min(cols, len(ps)), os.path.join(SHOTS, out))


def load_parts():
    """Pieces that mage_model.py left on disk."""
    import mage_model
    importlib.reload(mage_model)
    return mage_model.stored()[0]
