"""Plays the score.

Every part is rendered in blocks of sixteen bars onto a ring exactly as long as the loop, so whatever still sounds
after the last bar is already there when the first bar comes round again. The hall is added on the same ring.
Parts are kept on disk while mixing; only parts whose notes changed are played again.

    python music.py music_valley music_action music_boss music_title victory
"""
import math
import os
import sys
import time

import dsp  # before numpy: it keeps every process to one thread
import numpy as np

import instruments as I
import score
from dsp import N, SHOTS, SR, db, eq, hp, kweight, limit, ringed, room, seeded, signal, squash, trim
from loops import seam, write_loop

WORK = os.path.join(SHOTS, '.parts')
LEAD, TAIL, BLOCK = N(0.7), N(8.5), 16

# ---------------------------------------------------------------- who plays what


def S(name, style='long', **k):
    return lambda n, e, s: I.strings(n, name, e, style, s, **k)


def W(kind, players, centre, spread=0.2):
    return lambda n, e, s: I.winds(n, e, kind, players, centre, s, spread)


def D(kind, centre=0.0, bank=6):
    return lambda n, e, s: I.drums(n, kind, e, s, centre, bank)


def celli(n, e, s):
    """The section with one player a little in front."""
    return I.strings(n, 'cellos', e, 'long', s) + 0.45 * I.strings(n, 'solo_cello', e, 'long', s)


def plucked_low(n, e, s):
    return I.pizz(n, 'cellos', [(a, b, m + 12 if m < 36 else m, v, *o) for a, b, m, v, *o in e], s) + 0.8 * I.pizz(n, 'basses', e, s)


AIR = ('high', 1500, 4.0, 0.7)
# part: (player, reverb send in dB, tone)
PLAYERS = {
    'violins1': (S('violins1'), -5, [('peak', 480, -1.5, 1.0), AIR]),
    'violins2': (S('violins2'), -5, [('low', 260, -2, 0.7), ('high', 1400, 3, 0.7)]),
    'violas': (S('violas'), -5, [('low', 200, -2, 0.7), ('high', 1200, 3, 0.7)]),
    'cellos': (S('cellos'), -6, [('low', 120, -2, 0.7), ('high', 900, 3, 0.7)]),
    'basses': (S('basses'), -9, [('high', 350, 4, 0.7)]),
    'cello_tune': (celli, -5, [('low', 130, -1.5, 0.7), ('high', 850, 4, 0.7)]),
    'solo_cello': (S('solo_cello', bow=0.07), -4, [('low', 130, -1.5, 0.7), ('high', 850, 4, 0.7)]),
    'violins_trem': (S('violins1', 'trem'), -4, [('high', 1600, 3, 0.7)]),
    'violins1_short': (S('violins1', 'short'), -8, [('low', 300, -3, 0.7), ('high', 1300, 5, 0.7)]),
    'violins2_short': (S('violins2', 'short'), -8, [('low', 260, -3, 0.7), ('high', 1300, 5, 0.7)]),
    'violas_short': (S('violas', 'short'), -9, [('low', 200, -3, 0.7), ('high', 1100, 5, 0.7)]),
    'cellos_short': (S('cellos', 'short'), -10, [('high', 700, 5, 0.7)]),
    'basses_short': (S('basses', 'short'), -13, [('high', 300, 5, 0.7)]),
    'pizz_low': (plucked_low, -8, [('high', 500, 3, 0.7)]),
    'pizz_high': (lambda n, e, s: I.pizz(n, 'violins2', e, s), -7, [('high', 1000, 3, 0.7)]),
    'clarinet': (W('clarinet', 1, -0.12), -5, [('high', 1800, 2, 0.7)]),
    'clarinet_short': (W('clarinet', 1, -0.12), -7, [('high', 1800, 2.5, 0.7)]),
    'bassoon': (W('bassoon', 1, 0.16), -7, []),
    'horns': (W('horn', 4, -0.36), -2, []),
    'horn_tune': (W('horn', 4, -0.36), -2, [('high', 900, 2, 0.7)]),
    'trombones': (W('brass', 3, 0.34), -4, [('high', 6000, -3, 0.7)]),
    'trumpets': (W('brass', 3, 0.12), -5, [('high', 5000, -3, 0.7)]),
    'tuba': (W('horn', 1, 0.4), -7, [('low', 80, 1.5, 0.7)]),
    'choir': (lambda n, e, s: I.choir(n, e, 'ah', 9, s), -2, [('low', 250, -2, 0.7), ('high', 5000, -2, 0.7)]),
    'celesta': (lambda n, e, s: I.celesta(n, e, s), -7, [('high', 2500, 2, 0.7)]),
    'musicbox': (lambda n, e, s: I.musicbox(n, e, s), -7, []),
    'glock': (lambda n, e, s: I.glock(n, e, s), -5, []),
    'tubular': (lambda n, e, s: I.tubular(n, e, s), -4, []),
    'harp': (lambda n, e, s: I.harp(n, e, s), -7, [('low', 110, -2, 0.7), ('high', 1500, 3, 0.7)]),
    'timpani': (D('timpani'), -5, [('high', 700, 2, 0.7)]),
    'bass_drum': (D('bass'), -8, []),
    'taiko': (D('taiko', -0.08, 8), -8, []),
    'frame': (D('frame', 0.22, 8), -9, []),
    'rim': (D('rim', -0.3, 8), -8, []),
    'snare': (D('snare', 0.08, 8), -8, [('high', 6000, -3, 0.7)]),
    'anvil': (D('anvil', 0.28), -6, [('high', 5000, -3, 0.7)]),
    'triangle': (D('triangle'), -6, []),
    'sleigh': (lambda n, e, s: I.sleigh(n, e, s), -9, [('low', 900, -8, 0.7), ('high', 7000, -3, 0.7)]),
    'cymbal': (lambda n, e, s: I.cymbal(n, e, s), -6, [('high', 7000, -3, 0.7)]),
}
SQUEEZED = {'taiko', 'bass_drum', 'timpani', 'frame', 'rim', 'anvil', 'snare'}
HITS = {'timpani', 'bass_drum', 'taiko', 'frame', 'rim', 'snare', 'anvil', 'triangle', 'sleigh'}

# average loudness of each part while it plays (LUFS before the master)
VALLEY = dict(celesta=-22, musicbox=-25, clarinet=-21, clarinet_short=-23, bassoon=-25, cello_tune=-19.5, horn_tune=-20.5, horns=-25, violins1=-19.5,
              violins2=-26, violas=-27, cellos=-26, basses=-25, harp=-26, pizz_low=-24, pizz_high=-28, glock=-33, sleigh=-35, timpani=-24.5, bass_drum=-24,
              cymbal=-27, triangle=-40)
ACTION = dict(cellos_short=-20.5, basses_short=-22.5, violas_short=-24, violins2_short=-24, violins1_short=-27, pizz_high=-26, clarinet_short=-24, horns=-22.5,
              taiko=-20, frame=-27, rim=-33, bass_drum=-22.5, sleigh=-34, timpani=-24, cymbal=-26)
BOSS = dict(trombones=-18.5, tuba=-22.5, horns=-20, cellos_short=-21.5, basses_short=-23, violas_short=-25, violins2_short=-26, violins_trem=-27, violins1=-20.5,
            musicbox=-23, choir=-22.5, anvil=-27, taiko=-19.5, bass_drum=-21.5, snare=-29, timpani=-23.5, cymbal=-26)
TITLE = dict(celesta=-21, musicbox=-28, violins1=-21.5, solo_cello=-20.5, cellos=-27, violas=-28, violins2=-28, basses=-27, harp=-26, sleigh=-36, triangle=-41,
             glock=-33, timpani=-31)
VICTORY = dict(trumpets=-17, horns=-20, trombones=-20, tuba=-22, violins1=-20, violins2=-24, violas=-24, cellos=-23, choir=-19, tubular=-23, celesta=-26, glock=-29,
               harp=-25, timpani=-20, bass_drum=-21, cymbal=-23, sleigh=-34)

TRACKS = {  # score, tempo, bars, levels, dB pushed into the limiter
    'music_valley': (score.valley, 84, 64, VALLEY, 1.0),
    'music_action': (score.action, 84, 64, ACTION, 3.0),
    'music_boss': (score.boss, 126, 48, BOSS, 3.0),
    'music_title': (score.title, 84, 32, TITLE, 0.0),
    'victory': (score.victory, 160, 0, VICTORY, 3.0),
}


# ---------------------------------------------------------------- the ring

def lay(ring, y, at):
    n = len(ring)
    at %= n
    i = 0
    while i < len(y):
        k = min(n - at, len(y) - i)
        ring[at:at + k] += y[i:i + k]
        i, at = i + k, 0


def disk(name, n):
    """A silent ring kept in a file rather than in memory."""
    os.makedirs(WORK, exist_ok=True)
    return np.lib.format.open_memmap(os.path.join(WORK, name + '.npy'), 'w+', np.float32, (n, 2))


def pieces(n, size=1 << 20):
    return [(a, min(n, a + size)) for a in range(0, n, size)]


def turn_of(x, a, b, run=0):
    return np.asarray(x[np.arange(a - run, b) % len(x)], float)


def powers(x):
    """K-weighted power in steps of a tenth of a second."""
    h = SR // 10
    out = []
    for a, b in pieces(len(x), h * 200):
        y = kweight(turn_of(x, a, b, SR // 4))[SR // 4:]
        k = len(y) // h
        out.append((y[:k * h] ** 2).sum(1).reshape(k, h).mean(1))
    return np.concatenate(out)


def gated(p):
    """Integrated loudness (LUFS) from tenth-second powers: silence and very quiet stretches do not count."""
    q = np.convolve(p, np.ones(4) / 4, 'valid') + 1e-12
    lv = -0.691 + 10 * np.log10(q)
    q = q[lv > -70]
    if not len(q):
        return -99.0
    rel = -0.691 + 10 * math.log10(q.mean()) - 10
    q = q[-0.691 + 10 * np.log10(q) > rel]
    return -0.691 + 10 * math.log10(q.mean())


def play(track, part, notes, q, n):
    """One part on its ring; from disk if nothing changed."""
    fn = PLAYERS[part][0]
    os.makedirs(WORK, exist_ok=True)
    path = os.path.join(WORK, f'{track}.{part}.npy')
    stamp = '%d %d' % tuple(int(os.path.getmtime(m.__file__)) for m in (I, sys.modules['kernels']))
    key = '%08x %s %d' % (dsp.zlib.crc32(repr(notes).encode()), stamp, n)
    if os.path.exists(path) and os.path.exists(path + '.key') and open(path + '.key').read() == key:
        return np.load(path, mmap_mode='r')
    ring = np.lib.format.open_memmap(path, 'w+', np.float32, (n, 2))
    if part == 'cymbal':
        notes = [(a * 8, 0, b * 8, c * 8, g) for a, b, c, g in notes]
    last = max(x[0] for x in notes)
    for b0 in range(0, int(last // (BLOCK * 8)) + 1):
        t0 = b0 * BLOCK * 8
        mine = [x for x in notes if t0 <= x[0] < t0 + BLOCK * 8]
        if not mine:
            continue
        at = lambda x: LEAD + int(round((x - t0) * q))
        if part == 'cymbal':
            ev = [(at(a), at(b), at(c), g) for a, _, b, c, g in mine]
            long = max(e[2] for e in ev)
        elif part in HITS:
            ev = [(at(x[0]), *x[1:]) for x in mine]
            long = max(e[0] for e in ev)
        else:
            ev = [(at(x[0]), int(x[1] * q), x[2], x[3], x[4]) for x in mine]
            long = max(e[0] + e[1] for e in ev)
        y = fn(long + TAIL, ev, f'{track}{b0}')
        lay(ring, y, int(t0 * q) - LEAD)
        del y
    ring.flush()
    with open(path + '.key', 'w') as f:
        f.write(key)
    return ring


def hall():
    early = [(0.012, 0.15, -0.6, 6000), (0.018, 0.14, 0.65, 5200), (0.024, 0.12, -0.25, 5000), (0.032, 0.11, 0.4, 4500), (0.043, 0.09, -0.75, 4000),
             (0.055, 0.08, 0.7, 3800), (0.07, 0.06, -0.1, 3400)]
    return room(seeded('winter hall'), [2.9, 2.8, 2.65, 2.45, 2.15, 1.75, 1.3, 0.8, 0.42], pre=0.024, build=0.035, tilt=-1.2, corr=0.06, early=early)


def render(track, say=print):
    t = time.time()
    make, bpm, bars, levels, push = TRACKS[track]
    parts, _ = make()
    q = SR * 60 / bpm / 2                                             # samples per quaver
    n = int(round(bars * 8 * q)) if bars else N(13)
    if not bars:
        parts = {k: [(x[0] + 1, *x[1:]) for x in v] if k != 'cymbal' else [(a + 0.125, b + 0.125, c + 0.125, g) for a, b, c, g in v] for k, v in parts.items()}
    dry, send = disk(track + '_dry', n), disk(track + '_send', n)
    sect = 8 if bars else 1
    rows = []
    for part, notes in parts.items():
        ring = play(track, part, notes, q, n)
        _, wet, tone = PLAYERS[part]
        p = powers(ring)
        g = levels[part] - gated(p)
        for a, b in pieces(n):
            y = turn_of(ring, a, b, SR // 4) * db(g)
            y = eq(hp(y, 30, 1), *tone) if tone else hp(y, 30, 1)
            if part in SQUEEZED:
                y = dsp.sat(squash(y, levels[part] + 4, 3.0, 0.004, 0.12), 1.2)
            y = y[SR // 4:]
            dry[a:b] += y
            send[a:b] += y * db(wet)
        cuts = np.linspace(0, len(p), max(1, bars // sect) + 1).astype(int)
        rows.append((part, g, [10 * math.log10(p[i:j].mean() + 1e-12) + g - 0.691 for i, j in zip(cuts, cuts[1:])]))
        del ring
    say(f'{track}: loudness of each part, by {sect} bars')
    for part, g, r in rows:
        say(f'  {part:15s} {g:+6.1f} dB  ' + ' '.join('    .' if v < -60 else f'{v:5.0f}' for v in r))
    ir = hall()
    for a, b in pieces(n):
        y = hp(turn_of(send, a, b, SR // 2), 130, 1)[SR // 2:]
        lay(dry, np.stack([signal.oaconvolve(y[:, c], ir[:, c]) for c in range(2)], 1).astype(np.float32), a)
    del send
    lv = gated(powers(dry))
    mix = ringed(lambda s: squash(eq(hp(s * db(-18 - lv), 27, 2), ('peak', 270, -1.2, 0.8), ('high', 3200, 2.5, 0.6), ('high', 8000, 2.0, 0.7)),
                                  -15, 1.6, 0.03, 0.3), dry, out=disk(track + '_mix', n))
    del dry
    if not bars:
        m = trim(np.asarray(mix, float), tail=-60)
        m = dsp.fade(m[:N(8.0)], 0, 1.9)
        y = limit(dsp.norm(m, db(-1 + push)), db(-1), 0.002, 0.1)
        dsp.save(track, y)
        say(f'{track}: {len(y) / SR:.2f} s, {dsp.loudness(y, 1.0):.1f} LUFS at the loudest second, {time.time() - t:.0f} s to make')
        return
    entry, d = write_loop(track, mix, 192, push=push, work=WORK, bpm=bpm, bars=bars)
    p = powers(d[entry['offsetSamples']:entry['offsetSamples'] + n])
    cuts = np.linspace(0, len(p), bars // sect + 1).astype(int)
    say(f'  {"the mix":15s} {gated(p):+6.1f} LUFS ' + ' '.join(f'{10 * math.log10(p[i:j].mean() + 1e-12) - 0.691:5.0f}' for i, j in zip(cuts, cuts[1:])))
    say(f'{track}: {entry}')
    say(f'{track}: join against the other bar lines {seam(d, entry["offsetSamples"], n, marks=np.arange(1, bars) * 8 * q)}, {time.time() - t:.0f} s to make')


if __name__ == '__main__':
    for name in sys.argv[1:] or TRACKS:
        render(name)
