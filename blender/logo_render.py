# blender --background logo.blend --python logo_render.py [-- quick] : renders the title lettering
import bpy, sys
sc = bpy.data.scenes['logo']
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'
if 'quick' in sys.argv: sc.render.resolution_x, sc.render.resolution_y, sc.cycles.samples, sc.render.filepath = 850, 479, 20, r'D:\snowball-mage\shots\logo_quick.png'
bpy.ops.render.render(write_still=True, scene='logo')
print('LOGO DONE')
