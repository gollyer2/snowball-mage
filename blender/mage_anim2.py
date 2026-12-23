"""The second set of the mage's clips: skating, the snow step, big throws, casts, landings, tricks.
Same controls and curves as mage_anim.py; mage_more.py puts them into the model file."""
import sys, math
sys.path.insert(0, r"D:\snowball-mage\blender")
from mage_lib import TAU
from mage_pose import REST, Keys, vec
from mage_anim import STAND, FEET, cyc, syc, tremble, plant, fall

S0 = {k: v for k, v in STAND.items()}
STILL = dict(hx=0, hy=0, hz=-0.022, hyaw=0, hpit=1, hrol=0, syaw=0, spit=1, srol=0, cyaw=0, cpit=-0.5, crol=0, hdyaw=-3, hdpit=1.5, hdrol=0,
             Lx=0.152, Ly=0.030, Lz=0, Lp=0, Lw=5, Rx=-0.146, Ry=-0.018, Rz=0, Rp=0, Rw=9, **vec("lw", 0.405, -0.110, 0.742), lfl=2, lcu=12, lth=6, slu=1, sru=1,
             **vec("rg", -0.518, -0.250, 0.955), **vec("ra", -0.02, 0.0, 1.0), rsl=0)
AIRY = dict(Lx=0.150, Ly=-0.105, Lz=0.115, Lp=26, Rx=-0.140, Ry=0.095, Rz=0.110, Rp=40, hz=0.0, hpit=9, spit=4, cpit=3, hdpit=12, **vec("lw", 0.545, -0.090, 1.215), lfl=-18, lcu=-6, lth=-10,
            **vec("rg", -0.555, -0.150, 1.150), **vec("ra", -0.15, 0.36, 0.93), rsl=0.05, slu=8, sru=8)
OUT_L = dict(lpx=0.15, lpy=0.70, lpz=-0.70)
OUT_R = dict(rpx=-0.2, rpy=0.70, rpz=-0.70)

# ---------------------------------------------------------------- skating

K_T = 1.05
# phase, x, y, clearance, heel up, toes out: set down, glide, push out to the side, lift, swing in behind
_k_rows = [(0.00, 0.050, -0.070, 0.0, 0, 4), (0.14, 0.055, -0.045, 0.0, 0, 5), (0.30, 0.130, 0.010, 0.0, 0, 16), (0.45, 0.330, 0.120, 0.0, 4, 34), (0.53, 0.390, 0.185, 0.012, 24, 40),
           (0.66, 0.300, 0.335, 0.120, 56, 26), (0.80, 0.140, 0.270, 0.130, 46, 9), (0.92, 0.060, 0.030, 0.050, 12, 3)]


def _skate_keys():
    k = []
    for s, sg, o in (("L", 1, 0.0), ("R", -1, 0.5)):
        for r in _k_rows:
            k.append((((r[0] + o) % 1) * K_T, {s + "x": r[1] * sg, s + "y": r[2], s + "z": r[3], s + "p": r[4], s + "w": r[5]}))
    k += [(0.00 * K_T, vec("lw", 0.555, 0.190, 1.000)), (0.25 * K_T, vec("lw", 0.470, -0.060, 0.800)), (0.50 * K_T, vec("lw", 0.190, -0.390, 1.040)), (0.75 * K_T, vec("lw", 0.440, -0.130, 0.800))]
    return k


_skate = Keys(_skate_keys(), loop=K_T, smooth=["Lx", "Ly", "Lp", "Lw", "Rx", "Ry", "Rp", "Rw", "lwx", "lwy", "lwz"])


def skate(t):
    p = t / K_T
    c = _skate(t)
    w, wl = syc(p + 0.05), syc(p - 0.03)                            # over the gliding leg
    up = cyc(2 * (p - 0.05))
    c.update(hx=0.078 * w, hy=0.055, hz=-0.150 + 0.026 * up, hrol=6.5 * w, hyaw=9 * syc(p + 0.02), hpit=27 - 2 * up,
             srol=-2.0 * wl, spit=9, syaw=-3 * w, crol=-3.0 * wl, cpit=6 + 1.5 * cyc(2 * (p - 0.12)), cyaw=-13 * cyc(p - 0.02), hdpit=3 + 1.5 * up, hdyaw=3 * w, hdrol=-3.0 * wl,
             lfl=-8 + 10 * syc(p - 0.1), lcu=22, lth=8, lpx=0.40, lpy=0.75, lpz=-0.35, slu=4 * up, sru=0,
             rsp=0.8, ras=0.2, rfl=1, rsl=0.04, **vec("rg", -0.455, 0.070 + 0.03 * cyc(p), 0.770 + 0.012 * up), **vec("ra", -0.30 + 0.07 * w, 0.86, -0.40 + 0.05 * up), rpx=-0.55, rpy=0.65, rpz=0.35)
    return c


_skid = Keys([
    (0.00, dict(hz=-0.100, hy=0.0, hpit=14, hyaw=-10, hrol=0, syaw=0, cyaw=0, spit=5, cpit=3, crol=0, hdyaw=0, hdpit=4, Lx=0.110, Ly=-0.090, Lz=0, Lp=0, Lw=0, Rx=-0.120, Ry=0.120, Rz=0, Rp=10, Rw=10, **vec("lw", 0.420, -0.100, 0.900), lfl=-6, **vec("rg", -0.500, 0.0, 0.900), **vec("ra", -0.30, 0.60, 0.60))),
    (0.075, dict(hz=-0.190, hy=0.120, hx=-0.020, hpit=2, hyaw=-62, hrol=-15, syaw=16, cyaw=24, spit=6, cpit=5, crol=6, hdyaw=-8, hdpit=6, Lx=0.080, Ly=-0.250, Lz=0, Lp=0, Lw=-64, Rx=-0.120, Ry=-0.020, Rz=0, Rp=0, Rw=66, **vec("lw", 0.300, -0.360, 1.060), lfl=-26, **vec("rg", -0.560, 0.190, 1.120), **vec("ra", -0.72, 0.38, 0.58))),
    (0.190, dict(hz=-0.205, hy=0.125, hyaw=-66, hrol=-16, syaw=17, cyaw=26, hdyaw=-6, hdpit=4, **vec("lw", 0.310, -0.350, 1.020), lfl=-14)),
    (0.310, dict(hz=-0.165, hy=0.080, hyaw=-50, hrol=-8, syaw=12, cyaw=18, crol=2, Lx=0.100, Ly=-0.180, Lz=0, Lw=-48, Rx=-0.130, Ry=0.0, Rz=0, Rw=52, **vec("rg", -0.550, 0.020, 1.000), **vec("ra", -0.35, 0.20, 0.90))),
    (0.440, dict(hz=-0.050, hy=0.015, hyaw=-14, hrol=0, syaw=3, cyaw=4, Lx=0.140, Ly=-0.010, Lz=0.0, Lw=-6, Rx=-0.140, Ry=0.0, Rz=0.0, Rw=18, Rp=0, **vec("lw", 0.410, -0.190, 0.830))),
    (0.560, {**STILL}),
], base=dict(Lk=6, Rk=6, rsp=1, ras=0.2, lcu=6, **OUT_L, **OUT_R), drag=dict(hdpit=0.02, lfl=0.03))

# ---------------------------------------------------------------- the snow step and the jumps

_whirl = Keys([
    (0.00, dict(hz=-0.110, hy=0.0, hpit=10, spit=6, cpit=9, cyaw=0, hdpit=12, Lx=0.080, Ly=-0.060, Lz=0.020, Lp=30, Rx=-0.080, Ry=0.080, Rz=0.050, Rp=44, **vec("lw", 0.080, -0.330, 1.060), lfl=6, lcu=30, **vec("rg", -0.190, -0.360, 1.120), **vec("ra", 0.12, -0.05, 1.0), rsl=0.05, slu=6, sru=6)),
    (0.090, dict(hz=0.030, hpit=2, spit=-2, cpit=-7, cyaw=6, hdpit=-4, Lx=0.070, Ly=0.0, Lz=0.0, Lp=48, Rx=-0.080, Ry=0.060, Rz=0.060, Rp=58, **vec("lw", 0.500, -0.060, 1.230), lfl=-24, lcu=-4, **vec("rg", -0.550, -0.120, 1.200), **vec("ra", -0.78, -0.05, 0.62), rsl=0.05, slu=14, sru=12)),
    (0.190, dict(hz=-0.020, hpit=4, spit=0, cpit=-3, cyaw=2, hdpit=0, Lx=0.100, Ly=-0.150, Lz=0.030, Lp=6, Rx=-0.110, Ry=0.200, Rz=0.0, Rp=44, **vec("lw", 0.595, 0.060, 1.190), lfl=-20, **vec("rg", -0.590, 0.070, 1.130), **vec("ra", -0.90, 0.30, 0.30))),
    (0.290, dict(hz=-0.160, hpit=17, spit=7, cpit=5, cyaw=-6, hdpit=5, Lx=0.120, Ly=-0.250, Lz=0.0, Lp=0, Rx=-0.120, Ry=0.300, Rz=0.0, Rp=50, **vec("lw", 0.520, 0.120, 0.980), lfl=4, lcu=8, **vec("rg", -0.555, 0.130, 0.960), **vec("ra", -0.62, 0.70, 0.32), rsl=0, slu=2, sru=2)),
    (0.380, dict(hz=-0.140, hpit=16, Ly=-0.230, Ry=0.290)),
    (0.560, {**STILL, "hz": -0.050, "hpit": 7, "Ly": -0.060, "Ry": 0.080, "Rp": 14}),
], base=dict(rsp=1, ras=0.3, Lw=6, Rw=10, **OUT_L, **OUT_R), drag=dict(hdpit=0.02, lfl=0.03))

_twirl = Keys([
    (0.00, dict(hz=-0.050, hpit=8, spit=5, cpit=6, hdpit=6, Lx=0.110, Ly=0.0, Lz=0.050, Lp=30, Rx=-0.110, Ry=0.050, Rz=0.060, Rp=44, **vec("lw", 0.300, -0.300, 0.900), lfl=0, lcu=20, **vec("rg", -0.360, -0.330, 0.980), **vec("ra", -0.10, -0.10, 1.0), rsl=0.0, slu=0, sru=0)),
    (0.090, dict(hz=0.050, hpit=0, spit=-4, cpit=-8, hdpit=-13, Lx=0.045, Ly=0.030, Lz=0.030, Lp=62, Rx=-0.060, Ry=-0.050, Rz=0.250, Rp=42, **vec("lw", 0.150, -0.110, 1.490), lfl=-28, lcu=-6, **vec("rg", -0.200, -0.170, 1.440), **vec("ra", 0.10, 0.02, 1.0), rsl=0.24, slu=22, sru=22)),
    (0.300, dict(hz=0.055, hdpit=-15, Lx=0.045, Ly=0.040, Lz=0.030, Lp=64, Rx=-0.060, Ry=-0.040, Rz=0.260, Rp=44, **vec("lw", 0.160, -0.100, 1.500), **vec("rg", -0.205, -0.160, 1.450))),
    (0.400, dict(hz=0.030, hpit=4, spit=0, cpit=-4, hdpit=-4, **vec("lw", 0.420, -0.080, 1.440), lfl=-20, **vec("rg", -0.450, -0.120, 1.380), **vec("ra", -0.40, 0.10, 0.90), rsl=0.12, Rz=0.200, Lz=0.060)),
    (0.600, {**AIRY}),
], base=dict(rsp=1, ras=0.4, Lw=4, Rw=6, Lt=0.3, Rt=0.3, lpx=0.55, lpy=0.45, lpz=-0.55, rpx=-0.55, rpy=0.45, rpz=-0.55), drag=dict(hdpit=0.02, lfl=0.03))

_stomp = Keys([
    (0.00, dict(hz=-0.020, hy=0.0, hx=0, hpit=8, spit=4, cpit=0, hyaw=0, cyaw=0, hdpit=14, hdyaw=0, Lx=0.170, Ly=-0.070, Lz=0.0, Lp=20, Lw=10, Rx=-0.160, Ry=0.090, Rz=0.0, Rp=34, Rw=10, lsp=1, **vec("lw", 0.500, -0.150, 1.300), lfl=-20, lcu=10, lth=0, **vec("rg", -0.550, -0.080, 1.280), **vec("ra", -0.50, 0.40, 0.76), slu=14, sru=12)),
    (0.045, dict(hz=-0.300, hy=0.040, hpit=34, spit=14, cpit=10, hyaw=8, cyaw=10, hdpit=30, Lx=0.200, Ly=-0.190, Lp=0, Lw=16, Rx=-0.170, Ry=0.200, Rp=46, Rw=12, lsp=0, **vec("lw", 0.200, -0.390, 0.150), lfl=0, lcu=74, lth=34, **vec("rg", -0.560, 0.120, 0.840), **vec("ra", -0.80, 0.50, 0.34), slu=-4, sru=2)),
    (0.095, dict(hz=-0.350, hy=0.045, hpit=38, spit=15, cpit=11, hdpit=32, Rp=54, **vec("lw", 0.195, -0.400, 0.125), **vec("rg", -0.560, 0.140, 0.790), **vec("ra", -0.80, 0.52, 0.28))),
    (0.250, dict(hz=-0.340, hy=0.040, hpit=36, spit=14, cpit=8, hyaw=8, cyaw=10, hdpit=18, hdyaw=0, **vec("lw", 0.195, -0.400, 0.128), **vec("rg", -0.565, 0.130, 0.820))),
    (0.400, dict(hz=-0.325, hpit=31, spit=11, cpit=3, hyaw=6, cyaw=8, hdpit=-4, hdyaw=5, Lp=0, Rp=52, lsp=0, **vec("lw", 0.200, -0.390, 0.140), lcu=66, **vec("rg", -0.560, 0.080, 0.850), **vec("ra", -0.66, 0.40, 0.62))),
    (0.560, dict(hz=-0.190, hy=0.020, hpit=20, spit=8, cpit=3, hyaw=2, cyaw=3, hdpit=2, Lx=0.180, Ly=-0.120, Lz=0.0, Rx=-0.160, Ry=0.120, Rz=0.0, Rp=36, lsp=0.6, **vec("lw", 0.330, -0.330, 0.560), lcu=30, lth=12, **vec("rg", -0.545, -0.140, 0.930), **vec("ra", -0.30, 0.14, 0.94))),
    (0.820, {**STILL, "lsp": 1, "Lw": 5, "Rw": 9}),
], base=dict(rsp=0.4, ras=0, Lk=10, Rk=10, lpx=0.45, lpy=0.60, lpz=-0.30, **OUT_R), drag=dict(hdpit=0.02))


def dive(t):
    T = 0.40
    p = t / T
    f = syc(p)
    c = dict(REST)
    c.update(hz=0.010 * f, hpit=10, spit=5, cpit=4, hdpit=26, hrol=1.5 * syc(p + 0.2), Lx=0.130, Ly=-0.110 + 0.012 * f, Lz=0.205, Lp=24, Lw=6, Lt=0.3, Rx=-0.125, Ry=0.020, Rz=0.175 + 0.012 * f, Rp=44, Rw=6, Rt=0.3,
             rsp=0.8, ras=0.3, **vec("rg", -0.120, -0.430, 1.290 + 0.006 * f), **vec("ra", -0.16 + 0.02 * f, 0.02, 1.0), rsl=-0.10, lgr=1, lgd=-0.165, rtw=30, slu=10, sru=10, rpx=-0.80, rpy=0.30, rpz=-0.45, lpx=0.80, lpy=0.30, lpz=-0.45)
    return c


def swing(t):
    T = 1.0
    p = t / T
    s = syc(p)
    c = dict(REST)
    c.update(hz=0.0, hy=0.050, hpit=-10 + 3 * s, spit=-5, cpit=-7, hdpit=-2, hrol=3 * syc(p + 0.1), hyaw=6, cyaw=-8, crol=-5, lsp=1, **vec("lw", 0.110, -0.150, 1.505), lfl=0, lcu=82, lth=44, slu=26, lpx=0.7, lpy=0.4, lpz=-0.3,
             rsp=1, ras=0.3, **vec("rg", -0.530, 0.080 + 0.03 * s, 0.940), **vec("ra", -0.35, 0.80, 0.48 + 0.06 * s), rfl=1, rpx=-0.55, rpy=0.65, rpz=0.35,
             Lx=0.110, Ly=0.170 + 0.05 * s, Lz=0.140, Lp=52, Lw=4, Lt=0.2, Rx=-0.110, Ry=0.270 + 0.05 * syc(p - 0.12), Rz=0.230, Rp=66, Rw=4, Rt=0.2)
    return c


# ---------------------------------------------------------------- the big throw: carried on one hand, drawn back, hurled

def carry(t):
    T = 1.60
    p = t / T
    s, sl = syc(p), syc(p - 0.1)
    z = lambda k, q: tremble(t, T, k, q)
    c = dict(REST)
    c.update(Lx=0.200, Ly=-0.050, Lw=16, Lk=10, Rx=-0.190, Ry=0.070, Rw=20, Rk=10, hx=0.014 * syc(p + 0.2), hy=-0.010, hz=-0.075 + 0.014 * s, hpit=-2, hyaw=-4, hrol=1.2 * syc(p + 0.3),
             spit=-3, srol=2, cpit=-7 - 1.4 * sl + z(0.3, 4), cyaw=4, crol=-4 + 1.0 * syc(p + 0.2), hdpit=-7 - 2 * sl, hdyaw=-3, hdrol=2 + z(0.5, 8), slu=24 + 2 * sl, sru=8,
             lsp=1, **vec("lw", 0.175 + z(0.002, 1), -0.070, 1.490 + 0.012 * sl + z(0.0025, 2)), lfl=-64 + z(1.4, 3), lcu=-8, lth=-14, lpx=0.80, lpy=0.25, lpz=-0.45,
             rsp=1, ras=0.4, **vec("rg", -0.400, -0.330, 1.200 + 0.014 * sl), **vec("ra", 0.26 + 0.03 * s, -0.10 + 0.02 * sl, 0.96), rsl=0.10, rpx=-0.60, rpy=0.40, rpz=-0.60)
    return c


WIND = dict(hx=-0.010, hy=0.075, hz=-0.120, hyaw=-36, hpit=-4, hrol=-3, syaw=-8, spit=-5, srol=0, cyaw=-18, cpit=-11, crol=-4, hdyaw=-4, hdpit=-7, hdrol=-5, Lx=0.110, Ly=-0.250, Lz=0.0, Lp=0, Lw=-4, Rx=-0.170, Ry=0.250, Rz=0.0, Rp=0, Rw=52, Lk=4, Rk=10,
            lsp=0, **vec("lw", 0.110, -0.440, 1.270), lfl=-6, lcu=2, lth=-6, slu=10, sru=16, rsp=0, ras=0, **vec("rg", -0.350, 0.300, 1.290), **vec("ra", -0.10, 0.66, 0.75), rsl=0.08, rtw=0, rpx=-0.75, rpy=0.25, rpz=-0.45, lpx=0.65, lpy=0.20, lpz=-0.55)


def wind(t):
    T = 0.80
    p = t / T
    z = lambda k, q: tremble(t, T, k, q)
    c = {**REST, **WIND}
    c["hz"] += 0.008 * syc(p) + z(0.0022, 1)
    c["hy"] += 0.006 * syc(p + 0.2)
    c["cpit"] += z(0.8, 2) - 1.2 * syc(p - 0.1)
    c["hdpit"] += z(0.6, 3)
    c["rgx"] += z(0.003, 4)
    c["rgz"] += 0.010 * syc(p - 0.1) + z(0.004, 5)
    c["ray"] += z(0.012, 6)
    c["lwz"] += z(0.003, 7) + 0.006 * syc(p - 0.15)
    return c


_hurl = Keys([
    (0.00, {**WIND}),
    (0.060, dict(hy=0.030, hz=-0.135, hyaw=-12, hpit=4, syaw=-10, cyaw=-22, cpit=-10, hdyaw=-2, hdpit=-4, **vec("lw", 0.260, -0.400, 1.120), **vec("rg", -0.400, 0.170, 1.400), **vec("ra", -0.06, 0.60, 0.80), Rp=26)),
    (0.115, dict(hy=-0.040, hz=-0.090, hyaw=16, hpit=13, hrol=2, syaw=7, spit=4, cyaw=8, cpit=4, crol=2, hdyaw=0, hdpit=0, hdrol=0, **vec("lw", 0.430, -0.060, 0.950), lfl=10, **vec("rg", -0.340, -0.330, 1.370), **vec("ra", 0.04, -0.52, 0.85), Ry=0.230, Rz=0.010, Rp=52, Rw=30)),
    (0.180, dict(hy=-0.070, hz=-0.130, hyaw=32, hpit=23, syaw=13, spit=11, cyaw=17, cpit=12, hdyaw=4, hdpit=9, **vec("lw", 0.500, 0.160, 0.960), **vec("rg", -0.190, -0.450, 1.010), **vec("ra", 0.36, -0.90, 0.10), Rx=-0.130, Ry=0.020, Rz=0.110, Rp=54, Rw=12, Lp=8)),
    (0.260, dict(hy=-0.085, hz=-0.200, hyaw=44, hpit=27, syaw=15, spit=14, cyaw=20, cpit=14, crol=4, hdyaw=9, hdpit=15, **vec("lw", 0.480, 0.300, 1.130), lfl=-10, slu=6, **vec("rg", 0.020, -0.430, 0.800), **vec("ra", 0.88, -0.42, -0.05), Rx=-0.080, Ry=-0.250, Rz=0.0, Rp=0, Rw=-6, Lx=0.130, Ly=0.060, Lp=36, Lw=10)),
    (0.390, dict(hz=-0.210, hyaw=46, hpit=26, cyaw=21, hdyaw=8, hdpit=14, **vec("lw", 0.470, 0.320, 1.100), **vec("rg", 0.040, -0.415, 0.780), **vec("ra", 0.93, -0.32, -0.03), Ly=0.060, Lp=38, Ry=-0.250)),
    (0.580, dict(hy=-0.030, hz=-0.100, hyaw=16, hpit=12, syaw=4, spit=6, cyaw=6, cpit=4, crol=0, hdyaw=2, hdpit=6, lsp=0.6, **vec("lw", 0.460, 0.040, 0.850), lfl=0, rsp=0.4, **vec("rg", -0.360, -0.440, 0.930), **vec("ra", 0.24, -0.20, 0.94), rsl=0, Ry=-0.200, Rz=0.0, Rp=0, Rw=4, Lx=0.150, Ly=0.030, Lz=0.0, Lp=16)),
    (0.800, {**STILL, "lsp": 1, "rsp": 1, "Ry": -0.090, "Lp": 0, "slu": 1, "sru": 1, "Lk": 0, "Rk": 0, "hdrol": 0}),
], drag=dict(hdpit=0.015, hy=-0.006, hyaw=-0.006))

# ---------------------------------------------------------------- casts

_summon = Keys([
    (0.00, {**STILL}),
    (0.130, dict(hz=-0.130, hy=0.010, hpit=15, spit=7, cpit=6, hdpit=10, Lx=0.180, Ly=-0.040, Rx=-0.170, Ry=0.060, Lp=0, Rp=0, **vec("lw", 0.300, -0.330, 0.800), lfl=10, lcu=40, **vec("rg", -0.400, -0.360, 0.900), **vec("ra", 0.02, -0.30, 0.95), rsl=0, slu=-4, sru=-4)),
    (0.270, dict(hz=0.020, hy=-0.010, hpit=-4, spit=-6, cpit=-14, hdpit=-28, Lp=26, Rp=30, **vec("lw", 0.330, -0.110, 1.460), lfl=-34, lcu=-8, lth=-12, **vec("rg", -0.270, -0.150, 1.480), **vec("ra", 0.06, -0.10, 1.0), rsl=0.30, slu=24, sru=24)),
    (0.460, dict(hz=0.016, hpit=-5, cpit=-15, hdpit=-30, Lp=22, Rp=26, **vec("lw", 0.350, -0.090, 1.470), **vec("rg", -0.270, -0.140, 1.490), rsl=0.32)),
    (0.560, dict(hz=-0.190, hy=-0.020, hpit=18, spit=10, cpit=10, hdpit=8, Lx=0.200, Ly=-0.090, Rx=-0.180, Ry=0.110, Lp=0, Rp=14, **vec("lw", 0.330, -0.360, 0.760), lfl=20, lcu=76, lth=36, **vec("rg", -0.420, -0.400, 0.900), **vec("ra", 0.02, -0.72, 0.66), rsl=0.10, slu=-6, sru=-6)),
    (0.690, dict(hz=-0.200, hpit=18, hdpit=4, **vec("lw", 0.335, -0.350, 0.750), **vec("rg", -0.420, -0.395, 0.890))),
    (0.950, {**STILL}),
], base=dict(rsp=1, ras=0.4, lsp=1, Lk=6, Rk=6, rpx=-0.45, rpy=0.45, rpz=-0.70), drag=dict(hdpit=0.02, lfl=0.02))

_halt = Keys([
    (0.00, {**STILL}),
    (0.070, dict(hz=-0.060, hyaw=10, cyaw=14, hpit=2, **vec("lw", 0.380, 0.020, 1.120), lfl=-30, lcu=20, **vec("rg", -0.500, -0.240, 1.060), Ly=-0.080, Ry=0.100, Lz=0.02)),
    (0.150, dict(hz=-0.140, hy=-0.020, hyaw=-18, cyaw=-22, hpit=9, spit=4, cpit=3, hdpit=3, hdyaw=0, **vec("lw", 0.180, -0.420, 1.190), lfl=-74, lcu=-12, lth=-16, slu=10, **vec("rg", -0.500, -0.060, 1.080), **vec("ra", -0.22, 0.10, 0.97), Lx=0.140, Ly=-0.240, Lz=0, Rx=-0.170, Ry=0.230, Rp=22, Rw=26)),
    (0.500, dict(hz=-0.145, hyaw=-19, cyaw=-23, **vec("lw", 0.180, -0.425, 1.190), lfl=-76, Ly=-0.240, Ry=0.230, Rp=22)),
    (0.800, {**STILL}),
], base=dict(rsp=0.6, ras=0, lsp=1, Lk=4, Rk=8), drag=dict(hdpit=0.02))


def unwind(t):
    T = 1.0
    k = min(1.0, t / 0.12) * min(1.0, (T - t) / 0.22)
    k = k * k * (3 - 2 * k)
    u = min(1.0, max(0.0, (t - 0.06) / 0.76))
    a = -TAU * 1.25 * (u * u * (3 - 2 * u))                         # backwards, like the hand of a clock that has changed its mind
    c = {**REST, **STAND, **STILL}
    s, q = math.sin(a), math.cos(a)
    m = lambda x, y: x + (y - x) * k
    c.update(hz=m(-0.022, -0.110), hpit=m(1, 6), hyaw=m(0, -7 * s), cyaw=m(0, -9 * s), crol=m(0, 5 * s), cpit=m(-0.5, 2 - 4 * q), hdpit=m(1.5, 2), hdyaw=m(-3, 5 * s), Lx=m(0.152, 0.190), Rx=m(-0.146, -0.185), Ly=m(0.030, -0.090), Ry=m(-0.018, 0.090),
             rgx=m(-0.518, -0.270 + 0.130 * s), rgy=m(-0.250, -0.400), rgz=m(0.955, 1.130 + 0.110 * q), rax=m(-0.02, 0.92 * s), ray=m(0.0, -0.30), raz=m(1.0, 0.92 * q), rsl=m(0, 0.10), rsp=1, ras=k * 0.5, rtm=0,
             lwx=m(0.405, 0.330 - 0.100 * s), lwy=m(-0.110, -0.370), lwz=m(0.742, 1.040 - 0.110 * q), lfl=m(2, -40), lcu=m(12, -6))
    return c


_sweep = Keys([
    (0.00, {**STILL}),
    (0.120, dict(hz=-0.170, hx=-0.020, hyaw=-34, syaw=-8, cyaw=-20, hpit=16, spit=8, cpit=6, hdyaw=-6, hdpit=8, Lx=0.150, Ly=-0.200, Rx=-0.170, Ry=0.190, Rp=8, Rw=30, **vec("lw", 0.090, -0.340, 0.830), lfl=0, lcu=30, **vec("rg", -0.500, 0.170, 0.760), **vec("ra", -0.55, 0.76, -0.10), sru=-4)),
    (0.210, dict(hz=-0.190, hx=0.0, hyaw=2, syaw=0, cyaw=0, hpit=20, spit=9, cpit=7, hdyaw=0, hdpit=7, Rp=26, **vec("lw", 0.300, -0.300, 0.860), **vec("rg", -0.400, -0.380, 0.780), **vec("ra", -0.30, -0.92, 0.05))),
    (0.310, dict(hz=0.010, hx=0.030, hyaw=26, syaw=9, cyaw=18, hpit=0, spit=-4, cpit=-9, crol=4, hdyaw=8, hdpit=-10, Lp=12, Rp=44, Ry=0.150, **vec("lw", 0.500, 0.020, 1.380), lfl=-30, lcu=-6, **vec("rg", -0.060, -0.400, 1.380), **vec("ra", 0.36, -0.30, 0.88), rsl=0.18, slu=18, sru=14)),
    (0.480, dict(hz=0.004, hyaw=27, cyaw=19, hdpit=-11, **vec("lw", 0.510, 0.040, 1.390), **vec("rg", -0.050, -0.390, 1.390), Lp=10, Rp=42)),
    (0.850, {**STILL}),
], base=dict(rsp=0.8, ras=0.2, lsp=1, Lk=6, Rk=8, rpx=-0.50, rpy=0.45, rpz=-0.60), drag=dict(hdpit=0.02, lfl=0.03, hdyaw=0.02))

_catch = Keys([
    (0.00, {**STILL, "hz": -0.040}),
    (0.045, dict(hz=-0.060, hyaw=-10, cyaw=-16, hpit=6, **vec("lw", 0.190, -0.430, 1.260), lfl=-50, lcu=-10, lth=-14, slu=14, hdpit=2, Ly=-0.080, Ry=0.090)),
    (0.095, dict(hz=-0.090, hyaw=6, cyaw=4, **vec("lw", 0.260, -0.390, 1.240), lfl=-20, lcu=52, lth=30)),
    (0.190, dict(hz=-0.150, hy=0.060, hyaw=36, syaw=8, cyaw=26, hpit=2, spit=3, crol=6, hdyaw=10, hdpit=4, **vec("lw", 0.500, 0.060, 1.110), lfl=10, lcu=56, slu=6, Lx=0.170, Ly=0.060, Rx=-0.150, Ry=-0.080, Lw=26, **vec("rg", -0.470, -0.360, 1.050), **vec("ra", 0.10, -0.40, 0.90))),
    (0.330, dict(hz=-0.110, hy=0.030, hyaw=22, cyaw=12, **vec("lw", 0.440, -0.180, 1.120), lfl=-30, lcu=20)),
    (0.500, {**STILL}),
], base=dict(rsp=1, ras=0.3, lsp=1, Lk=6, Rk=6, lpx=0.55, lpy=0.45, lpz=-0.60), drag=dict(hdpit=0.015))

# ---------------------------------------------------------------- on the ball

RIDE0 = dict(Lx=0.105, Ly=0.040, Lz=0.0, Lp=2, Lw=9, Rx=-0.105, Ry=-0.060, Rz=0.0, Rp=0, Rw=9, hz=-0.080, hy=0.022, hpit=10, hrol=0, hyaw=0, spit=5, cpit=3, cyaw=0, crol=0, hdpit=13, **vec("lw", 0.565, -0.070, 1.110), lfl=-14, lcu=-4, lth=-8, slu=6,
             **vec("rg", -0.350, -0.335, 0.985), **vec("ra", 0.97, -0.20, 0.055), rsl=0.10, sru=2)

_vault = Keys([
    (0.00, dict(hz=-0.110, hpit=16, spit=8, cpit=7, hrol=0, hyaw=0, cyaw=0, hdpit=-2, Lx=0.120, Ly=0.0, Lz=0, Lp=14, Rx=-0.120, Ry=0.050, Rz=0, Rp=22, **vec("lw", 0.380, -0.280, 0.900), lfl=-20, lcu=10, **vec("rg", -0.500, -0.100, 0.900), **vec("ra", -0.30, 0.50, 0.80), rsl=0, slu=0, sru=0)),
    (0.070, dict(hz=0.0, hpit=8, spit=2, cpit=0, hrol=-8, Lp=50, Rp=56, Lz=0.02, Rz=0.02, **vec("lw", 0.360, -0.300, 0.780), lfl=-62, lcu=-4, slu=-6, **vec("rg", -0.560, -0.100, 1.180), **vec("ra", -0.60, 0.40, 0.70), sru=10)),
    (0.180, dict(hz=0.030, hpit=14, spit=6, cpit=5, hrol=-20, hyaw=-14, cyaw=10, crol=8, hdpit=10, Lx=0.150, Ly=-0.130, Lz=0.290, Lp=20, Rx=-0.040, Ry=-0.050, Rz=0.260, Rp=34, **vec("lw", 0.380, -0.180, 0.640), lfl=-70, slu=-12, **vec("rg", -0.590, -0.040, 1.290), **vec("ra", -0.85, 0.30, 0.45), sru=16)),
    (0.290, dict(hz=0.010, hpit=8, hrol=-6, hyaw=-4, cyaw=3, crol=2, hdpit=16, Lx=0.110, Ly=-0.040, Lz=0.090, Lp=10, Rx=-0.105, Ry=0.040, Rz=0.080, Rp=24, **vec("lw", 0.520, -0.080, 1.150), lfl=-24, slu=12, **vec("rg", -0.540, -0.200, 1.200), **vec("ra", 0.0, 0.10, 1.0))),
    (0.380, dict(hz=-0.180, hpit=18, spit=9, cpit=8, hrol=0, hyaw=0, cyaw=0, crol=0, hdpit=18, Lz=0, Lp=0, Rz=0, Rp=0, Lx=0.130, Ly=-0.030, Rx=-0.130, Ry=0.030, **vec("lw", 0.560, -0.090, 0.980), lfl=0, **vec("rg", -0.420, -0.330, 0.930), **vec("ra", 0.80, -0.10, 0.50), rsl=0.06)),
    (0.520, {**RIDE0}),
], base=dict(rsp=1, ras=0.35, lsp=1, Lk=10, Rk=10, lpx=0.35, lpy=0.65, lpz=-0.60, rpx=-0.6, rpy=0.45, rpz=-0.5), drag=dict(hdpit=0.02, lfl=0.03))


def tuck(t):
    T = 0.50
    f = syc(t / T)
    c = dict(REST)
    c.update(hpit=24, spit=14, cpit=16 + f, hdpit=48, hz=0.0, Lx=0.110, Ly=-0.170, Lz=0.310 + 0.006 * f, Lp=14, Lw=4, Lt=0.4, Rx=-0.110, Ry=-0.150, Rz=0.300 - 0.006 * f, Rp=20, Rw=4, Rt=0.4,
             lsp=0.6, **vec("lw", 0.270, -0.330, 0.720), lfl=10, lcu=50, lth=20, lpx=0.7, lpy=0.5, lpz=0.0, rsp=0.7, ras=0.7, **vec("rg", -0.380, -0.320, 0.900), **vec("ra", -0.78, 0.10, 0.62), rsl=0.0, rpx=-0.6, rpy=0.5, rpz=-0.3)
    return c


def hand(t):                                                       # upside down on one hand; the game turns him over
    T = 0.90
    p = t / T
    s, q = syc(p), syc(2 * p)
    c = dict(REST)
    c.update(hz=0.0, hx=0.012 * s, hpit=-5 + 2 * s, hrol=3 * s, hyaw=10, spit=-3, cpit=-6, crol=-7 - 2 * s, cyaw=-6, hdpit=-14, hdrol=4 * s, lsp=1, **vec("lw", 0.115, -0.045, 1.525), lfl=-82, lcu=-10, lth=-20, slu=30, lpx=0.85, lpy=0.20, lpz=-0.30,
             Lx=0.120, Ly=-0.330 + 0.03 * s, Lz=0.170 + 0.02 * q, Lp=36, Lw=4, Lt=0.2, Rx=-0.110, Ry=0.330 + 0.03 * syc(p - 0.1), Rz=0.150 - 0.02 * q, Rp=74, Rw=4, Rt=0.2,
             rsp=1, ras=0.6, **vec("rg", -0.590, -0.060, 1.060 + 0.012 * s), **vec("ra", -0.94, 0.06 + 0.05 * s, 0.30), rsl=0.0, rpx=-0.3, rpy=0.6, rpz=-0.6)
    return c


MORE = dict(Skate=(K_T, True, skate), Skid=(0.56, False, _skid), Whirl=(0.56, False, _whirl), Twirl=(0.60, False, _twirl), Stomp=(0.82, False, _stomp), Dive=(0.40, True, dive), Swing=(1.0, True, swing), Carry=(1.60, True, carry), Wind=(0.80, True, wind), Hurl=(0.80, False, _hurl),
            Summon=(0.95, False, _summon), Halt=(0.80, False, _halt), Unwind=(1.0, False, unwind), Sweep=(0.85, False, _sweep), Catch=(0.50, False, _catch), Vault=(0.52, False, _vault), Tuck=(0.50, True, tuck), Hand=(0.90, True, hand))
