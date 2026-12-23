"""The music on paper.

The theme is eight notes: A F# G D, B D E F#. It drifts down like a flake, then lifts again.
In D major it is the valley and the title, squeezed into quavers it is mischief, in D minor it is the old stove.

Everything is written in quavers (eighth notes). A line looks like "A5:3 F#5:1 | B4:2 r:2": pitch, length, bar lines.
"""
import itertools
import math

from dsp import midi

# ---------------------------------------------------------------- writing


def line(text, bar=1, v=0.7, shift=0, bars=None):
    """Text to notes: [quaver from the start, length, midi, velocity, options]."""
    out = []
    at = (bar - 1) * 8.0
    for i, part in enumerate(text.replace('\n', ' ').split('|')):
        want = at + 8 if '|' in text else None
        for tok in part.split():
            opt = {}
            vel = v
            while tok[-1] in '!?~':
                if tok[-1] == '!':
                    vel *= 1.16
                elif tok[-1] == '?':
                    vel *= 0.8
                else:
                    opt['slide'] = True
                tok = tok[:-1]
            p, ln = tok.split(':')
            ln = float(ln)
            if p != 'r':
                for q in p.split('+'):
                    out.append([at, ln, midi(q) + shift, min(1.0, vel), dict(opt)])
            at += ln
        if want is not None and part.strip() and abs(at - want) > 1e-6:
            raise ValueError(f'bar {bar + i} has {8 + at - want} quavers: {part}')
    return out


QUAL = {'': (0, 4, 7), 'm': (0, 3, 7), 'maj7': (0, 4, 7, 11), '7': (0, 4, 7, 10), 'm7': (0, 3, 7, 10), 'sus': (0, 5, 7),
        '7sus': (0, 5, 7, 10), 'add9': (0, 2, 4, 7), '6': (0, 4, 7, 9), 'm6': (0, 3, 7, 9), 'm7b5': (0, 3, 6, 10), 'dim7': (0, 3, 6, 9),
        'maj7#11': (0, 4, 6, 7, 11), 'madd9': (0, 2, 3, 7), '5': (0, 7), 'aug': (0, 4, 8), '7b9': (0, 1, 4, 7, 10)}


class Chord:
    def __init__(self, name, at, ln):
        self.name, self.at, self.ln = name, at, ln
        head, _, bass = name.partition('/')
        k = 2 if len(head) > 1 and head[1] in '#b' else 1
        self.root = midi(head[:k] + '0') % 12
        self.pcs = [(self.root + i) % 12 for i in QUAL[head[k:]]]
        self.minor = 3 in QUAL[head[k:]] and 4 not in QUAL[head[k:]]
        self.bass = midi(bass + '0') % 12 if bass else self.root
        rub = {(p - self.root) % 12 for p in self.pcs} & {1, 11}
        self.free = {p for p in self.pcs if not (rub and p == self.root)}

    def tones(self, lo, hi):
        return [m for m in range(lo, hi + 1) if m % 12 in self.pcs]

    def upper(self, lo, hi, gap=3):
        """Tones for the upper parts: the root stays in the bass where it would rub against a major seventh or a
        flat ninth, and neighbours are at least `gap` apart."""
        out = []
        for m in self.tones(lo, hi):
            if m % 12 not in self.free:
                continue
            if not out or m - out[-1] >= gap:
                out.append(m)
        return out

    def near(self, pc, lo):
        """The lowest note of this pitch class at or above lo."""
        return lo + (pc - lo) % 12


def chords(text, bar=1):
    """'D Em7 | D/F# Gmaj7' : the chords of a bar share it evenly; 'A7sus:6 A7:2' sets quavers."""
    out = []
    for i, part in enumerate(p for p in text.replace('\n', ' ').split('|') if p.strip()):
        toks = part.split()
        at = (bar - 1 + i) * 8.0
        for t in toks:
            nm, _, ln = t.partition(':')
            ln = float(ln) if ln else 8.0 / len(toks)
            out.append(Chord(nm, at, ln))
            at += ln
        if abs(at - (bar + i) * 8) > 1e-6:
            raise ValueError(f'bar {bar + i}: {part}')
    return out


def voices(prog, ranges, melody=(), seed='v', keep=0.6):
    """Inner parts by voice leading: for every chord the spread that moves least from the last one,
    holds common notes, covers third and seventh and never runs in parallel fifths or octaves."""
    def at_melody(c):
        return {m[2] for m in melody if m[0] < c.at + c.ln and m[0] + m[1] > c.at}
    layers = []
    for c in prog:
        need = [p for p in c.pcs if p != c.bass and (p - c.root) % 12 in (3, 4, 5, 10, 11, 2, 9)]
        opts = []
        mel = at_melody(c)
        for combo in itertools.product(*[c.tones(*r) for r in ranges]):
            if any(b - a < 3 or b - a > 14 for a, b in zip(combo, combo[1:])):
                continue
            have = {m % 12 for m in combo} | {c.bass}
            cost = 7.0 * sum(p not in have for p in need) + 2.0 * sum(p not in have for p in c.pcs)
            third = (c.root + (3 if c.minor else 4)) % 12
            cost += 3.0 * max(0, sum(m % 12 == third for m in combo) + (c.bass == third) - 1)
            cost += 2.5 * sum(m in mel for m in combo)
            cost += 9.0 * sum(x - m in (1, 13, 25) for m in combo for x in mel)              # no minor ninth under the tune
            cost += 0.05 * sum(abs(m - (r[0] + r[1]) / 2) ** 1.4 for m, r in zip(combo, ranges)) * keep
            opts.append((cost, combo))
        opts.sort(key=lambda o: o[0])
        layers.append(opts[:60])
    best = [(cost, [combo]) for cost, combo in layers[0]]
    for i in range(1, len(prog)):
        a, b = prog[i - 1], prog[i]
        now = []
        for cost, combo in layers[i]:
            top = None
            for pc, path in best:
                prev = path[-1]
                move = sum(min(abs(x - y), 9) ** 1.25 for x, y in zip(prev, combo))
                full_p = [a.bass] + list(prev)
                full_n = [b.bass] + list(combo)
                bad = 0
                for x, y in itertools.combinations(range(len(full_p)), 2):
                    d0, d1 = (full_p[y] - full_p[x]) % 12, (full_n[y] - full_n[x]) % 12
                    if d0 == d1 and d0 in (0, 7) and full_p[y] != full_n[y] and full_p[x] != full_n[x]:
                        bad += 1
                t = pc + cost + move * 0.8 + bad * 4.0
                if top is None or t < top[0]:
                    top = (t, path)
            now.append((top[0], top[1] + [combo]))
        now.sort(key=lambda o: o[0])
        best = now[:40]
    path = best[0][1]
    parts = [[] for _ in ranges]
    for c, combo in zip(prog, path):
        for k, m in enumerate(combo):
            p = parts[k]
            if p and p[-1][2] == m and abs(p[-1][0] + p[-1][1] - c.at) < 1e-6 and p[-1][1] < 16:
                p[-1][1] += c.ln                                     # a common tone is held
            else:
                p.append([c.at, c.ln, m, 0.5, {}])
    return parts


def bass(prog, lo=28, v=0.6, held=True):
    out = []
    for c in prog:
        m = c.near(c.bass, lo)
        if held and out and out[-1][2] == m and abs(out[-1][0] + out[-1][1] - c.at) < 1e-6 and out[-1][1] < 8:
            out[-1][1] += c.ln
        else:
            out.append([c.at, c.ln, m, v, {}])
    return out


def broken(prog, pattern, step=1.0, lo=38, v=0.5, accent=0.12, hi=100, start=50, tune=()):
    """Broken chords: pattern 0 is the bass note, 1, 2, 3... climb through the chord above `start`.
    A string rings as long as its note belongs to the harmony; bass strings stop with their chord. Notes a
    semitone or a minor ninth under a held note of the tune are left out."""
    out = []
    for i, c in enumerate(prog):
        low = c.near(c.bass, lo)
        held = {x[2] for x in tune if min(x[0] + x[1], c.at + c.ln) - max(x[0], c.at) >= 1.5}
        t = [low] + [m for m in c.upper(max(low + 5, start), hi, 2) if not any(x - m in (1, 13, 25) for x in held)]
        k = 0
        while k * step < c.ln - 1e-6:
            j = pattern[k % len(pattern)]
            if j is not None:
                m = t[min(j, len(t) - 1)]
                end = c.at + c.ln
                for d in prog[i + 1:]:
                    if j == 0 or abs(d.at - end) > 1e-6 or m % 12 not in d.free or m == d.near(d.bass, lo) + 1 or end - c.at > 12:
                        break
                    end = d.at + d.ln
                out.append([c.at + k * step, end - c.at - k * step + 0.1, m, v * (1 + accent * (k == 0) - 0.06 * (k % 2)), {}])
            k += 1
    return out


def sweep_up(at, ln, lo, hi, v=0.34, pcs=(9, 11, 1, 4, 7)):
    """A harp glissando with the pedals set so that no two strings rub: A B C# E G."""
    ms = [m for m in range(lo, hi + 1) if m % 12 in pcs]
    return [[at + ln * (i / len(ms)) ** 0.92, ln - ln * (i / len(ms)) ** 0.92 + 0.1, m, v + 0.012 * i, {}] for i, m in enumerate(ms)]


def swell(notes, pts):
    """Dynamics by hand: pts = [(bar, factor), ...], straight lines between."""
    out = []
    for n in notes:
        b = n[0] / 8 + 1
        f = pts[0][1]
        for (b0, f0), (b1, f1) in zip(pts, pts[1:]):
            if b0 <= b < b1:
                f = f0 + (f1 - f0) * (b - b0) / (b1 - b0)
                break
        else:
            if b >= pts[-1][0]:
                f = pts[-1][1]
        out.append([n[0], n[1], n[2], min(1.0, max(0.05, n[3] * f)), dict(n[4])])
    return out


def sing(notes, bars=2, arc=0.2, lift=0.013, least=1.0):
    """Phrasing: each phrase of so many bars grows towards its middle and lets go again, high notes open up,
    first beats lean, and quick notes are passed over lightly."""
    out = []
    groups = {}
    for n in notes:
        groups.setdefault(int(n[0] // (8 * bars)), []).append(n)
    for k, g in groups.items():
        mean = sum(n[2] for n in g) / len(g)
        for n in g:
            u = (n[0] - k * 8 * bars) / (8 * bars)
            f = 1 - 0.5 * arc + arc * math.sin(math.pi * min(1.0, 0.12 + u))
            f *= 1 + lift * (n[2] - mean)
            f *= 1.05 if n[0] % 8 == 0 else 1.0 if n[0] % 4 == 0 else 0.97
            if n[1] <= least:
                f *= 0.92
            out.append([n[0], n[1], n[2], min(1.0, max(0.05, n[3] * f)), dict(n[4])])
    return out


def shift(notes, semis=0, quavers=0, f=1.0):
    return [[n[0] + quavers, n[1], n[2] + semis, min(1, n[3] * f), dict(n[4])] for n in notes]


def grid(pattern, bars, v=0.7, sixteenth=0.5, high=None):
    """Drum writing: one character per semiquaver, 'X' loud, 'x' normal, 'o' soft, '.' rest.
    high: the pitch (Hz) of a second, smaller drum, which takes 'H', 'h' and the soft strokes."""
    out = []
    lev = {'X': 1.0, 'x': 0.72, 'o': 0.45, ',': 0.28, 'H': 1.0, 'h': 0.72}
    for b in bars:
        p = pattern if isinstance(pattern, str) else pattern[(b - bars[0]) % len(pattern)]
        p = p.replace(' ', '')
        for i, ch in enumerate(p):
            if ch in lev:
                out.append([(b - 1) * 8 + i * sixteenth, v * lev[ch]] + ([high] if high and ch in 'Hho,' else []))
    return out


# ---------------------------------------------------------------- the valley: 84 bpm, 64 bars, D major / B minor

THEME = """A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | G5:3 A5:1 B5:2 D6:2 | A5:6 r:2 |
           A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | G5:3 F#5:1 E5:2 B4:2 | D5:6 r:2"""
THEME_B = """A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | G5:3 A5:1 B5:2 D6:2 | A5:6 r:2 |
             A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | B5:3 A5:1 G5:2 E5:2 | D5:6 r:2"""

VALLEY = """D Em7 | D/F# Gmaj7 | Em7 Cmaj7 | A7sus A | D Em7 | D/F# Gmaj7 | Em7 A7sus | Dadd9 |
            D Em7 | D/F# Gmaj7 | Em7 Cmaj7 | A7sus A | Bm7 Gadd9 | Em7 F#m7 | Gmaj7 A7sus | D D/C# |
            Bm Bm/A | G D/F# | Em7 Em7/D | Cmaj7 A7sus | Bm Bm/A | Gmaj7 D/F# | Em7 F#m7 | Gmaj7 A7sus |
            Gmaj7 G | A/G | F#m7 | Bm7 Bm7/A | Em7 G | D/F# Bm7 | Gadd9 G6 | A7sus:6 A7:2 |
            D Em7 | D/F# Gmaj7 | Em7 Cmaj7 | A7sus A7 | D Em7 | D/F# G#m7b5 | D/A A7sus | Dadd9 |
            D6 | D6 | Cmaj7 | G/B | Gm6/Bb | D/A | E7/G# | A7sus A7 |
            D Em7 | D/F# Gmaj7 | Em7 Cmaj7 | A7sus A | Bm7 Gadd9 | Em7 F#m7 | Gmaj7 A7sus | Dadd9 |
            D Em7 | D/F# Gmaj7 | Gm6 | D/A | Bm7 Gadd9 | Em7 Gmaj7 | Cmaj7 | A7sus"""


def valley():
    """Returns {part: notes} for the calm track."""
    H = chords(VALLEY)
    P = {}
    # ---- the tune, handed round
    cel = sing(line(THEME, 1, 0.58))
    cel += line('r:4 F#6:1 E6:1 D6:1 B5:1', 10, 0.36) + line('r:2 A5:1 B5:1 D6:1 E6:1 F#6:1 A6:1', 12, 0.36)
    cel += line('r:4 A6:1 F#6:1 E6:1 C#6:1', 14, 0.36) + line('r:2 A5:1 D6:1 E6:1 F#6:1 E6:1 D6:1', 16, 0.34)
    cel += line('r:4 F#6:2 D6:2', 18, 0.3) + line('r:4 E6:2 D6:2', 20, 0.3) + line('r:4 A6:2 F#6:2', 22, 0.32)
    glint = 'A6:1 F#6:1 G6:1 D6:1 B5:1 D6:1 E6:1 F#6:1'
    up = 'B6:1 G6:1 A6:1 E6:1 D6:1 E6:1 F#6:1 G6:1'
    cel += line(f'{glint} | {glint} | {up} | A6:1 E6:1 G6:1 D6:1 B5:1 C#6:1 E6:1 G6:1 | {glint} | '
                'A6:1 F#6:1 E6:1 D6:1 B5:1 D6:1 F#6:1 G#6:1 | A6:1 F#6:1 D6:1 A5:1 B5:1 D6:1 E6:1 G6:1 | F#6:1 D6:1 A5:1 D6:1 E6:1 F#6:1 A6:2', 33, 0.4)
    cel += line('r:4 D6:1 E6:1 F#6:1 A6:1 | r:8 | r:4 D6:1 E6:1 G6:1 B6:1 | r:8 | r:2 F#6:2 r:2 D6:2 | r:4 G#6:1 F#6:1 E6:1 D6:1 | r:2 E6:1 r:1 A6:1 r:3', 42, 0.5)
    cel += line('r:4 F#6:1 E6:1 D6:1 B5:1', 50, 0.3) + line('r:4 A6:1 F#6:1 E6:1 C#6:1', 54, 0.3) + line('r:4 A5:1 D6:1 F#6:1 A6:1', 56, 0.3)
    P['celesta'] = cel
    box = line('r:4 B5:1 D6:1 E6:1 F#6:1', 4, 0.42) + line('r:4 B5:1 D6:1 E6:1 F#6:1', 8, 0.42)
    box += line("""A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | r:4 D5:1 E5:1 G5:2 | F#5:6 r:2 |
                   A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | G5:2 F#5:2 E5:4 | D5:4 E5:4""", 57, 0.62)
    box += line('r:4 D6:4 | r:6 A5:2 | r:4 Bb5:4 | r:8', 57, 0.26) + line('r:4 D6:4 | r:6 A5:2 | r:4 G5:4', 61, 0.24)
    P['musicbox'] = box
    P['clarinet'] = sing(line("""A4:3 F#4:1 G4:3 D4:1 | B3:2 D4:1 E4:1 F#4:4 | G4:3 A4:1 B4:2 D5:2 | A4:6 r:2 |
                            A4:3 F#4:1 G4:3 D4:1 | B3:2 D4:1 E4:1 F#4:4 | B4:3 A4:1 G4:2 E4:2 | D4:5 r:3""", 9, 0.62))
    P['clarinet_short'] = line("""A4:1! F#4:1 G4:1 D4:1 B3:1! D4:1 E4:1 F#4:1 | A4:1 r:1 A4:1 r:1 F#4:1 r:3 |
                                  B4:1! G4:1 A4:1 E4:1 C4:1! E4:1 F#4:1 G4:1 | B4:1 r:1 B4:1 r:1 G4:1 r:3 |
                                  D5:1! Bb4:1 C5:1 G4:1 E4:1! G4:1 A4:1 Bb4:1 | A4:1! F#4:1 G4:1 D4:1 A3:1! D4:1 E4:1 F#4:1 |
                                  G#4:1! B4:1 D5:1 B4:1 E5:1 r:1 D5:1 B4:1 | C#5:1 r:3 E5:1 D5:1 C#5:1 B4:1""", 41, 0.62)
    P['bassoon'] = line("""r:4 D3:1 r:1 F#3:1 r:1 | r:4 D3:1 E3:1 F#3:1 A3:1 | r:4 C3:1 r:1 E3:1 r:1 | r:4 B2:1 D3:1 G3:1 B3:1 |
                           r:4 Bb2:1 r:1 D3:1 r:1 | r:4 A2:1 r:1 D3:1 r:1 | r:4 G#2:1 B2:1 E3:1 G#3:1 | A3:1 r:1 G3:1 r:1 E3:1 r:1 A2:1 r:1""", 41, 0.55)
    low = line("""B3:3 D4:1 F#4:4 | G4:3 F#4:1 D4:4 | E4:3 G4:1 B4:4 | B4:3 A4:1 G4:2 E4:2 |
                  B3:3 D4:1 F#4:3 A4:1 | B4:3 A4:1 F#4:4 | G4:3 B4:1 A4:2 C#5:2 | D5:4 E5:4""", 17, 0.68)
    for n in low[1:]:
        if n[1] <= 4 and n[0] % 8 == 4 or n[0] % 8 == 0:
            n[4]['slide'] = True
    low = sing(low, 2, 0.24)
    P['cello_tune'] = low
    P['horn_tune'] = sing(line("""A4:3 F#4:1 G4:3 D4:1 | B3:2 D4:1 E4:1 F#4:4 | G4:3 A4:1 B4:2 D5:2 | A4:6 r:2 |
                             A4:3 F#4:1 G4:3 D4:1 | B3:2 D4:1 E4:1 F#4:4 | B4:3 A4:1 G4:2 E4:2 | D4:7 r:1""", 49, 0.66))
    P['horns'] = line("""r:4 B2+F#3:4 | r:4 A2+F#3:4 | r:4 G3:4 | r:4 D3+G3:4 | r:4 B2+F#3:4 | r:4 A3:4 | r:4 A3:4 | B3:4 A3+D4:4""", 17, 0.36) + \
        line('D4:4 B3:4 | E4:8 | C#4:4 A3:4 | F#4:4 A4:4 | G4:4 B4:4 | A4:4 F#4:4 | G4:4 B4:4 | A4:6 G4:2', 25, 0.44) + \
        line("""F#4:3 A4:1 G4:4 | F#4:2 A4:2 B3:1 D4:1 E4:1 F#4:1 | G4:3 F#4:1 E4:2 G4:2 | D4:4 C#4:2 E4:2 |
                F#4:3 A4:1 G4:4 | F#4:2 A4:2 B4:4 | A4:4 G4:2 E4:2 | F#4:7 r:1""", 33, 0.62)
    top = line("""B5:3 A5:1 G5:2 D5:2 | C#6:3 B5:1 A5:4 | A5:3 F#5:1 E5:2 C#5:2 | D5:3 E5:1 F#5:4 |
                  G5:3 A5:1 B5:2 D6:2 | A5:3 F#5:1 D6:4 | B5:3 C#6:1 D6:2 E6:2 | E6:4 D6:2 C#6:2""", 25, 0.7)
    top += line(THEME_B, 33, 0.8)
    top += line("""D6:4 B5:4 | A5:4 B5:4 | G5:4 E5:4 | D5:4 C#5:2 E5:2 | F#5:4 G5:4 | G5:4 A5:4 | B5:4 D6:4 | E6:2 D6:6""", 49, 0.4)
    top = sing(top, 2, 0.2)
    P['violins1'] = swell(top, [(25, 0.86), (31, 1.08), (33, 1.0), (40, 0.94), (49, 1.0), (56, 0.9)])
    # ---- inner voices
    mel = cel + P['clarinet'] + low + P['horn_tune'] + top + P['horns'] + box
    inner = voices(H, [(47, 60), (55, 69), (62, 76)], mel)
    dyn = [(1, 0.42), (3, 0.62), (8, 0.66), (9, 0.78), (16, 0.84), (17, 0.88), (24, 1.0), (25, 1.0), (32, 1.35), (33, 1.32), (40, 1.1), (40.9, 0.85),
           (41, 0.0), (48.9, 0.0), (49, 0.95), (55, 1.0), (57, 0.62), (64.9, 0.5)]
    cel_part, va, v2 = [swell(p, dyn) for p in inner]
    P['cellos'] = [n for n in cel_part if not (17 <= n[0] / 8 + 1 < 25)]
    P['violas'] = va + swell([n for n in cel_part if 17 <= n[0] / 8 + 1 < 25], [(17, 0.8), (25, 0.8)])
    P['violins2'] = [n for n in v2 if not (33 <= n[0] / 8 + 1 < 41)] + shift(line(THEME_B, 33, 0.7), -12)
    b = bass(H, 26, 0.62)
    P['basses'] = swell([n for n in b if n[0] >= 16 * 8], [(17, 0.8), (24, 0.95), (32, 1.25), (33, 1.25), (40, 1.0), (41, 0.0), (48.9, 0.0), (49, 0.9), (57, 0.55), (64.9, 0.5)])
    # ---- plucked
    pz = [[c.at, 1, c.near(c.bass, 33), 0.6, {}] for c in H if 9 <= c.at / 8 + 1 < 17]
    pz += [[c.at + 3, 1, c.near((c.root + 7) % 12, 40), 0.34, {}] for c in H if 9 <= c.at / 8 + 1 < 17]
    P['pizz_low'] = pz + [[c.at + k, 1, c.near(c.bass if k % 4 == 0 else (c.root + 7) % 12, 33), 0.66 if k == 0 else 0.5, {}]
                          for c in H if 41 <= c.at / 8 + 1 < 49 for k in range(0, int(c.ln), 4)]
    off = []
    for c in H:
        if 41 <= c.at / 8 + 1 < 49:
            t = c.upper(57, 74)
            for k in range(2, int(c.ln), 4):
                off += [[c.at + k, 1, m, 0.42, {}] for m in t[:3]]
    P['pizz_high'] = off
    # ---- harp
    part = lambda a, b_: [c for c in H if a <= c.at / 8 + 1 < b_]
    hp_ = broken(part(1, 9), [0, 1, 2, 3], 1.0, 38, 0.42, start=54, tune=mel)
    hp_ += broken(part(9, 17), [0, 1, 3, 2], 1.0, 38, 0.36, tune=mel)
    hp_ += broken(part(17, 25), [0, 1, 2, 4, 3, 2, 4, 5], 0.5, 38, 0.4, tune=mel)
    hp_ += broken(part(25, 33), [0, 1, 2, 3, 4, 3, 2, 1, 2, 3, 4, 5, 6, 5, 4, 3], 0.5, 38, 0.46, tune=mel)
    hp_ = [n for n in hp_ if not 31.5 * 8 <= n[0] < 32 * 8]
    hp_ += sweep_up(31.5 * 8, 4, 45, 93)                                                                             # up into the great tune
    hp_ += broken(part(33, 41), [0, 2, 4, 5, 6, 5, 4, 3], 0.5, 38, 0.56, tune=mel)
    hp_ += broken(part(49, 57), [0, 1, 2, 3, 4, 3, 2, 1], 0.5, 38, 0.4, tune=mel)
    hp_ += broken(part(57, 65), [0, 1, 2, 3], 1.0, 38, 0.3, start=54, tune=mel)
    P['harp'] = hp_
    # ---- light and weight
    P['glock'] = line('A6:4 B6:4 | A6:4 D7:4 | B6:4 E7:4 | A6:8 | A6:4 B6:4 | A6:4 B6:4 | A6:4 E6:4 | D7:8', 33, 0.3) + \
        line('r:6 B6:2', 26, 0.22) + line('r:4 D7:4', 28, 0.22) + line('D7:8', 30, 0.24) + line('D7:8', 56, 0.22)
    P['sleigh'] = grid('o...o...o...o...', range(5, 17), 0.55) + grid('o...,...o...,...', range(17, 25), 0.45) + \
        grid('x...o...x...o...', range(25, 33), 0.6) + grid('x.o.x.o.x.o.x.oo', range(33, 41), 0.8) + grid('..o...o...o...o.', range(41, 49), 0.55) + \
        grid('o...o...o...o...', range(49, 57), 0.6) + grid('o.......o.......', range(57, 63), 0.42)
    tim = [[31 * 8 + k * 0.5, 0.2 + 0.034 * k, 'A2'] for k in range(16)] + [[32 * 8, 0.8, 'D2'], [35 * 8, 0.55, 'A2'], [36 * 8, 0.62, 'D2'], [39 * 8, 0.5, 'D2'], [38 * 8 + 4, 0.5, 'A2'],
           [23 * 8 + 4, 0.34, 'A2'], [16 * 8, 0.32, 'B2'], [48 * 8, 0.42, 'D2'], [55 * 8, 0.4, 'D2'], [55 * 8 + 6, 0.26, 'A2']]
    P['timpani'] = tim
    P['bass_drum'] = [[b * 8, v] for b, v in ((16, 0.4), (20, 0.36), (24, 0.5), (28, 0.45), (32, 1.0), (34, 0.6), (36, 0.8), (38, 0.6), (40, 0.4), (48, 0.5), (52, 0.42))]
    P['cymbal'] = [(30.2, 32.0, 33.8, 1.0), (23.0, 24.0, 25.0, 0.4), (35.2, 36.0, 37.2, 0.55), (47.2, 48.0, 48.9, 0.36)]                              # bars from the start: from, peak, end
    P['triangle'] = [[b * 8 + q, v] for b, q, v in ((8, 0, 0.4), (12, 0, 0.3), (24, 0, 0.4), (32, 0, 0.7), (36, 0, 0.5), (40, 4, 0.3), (43, 4, 0.3), (48, 0, 0.4), (56, 0, 0.36))]
    return P, H


# ---------------------------------------------------------------- action: the same 64 bars with their sleeves rolled up

D_MAJOR, D_MINOR = (2, 4, 6, 7, 9, 11, 1), (2, 4, 5, 7, 9, 10, 0)


def scale_on(c, key):
    """The key, bent by the chord: C natural under Cmaj7, G sharp under E7; steps counted from the chord's root."""
    sc = set(key)
    for p in c.pcs + [c.root]:
        if p not in sc:
            for q in ((p + 1) % 12, (p - 1) % 12):
                if q in sc and q not in c.pcs:
                    sc.discard(q)
                    break
            sc.add(p)
    return sorted((p - c.root) % 12 for p in sc)


def spin(c, lo, key=D_MAJOR):
    """The theme squeezed into eight semiquavers on top of any chord: 5 3 4 1, 6 1 2 3."""
    steps = scale_on(c, key)
    pcs = {(p - c.root) % 12 for p in c.pcs}
    deg = lambda k: steps[(k - 1) % len(steps)]
    five = next((i for i in (7, 6, 8) if i in pcs), 7)
    third = next((i for i in (4, 3, 5) if i in pcs), deg(3))
    fourth = deg(4) if third != 5 else 7
    sixth = next((i for i in (10, 11, 9) if i in pcs), deg(6))
    r = c.near(c.root, lo)
    return [r + five, r + third, r + fourth, r, r + sixth - 12, r, r + deg(2), r + third]


def action():
    H = chords(VALLEY)
    P = {}
    sec = lambda c: c.at / 8 + 1
    # low strings: a galloping floor
    lows, highs = [], []
    for c in H:
        b = c.near(c.bass, 28)
        f = c.near((c.root + next((i for i in (7, 6, 8) if (c.root + i) % 12 in c.pcs), 7)) % 12, b + 1)
        n = int(c.ln * 2)
        for k in range(n):
            g = (int(c.at * 2) + k) % 16
            p = {0: b, 3: b, 6: b, 8: b, 11: b + 12, 14: f}.get(g)
            if p is not None:
                lows.append([c.at + k * 0.5, 0.6, p, 0.92 if g in (0, 8) else 0.72, {'ring': 0.11}])
            else:
                lows.append([c.at + k * 0.5, 0.4, b + (12 if g % 2 else 0), 0.36, {'ring': 0.06}])
        sp = spin(c, 50)
        for k in range(n):
            highs.append([c.at + k * 0.5, 0.45, sp[k % 8], (0.74 if k % 8 in (0, 4) else 0.5) + 0.06 * (k % 8 == 7), {'ring': 0.065}])
    P['cellos_short'] = [[a, l, m + (12 if m < 36 else 0), v, o] for a, l, m, v, o in lows]
    P['basses_short'] = [n for n in lows if n[3] > 0.5]
    quiet = lambda n: 41 <= n[0] / 8 + 1 < 49
    P['violas_short'] = [n for n in highs if not quiet(n)]
    # violins: chords thrown across the bar, three and three and two
    stabs = []
    for c in H:
        pick = c.upper(62, 81)[:3]
        for k in range(int(c.ln * 2)):
            g = (int(c.at * 2) + k) % 16
            if g in (0, 3, 6, 10, 12):
                stabs += [[c.at + k * 0.5, 0.5, m, 0.8 if g in (0, 6) else 0.6, {'ring': 0.07}] for m in pick]
    P['violins2_short'] = [n for n in stabs if 9 <= n[0] / 8 + 1 < 17 or 25 <= n[0] / 8 + 1 < 41 or n[0] / 8 + 1 >= 49]
    run = [[n[0], n[1], n[2] + 12, n[3] * 0.9, n[4]] for n in highs if 33 <= n[0] / 8 + 1 < 41 or 57 <= n[0] / 8 + 1 < 65 or 1 <= n[0] / 8 + 1 < 9]
    P['violins1_short'] = run
    # the sneaking bars: plucked, with elbows
    P['pizz_high'] = [[n[0], 1, n[2] + 12, n[3] * 0.95, {}] for n in highs if quiet(n)]
    P['clarinet_short'] = line("""r:4 A4:1! F#4:1 D4:1 r:1 | r:8 | r:4 B4:1! G4:1 E4:1 r:1 | r:8 | r:4 D5:1! Bb4:1 G4:1 r:1 | r:8 |
                                  r:4 E5:1! D5:1 B4:1 G#4:1 | r:8""", 41, 0.6)
    # brass: short calls and swells into each new section
    horn = []
    for b, a_, l_ in ((1, 'A3', 'D4'), (5, 'A3', 'D4'), (9, 'A3', 'D4'), (13, 'B3', 'F#4'), (17, 'B3', 'F#4'), (21, 'B3', 'F#4'), (25, 'B3', 'D4'), (29, 'B3', 'E4'),
                      (33, 'D4', 'F#4'), (35, 'B3', 'G4'), (37, 'D4', 'F#4'), (49, 'A3', 'D4'), (53, 'B3', 'F#4'), (57, 'A3', 'D4'), (61, 'B3', 'F#4')):
        horn += line(f'{a_}+{l_}:0.8! r:2.2 {a_}+{l_}:0.8 r:4.2', b, 0.72)
    for b, ch in ((4, 'E3+A3+D4:2 E3+A3+C#4:4'), (8, 'D3+A3+E4:6'), (12, 'E3+A3+D4:2 E3+A3+C#4:4'), (16, 'D3+A3+F#4:6'), (24, 'G3+D4+E4:6'),
                  (32, 'A3+D4+G4:4 A3+C#4+G4:2'), (40, 'D3+A3+E4:6'), (48, 'A3+D4+G4:2 A3+C#4+G4:4'), (52, 'E3+A3+D4:2 E3+A3+C#4:4'), (56, 'D3+A3+E4:6'), (64, 'E3+A3+D4:6')):
        for n in line(f'r:2 {ch}', b, 0.62):
            if n[0] % 8 == 2:
                n[4].update(attack=0.75, swell=0.0)
            horn.append(n)
    P['horns'] = horn
    # drums
    full = [b for b in range(1, 65) if not 41 <= b < 49]
    A = ['X..o..x.X..o.xo.', 'X..o..x.X.xo..xo', 'X..o..x.X..o.xo.', 'X..h..x.h.hxX.hx']
    P['taiko'] = [h for b in full if b % 8 for h in grid(A[(b - 1) % 4], [b], 0.86, high=110.0)]
    P['taiko'] += [h for b in range(41, 48) for h in grid('x.....o.x.......' if b % 2 else 'x.....o.x..o.oo.', [b], 0.62, high=110.0)]
    P['taiko'] += [h for b in (8, 16, 24, 32, 40, 48, 56, 64) for h in grid('X..o..x.h.hhxxXX' if b != 32 else 'h.h.hhhhxxxxXXXX', [b], 0.9, high=110.0)]
    P['frame'] = [h for b in range(1, 65) for h in grid(['o,x,o,xoo,x,o,xo', 'o,x,o,xoo,xoo,xx'][(b - 1) % 2], [b], 0.62)]
    P['rim'] = [h for b in range(1, 65) for h in grid('..x..x....x..x..', [b], 0.42 if b < 41 or b > 48 else 0.8)]
    P['bass_drum'] = [h for b in range(1, 65) for h in grid('X.....x.x.......', [b], 0.85 if b in full else 0.6)]
    P['sleigh'] = [h for b in range(1, 65) for h in grid('x.o.x.o.x.o.x.o.', [b], 0.6)]
    tim = []
    for c in H:
        if c.at % 8 == 0 and int(c.at / 8) % 2 == 0:
            m = c.near(c.bass, 38)
            tim += [[c.at, 0.72, m], [c.at + 3, 0.4, m]]
    for b in (8, 16, 24, 32, 40, 48, 56, 64):
        tim += [[(b - 1) * 8 + 4 + k * 0.5, 0.3 + 0.07 * k, 45] for k in range(8)]
    P['timpani'] = tim
    P['cymbal'] = [(b - 1.1, b, b + 0.8, g) for b, g in ((8, 0.6), (16, 0.7), (24, 0.7), (32, 1.0), (40, 0.6), (48, 0.8), (56, 0.6), (64, 0.7))]
    return P, H


# ---------------------------------------------------------------- the title: 84 bpm, 32 bars

TITLE = """D Em7 | D/F# Gmaj7 | Em7 Cmaj7 | A7sus | D Em7 | D/F# Gmaj7 | Em7 A7sus | Dadd9 |
           Bm7 Gadd9 | Em7 F#m7 | G Cmaj7 | A7sus A | D Em7 | D/F# G#m7b5 | G/A A7sus | Dadd9 D/C# |
           Bm Bm/A | G D/F# | Em7 Em7/D | Cmaj7 | Bm Bm/A | Gmaj7 D/F# | Em7 F#m7 | Gmaj7 A7sus |
           D Em7 | D/F# Gmaj7 | Gm6 | D/A | Bm7 Gadd9 | Em7 Gmaj7 | Cmaj7 | A7sus"""


def title():
    H = chords(TITLE)
    P = {}
    P['celesta'] = sing(line(THEME, 1, 0.47)) + \
        line('r:4 D6:1 F#6:1 A6:2 | r:4 A6:1 F#6:1 E6:2 | r:4 G6:1 E6:1 B5:2 | r:2 A5:1 B5:1 D6:1 E6:1 A6:2', 9, 0.32) + \
        line('r:4 E6:1 G6:1 B6:2 | r:4 B6:1 G#6:1 F#6:2 | r:4 G6:1 E6:1 D6:2 | r:2 A5:1 D6:1 E6:1 F#6:1 A6:2', 13, 0.32) + \
        line('r:4 F#6:2 D6:2 | r:8 | r:4 G6:2 E6:2 | r:4 B6:1 G6:1 F#6:1 E6:1 | r:4 F#6:2 D6:2 | r:8 | r:4 E6:1 A6:1 C#7:2 | r:8', 17, 0.3) + \
        sing(line("""A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | r:4 D5:1 E5:1 G5:2 | F#5:6 r:2 |
                A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | G5:2 F#5:2 E5:4 | D5:4 E5:4""", 25, 0.56))
    P['musicbox'] = line('r:4 B5:1 D6:1 E6:1 F#6:1', 4, 0.34) + line('r:4 B5:1 D6:1 E6:1 F#6:1', 8, 0.34) + \
        line('A6:3 F#6:1 G6:3 D6:1 | B5:2 D6:1 E6:1 F#6:4 | r:8 | r:4 A6:4 | A6:3 F#6:1 G6:3 D6:1 | B5:2 D6:1 E6:1 F#6:4', 25, 0.3)
    v1 = line("""A5:3 F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | G5:3 A5:1 B5:2 D6:2 | A5:4 C#5:2~ E5:2 |
                 A5:3~ F#5:1 G5:3 D5:1 | B4:2 D5:1 E5:1 F#5:4 | G5:3 F#5:1 E5:2 B4:2 | D5:7 r:1""", 9, 0.56)
    v1 = sing(v1, 2, 0.24)
    P['violins1'] = swell(v1 + line('r:8 | r:8 | Bb5:8 | A5:8 | F#5:4 B5:4 | G5:4 D6:4 | B5:8 | A5:6 r:2', 25, 0.22), [(9, 0.9), (13, 1.05), (16, 0.85), (25, 1)])
    solo = line("""B3:3 D4:1 F#4:4 | G4:3 F#4:1 D4:4 | E4:3 G4:1 B4:4 | B4:3 A4:1 G4:2 E4:2 |
                   B3:3 D4:1 F#4:3 A4:1 | B4:3 A4:1 F#4:4 | G4:3 B4:1 A4:2 C#5:2 | D5:4 A4:4""", 17, 0.7)
    for n in solo:
        n[4]['slide'] = n[0] % 4 == 0
    solo = sing(solo, 2, 0.26)
    P['solo_cello'] = solo
    mel = P['celesta'] + v1 + solo
    inner = voices(H, [(47, 60), (55, 69), (62, 76)], mel)
    dyn = [(1, 0.22), (3, 0.4), (8, 0.46), (9, 0.75), (13, 0.95), (16, 0.8), (17, 0.7), (23, 0.95), (24.9, 0.8), (25, 0.52), (31, 0.44), (32.9, 0.36)]
    P['cellos'], P['violas'], P['violins2'] = [swell(p, dyn) for p in inner]
    P['basses'] = swell([n for n in bass(H, 26, 0.55) if n[0] >= 64], [(9, 0.7), (13, 0.9), (17, 0.75), (25, 0.55), (32, 0.5)])
    part = lambda a, b_: [c for c in H if a <= c.at / 8 + 1 < b_]
    h = broken(part(1, 9), [0, 1, 2, 3], 1.0, 38, 0.3, start=54, tune=mel) + broken(part(9, 17), [0, 1, 2, 3, 4, 3, 2, 1], 0.5, 38, 0.32, tune=mel)
    h += broken(part(17, 25), [0, 1, 3, 2], 1.0, 38, 0.36, tune=mel) + broken(part(25, 33), [0, 1, 2, 3], 1.0, 38, 0.28, start=54, tune=mel)
    P['harp'] = h
    P['sleigh'] = grid('o.......,.......', range(5, 9), 0.4) + grid('o...,...o...,...', range(9, 17), 0.42) + grid('o.......,.......', range(25, 31), 0.36)
    P['triangle'] = [[8 * 8, 0.3], [16 * 8, 0.26], [24 * 8, 0.3], [28 * 8, 0.24]]
    P['glock'] = line('r:4 D7:4 | r:8 | r:4 B6:4 | A6:8', 13, 0.2)
    P['timpani'] = [[8 * 8, 0.3, 'D2'], [12 * 8, 0.32, 'D2'], [15 * 8, 0.3, 'D2'], [23 * 8 + 4, 0.26, 'A2']]
    return P, H


# ---------------------------------------------------------------- Old Cinderbelly: 126 bpm, 48 bars, D minor

BOSS = """Dm | Dm | Dm | Dm |
          Dm Gm/D | Dm Bb/D | Eb:6 Dm:2 | Em7b5 A |
          Dm Gm | Bb F/A | Gm Bb/F | Dm/A A7 |
          Bb C7 | Dm | Gm A7 | Dm |
          Dm Gm | Bb F/A | Gm Bb/F | Dm/A A7 |
          Eb | Eb | Dm | Dm | F | F#dim7 | Gm | A7b9 |
          Dm | Bbmaj7 | Gm6 | A7sus A7 | Dm | Bbmaj7 | Em7b5 | A7 |
          Dm Gm | Bb F/A | Gm Bb/F | Dm/A A7 | Bb C7 | Dm Dm/C | Gm/Bb A7 | Dm |
          Dm | Eb/D | Dm | A7"""


def boss():
    H = chords(BOSS)
    P = {}
    # the theme turned over: A F G D, Bb D E F
    dark = """A3:3! F3:1 G3:3 D3:1 | Bb2:2 D3:1 E3:1 F3:4! | G3:3 A3:1 Bb3:2 D4:2! | A3:4 E3:2 C#3:2"""
    dark2 = """D4:3! C4:1 Bb3:2 G3:2 | F3:3 E3:1 D3:4 | G3:2 Bb3:2 A3:2 C#4:2! | D4:5! r:3"""
    low = line(f'{dark} | {dark2}', 9, 0.86) + line(dark, 17, 0.9)
    low += line(f'{dark} | {dark2}', 37, 0.95)
    low = sing(low, 2, 0.14)
    P['trombones'] = low + line('D3+A3:1! r:2 D3+A3:1! r:2 D3+A3:1 r:1 | r:8 | Eb3+Bb3:1! r:2 Eb3+Bb3:1! r:2 D3+A3:1 r:1 | r:8', 5, 0.8) + \
        line('Eb3+Bb3:6! r:2 | r:2 Eb3+Bb3:1! r:1 Eb3+Bb3:1! r:3 | D3+A3:6! r:2 | r:2 D3+A3:1! r:1 D3+A3:1! r:3 | F3+C4:6! r:2 | F#3+C4:6! r:2 | G3+D4:6! r:2 | A3+C#4:4! A3+C#4:1! r:1 A3+C#4:1! r:1', 21, 0.86) + \
        line('D3+A3:1! r:2 D3+A3:1! r:2 D3+A3:1! r:1 | Eb3+Bb3:6! r:2 | D3+A3:1! r:2 D3+A3:1! r:2 D3+A3:1! r:1 | C#3+A3:4! E3+A3:2! C#3+G3:2!', 45, 0.86)
    P['tuba'] = [[n[0], n[1], n[2] - 12 if n[2] >= 50 else n[2], n[3] * 0.95, {}] for n in low] + \
        line('Eb2:8 | Eb2:8 | D2:8 | D2:8 | F2:8 | F#2:8 | G2:8 | A2:8', 21, 0.7) + line('D2:8 | Eb2:8 | D2:8 | A2:8', 45, 0.8)
    horn = line("""r:8 | r:4 F4:1 E4:1 D4:1 A3:1 | r:8 | r:4 A4:2! G4:2 | r:8 | r:4 D4:1 E4:1 F4:1 A4:1 | r:8 | r:4 F4:4!""", 9, 0.78)
    horn += line('A4:3! F4:1 G4:3 D4:1 | Bb3:2 D4:1 E4:1 F4:4! | G4:3 A4:1 Bb4:2 D5:2! | A4:4 E4:2 C#4:2', 17, 0.92)
    horn += line('A4:3! F4:1 G4:3 D4:1 | Bb3:2 D4:1 E4:1 F4:4! | G4:3 A4:1 Bb4:2 D5:2! | A4:4 E4:2 C#4:2 | D5:3! C5:1 Bb4:2 G4:2 | F4:3 E4:1 D4:4 | G4:2 Bb4:2 A4:2 C#5:2! | D5:6! r:2', 37, 0.95)
    horn += line('r:4 G4:4! | r:8 | r:4 F4:4! | r:8 | A4:8! | A4:8! | Bb4:8! | C#5:8!', 21, 0.8)
    P['horns'] = horn
    # an engine that will not stop
    eng, up = [], []
    for c in H:
        b = c.near(c.bass, 38)
        b = b - 12 if b > 45 else b
        sp = spin(c, 50, D_MINOR)
        n = int(c.ln * 2)
        bar = c.at / 8 + 1
        for k in range(n):
            g = (int(c.at * 2) + k) % 16
            pat = {0: 0, 1: 0, 2: 12, 3: 0, 4: 0, 5: 0, 6: 12, 7: 0, 8: 0, 9: 0, 10: 12, 11: 0, 12: 7, 13: 0, 14: 12, 15: 0}[g]
            soft = 0.72 if 29 <= bar < 37 else 1.0
            eng.append([c.at + k * 0.5, 0.45, b + (pat if pat != 7 else (c.root + 7 - b) % 12), (0.92 if g % 4 == 0 else 0.6 if g % 2 == 0 else 0.46) * soft, {'ring': 0.07}])
            if bar >= 5 and not 21 <= bar < 25 and not 29 <= bar < 33:
                up.append([c.at + k * 0.5, 0.42, sp[k % 8], 0.8 if k % 8 in (0, 4) else 0.54, {'ring': 0.06}])
    P['cellos_short'] = [n for n in eng]
    P['basses_short'] = [[n[0], n[1], n[2] - 12, n[3], n[4]] for n in eng if (n[0] * 2) % 2 == 0]
    P['violas_short'] = up
    P['violins2_short'] = [[n[0], n[1], n[2] + 12, n[3] * 0.9, n[4]] for n in up if 17 <= n[0] / 8 + 1 < 21 or n[0] / 8 + 1 >= 33]
    # high strings: shivers, then the tune
    trem = []
    for a, b_ in ((21, 29), (33, 37), (45, 49), (3, 5)):
        for c in H:
            if a <= c.at / 8 + 1 < b_:
                trem += [[c.at, c.ln, m, 0.6, {}] for m in c.upper(72, 90)[:3]]
    P['violins_trem'] = swell(trem, [(3, 0.5), (5, 0.9), (21, 0.7), (29, 1.15), (33, 0.6), (37, 1.2), (45, 1.0), (49, 1.15)])
    P['violins1'] = line('A5:3! F5:1 G5:3 D5:1 | Bb4:2 D5:1 E5:1 F5:4! | G5:3 A5:1 Bb5:2 D6:2! | A5:4 E5:2 C#5:2 | D6:3! C6:1 Bb5:2 G5:2 | F5:3 E5:1 D5:4 | G5:2 Bb5:2 A5:2 C#6:2! | D6:6! r:2', 37, 0.9) + \
        line('A5:8 | Bb5:6 A5:2 | G5:4 E5:4 | D5:4 C#5:4', 29, 0.42)
    # the quiet middle: a music box that has been in the fire
    P['musicbox'] = line('A5:3 F5:1 G5:3 D5:1 | Bb4:2 D5:1 E5:1 F5:4 | G5:3 A5:1 Bb5:2 D6:2 | A5:4 E5:2 C#5:2 | A5:3 F5:1 G5:3 D5:1 | Bb4:2 D5:1 E5:1 F5:4', 29, 0.62)
    ch = []
    for c in H:
        b = c.at / 8 + 1
        if 13 <= b < 17 or 25 <= b < 29 or 37 <= b < 49:
            ch += [[c.at, c.ln * 0.98, m, 0.66 if b < 29 else 0.8, {}] for m in c.upper(60, 81)[:4]]
    P['choir'] = ch
    # iron
    P['anvil'] = grid('X.......x.......', range(1, 5), 0.8) + grid('....X.......X...', range(5, 21), 0.8) + grid('X..X..X.........', range(21, 25), 0.85) + \
        grid('X...X...X...X...', range(25, 29), 0.8) + grid('........x.......', range(29, 33), 0.4) + grid('....x.......x...', range(33, 37), 0.6) + \
        grid(['....X.......X...', '....X.....x.X...'], range(37, 45), 0.95) + grid('X..X..X...X.X...', range(45, 49), 0.9)
    A = ['X..hX.h.X..hX.hx', 'X..hX.h.X.xhX.h.']
    beat = lambda pattern, bars, v: grid(pattern, bars, v, high=110.0)
    P['taiko'] = beat('X.....h.X.......', range(1, 5), 0.75) + beat(A, range(5, 21), 0.92) + beat('X..X..X....hhxxx', range(21, 25), 0.95) + beat(A, range(25, 29), 0.95) + \
        beat('o.....o.........', range(29, 33), 0.55) + beat('x...o...x...o.o.', range(33, 36), 0.7) + beat('h.h.hhhhxxxxXXXX', [36], 0.95) + beat(A, range(37, 45), 1.0) + \
        beat(['X..X..X...X.X...', 'X..X..X.hhhhXXXX'], range(45, 49), 1.0)
    P['bass_drum'] = grid('X.......X.......', list(range(1, 29)) + list(range(33, 49)), 0.95) + grid('X...............', range(29, 33), 0.6)
    P['snare'] = grid('..o.o.oo..o.o.oo', range(9, 21), 0.42) + grid('o.o.oooooooooooo', range(33, 37), 0.42) + grid(['..o.x.oo..o.x.oo', '..o.x.oo..o.xxxx'], range(37, 45), 0.62)
    tim = []
    for c in H:
        b = c.at / 8 + 1
        if c.at % 8 == 0 and not 29 <= b < 33:
            m = c.near(c.bass, 38)
            tim += [[c.at, 0.85, m], [c.at + 1.5, 0.45, m], [c.at + 3, 0.6, m]]
    for b in (4, 8, 12, 20, 28, 36, 44, 48):
        tim += [[(b - 1) * 8 + 4 + k * 0.5, 0.35 + 0.075 * k, 45] for k in range(8)]
    P['timpani'] = tim
    P['cymbal'] = [(3.2, 4, 4.9, 0.7), (11.2, 12, 12.7, 0.6), (19.2, 20, 20.8, 0.8), (27.2, 28, 28.8, 0.9), (34.5, 36, 37.2, 1.0), (43.4, 44, 44.8, 0.7), (47.2, 48, 48.8, 0.8)]
    return P, H


# ---------------------------------------------------------------- victory: a fanfare at 160 bpm, then it opens out

def victory():
    """Two and a half bars of brass; then the choir opens and the bells ring."""
    P = {}
    end = 3.5                                                        # the bar where it opens out
    P['trumpets'] = line('A4:3! F#4:1 G4:3 D4:1 | B4:2 D5:1 E5:1 F#5:4!', 1, 0.9) + line('A5:1 B5:1 C#6:2', 3, 0.9) + line('D6:10!', end, 0.92)
    P['horns'] = line('F#4:3! D4:1 D4:3 B3:1 | F#4:2 F#4:1 G4:1 B4:4!', 1, 0.86) + line('E4:1 G4:1 G4:2', 3, 0.86) + line('F#4+A4:10!', end, 0.9)
    P['trombones'] = line('D3+A3:4 B2+G3:4 | B2+F#3:4 G2+D3:4', 1, 0.84) + line('A2+E3:4', 3, 0.86) + line('D3+A3:10!', end, 0.88)
    P['tuba'] = line('D2:4 G2:4 | B1:4 G1:4', 1, 0.8) + line('A1:4', 3, 0.84) + line('D2:10', end, 0.85)
    P['violins1'] = line('A5:3! F#5:1 G5:3 D5:1 | B5:2 D6:1 E6:1 F#6:4!', 1, 0.8) + \
        line('E5:0.5 F#5:0.5 G5:0.5 A5:0.5 B5:0.5 C#6:0.5 D6:0.5 E6:0.5', 3, 0.8) + line('F#6:10', end, 0.72)
    P['violins2'] = line('F#5:4 D5:4 | F#5:4 D5:4', 1, 0.6) + line('E5:4', 3, 0.64) + line('A5:10', end, 0.6)
    P['violas'] = line('A4:4 G4:4 | D4:4 D4:4', 1, 0.6) + line('E4:4', 3, 0.64) + line('D4+F#4:10', end, 0.6)
    P['cellos'] = line('D3:4 G3:4 | B2:4 G2:4', 1, 0.7) + line('A2:4', 3, 0.72) + line('D3+A3:10', end, 0.66)
    P['choir'] = line('D4+F#4+A4:11', end, 0.95) + line('D5+F#5:11', end, 0.85)
    P['tubular'] = line('D5:4', 1, 0.6) + line('D5:1.5! B4:1.5 A4:1.5 F#4:1.5 D5:1.5! B4:1.5 A4:1.5 D5:3!', end, 0.8)
    P['celesta'] = line('D6:0.5 F#6:0.5 A6:0.5 D7:0.5 A6:0.5 F#6:0.5 D6:0.5 A5:0.5 D6:0.5 F#6:0.5 A6:0.5 D7:0.5 F#7:2', end, 0.6) + line('B5:1 D6:1 E6:1 F#6:4', end + 1, 0.62)
    P['glock'] = line('A6:3 F#6:1 G6:3 D6:1 | B5:2 D6:1 E6:1 F#6:4', 1, 0.5) + line('D7:6', end, 0.6)
    P['timpani'] = [[0, 0.9, 'D2'], [4, 0.7, 'G2'], [8, 0.8, 'B2']] + [[12, 0.7, 'G2']] + [[14 + k * 0.5, 0.4 + 0.045 * k, 'A2'] for k in range(12)] + [[20, 1.0, 'D2'], [20.02, 0.6, 'A2']]
    P['bass_drum'] = [[0, 0.9], [8, 0.8], [16, 0.7], [20, 1.0]]
    P['cymbal'] = [(1.1, 2.5, 4.4, 1.0)]
    P['sleigh'] = [[k, 0.7 if k % 2 == 0 else 0.45] for k in range(20)] + [[20 + k, 0.8 if k == 0 else 0.4] for k in range(0, 10, 2)]
    P['harp'] = sweep_up(16, 4, 45, 88, 0.42) + line('D3+A3+D4+F#4+A4+D5:12', end, 0.7)
    return P, None


# ---------------------------------------------------------------- proof-reading

UNPITCHED = {'sleigh', 'timpani', 'bass_drum', 'taiko', 'frame', 'rim', 'snare', 'anvil', 'cymbal', 'triangle'}
NAMES = 'C C# D Eb E F F# G G# A Bb B'.split()


def named(m):
    return f'{NAMES[m % 12]}{m // 12 - 1}'


def clashes(parts, H=None, least=1.0, skip=()):
    """Semitones and minor ninths that sound together for `least` quavers or more, and tune notes that hang on
    a strong beat outside their chord. Major sevenths are welcome."""
    ev = [(n[0], n[0] + n[1], n[2], n[3], p) for p, ns in parts.items() if p not in UNPITCHED and p not in skip for n in ns]
    ev.sort()
    seen = {}
    for i, (a0, a1, am, av, ap) in enumerate(ev):
        for b0, b1, bm, bv, bp_ in ev[i + 1:]:
            if b0 >= a1:
                break
            lap = min(a1, b1) - max(a0, b0)
            d = abs(am - bm)
            if lap >= least and d in (1, 13, 25) and min(av, bv) > 0.12:
                lo, hi = sorted(((am, ap), (bm, bp_)))
                key = (int(b0 // 8) + 1, named(lo[0]), named(hi[0]))
                seen.setdefault(key, [0, set()])
                seen[key][0] = max(seen[key][0], lap)
                seen[key][1] |= {lo[1], hi[1]}
    return [(k[0], k[1], k[2], round(v[0], 2), '+'.join(sorted(v[1]))) for k, v in sorted(seen.items())]


def strangers(notes, H, least=1.5):
    """Notes of a line that last at least `least` quavers and do not belong to the chord they start on."""
    out = []
    for n in notes:
        c = next((c for c in H if c.at <= n[0] < c.at + c.ln), None)
        if c and n[1] >= least and n[2] % 12 not in c.pcs:
            out.append(f'{int(n[0] // 8) + 1}.{n[0] % 8 / 2 + 1:g} {named(n[2])}:{n[1]:g} over {c.name}')
    return out


if __name__ == '__main__':
    made = {nm: fn() for nm, fn in (('valley', valley), ('action', action), ('title', title), ('boss', boss), ('victory', victory))}
    for nm, (parts, H) in made.items():
        print(nm, {k: len(v) for k, v in parts.items()})
        for c in clashes(parts):
            print('   clash bar %d: %s against %s for %s quavers (%s)' % c)
    both = {**{'v ' + k: v for k, v in made['valley'][0].items() if k not in UNPITCHED}, **{'a ' + k: v for k, v in made['action'][0].items() if k not in UNPITCHED}}
    own = {c[:3] for k in ('valley', 'action') for c in clashes(made[k][0], least=0.4)}
    print('valley and action together')
    for c in clashes(both, least=0.45):
        if c[:3] not in own:
            print('   clash bar %d: %s against %s for %s quavers (%s)' % c)
    for nm, line_ in (('valley', 'celesta clarinet cello_tune horn_tune violins1 horns musicbox violins2'), ('title', 'celesta violins1 solo_cello'), ('boss', 'trombones horns violins1 musicbox')):
        for p in line_.split():
            print(nm, p, 'outside the chord:', '; '.join(strangers(made[nm][0][p], made[nm][1])) or 'nothing')
