"""The inner loops, compiled: oscillators, filters, strings, bars, grains. Changed rarely, so they stay cached."""
import math

import numpy as np
from numba import njit


@njit(cache=True, fastmath=True)
def _svf(x, fc, q, mode):
    n = len(x)
    y = np.empty(n)
    s1 = 0.0
    s2 = 0.0
    for i in range(n):
        f = fc[i]
        if f > 20000.0:
            f = 20000.0
        g = math.tan(math.pi * f / 44100.0)
        k = 1.0 / q[i]
        a1 = 1.0 / (1.0 + g * (g + k))
        a2 = g * a1
        a3 = g * a2
        v3 = x[i] - s2
        v1 = a1 * s1 + a2 * v3
        v2 = s2 + a2 * s1 + a3 * v3
        s1 = 2 * v1 - s1
        s2 = 2 * v2 - s2
        if mode == 0:
            y[i] = v2
        elif mode == 1:
            y[i] = k * v1
        else:
            y[i] = x[i] - k * v1 - v2
    return y


@njit(cache=True, fastmath=True)
def _modal(out, i0, f, a, tau, ph, atk):
    n = len(out)
    for m in range(len(f)):
        if f[m] > 20000.0 or a[m] == 0.0:
            continue
        w = 2 * math.pi * f[m] / 44100.0
        d = math.exp(-1.0 / (tau[m] * 44100.0))
        cr = d * math.cos(w)
        ci = d * math.sin(w)
        re = a[m] * math.cos(ph[m])
        im = a[m] * math.sin(ph[m])
        end = min(n, i0 + int(tau[m] * 44100.0 * 9.5) + 32)
        k = atk[m] * 44100.0
        for i in range(i0, end):
            g = 1.0
            j = i - i0
            if j < k:
                g = 0.5 - 0.5 * math.cos(math.pi * j / k)
            out[i] += im * g
            re, im = re * cr - im * ci, re * ci + im * cr


@njit(cache=True, fastmath=True)
def _resonate(x, f, a, tau):
    n = len(x)
    y = np.zeros(n)
    for m in range(len(f)):
        if f[m] > 19000.0:
            continue
        w = 2 * math.pi * f[m] / 44100.0
        d = math.exp(-1.0 / (tau[m] * 44100.0))
        c1 = 2 * d * math.cos(w)
        c2 = -d * d
        b = a[m] * math.sin(w)
        y1 = 0.0
        y2 = 0.0
        for i in range(n):
            v = b * x[i] + c1 * y1 + c2 * y2
            y2 = y1
            y1 = v
            y[i] += v
    return y


@njit(cache=True, fastmath=True)
def _grains(out, t0, f, tau, amp, pan, ph, r2, a2, loop):
    n = out.shape[0]
    for g in range(len(t0)):
        i0 = int(t0[g])
        frac = t0[g] - i0
        L = int(tau[g] * 44100.0 * 7.5) + 6
        w = 2 * math.pi * f[g] / 44100.0
        w2 = w * r2[g]
        if w2 > 2.7:
            w2 = 2.7
        d = math.exp(-1.0 / (tau[g] * 44100.0))
        da = math.exp(-1.0 / (tau[g] * 44100.0 * 0.13 + 0.4))
        th = (pan[g] + 1) * math.pi / 4
        gl = amp[g] * math.cos(th) * 1.41421356
        gr = amp[g] * math.sin(th) * 1.41421356
        e = 1.0
        ea = 1.0
        for k in range(L):
            i = i0 + k
            if i >= n:
                if loop:
                    i = i % n
                else:
                    break
            s = (1 - ea) * e * (math.sin(w * (k - frac) + ph[g]) + a2[g] * math.sin(w2 * (k - frac) + 1.7 * ph[g]))
            if i >= 0:
                out[i, 0] += s * gl
                out[i, 1] += s * gr
            e *= d
            ea *= da


@njit(cache=True, fastmath=True)
def _release(g, k):
    y = np.empty(len(g))
    s = 1.0
    for i in range(len(g)):
        if g[i] < s:
            s = g[i]
        else:
            s += (g[i] - s) * k
        y[i] = s
    return y


@njit(cache=True, fastmath=True)
def _follow(x, a, r):
    y = np.empty(len(x))
    s = 0.0
    for i in range(len(x)):
        k = a if x[i] > s else r
        s = k * s + (1 - k) * x[i]
        y[i] = s
    return y


@njit(cache=True, fastmath=True)
def _bowed(out, i0, n, f0, amp, atk, rel, vrate, vdepth, vdelay, vph, cents, dr1, dr2, dp1, dp2, table, ph, swell, bend, bendt):
    """One player: a table read with vibrato, drift, a slide in, and a bow that takes time to speak."""
    m = len(table) - 1
    tot = len(out)
    na = max(1.0, atk * 44100.0)
    nr = max(1.0, rel * 44100.0)
    for j in range(int(n + nr)):
        i = i0 + j
        if i >= tot:
            break
        t = j / 44100.0
        v = (t - vdelay) / 0.45
        v = 0.0 if v < 0 else (1.0 if v > 1 else v)
        c = cents + vdepth * v * math.sin(2 * math.pi * vrate * t + vph)
        c += 2.4 * math.sin(2 * math.pi * dr1 * t + dp1) + 1.6 * math.sin(2 * math.pi * dr2 * t + dp2)
        if bend != 0.0:
            c += bend * math.exp(-t / bendt)
        ph += f0 * math.exp(c * 0.0005776226504666211) / 44100.0
        ph -= math.floor(ph)
        x = ph * m
        k = int(x)
        s = table[k] + (table[k + 1] - table[k]) * (x - k)
        e = 1.0
        if j < na:
            e = 0.5 - 0.5 * math.cos(math.pi * j / na)
        e *= 1.0 + swell * math.sin(math.pi * min(1.0, j / n))
        if j > n:
            u = (j - n) / nr
            e *= 0.5 + 0.5 * math.cos(math.pi * u)
        if i >= 0:
            out[i] += s * e * amp


@njit(cache=True, fastmath=True)
def _short(out, i0, f0, amp, atk, tau, hold, cents, table, ph, scoop):
    """A short bow: bites, then lets the string ring on for a moment."""
    m = len(table) - 1
    tot = len(out)
    na = max(1.0, atk * 44100.0)
    L = int((hold + tau * 7.5) * 44100.0)
    for j in range(L):
        i = i0 + j
        if i >= tot:
            break
        t = j / 44100.0
        ph += f0 * math.exp((cents + scoop * math.exp(-t / 0.018)) * 0.0005776226504666211) / 44100.0
        ph -= math.floor(ph)
        x = ph * m
        k = int(x)
        s = table[k] + (table[k + 1] - table[k]) * (x - k)
        e = 1.0
        if j < na:
            e = 0.5 - 0.5 * math.cos(math.pi * j / na)
        if t > hold:
            e *= math.exp(-(t - hold) / tau)
        out[i] += s * e * amp


@njit(cache=True, fastmath=True)
def _blown(out, i0, n, f0, amp, atk, rel, co, dark, bright, vrate, vdepth, vam, vdelay, vph, cents, scoop, scoopt, dr, dp, swell, ph, jit):
    """Reed or brass: harmonics that open up with the breath."""
    K = len(co)
    tot = len(out)
    na = max(1.0, atk * 44100.0)
    nr = max(1.0, rel * 44100.0)
    w = 0.0
    for j in range(int(n + nr)):
        i = i0 + j
        if i >= tot:
            break
        t = j / 44100.0
        v = (t - vdelay) / 0.5
        v = 0.0 if v < 0 else (1.0 if v > 1 else v)
        vs = math.sin(2 * math.pi * vrate * t + vph) * v
        w += (jit[i % len(jit)] - w) * 0.004
        c = cents + vdepth * vs + 2.2 * math.sin(2 * math.pi * dr * t + dp) - scoop * math.exp(-t / scoopt) + 14.0 * w
        ph += f0 * math.exp(c * 0.0005776226504666211) / 44100.0
        ph -= math.floor(ph)
        e = 1.0
        if j < na:
            e = 0.5 - 0.5 * math.cos(math.pi * j / na)
        e *= 1.0 + swell * math.sin(math.pi * min(1.0, j / n))
        if j > n:
            u = (j - n) / nr
            e *= 0.5 + 0.5 * math.cos(math.pi * u)
        e *= 1.0 + vam * vs + 0.5 * w
        b = dark + (bright - dark) * min(1.3, e)
        if b > 1:
            b = 1.0
        th = 2 * math.pi * ph
        c2 = 2 * math.cos(th)
        s0 = 0.0
        s1 = math.sin(th)
        g = 1.0
        y = 0.0
        for k in range(K):
            y += co[k] * g * s1
            s2 = c2 * s1 - s0
            s0 = s1
            s1 = s2
            g *= b
        if i >= 0:
            out[i] += y * e * amp


@njit(cache=True, fastmath=True)
def _pluck(out, i0, f0, amp, t60, damp, pos, soft, stop, body_pan, bridge):
    """Karplus-Strong string, started from the shape a finger pulls it into, tuned by linear interpolation.
    The bridge hears the slope of the string rather than its place: bridge (0..1) sets how much."""
    n = out.shape[0]
    P = 44100.0 / f0
    s = damp
    D = P - s
    N0 = int(D)
    fr = D - N0
    size = N0 + 3
    buf = np.zeros(size)
    p = max(1.0, pos * P)
    for i in range(size):
        x = i % P
        buf[i] = (x / p) if x < p else (P - x) / (P - p)
    mean = buf.mean()
    for i in range(size):
        buf[i] -= mean
    a = soft
    for _ in range(3):
        z = buf[size - 1]
        for i in range(size):
            z += (buf[i] - z) * a
            buf[i] = z
    pk = np.abs(buf).max() + 1e-9
    for i in range(size):
        buf[i] /= pk
    g = 10.0 ** (-3.0 / (f0 * t60))
    gs = 10.0 ** (-3.0 / (f0 * min(0.42, t60 * 0.6)))        # a hand laid on the string
    w = 0
    last = 0.0
    L = int(t60 * 1.25 * 44100)
    pl = math.cos((body_pan + 1) * math.pi / 4) * 1.41421356
    pr = math.sin((body_pan + 1) * math.pi / 4) * 1.41421356
    prev = 0.0
    lift = 1.0 / math.sqrt(1.0 + bridge * bridge - 2.0 * bridge * math.cos(2 * math.pi * f0 / 44100.0))
    for j in range(L):
        i = i0 + j
        if i >= n:
            break
        r0 = (w - N0) % size
        r1 = (w - N0 - 1) % size
        x = buf[r0] * (1 - fr) + buf[r1] * fr
        gg = g if j < stop else gs
        y = gg * ((1 - s) * x + s * last)
        last = x
        buf[w] = y
        w = (w + 1) % size
        v = (y - prev * bridge) * lift
        prev = y
        e = 1.0
        if j < 60:
            e = j / 60.0
        if i >= 0:
            out[i, 0] += v * amp * pl * e
            out[i, 1] += v * amp * pr * e


@njit(cache=True, fastmath=True)
def _bars(out, i0, f, a, tau, amp, pl, pr, stop, atk):
    """Struck bars, tines and bells: decaying partials."""
    n = out.shape[0]
    for m in range(len(f)):
        if f[m] > 15000.0:
            continue
        w = 2 * math.pi * f[m] / 44100.0
        d = math.exp(-1.0 / (tau[m] * 44100.0))
        ds = math.exp(-1.0 / (0.09 * 44100.0))
        re = 0.0
        im = a[m] * amp
        cr = math.cos(w)
        ci = math.sin(w)
        L = int(tau[m] * 44100.0 * 8.5)
        for j in range(L):
            i = i0 + j
            if i >= n:
                break
            g = 1.0
            if j < atk:
                g = j / atk
            if i >= 0:
                out[i, 0] += re * pl * g
                out[i, 1] += re * pr * g
            dd = d if j < stop else ds
            re, im = (re * cr + im * ci) * dd, (im * cr - re * ci) * dd
