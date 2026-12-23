"""Close-ups of the game mesh with its paint: python boss_close.py boss out.png res name[,name...]  [clip time]"""
import boss_cpu  # noqa: F401
import sys

import numpy as np
from PIL import Image

from boss_rast import Look

# eye, target, lens
CAM = {
    "face": ((-3.5, -17, 6.6), (0, -3.4, 6.1), 60), "chest": ((7.5, -14, 6.4), (2.2, -2.0, 5.6), 60), "side": ((17, -3, 6), (4.6, -0.4, 5.4), 55),
    "hand": ((-7, -14, 3.0), (-5.0, -0.7, 2.6), 62), "foot": ((5.5, -11, 2.4), (2.4, -0.6, 1.3), 60), "top": ((-8, -15, 17), (0, 0, 11.6), 60),
    "backc": ((3, 18, 8), (0, 2.5, 6.0), 58), "ant": ((-2.2, -9.0, 1.65), (0, -2.2, 6.9), 24), "ant2": ((5.5, -10.5, 1.65), (0.4, -1, 6.6), 26), "hat": ((-6, -14, 14), (0, 0, 13.2), 90),
    "poster": ((7.0, -24.0, 2.2), (0.3, -0.6, 7.0), 50),
    "cface": ((-0.35, -1.3, 0.55), (0, -0.2, 0.42), 55), "cq": ((1.1, -1.2, 0.75), (0, 0, 0.45), 45), "cback": ((0.6, 1.5, 0.8), (0, 0, 0.45), 48), "cant": ((-0.5, -2.2, 1.6), (0, 0, 0.42), 42),
}
if __name__ == "__main__":
    L = Look(sys.argv[1])
    out, res, names = sys.argv[2], int(sys.argv[3]), sys.argv[4].split(",")
    clip, t = (sys.argv[5], float(sys.argv[6])) if len(sys.argv) > 6 else (None, 0)
    S = Image.new("RGB", (res * len(names), res))
    for i, n in enumerate(names):
        if n[0] == "@":          # @eye/target/lens with numbers between slashes
            v = [float(x) for x in n[1:].split("/")]
            CAM[n] = (tuple(v[:3]), tuple(v[3:6]), v[6])
        S.paste(L.shot(*CAM[n], res=res, clip=clip, t=t, shadow=3072), (i * res, 0))
    S.save(out)
    print(out)
