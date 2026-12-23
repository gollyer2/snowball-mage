# Rebuilds the letters, the snow on them and the icicles of the title in the scene "logo".
# The ball with the mage's hat, the lights and the materials are kept as they are.
import bpy, bmesh, math, random
import numpy as np
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree
random.seed(11); rng = np.random.default_rng(5)
sc = bpy.data.scenes['logo']; col = sc.collection
for o in list(sc.objects):
    if o.name.split('.')[0] in ('logo_Sn', 'logo_wball', 'logo_Mage', 'logo_snow', 'logo_snowpts', 'logo_icicles'): bpy.data.objects.remove(o, do_unlink=True)
font = bpy.data.fonts['Grenze Gotisch Regular']; S = 1.6
ice, snowm, icm = (bpy.data.materials[k] for k in ('logo_ice', 'logo_snowm', 'logo_iciclem'))

def ev(o):
    with bpy.context.temp_override(scene=sc, view_layer=sc.view_layers[0]):
        dg = bpy.context.evaluated_depsgraph_get(); dg.update()
        return bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)

def letters(txt, x, z, name):
    c = bpy.data.curves.new(name, 'FONT'); c.body = txt; c.font = font; c.size = S; c.space_character = 1.065
    c.extrude = .105 * S; c.bevel_depth = .0125 * S; c.offset = 0; c.bevel_resolution = 3; c.resolution_u = 14; c.fill_mode = 'BOTH'
    o = bpy.data.objects.new(name, c); col.objects.link(o)
    me = ev(o); bpy.data.objects.remove(o, do_unlink=True); bpy.data.curves.remove(c)
    me.name = 'logo_' + name; me.transform(Matrix.Translation((x, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    me.materials.clear(); me.materials.append(ice)
    q = bpy.data.objects.new('logo_' + name, me); col.objects.link(q); return q

L = [letters('Sn', -.10, 0, 'Sn'), letters('wball', 2.29, 0, 'wball'), letters('Mage', 1.02, -1.17, 'Mage')]
P, Rr, ic = [], [], []
for o in L:
    me = o.data; me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    tri = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('vertices', tri); tri = tri.reshape(-1, 3)
    tree = BVHTree.FromPolygons([Vector(v) for v in co], [tuple(t) for t in tri.tolist()])
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    n = np.cross(b - a, c - a); ar = np.linalg.norm(n, axis=1) / 2; n = n / np.maximum(ar[:, None] * 2, 1e-9)
    # snow lies on what looks up and has open sky above it, thickest on the widest ledges
    up = (n[:, 2] > .5) & (ar > 1e-8); w = ar * up * (.3 + n[:, 2]); k = int(w.sum() * 5200)
    pick = rng.choice(len(w), k, p=w / w.sum()); u, v = rng.random(k), rng.random(k); f = u + v > 1; u[f], v[f] = 1 - u[f], 1 - v[f]
    p = a[pick] + (b[pick] - a[pick]) * u[:, None] + (c[pick] - a[pick]) * v[:, None]; nn = n[pick]
    sky = np.array([tree.ray_cast(Vector((q[0], min(max(q[1], -.1), .1), q[2] + .03)), Vector((0, 0, 1)), 1.3)[0] is None for q in p])
    p, nn = p[sky], nn[sky]; k = len(p); order = np.argsort(p[:, 0]); px = p[order]; ext = np.zeros(k)
    for i in range(k):
        q = px[i]; lo, hi = np.searchsorted(px[:, 0], q[0] - .17), np.searchsorted(px[:, 0], q[0] + .17); s = px[lo:hi]
        s = s[np.abs(s[:, 2] - q[2]) < .06 + np.abs(s[:, 0] - q[0]) * .7]; ext[order[i]] = s[:, 0].max() - s[:, 0].min()
    for q, m, e in zip(p, nn, ext):
        e = min(max((e - .07) / .23, 0), 1); e = e * e * (3 - 2 * e)
        if e < .22: continue
        big = noise.noise(Vector((q[0] * 2.3, q[1] * 2., q[2] * 2.3 + 5))) * .5 + .5; fine = noise.noise(Vector(q) * 9) * .5 + .5
        r = (.026 + .046 * big * (m[2] ** 2) + .012 * fine) * (.34 + .66 * e)
        P.append((q[0], q[1] * 1.03, q[2] + r * (.45 + .5 * big))); Rr.append(r)
    dn = np.where((n[:, 2] < -.93) & (ar > 1e-7))[0]
    for t in rng.choice(dn, 60, p=ar[dn] / ar[dn].sum()):
        q = (a[t] + b[t] + c[t]) / 3; q[1] = rng.uniform(-.13, .08)
        if tree.ray_cast(Vector((q[0], q[1], q[2] - .02)), Vector((0, 0, -1)), .5)[0] is None and all((q[0] - e[0]) ** 2 + (q[2] - e[2]) ** 2 + ((q[1] - e[1]) * .4) ** 2 > .006 for e in ic): ic.append(tuple(q))
me = bpy.data.meshes.new('logo_snowpts'); me.from_pydata(P, [], []); at = me.attributes.new('rad', 'FLOAT', 'POINT'); at.data.foreach_set('value', Rr)
so = bpy.data.objects.new('logo_snowpts', me); col.objects.link(so); md = so.modifiers.new('s', 'NODES'); md.node_group = bpy.data.node_groups['logo_snow']
sm = ev(so); sm.name = 'logo_snow'; bpy.data.objects.remove(so, do_unlink=True); sm.materials.clear(); sm.materials.append(snowm)
bm = bmesh.new(); bm.from_mesh(sm); bm.verts.ensure_lookup_table(); seen = set(); kill = []
for v in bm.verts:                                                                    # crumbs that hang there alone
    if v.index in seen: continue
    st, isl = [v], []; seen.add(v.index)
    while st:
        x = st.pop(); isl.append(x)
        for e in x.link_edges:
            y = e.other_vert(x)
            if y.index not in seen: seen.add(y.index); st.append(y)
    xs = [q.co.x for q in isl]
    if max(xs) - min(xs) < .2: kill += isl
bmesh.ops.delete(bm, geom=kill, context='VERTS'); bm.to_mesh(sm); bm.free()
for q in sm.polygons: q.use_smooth = True
snow = bpy.data.objects.new('logo_snow', sm); col.objects.link(snow); m = snow.modifiers.new('sm', 'SMOOTH'); m.factor = .6; m.iterations = 6
bm = bmesh.new()
for i, p in enumerate(ic):
    p = Vector(p); l = random.uniform(.05, .12) if random.random() < .6 else random.uniform(.13, .27); r = .015 + l * .085; k = 12; rings = []
    bend = Vector((random.uniform(-.06, .06), random.uniform(-.06, .06), 0))
    for j in range(9):
        t = j / 8; rr = r * (1 - t) ** .72 * (1 + .16 * math.sin(t * 17 + i)) + (.0035 if j < 8 else 0); c = p + Vector((0, 0, .03 - l * t)) + bend * l * t * t
        rings.append([bm.verts.new(c + Vector((math.cos(a / k * math.tau) * rr, math.sin(a / k * math.tau) * rr, 0))) for a in range(k)])
    for a, b in zip(rings, rings[1:]):
        for q in range(k): bm.faces.new((a[q], a[(q + 1) % k], b[(q + 1) % k], b[q]))
    bm.faces.new(rings[-1])
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('logo_icicles'); bm.to_mesh(me); bm.free(); me.materials.append(icm)
for p in me.polygons: p.use_smooth = True
col.objects.link(bpy.data.objects.new('logo_icicles', me))
bpy.data.libraries.write(r'D:\snowball-mage\blender\logo.blend', {sc}, fake_user=True, compress=True)
result = {'snow': len(sm.vertices), 'swept': len(kill), 'icicles': len(ic)}
