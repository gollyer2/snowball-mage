"""Private headless run: builds the cinderling, animates it and writes the GLB.
"C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --factory-startup -P cinder_make.py [-- plain]"""
import os
import sys
import traceback

sys.path.insert(0, r"D:\snowball-mage\blender")
import bpy

try:
    print("window:", bpy.context.window)
    import cinder_build as cb
    sc = cb.scene("cinder")
    if bpy.context.window:
        bpy.context.window.scene = sc
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if "plain" in args or not os.path.exists(r"D:\snowball-mage\blender\boss_work\cinder_uv.npz"):
        b = cb.build(quick=True)
    else:
        b = cb.build_final()
    acts, rep = cb.animate(b)
    for k, v in rep.items():
        print(k, v)
    print("tris", b["tris"], "bytes", cb.export(b, acts))
except Exception:
    traceback.print_exc()
    sys.exit(1)
