# Looks at the trees in the game's light: python kit_treeview.py near|close|lods|grove [names]
import math
import pickle
import sys

sys.path.insert(0, r"D:\snowball-mage\blender")
import numpy as np

import kit_fast as kf

SHOTS = r"D:\snowball-mage\shots\kit" + "\\"


def kind(n):
    return 0.25 if n.startswith("birch") else 1 if n.startswith("rock") else 0


if __name__ == "__main__":
    M = pickle.load(open(SHOTS + "_trees.pkl", "rb"))
    what, names = sys.argv[1], sys.argv[2:]
    if what == "near":              # one tree, sun from the side, person's height
        for n in names:
            kf.picture([kf.put(M[n], (0, 0, 0), 0.4, 1, kind(n))], SHOTS + "t_%s.jpg" % n, (3.2, 1.7, -9.5), (0, 3.9, 0), (720, 900), 52, spp=6)
    if what == "close":
        for n in names:
            kf.picture([kf.put(M[n], (0, 0, 0), 0.4, 1, kind(n))], SHOTS + "t_%s_close.jpg" % n, (1.6, 1.7, -4.2), (0, 2.6, 0), (900, 800), 55, spp=6)
    if what == "lods":
        for n in names:
            kf.picture([kf.put(M["%s_%d" % (n, k)], ((k - 1) * 5.2, 0, 0), 0.4, 1, kind(n)) for k in (0, 1, 2)], SHOTS + "t_%s_lods.jpg" % n, (4.0, 3.2, -17.0), (0, 3.9, 0), (1300, 760), 42, spp=6)
    if what == "grove":
        names = names or ["pine_a", "pine_b", "pine_c"]
        r = np.random.default_rng(5)
        P = []
        for i in range(4000):
            p = np.array([r.uniform(-22, 22), 0, r.uniform(-4, 34)])
            if abs(p[0]) < 2.6 + 0.12 * p[2] and p[2] < 18:
                continue
            if all(np.hypot(*(p - q)[[0, 2]]) > 3.4 for q, *_ in P):
                P.append((p, r.uniform(0, 6.28), r.uniform(0.78, 1.32), names[int(r.integers(len(names)))], r.random()))
            if len(P) >= 46:
                break
        it = []
        eye = np.array([0.6, 1.7, -9.0])
        for p, y, s, n, h in P:
            d = np.hypot(*(p - eye)[[0, 2]])
            it.append(kf.put(M["%s_%d" % (n, 0 if d < 20 else 1)], p, y, s, kind(n), h))
        kf.picture(it, SHOTS + "t_grove.jpg", eye, (0.2, 3.1, 8), (1300, 760), 58, spp=4)
    if what == "all":               # every near model side by side
        X = {"pine_a_0": (-5.4, 0), "pine_b_0": (-1.6, 0), "pine_c_0": (2.6, 0), "birch_0": (6.4, 0)}
        it = [kf.put(M[n], (x, 0, z), 0.4, 1, kind(n)) for n, (x, z) in X.items() if n in M]
        kf.picture(it, SHOTS + "t_all.jpg", (0.5, 1.8, -13.5), (0.5, 3.9, 0), (1400, 760), 50, spp=5)
    if what == "rocks":
        it = []
        for i, n in enumerate(("rock_a", "rock_b", "rock_c")):
            it.append(kf.put(M[n], (3.0 - 3.0 * i, 0.72, 0), 0.5 + i, (2.0, 1.44, 1.7), 1))
            it.append(kf.put(M[n + "_lo"], (3.0 - 3.0 * i, 0.72, 3.4), 0.5 + i, (2.0, 1.44, 1.7), 1))
        kf.picture(it, SHOTS + "t_rocks.jpg", (0.6, 2.4, -6.4), (0, 0.8, 1.0), (1400, 700), 50, spp=6)
    if what == "far":               # the game's middle and far distance, all three pines at every level
        it = []
        for i, n in enumerate(("pine_a", "pine_b", "pine_c", "birch")):
            for k in (0, 1, 2):
                it.append(kf.put(M["%s_%d" % (n, k)], ((1 - k) * 22 + (1.5 - i) * 5.0, 0, 52), 0.4 + i, 1, kind(n)))
        kf.picture(it, SHOTS + "t_far.jpg", (0, 3.0, -8), (0, 3.6, 52), (1500, 420), 24, spp=8)
