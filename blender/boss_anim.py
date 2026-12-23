"""Posing and timing for Old Cinderbelly and the cinderlings.

Poses are written in plain directions, not bone axes: every turn is about the bone's own joint, in the axes of the
resting creature as carried along by the parent bone. Degrees.
    rx +  the top leans towards the front (-Y), a hanging limb swings back
    ry +  the top leans to his left (+X)
    rz +  the front turns to his left (+X)
Keys are (time, value[, ease]); ease tells how the value travels to this key from the one before:
    s smooth through the keys (default), io ease in and out, in2..in5 falls faster and faster, out2..out5 lands softly, lin, hold
"""
import math
import sys

import numpy as np

if "bpy" in sys.modules:
    import bpy
else:
    try:
        import bpy
    except ImportError:
        bpy = None

TAU = math.tau
FPS = 30


def ease_fn(kind, u):
    if kind == "lin":
        return u
    if kind == "io":
        return u * u * (3 - 2 * u)
    if kind == "io5":
        return u ** 3 * (u * (6 * u - 15) + 10)
    if kind == "hold":
        return (u >= 1).astype(float)
    if kind.startswith("in"):
        return u ** float(kind[2:] or 2)
    if kind.startswith("out"):
        return 1 - (1 - u) ** float(kind[3:] or 2)
    raise ValueError(kind)


def curve(keys, t, loop=None):
    """Value of a list of keys at the times t."""
    K = sorted([(k[0], float(k[1]), k[2] if len(k) > 2 else "s") for k in keys], key=lambda k: k[0])
    if loop:
        if K[-1][0] < loop - 1e-6:
            K = K + [(loop, K[0][1], K[0][2])]
        t = np.mod(t, loop)
    T = np.array([k[0] for k in K])
    V = np.array([k[1] for k in K])
    n = len(K)
    if n == 1:
        return np.full(len(t), V[0])
    # tangents for smooth stretches, flat at turning points
    M = np.zeros(n)
    for i in range(n):
        if loop:
            a = i - 1 if i > 0 else n - 2
            b = i + 1 if i < n - 1 else 1
            ta = T[a] - (loop if i == 0 else 0)
            tb = T[b] + (loop if i == n - 1 else 0)
        else:
            if i in (0, n - 1):
                continue
            a, b, ta, tb = i - 1, i + 1, T[i - 1], T[i + 1]
        d0, d1 = (V[i] - V[a]) / max(T[i] - ta, 1e-9), (V[b] - V[i]) / max(tb - T[i], 1e-9)
        if d0 * d1 > 0:
            m = (V[b] - V[a]) / (tb - ta)
            M[i] = math.copysign(min(abs(m), 3 * abs(d0), 3 * abs(d1)), m)
    out = np.empty(len(t))
    idx = np.clip(np.searchsorted(T, t, side="right") - 1, 0, n - 2)
    for i in range(n - 1):
        s = idx == i
        if not s.any():
            continue
        h = max(T[i + 1] - T[i], 1e-9)
        u = np.clip((t[s] - T[i]) / h, 0, 1)
        e = K[i + 1][2]
        if e == "s":
            u2, u3 = u * u, u ** 3
            out[s] = (2 * u3 - 3 * u2 + 1) * V[i] + (u3 - 2 * u2 + u) * h * M[i] + (-2 * u3 + 3 * u2) * V[i + 1] + (u3 - u2) * h * M[i + 1]
        else:
            out[s] = V[i] + (V[i + 1] - V[i]) * ease_fn(e, u)
    out[t < T[0]] = V[0]
    out[t > T[-1]] = V[-1]
    return out


# ------------------------------------------------------------------ rotations, stacked by frame
def R3(rx, ry, rz):
    """Rz Ry Rx for arrays of degrees."""
    a, b, c = (np.radians(np.asarray(x, float)) for x in (rx, ry, rz))
    ca, sa, cb, sb, cc, sc = np.cos(a), np.sin(a), np.cos(b), np.sin(b), np.cos(c), np.sin(c)
    o = np.empty(np.broadcast(a, b, c).shape + (3, 3))
    o[..., 0, 0] = cc * cb
    o[..., 0, 1] = cc * sb * sa - sc * ca
    o[..., 0, 2] = cc * sb * ca + sc * sa
    o[..., 1, 0] = sc * cb
    o[..., 1, 1] = sc * sb * sa + cc * ca
    o[..., 1, 2] = sc * sb * ca - cc * sa
    o[..., 2, 0] = -sb
    o[..., 2, 1] = cb * sa
    o[..., 2, 2] = cb * ca
    return o


def un(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def ortho(M):
    u, _, vt = np.linalg.svd(M)
    d = np.sign(np.linalg.det(u @ vt))
    u = u.copy()
    u[..., :, 2] *= d[..., None]
    return u @ vt


def between(a, b):
    """Shortest turn from direction a to b (stacked)."""
    a, b = un(a), un(b)
    a, b = np.broadcast_arrays(a, b)
    v = np.cross(a, b)
    c = np.sum(a * b, -1)
    K = np.zeros(a.shape[:-1] + (3, 3))
    K[..., 0, 1], K[..., 0, 2], K[..., 1, 0] = -v[..., 2], v[..., 1], v[..., 2]
    K[..., 1, 2], K[..., 2, 0], K[..., 2, 1] = -v[..., 0], -v[..., 1], v[..., 0]
    return np.eye(3) + K + K @ K / np.maximum(1 + c, 1e-6)[..., None, None]


def quat(R):
    """Rotation matrices (F, 3, 3) to unit quaternions w x y z without sign jumps."""
    F = len(R)
    q = np.empty((F, 4))
    for f in range(F):
        m = R[f]
        t = np.trace(m)
        if t > 0:
            s = math.sqrt(t + 1) * 2
            v = (s / 4, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s)
        else:
            i = int(np.argmax(np.diag(m)))
            j, k = (i + 1) % 3, (i + 2) % 3
            s = math.sqrt(max(m[i, i] - m[j, j] - m[k, k] + 1, 1e-12)) * 2
            v = [0] * 4
            v[0] = (m[k, j] - m[j, k]) / s
            v[1 + i] = s / 4
            v[1 + j] = (m[j, i] + m[i, j]) / s
            v[1 + k] = (m[k, i] + m[i, k]) / s
        v = np.array(v)
        v /= np.linalg.norm(v)
        if f and v @ q[f - 1] < 0:
            v = -v
        q[f] = v
    if q[0, 0] < 0:
        q = -q
    return q


def slerpR(A, B, w):
    """Blend rotations A to B by w (F,)."""
    qa, qb = quat(A), quat(B)
    d = np.sum(qa * qb, 1)
    qb = np.where(d[:, None] < 0, -qb, qb)
    d = np.clip(abs(d), 0, 1)
    th = np.arccos(d)
    s = np.sin(th)
    near = s < 1e-5
    a = np.where(near, 1 - w, np.sin((1 - w) * th) / np.where(near, 1, s))
    b = np.where(near, w, np.sin(w * th) / np.where(near, 1, s))
    q = un(qa * a[:, None] + qb * b[:, None])
    w_, x, y, z = q.T
    return np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w_), 2 * (x * z + y * w_), 2 * (x * y + z * w_), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w_), 2 * (x * z - y * w_), 2 * (y * z + x * w_), 1 - 2 * (x * x + y * y)], 1).reshape(-1, 3, 3)


# ------------------------------------------------------------------ the skeleton
class Rig:
    def __init__(self, bones):
        """bones: ordered dict name: (parent, head, tail)"""
        self.names = list(bones)
        self.par = {n: b[0] for n, b in bones.items()}
        self.head = {n: np.array(b[1], float) for n, b in bones.items()}
        self.tail = {n: np.array(b[2], float) for n, b in bones.items()}
        self.chains = {}    # two-bone limbs solved to a target
        self.aims = {}      # one-bone legs that reach for a spot on the ground
        self.springs = []   # (bone, frequency, damping, gain, limit, tip)
        self.hinges = {}    # bone: (axis, freq, damping, lo, hi, drive)

    def chain(self, name, bones, pole, absolute=False, grip=None, toe=None, heel=None, w0=1.0):
        a, b, c = bones
        h1, h2, h3 = self.head[a], self.head[b], self.head[c]
        ax = un(h3 - h1)
        off = (h2 - h1) - ax * ((h2 - h1) @ ax)
        p = un(off) if np.linalg.norm(off) > 0.04 * np.linalg.norm(h3 - h1) else un(np.array(pole, float) - ax * (np.array(pole, float) @ ax))
        self.chains[name] = dict(bones=bones, pole=p, absolute=absolute, grip=None if grip is None else np.array(grip, float), toe=None if toe is None else np.array(toe, float), heel=None if heel is None else np.array(heel, float), w0=w0)


class Clip:
    def __init__(self, name, length, loop=False):
        self.name, self.length, self.loop = name, length, loop
        self.n = round(length * FPS)
        self.t = np.arange(self.n + 1) / FPS
        self.ch = {}
        self.report = {}

    def k(self, chan, *keys):
        """Keys for one channel, or several channels 'a,b' at once; adds up with what is there."""
        for c in chan.split(","):
            self.add(c.strip(), curve(keys, self.t, self.length if self.loop else None))
        return self

    def pair(self, chan, *keys, late=0.0, amount=1.0):
        """The same on both sides: chan has a * where L or R goes. Mirrors what must be mirrored."""
        flip = -1 if chan.split(".")[1] in ("ry", "rz", "x") else 1
        self.k(chan.replace("*", "L"), *keys)
        self.k(chan.replace("*", "R"), *[(min(k[0] + late, self.length), k[1] * flip * amount, *k[2:]) for k in keys])
        return self

    def add(self, chan, v):
        v = np.broadcast_to(np.asarray(v, float), self.t.shape)
        self.ch[chan] = self.ch.get(chan, 0) + v
        return self

    def osc(self, chan, amp, cycles=1.0, phase=0.0, env=None):
        w = amp * np.sin(TAU * (cycles * self.t / self.length + phase))
        return self.add(chan, w if env is None else w * curve(env, self.t, self.length if self.loop else None))

    def shake(self, chan, amp, hz, env=None, seed=0):
        """Trembling: a few sines that do not repeat within the clip, or repeat with a loop."""
        r = np.random.default_rng(seed)
        w = 0
        for k in range(4):
            f = hz * (0.7 + 0.25 * k)
            if self.loop:
                f = max(1, round(f * self.length)) / self.length
            w = w + np.sin(TAU * (f * self.t + r.random())) * (1 - 0.18 * k)
        w = w * amp / 2.2
        return self.add(chan, w if env is None else w * curve(env, self.t, self.length if self.loop else None))

    def g(self, chan, d=0.0):
        return np.asarray(self.ch.get(chan, d)) + np.zeros_like(self.t)


def solve(rig, clip):
    """All frames of a clip. Returns {bone: dict(loc, R, S)} and the world motion {bone: (M, t)}."""
    F = len(clip.t)
    g = clip.g
    D, G = {}, {}
    done = {b: (n, i) for n, c in rig.chains.items() for i, b in enumerate(c["bones"])}
    springs = {s[0]: s for s in rig.springs}
    over = 0.0

    def push(b, loc, R, S=None):
        p = rig.par[b]
        h = rig.head[b]
        RS = R if S is None else R @ S
        if p is None:
            M, t = RS, h + loc - np.einsum("fij,j->fi", RS, h)
        else:
            Mp, tp = G[p]
            M = Mp @ RS
            t = np.einsum("fij,fj->fi", Mp, h + loc) + tp - np.einsum("fij,j->fi", M, h)
        D[b] = dict(loc=loc, R=R, S=S)
        G[b] = (M, t)

    for b in rig.names:
        if b in D:
            continue
        loc = np.stack([g(b + ".x"), g(b + ".y"), g(b + ".z")], 1)
        R = R3(g(b + ".rx"), g(b + ".ry"), g(b + ".rz"))
        S = None
        if any(b + s in clip.ch for s in (".sq", ".sx", ".sy", ".sz")):
            q = 1 + g(b + ".sq")
            side = 1 / np.sqrt(q)
            S = np.zeros((F, 3, 3))
            S[:, 0, 0], S[:, 1, 1], S[:, 2, 2] = side * (1 + g(b + ".sx")), side * (1 + g(b + ".sy")), q * (1 + g(b + ".sz"))
        if b in done:
            name, i = done[b]
            c = rig.chains[name]
            b1, b2, b3 = c["bones"]
            h1, h2, h3 = rig.head[b1], rig.head[b2], rig.head[b3]
            Mp, tp = G[rig.par[b1]]
            iM = np.linalg.inv(Mp)
            # where the end should be, and how it is turned, in the world
            Rw = R3(g(name + ".rx"), g(name + ".ry"), g(name + ".rz"))
            pos = np.stack([g(name + ".x"), g(name + ".y"), g(name + ".z")], 1)
            if c["absolute"]:
                T = pos - np.einsum("fij,j->fi", Rw, (c["grip"] if c["grip"] is not None else h3) - h3)
            else:
                T = h3 + pos
                for key in ("toe", "heel"):
                    if name + "." + key in clip.ch and c[key] is not None:
                        # roll over the toes (heel up) or over the heel (toes up)
                        piv = c[key]
                        r = R3(g(name + "." + key) * (1 if key == "toe" else -1), 0 * clip.t, 0 * clip.t)
                        T = T + np.einsum("fij,j->fi", Rw, piv - h3) - np.einsum("fij,j->fi", Rw @ r, piv - h3)
                        Rw = Rw @ r
            w = np.clip(g(name + ".w", c["w0"]), 0, 1)
            # everything below happens in the parent's resting space
            Tl = np.einsum("fij,fj->fi", iM, T - tp)
            H = h1 + loc
            l1, l2 = np.linalg.norm(h2 - h1), np.linalg.norm(h3 - h2)
            v = Tl - H
            d = np.linalg.norm(v, axis=1)
            lim = (l1 + l2) * 0.9995
            ov = np.where(w > 0.5, d - lim, -1)
            over = max(over, float(ov.max()))
            if ov.max() > 0.02:
                bad = np.nonzero(ov > 0.02)[0]
                clip.report.setdefault("reach", {})[name] = (round(float(ov.max()), 2), round(float(ov.argmax()) / FPS, 2), f"{bad[0] / FPS:.2f}-{bad[-1] / FPS:.2f}")
            else:
                clip.report.setdefault("reach", {}).pop(name, None)
            dc = np.clip(d, abs(l1 - l2) * 1.02 + 1e-6, lim)
            u = un(v)
            p0 = c["pole"]
            pw = np.broadcast_to(p0, (F, 3)) + np.stack([g(name + ".px"), g(name + ".py"), g(name + ".pz")], 1)
            pl = un(pw - u * np.sum(pw * u, 1, keepdims=True))
            ca = np.clip((l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc), -1, 1)
            sa = np.sqrt(1 - ca * ca)
            d1 = u * ca[:, None] + pl * sa[:, None]
            K = H + d1 * l1
            d2 = un(H + u * dc[:, None] - K)

            def frame(a, p):
                s = un(np.cross(a, p))
                return np.stack([un(a), s, np.cross(un(a), s)], -1)

            rest1 = frame((h2 - h1)[None], p0[None])[0]
            side0 = rest1[:, 1]
            rest2 = np.stack([un(h3 - h2), un(side0 - un(h3 - h2) * (side0 @ un(h3 - h2))), np.zeros(3)], -1)
            rest2[:, 2] = np.cross(rest2[:, 0], rest2[:, 1])
            now1 = frame(d1, pl)
            s1 = now1[..., 1]
            s2 = un(s1 - d2 * np.sum(s1 * d2, 1, keepdims=True))
            now2 = np.stack([d2, s2, np.cross(d2, s2)], -1)
            Ra = now1 @ rest1.T
            Rb = np.swapaxes(Ra, 1, 2) @ (now2 @ rest2.T)
            Fa, Fb = R, R3(g(b2 + ".rx"), g(b2 + ".ry"), g(b2 + ".rz"))
            Fc = R3(g(b3 + ".rx"), g(b3 + ".ry"), g(b3 + ".rz"))
            if (w < 1).any():
                Ra, Rb = slerpR(Fa, Ra, w), slerpR(Fb, Rb, w)
            zero = np.zeros((F, 3))
            push(b1, loc, Ra)
            push(b2, zero, Rb)
            Rc = ortho(np.linalg.inv(G[b2][0]) @ Rw)
            if (w < 1).any():
                Rc = slerpR(Fc, Rc, w)
            push(b3, zero, Rc)
            continue
        if b in rig.aims:
            # one stiff leg: turn it at the hip and let it give a little in length so that the paw stays put
            Mp, tp = G[rig.par[b]]
            tip = rig.tail[b]
            T = tip + np.stack([g(b + ".x"), g(b + ".y"), g(b + ".z")], 1)
            Tl = np.einsum("fij,fj->fi", np.linalg.inv(Mp), T - tp)
            r0 = tip - rig.head[b]
            v = Tl - rig.head[b]
            k = np.linalg.norm(v, axis=1) / np.linalg.norm(r0)
            lo, hi = rig.aims[b]
            k = np.clip(k, lo, hi)
            Ra = between(r0[None], v) @ R
            ax = un(r0)
            S = np.eye(3) + (k - 1)[:, None, None] * np.outer(ax, ax)
            push(b, np.zeros((F, 3)), Ra, S)
            D[b]["k"] = k
            continue
        if b in springs and rig.par[b] is not None:
            _, hz, damp, gain, limit, tip = springs[b]
            tip = rig.tail[b] if tip is None else np.asarray(tip, float)
            Mp, tp = G[rig.par[b]]
            r0 = tip - rig.head[b]
            base = np.einsum("fij,j->fi", R, r0)
            X = np.einsum("fij,fj->fi", Mp, rig.head[b] + loc + base) + tp
            sub = 8
            dt = 1 / FPS / sub
            reps = 5 if clip.loop else 1
            Xf = X[:-1] if clip.loop else X
            path = np.concatenate([Xf] * reps) if clip.loop else np.concatenate([X[:1], X[:1], X])
            tt = np.arange(len(path))
            fine = np.arange(0, len(path) - 1 + 1e-9, 1 / sub)
            fx = np.stack([np.interp(fine, tt, path[:, c]) for c in range(3)], 1)
            ker = np.hanning(2 * sub + 1)
            ker /= ker.sum()
            pad = np.pad(fx, ((sub, sub), (0, 0)), mode="edge")
            fx = np.stack([np.convolve(pad[:, c], ker, "valid") for c in range(3)], 1)
            acc = np.zeros_like(fx)
            acc[1:-1] = (fx[2:] - 2 * fx[1:-1] + fx[:-2]) / dt ** 2
            w0 = TAU * hz
            x, vel = np.zeros(3), np.zeros(3)
            out = np.zeros((len(path), 3))
            for i in range(len(fine)):
                a = -w0 * w0 * x - 2 * damp * w0 * vel - acc[i]
                vel = vel + a * dt
                x = x + vel * dt
                if i % sub == 0:
                    out[i // sub] = x
            if clip.loop:
                m = len(Xf)
                x = out[-m:]
                x = np.concatenate([x, x[:1]])
            else:
                x = out[2:]
            x = np.einsum("fji,fj->fi", ortho(Mp), x) * gain
            if b + ".loose" in clip.ch:           # how freely it swings, over the clip
                x = x * clip.g(b + ".loose")[:, None]
            ln = np.linalg.norm(r0)
            lim = math.tan(math.radians(limit)) * ln
            m = np.linalg.norm(x, axis=1, keepdims=True)
            x = x * (np.tanh(m / lim) * lim / np.maximum(m, 1e-9))
            R = between(base, base + x) @ R
        if b in rig.hinges:
            ax, hz, damp, lo, hi, drive = rig.hinges[b]
            want = g(b + ".open")
            Mp, tp = G[rig.par[b]]
            mid = (rig.head[b] + rig.tail[b]) / 2
            sub = 12
            dt = 1 / FPS / sub
            reps = 5 if clip.loop else 1
            Wf = want[:-1] if clip.loop else want
            path = np.concatenate([Wf] * reps) if clip.loop else want
            # pushes from the body's own jolts, along the door's opening direction
            X = np.einsum("fij,j->fi", Mp, mid) + tp
            Xp = np.concatenate([X[:-1]] * reps) if clip.loop else X
            A_ = np.zeros_like(Xp)
            A_[1:-1] = (Xp[2:] - 2 * Xp[1:-1] + Xp[:-2]) * FPS ** 2
            nrm = np.einsum("fij,j->fi", Mp, np.array(ax["n"], float))
            nn = np.concatenate([nrm[:-1]] * reps) if clip.loop else nrm
            acc = -np.sum(A_ * nn, 1) * drive
            w0 = TAU * hz
            x, vel = path[0], 0.0
            out = np.zeros(len(path))
            for i in range(len(path)):
                out[i] = x
                j = min(i + 1, len(path) - 1)
                for s in range(sub):
                    u = s / sub
                    tgt = path[i] + (path[j] - path[i]) * u
                    a = -w0 * w0 * (x - tgt) - 2 * damp * w0 * vel + acc[i] + (acc[j] - acc[i]) * u
                    vel += a * dt
                    x += vel * dt
                    if x < lo:
                        x, vel = lo, -vel * 0.35
                    if x > hi:
                        x, vel = hi, -vel * 0.35
            if clip.loop:
                m = len(Wf)
                out = np.concatenate([out[-m:], out[-m:][:1]])
            ang = np.radians(out)
            a = np.array(ax["axis"], float)
            K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
            R = (np.eye(3) + np.sin(ang)[:, None, None] * K + (1 - np.cos(ang))[:, None, None] * (K @ K)) @ R
        push(b, loc, R, S)
    clip.report["overreach"] = round(over, 4)
    return D, G


def lows(rig, G, verts, who, bones=None):
    """Lowest point of each bone's own metal, frame by frame."""
    out = {}
    for b in bones or rig.names:
        v = verts[who == b]
        if len(v):
            M, t = G[b]
            out[b] = np.einsum("fj,vj->fv", M[:, 2, :], v).min(1) + t[:, 2]
    return out


def stand(rig, clip, verts, who, limbs, passes=3, floor=0.0):
    """Lift the targets of limbs just enough that nothing dips under the ground. limbs: {channel prefix: [bones]}"""
    for _ in range(passes):
        _, G = solve(rig, clip)
        worst = 0
        for pre, bs in limbs.items():
            lo = np.min(list(lows(rig, G, verts, who, bs).values()), axis=0) - floor
            up = np.maximum(-lo, 0)
            worst = max(worst, up.max())
            clip.add(pre + ".z", up)
        if worst < 5e-4:
            break
    return clip


def rein(rig, clip, chain, limit=0.985, passes=6):
    """Pull the target of an absolute limb in towards its shoulder wherever the limb is too short; heights stay."""
    c = rig.chains[chain]
    b1, b2, b3 = c["bones"]
    h1, h2, h3 = rig.head[b1], rig.head[b2], rig.head[b3]
    L = (np.linalg.norm(h2 - h1) + np.linalg.norm(h3 - h2)) * limit
    ker = np.hanning(9)[1:-1]
    ker /= ker.sum()
    for _ in range(passes):
        _, G = solve(rig, clip)
        g = clip.g
        Mp, tp = G[rig.par[b1]]
        H = np.einsum("fij,j->fi", Mp, h1) + tp
        Rw = R3(g(chain + ".rx"), g(chain + ".ry"), g(chain + ".rz"))
        T = np.stack([g(chain + ".x"), g(chain + ".y"), g(chain + ".z")], 1) - np.einsum("fij,j->fi", Rw, c["grip"] - h3)
        v = T - H
        flat = np.linalg.norm(v[:, :2], axis=1)
        room = np.sqrt(np.maximum(L * L - v[:, 2] ** 2, 0.04))
        k = np.clip(1 - room / np.maximum(flat, 1e-6), 0, 1) * (clip.g(chain + ".w", c["w0"]) > 0.02)
        if (k * flat).max() < 0.01:
            break
        pull = -v[:, :2] * k[:, None]
        for i, ax in enumerate("xy"):
            x = np.pad(pull[:, i], 3, mode="edge")
            y = np.convolve(x, ker, "valid")
            clip.add(f"{chain}.{ax}", np.where(np.abs(y) > np.abs(pull[:, i]), y, pull[:, i]))
    return clip


def bend_clear(rig, clip, verts, who, arms, floor=0.12, passes=10):
    """Free-swinging arms: bend the elbow a little more wherever the fist would scrape the ground.
    arms: {fist bone: (forearm bone, chain)}"""
    ker = np.array([1, 3, 5, 6, 5, 3, 1], float)
    ker /= ker.sum()
    for _ in range(passes):
        _, G = solve(rig, clip)
        worst = 0
        for fist, (fore, chain) in arms.items():
            lo = lows(rig, G, verts, who, [fist])[fist]
            free = 1 - np.clip(clip.g(chain + ".w", rig.chains[chain]["w0"]), 0, 1)
            need = np.clip(floor - lo, 0, 1.2) * (free > 0.5)
            worst = max(worst, need.max())
            if need.max() < 0.02:
                continue
            # spread the correction in time so that it reads as a bent arm, not a twitch
            need = np.maximum(need, 0)
            x = need[:-1] if clip.loop else need
            pad = np.concatenate([x[-3:], x, x[:3]]) if clip.loop else np.pad(x, 3, mode="edge")
            y = np.maximum(np.convolve(pad, ker, "valid"), x * 0.8)
            if clip.loop:
                y = np.append(y, y[0])
            clip.add(fore + ".rx", -17.0 * y)
        if worst < 0.02:
            break
    return clip


# ------------------------------------------------------------------ into Blender
def make_armature(sc, name, bones, pre):
    """Armature object. name: object name as exported."""
    vl = sc.view_layers[0]
    ob = bpy.data.objects.get(name)
    if ob:
        ad = ob.data
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.armatures.remove(ad)
    ad = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, ad)
    sc.collection.objects.link(ob)
    vl.update()
    vl.objects.active = ob
    with bpy.context.temp_override(scene=sc, view_layer=vl, active_object=ob, object=ob, selected_objects=[ob]):
        bpy.ops.object.mode_set(mode="EDIT")
        for n, (p, h, t) in bones.items():
            b = ad.edit_bones.new(n)
            b.head, b.tail = h, t
            b.roll = 0
            if p:
                b.parent = ad.edit_bones[p]
                b.use_connect = False
        bpy.ops.object.mode_set(mode="OBJECT")
    for pb in ob.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return ob


def bake(ob, rig, clip, pre):
    """Write a solved clip as an action with one key per frame; returns the action and the world motion."""
    D, G = solve(rig, clip)
    an = f"{pre}_{clip.name}"
    old = bpy.data.actions.get(an)
    if old:
        bpy.data.actions.remove(old)
    act = bpy.data.actions.new(an)
    act.use_fake_user = True
    slot = act.slots.new(id_type="OBJECT", name=ob.name)
    cb = act.layers.new("Base").strips.new(type="KEYFRAME").channelbag(slot, ensure=True)
    F = len(clip.t)
    fr = np.arange(F, dtype=np.float32)

    def put_curve(path, i, v, grp):
        fc = cb.fcurves.new(path, index=i, group_name=grp)
        fc.keyframe_points.add(F)
        co = np.empty(2 * F, np.float32)
        co[0::2], co[1::2] = fr, v
        fc.keyframe_points.foreach_set("co", co)
        fc.keyframe_points.foreach_set("interpolation", np.full(F, 1, np.int8) if False else [1] * F)
        fc.update()

    for b in rig.names:
        if b == "Root":
            continue
        B = np.array(ob.data.bones[b].matrix_local)[:3, :3]
        d = D[b]
        q = quat(B.T @ d["R"] @ B)
        for i in range(4):
            put_curve(f'pose.bones["{b}"].rotation_quaternion', i, q[:, i], b)
        loc = d["loc"] @ B
        if abs(loc).max() > 1e-5:
            for i in range(3):
                put_curve(f'pose.bones["{b}"].location', i, loc[:, i], b)
        if d["S"] is not None:
            s = np.einsum("ji,fjk,ki->fi", B, d["S"], B)
            if abs(s - 1).max() > 1e-4:
                for i in range(3):
                    put_curve(f'pose.bones["{b}"].scale', i, s[:, i], b)
    act.frame_start, act.frame_end = 0, F - 1
    act.use_frame_range = True
    act.use_cyclic = clip.loop
    clip.solved = D
    return act, slot, G


def dump(path, ob, rig, solved, meshes):
    """Everything the game file needs, as plain arrays. solved: {clip: (Clip, D)}; meshes: list of dicts with
    name, object, material, optional bone and origin, and joint (bone name per vertex) or None."""
    import json
    names = rig.names
    d = {}
    rest = np.stack([np.array(ob.data.bones[n].matrix_local) for n in names])
    d["rest"] = rest
    moves, scales = np.zeros(len(names), bool), np.zeros(len(names), bool)
    cl = []
    for cn, (clip, D) in solved.items():
        F = len(clip.t)
        Q, T, S = np.zeros((F, len(names), 4)), np.zeros((F, len(names), 3)), np.ones((F, len(names), 3))
        Q[..., 0] = 1
        for i, b in enumerate(names):
            B = rest[i][:3, :3]
            x = D[b]
            Q[:, i] = quat(B.T @ x["R"] @ B)
            T[:, i] = x["loc"] @ B
            if x["S"] is not None:
                S[:, i] = np.einsum("ji,fjk,ki->fi", B, x["S"], B)
        moves |= abs(T).max((0, 2)) > 1e-5
        scales |= abs(S - 1).max((0, 2)) > 1e-4
        d["q_" + cn], d["t_" + cn], d["s_" + cn] = Q, T, S
        cl.append(dict(name=cn, frames=F - 1, loop=bool(clip.loop)))
    ms = []
    for m in meshes:
        me = m["mesh"]
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        lp, vt, pf = np.empty(nt * 3, np.int32), np.empty(nt * 3, np.int32), np.empty(nt, np.int32)
        me.loop_triangles.foreach_get("loops", lp)
        me.loop_triangles.foreach_get("vertices", vt)
        me.loop_triangles.foreach_get("polygon_index", pf)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        cn = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", cn)
        uv = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers["UVMap"].data.foreach_get("uv", uv)
        mid = np.zeros(len(me.polygons), np.int32)
        me.attributes["mid"].data.foreach_get("value", mid)
        k = m["name"]
        org = np.array(m.get("origin") or (0, 0, 0), float)
        d[k + "_pos"] = co.reshape(-1, 3)[vt].astype(float) - org
        d[k + "_nrm"] = cn.reshape(-1, 3)[lp]
        d[k + "_uv"] = uv.reshape(-1, 2)[lp]
        d[k + "_mid"] = mid[pf]
        if m.get("bone"):
            d[k + "_joint"] = np.full(nt * 3, -1)
        else:
            ix = {n: i for i, n in enumerate(names)}
            d[k + "_joint"] = np.array([ix[b] for b in m["joint"]])[vt]
        ms.append(dict(name=k, material=m["material"], bone=m.get("bone"), origin=[float(x) for x in (m.get("at") or org)]))
    d["meta"] = json.dumps(dict(bones=[[n, names.index(rig.par[n]) if rig.par[n] else -1] for n in names], meshes=ms, clips=cl, moves=[bool(x) for x in moves], scales=[bool(x) for x in scales]))
    np.savez(path, **d)


def show(ob, act, slot):
    if ob.animation_data is None:
        ob.animation_data_create()
    ob.animation_data.action = act
    ob.animation_data.action_slot = slot


def tracks(ob, acts):
    """One muted NLA track per clip, named as the game wants the clip."""
    if ob.animation_data is None:
        ob.animation_data_create()
    ad = ob.animation_data
    ad.action = None
    for t in list(ad.nla_tracks):
        ad.nla_tracks.remove(t)
    for name, (act, slot) in acts.items():
        t = ad.nla_tracks.new()
        t.name = name
        s = t.strips.new(name, 0, act)
        s.name = name
        s.action_slot = slot
        s.frame_start, s.frame_end = 0, act.frame_end
        t.mute = True


def loop_gap(rig, clip, G):
    """How far a loop's end is from its start, in place and in speed (metres, metres per second)."""
    p = v = 0
    for b in rig.names:
        M, t = G[b]
        x = np.einsum("fij,j->fi", M, rig.tail[b]) + t
        p = max(p, np.linalg.norm(x[-1] - x[0]))
        v = max(v, np.linalg.norm((x[1] - x[0]) - (x[-1] - x[-2])) * FPS)
    return round(float(p), 5), round(float(v), 3)
