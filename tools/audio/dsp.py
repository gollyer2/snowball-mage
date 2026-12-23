"""Building blocks for the sounds of Snowball Mage.

Noise, moving filters, struck bodies (modes), clouds of tiny fractures (grains), friction,
rooms, loudness and mastering. Every signal is float64, 44.1 kHz; stereo is (n, 2).
"""
import math
import os
import subprocess
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'public', 'audio')
SHOTS = os.path.join(ROOT, 'shots', 'audio')

# Before numpy loads: its maths library reserves 789 MB for threads that nothing here uses. So every script of this
# folder imports dsp first. Compiled loops and font lists are kept with the pictures, not on the system drive.
sys.dont_write_bytecode = True
for _k in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'NUMBA_NUM_THREADS'):
    os.environ.setdefault(_k, '1')
os.environ.setdefault('NUMBA_CACHE_DIR', os.path.join(SHOTS, '.numba'))
os.environ.setdefault('MPLCONFIGDIR', os.path.join(SHOTS, '.mpl'))

import numpy as np
import scipy.fft as sfft
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d


def full_speed(handle=None):
    """Windows runs programs without a window in a slow power-saving mode; ask for normal speed."""
    if os.name != 'nt':
        return
    import ctypes
    from ctypes import wintypes

    class State(ctypes.Structure):
        _fields_ = [('version', wintypes.ULONG), ('control', wintypes.ULONG), ('state', wintypes.ULONG)]
    k = ctypes.WinDLL('kernel32')
    k.GetCurrentProcess.restype = wintypes.HANDLE
    k.SetProcessInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    s = State(1, 1, 0)
    k.SetProcessInformation(handle or k.GetCurrentProcess(), 4, ctypes.byref(s), ctypes.sizeof(s))


full_speed()

from kernels import _svf, _modal, _resonate, _grains, _release, _follow

SR = 44100
TAU = 2 * np.pi

# ---------------------------------------------------------------- basics

def seeded(name):
    """The same name always gives the same sound."""
    return np.random.default_rng(zlib.crc32(name.encode()))


def N(sec):
    return int(round(sec * SR))


def T(n):
    return np.arange(n) / SR


def db(x):
    return 10.0 ** (x / 20.0)


def note(m):
    """MIDI number or name ('F#5') to Hz, A4 = 440."""
    return 440.0 * 2 ** ((midi(m) - 69) / 12)


def midi(m):
    if not isinstance(m, str):
        return m
    base = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}[m[0]]
    i = 1
    while i < len(m) and m[i] in '#b':
        base += 1 if m[i] == '#' else -1
        i += 1
    return base + 12 * (int(m[i:]) + 1)


def curve(n, pts, log=False):
    """Break-point curve: pts = [(seconds, value), ...]; log=True glides in ratio (for pitch)."""
    x = np.array([p[0] for p in pts], float) * SR
    y = np.array([p[1] for p in pts], float)
    if log:
        return np.exp(np.interp(np.arange(n), x, np.log(np.maximum(y, 1e-9))))
    return np.interp(np.arange(n), x, y)


def scurve(n, pts):
    """Break-point curve with eased segments: no corners to hear."""
    x = np.array([p[0] for p in pts], float) * SR
    y = np.array([p[1] for p in pts], float)
    i = np.arange(n)
    k = np.clip(np.searchsorted(x, i, side='right') - 1, 0, len(x) - 2)
    u = np.clip((i - x[k]) / np.maximum(x[k + 1] - x[k], 1e-9), 0, 1)
    u = u * u * (3 - 2 * u)
    return y[k] + (y[k + 1] - y[k]) * u


def hit_env(n, attack, tau, tau2=None, mix2=0.25):
    """Raised-cosine attack, then one or two exponential decays."""
    t = T(n)
    a = np.where(t < attack, 0.5 - 0.5 * np.cos(np.pi * np.minimum(t / max(attack, 1e-6), 1)), 1.0)
    td = np.maximum(t - attack, 0)
    d = np.exp(-td / tau)
    if tau2:
        d = (1 - mix2) * d + mix2 * np.exp(-td / tau2)
    return a * d


def fade(x, fin=0.0, fout=0.0):
    x = np.array(x, float)
    a, b = N(fin), N(fout)
    sh = (slice(None),) + (None,) * (x.ndim - 1)
    if a > 1:
        x[:a] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a))[sh]
    if b > 1:
        x[-b:] *= (0.5 + 0.5 * np.cos(np.pi * np.arange(1, b + 1) / b))[sh]
    return x


# ---------------------------------------------------------------- noise

def white(n, r):
    return r.standard_normal(n)


def shaped(n, r, pts, ch=1):
    """Noise with a drawn spectrum: pts = [(Hz, dB), ...] over log frequency. RMS 1.
    It is periodic in n, so it also makes seamless loops."""
    f = np.fft.rfftfreq(n, 1 / SR)
    x = np.log(np.maximum(f, 1.0))
    g = db(np.interp(x, np.log([p[0] for p in pts]), [p[1] for p in pts]))
    g[0] = 0
    out = []
    for _ in range(ch):
        s = (r.standard_normal(len(f)) + 1j * r.standard_normal(len(f))) * g
        y = sfft.irfft(s, n)
        out.append(y / (np.sqrt(np.mean(y * y)) + 1e-12))
    return out[0] if ch == 1 else np.stack(out, 1)


def drift(n, r, rate, loop=False):
    """Slow random movement, about -1..1, with nothing faster than `rate` Hz."""
    if loop:
        k = max(2, int(round(rate * n / SR)))
        i = np.arange(1, k + 1)
        amp = 1 / np.sqrt(i)
        ph = r.uniform(0, TAU, k)
        x = np.arange(n) / n
        y = np.zeros(n)
        for a, p, kk in zip(amp, ph, i):
            y += a * np.cos(TAU * kk * x + p)
        return y / (np.abs(y).max() + 1e-9)
    m = int(n / SR * rate) + 5
    p = r.uniform(-1, 1, m)
    x = np.arange(n) * rate / SR + 1 + r.uniform(0, 1)
    i = np.minimum(x.astype(int), m - 3)
    u = x - i
    a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
    return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))


# ---------------------------------------------------------------- filters

def _sos(kind, f, order):
    return signal.butter(order, np.minimum(np.asarray(f, float), SR * 0.49), kind, fs=SR, output='sos')


def lp(x, f, order=2):
    return signal.sosfilt(_sos('low', f, order), x, axis=0)


def hp(x, f, order=2):
    return signal.sosfilt(_sos('high', f, order), x, axis=0)


def bp(x, lo, hi, order=2):
    return hp(lp(x, hi, order), lo, order)


def biquad(kind, f, g=0.0, q=0.707):
    a = 10 ** (g / 40)
    w = TAU * f / SR
    c, s = math.cos(w), math.sin(w)
    al = s / (2 * q)
    if kind == 'peak':
        b = [1 + al * a, -2 * c, 1 - al * a]
        d = [1 + al / a, -2 * c, 1 - al / a]
    elif kind == 'low':
        k = 2 * math.sqrt(a) * al
        b = [a * ((a + 1) - (a - 1) * c + k), 2 * a * ((a - 1) - (a + 1) * c), a * ((a + 1) - (a - 1) * c - k)]
        d = [(a + 1) + (a - 1) * c + k, -2 * ((a - 1) + (a + 1) * c), (a + 1) + (a - 1) * c - k]
    else:
        k = 2 * math.sqrt(a) * al
        b = [a * ((a + 1) + (a - 1) * c + k), -2 * a * ((a - 1) + (a + 1) * c), a * ((a + 1) + (a - 1) * c - k)]
        d = [(a + 1) - (a - 1) * c + k, 2 * ((a - 1) - (a + 1) * c), (a + 1) - (a - 1) * c - k]
    return np.array([[b[0] / d[0], b[1] / d[0], b[2] / d[0], 1, d[1] / d[0], d[2] / d[0]]])


def eq(x, *bands):
    """bands: ('peak'|'low'|'high', Hz, dB, Q)"""
    for b in bands:
        x = signal.sosfilt(biquad(*b), x, axis=0)
    return x


def svf(x, fc, q=0.707, mode='lp', loop=False):
    """Filter whose cutoff moves every sample. bp has unity gain at its centre."""
    x = np.asarray(x, float)
    n = len(x)
    fc = np.broadcast_to(np.asarray(fc, float), (n,)).copy()
    q = np.broadcast_to(np.asarray(q, float), (n,)).copy()
    m = {'lp': 0, 'bp': 1, 'hp': 2}[mode]
    if x.ndim == 2:
        return np.stack([svf(x[:, c], fc, q, mode, loop) for c in range(x.shape[1])], 1)
    if loop:
        return _svf(np.concatenate([x, x]), np.concatenate([fc, fc]), np.concatenate([q, q]), m)[n:]
    return _svf(x, fc, q, m)


def circ(fn, x):
    """Run a causal filter on a loop as if it had always been running."""
    n = len(x)
    return fn(np.concatenate([x, x], 0))[n:]


def ringed(fn, x, run=2.0, size=1 << 20, out=None):
    """The same for long loops: piece by piece, each piece with a run-up, so little memory is needed."""
    n = len(x)
    p, q = N(run), N(0.05)
    out = np.empty(x.shape, np.float32) if out is None else out
    for a in range(0, n, size):
        b = min(n, a + size)
        out[a:b] = fn(np.asarray(x[np.arange(a - p, b + q) % n], float))[p:p + b - a]
    return out


# ---------------------------------------------------------------- struck bodies

def modal(n, f, a, t60, r=None, at=0.0, attack=0.0, phase=None):
    """Sum of decaying partials. t60 in seconds; attack may be given per partial."""
    f = np.atleast_1d(np.asarray(f, float))
    m = len(f)
    a = np.broadcast_to(np.asarray(a, float), (m,)).copy()
    tau = np.broadcast_to(np.asarray(t60, float), (m,)) / 6.908
    k = np.broadcast_to(np.asarray(attack, float), (m,)).copy()
    ph = np.zeros(m) if r is None else r.uniform(0, TAU, m)
    if phase is not None:
        ph = np.broadcast_to(np.asarray(phase, float), (m,)).copy()
    out = np.zeros(n)
    _modal(out, N(at), f, a, tau.copy(), ph, k)
    return out


def resonate(x, f, a, t60):
    """Drive a set of modes with a contact signal: an impulse of area 1 rings mode k at a[k]."""
    f = np.atleast_1d(np.asarray(f, float))
    a = np.broadcast_to(np.asarray(a, float), f.shape).copy()
    tau = (np.broadcast_to(np.asarray(t60, float), f.shape) / 6.908).copy()
    return _resonate(np.asarray(x, float), f, a, tau)


def contact(n, ms, r, rough=0.3, at=0.0, area=1.0):
    """The push two surfaces give each other: a short noisy bump. Longer = softer."""
    k = max(2, int(ms * SR / 1000))
    p = np.sin(np.pi * (np.arange(k) + 0.5) / k) ** 1.4
    p = p * (1 + rough * r.standard_normal(k))
    p *= area / (abs(p.sum()) + 1e-9)
    x = np.zeros(n)
    i = N(at)
    k = min(k, n - i)
    if k > 0:
        x[i:i + k] = p[:k]
    return x


# ---------------------------------------------------------------- grains: many small fractures

def when(n, count, dens, r):
    """`count` random moments (samples) following a drawn density: [(seconds, weight), ...] or an array."""
    d = curve(n, dens) if isinstance(dens, (list, tuple)) else np.asarray(dens, float)
    c = np.cumsum(np.maximum(d, 0) + 1e-12)
    return np.interp(r.random(count) * c[-1], c, np.arange(n))


def powerlaw(m, r, alpha=1.5, span=30.0):
    """Sizes of breaks: many small ones, few big ones. Between 1/span and 1."""
    return np.minimum((1.0 - r.random(m)) ** (-1.0 / alpha) / span, 1.0)


def grains(n, r, count, dens, f=(700, 4000), q=(0.9, 2.4), alpha=1.5, span=30.0, spread=0.7,
           cluster=0.0, tilt=0.0, bigger_lower=0.35, loop=False, fcurve=None, follow=0.35):
    """A cloud of tiny damped breaks. Big ones are lower and longer, and set off smaller ones.
    follow: where few fall they are smaller, and none of them is big, so no lonely tick sticks out of a tail."""
    t = when(n, count, dens, r)
    amp = powerlaw(count, r, alpha, span)
    lf = r.uniform(np.log(f[0]), np.log(f[1]), count)
    fr = np.exp(lf) * (amp / 0.12) ** (-bigger_lower * 0.5)
    if cluster > 0:
        kids = r.poisson(cluster * np.minimum((amp / 0.08) ** 0.6, 4.0))
        src = np.repeat(np.arange(count), kids)
        t = np.concatenate([t, t[src] + r.exponential(0.0045, len(src)) * SR])
        amp = np.concatenate([amp, amp[src] * r.uniform(0.12, 0.55, len(src))])
        fr = np.concatenate([fr, fr[src] * r.uniform(0.9, 2.3, len(src))])
    fr = np.clip(fr, f[0] * 0.6, min(f[1] * 1.6, 15000))
    if fcurve is not None:
        fr = fr * np.asarray(fcurve)[np.minimum(t.astype(int), n - 1)]
    m = len(t)
    if follow and not loop:
        d = curve(n, dens) if isinstance(dens, (list, tuple)) else np.maximum(np.asarray(dens, float), 0)
        d = d[np.minimum(t.astype(int), n - 1)] / (d.max() + 1e-12)
        amp = np.minimum(amp, 1.1 * d ** 0.85) * d ** follow * np.minimum(1, d / 0.05) ** 0.6
    if tilt:
        amp = amp * db(tilt * np.log2(fr / np.sqrt(f[0] * f[1])))
    qq = np.exp(r.uniform(np.log(q[0]), np.log(q[1]), m))
    tau = np.maximum(qq / (np.pi * fr), 0.00006)
    out = np.zeros((n, 2))
    _grains(out, t, fr, tau, amp, r.uniform(-spread, spread, m), r.uniform(0, TAU, m),
            r.uniform(1.3, 2.7, m), r.uniform(0.2, 0.7, m), loop)
    return out


def stick_slip(n, r, rate, jitter=0.15, rough=0.5, drop=0.0, width=0.00035):
    """Friction: a surface that grips and lets go `rate` times a second (array or number)."""
    rate = np.broadcast_to(np.asarray(rate, float), (n,))
    x = np.zeros(n)
    i = r.uniform(0, 0.4) * SR / max(rate[0], 1)
    k = max(3, int(width * SR))
    p = np.hanning(k + 2)[1:-1]
    p /= p.sum()
    while i < n - k - 1:
        j = int(i)
        if r.random() >= drop:
            x[j:j + k] += p * max(0.05, 1 + rough * r.standard_normal())
        i += SR / max(rate[j], 4) * max(0.25, 1 + jitter * r.standard_normal())
    return x


# ---------------------------------------------------------------- space

def pan(x, p=0.0):
    """Mono to stereo, -1 left .. 1 right, constant power (centre = unity)."""
    x = np.asarray(x, float)
    th = (np.asarray(p, float) + 1) * np.pi / 4
    return np.stack([x * np.cos(th), x * np.sin(th)], -1) * np.sqrt(2)


def st(x):
    x = np.asarray(x, float)
    return x if x.ndim == 2 else np.stack([x, x], 1)


def width(x, w):
    m = x.mean(1, keepdims=True)
    return m + (x - m) * w


def place(buf, x, at, g=1.0, p=0.0):
    """Mix x into buf at a time in seconds."""
    if x.ndim == 1:
        x = pan(x, p)
    elif p:
        x = x * np.array([min(1, 1 - p), min(1, 1 + p)])
    i = N(at)
    if i < 0:
        x, i = x[-i:], 0
    k = min(len(x), len(buf) - i)
    if k > 0:
        buf[i:i + k] += x[:k] * g
    return buf


def bent(x, ratio):
    """Resample: ratio > 1 is higher and shorter."""
    m = int(len(x) / ratio)
    i = np.arange(m) * ratio
    if x.ndim == 1:
        return np.interp(i, np.arange(len(x)), x)
    return np.stack([np.interp(i, np.arange(len(x)), x[:, c]) for c in range(x.shape[1])], 1)


_BANDS = np.array([62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000])


def room(r, t60, dur=None, pre=0.0, build=0.01, tilt=0.0, corr=0.0, early=()):
    """A stereo impulse response whose bands die away at their own speed.
    t60: seconds at 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz. early: [(seconds, gain, pan, Hz), ...]"""
    t60 = np.interp(np.arange(9), np.linspace(0, 8, len(t60)), t60)
    n = N(dur or max(t60) * 1.05)
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1)
    pos = np.clip(np.log2(f / _BANDS[0]), 0, 8)
    t = T(n)
    out = np.zeros((n, 2))
    common = r.standard_normal(n)
    src = [np.sqrt(1 - corr) * r.standard_normal(n) + np.sqrt(corr) * common for _ in range(2)]
    spec = [sfft.rfft(s) for s in src]
    for b in range(9):
        w = np.clip(1 - np.abs(pos - b), 0, 1)
        w = np.sin(w * np.pi / 2)
        g = db(tilt * (b - 4))
        e = np.exp(-6.908 * t / t60[b]) * g
        for c in range(2):
            out[:, c] += sfft.irfft(spec[c] * w, n) * e
    if build:
        out *= (1 - np.exp(-t / build))[:, None]
    out = hp(out, 45, 2)
    out /= np.sqrt((out ** 2).sum(0).mean())
    k = N(pre)
    ir = np.zeros((n + k, 2))
    ir[k:] = out
    for (sec, g, p, fc) in early:
        i = N(sec)
        m = 256
        d = np.zeros(m)
        d[0] = 1
        d = lp(d, fc, 1)
        ir[i:i + m] += pan(d, p)[:len(ir[i:i + m])] * g
    return ir


def convolve(x, ir, tail=True):
    x = st(x)
    y = np.stack([signal.oaconvolve(x[:, c], ir[:, c]) for c in range(2)], 1)
    return y if tail else y[:len(x)]


# ---------------------------------------------------------------- level

def sat(x, drive=1.5):
    """Soft saturation, unity at full scale: thickens a body and gives small speakers something to play."""
    return np.tanh(x * drive) / np.tanh(drive)


def norm(x, peak=1.0):
    return x * (peak / (np.abs(x).max() + 1e-12))


_K = None


def kweight(x):
    """BS.1770 weighting at 44.1 kHz."""
    global _K
    if _K is None:
        g, q, fc = 3.999843853973347, 0.7071752369554196, 1681.974450955533
        k = math.tan(math.pi * fc / SR)
        vh = 10 ** (g / 20)
        vb = vh ** 0.4996667741545416
        a0 = 1 + k / q + k * k
        s1 = [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0,
              1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
        q, fc = 0.5003270373238773, 38.13547087602444
        k = math.tan(math.pi * fc / SR)
        a0 = 1 + k / q + k * k
        s2 = [1, -2, 1, 1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
        _K = np.array([s1, s2])
    return signal.sosfilt(_K, st(x), axis=0)


def loudness(x, win=0.2):
    """Loudest stretch of `win` seconds, in LUFS."""
    p = (kweight(np.concatenate([st(x), np.zeros((N(win), 2))])) ** 2).sum(1)
    c = np.concatenate([[0], np.cumsum(p)])
    w = N(win)
    return -0.691 + 10 * math.log10(max((c[w:] - c[:-w]).max() / w, 1e-12))


def punch(x, gain=3.0, tau=0.03):
    """Lift the first moments of a hit above what follows."""
    return st(x) * (1 + (db(gain) - 1) * np.exp(-T(len(x)) / tau))[:, None]


REF = -14.0


def lev(x, d=0.0, win=0.05):
    """Scale a layer by how loud it sounds, not by its peak: its loudest 50 ms lands d dB from the reference."""
    return st(x) * db(REF + d - loudness(x, win))


class Mix:
    """A sound built of layers, each set by its perceived level."""

    def __init__(self, dur):
        self.n = N(dur)
        self.y = np.zeros((self.n, 2))

    def add(self, x, d=0.0, at=0.0, p=0.0, win=0.05):
        place(self.y, lev(x, d, win), at, 1.0, p)
        return self


def limit(x, ceil=0.891, look=0.002, release=0.06, loop=False):
    """Look-ahead peak limiter, stereo linked, no overshoot."""
    if loop:
        return ringed(lambda s: limit(s, ceil, look, release), x)
    x = st(x)
    pk = np.abs(x).max(1)
    if pk.max() <= ceil:
        return x.copy()
    g = np.minimum(1.0, ceil / np.maximum(pk, 1e-9))
    w = max(3, N(look) | 1)
    g = minimum_filter1d(np.pad(g, w, mode='edge'), w)
    g = _release(g, 1 - math.exp(-1 / (release * SR)))
    g = uniform_filter1d(g, w)[w:-w]
    y = x * g[:, None]
    return np.clip(y, -ceil, ceil)


def squash(x, thr=-18.0, ratio=3.0, attack=0.005, release=0.08, makeup=0.0, loop=False):
    """Gentle bus compressor: pulls bodies and tails up towards the hit."""
    if loop:
        return ringed(lambda s: squash(s, thr, ratio, attack, release, makeup), x)
    x = st(x)
    e = _follow(np.abs(x).max(1), math.exp(-1 / (attack * SR)), math.exp(-1 / (release * SR)))
    lv = 20 * np.log10(np.maximum(e, 1e-6))
    over = np.maximum(lv - thr, 0)
    return x * db(-over * (1 - 1 / ratio) + makeup)[:, None]


# ---------------------------------------------------------------- files

def trim(x, head=-46.0, tail=-66.0, fin=0.0004, fout=0.02):
    """Start on the first sound, end when it has died away, no steps at either end."""
    x = st(x)
    pk = np.abs(x).max(1)
    top = pk.max()
    i = int(np.argmax(pk > top * db(head)))
    j = len(pk) - int(np.argmax(pk[::-1] > top * db(tail)))
    x = x[max(0, i - 24):min(len(x), j + N(fout))]
    return fade(x, fin, min(fout, len(x) / SR / 3))


def tool(args, data=b''):
    """Run ffmpeg, feed it, return what it prints to stdout."""
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y'] + args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    full_speed(int(getattr(p, '_handle', 0)) or None)
    out, err = p.communicate(data)
    if p.returncode:
        raise RuntimeError(err.decode(errors='replace'))
    return out


def encode(x, path, kbps=160):
    """Write MP3 without any tags except the gapless header. (LAME turns everything down by 0.95; undo that.)"""
    x = np.ascontiguousarray(x if np.ndim(x) == 2 else st(x), np.float32) / np.float32(0.95)
    tool(['-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact',
          '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-compression_level', '0', '-id3v2_version', '0', '-write_xing', '1', path], memoryview(x).cast('B'))


def encode_loop(x, path, kbps, pad):
    """The loop with run-in and run-out, handed to the encoder piece by piece."""
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-map_metadata', '-1', '-fflags', '+bitexact',
                          '-flags:a', '+bitexact', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-compression_level', '0', '-id3v2_version', '0',
                          '-write_xing', '1', path], stdin=subprocess.PIPE)
    full_speed(int(getattr(p, '_handle', 0)) or None)
    n = len(x)
    for a in range(-pad, n + pad, 1 << 19):
        i = np.arange(a, min(a + (1 << 19), n + pad)) % n
        p.stdin.write((np.asarray(x[i], np.float32) / np.float32(0.95)).tobytes())
    p.stdin.close()
    if p.wait():
        raise RuntimeError('encoder failed: ' + path)


def decode_to(path, raw):
    """Decode into a plain file and look at it from there."""
    tool(['-i', path, '-f', 'f32le', '-ar', str(SR), '-ac', '2', raw])
    return np.memmap(raw, np.float32, 'r').reshape(-1, 2)


def decode(path, kind=float):
    raw = tool(['-i', path, '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-'])
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(kind, copy=False)


def save(name, x, kbps=160, ceil=-1.0, loop=False):
    """Encode, listen back to the decoded peak, and hold it at the ceiling without touching the loudness."""
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + '.mp3')
    y = st(x)
    for _ in range(4):
        encode(y, path, kbps)
        pk = np.abs(decode(path)).max()
        if pk <= db(ceil + 0.2):
            break
        y = limit(y, np.abs(y).max() * db(ceil) / pk, 0.0015, 0.05, loop)
    return path


def master_group(group, win=0.2, max_push=6.0, ceil=-1.0, extra=0.0):
    """Variants of one sound: same loudness, all peaking just under the ceiling. extra: dB more, for sounds that are all peak."""
    c = db(ceil)
    group = {k: norm(hp(x, 18, 2), c) for k, x in group.items()}
    lv = {k: loudness(x, win) for k, x in group.items()}
    top = max(lv.values())
    goal = min(top, min(lv.values()) + max_push) + extra
    out = {}
    for k, x in group.items():
        push = goal - lv[k]
        y = x * db(push)
        if push > 0:
            for _ in range(3):
                y2 = limit(y, c, 0.0015, 0.05)
                miss = goal - loudness(y2, win)
                if abs(miss) < 0.1:
                    break
                y = y * db(miss)
            y = y2
        out[k] = y
    return out
