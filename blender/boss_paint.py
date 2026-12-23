"""Paints the creatures' textures from what boss_bake.py found: python boss_paint.py boss|cinder [part,part...]

Everything is laid on by place (noise in space), so it runs on across the seams of the texture. Colours are mixed as on a
palette, in screen values. Writes boss_work/<pre>_{base,normal,orm,emissive}.jpg."""
import boss_cpu  # noqa: F401  (before numpy)
import json
import math
import sys
import time

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

import boss_make as mk
from boss_make import WORK
from boss_noise import brush, cells, fbm, runs, slopes

F4 = np.float32
IRON, BRASS, INNER, ENAMEL, SOOT, FIRE, BLUED, SNOW, ASH, COAL, GREEN = range(11)


def hx(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], F4)


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lay(c, col, w):
    """Brush a colour over c, w: how much."""
    col = hx(col) if isinstance(col, str) else col
    w = np.clip(w, 0, 1)[:, None] if isinstance(w, np.ndarray) else w
    c += (col - c) * w


def ramp(x, *stops):
    """Colours at places along x."""
    at = [s[0] for s in stops]
    cs = np.array([hx(s[1]) for s in stops])
    return np.stack([np.interp(x, at, cs[:, a]) for a in range(3)], 1).astype(F4)


POTTOM = (5.62, -1.06, 0.438)      # middle of the bottom of his left fist
JOINTS = {"upperarm": [((3.50, 0.10, 8.05), 1.02)], "forearm": [((5.10, 0.32, 5.50), 0.78)], "fist": [((5.42, -0.42, 3.28), 0.74)],
          "thigh": [((1.74, 0.0, 3.02), 1.06)], "shin": [((2.58, -0.50, 1.98), 0.81)], "foot": [((2.36, 0.10, 0.80), 0.62)]}


class Part:
    """One casting's texels with everything the paints ask for. Lengths are in his metres, for the small ones too."""

    def __init__(s, d, name, K, ppm):
        s.pre, s.name, s.size = K.pre, name, K.size
        s.U = 1.0 if K.pre == "boss" else 0.095
        s.H = 15.0 if K.pre == "boss" else 0.95 / s.U
        g = lambda k: d[f"{name}_{k}"]
        s.px = g("px")
        s.P = (g("P") / s.U).astype(F4)
        s.no, s.nt = g("no"), g("nt")
        s.k = g("k") * s.U
        s.h = g("h") / s.U
        s.m = g("m").astype(F4) / 255
        s.m /= np.maximum(s.m.sum(1, keepdims=True), 1e-6)
        s.a1, s.a2, s.g = g("as"), g("ab"), g("g")
        s.ppm = ppm * s.U                # texels per one of his metres
        s.n = len(s.px)
        s.lut = np.full((s.size, s.size), -1, np.int32)
        s.lut[s.px // s.size, s.px % s.size] = np.arange(s.n)
        x, y = s.px % s.size, s.px // s.size
        s.box = (max(y.min() - 1, 0), y.max() + 2, max(x.min() - 1, 0), x.max() + 2)
        s.z = s.P[:, 2]
        s.up = s.no[:, 2]
        s.rise = np.zeros(s.n, F4)       # what the paint itself adds in height
        # smooth the bake's grain a little
        s.a1, s.a2, s.g = s.soft(s.a1, 1.0), s.soft(s.a2, 2.0), s.soft(s.g, 2.0)
        s.n1 = fbm(s.P, 0.33, 0.33, 0.33, 1, 3, 0.5)
        s.n2 = fbm(s.P, 1.25, 1.25, 1.25, 2, 4, 0.5)
        s.n3 = fbm(s.P, 4.6, 4.6, 4.6, 3, 3, 0.55)
        s.nv = fbm(s.P, 3.4, 3.4, 0.40, 4, 3, 0.5)
        # edges and grooves
        s.ball = s.joint()
        s.rub = s.ball * (1 - ss(0.25, 0.75, s.a1 * s.a2))      # where the collar slides over it
        s.a1 = s.a1 + (np.maximum(s.a1, 0.80) - s.a1) * s.ball
        s.a2 = s.a2 + (np.maximum(s.a2, 0.62) - s.a2) * s.ball
        kk = s.soft(s.k, 0.8)
        s.edge = ss(2.2, 10.0, kk + 2.6 * s.n3 + 1.6 * s.n2) * ss(0.25, 0.75, s.a1)
        s.groove = np.clip(ss(1.6, 9.0, -kk) * 0.75 + (1 - ss(0.22, 0.80, s.a1)) * 0.85, 0, 1)
        s.ao = s.a1 * s.a2 ** 0.75

    def joint(s):
        """1 on the balls of the joints, which turn: what lies hidden at rest comes to light when he moves."""
        w = np.zeros(s.n, F4)
        for c, r in JOINTS.get(s.name, ()):
            w = np.maximum(w, ss(1.055, 1.015, np.linalg.norm(s.P - np.asarray(c, F4), axis=1) / r))
        return w

    def soft(s, x, sig):
        """Blur in the texture, within the islands."""
        y0, y1, x0, x1 = s.box
        im = np.zeros((y1 - y0, x1 - x0), F4)
        ma = np.zeros_like(im)
        yy, xx = s.px // s.size - y0, s.px % s.size - x0
        im[yy, xx], ma[yy, xx] = x, 1
        im, ma = ndi.gaussian_filter(im, sig), ndi.gaussian_filter(ma, sig)
        return (im[yy, xx] / np.maximum(ma[yy, xx], 1e-6)).astype(F4)

    def drip(s, src, metres, up=False):
        """What runs down from src (or rises from it), fading over so many metres; ragged at the ends."""
        reach = np.clip(metres * s.ppm * (0.65 + 0.9 * s.nv), 1, 400).astype(np.int32)
        return runs(s.px.astype(np.int64), s.size, s.lut, (-s.z if up else s.z).astype(np.float64), src.astype(np.float64), reach)

    def near(s, c, r):
        """1 at c falling to 0 at distance r."""
        return np.clip(1 - np.linalg.norm(s.P - np.asarray(c, F4), axis=1) / r, 0, 1)


# ------------------------------------------------------------------ the paints: each gives colour, rough, metal, glow
def toplight(c, s, a=0.14):
    """Warm and lighter from above, cool and darker below; by height and by which way it faces."""
    f = 0.65 * s.up + 0.35 * (2 * np.clip(s.z / s.H, 0, 1) - 0.9)
    c *= (1 + a * f)[:, None] * (1 + np.stack([0.05 * f, 0.0 * f, -0.07 * f], 1))


def iron(s, dark=0.0):
    c = ramp(s.z / s.H, (0.0, "#3a3a50"), (0.35, "#454250"), (0.7, "#504a56"), (1.0, "#5a525a"))
    lay(c, "#3a4660", ss(0.02, 0.42, s.n1) * 0.55)
    lay(c, "#5b463f", ss(0.02, 0.42, -s.n1) * 0.45)
    c *= (1 + 0.20 * s.n2 + 0.07 * s.n3)[:, None]
    toplight(c, s, 0.20)
    r = 0.60 + 0.10 * s.n2
    m = np.full(s.n, 0.42, F4)
    # worn edges
    e = s.edge
    lay(c, "#a29aa3", e * 0.62)
    r = r + (0.40 - r) * e * 0.8
    m = m + (0.62 - m) * e * 0.8
    # grooves: dark and cool
    v = s.groove
    lay(c, "#1b1824", v * 0.78)
    if s.ball.max() > 0:        # turned steel, polished by the collar that slides over it
        w = s.ball * (0.35 + 0.65 * ss(0.1, 0.7, s.rub))
        lay(c, "#6f6c7c", w * (0.62 + 0.25 * s.n2))
        r = r + (0.36 - r) * w * 0.85
        m = m + (0.72 - m) * w * 0.85
    # rust in the grooves and what runs down from it
    ru = ss(0.10, 0.62, 0.75 * s.n2 + 0.55 * s.n1 + 0.60 * v - 0.10) * (0.18 + 0.82 * v)
    src = ss(0.35, 0.80, v) * ss(0.00, 0.40, s.nv + 0.55 * s.n1 + 0.25 * s.n2)
    run = s.drip(src, 0.95) * ss(-0.35, 0.25, s.nv) * (s.up > -0.6)
    w = np.clip(ru * 0.62 + run * 0.62, 0, 0.78) * (1 - 0.75 * s.ball)
    col = ramp(np.clip(0.5 + 0.9 * s.n3, 0, 1), (0.0, "#5b2d22"), (0.5, "#84452a"), (1.0, "#b0682f"))
    lay(c, col, w)
    r = r + (0.86 - r) * w
    m = m + (0.05 - m) * w
    return c, r, m


def soot(s, c, r, m, w):
    """Smoke black over whatever is there."""
    w = np.clip(w, 0, 1)
    lay(c, "#19151b", w * 0.88)
    r += (0.95 - r) * w
    m += (0.0 - m) * w


def brass(s):
    c = ramp(s.z / s.H, (0.0, "#a8722f"), (0.5, "#c08c39"), (1.0, "#d6a548"))
    c *= (1 + 0.16 * s.n2 + 0.07 * s.n3)[:, None]
    lay(c, "#8c5a30", ss(0.05, 0.5, s.n1 + 0.5 * s.n2) * 0.40)
    toplight(c, s, 0.26)
    lay(c, "#ffe3a0", s.edge * 0.62)
    v = s.groove
    lay(c, "#43271a", v * 0.82)
    lay(c, "#5f8f7a", ss(0.25, 0.7, v) * (1 - ss(0.75, 1.0, v)) * ss(-0.05, 0.35, s.n2) * 0.45)
    r = 0.36 + 0.10 * s.n2 - 0.06 * s.edge + 0.35 * v
    m = 0.88 - 0.55 * v
    if s.name == "door":          # the gold tooth shines out of the shade
        c = np.clip(c * 1.22 + 0.03, 0, 1)
        m = m * 0.75
    return c, r, m


def inner(s):
    """The bare drum under the plates: scorched, cracked, the fire shining through."""
    c = ramp(s.n1 * 0.6 + s.n2 * 0.6 + 0.5, (0.1, "#221a22"), (0.5, "#33252a"), (0.9, "#453030"))
    Q = s.P + 0.16 * np.stack([fbm(s.P, 1.6, 1.6, 1.6, 21 + a, 3, 0.55) for a in range(3)], 1)
    d, who = cells(Q.astype(F4), 0.92, 0.92, 5)
    c *= (0.86 + 0.30 * who)[:, None]
    wide = 0.016 + 0.034 * ss(-0.35, 0.45, s.n1 + 0.7 * s.n2)
    core = 1 - ss(wide * 0.35, wide, d)
    lip = (1 - ss(wide, wide + 0.10, d)) * (1 - core)
    halo = np.exp(-d / 0.13)
    lay(c, "#6d3626", halo * 0.75)
    lay(c, "#8d8088", lip * ss(-0.1, 0.4, s.n3) * 0.35)
    lay(c, "#ff9a3c", core * 0.9)
    s.rise -= (0.050 * core - 0.010 * lip) * s.m[:, INNER]
    e = np.zeros((s.n, 3), F4)
    e += hx("#ff6a1c") * (halo ** 1.6 * 0.34)[:, None]
    lay(e, "#ff7a22", core)
    lay(e, "#ffd27a", ss(0.45, 1.0, core) * ss(0.028, 0.050, wide))
    if s.name == "foot":            # a bed of embers behind the spokes of the hotplate
        lay(c, "#7a2a18", 0.6)
        f = np.clip(0.5 + 0.7 * s.n3 + 0.4 * s.n2, 0, 1)
        e = np.maximum(e, ramp(f, (0.0, "#8a1c04"), (0.55, "#e8480c"), (1.0, "#ff9a34")) * (0.55 + 0.45 * ss(0.03, 0.10, s.z))[:, None])
    # crumbled patches where embers show
    r = 0.86 - 0.2 * lip
    m = np.full(s.n, 0.10, F4)
    return c, r, m, e


def teeth(s):
    # towards the gum (the end that sits in the iron) brown, clean at the tip: read off how open it stands
    root = 1 - ss(0.35, 0.95, s.a1 * 0.5 + s.a2 * 0.6)
    c = ramp(root + 0.10 * s.nv, (0.0, "#f4e9d3"), (0.35, "#ead3a4"), (0.7, "#c6995a"), (1.0, "#73492a"))
    c *= (1 + 0.05 * s.n2 + 0.05 * s.nv)[:, None]
    lay(c, "#fffaf0", s.edge * 0.55)
    lay(c, "#7a5230", s.groove * 0.55)
    # a few chips along the edges down to the iron, hairline cracks in the enamel
    f = 0.80 * fbm(s.P, 1.5, 1.5, 1.5, 31, 3, 0.6) + 0.16 * np.clip(s.k, 0, 3)
    ch = ss(0.60, 0.64, f)
    lay(c, "#c7a56c", ss(0.50, 0.62, f) * 0.6)
    lay(c, "#4a3a38", ch * 0.9)
    d, _ = cells((s.P + 0.05 * s.n3[:, None]).astype(F4), 2.3, 1.0, 9)
    lay(c, "#8a6238", (1 - ss(0.004, 0.016, d)) * ss(0.0, 0.3, s.n1 + 0.5 * s.n2) * 0.42)
    s.rise -= 0.012 * ch * s.m[:, ENAMEL]
    r = 0.30 + 0.45 * ch + 0.2 * root
    return c, r, np.zeros(s.n, F4)


def blued(s):
    """Steel with the colours heat leaves: straw next to the fire, then purple, blue, and grey away from it."""
    t = np.clip(s.g * 1.5 + 0.12 * s.n2 + 0.05, 0, 1)
    if s.name == "fist":            # he has held them in the fire
        t = np.clip(ss(2.75, 0.35, np.linalg.norm(s.P - np.asarray(POTTOM, F4), axis=1)) * 0.86 + 0.13 * s.n2, 0, 1)
    c = ramp(t, (0.0, "#4b5164"), (0.18, "#465a86"), (0.36, "#54539a"), (0.52, "#7c4f86"), (0.68, "#a1684f"), (0.85, "#b98d4e"), (1.0, "#8b6a45"))
    grey = ramp(s.z / s.H, (0.0, "#444558"), (1.0, "#5c5a6c"))
    c = c * 0.62 + grey * 0.38
    c *= (1 + 0.16 * s.n2 + 0.05 * s.n3)[:, None]
    toplight(c, s, 0.18)
    lay(c, "#aeb4c6", s.edge * 0.60)
    lay(c, "#1a1622", s.groove * 0.75)
    r = 0.42 + 0.10 * s.n2 - 0.08 * s.edge + 0.3 * s.groove
    return c, r, 0.66 - 0.3 * s.groove


def green(s):
    """Enamel of the loose plates: deep pine green, chipped at the edges down to iron and rust."""
    c = ramp(s.z / s.H, (0.0, "#25453f"), (0.35, "#2f574b"), (0.75, "#3f6d59"), (1.0, "#4b7a62"))
    lay(c, "#2b5563", ss(0.05, 0.5, s.n1) * 0.45)
    lay(c, "#56673e", ss(0.05, 0.5, -s.n1) * 0.40)
    c *= (1 + 0.17 * s.n2 + 0.05 * s.n3)[:, None]
    toplight(c, s, 0.20)
    lay(c, "#132b2a", s.groove * 0.75)
    lay(c, "#92c0a4", s.edge * 0.45)
    r = 0.38 + 0.10 * s.n2 + 0.3 * s.groove
    m = np.full(s.n, 0.05, F4)
    # chips
    e = s.soft(ss(1.5, 8.0, s.k), 0.045 * s.ppm + 0.6)
    f = fbm(s.P, 1.9, 1.9, 1.9, 41, 4, 0.60) * 0.95 + 1.05 * e - 0.34
    f = f - 0.25 * s.groove
    ch = ss(0.00, 0.045, f)
    ring = ss(-0.10, 0.0, f) * (1 - ch)
    lay(c, "#cfe0c8", ss(-0.05, 0.0, f) * (1 - ch) * 0.35)
    ic = ramp(np.clip(0.5 + s.n3, 0, 1), (0.0, "#33303c"), (0.6, "#5a5360"), (1.0, "#7a5648"))
    lay(ic, "#8e4c2c", ss(0.0, 0.5, s.n2 + 0.3) * 0.55)
    lay(ic, "#a59ca4", s.edge * 0.5)
    lay(c, ic, ch)
    # rust weeping from the chips
    run = s.drip(ch * ss(-0.1, 0.35, s.nv), 0.55) * (1 - ch)
    lay(c, "#7c4229", run * 0.55)
    s.rise -= 0.016 * ch * s.m[:, GREEN]
    r = r + (0.70 - r) * ch + 0.25 * run
    m = m + (0.35 - m) * ch
    return c, r, m


def snow(s):
    c = ramp(np.clip(0.55 + 0.45 * s.up + 0.10 * s.n2, 0, 1), (0.0, "#879dd4"), (0.45, "#b4c2e8"), (0.8, "#d0d8f0"), (1.0, "#dde2f2"))
    lay(c, "#9db2e4", ss(0.0, 6.0, -s.k) * 0.5)
    s.rise += (0.020 * s.n2 + 0.008 * s.n3) * s.m[:, SNOW]
    return c, np.full(s.n, 0.82, F4), np.zeros(s.n, F4)


def ash(s):
    """Iron white with ash: his brows."""
    c = ramp(np.clip(0.6 + 0.5 * s.n2, 0, 1), (0.0, "#9d958f"), (1.0, "#d2cac0"))
    toplight(c, s, 0.16)
    lay(c, "#f3ede2", s.edge * 0.7)
    lay(c, "#3a333c", s.groove * 0.8)
    return c, np.full(s.n, 0.9, F4), np.zeros(s.n, F4)


def coal(s):
    """The lit end of the cigar: ember under a crust of ash."""
    Q = s.P + 0.05 * np.stack([fbm(s.P, 4.0, 4.0, 4.0, 51 + a, 2, 0.5) for a in range(3)], 1)
    d, who = cells(Q.astype(F4), 5.2, 0.95, 8)
    hot = 1 - ss(0.006, 0.040, d)
    c = ramp(who, (0.0, "#3a2a2a"), (0.6, "#6a5a58"), (1.0, "#a2948e"))
    lay(c, "#ff8a2e", hot * 0.8)
    e = hx("#a01c04") * (0.22 + 0.30 * (who < 0.45))[:, None]
    lay(e, "#c8420c", hot)
    return c, np.full(s.n, 0.95, F4), np.zeros(s.n, F4), e


def fire(s):
    f = np.clip(0.55 + 0.9 * s.n3 + 0.5 * s.n2, 0, 1)
    c = ramp(f, (0.0, "#7a1c0a"), (1.0, "#ffb050"))
    e = ramp(f, (0.0, "#c02c06"), (0.5, "#ff7a22"), (1.0, "#ffce70"))
    return c, np.full(s.n, 1.0, F4), np.zeros(s.n, F4), e


PAINT = {IRON: iron, BRASS: brass, INNER: inner, ENAMEL: teeth, BLUED: blued, SNOW: snow, ASH: ash, COAL: coal, FIRE: fire, GREEN: green}


# ------------------------------------------------------------------ what is special about each creature
def hot_places(s):
    """Where smoke has blackened him and the seams glow: (soot 0..1, seam heat 0..1)."""
    if s.pre == "boss":
        mouth, el, er = (0.0, -3.75, 5.30), (1.27, -3.45, 7.46), (-1.25, -3.45, 7.40)
        near = np.maximum(s.near(mouth, 2.9) * 1.1, np.maximum(s.near(el, 1.5), s.near(er, 1.4)))
        near *= 1 - 0.85 * ss(4.05, 3.45, s.z)          # smoke rises: under the lip the iron stays clean
        vent = s.near((0, 3.8, 6.2), 2.0)
        top = ss(12.0, 13.6, s.z)
        return near, vent, top
    k = 1 / s.U
    near = np.maximum(s.near((0, -0.29 * k, 0.30 * k), 0.26 * k), np.maximum(s.near((0.113 * k, -0.24 * k, 0.503 * k), 0.13 * k), s.near((-0.109 * k, -0.24 * k, 0.498 * k), 0.12 * k)))
    vent = s.near((0, 0.30 * k, 0.345 * k), 0.16 * k)
    top = ss(0.80 * k, 0.90 * k, s.z)
    return near, vent, top


DUST = {"crown": 1.0, "lid": 0.8, "Plate09": 1.0, "upperarm": 0.5, "fist": 0.9, "foot": 0.9, "facework": 0.55, "nose": 0.0, "browL": 0.0, "browR": 0.0, "chimney": 0.5, "Plate07": 0.7, "forearm": 0.4, "shin": 0.35,
        "top": 0.9, "leg": 0.55, "brows": 0.0, "pipe": 0.9}


def paint(s):
    c, r, m = np.zeros((s.n, 3), F4), np.zeros(s.n, F4), np.zeros(s.n, F4)
    e = np.zeros((s.n, 3), F4)
    near, vent, top = hot_places(s)
    smoke = s.drip(ss(0.10, 0.45, s.g), 1.3, up=True)
    black = np.clip(0.75 * ss(0.12, 0.60, s.g + 0.18 * s.n2) + 0.60 * smoke * ss(-0.5, 0.3, s.nv) + 0.45 * ss(0.25, 0.9, near + 0.25 * s.n2) + 0.5 * ss(0.3, 0.9, vent + 0.2 * s.n2) + 0.7 * top * ss(-0.3, 0.3, s.n2), 0, 0.92)
    for k in range(11):
        w = s.m[:, k]
        if k == COAL and s.pre == "cinder":
            continue
        if w.max() < 0.004:
            continue
        if k == SOOT:
            pc, pr, pm = iron(s)
            soot(s, pc, pr, pm, np.full(s.n, 0.92, F4))
            pe = None
        else:
            out = PAINT[k](s)
            pc, pr, pm = out[:3]
            pe = out[3] if len(out) > 3 else None
            f = {IRON: 1.0, BRASS: 0.45, BLUED: 0.55, GREEN: 0.5, ENAMEL: 0.22, ASH: 0.25}.get(k, 0.0)
            if f:
                soot(s, pc, pr, pm, black * f)
        c += pc * w[:, None]
        r += pr * w
        m += pm * w
        if pe is not None:
            e += pe * w[:, None]
    # snow and ash that has settled on what faces the sky
    d = DUST.get(s.name, 0.0)
    if d:
        lies = ss(0.62, 0.86, s.up + 0.18 * s.n2 + 0.05 * s.n3) * ss(0.30, 0.75, s.a2 + 0.2 * s.n2) * (1 - ss(0.05, 0.3, s.g))
        if s.name in ("foot", "leg"):
            low = 0.9 if s.pre == "boss" else 0.55
            lies = np.maximum(lies * 0.85, ss(low, 0.0, s.z + 0.30 * s.n2 + 0.08 * s.n3) * 0.85)
        if s.name == "foot":
            lies = lies * ss(-0.75, -0.35, s.up)
        lies = np.clip(lies * d, 0, 1) * (1 - s.ball) * (1 - s.m[:, SNOW]) * (1 - 0.8 * s.m[:, BRASS])
        full = ss(0.42, 0.62, lies)
        lay(c, "#8ea2cf", ss(0.05, 0.50, lies) * 0.45)
        lay(c, ramp(np.clip(s.up, 0, 1), (0.3, "#a9b8e2"), (0.9, "#d6dcf1")), full * 0.94)
        r += (0.85 - r) * full
        m *= 1 - full
        s.rise += 0.045 * full
    # the seams near the fire glow
    seam = ss(0.55, 0.95, s.groove) * ss(0.15, 0.55, near + 0.8 * vent + 0.12 * s.n2) * (1 - s.m[:, INNER]) * (1 - s.m[:, ENAMEL])
    e += hx("#ff5a14") * (seam * 0.65)[:, None]
    # light of the fire on what stands round it
    lit = np.clip(s.g, 0, 1) ** 1.15
    e += (hx("#ff7a2a") * (0.22 + 0.9 * c)) * (lit * 0.75)[:, None] * (1 - np.clip(e.max(1), 0, 1))[:, None]
    # soft shade in the colour itself, cool
    a = 1 - (1 - np.clip(s.ao, 0, 1)) * 0.55
    c *= np.stack([a ** 1.12, a ** 1.06, a ** 0.88], 1)
    return np.clip(c, 0, 1), np.clip(r, 0.08, 1), np.clip(m, 0, 1), np.clip(e, 0, 1)


def normals(s):
    """The dense casting's normals with the paint's own relief on top."""
    grain = 0.0030 * s.n3 + 0.0060 * s.n2 * (1 - s.m[:, ENAMEL])
    h = s.rise + grain * (1 - s.m[:, SNOW])
    d = slopes(s.px.astype(np.int64), s.size, s.lut, h.astype(np.float64)) * s.ppm
    z = np.maximum(s.nt[:, 2:], 0.05)
    x = s.nt[:, :2] / z - np.clip(d, -1.2, 1.2)
    n = np.concatenate([x, np.ones((s.n, 1), F4)], 1)
    return n / np.linalg.norm(n, axis=1, keepdims=True)


def main(pre, only=None):
    t0 = time.time()
    K = mk.KIND[pre]()
    _, meta = mk.load_geo(K)
    ppm = meta["ppm"] if "ppm" in meta else meta["px"]
    N = K.size
    d = np.load(f"{WORK}\\{pre}_bake.npz", allow_pickle=False)
    base = np.zeros((N, N, 3), F4)
    nrm, orm, emi = np.zeros((N, N, 3), np.uint8), np.zeros((N, N, 3), np.uint8), np.zeros((N, N, 3), np.uint8)
    mask = np.zeros((N, N), bool)
    q = lambda x: (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
    for name in json.loads(str(d["names"])):
        if only and name not in only:
            continue
        s = Part(d, name, K, ppm)
        c, r, m, e = paint(s)
        n = normals(s)
        y, x = s.px // N, s.px % N
        base[y, x] = c
        mask[y, x] = True
        nrm[y, x] = q(n * 0.5 + 0.5)
        orm[y, x] = q(np.stack([1 - (1 - np.clip(s.ao, 0, 1)) * 0.80, r, m], 1))
        emi[y, x] = q(e)
    print(f"painted in {time.time() - t0:.0f} s", flush=True)
    # noise into strokes
    b = brush(base, mask, 3 if pre == "boss" else 2, 6.0)
    base = base * 0.35 + b * 0.65
    # carry the islands' colours outwards, so that nothing bleeds in from afar
    iy, ix = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True).astype(np.int32)
    kb = 0
    for img, key, qual, sub in ((q(base), "base", 91, 1), (nrm, "normal", 90, 0), (orm, "orm", 87, 0), (emi, "emissive", 88, 1)):
        img = img[iy, ix][::-1]
        p = f"{WORK}\\{pre}_{key}.jpg"
        Image.fromarray(img).save(p, quality=qual, subsampling=sub, optimize=True)
        import os
        kb += os.path.getsize(p)
        print(key, os.path.getsize(p) // 1024, "KB", end="  ")
    print(f"\nall {kb / 1e6:.2f} MB, {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2].split(",") if len(sys.argv) > 2 else None)
