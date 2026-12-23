"""The eighteen clips of the mage. Every clip is a function of time in seconds that returns the controls of mage_pose.

    python mage_anim.py            solve all clips, store them, print checks
    python mage_anim.py Run Dash   only these
"""
import sys, os, math, time, pickle
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import numpy as np
sys.path.insert(0, r"D:\snowball-mage\blender")
from mage_lib import V, unit, sstep, mix, pchip, cubic, WORK, TAU
from mage_pose import REST, Keys, vec, solve, KEYED, ORDER
import mage_skel as K

sin, cos, pi = math.sin, math.cos, math.pi
FPS = 30


def cyc(p):
    return cos(TAU * p)


def syc(p):
    return sin(TAU * p)


def foot(side, T, rows, x, yaw, base=0.0, roll=0.0):
    """Keys of one foot over a cycle. rows: phase after its own contact, y of the flat foot, clearance, heel-up angle[, toe stays]."""
    out = []
    for r in rows:
        t = ((r[0] + base) % 1.0) * T
        out.append((t, {side + "y": r[1], side + "z": r[2], side + "p": r[3], side + "t": r[4] if len(r) > 4 else 1.0}))
    out.append((0.0, {side + "x": x, side + "w": yaw, side + "r": roll}))
    return out


def stance(y0, v, T, ph, pit):
    """Rows of the foot while it stands on the moving ground."""
    return [(p, y0 + v * T * p, 0.0, a) for p, a in zip(ph, pit)]


FEET = [s + k for s in "LR" for k in "yp"]


# ---------------------------------------------------------------- loops

STAND = dict(Lx=0.152, Ly=0.030, Lw=5, Rx=-0.146, Ry=-0.018, Rw=9, hz=-0.020, rgx=-0.515, rgy=-0.255, rgz=0.955, rax=-0.02, ray=0.0, raz=1.0,
             lwx=0.405, lwy=-0.110, lwz=0.742, lcu=10, lth=6)

_glance = Keys([(0.0, dict(hdyaw=-5, hdpit=1.5, hdrol=0)), (0.95, dict(hdyaw=-7, hdpit=2.0, hdrol=-0.5)), (1.32, dict(hdyaw=20, hdpit=4.5, hdrol=2.5)), (1.55, dict(hdyaw=27, hdpit=2.5, hdrol=3.5)),
                (2.45, dict(hdyaw=25, hdpit=1.0, hdrol=3.0)), (2.78, dict(hdyaw=4, hdpit=5.0, hdrol=0.5)), (3.05, dict(hdyaw=-6, hdpit=2.5, hdrol=-1)), (4.0, dict(hdyaw=-5, hdpit=1.5, hdrol=0))], loop=4.0)


def idle(t):
    a = t / 4.0
    w = syc(a) * 0.9 + 0.25 * syc(2 * a + 0.1)                     # weight wanders from one leg to the other
    b, bl = syc(2 * a - 0.08), syc(2 * a - 0.16)                   # two breaths
    c = {**REST, **STAND}
    g = _glance(t)
    for k in ("hdyaw", "hdpit", "hdrol"):
        c[k] = g[k]
    c.update(hx=0.004 + 0.017 * w, hy=0.004 * cyc(a), hz=-0.024 + 0.0035 * b - 0.004 * cyc(2 * a), hrol=-1.9 * w, hyaw=2.0 * syc(a + 0.12), hpit=1.0,
             srol=1.4 * w, spit=1.0 + 0.9 * b, syaw=1.0 * syc(a), crol=0.9 * syc(a - 0.06), cpit=-0.5 - 1.9 * b, cyaw=0.11 * _glance(t - 0.10)["hdyaw"],
             sru=1.0 + 2.0 * bl, slu=1.0 + 2.2 * bl, rax=-0.018 + 0.008 * syc(a - 0.1), ray=0.008 * cyc(a),
             lwx=0.408 + 0.006 * bl, lwy=-0.112 + 0.012 * syc(a - 0.12), lwz=0.742 + 0.006 * bl, lfl=4 + 4 * syc(a - 0.2), lcu=12 + 4 * syc(a - 0.3))
    c["hdpit"] -= 0.7 * bl
    plant(c, V(-0.500, -0.250, 0.0))
    return c


def plant(c, base, depth=0.0):
    """Hold the staff so that its foot stands on base."""
    a = unit(V(c["rax"], c["ray"], c["raz"]))
    s = 0.955 - c["rsl"]
    g = V(*base) - V(0, 0, depth) + a * s
    c["rgx"], c["rgy"], c["rgz"] = g


# Walk -----------------------------------------------------------
W_T, W_V = 0.70, 1.6
_w_rows = stance(-0.300, W_V, W_T, [0, 0.07, 0.13, 0.26, 0.40, 0.49, 0.56], [-19, -6, 0, 0, 8, 28, 50]) + [
    (0.64, 0.325, 0.045, 62), (0.74, 0.130, 0.080, 40), (0.84, -0.140, 0.065, 4), (0.93, -0.302, 0.040, -18)]
_walk = Keys(foot("L", W_T, _w_rows, 0.108, 4) + foot("R", W_T, _w_rows, -0.108, 6, 0.5) + [
    (0.02 * W_T, dict(lwx=0.430, lwy=0.060, lwz=0.768, lfl=-6)), (0.27 * W_T, dict(lwx=0.424, lwy=-0.130, lwz=0.735, lfl=-10)), (0.52 * W_T, dict(lwx=0.350, lwy=-0.315, lwz=0.822, lfl=10)), (0.77 * W_T, dict(lwx=0.412, lwy=-0.110, lwz=0.742, lfl=14)),
], loop=W_T, smooth=FEET + ["lwx", "lwy", "lwz", "lfl"])
_wst = Keys([(0.02 * W_T, dict(rgy=-0.480, rgz=0.0, ray=0.150)), (0.14 * W_T, dict(rgy=-0.480 + 0.12 * W_V * W_T, rgz=0.0, ray=0.085)), (0.27 * W_T, dict(rgy=-0.480 + 0.25 * W_V * W_T, rgz=0.0, ray=0.0)),
             (0.40 * W_T, dict(rgy=-0.480 + 0.38 * W_V * W_T, rgz=0.0, ray=-0.095)), (0.52 * W_T, dict(rgy=-0.480 + 0.50 * W_V * W_T, rgz=0.0, ray=-0.185)),
             (0.62 * W_T, dict(rgy=0.020, rgz=0.075, ray=-0.170)), (0.76 * W_T, dict(rgy=-0.290, rgz=0.115, ray=0.0)), (0.90 * W_T, dict(rgy=-0.520, rgz=0.060, ray=0.165))], loop=W_T, smooth=["rgy", "ray"])


def walk(t):
    p = t / W_T
    c = _walk(t)
    c.update(hx=0.020 * syc(p), hy=0.006 * syc(2 * p), hz=-0.042 + 0.016 * cyc(2 * (p - 0.30)), hyaw=-9 * cyc(p), hrol=-3.2 * syc(p + 0.07), hpit=3,
             spit=2 + 1.0 * cyc(2 * p), srol=2.2 * syc(p + 0.04), syaw=6.5 * cyc(p - 0.02), cpit=1.5 + 1.4 * cyc(2 * (p - 0.06)), crol=1.6 * syc(p - 0.02), cyaw=7.5 * cyc(p - 0.05),
             hdyaw=2.0 * cyc(p - 0.10), hdpit=2.0 + 1.5 * cyc(2 * (p - 0.10)), hdrol=1.6 * syc(p - 0.06), slu=2 * cyc(2 * (p - 0.05)), sru=2 * cyc(2 * (p - 0.05)), lcu=16 + 5 * syc(p - 0.3), lth=6)
    s = _wst(t)
    c.update(rax=-0.075, ray=s["ray"], raz=1.0, rtw=5 * syc(p))
    plant(c, V(-0.440, s["rgy"], s["rgz"]))
    return c


# Run ------------------------------------------------------------
R_T, R_V = 16 / 30, 5.2
_r_rows = stance(-0.190, R_V, R_T, [0, 0.055, 0.11, 0.166], [-7, 0, 10, 42]) + [
    (0.25, 0.400, 0.055, 74), (0.36, 0.420, 0.115, 86), (0.50, 0.235, 0.135, 68), (0.64, -0.060, 0.135, 30), (0.78, -0.275, 0.115, -4), (0.90, -0.232, 0.068, -14)]
_run = Keys(foot("L", R_T, _r_rows, 0.082, 3) + foot("R", R_T, _r_rows, -0.082, 4, 0.5) + [
    (0.34 * R_T, dict(lwx=0.215, lwy=-0.365, lwz=1.030, lfl=6)), (0.60 * R_T, dict(lwx=0.405, lwy=-0.165, lwz=0.775, lfl=-14)), (0.86 * R_T, dict(lwx=0.440, lwy=0.090, lwz=0.850, lfl=2)), (0.10 * R_T, dict(lwx=0.412, lwy=-0.130, lwz=0.800, lfl=20)),
], loop=R_T, smooth=FEET + ["lwx", "lwy", "lwz", "lfl"])


def run(t):
    p = t / R_T
    c = _run(t)
    up = -cyc(2 * (p - 0.085))                                     # body height: low in the middle of the stance
    upl = -cyc(2 * (p - 0.145))                                    # the same, a little later, for everything that hangs
    s = cyc(p - 0.84)                                              # + left leg reaching forward
    c.update(hx=0.012 * syc(p + 0.16), hy=0.010 * syc(2 * p), hz=-0.032 + 0.050 * up, hyaw=-13 * s, hrol=-4.0 * cyc(p - 0.10), hpit=9 - 2 * up,
             spit=4 + 1.5 * upl, srol=2.6 * cyc(p - 0.12), syaw=9 * cyc(p - 0.86), cpit=3 + 2.2 * upl, crol=2.4 * cyc(p - 0.16), cyaw=12 * cyc(p - 0.89),
             hdyaw=-2.5 * cyc(p - 0.92), hdpit=5 - 2.4 * upl, hdrol=2.0 * cyc(p - 0.2), slu=-4 * upl, sru=-4 * upl, lcu=48, lth=20, lpx=0.42, lpy=0.90, lpz=-0.10,
             rsp=1, ras=1, rsl=0.02, rtw=0)
    lag = cyc(2 * (p - 0.20))
    c.update(rgx=-0.350 + 0.012 * syc(p - 0.1), rgy=-0.300 + 0.045 * cyc(p - 0.90), rgz=0.830 + 0.026 * lag, rax=0.68 + 0.05 * syc(p - 0.05), ray=-0.55 - 0.03 * lag, raz=0.46 + 0.070 * cyc(2 * (p - 0.26)))
    return c


# Sprint ---------------------------------------------------------
S_T, S_V = 16 / 30, 9.0
_s_rows = stance(-0.150, S_V, S_T, [0, 0.035, 0.07, 0.104], [-2, 2, 16, 46]) + [
    (0.18, 0.470, 0.070, 82), (0.29, 0.490, 0.150, 96), (0.44, 0.300, 0.180, 80), (0.59, -0.040, 0.180, 40), (0.75, -0.310, 0.150, 0), (0.89, -0.262, 0.085, -12)]
_spr = Keys(foot("L", S_T, _s_rows, 0.076, 2) + foot("R", S_T, _s_rows, -0.076, 2, 0.5) + [
    (0.31 * S_T, dict(lwx=0.225, lwy=-0.410, lwz=1.060, lfl=8)), (0.56 * S_T, dict(lwx=0.425, lwy=-0.170, lwz=0.760, lfl=-16)), (0.83 * S_T, dict(lwx=0.475, lwy=0.170, lwz=0.880, lfl=0)), (0.07 * S_T, dict(lwx=0.460, lwy=-0.090, lwz=0.790, lfl=22)),
], loop=S_T, smooth=FEET + ["lwx", "lwy", "lwz", "lfl"])


def sprint(t):
    p = t / S_T
    c = _spr(t)
    up, upl = -cyc(2 * (p - 0.055)), -cyc(2 * (p - 0.125))
    s = cyc(p - 0.80)
    c.update(hx=0.008 * syc(p + 0.18), hy=0.014 * syc(2 * p), hz=-0.045 + 0.060 * up, hyaw=-17 * s, hrol=-4.5 * cyc(p - 0.06), hpit=18 - 3.0 * up,
             spit=8 + 2.0 * upl, srol=3.0 * cyc(p - 0.08), syaw=12 * cyc(p - 0.82), cpit=5 + 3.0 * upl, crol=2.4 * cyc(p - 0.12), cyaw=14 * cyc(p - 0.85),
             hdyaw=-3 * cyc(p - 0.90), hdpit=8 - 3.0 * upl, hdrol=2.0 * cyc(p - 0.16), slu=-5 * upl, sru=-5 * upl, lcu=62, lth=26, lpx=0.40, lpy=0.92, lpz=0.0,
             rsp=1, ras=0, rsl=0.0, rfl=1, rpx=-0.55, rpy=0.65, rpz=0.35)
    lag = cyc(2 * (p - 0.17))
    c.update(rgx=-0.505, rgy=0.135 + 0.035 * cyc(p - 0.34), rgz=0.880 + 0.028 * lag, rax=-0.26 + 0.06 * syc(p - 0.1), ray=0.90, raz=0.34 + 0.085 * cyc(2 * (p - 0.23)))
    return c


# Ride -----------------------------------------------------------
D_T = 0.70
_d_rows = [(0.0, 0.130, 0.0, 14), (0.16, 0.040, 0.0, 2), (0.34, -0.070, 0.0, 0), (0.50, -0.170, 0.0, -9), (0.60, -0.190, 0.075, -4), (0.72, -0.080, 0.205, 26), (0.86, 0.110, 0.165, 40)]


def _ride_keys():
    k = []
    for n in range(2):                                             # two quick pairs of steps in one cycle
        for r in _d_rows:
            t = (n + r[0]) * D_T / 2
            q = 1.0 if n == 0 else 0.86
            k.append((t, dict(Ly=r[1], Lz=r[2] * q, Lp=r[3], Lt=1)))
            t2 = ((n + r[0] + 0.5) * D_T / 2) % D_T
            k.append((t2, dict(Ry=r[1], Rz=r[2] * (2 - q - 0.06), Rp=r[3], Rt=1)))
    return k


_rid = Keys(_ride_keys(), loop=D_T, smooth=["Ly", "Lp", "Ry", "Rp"])


def ride(t):
    p = t / D_T
    c = _rid(t)
    w, w1, w2 = syc(p), syc(p - 0.07), syc(p - 0.15)               # sway for balance, once per cycle
    b = cyc(4 * (p - 0.035))
    c.update(Lx=0.105, Rx=-0.105, Lw=9, Rw=9, Lk=10, Rk=10, hx=0.022 * w, hy=0.022, hz=-0.080 - 0.012 * b, hrol=-4 * w + 2.0 * syc(2 * p), hyaw=5 * syc(2 * p + 0.1), hpit=10,
             spit=5, srol=6 * w1, syaw=-3 * syc(2 * p), cpit=3 + 1.5 * cyc(4 * (p - 0.06)), crol=5 * w1, cyaw=-3 * w, hdyaw=0, hdpit=13, hdrol=-3 * w2, lsp=1,
             lwx=0.565 + 0.010 * w2, lwy=-0.070 + 0.03 * cyc(p), lwz=1.110 - 0.085 * w2, lfl=-14 - 8 * syc(p - 0.25), lcu=-4, lth=-8, slu=6 - 6 * w2, lpx=0.1, lpy=0.75, lpz=-0.65,
             rsp=1, ras=0.35, rgx=-0.350, rgy=-0.335 + 0.01 * w, rgz=0.985 + 0.035 * w2, rsl=0.10, rax=0.97, ray=-0.20 + 0.05 * w, raz=0.055 - 0.11 * w2, rpx=-0.7, rpy=0.35, rpz=-0.5, sru=2 + 4 * w2)
    return c


# Fall, Glide, Charge ----------------------------------------------

F_T = 0.80


def fall(t):
    p = t / F_T
    s, q = syc(p), cyc(p)
    f = lambda d: syc(2 * (p - d))                                 # flapping, two beats
    c = dict(REST)
    c.update(hz=0.006 * f(0), hrol=2.5 * s, hyaw=4 * q, hpit=9, spit=4 + 1.5 * f(0.1), srol=-2 * s, syaw=-4 * q, cpit=3 + 2 * f(0.12), crol=-2.5 * syc(p - 0.06), cyaw=-5 * cyc(p - 0.05),
             hdpit=15, hdyaw=3 * syc(p - 0.1), hdrol=2 * q, slu=8 + 5 * f(0.02), sru=8 + 5 * f(0.02),
             lwx=0.545, lwy=-0.090 + 0.02 * q, lwz=1.215 + 0.070 * f(0.05), lfl=-18 - 16 * f(0.13), lcu=-6, lth=-10, lpx=0.15, lpy=0.70, lpz=-0.70,
             rsp=1, ras=0.5, rgx=-0.555, rgy=-0.150 + 0.02 * q, rgz=1.150 + 0.055 * f(0.05), rsl=0.05, rax=-0.15 + 0.05 * s, ray=0.36 + 0.09 * syc(p - 0.12), raz=0.93, rpx=-0.2, rpy=0.70, rpz=-0.70,
             Lx=0.150, Ly=-0.105 - 0.100 * s, Lz=0.115 + 0.050 * q, Lp=26 + 14 * s, Lw=6, Lt=0.25, Rx=-0.140, Ry=0.095 + 0.100 * s, Rz=0.110 - 0.050 * q, Rp=40 - 14 * s, Rw=5, Rt=0.25)
    return c


G_T = 1.60


def glide(t):
    p = t / G_T
    s, q, d = syc(p), cyc(p), syc(2 * p)
    c = dict(REST)
    c.update(hy=0.055 + 0.018 * syc(p - 0.12), hx=0.016 * s, hz=0.012 * syc(2 * p - 0.1), hpit=21 + 4 * syc(p - 0.10), hrol=4 * syc(p - 0.04), hyaw=4 * q,
             spit=-3 + 1.5 * d, srol=-1.5 * s, cpit=-5 + 1.5 * syc(2 * p - 0.1), crol=2.5 * s, cyaw=-2 * q, hdpit=5 + 2 * syc(p - 0.2), hdyaw=6 * syc(p - 0.08), hdrol=3 * syc(p - 0.02), slu=15, sru=15,
             lsp=0.30, lwx=0.478, lwy=-0.165, lwz=1.405 + 0.010 * d, lfl=0, ltw=0, lcu=72, lth=36, lpx=0.75, lpy=0.45, lpz=-0.35,
             rsp=0.30, ras=0.35, rgx=-0.520, rgy=-0.170, rgz=1.445 - 0.010 * d, rsl=-0.10, rax=-0.09 + 0.02 * s, ray=0.02 + 0.05 * syc(p - 0.15), raz=1, rpx=-0.75, rpy=0.45, rpz=-0.35,
             Lx=0.105, Ly=0.250 + 0.050 * syc(p - 0.24), Lz=0.120 + 0.035 * syc(p - 0.2), Lp=58 + 6 * s, Lw=4, Lt=0.15, Rx=-0.095, Ry=0.335 + 0.050 * syc(p - 0.32), Rz=0.205 + 0.045 * syc(p - 0.42), Rp=70 - 6 * s, Rw=2, Rt=0.15)
    return c


C_T = 1.60


def tremble(t, T, k, seed):
    """Small shaking that repeats after T seconds."""
    r = np.random.default_rng(seed)
    n = np.array([11, 13, 16, 19])
    return k * sum(a * math.sin(TAU * f * t / T + ph) for f, a, ph in zip(n, (0.5, 0.45, 0.4, 0.3), r.uniform(0, TAU, 4)))


def charge(t):
    p = t / C_T
    sag, sagl = syc(p), syc(p - 0.08)                              # sinks under the weight and fights back up
    z = lambda k, s: tremble(t, C_T, k, s)
    c = dict(REST)
    c.update(Lx=0.235, Ly=-0.075, Lw=20, Lk=12, Rx=-0.225, Ry=0.090, Rw=24, Rk=12, hx=0.004 + 0.012 * syc(p + 0.2) + z(0.0015, 1), hy=-0.018 - 0.008 * sag, hz=-0.105 + 0.022 * sag + z(0.0020, 2), hpit=-5 - 1.5 * sag, hyaw=-5, hrol=1.0 * syc(p + 0.3),
             spit=-5 + z(0.35, 3), syaw=2, cpit=-9 - 2.0 * sagl + z(0.45, 4), cyaw=3, crol=1.5 * syc(p + 0.2) + z(0.4, 5), hdpit=-20 - 2 * sagl + z(0.6, 6), hdyaw=-2 + z(0.4, 7), hdrol=z(0.7, 8),
             slu=8 + 3 * sagl, sru=8 + 3 * sagl, rsp=0.6, ras=0, rgx=-0.055 + z(0.0022, 9), rgy=-0.430, rgz=1.440 + 0.016 * sagl + z(0.0028, 10), rsl=0.56, rax=0.03 + 0.045 * syc(p + 0.1) + z(0.007, 11), ray=-0.03 + 0.03 * sagl + z(0.006, 12), raz=1,
             lgr=1, lgd=-0.165, rtw=20, rpx=-0.85, rpy=0.15, rpz=-0.35, lpx=0.85, lpy=0.15, lpz=-0.35)
    return c


# ---------------------------------------------------------------- jumps and moves

AIR_ARM = dict(lpx=0.35, lpy=0.70, lpz=-0.55)

_jump = Keys([
    (0.00, dict(hz=-0.115, hy=0.02, hpit=16, spit=8, cpit=8, hdpit=4, lwx=0.440, lwy=0.040, lwz=0.760, lfl=-10, lcu=20, rgx=-0.470, rgy=-0.190, rgz=0.830, rax=-0.10, ray=-0.42, raz=0.90, Ly=0.02, Lz=0, Lp=8, Ry=0.05, Rz=0, Rp=14, Lt=1, Rt=1, slu=-4, sru=-4)),
    (0.055, dict(hz=-0.015, hy=-0.01, hpit=7, spit=2, cpit=-2, hdpit=-4, lwx=0.520, lwy=-0.230, lwz=1.000, lfl=-24, rgz=0.930, ray=-0.25, Ly=0.05, Lz=0.0, Lp=46, Ry=0.09, Rz=0.0, Rp=52, slu=6, sru=2)),
    (0.115, dict(hz=0.030, hy=-0.01, hpit=2, spit=-3, cpit=-6, hdpit=-9, lwx=0.485, lwy=-0.215, lwz=1.300, lfl=-10, rgz=1.030, ray=-0.05, Ly=0.05, Lz=0.03, Lp=66, Ry=0.150, Rz=0.05, Rp=72, Lt=0.4, Rt=0.4, slu=14, sru=8)),
    (0.210, dict(hz=0.036, hpit=7, spit=3, cpit=-3, hdpit=-6, lwx=0.455, lwy=-0.190, lwz=1.420, lfl=10, rgz=1.050, ray=0.05, Ly=-0.105, Lz=0.215, Lp=36, Ry=0.215, Rz=0.170, Rp=64, slu=20, sru=8)),
    (0.350, dict(hz=0.030, hy=0.0, hpit=9, spit=5, cpit=-2, hdpit=-3, lwx=0.450, lwy=-0.195, lwz=1.425, lfl=16, lcu=4, rgx=-0.505, rgy=-0.210, rgz=1.035, rax=-0.12, ray=0.02, raz=0.98, Ly=-0.140, Lz=0.250, Lp=22, Ry=0.185, Rz=0.185, Rp=56, Lt=0.2, Rt=0.2, slu=20, sru=6)),
], base=dict(rsp=1, ras=1, hyaw=-4, cyaw=6, hrol=-2, crol=3, Lx=0.125, Rx=-0.120, Lw=6, Rw=8, hdyaw=0, lth=-6, **AIR_ARM), drag=dict(hdpit=0.02, lfl=0.02, ray=0.015, raz=0.015, cpit=0.01))

_land = Keys([
    (0.00, dict(hz=-0.030, hpit=6, spit=3, cpit=1, hdpit=10, lwx=0.530, lwy=-0.130, lwz=1.130, lfl=-20, rgx=-0.530, rgy=-0.170, rgz=1.080, rax=-0.10, ray=0.24, raz=0.96, Lz=0, Lp=16, Rz=0, Rp=24, slu=8, sru=8, rsl=0.0)),
    (0.035, dict(hz=-0.120, Lp=0, Rp=4)),
    (0.085, dict(hz=-0.225, hy=0.055, hpit=24, spit=10, cpit=8, hdpit=16, lwx=0.470, lwy=-0.190, lwz=0.830, lfl=18, rgx=-0.530, rgy=-0.270, rgz=0.880, rax=-0.06, ray=-0.06, raz=1.0, Lp=0, Rp=0, slu=-8, sru=-8)),
    (0.130, dict(hz=-0.215, hy=0.050, hpit=22, spit=11, cpit=11, hdpit=20, lwz=0.800, rgz=0.850)),
    (0.255, dict(hz=-0.018, hy=0.0, hpit=3, spit=0, cpit=-4, hdpit=0, lwx=0.430, lwy=-0.150, lwz=0.800, lfl=-14, rgx=-0.512, rgy=-0.250, rgz=0.985, rax=-0.03, ray=0.03, raz=1, slu=5, sru=5)),
    (0.350, dict(hz=-0.022, hpit=1, spit=1, cpit=-0.5, hdpit=1.5, lwx=0.408, lwy=-0.112, lwz=0.742, lfl=2, rgx=-0.518, rgy=-0.250, rgz=0.960, rax=-0.02, ray=0.0, raz=1, Lp=0, Rp=0, slu=1, sru=1)),
], base=dict(Lx=0.170, Ly=-0.030, Lw=12, Lk=12, Rx=-0.165, Ry=0.040, Rw=14, Rk=12, hdyaw=-3, rsp=1, ras=0.15, lcu=8), drag=dict(hdpit=0.025, lwz=0.012, lfl=0.03, rgz=0.012))

_dash = Keys([
    (0.00, dict(hz=-0.070, hy=0.0, hpit=14, spit=7, cpit=5, hdpit=4, hyaw=-8, cyaw=8, Ly=-0.10, Lz=0.03, Lp=0, Ry=0.24, Rz=0.0, Rp=40, lwx=0.330, lwy=-0.300, lwz=0.850, rgx=-0.480, rgy=0.030, rgz=0.830, ray=0.93, raz=0.32, slu=0, sru=0)),
    (0.050, dict(hz=-0.165, hy=-0.02, hpit=25, spit=10, cpit=8, hdpit=-2, hyaw=-20, cyaw=24, Ly=-0.330, Lz=0.0, Lp=-4, Ry=0.470, Rz=0.012, Rp=60, lwx=0.270, lwy=-0.420, lwz=0.980, rgx=-0.500, rgy=0.170, rgz=0.930, ray=0.97, raz=0.20, slu=4, sru=2)),
    (0.110, dict(hz=-0.180, hpit=28, spit=11, cpit=8, hdpit=-4, hyaw=-23, cyaw=28, Ly=-0.355, Lp=0, Ry=0.500, Rz=0.008, Rp=62, lwx=0.300, lwy=-0.415, lwz=0.960, rgy=0.190, rgz=0.950, raz=0.16)),
    (0.225, dict(hz=-0.168, hpit=26, spit=10, cpit=7, hdpit=-2, hyaw=-21, cyaw=25, Ly=-0.345, Lz=0.0, Lp=0, Ry=0.490, Rz=0.015, Rp=60, lwx=0.330, lwy=-0.390, lwz=0.930, rgy=0.180, rgz=0.940, raz=0.20)),
    (0.350, dict(hz=-0.070, hy=0.0, hpit=14, spit=6, cpit=4, hdpit=4, hyaw=-6, cyaw=9, Ly=-0.060, Lz=0.0, Lp=0, Ry=0.230, Rz=0.050, Rp=58, lwx=0.390, lwy=-0.220, lwz=0.820, rgx=-0.480, rgy=0.060, rgz=0.850, ray=0.92, raz=0.36, slu=0, sru=0)),
], base=dict(Lx=0.120, Lw=4, Rx=-0.105, Rw=6, hrol=-3, crol=4, hdyaw=2, rsp=1, ras=0, rax=-0.20, rfl=1, rpx=-0.55, rpy=0.65, rpz=0.35, lcu=22, lth=8, lfl=-20, lpx=0.45, lpy=0.65, lpz=-0.45), drag=dict(hdpit=0.012, raz=0.02, rgz=0.015))


# ---------------------------------------------------------------- the three casts

CAST = dict(Lx=0.165, Ly=-0.135, Lw=6, Lk=6, Rx=-0.165, Ry=0.120, Rw=22, Rk=8, rsp=1, ras=0.75, rpx=-0.45, rpy=0.35, rpz=-0.80, lcu=30, lth=12, rsl=0.12, rtm=1)
A0 = dict(hz=-0.045, hyaw=-6, syaw=-4, cyaw=-6, hpit=3, spit=2, cpit=0, crol=-2, hx=-0.012, hdyaw=0, hdpit=2, **vec("rg", -0.490, -0.160, 1.120), **vec("ra", -0.26, 0.36, 0.89), **vec("lw", 0.350, -0.300, 0.900), lfl=0, Lp=0, Rp=0, rtw=0, slu=0, sru=4)
AW = dict(hz=-0.060, hyaw=-10, syaw=-7, cyaw=-11, hpit=1, spit=-1, cpit=-4, crol=-4, hx=-0.030, hdyaw=-4, hdpit=1, **vec("rg", -0.510, 0.000, 1.200), **vec("ra", -0.46, 0.78, 0.52), **vec("lw", 0.270, -0.390, 1.000), lfl=-10, Rp=0, Lp=4)
AM = dict(**vec("rg", -0.500, -0.230, 1.170), **vec("ra", -0.03, -0.05, 0.98))
AR = dict(hz=-0.050, hyaw=4, syaw=4, cyaw=5, hpit=7, spit=4, cpit=4, crol=2, hx=0.018, hdyaw=2, hdpit=3, **vec("rg", -0.390, -0.430, 1.090), **vec("ra", 0.10, -0.86, 0.50), **vec("lw", 0.420, -0.120, 0.830), lfl=10, Rp=16)
AF = dict(hz=-0.062, hyaw=11, syaw=8, cyaw=11, hpit=8, spit=5, cpit=5, crol=4, hx=0.030, hdyaw=6, hdpit=4, **vec("rg", -0.080, -0.470, 1.010), **vec("ra", 0.88, -0.42, 0.24), **vec("lw", 0.440, 0.060, 0.800), lfl=16, Rp=34)
# B: a rising back-hand flick; it ends high, where the overhead blow of C begins
B0 = dict(hz=-0.050, hyaw=9, syaw=6, cyaw=9, hpit=5, spit=4, cpit=3, crol=3, hx=0.020, hdyaw=3, hdpit=3, **vec("rg", -0.020, -0.470, 1.080), **vec("ra", 0.86, -0.28, 0.44), **vec("lw", 0.430, 0.010, 0.800), lfl=6, Rp=26, Lp=0, rtw=0, slu=0, sru=6)
BW = dict(hz=-0.070, hyaw=13, syaw=9, cyaw=13, hpit=6, spit=3, cpit=2, crol=5, hx=0.032, hdyaw=6, hdpit=3, **vec("rg", 0.030, -0.450, 1.050), **vec("ra", 0.92, 0.06, 0.24), **vec("lw", 0.420, 0.090, 0.830), lfl=0, Rp=36)
BR = dict(hz=-0.050, hyaw=1, syaw=-2, cyaw=-3, hpit=6, spit=5, cpit=4, crol=-1, hx=0.0, hdyaw=0, hdpit=3, **vec("rg", -0.430, -0.430, 1.130), **vec("ra", -0.02, -0.88, 0.47), **vec("lw", 0.400, -0.210, 0.830), lfl=14, Rp=16)
BM = dict(**vec("rg", -0.490, -0.350, 1.200), **vec("ra", 0.02, -0.44, 0.88))
BF = dict(hz=-0.040, hyaw=-8, syaw=-6, cyaw=-10, hpit=0, spit=-1, cpit=-2, crol=-4, hx=-0.026, hdyaw=-5, hdpit=0, **vec("rg", -0.520, -0.240, 1.260), **vec("ra", -0.24, 0.12, 0.95), **vec("lw", 0.330, -0.350, 0.900), lfl=18, Rp=0, Lp=6)
C0 = dict(hz=-0.045, hyaw=-8, syaw=-5, cyaw=-8, hpit=1, spit=-1, cpit=-3, crol=-3, hx=-0.018, hdyaw=-2, hdpit=1, **vec("rg", -0.510, -0.160, 1.250), **vec("ra", -0.30, 0.40, 0.86), **vec("lw", 0.330, -0.330, 0.930), lfl=4, Rp=0, Lp=0, rtw=0, slu=2, sru=10)
CW = dict(hz=-0.030, hyaw=-9, syaw=-6, cyaw=-9, hpit=-3, spit=-4, cpit=-6, crol=-4, hx=-0.022, hy=0.030, hdyaw=-3, hdpit=-6, **vec("rg", -0.490, -0.090, 1.400), **vec("ra", -0.22, 0.70, 0.68), **vec("lw", 0.330, -0.360, 1.080), lfl=-14, Rp=0, Lp=8, sru=18)
CM = dict(**vec("rg", -0.480, -0.280, 1.330), **vec("ra", 0.00, -0.05, 0.98))
CR = dict(hz=-0.080, hyaw=3, syaw=3, cyaw=4, hpit=11, spit=6, cpit=5, crol=2, hx=0.008, hy=-0.030, hdyaw=1, hdpit=6, **vec("rg", -0.400, -0.430, 1.170), **vec("ra", 0.06, -0.80, 0.60), **vec("lw", 0.440, -0.080, 0.820), lfl=16, Rp=22, Lp=0, sru=6)
CF = dict(hz=-0.128, hyaw=7, syaw=5, cyaw=6, hpit=17, spit=9, cpit=8, crol=3, hx=0.016, hy=-0.020, hdyaw=3, hdpit=13, **vec("rg", -0.400, -0.410, 0.900), **vec("ra", 0.16, -0.93, -0.32), **vec("lw", 0.470, 0.070, 0.830), lfl=24, Rp=44, sru=-4)
CB = dict(**vec("rg", -0.500, -0.310, 1.040), **vec("ra", 0.04, -0.34, 0.92))

_drag = dict(hyaw=-0.012, hx=-0.012, hz=-0.006, syaw=-0.004, hdyaw=0.02, hdpit=0.02, lwx=0.02, lwy=0.02, lwz=0.02, lfl=0.035)


def cast(a, w, r, f, n, more=()):
    """Start, wind-up, release at 0.12, follow-through that is held and drifts, start of the next one.
    more: places on the way where the foot of the staff has to go round the legs."""
    h = {k: mix(v, n[k], 0.10) if k in n else v for k, v in f.items()}
    return Keys([(0.0, a), (0.050, w), (0.120, r), (0.170, f), (0.285, h), (0.420, n), *more], base=CAST, drag=_drag)


_ta = cast(A0, AW, AR, AF, B0, [(0.086, AM)])
_tb = cast(B0, BW, BR, BF, C0, [(0.145, BM)])
_tc = cast(C0, CW, CR, CF, A0, [(0.086, CM), (0.355, CB)])


# ---------------------------------------------------------------- the big ones

_c0 = charge(0.0)
_big = Keys([
    (0.00, {k: _c0[k] for k in ("hx", "hy", "hz", "hpit", "hyaw", "hrol", "spit", "syaw", "cpit", "cyaw", "crol", "hdpit", "hdyaw", "hdrol", "slu", "sru", "rgx", "rgy", "rgz", "rsl", "rax", "ray", "raz", "rtw", "Lx", "Ly", "Lw", "Rx", "Ry", "Rw", "Lk", "Rk", "lgr", "rpx", "rpy", "rpz", "lpx", "lpy", "lpz", "rsp", "ras")} | dict(Lz=0, Lp=0, Rz=0, Rp=0)),
    (0.070, dict(hz=-0.135, hy=0.045, hpit=-9, spit=-9, cpit=-15, cyaw=-3, hdpit=-26, rgx=-0.070, rgy=-0.420, rgz=1.475, rsl=0.56, rax=-0.05, ray=0.16, raz=0.98, Lp=10, Rp=0, slu=12, sru=12)),
    (0.130, dict(hz=-0.080, hy=-0.020, hpit=5, spit=2, cpit=-2, hdpit=-10, rgx=-0.110, rgy=-0.560, rgz=1.260, rsl=0.62, rax=-0.05, ray=-0.08, raz=0.99, Lp=0, Rp=26, Ry=0.090, Rz=0.0, slu=6, sru=6, rsp=0.6)),
    (0.180, dict(hz=-0.070, hy=-0.060, hpit=13, spit=8, cpit=6, hdpit=0, hyaw=4, cyaw=4, rgx=-0.170, rgy=-0.660, rgz=0.930, rsl=0.68, rax=0.02, ray=-0.72, raz=0.69, Rp=46, Ry=0.050, Rz=0.030, slu=0, sru=0, rsp=0.0, lgr=1, **vec("lw", 0.060, -0.540, 0.860))),
    (0.240, dict(hz=-0.120, hy=-0.080, hpit=21, spit=13, cpit=11, hdpit=9, hyaw=16, cyaw=8, rgx=-0.300, rgy=-0.630, rgz=0.640, rsl=0.70, rax=0.08, ray=-0.99, raz=0.02, Rp=20, Ry=-0.220, Rz=0.070, slu=2, sru=-4, lgr=0, **vec("lw", 0.330, -0.420, 0.930), lfl=-14)),
    (0.300, dict(hz=-0.178, hy=-0.085, hpit=24, spit=15, cpit=14, hdpit=16, hyaw=22, cyaw=12, hdyaw=4, rgx=-0.370, rgy=-0.560, rgz=0.500, rsl=0.66, rax=0.20, ray=-0.95, raz=-0.20, Rp=0, Rx=-0.170, Ry=-0.330, Rz=0.0, Lp=30, Rw=10, slu=6, **vec("lw", 0.490, -0.100, 0.920), lfl=18)),
    (0.400, dict(hz=-0.186, hy=-0.080, hpit=23, spit=15, cpit=15, hdpit=20, hyaw=22, rgx=-0.385, rgy=-0.540, rgz=0.480, rsl=0.60, rax=0.22, ray=-0.94, raz=-0.22, Rp=0, Ry=-0.330, Lp=34, hdyaw=3, slu=2, **vec("lw", 0.510, 0.040, 0.850), lfl=6)),
    (0.520, dict(hz=-0.110, hy=-0.050, hpit=13, spit=8, cpit=6, hdpit=10, hyaw=10, cyaw=4, rgx=-0.490, rgy=-0.440, rgz=0.800, rsl=0.26, rax=0.05, ray=-0.46, raz=0.88, Lp=20, Ry=-0.300, Rz=0.0, sru=2, slu=0, **vec("lw", 0.450, -0.060, 0.780), lfl=-6)),
    (0.700, dict(hx=0.0, hz=-0.030, hy=0.0, hpit=2, spit=1, cpit=0, crol=0, hrol=0, syaw=0, hdpit=2, hdrol=0, hyaw=0, cyaw=0, hdyaw=-3, rgx=-0.505, rgy=-0.255, rgz=0.955, rsl=0.0, rtw=0, rax=-0.02, ray=0.0, raz=1, Lx=0.155, Ly=0.030, Lp=0, Lw=6, Rx=-0.150, Ry=-0.080, Rp=0, Rw=10, Lk=0, Rk=0, lgr=0, slu=1, sru=1, rsp=0.0, ras=0, rpx=-0.25, rpy=0.50, rpz=-0.85, lpx=0.5, lpy=0.72, lpz=-0.35, **vec("lw", 0.405, -0.110, 0.742), lfl=2)),
], base=dict(lgd=-0.165, lcu=20), drag=dict(hy=-0.008, hyaw=-0.008, hdpit=0.02))

_slam = Keys([
    (0.00, dict(hz=0.000, hy=0.0, hpit=4, spit=2, cpit=0, hdpit=4, hyaw=0, cyaw=0, **vec("rg", -0.140, -0.470, 1.210), rax=-0.38, ray=0.02, raz=0.92, rsl=0.10, Ly=-0.060, Lz=0.160, Lp=20, Ry=0.170, Rz=0.140, Rp=52, slu=6, sru=6, Lx=0.150, Rx=-0.130)),
    (0.130, dict(hz=0.035, hy=0.020, hpit=-3, spit=-4, cpit=-7, hdpit=-4, hyaw=-8, cyaw=-6, **vec("rg", -0.165, -0.450, 1.400), rax=-0.46, ray=0.06, raz=0.88, rsl=0.14, Ly=-0.030, Lz=0.235, Lp=34, Ry=0.250, Rz=0.250, Rp=78, slu=14, sru=14)),
    (0.260, dict(hz=0.045, hy=0.020, hpit=-4, spit=-5, cpit=-8, hdpit=-1, hyaw=-9, cyaw=-7, **vec("rg", -0.170, -0.445, 1.425), rax=-0.46, ray=0.08, raz=0.88, rsl=0.14, Ly=-0.080, Lz=0.260, Lp=26, Ry=0.240, Rz=0.270, Rp=80, slu=16, sru=16)),
    (0.335, dict(hz=-0.050, hy=-0.010, hpit=6, spit=3, cpit=2, hdpit=2, hyaw=0, cyaw=0, **vec("rg", -0.125, -0.560, 1.130), rax=-0.22, ray=-0.12, raz=0.97, rsl=0.12, Ly=-0.180, Lz=0.055, Lp=-4, Ry=0.180, Rz=0.080, Rp=40, slu=4, sru=4)),
    (0.380, dict(hz=-0.205, hy=0.010, hpit=13, spit=7, cpit=5, hdpit=2, hyaw=6, cyaw=2, **vec("rg", -0.120, -0.600, 0.800), rax=-0.10, ray=-0.17, raz=1, rsl=0.175, Lx=0.185, Ly=-0.215, Lz=0.0, Lp=0, Rx=-0.170, Ry=0.150, Rz=0.0, Rp=34, slu=-6, sru=-6)),
    (0.430, dict(hz=-0.240, hy=0.015, hpit=16, spit=9, cpit=8, hdpit=7, **vec("rg", -0.120, -0.610, 0.735), rax=-0.10, ray=-0.18, rsl=0.240, Rp=38)),
    (0.560, dict(hz=-0.225, hy=0.015, hpit=15, spit=9, cpit=8, hdpit=5, **vec("rg", -0.125, -0.605, 0.745), rax=-0.10, ray=-0.18, rsl=0.230, Lp=0, Rp=36, hyaw=6, cyaw=2, lgr=1, **vec("lw", 0.080, -0.560, 0.800))),
    (0.640, dict(lgr=0.0, **vec("lw", 0.270, -0.480, 0.880), lfl=-16)),
    (0.740, dict(hz=-0.085, hy=0.0, hpit=7, spit=4, cpit=2, hdpit=2, hyaw=0, cyaw=-3, **vec("rg", -0.360, -0.480, 0.950), rax=-0.05, ray=-0.08, rsl=0.02, Lx=0.170, Ly=-0.120, Lz=0.0, Rx=-0.155, Ry=0.060, Rz=0.015, Rp=22, slu=2, sru=2, **vec("lw", 0.430, -0.270, 0.820), lfl=-8)),
    (0.900, dict(hz=-0.022, hpit=1, spit=1, cpit=-0.5, hdpit=1.5, hyaw=0, cyaw=0, **vec("rg", -0.520, -0.250, 0.955), rax=-0.02, ray=0.0, raz=1, rsl=0.0, Lx=0.152, Ly=0.030, Rx=-0.146, Ry=-0.018, Rz=0, Rp=0, slu=1, sru=1, **vec("lw", 0.405, -0.110, 0.742), lfl=2)),
], base=dict(Lw=8, Rw=12, Lk=8, Rk=10, rsp=0, ras=0, lgd=-0.165, rtw=48, rpx=-0.80, rpy=0.30, rpz=-0.45, lpx=0.80, lpy=0.30, lpz=-0.45, hdyaw=-2, lcu=20), drag=dict(hdpit=0.02))

_hit = Keys([
    (0.00, dict(hz=-0.030, hy=0.0, hpit=0, spit=2, cpit=2, hdpit=6, hyaw=0, cyaw=0, hdyaw=0, crol=0, **vec("lw", 0.420, -0.180, 0.800), **vec("rg", -0.510, -0.250, 0.970), ray=0.0, rax=-0.04, Ly=0.02, Lz=0, Lp=0, Ry=0.0, Rz=0, Rp=0, slu=2, sru=2)),
    (0.050, dict(hz=-0.055, hy=0.075, hpit=-11, spit=-8, cpit=-13, hdpit=-16, hyaw=10, cyaw=10, hdyaw=9, crol=7, **vec("lw", 0.480, -0.300, 1.080), **vec("rg", -0.520, -0.330, 1.110), ray=0.30, rax=-0.22, Lp=-14, Ry=0.050, Rz=0.05, Rp=14, slu=14, sru=12)),
    (0.120, dict(hz=-0.105, hy=0.165, hpit=-6, spit=-3, cpit=-5, hdpit=4, hyaw=12, cyaw=9, hdyaw=6, crol=5, **vec("lw", 0.510, -0.260, 1.040), **vec("rg", -0.535, -0.290, 1.070), ray=0.20, rax=-0.26, Ly=0.015, Lz=0, Lp=-16, Ry=0.300, Rz=0.0, Rp=6, slu=8, sru=8)),
    (0.200, dict(hz=-0.115, hy=0.155, hpit=8, spit=7, cpit=8, hdpit=13, hyaw=8, cyaw=2, hdyaw=2, crol=1, **vec("lw", 0.460, -0.180, 0.860), **vec("rg", -0.520, -0.250, 0.940), ray=-0.12, rax=-0.12, Ly=0.030, Lp=0, Ry=0.310, Rp=0, slu=-2, sru=-2)),
    (0.300, dict(hz=-0.060, hy=0.060, hpit=4, spit=3, cpit=2, hdpit=4, hyaw=3, cyaw=0, Ry=0.160, Rz=0.050, Rp=22)),
    (0.400, dict(hz=-0.022, hy=0.0, hpit=1, spit=1, cpit=-0.5, hdpit=1.5, hyaw=0, cyaw=0, hdyaw=-3, crol=0, **vec("lw", 0.408, -0.112, 0.742), **vec("rg", -0.518, -0.250, 0.958), ray=0.0, rax=-0.02, Ly=0.030, Lz=0, Ry=-0.018, Rz=0, Rp=0, slu=1, sru=1)),
], base=dict(Lx=0.152, Lw=5, Rx=-0.150, Rw=10, rsp=1, ras=1, lcu=2, lfl=-12), drag=dict(hdpit=0.015, hdyaw=0.015, lwz=0.015, rgz=0.01))

SIT = dict(hz=-0.375, hy=0.115, hpit=-9, spit=10, cpit=10, hyaw=4, hrol=3, srol=-2, crol=-3, cyaw=-6, hdpit=14, hdyaw=-7, hdrol=7, Lx=0.215, Ly=-0.290, Lz=0.0, Lp=-34, Lw=16, Rx=-0.200, Ry=-0.215, Rz=0.0, Rp=-20, Rw=20, Lk=8, Rk=10,
           **vec("lw", 0.455, 0.090, 0.700), lfl=-62, ltw=-20, lcu=-8, lth=-10, **vec("rg", -0.440, -0.240, 0.470), rsl=0.470, rax=-0.20, ray=-0.10, raz=0.97, slu=2, sru=4)

_down = Keys([
    (0.00, dict(hz=-0.030, hy=0.0, hpit=-2, spit=0, cpit=-3, hyaw=0, hrol=0, srol=0, crol=0, cyaw=0, hdpit=-4, hdyaw=0, hdrol=0, Lx=0.150, Ly=0.02, Lz=0, Lp=0, Lw=5, Rx=-0.146, Ry=-0.01, Rz=0, Rp=0, Rw=9, Lk=0, Rk=0, **vec("lw", 0.440, -0.180, 0.860), lfl=-10, ltw=0, lcu=4, lth=0,
                **vec("rg", -0.510, -0.270, 0.990), rsl=0.0, rax=-0.05, ray=0.05, raz=1, slu=4, sru=4)),
    (0.110, dict(hz=-0.060, hy=0.110, hpit=-15, spit=-8, cpit=-12, hyaw=6, hdpit=-20, hdrol=-4, **vec("lw", 0.520, -0.190, 1.260), lfl=-20, **vec("rg", -0.545, -0.290, 1.200), rax=-0.18, ray=0.24, raz=0.95, Lp=-22, Lz=0.01, Rp=-6, slu=16, sru=14)),
    (0.230, dict(hz=-0.190, hy=0.190, hpit=-22, spit=-4, cpit=-7, hdpit=-14, Ly=-0.150, Lz=0.130, Lp=-20, Ry=-0.060, Rz=0.03, Rp=-14, Lx=0.190, Rx=-0.180, **vec("lw", 0.530, -0.040, 1.150), **vec("rg", -0.560, -0.250, 1.020), rsl=0.15, rax=-0.08, ray=0.16)),
    (0.345, dict(hz=-0.372, hy=0.150, hpit=-17, spit=8, cpit=8, hdpit=6, hyaw=5, hrol=3, Ly=-0.330, Lz=0.170, Lp=-24, Ry=-0.260, Rz=0.110, Rp=-22, Lx=0.215, Rx=-0.205, Lw=14, Rw=18, Lk=8, Rk=10, **vec("lw", 0.480, 0.060, 0.860), lfl=-40, **vec("rg", -0.510, -0.240, 0.700), rsl=0.36, rax=-0.14, ray=-0.04, slu=2, sru=2)),
    (0.410, dict(hz=-0.352, hy=0.135, hpit=-13, spit=12, cpit=14, hdpit=20, Ly=-0.305, Lz=0.040, Ry=-0.230, Rz=0.015, **vec("lw", 0.462, 0.090, 0.735), slu=8, sru=8)),
    (0.490, dict(hz=-0.375, hy=0.120, hpit=-8, spit=12, cpit=13, hdpit=22, hdrol=9, Ly=-0.290, Lz=0.0, Lp=-36, Ry=-0.215, Rz=0.0, Rp=-22, **vec("lw", 0.455, 0.090, 0.695), lfl=-62, ltw=-20, lcu=-8, lth=-10, **vec("rg", -0.445, -0.240, 0.485), rsl=0.46, rax=-0.22, ray=-0.10, raz=0.97, slu=-2, sru=0)),
    (0.700, dict(hpit=-10, spit=9, cpit=9, hdpit=11, hdrol=2, hdyaw=3, slu=3, sru=4)),
    (1.000, SIT),
], base=dict(rsp=0.5, ras=0, lpx=0.45, lpy=0.75, lpz=0.1), drag=dict(hdpit=0.02, hdrol=0.02))

_get = Keys([
    (0.00, SIT | dict(lpx=0.45, lpy=0.75, lpz=0.1)),
    (0.130, dict(hz=-0.350, hy=0.080, hpit=16, spit=16, cpit=14, hdpit=20, hdyaw=0, hdrol=2, crol=2, Ly=-0.190, Lz=0.03, Lp=0, Ry=-0.120, Rz=0.02, Rp=6, **vec("lw", 0.450, 0.090, 0.690), lfl=-50, **vec("rg", -0.440, -0.330, 0.560), rsl=0.40, rax=-0.10, ray=-0.06, slu=8, sru=0)),
    (0.260, dict(hz=-0.265, hy=0.045, hpit=30, spit=16, cpit=12, hdpit=16, hdrol=0, hyaw=0, hrol=0, Lx=0.165, Ly=-0.080, Lz=0.0, Lp=0, Lw=10, Rx=-0.160, Ry=0.050, Rz=0.0, Rp=20, Rw=14, Lk=10, Rk=12, **vec("lw", 0.440, -0.140, 0.760), lfl=-14, ltw=0, lcu=20, **vec("rg", -0.440, -0.400, 0.760), rsl=0.20, rax=-0.06, ray=-0.08, slu=-4, sru=2)),
    (0.440, dict(hz=-0.100, hy=0.010, hpit=16, spit=6, cpit=2, hdpit=4, Ly=0.0, Lp=0, Ry=0.040, Rp=14, **vec("lw", 0.430, -0.160, 0.790), **vec("rg", -0.480, -0.320, 0.920), rsl=0.03, ray=-0.04, sru=4, slu=2)),
    (0.590, dict(hz=-0.004, hy=-0.008, hpit=-1, spit=-2, cpit=-5, hdpit=-3, Ry=0.0, Rp=0, **vec("lw", 0.430, -0.140, 0.800), lfl=-8, **vec("rg", -0.505, -0.265, 0.968), rsl=0.0, slu=6, sru=5)),
    (0.800, dict(hz=-0.022, hy=0.0, hpit=1, spit=1, cpit=-0.5, crol=0, srol=0, cyaw=0, hdpit=1.5, hdyaw=-5, Lx=0.152, Ly=0.030, Lw=5, Lk=0, Rx=-0.146, Ry=-0.018, Rw=9, Rk=0, Rp=0, **vec("lw", 0.408, -0.112, 0.742), lfl=2, lcu=12, lth=6, **vec("rg", -0.518, -0.250, 0.955), rsl=0, rax=-0.02, ray=0, raz=1, slu=1, sru=1, lpx=0.5, lpy=0.72, lpz=-0.35)),
], base=dict(rsp=0.5, ras=0), drag=dict(hdpit=0.025))

# Cheer: a big jump, the scarf end spun while bouncing, a second hop
X_T = 2.40
_cheer = Keys([
    (0.00, dict(hz=-0.050, hy=0, hpit=3, spit=2, cpit=0, hyaw=0, cyaw=0, hrol=0, crol=0, hdpit=-2, hdyaw=0, hdrol=0, **vec("rg", -0.520, -0.170, 1.120), rax=-0.16, ray=0.0, raz=1, rsl=0.10, sru=6, Lz=0, Lp=0, Rz=0, Rp=0, Ly=0.0, Ry=0.0)),
    (0.170, dict(hz=-0.190, hy=0.030, hpit=18, spit=8, cpit=6, hdpit=10, crol=0, **vec("rg", -0.500, -0.230, 0.920), rax=-0.12, ray=-0.18, sru=-6)),
    (0.260, dict(hz=-0.030, hy=-0.01, hpit=3, spit=0, cpit=-4, hdpit=-6, **vec("rg", -0.500, -0.190, 1.250), ray=0.0, sru=10, Lp=40, Rp=44, Lz=0, Rz=0)),
    (0.400, dict(hz=0.170, hy=0.0, hpit=-2, spit=-4, cpit=-8, hdpit=-14, crol=5, hrol=-3, **vec("rg", -0.490, -0.170, 1.440), rax=-0.18, ray=0.04, rsl=0.22, sru=20, Lz=0.300, Lp=36, Ly=-0.09, Rz=0.200, Rp=70, Ry=0.150)),
    (0.500, dict(hz=0.165, hpit=0, cpit=-6, hdpit=-12, crol=5, Lz=0.260, Lp=24, Ly=-0.08, Rz=0.200, Rp=64, Ry=0.130, **vec("rg", -0.490, -0.170, 1.445))),
    (0.620, dict(hz=-0.010, hpit=5, spit=0, cpit=-2, hdpit=-2, crol=2, hrol=0, Lz=0.0, Lp=16, Ly=0.0, Rz=0.0, Rp=22, Ry=0.03, **vec("rg", -0.505, -0.180, 1.330), rsl=0.16)),
    (0.700, dict(hz=-0.150, hy=0.025, hpit=14, spit=6, cpit=5, hdpit=8, Lp=0, Rp=0, **vec("rg", -0.520, -0.210, 1.130), rax=-0.16, ray=-0.12, sru=0)),
    (0.880, dict(hz=-0.030, hy=0.0, hpit=2, spit=0, cpit=-3, hdpit=-3, **vec("rg", -0.520, -0.180, 1.230), rax=-0.20, ray=0.0, rsl=0.12, sru=10)),
    (1.040, dict(hz=-0.085, hpit=5, hrol=-4, crol=6, hyaw=-6, cyaw=8, hdrol=6, hdyaw=8)),
    (1.200, dict(hz=-0.025, hpit=2, **vec("rg", -0.520, -0.180, 1.260))),
    (1.360, dict(hz=-0.085, hpit=5, hrol=4, crol=-5, hyaw=6, cyaw=-6, hdrol=-5, hdyaw=-2)),
    (1.520, dict(hz=-0.025, hpit=2, **vec("rg", -0.520, -0.180, 1.230))),
    (1.660, dict(hz=-0.165, hy=0.025, hpit=15, spit=7, cpit=5, hrol=0, crol=0, hyaw=0, cyaw=0, hdrol=0, hdyaw=0, hdpit=8, **vec("rg", -0.505, -0.220, 1.000), ray=-0.14, rsl=0.10, sru=-4, Lp=0, Rp=0, Lz=0, Rz=0)),
    (1.740, dict(hz=-0.030, hpit=3, spit=0, cpit=-4, hdpit=-6, Lp=42, Rp=38, **vec("rg", -0.500, -0.190, 1.260), sru=10)),
    (1.860, dict(hz=0.110, hy=0, hpit=-2, spit=-3, cpit=-7, hdpit=-12, crol=-4, hrol=3, **vec("rg", -0.490, -0.170, 1.425), rax=-0.18, ray=0.03, rsl=0.20, sru=18, Rz=0.225, Rp=36, Ry=-0.08, Lz=0.145, Lp=66, Ly=0.120)),
    (1.940, dict(hz=0.105, crol=-4, Rz=0.200, Rp=26, Ry=-0.07, Lz=0.140, Lp=58, Ly=0.110)),
    (2.050, dict(hz=-0.010, hpit=5, spit=0, cpit=-2, hdpit=-2, crol=-1, hrol=0, Lz=0, Rz=0, Lp=20, Rp=14, Ly=0.02, Ry=0.0, **vec("rg", -0.505, -0.180, 1.300), rsl=0.14)),
    (2.130, dict(hz=-0.135, hy=0.020, hpit=12, spit=5, cpit=4, hdpit=7, Lp=0, Rp=0, **vec("rg", -0.520, -0.200, 1.080), rax=-0.16, ray=-0.10, sru=0)),
], loop=X_T, base=dict(Lx=0.165, Lw=12, Lk=8, Rx=-0.160, Rw=14, Rk=8, rsp=0.7, ras=0.3, rpx=-0.4, rpy=0.55, rpz=-0.70, lcu=68, lth=34, lpx=0.65, lpy=0.45, lpz=-0.55), drag=dict(hdpit=0.03, hdyaw=0.04, hdrol=0.04, ray=0.03, cpit=0.015, rgz=0.01))


def cheer(t):
    c = _cheer(t)
    n = 4                                                          # turns of the scarf end in one cycle
    a = TAU * n * t / X_T
    r = 0.075 + 0.030 * float(sstep(0.7, 1.0, t) * sstep(1.75, 1.5, t))
    c.update(lsp=0.85, lwx=0.475 + r * math.cos(a), lwy=-0.170 + r * 0.9 * math.sin(a), lwz=1.330 + 0.030 * math.sin(a + 0.8), lfl=14 * math.cos(a - 1.1), ldv=14 * math.sin(a - 1.1), slu=12 + 3 * math.sin(a))
    return c


# ---------------------------------------------------------------- list

CLIPS = dict(Idle=(4.0, True, idle), Walk=(W_T, True, walk), Run=(R_T, True, run), Sprint=(S_T, True, sprint), JumpUp=(0.35, False, _jump), Fall=(F_T, True, fall), Land=(0.35, False, _land), Dash=(0.35, False, _dash),
             ThrowA=(0.42, False, _ta), ThrowB=(0.42, False, _tb), ThrowC=(0.42, False, _tc), Charge=(C_T, True, charge), BigThrow=(0.70, False, _big), Ride=(D_T, True, ride), Glide=(G_T, True, glide), Slam=(0.90, False, _slam),
             Hit=(0.40, False, _hit), Down=(1.0, False, _down), GetUp=(0.80, False, _get), Cheer=(X_T, True, cheer))


def times(T):
    n = int(math.floor(T * FPS + 1e-6))
    t = np.arange(n + 1) / FPS
    return t if abs(t[-1] - T) < 1e-4 else np.append(t, T)


def bake(name):
    """Times, quaternions and shifts of every keyed bone, and what the solver had to say."""
    T, loop, f = CLIPS[name]
    ts = times(T)
    Q, S, use = {n: [] for n in KEYED}, {n: [] for n in KEYED}, {}
    X = []
    for i, t in enumerate(ts):
        u = 0.0 if loop and i == len(ts) - 1 else float(t)         # last frame of a loop is its first
        info = {}
        o = solve(f(u), info)
        for n in KEYED:
            q, s = o[n]
            if Q[n] and q @ Q[n][-1] < 0:
                q = -q
            Q[n].append(q)
            S[n].append(s)
        for k, v in info["reach"].items():
            use[k] = max(use.get(k, 0), v)
        X.append(info["X"])
    return ts, {n: np.array(v) for n, v in Q.items()}, {n: np.array(v) for n, v in S.items()}, use, X


def main(names=None):
    path = os.path.join(WORK, "clips.pkl")
    out = {}
    if names and os.path.exists(path):
        out = pickle.load(open(path, "rb"))
    for n in CLIPS:
        if names and n not in names:
            continue
        ts, Q, S, use, X = bake(n)
        out[n] = dict(t=ts, q=Q, s={k: S[k] for k in ("Hips", "Staff")}, loop=CLIPS[n][1])
        step = {k: np.degrees(2 * np.arccos(np.clip(np.abs((v[1:] * v[:-1]).sum(1)), 0, 1))).max() for k, v in Q.items()}
        worst = sorted(step.items(), key=lambda a: -a[1])[:4]
        over = {k: round(v, 2) for k, v in use.items() if v > (0.985 if k.startswith("leg") else 1.0)}
        print(f"{n:9s} {ts[-1]:.3f} s {len(ts):3d} keys  over-reach {over}  fastest {[(k, round(v)) for k, v in worst]}")
    out = {n: out[n] for n in CLIPS if n in out}
    pickle.dump(out, open(path, "wb"))


if __name__ == "__main__":
    main(sys.argv[1:])
