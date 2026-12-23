# Builds every breakable piece and writes public/models/kit.glb. Plain Python, no Blender needed:
#   python kit_build.py            all
#   python kit_build.py name ...   only count and check those
import os
import sys

exec(compile(open(r"D:\snowball-mage\blender\kit_pieces.py", encoding="utf-8").read(), "kit_pieces.py", "exec"))

if __name__ == "__main__":
    want = sys.argv[1:] or list(PIECES)
    out = {}
    for n in want:
        fn, i = PIECES[n]
        for suf, lo in (("", False), ("_lo", True)):
            out[n + suf] = clean(*fn(i, lo).arrays())
    print(" ".join("%s:%d/%d" % (n, len(out[n][1]), len(out[n + "_lo"][1])) for n in want))
    if len(sys.argv) == 1:
        print("bytes", write_glb(out, os.path.join(MODELS, "kit.glb")))
