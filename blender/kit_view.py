# Check renders: pieces drawn the way the game draws them. Run after kit_lib.py.
import bpy
import numpy as np
from mathutils import Matrix, Vector

LIN = lambda h: tuple(((c / 255) / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4)
                      for c in (int(h[i:i + 2], 16) for i in (1, 3, 5)))

# material: tile name, metres per tile, colours for part 0 / 0.5 / 1, metalness per part
LOOKS = {
    'stone': ('stone', 2.4, ('#8d8a94', '#8d8a94', '#8d8a94'), (0, 0, 0)),
    'brick': ('brick', 1.6, ('#a5583f', '#a5583f', '#a5583f'), (0, 0, 0)),
    'timber': ('wood', 2.0, ('#6b4327', '#b98a55', '#3a3840'), (0, 0, 0.8)),
    'plank': ('wood', 2.0, ('#8a5c36', '#b98a55', '#3a3840'), (0, 0, 0.8)),
    'plaster': ('plaster', 2.4, ('#e3cfa9', '#e3cfa9', '#e3cfa9'), (0, 0, 0)),
    'roof': ('clay', 1.8, ('#a8492f', '#a8492f', '#a8492f'), (0, 0, 0)),
    'slate': ('slate', 1.8, ('#4c566e', '#4c566e', '#4c566e'), (0, 0, 0)),
    'glass': ('wood', 2.0, ('#6b4327', '#3a3840', '#ffb45e'), (0, 0.7, 0)),
    'iron': ('iron', 1.6, ('#34323c', '#c9973f', '#ff7a2a'), (0.8, 0.95, 0)),
    'door': ('wood', 2.0, ('#7a4b2b', '#7a4b2b', '#34323c'), (0, 0, 0.8)),
    'hay': ('hay', 1.6, ('#d2a552', '#d2a552', '#7a5a30'), (0, 0, 0)),
    'snow': ('snow', 2.4, ('#eef2ff', '#eef2ff', '#eef2ff'), (0, 0, 0)),
    'cloth': ('cloth', 1.4, ('#8c2f2a', '#c9973f', '#d9c49a'), (0, 0, 0)),
    'hat': ('cloth', 1.4, ('#2c2a36', '#2c2a36', '#b03328'), (0, 0, 0)),
    'ice': ('ice', 2.0, ('#9fe6ff', '#9fe6ff', '#9fe6ff'), (0, 0, 0)),
    'bell': ('iron', 1.6, ('#b0803a', '#b0803a', '#6b4327'), (0.9, 0.9, 0)),
    'carrot': ('clay', 1.6, ('#e0701f', '#e0701f', '#e0701f'), (0, 0, 0)),
    'rock': ('rock', 3.0, ('#7f7f8e', '#7f7f8e', '#eef2ff'), (0, 0, 0)),
    'grass': ('grass', 2.5, ('#8f8f58', '#8f8f58', '#8f8f58'), (0, 0, 0)),
    'dirt': ('dirt', 2.5, ('#5b4a3e', '#5b4a3e', '#5b4a3e'), (0, 0, 0)),
    'tree': (None, 1.0, ('#4a3527', '#24453f', '#eef2ff'), (0, 0, 0)),
    'birch': (None, 1.0, ('#cfc6bd', '#24453f', '#eef2ff'), (0, 0, 0)),
    'grey': (None, 1.0, ('#9a96a0', '#c9973f', '#5a86c8'), (0, 0, 0)),
}


def slice9(V, N, size, corner=0.15, plain=False):
    """The game's stretch: per axis the outer 0.15 of the unit cube stays real centimetres."""
    out, d = np.empty_like(V), np.ones_like(V)
    for k in range(3):
        s = size[k]
        a = np.abs(V[:, k])
        if plain:
            out[:, k], d[:, k] = V[:, k] * s, s
            continue
        c = min(corner, 0.32 * s)
        inner = a <= 0.35
        ki, ko = (s / 2 - c) / 0.35, c / 0.15
        out[:, k] = np.sign(V[:, k]) * np.where(inner, a * ki, s / 2 - (0.5 - a) * ko)
        d[:, k] = np.where(inner, ki, ko)
    return out, norm(N / d)


def look(name, textured=True):
    key = "kit_look_" + name + ("_t" if textured else "")
    m = bpy.data.materials.get(key)
    if m:
        return m
    tile, metres, cols, metal = LOOKS[name]
    m = bpy.data.materials.new(key)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new

    def math(op, a, b=0.0, clamp=False):
        n = N('ShaderNodeMath')
        n.operation, n.use_clamp = op, clamp
        for i, v in enumerate((a, b)):
            if hasattr(v, 'links') or hasattr(v, 'is_linked'):
                L(v, n.inputs[i])
            else:
                n.inputs[i].default_value = v
        return n.outputs[0]

    def mixc(f, a, b):
        n = N('ShaderNodeMix')
        n.data_type = 'RGBA'
        for sock, v in ((n.inputs[0], f), (n.inputs[6], a), (n.inputs[7], b)):
            if hasattr(v, 'is_linked'):
                L(v, sock)
            else:
                sock.default_value = v if not isinstance(v, tuple) else (*v[:3], 1)
        return n.outputs[2]

    def mulc(a, b):
        n = N('ShaderNodeMix')
        n.data_type, n.blend_type = 'RGBA', 'MULTIPLY'
        n.inputs[0].default_value = 1
        for sock, v in ((n.inputs[6], a), (n.inputs[7], b)):
            if hasattr(v, 'is_linked'):
                L(v, sock)
            else:
                sock.default_value = (*v[:3], 1)
        return n.outputs[2]

    at = N('ShaderNodeAttribute')
    at.attribute_name = "Color"
    sp = N('ShaderNodeSeparateColor')
    L(at.outputs['Color'], sp.inputs[0])
    R, G, B = sp.outputs[0], sp.outputs[1], sp.outputs[2]
    is1 = math('GREATER_THAN', B, 0.75)
    ish = math('GREATER_THAN', B, 0.25)
    base = mixc(is1, mixc(ish, LIN(cols[0]), LIN(cols[1])), LIN(cols[2]))
    met = math('ADD', math('MULTIPLY', is1, metal[2]), math('MULTIPLY', math('SUBTRACT', 1.0, is1), math('ADD', math('MULTIPLY', ish, metal[1]), math('MULTIPLY', math('SUBTRACT', 1.0, ish), metal[0]))))
    bsdf = N('ShaderNodeBsdfPrincipled')
    rough = 0.75
    img_c = tile and textured and tile_image(tile, 'c')
    if img_c:
        uv = N('ShaderNodeUVMap')
        tc, tn = N('ShaderNodeTexImage'), N('ShaderNodeTexImage')
        tc.image, tn.image = img_c, tile_image(tile, 'n')
        L(uv.outputs[0], tc.inputs[0])
        L(uv.outputs[0], tn.inputs[0])
        sc = N('ShaderNodeSeparateColor')
        L(tc.outputs[0], sc.inputs[0])
        sn = N('ShaderNodeSeparateColor')
        L(tn.outputs[0], sn.inputs[0])
        # brightness, hue shift, cavity
        v = math('MULTIPLY', sc.outputs[0], 2.0)
        cv = N('ShaderNodeCombineColor')
        for i in range(3):
            L(v, cv.inputs[i])
        base = mulc(base, cv.outputs[0])
        warm = mulc(base, (1.18, 1.0, 0.78))
        cool = mulc(base, (0.86, 0.97, 1.16))
        base = mixc(sc.outputs[1], cool, warm)
        cav = math('ADD', math('MULTIPLY', sn.outputs[2], 0.7), 0.3)
        cc = N('ShaderNodeCombineColor')
        for i in range(3):
            L(cav, cc.inputs[i])
        base = mulc(base, cc.outputs[0])
        nm = N('ShaderNodeNormalMap')
        nm.inputs[0].default_value = 1.0
        nm.uv_map = "UVMap"
        x = math('SUBTRACT', math('MULTIPLY', sn.outputs[0], 2.0), 1.0)
        y = math('SUBTRACT', math('MULTIPLY', sn.outputs[1], 2.0), 1.0)
        z = math('SQRT', math('SUBTRACT', 1.0, math('ADD', math('MULTIPLY', x, x), math('MULTIPLY', y, y)), True))
        co = N('ShaderNodeCombineColor')
        L(sn.outputs[0], co.inputs[0])
        L(sn.outputs[1], co.inputs[1])
        L(math('ADD', math('MULTIPLY', z, 0.5), 0.5), co.inputs[2])
        L(co.outputs[0], nm.inputs[1])
        L(nm.outputs[0], bsdf.inputs['Normal'])
        rough = sc.outputs[2]
    light = mulc(base, (1.55, 1.5, 1.42))
    if name in ('snow', 'tree', 'birch'):
        light = mulc(base, (1.25, 1.22, 1.15))
    edge = mixc(math('MULTIPLY', R, 0.55), base, light)
    dark = mulc(edge, (0.20, 0.22, 0.34))
    col = mixc(G, dark, edge)
    L(col, bsdf.inputs['Base Color'])
    L(met, bsdf.inputs['Metallic'])
    if hasattr(rough, 'is_linked'):
        L(rough, bsdf.inputs['Roughness'])
    else:
        bsdf.inputs['Roughness'].default_value = rough
    if name in ('snow',):
        bsdf.inputs['Subsurface Weight'].default_value = 0.0
    if name == 'iron' or name == 'glass':
        bsdf.inputs['Emission Strength'].default_value = 1.0
        glow = mulc(mixc(is1, (0, 0, 0), LIN('#ff7a2a') if name == 'iron' else LIN('#ff9d45')), (3.0, 3.0, 3.0) if name == 'iron' else (0.35, 0.35, 0.35))
        L(glow, bsdf.inputs['Emission Color'])
    out = N('ShaderNodeOutputMaterial')
    L(bsdf.outputs[0], out.inputs[0])
    return m


def tile_image(tile, which):
    path = os.path.join(ROOT, "public", "tex", "%s_%s.jpg" % (tile, which))
    if not os.path.exists(path):
        return None
    key = "kit_tile_%s_%s" % (tile, which)
    im = bpy.data.images.get(key)
    if im is None:
        im = bpy.data.images.load(path)
        im.name = key
        im.colorspace_settings.name = 'Non-Color'
    return im


def forget_looks():
    for m in list(bpy.data.materials):
        if m.name.startswith("kit_look_"):
            bpy.data.materials.remove(m)
    for i in list(bpy.data.images):
        if i.name.startswith("kit_tile_"):
            bpy.data.images.remove(i)


def boxed_uv(V, T, metres, along=None, seed=0.0):
    """Per-corner box mapping in metres; along = axis the grain follows (picture x)."""
    fn = np.abs(face_normals(V, T))
    ax = fn.argmax(1)
    uv = np.zeros((len(T), 3, 2))
    for a in range(3):
        m = ax == a
        if not m.any():
            continue
        u, v = {0: (2, 1), 1: (0, 2), 2: (0, 1)}[a]
        if along is not None and v == along:
            u, v = v, u
        p = V[T[m]]
        uv[m, :, 0] = p[..., u]
        uv[m, :, 1] = p[..., v]
    return uv / metres + np.array([seed * 0.37 % 1, seed * 0.73 % 1])


def stage(name="kit_preview", clear=True):
    col = collection(name, clear=clear)
    return col


_mesh_cache = {}


def place(piece, size=(1, 1, 1), pos=(0, 0, 0), yaw=0.0, pitch=0.0, roll=0.0, mat='grey', plain=False, textured=True, seed=0.0, taper=0.0, M=None, col="kit_preview"):
    """One block, in game axes: y up, +z towards the viewer."""
    key = piece
    if key not in _mesh_cache:
        _mesh_cache[key] = read_piece(piece) if isinstance(piece, str) else piece.arrays()
    V, T, N, C = _mesh_cache[key]
    size = np.asarray(size, float)
    P, Nn = slice9(V, N, size, plain=plain)
    if taper:
        P[:, 0] *= 1 + taper * P[:, 2] / size[2]
    if M is None:
        M = rot('y', yaw) @ rot('x', pitch) @ rot('z', roll)
    lng = int(np.argmax(size)) if mat in ('timber', 'plank') else (0 if mat == 'hay' else None)
    if mat == 'door':
        lng = 1
    uv = boxed_uv(P, T, LOOKS[mat][1], lng, seed)
    W = P @ M.T + np.asarray(pos, float)
    Nw = Nn @ M.T
    me = make_mesh("kit_pv", W, T, Nw, C)
    ul = me.uv_layers.new(name="UVMap")
    ul.data.foreach_set("uv", uv.astype(np.float32).reshape(-1))
    me.materials.append(look(mat, textured))
    ob = bpy.data.objects.new("kit_pv", me)
    bpy.data.collections[col].objects.link(ob)
    return ob


def ground(size=30, y=0.0, mat='snow', col="kit_preview", colour=None):
    V = np.array([[-size, y, -size], [-size, y, size], [size, y, size], [size, y, -size]], float)
    T = np.array([[0, 1, 2], [0, 2, 3]])
    me = make_mesh("kit_pv_ground", V, T, np.tile([0, 1.0, 0], (4, 1)), np.tile([0, 1.0, 0, 1], (4, 1)))
    ul = me.uv_layers.new(name="UVMap")
    ul.data.foreach_set("uv", (boxed_uv(V, T, LOOKS[mat][1])).astype(np.float32).reshape(-1))
    me.materials.append(look(mat))
    ob = bpy.data.objects.new("kit_pv_ground", me)
    bpy.data.collections[col].objects.link(ob)
    return ob


def lights(az=-60, el=20, sun=4.2, fill=0.9, col="kit_preview", sky=('#7d97d6', '#c9cfe8')):
    """az: compass angle of the sun seen from above, 0 = from the viewer (+z), 90 = from the right."""
    sc = kit_scene()
    w = bpy.data.worlds.get("kit_world") or bpy.data.worlds.new("kit_world")
    sc.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    nt = w.node_tree
    nt.nodes.clear()
    out, bg = nt.nodes.new('ShaderNodeOutputWorld'), nt.nodes.new('ShaderNodeBackground')
    tc, sep, ramp = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    nt.links.new(sep.outputs[2], ramp.inputs[0])
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*LIN(sky[1]), 1)
    ramp.color_ramp.elements[1].position = 0.6
    ramp.color_ramp.elements[1].color = (*LIN(sky[0]), 1)
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = fill
    nt.links.new(bg.outputs[0], out.inputs[0])
    ld = bpy.data.lights.new("kit_pv_sun", 'SUN')
    ld.color, ld.energy, ld.angle = LIN('#ffcf8a'), sun, 0.03
    lo = bpy.data.objects.new("kit_pv_sun", ld)
    a, e = math.radians(az), math.radians(el)
    d = np.array([[math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e)]])
    lo.rotation_euler = Vector(yup_to_blender(d)[0]).to_track_quat('Z', 'Y').to_euler()
    bpy.data.collections[col].objects.link(lo)
    return lo


def shot(name, eye, target, size=(768, 512), lens=50, samples=32, col="kit_preview", ortho=None, exposure=0.0, keep=False):
    """Render what is on the stage. eye and target are in game axes."""
    sc = kit_scene()
    vl = sc.view_layers[0]
    cd = bpy.data.cameras.new("kit_pv_cam")
    cd.lens, cd.clip_end = lens, 1000
    if ortho:
        cd.type, cd.ortho_scale = 'ORTHO', ortho
    co = bpy.data.objects.new("kit_pv_cam", cd)
    e, t = Vector(yup_to_blender([eye])[0]), Vector(yup_to_blender([target])[0])
    co.location = e
    co.rotation_euler = (t - e).to_track_quat('-Z', 'Y').to_euler()
    bpy.data.collections[col].objects.link(co)
    sc.camera = co
    r = sc.render
    r.engine = 'BLENDER_EEVEE'
    r.resolution_x, r.resolution_y, r.resolution_percentage = size[0], size[1], 100
    r.film_transparent = False
    r.image_settings.file_format = 'PNG'
    sc.eevee.taa_render_samples = samples
    sc.eevee.use_shadows = True
    sc.eevee.use_fast_gi = True
    sc.eevee.use_raytracing = True
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = exposure
    sc.view_settings.gamma = 1.0
    path = os.path.join(SHOTS, name + ".png")
    r.filepath = path
    vis = {}
    for c in sc.collection.children:
        vis[c.name] = c.hide_render
        c.hide_render = c.name != col
    with bpy.context.temp_override(scene=sc, view_layer=vl):
        bpy.ops.render.render(write_still=True, scene="kit")
    for k, v in vis.items():
        bpy.data.collections[k].hide_render = v
    if not keep:
        drop(co)
    return path


def wall(pieces, w=5.0, h=2.6, t=0.8, bh=0.43, bl=0.95, mat='stone', z=0.0, x0=None, y0=0.0, seed=1, cap=None, textured=True):
    """The same running bond the game lays."""
    r = np.random.default_rng(seed)
    n = max(1, round(h / bh))
    bh = h / n
    x0 = -w / 2 if x0 is None else x0
    for c in range(n):
        u = 0.0
        ln = bl * (0.55 if c & 1 else 1) * r.uniform(0.88, 1.12)
        while u < w - 1e-3:
            e = u + ln
            if w - e < bl * 0.42:
                e = (u + w) / 2 if w - u > bl * 1.4 else w
            jut = (r.random() - 0.5) * 0.035
            p = pieces[int(r.integers(len(pieces)))]
            place(p, (e - u - 0.018, bh - 0.018, t * (0.985 - r.random() * 0.02)), (x0 + (u + e) / 2, y0 + (c + 0.5) * bh, z + jut), mat=mat, seed=r.random() * 9, textured=textured,
                  yaw=0 if r.random() < 0.5 else math.pi)
            if cap and c == n - 1:
                k = cap[int(r.integers(len(cap)))]
                place(k, (e - u + 0.04, 0.24, t + 0.1), (x0 + (u + e) / 2, y0 + h + 0.10, z), mat='snow', textured=textured)
            u = e
            ln = bl * r.uniform(0.84, 1.16)
