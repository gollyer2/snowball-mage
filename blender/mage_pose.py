"""Posing the mage: rest skeleton, arm and leg solvers, curves for the clips. Plain numpy, no Blender.

A pose is a dictionary of controls (see REST). Angles are degrees, positions metres in Blender axes:
he faces -Y, his left is +X. yaw + turns to his left, pitch + leans forward, roll + leans to his left.
"""
import sys, math
import numpy as np
sys.path.insert(0, r"D:\snowball-mage\blender")
from mage_lib import V, unit, sstep, mix, pchip, cubic
import mage_skel as K
import mage_model as G

D2R = math.pi / 180


# ---------------------------------------------------------------- rotations

def rx(a):
    c, s = math.cos(a * D2R), math.sin(a * D2R)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def ry(a):
    c, s = math.cos(a * D2R), math.sin(a * D2R)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rz(a):
    c, s = math.cos(a * D2R), math.sin(a * D2R)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def ypr(y, p, r):
    return rz(y) @ rx(p) @ ry(r)


def about(ax, a):
    """Rotation by a degrees round a unit axis."""
    c, s = math.cos(a * D2R), math.sin(a * D2R)
    x, y, z = ax
    C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def between(a, b):
    """Shortest rotation that takes unit a to unit b."""
    v, c = np.cross(a, b), float(a @ b)
    if c < -0.99999:
        q = unit(np.cross(a, V(1, 0, 0) if abs(a[0]) < 0.9 else V(0, 1, 0)))
        return about(q, 180)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def quat(R):
    """w x y z of a rotation matrix."""
    t = np.trace(R)
    if t > 0:
        s = math.sqrt(t + 1) * 2
        q = [0.25 * s, (R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s]
    else:
        i = int(np.argmax(np.diag(R)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s = math.sqrt(max(R[i, i] - R[j, j] - R[k, k] + 1, 1e-12)) * 2
        q = [0, 0, 0, 0]
        q[0] = (R[k, j] - R[j, k]) / s
        q[i + 1] = 0.25 * s
        q[j + 1] = (R[j, i] + R[i, j]) / s
        q[k + 1] = (R[k, i] + R[i, k]) / s
    q = np.array(q)
    return q / np.linalg.norm(q)


def mat(q):
    w, x, y, z = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])


def slerp(A, B, t):
    q = quat(A.T @ B)
    if q[0] < 0:
        q = -q
    a = 2 * math.acos(min(1.0, q[0]))
    if a < 1e-7:
        return A
    return A @ about(unit(q[1:]), a * t / D2R)


def twist_of(R, ax):
    """Angle in degrees of the turn of R round axis ax."""
    q = quat(R)
    if q[0] < 0:
        q = -q
    return 2 * math.atan2(float(q[1:] @ ax), q[0]) / D2R


# ---------------------------------------------------------------- skeleton at rest

BONES = G.bones()
ORDER = []


def _add(n):
    if n in ORDER:
        return
    if BONES[n][2]:
        _add(BONES[n][2])
    ORDER.append(n)


for _n in BONES:
    _add(_n)
PARENT = {n: BONES[n][2] for n in ORDER}
HEAD = {n: np.asarray(BONES[n][0], float) for n in ORDER}
TAIL = {n: np.asarray(BONES[n][1], float) for n in ORDER}


def _axes(n):
    y = unit(TAIL[n] - HEAD[n])
    z = np.asarray(BONES[n][3], float)
    z = unit(z - y * (z @ y))
    return np.stack([np.cross(y, z), y, z], 1)


RESTM = {n: _axes(n) for n in ORDER}
KEYED = [n for n in ORDER if not n.startswith(("Root", "Cloak", "Skirt", "Scarf", "Hat_"))]

FR = np.stack([K.HR_T, K.HR_Y, K.HR_D], 1)               # frames of the hands at rest: thumb, along, back
FL = np.stack([K.HL_T, K.HL_Y, K.HL_D], 1)
GL = K.GRIP_LOCAL
FOOT_DIR = V(math.sin(K.TOE_OUT), -math.cos(K.TOE_OUT), 0)        # left foot
FOOT_LAT = V(math.cos(K.TOE_OUT), math.sin(K.TOE_OUT), 0)
HEEL_L = V(K.ANKLE_L[0], K.ANKLE_L[1], 0) - FOOT_DIR * 0.104
MX = np.diag([-1.0, 1, 1])


def _sole():
    parts, _ = G.stored(["boots"])
    s = next(p for p in parts if p.name == "soleL")
    return s.P.copy(), s.W["ToeL"].copy()


try:
    SOLE_P, SOLE_T = _sole()
except Exception:                                       # before the boots exist: heel, ball and tip
    SOLE_P = np.array([HEEL_L, HEEL_L + FOOT_LAT * 0.05, K.BALL_L * V(1, 1, 0), K.TIP_L * V(1, 1, 0)])
    SOLE_T = np.array([0, 0, 0.5, 1.0])

REST = dict(
    hx=0, hy=0, hz=0, hyaw=0, hpit=0, hrol=0, syaw=0, spit=0, srol=0, cyaw=0, cpit=0, crol=0,
    nyaw=0, npit=0, nrol=0, hdyaw=0, hdpit=0, hdrol=0,
    # staff in the right hand: middle of the grip, direction of the crystal, space of each (0 world, 1 chest), slide, twist, reversed grip
    rgx=K.GRIP[0], rgy=K.GRIP[1], rgz=K.GRIP[2], rax=0, ray=0, raz=1, rsp=0, ras=0, rsl=0, rtw=0, rtm=0, rfl=0, rht=0,
    rpx=-0.25, rpy=0.50, rpz=-0.85,
    # left wrist, space, angles of the hand against the forearm, fingers, hold on the staff
    lwx=K.WL[0], lwy=K.WL[1], lwz=K.WL[2], lsp=1, lfl=0, ltw=0, ldv=0, lcu=0, lth=0, lgr=0, lgd=-0.18, lht=0,
    lpx=0.50, lpy=0.72, lpz=-0.35,
    sru=0, srf=0, slu=0, slf=0,
    # feet: place of the flat foot, clearance of the lowest point of the sole, heel up +, yaw + = toes out, roll, toes stay flat
    Lx=K.ANKLE_L[0], Ly=K.ANKLE_L[1], Lz=0, Lp=0, Lw=0, Lr=0, Lt=1, Lk=0,
    Rx=-K.ANKLE_L[0], Ry=K.ANKLE_L[1], Rz=0, Rp=0, Rw=0, Rr=0, Rt=1, Rk=0,
)


# ---------------------------------------------------------------- the solver

def two(a, c, la, lb, pole):
    """Two-bone chain: directions of both bones and the normal of the bend; also how far the reach was used."""
    d = c - a
    L = float(np.linalg.norm(d))
    u = d / max(L, 1e-9)
    m = la + lb
    use = L / m
    L2 = min(max(L, abs(la - lb) + 1e-3), m * 0.9985)
    x = (la * la - lb * lb + L2 * L2) / (2 * L2)
    h = math.sqrt(max(la * la - x * x, 0))
    p = unit(pole - u * float(pole @ u))
    mid = a + u * x + p * h
    end = a + u * L2
    return unit(mid - a), unit(end - mid), unit(np.cross(p, u)), mid, end, use


def within(a, p, m, soft=0.05, top=0.985):
    """Pull p towards a so that the distance stays below top * m, starting gently a little earlier."""
    d = p - a
    L = float(np.linalg.norm(d))
    s = (top - soft) * m
    if L <= s:
        return p
    L2 = s + soft * m * (1 - math.exp(-(L - s) / (soft * m)))
    return a + d * (L2 / L)


def soft_plus(x, s):
    """max(x, 0) with a rounded corner."""
    return 0.5 * (x + math.sqrt(x * x + s * s)) - 0.5 * s


def above(axis, z, sl, floor=0.05, L=1.00, r=0.17):
    """Lift a staff that points down so that its crook stops on the snow."""
    if axis[2] >= 0:
        return axis
    lo = 0.0                                             # lowest allowed slope for this height of the hand
    for a in np.linspace(0, 1, 101):
        if z - (L + sl) * a - r * math.sqrt(1 - a * a) < floor:
            break
        lo = -a
    d = lo - axis[2]
    if d <= -0.03:
        return axis
    nz = axis[2] + soft_plus(d, 0.03) + 0.015
    h = unit(V(axis[0], axis[1], 0))
    return unit(h * math.sqrt(max(1 - nz * nz, 0)) + V(0, 0, nz))


def bend_frame(u, n):
    n = unit(n - u * float(n @ u))
    return np.stack([u, n, np.cross(u, n)], 1)


def _rest_bend(a, b, c):
    u1, u2 = unit(b - a), unit(c - b)
    n = unit(np.cross(u1, u2))
    return bend_frame(u1, n), bend_frame(u2, n), u2


REST_ARM = dict(L=_rest_bend(K.SL, K.EL, K.WL), R=_rest_bend(K.SR, K.ER, K.WR))
REST_LEG = dict(L=_rest_bend(K.HIP_L, K.KNEE_L, K.ANKLE_L), R=_rest_bend(K.mx(K.HIP_L), K.mx(K.KNEE_L), K.mx(K.ANKLE_L)))


def solve(c, info=None):
    """Controls -> {bone: (turn against the parent at rest axes, shift)}, plus world turns and places of the bones."""
    D, X = {"Root": np.eye(3)}, {"Root": V(0, 0, 0)}
    S = {}

    def put(n, L, off=None):
        p = PARENT[n]
        D[n] = D[p] @ L
        X[n] = X[p] + D[p] @ (HEAD[n] - HEAD[p]) + (off if off is not None else 0)

    def world(n, W, off=None):
        put(n, D[PARENT[n]].T @ W, off)

    put("Hips", ypr(c["hyaw"], c["hpit"], c["hrol"]), V(c["hx"], c["hy"], c["hz"]))
    put("Spine", ypr(c["syaw"], c["spit"], c["srol"]))
    put("Chest", ypr(c["cyaw"], c["cpit"], c["crol"]))
    hd = ypr(c["hdyaw"], c["hdpit"], c["hdrol"])
    world("Neck", slerp(D["Chest"], hd, 0.45) @ ypr(c["nyaw"], c["npit"], c["nrol"]))
    world("Head", hd)
    reach = {}

    def chest(p):
        return X["Chest"] + D["Chest"] @ (np.asarray(p, float) - HEAD["Chest"])

    def place(p, w):
        return mix(np.asarray(p, float), chest(p), w)

    def turned(v, w):
        return unit(mix(unit(np.asarray(v, float)), D["Chest"] @ unit(np.asarray(v, float)), w))

    def clavicle(s, target, up, fw):
        sg = 1 if s == "L" else -1
        t = D["Chest"].T @ (target - chest(K.SL if s == "L" else K.SR))
        t = t / max(np.linalg.norm(t), 0.25)
        a = 24 * sstep(-0.35, 1.0, t[2]) + up
        f = 16 * sstep(0.0, 1.0, -t[1]) - 10 * sstep(0.1, 0.9, t[1]) + 10 * sstep(0.1, 1.0, -t[0] * sg) + fw
        put("Shoulder" + s, rz(-f * sg) @ ry(-a * sg))
        n = "UpperArm" + s
        return X["Shoulder" + s] + D["Shoulder" + s] @ (HEAD[n] - HEAD["Shoulder" + s])

    def arm(s, wrist, pole, H=None):
        """Solve shoulder and elbow for a wrist; H = world turn of the hand or None."""
        A = chest_sh[s]
        u1, u2, n, mid, end, use = two(A, wrist, K.UPPER, K.LOWER, pole)
        F1, F2, u20 = REST_ARM[s]
        U, Lw = bend_frame(u1, n) @ F1.T, bend_frame(u2, n) @ F2.T
        reach["arm" + s] = use
        return U, Lw, u2, u20, end

    chest_sh = {}
    # ---- right arm and staff
    axis = turned((c["rax"], c["ray"], c["raz"]), c["ras"])
    grip = place((c["rgx"], c["rgy"], c["rgz"]), c["rsp"])
    axis = above(axis, float(grip[2]), c["rsl"])
    pole = D["Chest"] @ V(c["rpx"], c["rpy"], c["rpz"])
    thumb = axis * (1 if c["rfl"] < 0.5 else -1)
    chest_sh["R"] = clavicle("R", grip, c["sru"], c["srf"])
    f = unit(grip - chest_sh["R"])
    H = None
    for _ in range(14):
        y = f - thumb * float(f @ thumb)
        ln = np.linalg.norm(y)
        y = unit(y) if ln > 1e-4 else unit(np.cross(thumb, V(1, 0, 0)))
        off = math.degrees(math.asin(np.clip(float(f @ thumb), -1, 1)))          # how far the wrist would have to give
        tl = float(np.clip(off, -24, 24))
        b = np.cross(y, thumb)
        Fh = np.stack([thumb, y, b], 1)
        T = about(b, tl)                                                         # the shaft may lie a little across the palm
        T = T if float((T @ y) @ f) >= float(y @ f) else about(b, -tl)
        Fh = T @ Fh
        if c["rht"]:
            Fh = about(thumb, c["rht"]) @ Fh
        wrist = within(chest_sh["R"], grip - Fh @ GL, K.UPPER + K.LOWER)
        U, Lw, u2, u20, end = arm("R", wrist, pole)
        f = unit(f * 0.35 + u2 * 0.65)
    H = Fh @ FR.T
    world("UpperArmR", U)
    tw = twist_of(Lw.T @ H, u20)
    world("LowerArmR", Lw @ about(u20, tw * 0.5))
    world("HandR", H)
    st = between(V(0, 0, 1), axis) @ rz(c["rtw"])
    if c["rtm"] > 0:                                                             # the crook turns with the hand that holds the shaft
        B = H if c["rfl"] < 0.5 else H @ rx(180)
        st = slerp(st, between(unit(B @ V(0, 0, 1)), axis) @ B @ rz(c["rtw"]), min(c["rtm"], 1.0))
    world("Staff", st)
    g = X["HandR"] + H @ (HEAD["Staff"] - HEAD["HandR"])                         # where the closed hand holds
    sl = c["rsl"]
    if axis[2] > 0.25:                                                           # the foot of the staff stays on the snow: the hand slides down the shaft
        sl += soft_plus(-(float(g[2]) + (sl - K.GRIP[2]) * axis[2]), 0.004) / axis[2]
    X["Staff"] = g + axis * sl
    S["Staff"] = axis * sl
    put("StaffTip", np.eye(3))
    put("FingersR", np.eye(3))
    put("ThumbR", np.eye(3))

    # ---- left arm
    pole = D["Chest"] @ V(c["lpx"], c["lpy"], c["lpz"])
    w = place((c["lwx"], c["lwy"], c["lwz"]), c["lsp"])
    gr = float(np.clip(c["lgr"], 0, 1))
    if gr > 0:
        gp = g + axis * c["lgd"]
        chest_sh["L"] = clavicle("L", mix(w, gp, gr), c["slu"], c["slf"])
        f = unit(gp - chest_sh["L"])
        for _ in range(14):
            y = f - axis * float(f @ axis)
            y = unit(y) if np.linalg.norm(y) > 1e-4 else V(0, -1, 0)
            tl = float(np.clip(math.degrees(math.asin(np.clip(float(f @ axis), -1, 1))), -24, 24))
            b = np.cross(axis, y)
            Fh = np.stack([axis, y, b], 1)
            T = about(b, tl)
            T = T if float((T @ y) @ f) >= float(y @ f) else about(b, -tl)
            Fh = T @ Fh
            if c["lht"]:
                Fh = about(axis, c["lht"]) @ Fh
            gw = within(chest_sh["L"], gp - Fh @ GL, K.UPPER + K.LOWER)
            U, Lw, u2, u20, end = arm("L", gw, pole)
            f = unit(f * 0.35 + u2 * 0.65)
        Hg = Fh @ FL.T
        w = mix(w, gw, gr)
    else:
        chest_sh["L"] = clavicle("L", w, c["slu"], c["slf"])
    w = within(chest_sh["L"], w, K.UPPER + K.LOWER)
    U, Lw, u2, u20, end = arm("L", w, pole)
    # the free hand follows the forearm, with a little bend of its own
    T0, Y0, B0 = FL[:, 0], FL[:, 1], FL[:, 2]
    Hf = Lw @ about(u20, c["ltw"]) @ about(T0, -c["lfl"]) @ about(B0, c["ldv"])
    H = slerp(Hf, Hg, gr) if gr > 0 else Hf
    world("UpperArmL", U)
    tw = twist_of(Lw.T @ H, u20)
    world("LowerArmL", Lw @ about(u20, tw * 0.5))
    world("HandL", H)
    cu = mix(c["lcu"], 78, gr)
    put("FingersL", about(T0, -cu))
    put("ThumbL", about(unit(Y0 * 0.8 + B0 * 0.2), mix(c["lth"], 42, gr)) @ about(T0, -mix(c["lth"] * 0.4, 28, gr)))

    # ---- legs
    for s in "LR":
        sg = 1 if s == "L" else -1
        m = np.eye(3) if s == "L" else MX
        A0, B0_, H0 = m @ K.ANKLE_L, m @ K.BALL_L, m @ HEEL_L
        lat, dr = m @ FOOT_LAT * sg, m @ FOOT_DIR                               # lat points to +X on both sides
        yaw = c[s + "w"] * sg
        p = c[s + "p"]
        F = rz(yaw) @ about(lat, p) @ about(dr, -c[s + "r"] * sg)
        toe = min(max(p, 0), 58) * c[s + "t"]
        Tl = about(lat, -toe)
        base = V(c[s + "x"], c[s + "y"], 0)
        bg, hg = rz(yaw) @ (B0_ - A0 * V(1, 1, 0)), rz(yaw) @ (H0 - A0 * V(1, 1, 0))
        if p >= 0:
            ank = base + bg + F @ (A0 - B0_)
        else:
            ank = base + hg + F @ (A0 - H0)
        P = SOLE_P @ m.T
        q = (P - A0) @ F.T
        qt = (B0_ - A0) @ F.T + (P - B0_) @ (F @ Tl).T
        low = (q * (1 - SOLE_T)[:, None] + qt * SOLE_T[:, None])[:, 2].min() + ank[2]
        ank[2] += c[s + "z"] - low
        # the knee bends in the plane that belongs to hips and foot together, so it never flips when the foot swings high
        side = unit(unit(D["Hips"] @ V(1, 0, 0)) * 0.55 + unit(rz(yaw) @ lat) * 0.45)
        side = rz(c[s + "k"] * sg) @ side
        put("Thigh" + s, np.eye(3))
        a = X["Thigh" + s]
        if c[s + "z"] > 0.02:
            ank = within(a, ank, K.THIGH + K.SHIN, 0.04, 0.992)
        u1, u2, n, mid, end, use = two(a, ank, K.THIGH, K.SHIN, np.cross(unit(ank - a), side))
        reach["leg" + s] = use
        F1, F2, u20 = REST_LEG[s]
        world("Thigh" + s, bend_frame(u1, n) @ F1.T)
        Lw = bend_frame(u2, n) @ F2.T
        tw = float(np.clip(twist_of(Lw.T @ F, u20), -40, 40))
        world("Shin" + s, Lw @ about(u20, tw * 0.35))
        world("Foot" + s, F)
        put("Toe" + s, Tl)
    for n in ORDER:
        if n not in D:
            put(n, np.eye(3))
    if info is not None:
        info.update(reach=reach, D=D, X=X, axis=axis, grip=g)
    # turns and shifts in the axes of each bone, as pose bones want them
    out = {}
    for n in KEYED:
        L = D[PARENT[n]].T @ D[n]
        q = quat(RESTM[n].T @ L @ RESTM[n])
        t = V(0, 0, 0)
        if n == "Hips":
            t = RESTM[n].T @ V(c["hx"], c["hy"], c["hz"])
        elif n == "Staff":
            t = RESTM[n].T @ (D["HandR"].T @ S["Staff"])
        out[n] = (q, t)
    return out


# ---------------------------------------------------------------- curves

class Keys:
    """Curves through poses. keys: [(time, {control: value})]; missing controls keep their own rhythm.
    drag: {control: delay in seconds}. loop: length of the cycle or None. smooth: controls drawn with a C2 spline."""

    def __init__(self, keys, loop=None, base=None, drag=None, smooth=()):
        self.loop, self.base, self.drag = loop, {**REST, **(base or {})}, drag or {}
        ch = {}
        for t, d in keys:
            for k, v in d.items():
                ch.setdefault(k, []).append((t, v))
        self.f = {}
        for k, a in ch.items():
            if k not in REST:
                raise KeyError(k)
            a = sorted(a)
            t, v = np.array([q[0] for q in a], float), np.array([q[1] for q in a], float)
            if loop:
                if t[0] <= 1e-9 and t[-1] >= loop - 1e-9:
                    t, v = t[:-1], v[:-1]
                n = len(t)
                if n == 1:
                    self.base[k] = v[0]
                    continue
                t = np.concatenate([t - loop, t, t + loop])
                v = np.tile(v, 3)
            if len(t) == 1:
                self.base[k] = v[0]
                continue
            self.f[k] = (cubic if k in smooth and len(t) > 2 else pchip)(t, v), t[0], t[-1]

    def __call__(self, t):
        o = dict(self.base)
        for k, (f, a, b) in self.f.items():
            u = t - self.drag.get(k, 0)
            if self.loop:
                u = u % self.loop
            else:
                u = min(max(u, a), b)
            o[k] = float(f(np.array([u]))[0])
        return o


def vec(p, x, y, z):
    """Three controls at once: vec("rg", x, y, z)."""
    return {p + "x": x, p + "y": y, p + "z": z}
