"""Skeleton and clips of the cinderling: light, twitchy, silly."""
import importlib
import math
import sys

import numpy as np

sys.path.insert(0, r"D:\snowball-mage\blender") if r"D:\snowball-mage\blender" not in sys.path else None
import boss_anim

importlib.reload(boss_anim)
from boss_anim import *  # noqa

LEG = ("FL", "FR", "BL", "BR")


def cinder_rig(bones, headings):
    r = Rig(bones)
    for k in LEG:
        r.aims["Leg" + k] = (0.55, 1.35)
    r.springs = [("Pipe", 5.2, 0.13, 1.7, 42, None)]
    r.hinges["Door"] = (dict(axis=(1, 0, 0), n=(0, -1, 0)), 7.5, 0.28, 0.0, 112.0, 1.6)
    r.dirs = {k: (math.sin(math.radians(h)), -math.cos(math.radians(h))) for k, h in headings.items()}
    return r


def foot(c, rig, legs, out=None, fwd=None, up=None):
    """Move paws: out along the leg's own heading, fwd towards the front, up."""
    for k in legs:
        dx, dy = rig.dirs[k]
        if out:
            v = curve(out, c.t, c.length if c.loop else None)
            c.add(f"Leg{k}.x", v * dx).add(f"Leg{k}.y", v * dy)
        if fwd:
            c.add(f"Leg{k}.y", -curve(fwd, c.t, c.length if c.loop else None))
        if up:
            c.add(f"Leg{k}.z", curve(up, c.t, c.length if c.loop else None))


def clips(rig):
    C = {}

    # ---------------------------------------------------------------- Idle: two hops on the spot, different each time
    c = C["Idle"] = Clip("Idle", 1.6, True)

    def hop(t0, h, tilt, yaw):
        k = lambda *a: [(t0 + x[0], *x[1:]) for x in a]
        c.k("Body.z", *k((0, 0), (0.10, -0.036, "io"), (0.17, 0.014, "in2"), (0.30, h, "out2"), (0.43, 0.012, "in2"), (0.49, -0.044, "out2"), (0.61, 0.008, "io"), (0.70, 0, "io"), (0.799, 0)))
        c.k("Body.sq", *k((0, 0), (0.10, -0.13, "io"), (0.18, 0.12, "io"), (0.30, 0.02), (0.42, 0.05), (0.49, -0.17, "out2"), (0.60, 0.06, "io"), (0.70, 0, "io"), (0.799, 0)))
        c.k("Body.rx", *k((0, 0), (0.10, 7), (0.19, -9), (0.31, 2), (0.42, -4), (0.50, 9), (0.62, -3), (0.72, 0), (0.799, 0)))
        c.k("Body.ry", *k((0, 0), (0.12, -tilt * 0.4), (0.30, tilt), (0.48, tilt * 0.5), (0.60, -tilt * 0.25), (0.74, 0), (0.799, 0)))
        c.k("Body.rz", *k((0, 0), (0.12, -yaw * 0.4), (0.32, yaw), (0.52, yaw * 0.8), (0.70, 0, "io"), (0.799, 0)))
        foot(c, rig, LEG, up=k((0, 0), (0.17, 0, "lin"), (0.30, h * 0.72, "out2"), (0.43, 0, "in2"), (0.799, 0)))
        foot(c, rig, LEG, out=k((0, 0), (0.18, 0), (0.31, 0.030), (0.43, 0.012), (0.50, 0.016), (0.62, 0), (0.799, 0)))

    hop(0.0, 0.135, 9, -7)
    hop(0.8, 0.098, -11, 10)
    # the jaw chatters between hops and flies open at the top of each
    c.k("Door.open", (0, 0), (0.12, 0), (0.28, 34, "io"), (0.43, 4, "io"), (0.52, 0), (0.58, 17), (0.65, 0), (0.72, 15), (0.79, 0), (0.86, 9), (0.93, 0), (1.10, 30, "io"), (1.24, 2, "io"), (1.32, 0), (1.38, 19), (1.45, 0), (1.52, 16), (1.59, 0))

    # ---------------------------------------------------------------- Run: a mad scuttle, two leg cycles in half a second
    c = C["Run"] = Clip("Run", 0.5, True)
    w = TAU * c.t / c.length
    for k, ph in (("FL", 0.0), ("BR", 0.06), ("FR", 0.5), ("BL", 0.56)):
        p = 2 * w + TAU * ph
        reach = 0.105 * (1 + 0.12 * np.sin(w))
        c.add(f"Leg{k}.y", -reach * np.cos(p) - 0.006)
        c.add(f"Leg{k}.z", 0.082 * np.clip(-np.sin(p), 0, None) ** 0.8)
        dx, dy = rig.dirs[k]
        c.add(f"Leg{k}.x", dx * 0.030)
    c.add("Body.z", 0.004 + 0.020 * np.abs(np.sin(2 * w + 0.4)) + 0.016 * np.sin(w))
    c.add("Body.rx", 11 + 5 * np.sin(4 * w + 0.5) + 4 * np.sin(w + 1.0))
    c.add("Body.ry", 8 * np.sin(2 * w + 0.3) + 5 * np.sin(w))
    c.add("Body.rz", 7 * np.sin(2 * w + 1.4) - 5 * np.sin(w + 0.8))
    c.add("Body.x", 0.012 * np.sin(w))
    c.add("Body.sq", 0.05 * np.sin(4 * w + 1.2))
    c.add("Door.open", 24 + 22 * np.sin(2 * w + 0.6))

    # ---------------------------------------------------------------- Leap: gathers, springs, hangs spread like a cat
    c = C["Leap"] = Clip("Leap", 0.6)
    c.k("Body.z", (0, 0), (0.13, -0.072, "io"), (0.17, -0.070), (0.26, 0.040, "in2"), (0.38, 0.030, "io"), (0.6, 0.022, "io"))
    c.k("Body.y", (0, 0), (0.14, 0.050, "io"), (0.27, -0.030, "in2"), (0.42, 0.0, "io"), (0.6, 0.0))
    c.k("Body.sq", (0, 0), (0.13, -0.20, "io"), (0.17, -0.20), (0.27, 0.20, "in2"), (0.40, 0.03, "io"), (0.6, 0.02))
    c.k("Body.rx", (0, 0), (0.13, 13, "io"), (0.17, 14), (0.29, -30, "io"), (0.44, -9, "io"), (0.6, -5, "io"))
    c.k("Door.open", (0, 0), (0.15, 0), (0.24, 46, "io"), (0.36, 88, "io"), (0.6, 82))
    foot(c, rig, ("FL", "FR"), fwd=[(0, 0), (0.20, 0), (0.30, 0.075, "io"), (0.42, 0.115, "out2"), (0.6, 0.105)], up=[(0, 0), (0.19, 0, "lin"), (0.30, 0.150, "io"), (0.42, 0.135), (0.6, 0.118)], out=[(0, 0), (0.18, 0), (0.36, 0.060, "io"), (0.6, 0.060)])
    foot(c, rig, ("BL", "BR"), fwd=[(0, 0), (0.22, 0), (0.34, -0.110, "io"), (0.6, -0.085, "io")], up=[(0, 0), (0.23, 0, "lin"), (0.34, 0.075, "io"), (0.6, 0.105, "io")], out=[(0, 0), (0.20, 0), (0.38, 0.045, "io"), (0.6, 0.050)])

    # ---------------------------------------------------------------- Dizzy: the belly goes round, the paws hold on
    c = C["Dizzy"] = Clip("Dizzy", 1.0, True)
    w = TAU * c.t / c.length
    c.add("Body.rx", 11 * np.sin(w) + 3 * np.sin(2 * w + 0.7))
    c.add("Body.ry", 12 * np.cos(w) - 2.5 * np.sin(2 * w))
    c.add("Body.rz", 7 * np.sin(w + 0.5))
    c.add("Body.x", 0.030 * np.cos(w))
    c.add("Body.y", -0.026 * np.sin(w))
    c.add("Body.z", -0.020 + 0.010 * np.sin(2 * w))
    c.add("Body.sq", -0.03 + 0.03 * np.sin(2 * w + 0.6))
    c.add("Door.open", 38 + 16 * np.sin(w + 2.2) + 6 * np.sin(3 * w))
    for k, ph in (("FL", 0.1), ("FR", 0.35), ("BR", 0.6), ("BL", 0.85)):    # each paw taps for balance in turn
        s = np.clip(np.sin(w - TAU * ph), 0, None) ** 2
        dx, dy = rig.dirs[k]
        c.add(f"Leg{k}.z", 0.030 * s).add(f"Leg{k}.x", dx * (0.014 + 0.022 * s)).add(f"Leg{k}.y", dy * (0.014 + 0.022 * s))

    # ---------------------------------------------------------------- Frozen: a start, all legs stiff, mouth open
    c = C["Frozen"] = Clip("Frozen", 0.2)
    c.k("Body.z", (0, 0), (0.07, 0.050, "out2"), (0.14, 0.034), (0.2, 0.036))
    c.k("Body.sq", (0, 0), (0.07, 0.17, "out2"), (0.14, 0.09), (0.2, 0.10))
    c.k("Body.rx", (0, 0), (0.08, -13, "out2"), (0.2, -10))
    c.k("Body.ry", (0, 0), (0.08, 5, "out2"), (0.2, 4))
    c.k("Door.open", (0, 0), (0.07, 58, "out2"), (0.2, 52))
    foot(c, rig, LEG, out=[(0, 0), (0.07, 0.050, "out2"), (0.2, 0.044)])
    foot(c, rig, ("FR",), up=[(0, 0), (0.07, 0.060, "out2"), (0.2, 0.056)])

    # ---------------------------------------------------------------- Die: a jolt, the legs slide out, a flat sit, the pipe keels over
    c = C["Die"] = Clip("Die", 0.8)
    c.k("Body.z", (0, 0), (0.09, 0.034, "out2"), (0.17, 0.030), (0.36, -0.103, "in2"), (0.45, -0.078, "out2"), (0.54, -0.103, "in2"), (0.8, -0.103))
    c.k("Body.sq", (0, 0), (0.09, 0.12, "out2"), (0.30, 0.05), (0.385, -0.20, "out2"), (0.47, 0.03, "io"), (0.56, -0.06, "io"), (0.68, 0, "io"), (0.8, 0))
    c.k("Body.rx", (0, 0), (0.10, -11, "out2"), (0.36, 0, "io"), (0.46, 3), (0.56, 1.5), (0.8, 1.5))
    c.k("Body.ry", (0, 0), (0.12, -5), (0.36, 6, "io"), (0.47, 7.5), (0.58, 6.0), (0.8, 6.0))
    c.k("Body.rz", (0, 0), (0.12, 5), (0.50, -9, "io"), (0.8, -9))
    c.k("Door.open", (0, 0), (0.08, 30, "out2"), (0.30, 18), (0.40, 82, "in2"), (0.8, 84))
    c.k("Pipe.ry", (0, 0), (0.12, 10), (0.36, -8), (0.55, -78, "in2"), (0.62, -60, "out2"), (0.70, -77, "in2"), (0.75, -72, "out2"), (0.8, -77, "in2"))
    c.k("Pipe.loose", (0, 1), (0.36, 1), (0.50, 0.12), (0.8, 0.0))
    foot(c, rig, LEG, out=[(0, 0), (0.12, 0.0), (0.36, 0.105, "in2"), (0.46, 0.128, "out2"), (0.8, 0.128)])
    foot(c, rig, ("FL", "FR"), up=[(0, 0), (0.05, 0), (0.10, 0.030, "out2"), (0.17, 0, "in2"), (0.8, 0)])
    foot(c, rig, ("FR", "BL"), up=[(0, 0), (0.36, 0), (0.45, 0.055, "out2"), (0.54, 0.006, "in2"), (0.8, 0.006)])
    return C
